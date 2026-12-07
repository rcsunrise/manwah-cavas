import sharp from 'sharp';
import { chatCompletionText } from './chatFallback';

/**
 * 海报文案反推：用户在产品节点的标题框里写几个特点（如“电动 按摩 加热”），
 * 结合上传的产品图 / 细节实拍，让文本模型写出能直接放进 4/3 海报的标题和正文。
 * 模型和智能体对话默认模型一致（gpt-6 → 上游 gpt-6-astra），失败再换 sol。
 */

export const COPY_LIMITS = { name: 4, subtitle: 16, inspiration: 32, detailTitle: 7, detailDesc: 40 } as const;
export const COPY_MODELS = ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol'];

export type CopyKind = 'main' | 'detail';

export interface MainCopy {
  name: string;
  subtitle: string;
  inspiration: string;
}
export interface DetailCopy {
  title: string;
  desc: string;
}

const clip = (v: unknown, max: number) => Array.from(String(v ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

export function copyPrompt(kind: CopyKind, hints: string, opts: { hasDetailPhoto?: boolean; detailCount?: number } = {}): string {
  const h = clip(hints, 120);
  const hintBlock = h
    ? `用户写的产品特点（真实可信，要体现在文案里，可以写图里看不出的功能，如电动、按摩、加热）：「${h}」`
    : '用户没写特点：只根据图里看得见的造型、材质、功能来写。';
  const common = `你是家居品牌（沙发、功能椅）的文案。${hintBlock}
要求：中文；有语言美感但读得懂，不堆砌辞藻；不编参数、品牌、认证、材质承诺；用户没说、图里也看不出的功能不要写；不要出现英文、引号、书名号、emoji。`;
  if (kind === 'main') {
    return `${common}
看图写这款产品 4/3 海报的主文案：
- name：产品名，2–4 个汉字，有意象（如“曜境”“云栖”“暖拥”），和用户写的特点或产品气质相关，不要直白的“按摩沙发”“电动椅”。
- subtitle：副标题，一句完整的话，10–16 字（含标点），句号结尾，点出最主要的卖点，如“背部按摩，把休息调回自己的节奏。”。
- inspiration：灵感小字，12–24 字，说名字或造型的灵感来源，如“灵感源于柔和弧面与未来建筑的对话”。
最后一行只输出 JSON：{"name": "...", "subtitle": "...", "inspiration": "..."}`;
  }
  const two = (opts.detailCount || 3) >= 6;
  const photo = opts.hasDetailPhoto
    ? '图是这一格的细节实拍，文案写这张实拍拍到的部位。'
    : '这一格还没有实拍，图是整张产品图：挑和用户写的特点最相关的一个部位来写。';
  return `${common}
${photo}
写海报底部细节格的文案：
- title：4–6 个汉字的小标题，用意象或感受点出这个部位的功能，像产品文案的小标题，不要直白的部位名称；读者仍要能看出说的是哪个部位。如 宽厚扶手→「臂弯有度」、分段靠背→「层叠承托」、按摩靠背→「揉按舒展」。
- desc：${two ? '两个 4 字短语用“ · ”连接：先功能或工艺，再情绪感受，如“分段车缝 · 倚靠随心”。' : '三个 4 字短语用“ · ”连接，依次写 功能 · 工艺 · 情绪，如“可调头枕 · 精密车缝 · 倚靠随心”。'}
最后一行只输出 JSON：{"title": "...", "desc": "..."}`;
}

/** 取文本里最后一个 JSON 对象 */
function lastJson(text: string): any | null {
  const s = String(text || '');
  for (let end = s.lastIndexOf('}'); end >= 0; end = s.lastIndexOf('}', end - 1)) {
    for (let start = s.lastIndexOf('{', end); start >= 0; start = s.lastIndexOf('{', start - 1)) {
      try {
        return JSON.parse(s.slice(start, end + 1));
      } catch {
        /* 继续往前找 */
      }
    }
  }
  return null;
}

const stripQuotes = (v: unknown) => String(v ?? '').replace(/[「」『』“”"《》]/g, '').trim();

export function parseMainCopy(text: string): MainCopy | null {
  const j = lastJson(text);
  if (!j) return null;
  const name = clip(stripQuotes(j.name).replace(/[^一-龥]/g, ''), COPY_LIMITS.name);
  const subtitle = clip(stripQuotes(j.subtitle), COPY_LIMITS.subtitle);
  const inspiration = clip(stripQuotes(j.inspiration), COPY_LIMITS.inspiration);
  if (!name && !subtitle) return null;
  return { name, subtitle, inspiration };
}

export function parseDetailCopy(text: string): DetailCopy | null {
  const j = lastJson(text);
  if (!j) return null;
  const title = clip(stripQuotes(j.title).replace(/[^一-龥]/g, ''), COPY_LIMITS.detailTitle);
  const desc = clip(stripQuotes(j.desc).replace(/\s*[·•・]\s*/g, ' · '), COPY_LIMITS.detailDesc);
  if (!title && !desc) return null;
  return { title, desc };
}

export async function copyFromImage(input: {
  kind: CopyKind;
  image: Buffer;
  hints?: string;
  hasDetailPhoto?: boolean;
  detailCount?: number;
  userId?: string;
}): Promise<{ copy: MainCopy | DetailCopy; model: string }> {
  const small = await sharp(input.image, { failOn: 'none' }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const prompt = copyPrompt(input.kind, input.hints || '', { hasDetailPhoto: input.hasDetailPhoto, detailCount: input.detailCount });
  const r = await chatCompletionText({
    prompt,
    images: [{ mimeType: 'image/jpeg', data: small.toString('base64') }],
    temperature: 0.8,
    userId: input.userId,
    models: COPY_MODELS,
    timeoutMs: 60_000
  });
  const copy = input.kind === 'main' ? parseMainCopy(r.text) : parseDetailCopy(r.text);
  if (!copy) throw new Error('模型没有给出可用的文案，请再试一次');
  return { copy, model: r.model };
}
