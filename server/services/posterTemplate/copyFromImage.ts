import sharp from 'sharp';
import { chatCompletionText } from './chatFallback';
import { COPY_TONE, DETAIL_TITLE_RULE, INSPIRATION_RULE, SOFA_EYE, SUBTITLE_RULE, detailDescRule } from './sofaCopyStyle';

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

export function copyPrompt(kind: CopyKind, hints: string, opts: { hasDetailPhoto?: boolean; detailCount?: number; siblings?: string[] } = {}): string {
  const h = clip(hints, 120);
  const hintBlock = h
    ? `用户写的产品特点（真实可信，要体现在文案里，可以写图里看不出的功能，如电动、按摩、加热）：「${h}」`
    : '用户没写特点：只根据图里看得见的造型、材质、功能来写。';
  const common = `你是沙发品牌的海报文案，写法学同行的沙发海报：先看清这张沙发，再落笔。${hintBlock}
${SOFA_EYE}
要求：${COPY_TONE}`;
  if (kind === 'main') {
    return `${common}
写这款沙发 4/3 海报的主文案：
- name：产品名，两个汉字（用户特点里点名要更长的除外，最多四个字）。一个字取自这张沙发最显眼的造型、颜色或材质（弧、方、纹、墨、煦、岚、赤、砂），另一个字给它一个自然或空间的画面（月、湖、岸、谷、光、境）。如 黑色弧形扶手的皮沙发→「月弧」，焦糖色绒面→「煦岸」，米白真皮→「湖岚」，棕色皮面加弧线→「弧光」。不要直白的“按摩沙发”“电动沙发”；避开“云栖、栖云、云舒、云泊、暖阳”这类用滥的词，别动不动就用“云”。例子只学方法，不要照搬例子里的名字。
- subtitle：${SUBTITLE_RULE}
- inspiration：${INSPIRATION_RULE}
最后一行只输出 JSON：{"name": "...", "subtitle": "...", "inspiration": "..."}`;
  }
  const n = opts.detailCount || 3;
  const sib = (opts.siblings || []).map(x => clip(x, 60)).filter(Boolean);
  const sibBlock = sib.length
    ? `
同一张海报其他细节格已经写了：${sib.map(x => `「${x}」`).join('')}。这一格换一个说法和生活片刻，不要重复它们用过的场景和词（如别的格写了追剧、午后，这格就写别的）。`
    : '';
  const photo = opts.hasDetailPhoto
    ? '图是这一格的细节实拍，文案写这张实拍拍到的部位。'
    : '这一格还没有实拍，图是整张沙发：挑和用户写的特点最相关的一个部位来写。';
  return `${common}
${photo}${sibBlock}
写海报底部细节格的文案：
- title：${DETAIL_TITLE_RULE}
- desc：${detailDescRule(n)}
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

/** 超长时在最后一个标点处截断（句号收尾），不从半个词中间切开 */
export function clipAtPunct(v: string, max: number): string {
  const chars = Array.from(String(v ?? '').replace(/\s+/g, ' ').trim());
  if (chars.length <= max) return chars.join('');
  const head = chars.slice(0, max);
  for (let i = head.length - 1; i >= Math.floor(max / 2); i--) {
    if ('。！；，、'.includes(head[i])) return head.slice(0, i).join('') + '。';
  }
  return head.join('');
}

const stripQuotes =(v: unknown) => String(v ?? '').replace(/[「」『』“”"《》]/g, '').trim();

export function parseMainCopy(text: string): MainCopy | null {
  const j = lastJson(text);
  if (!j) return null;
  const name = clip(stripQuotes(j.name).replace(/[^一-龥]/g, ''), COPY_LIMITS.name);
  const subtitle = clip(stripQuotes(j.subtitle).replace(/[。.]+$/, ''), COPY_LIMITS.subtitle);
  const inspiration = clip(stripQuotes(j.inspiration), COPY_LIMITS.inspiration);
  if (!name && !subtitle) return null;
  return { name, subtitle, inspiration };
}

export function parseDetailCopy(text: string): DetailCopy | null {
  const j = lastJson(text);
  if (!j) return null;
  const title = clip(stripQuotes(j.title).replace(/[^一-龥]/g, ''), COPY_LIMITS.detailTitle);
  const desc = clipAtPunct(stripQuotes(j.desc).replace(/\s*[·•・]\s*/g, ' · '), COPY_LIMITS.detailDesc);
  if (!title && !desc) return null;
  return { title, desc };
}

export async function copyFromImage(input: {
  kind: CopyKind;
  image: Buffer;
  hints?: string;
  hasDetailPhoto?: boolean;
  detailCount?: number;
  siblings?: string[];
  userId?: string;
}): Promise<{ copy: MainCopy | DetailCopy; model: string }> {
  const small = await sharp(input.image, { failOn: 'none' }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const prompt = copyPrompt(input.kind, input.hints || '', { hasDetailPhoto: input.hasDetailPhoto, detailCount: input.detailCount, siblings: input.siblings });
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
