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
  /** 沙发正面朝向：right=朝画面右前方，left=朝左前方，front=正对镜头 */
  facing?: 'left' | 'right' | 'front';
  /** 从左到右的座位数（多人位每块座垫各算一个） */
  seats?: number;
  /** 脚托伸出的座位，从左数，1 开始 */
  openSeats?: number[];
}

export const PRODUCT_STATE_PROMPT = `这是一张家具（沙发 / 椅子）产品图。请先逐项描述，再给 JSON：
1. 拍摄角度：沙发正面朝向画面的哪一边（正对镜头 / 朝左前方 / 朝右前方）、大约偏转多少度，看得见哪一侧扶手的外侧面，机位是平视、略高还是略低。
2. 逐个检查下面这些部件是否处在“打开 / 展开 / 伸出 / 升起”的状态，左右按画面的左右说：
   - 每个座位下方的脚托（从左数第几个座位伸出了）
   - 靠背是否后仰、头枕是否升起
   - 左右两只扶手：扶手前端、外侧面、顶面有没有可以翻开的翻板 / 侧板 / 盖子——如果翻板和扶手主体之间有缝隙、向外张开或向前翻下、露出了里面的杯托 / 储物格 / 夹层 / 控制面板，就算打开；同时说明露出了什么
   - 小桌板、托盘、抽屉、储物格是否拉出或展开
   看不清或本来就没有的部件不要写。
3. 从画面左到右数沙发一共有几个座位（多人位每块座垫各算一个，单椅算 1 个），脚托伸出的是从左数第几个。
最后一行只输出 JSON：{"facing":"right（朝画面右前方）/ left（朝左前方）/ front（正对镜头）","seats":座位数,"openSeats":[脚托伸出的座位序号，从左数，从 1 开始；没有给 []],"angle":"一句话拍摄角度，如：沙发朝右前方，约 45° 三分之四侧面，看得见左侧扶手外侧面，平视略低","openParts":["每个打开的部件一条，写清位置、怎么打开、露出什么，如：左侧扶手外侧的竖向翻板向外张开约 30°，露出扶手内侧的圆形杯托"]}；没有打开的部件 openParts 给 []`;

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
  const state: ProductState = { angle, openParts };
  const facing = String(obj.facing || '').toLowerCase();
  if (/^right|右/.test(facing)) state.facing = 'right';
  else if (/^left|左/.test(facing)) state.facing = 'left';
  else if (/^front|正/.test(facing)) state.facing = 'front';
  const seats = Math.round(Number(obj.seats));
  if (Number.isFinite(seats) && seats >= 1 && seats <= 8) {
    state.seats = seats;
    const open = (Array.isArray(obj.openSeats) ? obj.openSeats : [])
      .map((v: unknown) => Math.round(Number(v)))
      .filter((v: number) => Number.isFinite(v) && v >= 1 && v <= seats);
    state.openSeats = [...new Set<number>(open)].sort((a, b) => a - b);
  }
  return state;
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

/**
 * 茶几在画面里的具体位置。只写“正前方、对准没打开的座位”时，斜角构图里模型常把茶几放到沙发左端前面甚至外侧
 * （12-12 展晴、试跑弧庭：沙发朝右前方、第 1 座脚托伸出，茶几都跑到了左边）。按座位数和伸出的座位写成“第几座前面”。
 */
export function tableSpotLine(state: ProductState | null | undefined): string {
  if (!state?.seats || state.seats < 2) return '';
  const open = new Set(state.openSeats || []);
  const free = Array.from({ length: state.seats }, (_, i) => i + 1).filter(i => !open.has(i));
  if (!free.length) return '';
  // 取最长的一段连续空座位
  let best: number[] = [];
  let run: number[] = [];
  for (const i of free) {
    run = run.length && i === run[run.length - 1] + 1 ? [...run, i] : [i];
    if (run.length > best.length) best = run;
  }
  const a = best[0], b = best[best.length - 1];
  const span = a === b ? `第 ${a} 个座位` : `第 ${a}–${b} 个座位`;
  const openText = open.size ? `从左数第 ${[...open].join('、')} 个座位的脚托是伸出的；` : '';
  const facing =
    state.facing === 'right'
      ? '沙发朝画面右前方，所以“这几个座位的正前方”在画面里是它们的前下方、略偏右；'
      : state.facing === 'left'
        ? '沙发朝画面左前方，所以“这几个座位的正前方”在画面里是它们的前下方、略偏左；'
        : '';
  return (
    `[茶几在画面里的具体位置] 沙发从左到右共 ${state.seats} 个座位，${openText}茶几放在从左数${span}的正前方，茶几中心对准这${a === b ? '个座位' : '几个座位的中间'}。` +
    facing +
    `茶几左右两端都落在这${a === b ? '个座位' : '几个座位'}的范围里：不进到伸出的脚托前面，不到最左端、最右端扶手的前面，更不能到沙发外侧。`
  );
}

/**
 * 只放 1 个抱枕时它在哪：离脚托伸出的座位最远的那一端。座位数 / 伸出座位不明返回空串（提示词按“离打开的座位 / 人物最远的一端”写）。
 */
export function pillowSeatLine(state: ProductState | null | undefined): string {
  if (!state?.seats || state.seats < 2 || !state.openSeats?.length) return '';
  const open = state.openSeats;
  const dist = (k: number) => Math.min(...open.map(o => Math.abs(o - k)));
  const k = dist(1) >= dist(state.seats) ? 1 : state.seats;
  if (open.includes(k)) return '';
  return `从左数第 ${k} 个座位（${k === 1 ? '最左端' : '最右端'}那个座位，离脚托伸出的座位最远）靠扶手的一侧`;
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
