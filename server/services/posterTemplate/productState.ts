import sharp from 'sharp';
import { chatCompletionText } from './chatFallback';

/**
 * 出主场景前先看一遍产品图：拍摄角度 + 哪些部件是打开的。
 * 构思模型一次要做的事太多，只给了一个 functionOpen 布尔值，扶手侧翻板 / 储物盖 / 杯托这类小部件常漏
 * （12-11 黑色电动沙发：左扶手外侧翻板打开露出杯托，出图翻板是合上的）；角度也会被机位描述带偏成正面图。
 * 单独问、先描述再给 JSON，准确得多；失败不影响出图（按原提示词走）。
 */
export interface ProductState {
  /** 拍摄角度的一句话描述 */
  angle: string;
  /** 打开 / 展开状态的部件，每条写清位置和样子 */
  openParts: string[];
}

export const PRODUCT_STATE_PROMPT = `这是一张家具（沙发 / 椅子）产品图。请先逐项描述，再给 JSON：
1. 拍摄角度：沙发正面朝向画面的哪一边（正对镜头 / 朝左前方 / 朝右前方）、大约偏转多少度，看得见哪一侧扶手的外侧面，机位是平视、略高还是略低。
2. 逐个检查下面这些部件是否处在“打开 / 展开 / 伸出 / 升起”的状态，左右按画面的左右说：
   - 每个座位下方的脚托（从左数第几个座位伸出了）
   - 靠背是否后仰、头枕是否升起
   - 左右两只扶手：扶手前端、外侧面、顶面有没有可以翻开的翻板 / 侧板 / 盖子——如果翻板和扶手主体之间有缝隙、向外张开或向前翻下、露出了里面的杯托 / 储物格 / 夹层 / 控制面板，就算打开；同时说明露出了什么
   - 小桌板、托盘、抽屉、储物格是否拉出或展开
   看不清或本来就没有的部件不要写。
最后一行只输出 JSON：{"angle":"一句话拍摄角度，如：沙发朝右前方，约 45° 三分之四侧面，看得见左侧扶手外侧面，平视略低","openParts":["每个打开的部件一条，写清位置、怎么打开、露出什么，如：左侧扶手外侧的竖向翻板向外张开约 30°，露出扶手内侧的圆形杯托"]}；没有打开的部件 openParts 给 []`;

/** 取回答里最后一个 JSON 对象（前面有描述文字）；不从 imageTextEditService 引，避免把画布路由拖进构思模块 */
export function lastJsonObject(text: string): any | null {
  const all = String(text || '').replace(/```json|```/g, '').match(/\{[^{}]*\}/g);
  if (!all?.length) return null;
  try {
    return JSON.parse(all[all.length - 1]);
  } catch {
    return null;
  }
}

/** 把视觉模型的回答整理成 ProductState；不合法返回 null */
export function parseProductState(obj: any): ProductState | null {
  if (!obj || typeof obj !== 'object') return null;
  const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const angle = clip(obj.angle, 80);
  const openParts = (Array.isArray(obj.openParts) ? obj.openParts : [])
    .map((v: unknown) => clip(v, 80))
    .filter((v: string) => v && !/^(无|没有|未打开|收起|关闭|闭合)/.test(v))
    .slice(0, 6);
  if (!angle && !openParts.length) return null;
  return { angle, openParts };
}

/** 写进主场景提示词的两段：角度、打开的部件 */
export function productStatePromptLines(state: ProductState | null | undefined): string {
  if (!state) return '';
  const lines: string[] = [];
  if (state.angle) lines.push(`[产品图拍摄角度] ${state.angle}。主场景里沙发就用这个角度，不要转成正面，不要换成另一侧。`);
  if (state.openParts.length) {
    lines.push(
      `[产品图里打开的部件，必须照样打开] ${state.openParts.map((p, i) => `${i + 1}. ${p}`).join('；')}。` +
        '这些部件在主场景里保持完全相同的打开状态、位置和开合角度，露出的杯托 / 储物格也要画出来；不要把它们合上，也不要另外打开别的部件。'
    );
  }
  return lines.join('\n');
}

export async function detectProductState(image: Buffer, userId: string): Promise<ProductState | null> {
  try {
    const small = (await sharp(image, { failOn: 'none' }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer()).toString('base64');
    const r = await chatCompletionText({
      prompt: PRODUCT_STATE_PROMPT,
      images: [{ mimeType: 'image/jpeg', data: small }],
      temperature: 0,
      userId,
      models: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol'],
      timeoutMs: 40_000
    });
    return parseProductState(lastJsonObject(r.text));
  } catch (err: any) {
    console.warn('[PosterTemplate] 产品图角度 / 打开部件识别失败，按原提示词出图:', err?.message || err);
    return null;
  }
}
