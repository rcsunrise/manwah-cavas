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

/** 沙发同行海报里常写的看点：先按这些看图，文案才具体 */
const SOFA_EYE = `看图时按部位找特征（只写看得见的，或用户写了的）：
- 扶手：宽厚或窄、圆弧或方正、包裹式软包、撞色、分割线、车缝线、金属饰条、侧边储物袋、功能按键、木质或岩板托盘台面（写出材质）
- 靠背：分段式、独立头枕、可调头枕（看到头枕下露出支架或翻起角度，就写“可调”，这是卖点）、拉皱褶皱、拉扣、软包、花线车缝、高背或低背、贴合肩颈与背部曲线
- 坐垫：饱满厚实、独立座包、深坐、拼接
- 沙发脚：圆形矮脚、方脚、外倾高脚、金属脚、原木脚、隐藏脚；矮脚显沉稳、高脚显轻盈
- 面料：真皮光泽、绒面、科技布、肌理、双色撞色拼接
- 功能：电动、功能位、躺姿（多从扶手按键、脚托缝隙看出来，或用户写了）
- 感受用词：包裹、承托、舒展、松弛、轻盈、沉稳、从容、安心`;

const clip = (v: unknown, max: number) => Array.from(String(v ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

export function copyPrompt(kind: CopyKind, hints: string, opts: { hasDetailPhoto?: boolean; detailCount?: number } = {}): string {
  const h = clip(hints, 120);
  const hintBlock = h
    ? `用户写的产品特点（真实可信，要体现在文案里，可以写图里看不出的功能，如电动、按摩、加热）：「${h}」`
    : '用户没写特点：只根据图里看得见的造型、材质、功能来写。';
  const common = `你是沙发品牌的海报文案，写法学同行的沙发海报：先看清这张沙发，再落笔。${hintBlock}
${SOFA_EYE}
要求：中文；具体、读得懂，写看得见的东西，不堆砌辞藻；不用“匠心之选、品质生活、尊享、奢华体验”这类空话；不编参数、品牌、认证、材质承诺；用户没说、图里也看不出的功能不要写；不要出现英文、引号、书名号、emoji。`;
  if (kind === 'main') {
    return `${common}
写这款沙发 4/3 海报的主文案：
- name：产品名，两个汉字（用户特点里点名要更长的除外，最多四个字）。一个字取自这张沙发最显眼的造型、颜色或材质（弧、方、纹、墨、煦、岚、赤、砂），另一个字给它一个自然或空间的画面（月、湖、岸、谷、光、境）。如 黑色弧形扶手的皮沙发→「月弧」，焦糖色绒面→「煦岸」，米白真皮→「湖岚」，棕色皮面加弧线→「弧光」。不要直白的“按摩沙发”“电动沙发”；避开“云栖、栖云、云舒、云泊、暖阳”这类用滥的词，别动不动就用“云”。例子只学方法，不要照搬例子里的名字。
- subtitle：副标题，8–12 字（含标点），一个逗号分成两个短句，不要句号：前半句给画面或最主要的卖点，后半句落到生活里的感受。如“在暖光里，舒展日常”“于静谧之间，安放从容”“一键躺平，松弛成家”。
- inspiration：灵感小字，16–30 字：灵感源于什么画面，再用这张沙发看得见的设计语言（如撞色车缝、分段软包、圆润体块、金属饰条、外倾高脚）收住。如“灵感源于弯月弧线，以撞色车缝勾勒利落轮廓”“取意山谷的柔和肌理，以分段软包呈现安定与温暖”。
最后一行只输出 JSON：{"name": "...", "subtitle": "...", "inspiration": "..."}`;
  }
  const two = (opts.detailCount || 3) >= 6;
  const photo = opts.hasDetailPhoto
    ? '图是这一格的细节实拍，文案写这张实拍拍到的部位。'
    : '这一格还没有实拍，图是整张沙发：挑和用户写的特点最相关的一个部位来写。';
  return `${common}
${photo}
写海报底部细节格的文案：
- title：4–6 个汉字（实在放不下最多 7 个），“看得见的特征 + 部位名”，部位名一定要出现（扶手、靠背、头枕、坐垫、座包、沙发脚、矮脚、高脚、方脚、侧袋、功能位、面料）。如 撞色线扶手、分割线扶手、圆弧软包扶手、拉皱靠背、花线分段靠背、独立头枕、饱满座包、圆润矮脚、利落高脚、原木装饰脚。特征挑最有辨识度的一个，颜色这类一眼看得到的不必写进标题。不要意象化、看不出部位的标题（如“臂弯有度”“宽厚臂弯”“层叠承托”），也不要只写“扶手设计”这种没有特征的。
- desc：${two
    ? '两个 4 字短语用“ · ”连接：先写看得见的造型或工艺，再写它带来的姿态或感受，如“外倾轮廓 · 轻盈姿态”“自然褶皱 · 丰富层次”。'
    : '两个短语用“ · ”连接，每个 4–8 字：先写看得见的造型、工艺或材质，再写它带来的姿态或体感，如“立体分区车缝 · 银色饰条点睛”“外倾金属脚 · 轻盈利落姿态”“自然褶皱 · 丰富层次”“分段软包 · 贴合背部曲线”。'}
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
  const subtitle = clip(stripQuotes(j.subtitle).replace(/[。.]+$/, ''), COPY_LIMITS.subtitle);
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
