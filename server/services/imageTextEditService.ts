// server/services/imageTextEditService.ts
// 图中文字修改：OCR 定位目标文字行 → 遮罩局部重绘 → 只回贴新文字外框（颜色对齐）→ 放大裁切严格校验。
// 原型实测：Nano Banana 2.1 / Gemini 3 Pro 中文改字准确且风格一致；GPT Image 2 中文易写错字，不用于此场景。
// 文字框以外的像素一律保留原图，产品与场景不会因改字而走样。
import crypto from 'crypto';
import sharp from 'sharp';
import { resolveApiConfig } from '../ai/providerConfig';
import { supabaseAdmin } from '../../src/lib/supabase';
import { VideoSourceImageResolver } from './video/videoSourceImageResolver';
import { persistAssetToDisk } from '../routes/canvasRoutes';
import { internalGatewayHeaders } from '../middleware/apiGuard';
import { chatCompletionText } from './posterTemplate/chatFallback';
import { parseTableSwap, planTableSwap } from './posterTemplate/tableSwap';
import { isLivingTier, LIVING_TIER_LABEL, LIVING_TIER_PERSON } from './posterTemplate/sceneDirections';

const EDIT_MODELS = ['gpt-image-2.5-sunburst-c', 'gemini-nano-banana-2.1-preview'];
/** 按要求整体修改画面：默认 GPT 2.6 Flare（产品保真、出图快），失败时回落 Nano Banana 2.1 */
const INSTRUCTION_EDIT_MODELS = ['gpt-image-2.6-flare-c', 'gemini-nano-banana-2.1-preview'];
/** 改字尝试顺序：GPT 2.5 Sunburst（支持原生遮罩）先试两次（结果有随机性），仍不行再换 Nano Banana 2.1 */
const ATTEMPT_PLAN = [EDIT_MODELS[0], EDIT_MODELS[0], EDIT_MODELS[1]];
/** 对齐后编辑带以外的平均灰度差上限；正常局部改字约 4~6，超过说明模型重新构图了整张图 */
const MAX_ALIGN_ERR = 12;
const OCR_MODEL = 'gemini-3.6-flash';
const MAX_EDGE = 2048;
const ASSET_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'creative-canvas-assets';

export interface ImageTextEditInput {
  imageUrl: string;
  newText: string;
  /** 要替换的原文；省略时替换画面中最大的一行文字（通常是主标题） */
  oldText?: string;
  userId?: string;
}

export interface ImageTextEditResult {
  imageUrl: string;
  objectKey: string;
  model: string;
  /** 被修改的整行原文与修改后的整行文字 */
  originalLine: string;
  expectedLine: string;
  /** 放大裁切后的逐字校验是否通过 */
  verified: boolean;
  recognizedLine: string;
  attempts: number;
}

interface OcrLine {
  text: string;
  /** 像素坐标 */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Rect { left: number; top: number; width: number; height: number }

const SEPARATOR_CHARS = `\\s·・•.,，。、:：!！?？'"“”‘’「」『』()（）\\-—_`;
const normalizeText = (s: string) => s.replace(new RegExp(`[${SEPARATOR_CHARS}]`, 'g'), '');

/**
 * 在 OCR 识别出的整行里把原文换成新文字，容忍分隔符差异：
 * 画布数据里写“饱满弧面 · 柔和收边”（U+00B7），图上识别出来常是“饱满弧面 • 柔和收边”（U+2022），
 * 直接 String.replace 找不到，结果“改成自己”（2026-11-17 线上 3 处全部白改、白扣费）。
 * 返回 null 表示这一行里定位不到原文。
 */
export function replaceLoose(line: string, oldText: string, newText: string): string | null {
  if (line.includes(oldText)) return line.replace(oldText, newText);
  const normLine = normalizeText(line);
  const normOld = normalizeText(oldText);
  if (!normOld) return null;
  if (normLine === normOld) return newText; // 整行就是原文：直接换成新文字
  // 原文的每个有效字符之间允许夹任意分隔符
  const sep = `[${SEPARATOR_CHARS}]*`;
  const pattern = [...normOld].map(ch => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(sep);
  const m = line.match(new RegExp(pattern));
  if (!m || m.index === undefined) return null;
  return line.slice(0, m.index) + newText + line.slice(m.index + m[0].length);
}

/**
 * newText 看起来是“修改要求”而不是“要写进图里的文字”：
 * 例如“底部三格细节图描述从左到右分别替换为：A；B；C。仅替换底部三处描述”。
 * 这种直接当新文字去改，逐字校验永远通不过，会把重试和换模型全部跑一遍（每次都扣费），
 * 而且没给原文时会改到主标题上。必须在调用任何收费模型之前拦下。
 */
const INSTRUCTION_WORDS_RE =
  /替换为|替换成|改为|改成|换成|分别|从左到右|从右到左|从上到下|仅替换|只替换|保持不变|保留原|其余不变|请把|请将|帮我/;
export function looksLikeEditInstruction(newText: string): boolean {
  const t = newText.trim();
  if (INSTRUCTION_WORDS_RE.test(t)) return true;
  if (t.length > 40) return true;
  // 多段用分号隔开：一次要改好几处
  const segments = t.split(/[；;]/).filter(x => x.trim()).length;
  if (segments >= 3 || (segments === 2 && t.length > 20)) return true;
  return false;
}

function isNetworkError(err: any): boolean {
  const text = `${err?.message || ''} ${err?.cause?.code || ''}`;
  return /fetch failed|ECONNRESET|ETIMEDOUT|socket|UND_ERR|timeout/i.test(text);
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isNetworkError(err) || i === attempts) throw err;
      await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
  throw lastErr;
}

/**
 * 宽松解析 JSON。OCR 模型（经 tiantoken 的 gemini-3.6-flash）有时把输出按固定宽度硬换行，
 * 换行符会插在字符串、甚至数字中间（如 "left": 20⏎1、"峡谷岩壁⏎的环抱姿态"），标准解析报
 * “Bad control character” 或 “Expected ',' or '}'”。依次尝试：原样 → 删掉控制字符（还原被折断的
 * 数字和文字）→ 控制字符换空格。
 */
export function parseLooseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch (first) {
    for (const replacement of ['', ' ']) {
      const cleaned = text.replace(/[\u0000-\u001F]/g, replacement);
      if (cleaned === text) break;
      try {
        return JSON.parse(cleaned);
      } catch {
        // 换下一种
      }
    }
    throw first;
  }
}

/** 从模型回答里取出 OCR 行：容忍 ```json 代码块、前后说明文字和控制字符 */
export function extractOcrLines(content: string): any[] {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) return [];
  const lines = parseLooseJson(match[0])?.lines;
  return Array.isArray(lines) ? lines : [];
}

/** 视觉模型 OCR；strict 模式要求逐字照抄、不纠正错别字（用于校验） */
async function ocrLines(image: Buffer, strict = false): Promise<Array<{ text: string; box: number[] }>> {
  const config = await resolveApiConfig('system');
  if (!config.apiKey) throw new Error('未配置模型 API 凭证，无法识别图中文字');
  const base = config.baseUrl.replace(/\/+$/, '').replace(/\/(v1beta|v1)$/, '');
  const small = await sharp(image).resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  const instruction = strict
    ? '逐字照抄图片中的文字，严格按看到的字形输出：不要纠正错别字、不要根据语义猜测，看不清或字形不规范的字用"？"代替。只输出 JSON：{"lines":[{"text":"原文","left":0,"top":0,"right":0,"bottom":0}]}，坐标归一化到 0~1000。'
    : '识别图片中所有排版文字（海报标题、副标题、卖点文案等，忽略画中画、书本、屏幕上的小字）。只输出 JSON：{"lines":[{"text":"原文","left":0,"top":0,"right":0,"bottom":0}]}，left/right 为该行文字左右边缘的横坐标，top/bottom 为上下边缘的纵坐标，均归一化到 0~1000（横坐标相对图片宽度，纵坐标相对图片高度）。';

  const callOnce = () =>
    withRetry(async () => {
      const res = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: OCR_MODEL,
          temperature: 0,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: instruction },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${small.toString('base64')}` } }
            ]
          }]
        }),
        signal: AbortSignal.timeout(120_000)
      });
      if (!res.ok) throw new Error(`OCR 请求失败 HTTP ${res.status}`);
      return parseLooseJson(await res.text());
    });

  // 模型偶尔在 JSON 字符串里输出原始控制字符（2026-11-17 线上 “Bad control character in string literal”），
  // 宽松解析仍失败就再识别一次（只是便宜的文本模型，生图还没开始）
  let lines: any[] | null = null;
  for (let attempt = 1; attempt <= 2 && !lines; attempt++) {
    try {
      const json: any = await callOnce();
      lines = extractOcrLines(json?.choices?.[0]?.message?.content || '');
    } catch (err: any) {
      if (attempt === 2 || !/JSON|control character|Unexpected token/i.test(err?.message || '')) {
        throw /JSON|control character|Unexpected token/i.test(err?.message || '')
          ? new Error('文字识别结果格式异常，请重试（还没有调用生图模型，未扣生图费用）')
          : err;
      }
      console.warn('[ImageTextEdit] OCR 返回无法解析，重试一次:', err?.message);
    }
  }
  return (lines || [])
    .map((l: any) => ({ text: String(l.text || ''), box: [Number(l.left), Number(l.top), Number(l.right), Number(l.bottom)] }))
    .filter((l: any) => l.text && l.box.every((v: number) => Number.isFinite(v)));
}

function toPixelLines(lines: Array<{ text: string; box: number[] }>, W: number, H: number): OcrLine[] {
  return lines.map(l => ({
    text: l.text,
    left: Math.round((Math.min(l.box[0], l.box[2]) / 1000) * W),
    right: Math.round((Math.max(l.box[0], l.box[2]) / 1000) * W),
    top: Math.round((Math.min(l.box[1], l.box[3]) / 1000) * H),
    bottom: Math.round((Math.max(l.box[1], l.box[3]) / 1000) * H)
  }));
}

/** 按新旧整行字数比例横向放宽编辑区域，上下不越过相邻文字行 */
export function computeEditRect(target: OcrLine, lines: OcrLine[], expectedLine: string, W: number, H: number): Rect {
  const boxW = Math.max(8, target.right - target.left);
  const boxH = Math.max(8, target.bottom - target.top);
  const ratio = Math.max(1, normalizeText(expectedLine).length / Math.max(1, normalizeText(target.text).length));
  const left = Math.max(0, target.left - Math.round(boxW * 0.08));
  let top = Math.max(0, target.top - Math.round(boxH * 0.25));
  let bottom = Math.min(H, target.bottom + Math.round(boxH * 0.25));
  const right = Math.min(W, target.left + Math.round(boxW * ratio + boxW * 0.2));

  for (const other of lines) {
    if (other === target) continue;
    const overlapsX = other.left < right && other.right > left;
    if (!overlapsX) continue;
    if (other.top >= target.bottom) bottom = Math.min(bottom, other.top - 6);
    if (other.bottom <= target.top) top = Math.max(top, other.bottom + 6);
  }
  return { left, top, width: Math.max(8, right - left), height: Math.max(8, bottom - top) };
}

/** 图像模型支持的画幅比例 */
const ASPECT_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];

/** 取与原图最接近的画幅比例。不传时网关会用默认比例，模型会把整张图重新构图到那个比例，局部回贴就会错位 */
export function closestAspectRatio(W: number, H: number): string {
  const target = Math.log(W / H);
  let best = ASPECT_RATIOS[0], bestDiff = Infinity;
  for (const r of ASPECT_RATIOS) {
    const [a, b] = r.split(':').map(Number);
    const diff = Math.abs(Math.log(a / b) - target);
    if (diff < bestDiff) { bestDiff = diff; best = r; }
  }
  return best;
}

async function callImageEdit(params: { model: string; prompt: string; image: Buffer; mask?: Buffer; userId: string; aspectRatio: string; timeoutMs?: number; extraImages?: Array<{ data: Buffer; role: string }> }): Promise<Buffer> {
  const gatewayUrl = `http://127.0.0.1:${process.env.PORT || 3000}/api/gateway/generate-image`;
  const res = await fetch(gatewayUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...internalGatewayHeaders(params.userId) },
    body: JSON.stringify({
      model: params.model,
      prompt: params.prompt,
      generationIntent: 'image_edit',
      aspectRatio: params.aspectRatio,
      resolution: '2K',
      images: [
        { data: `data:image/png;base64,${params.image.toString('base64')}`, role: 'composition_reference' },
        ...(params.extraImages || []).map(x => ({ data: `data:image/jpeg;base64,${x.data.toString('base64')}`, role: x.role }))
      ],
      ...(params.mask ? { mask: { data: params.mask.toString('base64'), mimeType: 'image/png' } } : {}),
      userUuid: params.userId,
      userId: params.userId
    }),
    signal: AbortSignal.timeout(params.timeoutMs ?? 240_000)
  });
  const data: any = await res.json();
  if (!res.ok || data.error || data.success === false) {
    const msg = data.error?.message || (typeof data.error === 'string' ? data.error : '') || data.message || `HTTP ${res.status}`;
    throw new Error(`${params.model} 改字失败：${msg}`);
  }
  const part = data.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data || p?.inline_data?.data);
  const out: string | undefined =
    data.imageUrl || data.data?.[0]?.url || data.data?.[0]?.b64_json || data.images?.[0]?.data || part?.inlineData?.data || part?.inline_data?.data;
  if (!out) throw new Error(`${params.model} 未返回图片`);
  if (out.startsWith('http')) return Buffer.from(await (await fetch(out, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
  return Buffer.from(out.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
}

/**
 * 估计模型输出相对原图的缩放与平移。图像编辑模型经常返回比例略有不同、整体偏移几像素的画面，
 * 不对齐直接回贴就会出现错位色块。做法：两图缩到 256 宽的灰度图，排除编辑带后，
 * 在缩放 0.94~1.06、平移 ±10 像素的范围内找差异最小的组合，再换算回原尺寸。
 */
async function estimateAlignment(base: Buffer, edited: Buffer, band: Rect, W: number, H: number) {
  const SW = 256;
  const k = SW / W;
  const SH = Math.max(1, Math.round(H * k));
  const g = async (buf: Buffer) => sharp(buf).resize(SW, SH, { fit: 'fill' }).grayscale().raw().toBuffer();
  const [ga, gb] = await Promise.all([g(base), g(edited)]);
  const bx0 = band.left * k - 4, bx1 = (band.left + band.width) * k + 4;
  const by0 = band.top * k - 4, by1 = (band.top + band.height) * k + 4;
  const score = (s: number, dx: number, dy: number) => {
    let sum = 0, n = 0;
    for (let y = 2; y < SH - 2; y += 2) {
      for (let x = 2; x < SW - 2; x += 2) {
        if (x >= bx0 && x <= bx1 && y >= by0 && y <= by1) continue;
        // aligned(x, y) = edited((x - dx) / s, (y - dy) / s)
        const sx = Math.round((x - dx) / s), sy = Math.round((y - dy) / s);
        if (sx < 0 || sy < 0 || sx >= SW || sy >= SH) continue;
        sum += Math.abs(ga[y * SW + x] - gb[sy * SW + sx]);
        n++;
      }
    }
    return n > 0 ? sum / n : Infinity;
  };
  let best = { s: 1, dx: 0, dy: 0, err: score(1, 0, 0) };
  const identityErr = best.err;
  for (let s = 0.94; s <= 1.0601; s += 0.01) {
    for (let dx = -10; dx <= 10; dx++) {
      for (let dy = -10; dy <= 10; dy++) {
        const err = score(s, dx, dy);
        if (err < best.err) best = { s, dx, dy, err };
      }
    }
  }
  // 粗搜后在最优点附近做亚像素细化（缩放步长 0.002、平移 0.25）
  const coarse = best;
  for (let s = coarse.s - 0.01; s <= coarse.s + 0.0101; s += 0.002) {
    for (let dx = coarse.dx - 1; dx <= coarse.dx + 1; dx += 0.25) {
      for (let dy = coarse.dy - 1; dy <= coarse.dy + 1; dy += 0.25) {
        const err = score(s, dx, dy);
        if (err < best.err) best = { s, dx, dy, err };
      }
    }
  }
  return { scale: best.s, dx: best.dx / k, dy: best.dy / k, err: best.err, identityErr };
}

/**
 * 回贴：先把模型输出对齐到原图，再找出编辑带内真正发生变化的区域（新旧文字及模型顺带重画的背景），
 * 做闭运算与大半径羽化后作为蒙版，只把这部分贴回原图。变化区域以外保留原图像素，
 * 因此画面其他部分（产品、家具）不会被模型的整体重绘带偏，也不会出现矩形色块。
 * 返回 null 表示编辑带内没有明显变化。
 */
export async function compositeAligned(
  base: Buffer,
  edited: Buffer,
  rect: Rect,
  W: number,
  H: number
): Promise<{ buffer: Buffer; box: Rect; alignment: { scale: number; dx: number; dy: number; err: number; identityErr: number } } | null> {
  // 编辑带：原编辑区域在同一水平带内向右放宽一倍，容纳写得更宽的新文字；上下不越过编辑区域（已避开相邻文字行）
  const band: Rect = { left: rect.left, top: rect.top, width: Math.min(W - rect.left, rect.width * 2), height: rect.height };

  const editedFill = await sharp(edited).resize(W, H, { fit: 'fill' }).removeAlpha().png().toBuffer();
  const alignment = await estimateAlignment(base, editedFill, band, W, H);
  const { scale, dx, dy } = alignment;

  const a = await sharp(base).removeAlpha().raw().toBuffer();
  const RW = Math.round(W * scale), RH = Math.round(H * scale);
  const r = await sharp(editedFill).resize(RW, RH, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const ox = Math.round(dx), oy = Math.round(dy);
  // 对齐后的模型输出：超出范围的像素用原图补
  const b = Buffer.from(a);
  for (let y = 0; y < H; y++) {
    const sy = y - oy;
    if (sy < 0 || sy >= RH) continue;
    for (let x = 0; x < W; x++) {
      const sx = x - ox;
      if (sx < 0 || sx >= RW) continue;
      const i = (y * W + x) * 3, j = (sy * RW + sx) * 3;
      b[i] = r[j]; b[i + 1] = r[j + 1]; b[i + 2] = r[j + 2];
    }
  }

  // 编辑带内的变化像素
  const DIFF = 28;
  const changed = new Uint8Array(W * H * 3);
  let minX = W, maxX = -1, minY = H, maxY = -1, hits = 0;
  for (let y = band.top; y < band.top + band.height; y++) {
    for (let x = band.left; x < band.left + band.width; x++) {
      const p = y * W + x, i = p * 3;
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      if (d > DIFF) {
        changed[i] = changed[i + 1] = changed[i + 2] = 255;
        hits++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (hits < 30) return null;

  // 闭运算把笔画连成块（盖住抗锯齿边缘与旧字残影），再大半径羽化消除边界
  const R = Math.max(6, Math.round(rect.height * 0.08));
  const maskImg = await sharp(changed, { raw: { width: W, height: H, channels: 3 } })
    .erode(R) // 注意：sharp 的 erode 对白色前景是扩张（dilate 反而会收缩白色区域）
    .blur(R * 0.8)
    .extractChannel(0)
    .raw()
    .toBuffer();
  // 蒙版在编辑带内侧渐隐到 0，带外完全保留原图（避免羽化溢出到相邻文字行产生重影）
  const FADE = R;
  const out = Buffer.alloc(a.length);
  for (let y = 0, p = 0; y < H; y++) {
    for (let x = 0; x < W; x++, p++) {
      const i = p * 3;
      let t = maskImg[p] / 255;
      if (t > 0) {
        const inside = Math.min(x - band.left, band.left + band.width - 1 - x, y - band.top, band.top + band.height - 1 - y);
        t = inside < 0 ? 0 : t * Math.min(1, (inside + 1) / FADE);
      }
      out[i] = Math.round(a[i] * (1 - t) + b[i] * t);
      out[i + 1] = Math.round(a[i + 1] * (1 - t) + b[i + 1] * t);
      out[i + 2] = Math.round(a[i + 2] * (1 - t) + b[i + 2] * t);
    }
  }
  const PAD = 6;
  const box: Rect = {
    left: Math.max(0, minX - PAD),
    top: Math.max(0, minY - PAD),
    width: Math.min(W, maxX + PAD + 1) - Math.max(0, minX - PAD),
    height: Math.min(H, maxY + PAD + 1) - Math.max(0, minY - PAD)
  };
  return { buffer: await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), box, alignment };
}

/** 放大裁切新文字区域后逐字识别，避免整图识别把错字“自动纠正”为正确字 */
async function verifyText(image: Buffer, box: Rect, W: number, H: number, expectedLine: string): Promise<{ ok: boolean; recognized: string }> {
  const pad = Math.round(box.height * 0.3);
  const crop = {
    left: Math.max(0, box.left - pad),
    top: Math.max(0, box.top - pad),
    width: Math.min(W - Math.max(0, box.left - pad), box.width + pad * 2),
    height: Math.min(H - Math.max(0, box.top - pad), box.height + pad * 2)
  };
  const zoomed = await sharp(image).extract(crop).resize({ height: 480, withoutEnlargement: false }).png().toBuffer();
  const lines = await ocrLines(zoomed, true);
  const recognized = lines.map(l => l.text).join('');
  return { ok: normalizeText(recognized).includes(normalizeText(expectedLine)), recognized };
}

async function saveResultImage(image: Buffer): Promise<{ imageUrl: string; objectKey: string }> {
  const webp = await sharp(image).webp({ quality: 93 }).toBuffer();
  const objectKey = `text-edit-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.webp`;
  persistAssetToDisk(objectKey, `data:image/webp;base64,${webp.toString('base64')}`, 'image/webp');
  try {
    const { error } = await supabaseAdmin.storage.from(ASSET_BUCKET).upload(`canvas-edits/${objectKey}`, webp, { contentType: 'image/webp', upsert: true });
    if (!error) {
      const { data } = supabaseAdmin.storage.from(ASSET_BUCKET).getPublicUrl(`canvas-edits/${objectKey}`);
      if (data?.publicUrl) return { imageUrl: data.publicUrl, objectKey };
    }
  } catch {
    // 云端不可用时使用本地资源地址
  }
  return { imageUrl: `/api/canvases/assets/${objectKey}`, objectKey };
}

export async function editImageText(input: ImageTextEditInput): Promise<ImageTextEditResult> {
  const newText = input.newText?.trim();
  if (!newText) throw new Error('缺少要改成的文字');
  if (looksLikeEditInstruction(newText)) {
    throw new Error(
      '“改图中文字”一次只改一行：newText 要填改成的那一行文字本身，并用 oldText 指明被替换的原文。' +
        '要改多处请逐行分别修改；要按描述调整画面请用整体修改。本次没有调用生图模型，未扣费。'
    );
  }
  const userId = input.userId || 'system';

  const { buffer: rawBuffer } = await VideoSourceImageResolver.loadImageBuffer(input.imageUrl);
  // 统一为不超过 2048 的 PNG：模型输入与回贴都在这个尺寸上进行
  const base = await sharp(rawBuffer).rotate().resize(MAX_EDGE, MAX_EDGE, { fit: 'inside', withoutEnlargement: true }).removeAlpha().png().toBuffer();
  const meta = await sharp(base).metadata();
  const W = meta.width!, H = meta.height!;

  const lines = toPixelLines(await ocrLines(base), W, H);
  if (lines.length === 0) throw new Error('图中没有识别到可修改的文字');

  const oldText = input.oldText?.trim();
  const target = oldText
    ? lines
        .filter(l => normalizeText(l.text).includes(normalizeText(oldText)))
        .sort((p, q) => (q.bottom - q.top) - (p.bottom - p.top))[0]
    : [...lines].sort((p, q) => (q.bottom - q.top) - (p.bottom - p.top))[0];
  if (!target) {
    throw new Error(`图中没有找到文字「${oldText}」，识别到的文字有：${lines.map(l => `「${l.text}」`).join('、')}`);
  }
  const expectedLine = oldText ? replaceLoose(target.text, oldText, newText) : newText;
  if (expectedLine === null) {
    throw new Error(`在「${target.text}」里没法定位原文「${oldText}」，本次没有调用生图模型，未扣费`);
  }
  // 改完和原来一样（多半是原文没对上）：不能把“改成自己”交给生图模型，白扣费还显示“已校验”
  if (normalizeText(expectedLine) === normalizeText(target.text)) {
    throw new Error(`「${target.text}」改完和原来一样，没有需要修改的内容，本次没有调用生图模型，未扣费`);
  }
  const rect = computeEditRect(target, lines, expectedLine, W, H);

  // 遮罩（OpenAI 约定：透明 = 允许修改）；Gemini 系列作为提示图使用
  const hole = await sharp({ create: { width: rect.width, height: rect.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const mask = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } })
    .composite([{ input: hole, left: rect.left, top: rect.top, blend: 'dest-in' as any }])
    .png()
    .toBuffer();

  const otherLines = lines.filter(l => l !== target).map(l => `「${l.text}」`).join('、');
  const prompt =
    `只修改画面中的这一行文字：把「${target.text}」改为「${expectedLine}」。` +
    `新文字沿用原文字完全相同的字体风格、字重、颜色和对齐起点，每个字的高度与宽度都和原文字一致（不要放大或缩小），字数增加时只向右延伸，自然融入原有背景。` +
    (otherLines ? `其他文字${otherLines}保持不变。` : '') +
    `画面中所有其他内容（产品、家具、墙面、光线、构图）必须与原图完全一致，不得改动。第二张图是修改区域遮罩：透明区域为允许修改的位置。`;

  const aspectRatio = closestAspectRatio(W, H);
  let best: { buffer: Buffer; model: string; recognized: string } | null = null;
  let attempts = 0;
  let recomposed = 0;
  let lastError: any = null;
  for (const model of ATTEMPT_PLAN) {
    attempts++;
    try {
      const edited = await callImageEdit({ model, prompt, image: base, mask, userId, aspectRatio });
      const composed = await compositeAligned(base, edited, rect, W, H);
      if (!composed) {
        console.warn(`[ImageTextEdit] ${model} made no visible change in the edit region`);
        continue;
      }
      const al = composed.alignment;
      console.log(`[ImageTextEdit] ${model} alignment scale=${al.scale.toFixed(3)} dx=${al.dx.toFixed(1)} dy=${al.dy.toFixed(1)} err=${al.err.toFixed(2)} (identity ${al.identityErr.toFixed(2)})`);
      // 对齐后编辑带以外仍差异很大：模型重新构图了整张画面，局部回贴会出现重影，这一版不能用
      if (al.err > MAX_ALIGN_ERR) {
        recomposed++;
        console.warn(`[ImageTextEdit] ${model} recomposed the whole image (err ${al.err.toFixed(2)} > ${MAX_ALIGN_ERR}), retrying`);
        continue;
      }
      const check = await verifyText(composed.buffer, composed.box, W, H, expectedLine);
      console.log(`[ImageTextEdit] ${model}: expected "${expectedLine}", recognized "${check.recognized}", ok=${check.ok}`);
      if (check.ok) {
        const saved = await saveResultImage(composed.buffer);
        return { ...saved, model, originalLine: target.text, expectedLine, verified: true, recognizedLine: check.recognized, attempts };
      }
      if (!best) best = { buffer: composed.buffer, model, recognized: check.recognized };
    } catch (err: any) {
      lastError = err;
      console.warn(`[ImageTextEdit] ${model} attempt failed:`, err?.message || err);
    }
  }

  if (!best && recomposed > 0) throw new Error('模型多次重绘了整张画面，无法只改这行文字，请稍后重试');
  if (!best && lastError) throw lastError;
  if (!best) throw new Error('两个模型都未能完成改字，请稍后重试');
  // 都没通过逐字校验：仍返回最接近的一版，由界面提示用户核对
  const saved = await saveResultImage(best.buffer);
  return { ...saved, model: best.model, originalLine: target.text, expectedLine, verified: false, recognizedLine: best.recognized, attempts };
}

export interface ImageInstructionEditResult {
  imageUrl: string;
  objectKey: string;
  model: string;
  attempts: number;
  /** 涉及人物的修改：出图后视觉复核的结果 */
  personReview?: PersonReviewOutcome;
  /** 换茶几：换成的这一款（tableStyle 写回海报概念） */
  table?: { tableStyle: string; label: string };
}

export interface PersonReviewOutcome {
  /** 是否真的做了复核（视觉模型不可用时为 false） */
  checked: boolean;
  /** 复核不合格后是否自动重出了一次 */
  retried: boolean;
  /** 最终返回的这张图仍存在的问题（中文短句），空数组表示通过 */
  issues: string[];
}

/**
 * 修改要求是否在画面里加入 / 调整人物。只是“去掉人物”的不算。
 * 涉及人物时要追加 PERSON_EDIT_RULES，并在出图后复核。
 */
export function involvesPerson(instruction: string): boolean {
  const text = String(instruction || '');
  const personWord = /人物|模特|女性|男性|女士|男士|女生|男生|女孩|男孩|老人|孩子|一家|夫妻|情侣|躺靠|半躺|倚靠|躺在|坐在|入座/;
  if (!personWord.test(text)) return false;
  // 只是去掉人物：去掉这些短语后不再提到人物就不算
  const stripped = text.replace(/(移除|去掉|去除|删除|删掉|不要|不需要|拿掉)(画面中的|画面里的|现有的?|所有的?)?(人物|模特|人)/g, '');
  return personWord.test(stripped);
}

/** 画面里有人物坐 / 躺在沙发上时的固定规则：抱枕、坐的位置、人体结构 */
export const PERSON_EDIT_RULES =
  '[人物规则] ' +
  '1. 抱枕：人物所坐的座位上、人物身边的扶手上、和人物相邻的座位上都不要有抱枕；整张沙发最多保留 1 个抱枕，放在离人物最远的那一端座位，原图其余抱枕全部去掉。' +
  '2. 坐的位置：人物只占一个座位，坐在这个座位的正中——臀部落在这一块座垫的左右中线上，背靠这个座位自己的靠背，头靠这个座位的头枕；身体不要跨在两块座垫之间的拼缝上，头不要靠在两个头枕之间。脚托打开时就坐在脚托打开的那个座位上，双腿放在这个座位的脚托上。' +
  '3. 人体：画面里的人物结构完整正常——两只胳膊、两只手，每只手都连着自己的手臂，手指数量正常；扶手、靠背、座面和茶几上不要出现多余的手、手臂或腿。' +
  '4. 沙发结构：座位数量、扶手箱、每个座位脚托的收起 / 伸出状态都和原图一致——不要为了放人物去打开别的座位的脚托，不要新增扶手箱、边几或座位；道具放在原图已有的扶手箱上。';

/** 要求里要人物坐 / 躺在打开的功能位（脚托伸出的座位）上 */
export function wantsFunctionSeat(instruction: string): boolean {
  return /功能位|脚托|躺椅位|电动位|伸展位/.test(String(instruction || ''));
}

export interface OpenSeat {
  seats: number;
  /** 脚托伸出的座位，从左数，1 开始 */
  open: number[];
  /** 第一个伸出座位的框（0–1000 归一化 [ymin,xmin,ymax,xmax]） */
  box?: number[];
}

const OPEN_SEAT_PROMPT =
  '这是一张沙发产品图。请从画面左到右逐个描述沙发的每一个座位（多人位沙发的每块座垫、独立的单人椅都各算一个座位），说明每个座位下方的脚托是收起还是已经向前伸出。最后一行只输出 JSON：{"seats":座位总数,"open":[脚托已伸出的座位序号，从左数，从 1 开始],"box_2d":[ymin,xmin,ymax,xmax] 第一个脚托伸出的座位（含伸出的脚托）的框，0–1000 归一化整数；没有伸出的就给 null}';

/** 把视觉模型的回答整理成 OpenSeat；没有伸出的脚托或回答不合法返回 null */
export function parseOpenSeat(obj: any): OpenSeat | null {
  const seats = Math.round(Number(obj?.seats));
  if (!Number.isFinite(seats) || seats < 1 || seats > 8) return null;
  const open = (Array.isArray(obj?.open) ? obj.open : [])
    .map((v: any) => Math.round(Number(v)))
    .filter((v: number) => Number.isFinite(v) && v >= 1 && v <= seats);
  if (!open.length) return null;
  const box = Array.isArray(obj?.box_2d) && obj.box_2d.length === 4 && obj.box_2d.every((v: any) => Number.isFinite(Number(v))) ? obj.box_2d.map(Number) : undefined;
  return { seats, open: [...new Set<number>(open)].sort((a, b) => a - b), box };
}

/** 原图里哪个座位的脚托已经伸出，写成改图模型能照做的位置描述 */
export function openSeatHint(seat: OpenSeat): string {
  const k = seat.open[0];
  const side = k === seat.seats ? '，也就是最右端那个座位' : k === 1 ? '，也就是最左端那个座位' : '';
  const span = seat.box ? `，在画面横向约 ${Math.round(seat.box[1] / 10)}%–${Math.round(seat.box[3] / 10)}% 的位置` : '';
  return (
    `[功能位] 原图沙发从左到右共 ${seat.seats} 个座位，脚托已经伸出的是从左数第 ${k} 个座位${side}${span}。` +
    `人物必须坐 / 半躺在这个座位上，双腿放在这个座位已伸出的脚托上，并去掉这个座位上的抱枕；其他座位的脚托保持收起，不要另外打开。`
  );
}

async function locateOpenSeat(image: Buffer, userId: string): Promise<OpenSeat | null> {
  try {
    const small = (await sharp(image).resize(1280, 1280, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()).toString('base64');
    const r = await chatCompletionText({ prompt: OPEN_SEAT_PROMPT, images: [{ mimeType: 'image/jpeg', data: small }], temperature: 0, userId, models: ['gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-astra'], timeoutMs: 30_000 });
    return parseOpenSeat(parseLastJson(r.text));
  } catch (err: any) {
    console.warn('[ImageInstructionEdit] 功能位定位失败:', err?.message || err);
    return null;
  }
}

/**
 * 人物复核：三个问题分开问、并行跑。一次问全三项时模型常漏判（2026-12-05 用画布 d5be503f 的
 * 听竹/雪绵/昼屿修改图实测），分开问并让模型先描述再给 JSON 准确得多。
 * 手：gpt-6.1-sol 与 gpt-6-astra 各看一遍，任一看到多余的手就算（漏判比误判代价大）。
 */
const PERSON_REVIEW_QUESTIONS = {
  hand:
    '这是从沙发海报里裁出的人物局部（也可能是整张海报），人物坐或躺在沙发上。请仔细数画面里出现的每一只人手（包括扶手上、靠背上、座面上、茶几上的）。逐只说明它在哪里、是否通过手臂连着人物的身体。最后一行只输出 JSON：{"person":画面里有没有人物 true 或 false,"attached":连着身体的手的数量,"detached":不连着人物手臂的手的数量}',
  pillow:
    '这是一张沙发海报，画面里有人物坐或躺在沙发上。先说明人物坐在哪个座位，再列出画面里每一个抱枕 / 靠垫所在的位置。人物所坐的座位上、人物身边紧挨着的扶手上、或与人物相邻的下一个座位上有抱枕，就算“身边有抱枕”。最后一行只输出 JSON：{"near":true 或 false}',
  seam:
    '这是一张沙发海报，画面里有人物坐或躺在沙发上。多人位沙发由几块独立座垫拼成，相邻座垫之间有一条拼缝，每个座位有自己的靠背和头枕。请先描述：人物的臀部落在哪一块座垫上、在这块座垫的中间还是边缘；人物的后背和头靠在哪个靠背 / 头枕上，是否正好跨在两个靠背之间。最后一行只输出 JSON：{"onSeam":true 或 false}（臀部或后背明显跨在两块座垫 / 两个靠背之间填 true；单人椅填 false）'
};

/**
 * 沙发结构 / 功能位复核：原图和修改图一起给模型比。改图模型会为了放人物另开一个脚托、凭空加扶手箱
 * （2026-12-07 雪序：人物坐到三人位第 2 座、新开了脚托，真正打开的第 3 座没人）。
 */
export function structureReviewPrompt(seat: OpenSeat | null): string {
  return (
    '图1 是修改前的原图，图2 是修改后的图（加了人物等）。只比较沙发本身：请先分别描述两张图里沙发从左到右有几个座位、几个扶手箱 / 茶几位、哪几个座位的脚托是伸出的；' +
    (seat ? `再说明人物在图2里坐在从左数第几个座位、双腿是否放在这个座位伸出的脚托上（原图脚托伸出的是从左数第 ${seat.open.join('、')} 个座位）。` : '再说明人物在图2里坐在从左数第几个座位。') +
    '最后一行只输出 JSON：{"structureSame":沙发的座位数、扶手箱、脚托伸出的位置是否与原图一致 true/false,"personSeat":人物坐的座位从左数序号,"onOpenSeat":人物是否坐在原图里脚托已伸出的那个座位上 true/false}'
  );
}

const PERSON_BOX_PROMPT =
  '框出画面里坐或躺在沙发上的人物，连同她身体两侧紧挨着的沙发扶手 / 靠背一起框进来。最后一行只输出 JSON：{"box_2d":[ymin,xmin,ymax,xmax]}，坐标为 0–1000 的归一化整数。';

/** 按 0–1000 归一化的 box_2d 把人物区域放大 1.3 倍裁出来（1280 内 JPEG）；框不合法返回 null */
export async function cropPersonRegion(image: Buffer, box: any): Promise<Buffer | null> {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((v: any) => Number.isFinite(Number(v)))) return null;
  const [y0, x0, y1, x1] = box.map(Number);
  if (x1 <= x0 || y1 <= y0) return null;
  const meta = await sharp(image).metadata();
  const W = meta.width!, H = meta.height!;
  const w = ((x1 - x0) * W / 1000) * 1.3, h = ((y1 - y0) * H / 1000) * 1.3;
  const cx = ((x0 + x1) / 2) * W / 1000, cy = ((y0 + y1) / 2) * H / 1000;
  const left = Math.max(0, Math.round(cx - w / 2)), top = Math.max(0, Math.round(cy - h / 2));
  const width = Math.min(W - left, Math.round(w)), height = Math.min(H - top, Math.round(h));
  if (width < 32 || height < 32) return null;
  return sharp(image).extract({ left, top, width, height }).resize(1280, 1280, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer();
}

/** 取模型回答里最后一个 JSON 对象（前面允许有描述文字、代码块）；取不到返回 null */
export function parseLastJson(text: string): any | null {
  const cleaned = String(text || '').replace(/```json|```/g, '');
  const all = cleaned.match(/\{[^{}]*\}/g);
  if (!all?.length) return null;
  try {
    const obj = parseLooseJson(all[all.length - 1]);
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

export interface PersonReviewAnswers {
  /** 每个看手的模型各一个回答 */
  hand: Array<any | null>;
  pillow: any | null;
  seam: any | null;
  /** 原图对比：沙发结构是否一致、人物是否在功能位上（没比就不填） */
  structure?: any | null;
  /** 要求里要人物坐功能位，且原图里确实有伸出的脚托 */
  checkOpenSeat?: boolean;
}

/** 把几个问题的回答合成问题列表；全都没拿到回答返回 null（当作没复核） */
export function personReviewIssues(a: PersonReviewAnswers): string[] | null {
  const hands = a.hand.filter(Boolean);
  if (!hands.length && !a.pillow && !a.seam) return null;
  const yes = (v: any) => v === true || v === 'true';
  const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  if (hands.length && hands.every(h => h.person === false || h.person === 'false')) return ['画面里没有出现人物'];
  const issues: string[] = [];
  // 一个人最多两只手；画面里多人时 attached 会超过 2，只看 detached
  if (hands.some(h => num(h.detached) > 0)) issues.push('出现了多余的手或肢体');
  if (a.pillow && yes(a.pillow.near)) issues.push('人物身边还有抱枕');
  if (a.seam && yes(a.seam.onSeam)) issues.push('人物坐在两个座位之间的拼缝上');
  const no = (v: any) => v === false || v === 'false';
  if (a.checkOpenSeat && a.structure && no(a.structure.onOpenSeat)) issues.push('人物没有坐在脚托已伸出的那个座位上');
  if (a.structure && no(a.structure.structureSame)) issues.push('沙发结构被改了（座位、扶手箱或脚托和原图不一致）');
  return issues;
}

export async function reviewPersonEdit(image: Buffer, userId: string, ctx: { original?: Buffer; openSeat?: OpenSeat | null } = {}): Promise<string[] | null> {
  try {
    const small = (await sharp(image).resize(1280, 1280, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()).toString('base64');
    const ask = async (prompt: string, models: string[]) => {
      try {
        const r = await chatCompletionText({ prompt, images: [{ mimeType: 'image/jpeg', data: small }], temperature: 0, userId, models, timeoutMs: 45_000 });
        return parseLastJson(r.text);
      } catch (err: any) {
        console.warn('[ImageInstructionEdit] 人物复核单项失败:', err?.message || err);
        return null;
      }
    };
    // 看手要先把人物连同身边扶手裁出来放大再问：整张图里手太小，实测几乎都漏判
    const handImage = async () => {
      const box = parseLastJson(
        (await chatCompletionText({ prompt: PERSON_BOX_PROMPT, images: [{ mimeType: 'image/jpeg', data: small }], temperature: 0, userId, timeoutMs: 30_000 })).text
      )?.box_2d;
      const crop = await cropPersonRegion(image, box);
      return crop ? crop.toString("base64") : small;
    };
    const askHand = async (models: string[], data: string) => {
      try {
        const r = await chatCompletionText({ prompt: PERSON_REVIEW_QUESTIONS.hand, images: [{ mimeType: 'image/jpeg', data }], temperature: 0, userId, models, timeoutMs: 45_000 });
        return parseLastJson(r.text);
      } catch (err: any) {
        console.warn('[ImageInstructionEdit] 人物复核看手失败:', err?.message || err);
        return null;
      }
    };
    const handsP = handImage()
      .catch(() => small)
      .then(data => Promise.all([askHand(['gpt-6.1-sol', 'gpt-6-sol'], data), askHand(['gpt-6-astra'], data)]));
    const structureP = (async () => {
      if (!ctx.original) return null;
      try {
        const orig = (await sharp(ctx.original).resize(1280, 1280, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()).toString('base64');
        const r = await chatCompletionText({
          prompt: structureReviewPrompt(ctx.openSeat || null),
          images: [{ mimeType: 'image/jpeg', data: orig }, { mimeType: 'image/jpeg', data: small }],
          temperature: 0,
          userId,
          models: ['gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-astra'],
          timeoutMs: 45_000
        });
        return parseLastJson(r.text);
      } catch (err: any) {
        console.warn('[ImageInstructionEdit] 沙发结构复核失败:', err?.message || err);
        return null;
      }
    })();
    const [[handSol, handAstra], pillow, seam, structure] = await Promise.all([
      handsP,
      ask(PERSON_REVIEW_QUESTIONS.pillow, ['gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-astra']),
      ask(PERSON_REVIEW_QUESTIONS.seam, ['gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-astra']),
      structureP
    ]);
    const issues = personReviewIssues({ hand: [handSol, handAstra], pillow, seam, structure, checkOpenSeat: Boolean(ctx.openSeat) });
    console.info(`[ImageInstructionEdit] 人物复核：${issues ? issues.join('；') || '通过' : '未拿到结果'}`);
    return issues;
  } catch (err: any) {
    console.warn('[ImageInstructionEdit] 人物复核失败:', err?.message || err);
    return null;
  }
}

/**
 * 把原图底部 ratio 高度的一条（4/3 海报的细节栏）原样贴回改好的图上。
 * ratio 不在 (0, 0.5) 内时原样返回。edited 与 original 尺寸须相同。
 */
export async function keepBottomStrip(edited: Buffer, original: Buffer, ratio?: number): Promise<Buffer> {
  if (!ratio || !(ratio > 0 && ratio < 0.5)) return edited;
  const meta = await sharp(edited).metadata();
  const W = meta.width!, H = meta.height!;
  const top = Math.round(H * (1 - ratio));
  const strip = await sharp(original).resize(W, H, { fit: 'fill' }).extract({ left: 0, top, width: W, height: H - top }).png().toBuffer();
  return sharp(edited).composite([{ input: strip, left: 0, top }]).png().toBuffer();
}

/**
 * 按对话里的要求整体修改一张图（换背景、调光线、改氛围、加减道具等），产品本身必须保持不变。
 * 改字请用 editImageText（只重绘文字区域，更精确）。
 * 涉及人物时追加抱枕 / 坐位置 / 人体规则，出图后用视觉模型复核，结果放在 personReview 里。
 * fixIssues：上一次复核发现的问题（前端自动重出时带上），写进提示词要求这次改正。
 */
/**
 * 海报背景是室内高 / 中 / 低（贵族 / 绅士 / 美居调性）时，加人 / 换人自动补这档的样貌和服装，
 * 用户自己打字说“加个模特”也生效；要求里写了穿着就以要求为准。人数仍只有 1 位。
 */
export function tierPersonRule(tier?: string): string {
  if (!isLivingTier(tier)) return '';
  return `这张海报是${LIVING_TIER_LABEL[tier]}系列调性的客厅，画面里只有 1 位人物，样貌和服装按这档来（要求里另写了穿着、年龄时以要求为准）：${LIVING_TIER_PERSON[tier]}。`;
}

export async function editImageByInstruction(input: { imageUrl: string; instruction: string; userId?: string; fixIssues?: string[]; keepBottomRatio?: number; currentTableStyle?: string; sceneOnly?: boolean; livingTier?: string }): Promise<ImageInstructionEditResult> {
  const fix = (Array.isArray(input.fixIssues) ? input.fixIssues : [])
    .map(s => String(s || '').trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 4);
  const instruction = input.instruction?.trim();
  if (!instruction) throw new Error('缺少修改要求');
  const userId = input.userId || 'system';
  const { buffer: rawBuffer } = await VideoSourceImageResolver.loadImageBuffer(input.imageUrl);
  const base = await sharp(rawBuffer).rotate().resize(MAX_EDGE, MAX_EDGE, { fit: 'inside', withoutEnlargement: true }).removeAlpha().png().toBuffer();
  const meta = await sharp(base).metadata();
  const W = meta.width!, H = meta.height!;
  const aspectRatio = closestAspectRatio(W, H);
  const withPerson = involvesPerson(instruction);
  // 人物要坐功能位：先看原图里到底是哪个座位的脚托伸出，写成明确位置。只说“打开的功能位”时改图模型常坐错座位、另开一个脚托
  const openSeat = withPerson && wantsFunctionSeat(instruction) ? await locateOpenSeat(base, userId) : null;
  if (openSeat) console.info(`[ImageInstructionEdit] 功能位：共 ${openSeat.seats} 座，伸出的是第 ${openSeat.open.join('、')} 座`);
  // 换茶几（贵族 / 绅士 / 美居系列或随机）：先定下换成哪一款，系列款把商品图作为“搭配产品参考”一起给改图模型
  const swapReq = parseTableSwap(instruction);
  const tableSwap = swapReq ? await planTableSwap(swapReq, base, userId, input.currentTableStyle) : null;
  if (tableSwap) console.info(`[ImageInstructionEdit] 换茶几：${tableSwap.label}（${tableSwap.tableStyle}）`);
  // sceneOnly：传进来的是 4/3 海报的无字主场景，文字由排版另外叠加
  const buildPrompt = () =>
    (input.sceneOnly ? `按以下要求修改这张沙发场景照片：${instruction}。` : `按以下要求修改这张电商海报：${instruction}。`) +
    (withPerson ? PERSON_EDIT_RULES : '') +
    (withPerson ? tierPersonRule(input.livingTier) : '') +
    (openSeat ? openSeatHint(openSeat) : '') +
    (tableSwap ? tableSwap.prompt : '') +
    (fix.length ? `上一版出现了这些问题：${fix.join('；')}。这一次必须改正，同时严格遵守人物规则。` : '') +
    `必须遵守：画面中的家具产品（造型、比例、颜色、材质、缝线与结构细节）与原图完全一致，不得重画或变形；` +
    `要求里没有提到的内容（构图、机位、文字、其余道具）保持原样；保持原图画幅比例，写实摄影质感。` +
    (input.sceneOnly ? '这是一张没有任何文字的场景照片，不要添加任何文字、标题、字母、logo 或水印。' : '');

  let lastError: any = null;
  let attempts = 0;
  // Cloud Run 单次请求最多 300 秒：所有出图 + 复核总共不能超过，否则前端只会收到 504「upstream request timeout」。
  // 第一个模型最多给 170 秒，剩下的时间留给备用模型；剩余不足 40 秒就不再试了。
  const startedAt = Date.now();
  const BUDGET_MS = 270_000;
  const remainingMs = () => BUDGET_MS - (Date.now() - startedAt);

  let first: { buffer: Buffer; model: string } | null = null;
  for (const [i, model] of INSTRUCTION_EDIT_MODELS.entries()) {
    const remaining = remainingMs();
    if (remaining < 40_000) break;
    attempts++;
    const timeoutMs = i === 0 && INSTRUCTION_EDIT_MODELS.length > 1 ? Math.min(170_000, remaining - 20_000) : remaining - 20_000;
    try {
      const edited = await callImageEdit({ model, prompt: buildPrompt(), image: base, userId, aspectRatio, timeoutMs, extraImages: tableSwap?.image ? [{ data: tableSwap.image, role: 'secondary_product' }] : undefined });
      // 统一回原尺寸，便于在画布上与原图对比；4/3 海报的底部细节栏原样贴回（改图模型会把细节图和小字一起重画走样）
      first = { buffer: await keepBottomStrip(await sharp(edited).resize(W, H, { fit: 'cover' }).png().toBuffer(), base, input.keepBottomRatio), model };
      break;
    } catch (err: any) {
      lastError = err;
      console.warn(`[ImageInstructionEdit] ${model} attempt failed:`, err?.message || err);
    }
  }
  if (!first) {
    const timedOut = /timeout|aborted|TimeoutError/i.test(String(lastError?.message || lastError?.name || ''));
    throw lastError
      ? timedOut
        ? new Error('图片模型响应太慢（超过 4 分钟），这次没有改成。请稍后重试；如果连续超时，可能是网关繁忙。')
        : lastError
      : new Error('修改失败，请稍后重试');
  }

  if (!withPerson) {
    const saved = await saveResultImage(first.buffer);
    return { ...saved, model: first.model, attempts, ...(tableSwap ? { table: { tableStyle: tableSwap.tableStyle, label: tableSwap.label } } : {}) };
  }

  // 人物复核：多余的手 / 人物旁有抱枕 / 坐在拼缝上 / 沙发结构被改或没坐功能位（和原图对比）。
  // 不合格时不在这次请求里重出：一次出图约 2–3 分钟，同一请求里再出一张必超 Cloud Run 300 秒
  // （2026-12-06 实测重出超时）。由前端带着 fixIssues 另发一次请求重出。
  const issues = remainingMs() >= 15_000 ? await reviewPersonEdit(first.buffer, userId, { original: base, openSeat }) : null;
  const review: PersonReviewOutcome = { checked: issues !== null, retried: Boolean(fix.length), issues: issues || [] };
  const saved = await saveResultImage(first.buffer);
  return { ...saved, model: first.model, attempts, personReview: review, ...(tableSwap ? { table: { tableStyle: tableSwap.tableStyle, label: tableSwap.label } } : {}) };
}
