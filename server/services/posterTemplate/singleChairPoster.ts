import sharp from 'sharp';
import type { OverlayOptions } from 'sharp';
import { renderText, RenderedText, TextStyle } from './posterFonts';
import { effectSymbol } from './functionOverlay';
import type { FunctionEffectKind } from './posterConcept';
import type { NormRect, PixelRect } from './templateA';

/**
 * 模板 D：单椅双场景功能海报（4:3，2048×1536）。
 * 单椅 + 第二张整图（功能位打开 / 人物使用）时用：
 *   左半：第一张产品图的竖幅主场景，上方居中标题，椅子上叠加按摩透视窗、加热热浪、律动波纹与图标徽章；
 *   右侧：取自产品色的深色面板——
 *     上：靠背细节（标题 + 两句解析）+ 大圆特写 + 按摩机芯示意小圆；
 *     中：第二张整图的同场景画面（人物放松躺坐，叠加按摩 / 律动符号）+ 扶手侧袋圆形特写与解析；
 *     下：功能列表（图标 + 名称 + 一句说明）+ 座面圆形特写与解析 + 示意说明小字。
 * 文字全部是真实字体，符号是矢量图形，生图只出干净的照片。
 */

export const SINGLE_CHAIR_SIZE = { width: 2048, height: 1536 } as const;
/** 左侧主场景宽度（生图按 2:3 竖幅出，cover 裁切到这里） */
export const SINGLE_CHAIR_LEFT_W = 976;
export const SINGLE_CHAIR_MAIN_ASPECT = '2:3';
export const SINGLE_CHAIR_SECOND_ASPECT = '4:3';

export interface SingleChairEffect {
  kind: FunctionEffectKind;
  label: string;
  desc?: string;
  /** 部位在对应场景原图里的位置（归一化） */
  box: NormRect;
}

export interface SingleChairDetail {
  image: Buffer;
  title: string;
  desc?: string;
}

export interface SingleChairInput {
  heroMain: Buffer;
  heroSecond: Buffer;
  outputScale?: 1 | 2;
  title: { name: string; subtitle?: string };
  accentColor?: string;
  /** 主场景里椅子的位置：标题避让、面板取色 */
  productBox?: NormRect;
  /** 主场景上的功能符号（带图标徽章） */
  mainEffects?: SingleChairEffect[];
  /** 第二张画面上的功能符号 */
  secondEffects?: SingleChairEffect[];
  /** 正好 3 格：靠背 / 扶手侧袋 / 座面（按顺序放在右侧上、中、下） */
  details: SingleChairDetail[];
  /** 右下功能列表 */
  functions?: Array<{ kind: FunctionEffectKind; label: string; desc?: string }>;
  /** 功能列表标题，默认“座椅功能” */
  functionHeading?: string;
  /** 底部示意说明小字；有按摩透视时默认“按摩滚轮与支架为参考示意” */
  footnote?: string;
}

export interface SingleChairResult {
  buffer: Buffer;
  width: number;
  height: number;
  layout: { panelColor: string; titleScheme: 'dark' | 'light' };
}

const CREAM = '#F3E4CF';
const PANEL_TEXT = '#F7EDE0';
const PANEL_SUB = '#E6D3BD';

const r1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/* ───────── 颜色 ───────── */

function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** 面板色：产品主色同色相、压到深一档（亮度约 30%），饱和度收住，和面料呼应又能压住浅色字 */
export function panelColorFrom(rgb: [number, number, number] | null): string {
  if (!rgb) return '#6B4129';
  const [h, s] = rgbToHsl(...rgb);
  const [r, g, b] = hslToRgb(h, clamp(s, 0.3, 0.5), 0.31);
  return rgbToHex(r, g, b);
}

function mix(hex: string, toward: string, t: number): string {
  const a = hexToRgb(hex), b = hexToRgb(toward);
  return rgbToHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/* ───────── 小部件 ───────── */

/** 把 hero 原图里的归一化框换算到 cover 缩放裁切后的坐标 */
async function mapBoxToCover(image: Buffer, box: NormRect, width: number, height: number): Promise<PixelRect | null> {
  const meta = await sharp(image, { failOn: 'none' }).rotate().metadata();
  const hw = meta.autoOrient?.width || meta.width || 0;
  const hh = meta.autoOrient?.height || meta.height || 0;
  if (!hw || !hh) return null;
  const scale = Math.max(width / hw, height / hh);
  const offX = (hw * scale - width) / 2;
  const offY = (hh * scale - height) / 2;
  return {
    left: box.left * hw * scale - offX,
    top: box.top * hh * scale - offY,
    right: (box.left + box.width) * hw * scale - offX,
    bottom: (box.top + box.height) * hh * scale - offY
  };
}

const GLOW = (S: number) => `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
  <feGaussianBlur stdDeviation="${r1(4 * S)}" result="b"/>
  <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter>`;

/** 图标（画在以 (cx, cy) 为中心、半径 r 的圆内），按摩 / 加热 / 律动 / 躺 / 其他 */
export function iconSvg(kind: FunctionEffectKind, cx: number, cy: number, r: number, color: string, S: number): string {
  const sw = r1(Math.max(2, r * 0.09));
  const p = (x: number, y: number) => `${r1(cx + x * r)} ${r1(cy + y * r)}`;
  if (kind === 'massage') {
    return `<circle cx="${r1(cx - 0.26 * r)}" cy="${r1(cy)}" r="${r1(0.2 * r)}" fill="none" stroke="${color}" stroke-width="${sw}"/>
<circle cx="${r1(cx + 0.26 * r)}" cy="${r1(cy)}" r="${r1(0.2 * r)}" fill="none" stroke="${color}" stroke-width="${sw}"/>
<path d="M ${p(-0.16, -0.42)} L ${p(0, -0.56)} L ${p(0.16, -0.42)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M ${p(-0.16, 0.42)} L ${p(0, 0.56)} L ${p(0.16, 0.42)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (kind === 'heat') {
    const wave = (x: number) => `<path d="M ${p(x, 0.38)} q ${r1(0.12 * r)} ${r1(-0.19 * r)} 0 ${r1(-0.38 * r)} q ${r1(-0.12 * r)} ${r1(-0.19 * r)} 0 ${r1(-0.38 * r)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
    return `${wave(-0.28)}${wave(0)}${wave(0.28)}<line x1="${r1(cx - 0.46 * r)}" y1="${r1(cy + 0.5 * r)}" x2="${r1(cx + 0.46 * r)}" y2="${r1(cy + 0.5 * r)}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }
  if (kind === 'rhythm') {
    const pts = [[-0.58, 0], [-0.3, 0], [-0.16, -0.38], [0.02, 0.4], [0.18, -0.22], [0.3, 0], [0.58, 0]].map(([x, y]) => p(x, y).replace(' ', ',')).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (kind === 'recline') {
    return `<path d="M ${p(-0.45, -0.2)} Q ${p(0.1, -0.55)} ${p(0.45, 0.2)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
<path d="M ${p(0.22, 0.14)} L ${p(0.45, 0.2)} L ${p(0.5, -0.04)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(0.18 * r)}" fill="${color}"/><circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(0.42 * r)}" fill="none" stroke="${color}" stroke-width="${sw}"/>`;
}

const BADGE_FILL: Record<FunctionEffectKind, string> = {
  massage: '#5A4A8C',
  heat: '#B5562A',
  rhythm: '#2E6B56',
  recline: '#3E5C7A',
  feature: '#6A5A48'
};

/**
 * 靠背上的按摩透视窗：圆角窗口露出内部，两条滑轨上一对按摩球，
 * 虚影 + 上下弧形箭头表示两颗球沿靠背上下移动。
 */
export function massageWindowSvg(rect: PixelRect, S: number, idx: number): { svg: string; anchor: { x: number; y: number } } {
  const w = Math.max(1, rect.right - rect.left);
  const h = Math.max(1, rect.bottom - rect.top);
  const cx = rect.left + w / 2;
  const cy = rect.top + h / 2;
  const ww = clamp(w * 0.5, 110 * S, 280 * S);
  const wh = clamp(h * 0.7, 150 * S, 360 * S);
  const x = cx - ww / 2, y = cy - wh / 2;
  const railX = [cx - ww * 0.22, cx + ww * 0.22];
  const br = Math.min(ww * 0.17, wh * 0.13);
  const ballY = cy - wh * 0.1;
  const ghostY = cy + wh * 0.22;
  const id = `mw${idx}`;
  const ball = (bx: number, by: number, op: number) =>
    `<circle cx="${r1(bx)}" cy="${r1(by)}" r="${r1(br)}" fill="url(#${id}b)" fill-opacity="${op}"/>` +
    `<ellipse cx="${r1(bx - br * 0.3)}" cy="${r1(by - br * 0.35)}" rx="${r1(br * 0.32)}" ry="${r1(br * 0.2)}" fill="#FFFFFF" fill-opacity="${(0.7 * op).toFixed(2)}"/>`;
  // 每颗球外侧一段上下双向弧形箭头
  const arc = (bx: number, side: number) => {
    const ax = bx + side * (br + 10 * S);
    const top = ballY - br * 1.1, bot = ghostY + br * 0.6;
    const bulge = side * 16 * S;
    const head = (hx: number, hy: number, up: boolean) => {
      const d = up ? -1 : 1;
      return `<path d="M ${r1(hx - 7 * S)} ${r1(hy - d * 4 * S)} L ${r1(hx)} ${r1(hy + d * 5 * S)} L ${r1(hx + 7 * S)} ${r1(hy - d * 4 * S)}" fill="none" stroke="#F29A3A" stroke-width="${r1(3.5 * S)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    };
    return `<path d="M ${r1(ax)} ${r1(top)} Q ${r1(ax + bulge)} ${r1((top + bot) / 2)} ${r1(ax)} ${r1(bot)}" fill="none" stroke="#F29A3A" stroke-width="${r1(3.5 * S)}" stroke-linecap="round"/>${head(ax, top, true)}${head(ax, bot, false)}`;
  };
  const svg = `
<defs>
  <radialGradient id="${id}b" cx="38%" cy="34%" r="70%">
    <stop offset="0%" stop-color="#FFF6EA"/>
    <stop offset="55%" stop-color="#E4CDB0"/>
    <stop offset="100%" stop-color="#A88B6A"/>
  </radialGradient>
  <linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#2B1C12" stop-opacity="0.62"/>
    <stop offset="100%" stop-color="#3A2618" stop-opacity="0.5"/>
  </linearGradient>
</defs>
<rect x="${r1(x)}" y="${r1(y)}" width="${r1(ww)}" height="${r1(wh)}" rx="${r1(18 * S)}" fill="url(#${id}w)" stroke="#FFFFFF" stroke-opacity="0.92" stroke-width="${r1(3 * S)}" filter="url(#glow)"/>
${railX.map(rx => `<rect x="${r1(rx - 5 * S)}" y="${r1(y + wh * 0.08)}" width="${r1(10 * S)}" height="${r1(wh * 0.84)}" rx="${r1(5 * S)}" fill="#8C8279" fill-opacity="0.85"/>`).join('')}
<rect x="${r1(railX[0])}" y="${r1(ballY - 6 * S)}" width="${r1(railX[1] - railX[0])}" height="${r1(12 * S)}" rx="${r1(6 * S)}" fill="#6F665E" fill-opacity="0.9"/>
${railX.map(rx => ball(rx, ghostY, 0.32)).join('')}
${railX.map(rx => ball(rx, ballY, 1)).join('')}
${arc(railX[0], -1)}${arc(railX[1], 1)}`;
  return { svg, anchor: { x: x, y: cy } };
}

/** 按摩机芯示意（小圆里）：底板 + 横梁 + 2×2 按摩球 + 两侧上下弧形箭头 */
function mechanismSvg(d: number, S: number, bg: string): string {
  const c = d / 2;
  const plateW = d * 0.42, plateH = d * 0.62;
  const br = d * 0.1;
  const xs = [c - d * 0.13, c + d * 0.13];
  const ys = [c - d * 0.15, c + d * 0.15];
  const arc = (side: number) => {
    const ax = c + side * d * 0.33;
    const t = c - d * 0.22, b = c + d * 0.22;
    return `<path d="M ${r1(ax)} ${r1(t)} Q ${r1(ax + side * d * 0.06)} ${r1(c)} ${r1(ax)} ${r1(b)}" fill="none" stroke="#F29A3A" stroke-width="${r1(4 * S)}" stroke-linecap="round"/>
<path d="M ${r1(ax - 8 * S)} ${r1(t + 7 * S)} L ${r1(ax)} ${r1(t - 2 * S)} L ${r1(ax + 8 * S)} ${r1(t + 7 * S)}" fill="none" stroke="#F29A3A" stroke-width="${r1(4 * S)}" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M ${r1(ax - 8 * S)} ${r1(b - 7 * S)} L ${r1(ax)} ${r1(b + 2 * S)} L ${r1(ax + 8 * S)} ${r1(b - 7 * S)}" fill="none" stroke="#F29A3A" stroke-width="${r1(4 * S)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}">
<defs>
  <radialGradient id="bg" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="${mix(bg, '#FFFFFF', 0.18)}"/><stop offset="100%" stop-color="${mix(bg, '#000000', 0.25)}"/></radialGradient>
  <radialGradient id="ball" cx="38%" cy="32%" r="70%"><stop offset="0%" stop-color="#FFF8EE"/><stop offset="55%" stop-color="#E2CCAE"/><stop offset="100%" stop-color="#9C7F60"/></radialGradient>
  <clipPath id="cl"><circle cx="${c}" cy="${c}" r="${c}"/></clipPath>
</defs>
<g clip-path="url(#cl)">
  <rect width="${d}" height="${d}" fill="url(#bg)"/>
  <rect x="${r1(c - plateW / 2)}" y="${r1(c - plateH / 2)}" width="${r1(plateW)}" height="${r1(plateH)}" rx="${r1(d * 0.04)}" fill="#8F8983" stroke="#5E5852" stroke-width="${r1(2 * S)}"/>
  <rect x="${r1(c - plateW * 0.08)}" y="${r1(c - plateH / 2)}" width="${r1(plateW * 0.16)}" height="${r1(plateH)}" fill="#6E6862"/>
  ${ys.map(y => `<rect x="${r1(c - plateW / 2)}" y="${r1(y - d * 0.018)}" width="${r1(plateW)}" height="${r1(d * 0.036)}" fill="#6E6862"/>`).join('')}
  ${ys.flatMap(y => xs.map(x => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(br)}" fill="url(#ball)"/>`)).join('')}
  ${arc(-1)}${arc(1)}
</g>
</svg>`;
}

/** 圆形特写：cover 缩放成正方形 → 圆形遮罩 → 奶油色描边 */
async function circleTile(image: Buffer, d: number, ring: number): Promise<Buffer> {
  const sq = await sharp(image, { failOn: 'none' }).rotate().resize(d, d, { fit: 'cover', position: 'centre' }).png().toBuffer();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="#fff"/></svg>`);
  const ringSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2 - ring / 2}" fill="none" stroke="${CREAM}" stroke-width="${ring}"/></svg>`
  );
  const cut = await sharp(sq).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  return sharp(cut).composite([{ input: ringSvg }]).png().toBuffer();
}

async function circleFromSvg(svg: string, d: number, ring: number): Promise<Buffer> {
  return circleTile(await sharp(Buffer.from(svg)).png().toBuffer(), d, ring);
}

/** 正文按句号分行：每句一行，读起来像参考海报的两行解析 */
export function sentenceLines(text: string | undefined): string {
  if (!text) return '';
  return text
    .replace(/\s+/g, '')
    .replace(/。(?=.)/g, '。\n')
    .trim();
}

async function text(t: string, style: TextStyle): Promise<RenderedText> {
  return renderText(t, style);
}

/** 浅色 / 深色字的柔和投影 */
async function shadowed(t: string, style: TextStyle, dark: boolean): Promise<{ layers: Array<{ input: Buffer; left: number; top: number }>; rendered: RenderedText }> {
  const rendered = await renderText(t, style);
  const pad = Math.round(style.size * 0.25);
  const sh = await renderText(t, { ...style, color: dark ? '#FFFFFF' : '#000000', opacity: dark ? 0.55 : 0.45 });
  const blurred = await sharp(sh.buffer)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .blur(Math.max(1, style.size * 0.08))
    .png()
    .toBuffer();
  return { layers: [{ input: blurred, left: -pad, top: -pad + Math.round(style.size * 0.03) }, { input: rendered.buffer, left: 0, top: 0 }], rendered };
}

async function regionStats(image: Buffer, left: number, top: number, width: number, height: number) {
  const { channels } = await sharp(image)
    .extract({ left: Math.round(left), top: Math.round(top), width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
    .stats();
  const lum = 0.299 * channels[0].mean + 0.587 * channels[1].mean + 0.114 * channels[2].mean;
  return { rgb: [channels[0].mean, channels[1].mean, channels[2].mean] as [number, number, number], luminance: lum, busyness: (channels[0].stdev + channels[1].stdev + channels[2].stdev) / 3 };
}

/** 左侧主场景：符号 + 徽章（图标圆 + 细引线指向部位） */
function mainEffectsSvg(effects: Array<{ kind: FunctionEffectKind; rect: PixelRect }>, W: number, H: number, S: number, accent: string, minBadgeY: number): string {
  const parts: string[] = [];
  const badges: string[] = [];
  const badgeR = 40 * S;
  effects.forEach((e, i) => {
    const w = e.rect.right - e.rect.left;
    const h = e.rect.bottom - e.rect.top;
    const cx = e.rect.left + w / 2;
    const cy = e.rect.top + h / 2;
    let anchor = { x: cx, y: cy };
    if (e.kind === 'massage') {
      const m = massageWindowSvg(e.rect, S, i);
      parts.push(m.svg);
      anchor = m.anchor;
    } else {
      const s = effectSymbol(e.kind, e.rect, S, accent, i + 10);
      parts.push(s.svg);
      anchor = s.anchor;
    }
    // 徽章放在部位外侧：按摩放左上，加热放右侧，律动放左下，其余放右上
    const off: Record<FunctionEffectKind, [number, number]> = {
      massage: [-(w / 2 + 110 * S), -60 * S],
      heat: [w / 2 + 90 * S, -40 * S],
      rhythm: [-(w / 2 + 70 * S), h / 2 + 50 * S],
      recline: [w / 2 + 80 * S, 60 * S],
      feature: [w / 2 + 80 * S, -70 * S]
    };
    const [dx, dy] = off[e.kind];
    const bx = clamp(cx + dx, badgeR + 24 * S, W - badgeR - 24 * S);
    const by = clamp(cy + dy, minBadgeY + badgeR, H - badgeR - 24 * S);
    const ang = Math.atan2(anchor.y - by, anchor.x - bx);
    const sx = bx + Math.cos(ang) * badgeR;
    const sy = by + Math.sin(ang) * badgeR;
    if (Math.hypot(anchor.x - sx, anchor.y - sy) > 12 * S) {
      badges.push(`<line x1="${r1(sx)}" y1="${r1(sy)}" x2="${r1(anchor.x)}" y2="${r1(anchor.y)}" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="${r1(2.5 * S)}"/>
<circle cx="${r1(anchor.x)}" cy="${r1(anchor.y)}" r="${r1(6 * S)}" fill="#FFFFFF"/>`);
    }
    badges.push(`<circle cx="${r1(bx)}" cy="${r1(by)}" r="${r1(badgeR)}" fill="${BADGE_FILL[e.kind]}" fill-opacity="0.92" stroke="#FFFFFF" stroke-width="${r1(3 * S)}"/>
${iconSvg(e.kind, bx, by, badgeR * 0.82, '#FFFFFF', S)}`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${GLOW(S)}</defs>${parts.join('\n')}${badges.join('\n')}</svg>`;
}

/** 第二张画面：只画符号，不加徽章（画面小，徽章会挤） */
function secondEffectsSvg(effects: Array<{ kind: FunctionEffectKind; rect: PixelRect }>, W: number, H: number, S: number, accent: string): string {
  const parts = effects.map((e, i) =>
    e.kind === 'massage' ? massageWindowSvg(e.rect, S, 20 + i).svg : effectSymbol(e.kind, e.rect, S, accent, 30 + i).svg
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${GLOW(S)}</defs>${parts.join('\n')}</svg>`;
}

export async function composeSingleChairPoster(input: SingleChairInput): Promise<SingleChairResult> {
  const S = input.outputScale === 2 ? 2 : 1;
  const W = SINGLE_CHAIR_SIZE.width * S;
  const H = SINGLE_CHAIR_SIZE.height * S;
  const LW = SINGLE_CHAIR_LEFT_W * S;
  const accent = /^#[0-9a-fA-F]{6}$/.test(input.accentColor || '') ? input.accentColor! : '#C98A4B';
  const overlays: OverlayOptions[] = [];

  // ---------- 左：主场景 ----------
  const main = await sharp(input.heroMain, { failOn: 'none' }).rotate().resize(LW, H, { fit: 'cover', position: 'centre' }).png().toBuffer();
  const productRect = input.productBox ? await mapBoxToCover(input.heroMain, input.productBox, LW, H) : null;

  // 面板色取自椅子本身（取框中间一块，避开背景）
  let productRgb: [number, number, number] | null = null;
  if (productRect) {
    const pw = productRect.right - productRect.left, ph = productRect.bottom - productRect.top;
    const l = clamp(productRect.left + pw * 0.3, 0, LW - 2), t = clamp(productRect.top + ph * 0.35, 0, H - 2);
    const w = clamp(pw * 0.4, 1, LW - l), h = clamp(ph * 0.35, 1, H - t);
    try { productRgb = (await regionStats(main, l, t, w, h)).rgb; } catch { productRgb = null; }
  }
  const panel = panelColorFrom(productRgb);

  // 标题：上方居中，按背景亮度选深浅字
  const titleTop = Math.round(140 * S);
  const titleBand = await regionStats(main, LW * 0.12, 0, LW * 0.76, H * 0.32);
  const dark = titleBand.luminance >= 135;
  const nameColor = dark ? '#1F2A22' : '#FFFFFF';
  const subColor = dark ? '#2C352D' : '#F7F1E8';
  const name = (input.title.name || '').trim();
  const subtitle = (input.title.subtitle || '').trim();
  const limit = productRect ? productRect.top - 36 * S : H * 0.36;
  let titleLayers: OverlayOptions[] = [];
  let titleBottom = titleTop;
  for (const scale of [1, 0.86, 0.74, 0.64]) {
    const layers: OverlayOptions[] = [];
    let y = Math.round(titleTop * (scale < 1 ? 0.8 : 1));
    if (name) {
      const style: TextStyle = { role: 'serif', size: Math.round(168 * S * scale), weight: 700, color: nameColor, letterSpacingEm: 0.14 };
      const pack = await shadowed(name, style, dark);
      const rd = pack.rendered;
      const x = Math.round((LW - rd.width) / 2);
      for (const o of pack.layers) layers.push({ input: o.input, left: Math.max(0, o.left + x), top: Math.max(0, o.top + y) });
      y += rd.height + Math.round(26 * S * scale);
    }
    if (subtitle) {
      const style: TextStyle = { role: 'serif', size: Math.round(40 * S * Math.max(scale, 0.8)), weight: 600, color: subColor, letterSpacingEm: 0.08, maxWidth: LW - 120 * S };
      const pack = await shadowed(subtitle, style, dark);
      const rd = pack.rendered;
      const x = Math.round((LW - rd.width) / 2);
      for (const o of pack.layers) layers.push({ input: o.input, left: Math.max(0, o.left + x), top: Math.max(0, o.top + y) });
      y += rd.height;
    }
    titleLayers = layers;
    titleBottom = y;
    if (y <= limit) break;
  }

  const mainEffects = (
    await Promise.all(
      (input.mainEffects || []).map(async e => {
        const rect = await mapBoxToCover(input.heroMain, e.box, LW, H);
        return rect ? { kind: e.kind, rect } : null;
      })
    )
  ).filter((e): e is NonNullable<typeof e> => Boolean(e));

  const leftLayers: OverlayOptions[] = [];
  if (mainEffects.length) leftLayers.push({ input: Buffer.from(mainEffectsSvg(mainEffects, LW, H, S, accent, titleBottom + 20 * S)), left: 0, top: 0 });
  leftLayers.push(...titleLayers);
  const leftPanel = await sharp(main).composite(leftLayers).png().toBuffer();

  // ---------- 右：面板 ----------
  const RW = W - LW;
  const panelSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${RW}" height="${H}">
<defs>
  <linearGradient id="p" x1="0" y1="0" x2="0.35" y2="1">
    <stop offset="0" stop-color="${mix(panel, '#FFFFFF', 0.06)}"/>
    <stop offset="1" stop-color="${mix(panel, '#000000', 0.16)}"/>
  </linearGradient>
  <radialGradient id="v" cx="20%" cy="12%" r="70%"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.07"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${RW}" height="${H}" fill="url(#p)"/><rect width="${RW}" height="${H}" fill="url(#v)"/>
</svg>`;
  overlays.push({ input: Buffer.from(panelSvg), left: LW, top: 0 });

  const X0 = LW + 64 * S; // 右侧文字左边界
  const details = input.details.slice(0, 3);
  const titleStyle = (size: number, maxWidth: number, t = ''): TextStyle => ({ role: 'serif', size: (Array.from(t).length > 6 ? Math.round(size * 0.86) : size) * S, weight: 700, color: PANEL_TEXT, letterSpacingEm: 0.06, maxWidth });
  const descStyle = (size: number, maxWidth: number): TextStyle => ({ role: 'sans', size: size * S, weight: 400, color: PANEL_SUB, letterSpacingEm: 0.04, maxWidth, lineGap: 14 * S });

  // 上：靠背解析 + 大圆 + 机芯小圆
  if (details[0]) {
    const tw = 1510 * S - X0;
    const t = await text(details[0].title, titleStyle(56, tw));
    overlays.push({ input: t.buffer, left: X0, top: 84 * S });
    let y = 84 * S + t.height + 22 * S;
    overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${48 * S}" height="${3 * S}"><rect width="${48 * S}" height="${3 * S}" fill="${accent}"/></svg>`), left: X0 + 2 * S, top: y });
    y += 24 * S;
    const d = sentenceLines(details[0].desc);
    if (d) {
      const dr = await text(d, descStyle(26, tw));
      overlays.push({ input: dr.buffer, left: X0, top: y });
    }
    const D = 500 * S;
    overlays.push({ input: await circleTile(details[0].image, D, 8 * S), left: W - D - 22 * S, top: 18 * S });
    const hasMassage = [...(input.mainEffects || []), ...(input.functions || [])].some(e => e.kind === 'massage');
    if (hasMassage) {
      const d2 = 196 * S;
      overlays.push({ input: await circleFromSvg(mechanismSvg(d2, S, panel), d2, 7 * S), left: W - D - 22 * S - Math.round(d2 * 0.42), top: 18 * S + D - d2 - 10 * S });
    }
  }

  // 中：第二张画面（左侧贴着主场景，右边大弧）+ 扶手侧袋圆 + 解析
  {
    const fx = LW, fy = 560 * S, fw = 636 * S, fh = 500 * S;
    const R = 250 * S;
    let frame = await sharp(input.heroSecond, { failOn: 'none' }).rotate().resize(fw, fh, { fit: 'cover', position: 'centre' }).png().toBuffer();
    const secondEffects = (
      await Promise.all(
        (input.secondEffects || []).map(async e => {
          const rect = await mapBoxToCover(input.heroSecond, e.box, fw, fh);
          return rect ? { kind: e.kind, rect } : null;
        })
      )
    ).filter((e): e is NonNullable<typeof e> => Boolean(e));
    if (secondEffects.length) {
      frame = await sharp(frame).composite([{ input: Buffer.from(secondEffectsSvg(secondEffects, fw, fh, S * 0.72, accent)) }]).png().toBuffer();
    }
    const path = `M 0 0 L ${fw - R} 0 A ${R} ${R} 0 0 1 ${fw} ${R} L ${fw} ${fh - R} A ${R} ${R} 0 0 1 ${fw - R} ${fh} L 0 ${fh} Z`;
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${fw}" height="${fh}"><path d="${path}" fill="#fff"/></svg>`);
    const sw = 7 * S;
    const stroke = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${fw}" height="${fh}"><path d="M 0 ${sw / 2} L ${fw - R} ${sw / 2} A ${R - sw / 2} ${R - sw / 2} 0 0 1 ${fw - sw / 2} ${R} L ${fw - sw / 2} ${fh - R} A ${R - sw / 2} ${R - sw / 2} 0 0 1 ${fw - R} ${fh - sw / 2} L 0 ${fh - sw / 2}" fill="none" stroke="${CREAM}" stroke-width="${sw}"/></svg>`
    );
    const shaped = await sharp(frame).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }, { input: stroke }]).png().toBuffer();
    overlays.push({ input: shaped, left: fx, top: fy });

    if (details[1]) {
      const D = 336 * S;
      const cx = W - D - 30 * S;
      overlays.push({ input: await circleTile(details[1].image, D, 7 * S), left: cx, top: 540 * S });
      const tx = LW + fw + 34 * S;
      const tw = W - tx - 32 * S;
      const t = await text(details[1].title, titleStyle(44, tw, details[1].title));
      let y = 540 * S + D + 30 * S;
      overlays.push({ input: t.buffer, left: tx, top: y });
      y += t.height + 18 * S;
      const d = sentenceLines(details[1].desc);
      if (d) overlays.push({ input: (await text(d, descStyle(22, tw))).buffer, left: tx, top: y });
    }
  }

  // 下：功能列表 + 座面圆 + 解析
  {
    const top = 1108 * S;
    const funcs = (input.functions || []).filter(f => f.kind !== 'massage').slice(0, 3);
    const list = funcs.length ? funcs : (input.functions || []).slice(0, 3);
    if (list.length) {
      const h = await text(input.functionHeading || '座椅功能', { role: 'serif', size: 40 * S, weight: 700, color: PANEL_TEXT, letterSpacingEm: 0.08 });
      overlays.push({ input: h.buffer, left: X0, top });
      const step = list.length >= 3 ? 100 * S : 118 * S;
      let y = top + h.height + 34 * S;
      for (const f of list) {
        const ir = 24 * S;
        const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="${ir * 2 + 4 * S}" height="${ir * 2 + 4 * S}"><circle cx="${ir + 2 * S}" cy="${ir + 2 * S}" r="${ir}" fill="${BADGE_FILL[f.kind]}" stroke="${CREAM}" stroke-width="${2 * S}"/>${iconSvg(f.kind, ir + 2 * S, ir + 2 * S, ir * 0.8, '#FFFFFF', S)}</svg>`;
        overlays.push({ input: Buffer.from(icon), left: X0, top: y });
        const lab = await text(f.label, { role: 'sans', size: 30 * S, weight: 700, color: PANEL_TEXT, letterSpacingEm: 0.04 });
        overlays.push({ input: lab.buffer, left: X0 + ir * 2 + 18 * S, top: y + 2 * S });
        if (f.desc) {
          const dr = await text(f.desc, { role: 'sans', size: 20 * S, weight: 400, color: PANEL_SUB, letterSpacingEm: 0.03, maxWidth: 214 * S });
          overlays.push({ input: dr.buffer, left: X0 + ir * 2 + 18 * S, top: y + lab.height + 8 * S });
        }
        y += step;
      }
    }
    const hasMassage = [...(input.mainEffects || []), ...(input.functions || [])].some(e => e.kind === 'massage');
    const note = input.footnote ?? (hasMassage ? '按摩滚轮与支架为参考示意' : '');
    if (note) {
      const nr = await text(note, { role: 'sans', size: 18 * S, weight: 400, color: PANEL_SUB, opacity: 0.8, letterSpacingEm: 0.04 });
      overlays.push({ input: nr.buffer, left: X0, top: H - nr.height - 28 * S });
    }
    if (details[2]) {
      const D = 304 * S;
      const cx = LW + 352 * S;
      overlays.push({ input: await circleTile(details[2].image, D, 7 * S), left: cx, top: 1132 * S });
      const tx = cx + D + 34 * S;
      const tw = W - tx - 32 * S;
      const t = await text(details[2].title, titleStyle(44, tw, details[2].title));
      let y = 1196 * S;
      overlays.push({ input: t.buffer, left: tx, top: y });
      y += t.height + 18 * S;
      overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${40 * S}" height="${3 * S}"><rect width="${40 * S}" height="${3 * S}" fill="${accent}"/></svg>`), left: tx + 2 * S, top: y });
      y += 22 * S;
      const d = sentenceLines(details[2].desc);
      if (d) overlays.push({ input: (await text(d, descStyle(22, tw))).buffer, left: tx, top: y });
    }
  }

  // 左右分界一道细奶油线
  overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${4 * S}" height="${H}"><rect width="${4 * S}" height="${H}" fill="${CREAM}" fill-opacity="0.85"/></svg>`), left: LW - 2 * S, top: 0 });

  const buffer = await sharp({ create: { width: W, height: H, channels: 3, background: panel } })
    .composite([{ input: leftPanel, left: 0, top: 0 }, ...overlays])
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return { buffer, width: W, height: H, layout: { panelColor: panel, titleScheme: dark ? 'dark' : 'light' } };
}
