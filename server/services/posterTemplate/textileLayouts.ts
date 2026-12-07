/**
 * 面料色卡海报（模板 C）的版式描述。内容（主面料、氛围图、色卡、名称、说明、型号）固定不变，
 * 版式只决定这些模块放在哪、长什么样。
 *
 * 两类版式：
 *   - 固定版式 slant / hex / circle：按三张参考图量好的坐标，一直沿用；
 *   - 生成版式：9 种骨架（时尚杂志、满版沉浸、中轴主体……），用种子在骨架内随机取
 *     左右镜像、主面料形状、底色倾向、装饰线、氛围图拼法、色卡形状，结果可复现（同一 style+seed 永远同一张）。
 *
 * 画布 2000×1414，坐标都按 1 倍写，合成时再乘 outputScale。
 */

export const TEXTILE_W = 2000;
export const TEXTILE_H = 1414;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Pt = [number, number];
export type Slot = { x: number; y: number };

export type HeroShape =
  | { kind: 'polygon'; points: Pt[] }
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number }
  /** 拱形：顶部半圆，半径 = w/2 */
  | { kind: 'arch'; x: number; y: number; w: number; h: number };

/** 色块面板（文字底板、色卡底板）。tone=dark 用压深的底色，light 用米白纸色 */
export interface PanelSpec extends Rect {
  tone: 'dark' | 'light';
  opacity: number;
  radius?: number;
}

export type MoodMode = 'inset' | 'mosaic' | 'strip' | 'scrapbook';

export interface TextileLayoutSpec {
  /** slant / hex / circle，或 `${style}:${seed}` */
  key: string;
  /** 骨架：slant / hex / circle / editorial / immersive …… */
  style: string;
  /** 中文名（给用户看） */
  name: string;
  hero: HeroShape;
  /** 主面料先画（满版时氛围图、色卡都浮在面料上） */
  heroFirst?: boolean;
  /** 线条装饰，SVG 元素、画布坐标；颜色占位 {INK}（深底白、浅底深）、{WHITE} */
  lines: string;
  /** 标题下方一条细线（跟着文字走，镜像后仍对齐文字） */
  rule?: boolean;
  /** 文字底板等色块（在主面料之后、色卡文字之前画） */
  panels: PanelSpec[];
  /** band：半透明深色带，只覆盖在主面料形状里；plain：直接写在底色或某块面板上 */
  text: { mode: 'band'; band: { y: number; h: number } } | { mode: 'plain'; panel?: number };
  title: { x: number; y: number; size: number };
  desc: { x: number; y: number; size: number; maxWidth: number; lineGap: number; maxBottom: number; letterSpacingEm: number };
  code: { x: number; y: number; size: number; align: 'left' | 'right'; on: 'hero' | 'bg' | 'panel'; panel?: number };
  moodFrame: Rect;
  mood: {
    mode: MoodMode;
    /** white：整块白框 + 投影（参考图做法）；none：格子直接放在底色上 */
    frame: 'white' | 'none';
    /** 格子圆角（frame=none 时用） */
    radius?: number;
    /** inset 模式小图摆法候选（相对框：x, y, w, h） */
    insets?: number[][][];
    /** 框左侧被主面料压住的比例（圆形版），并排拼贴时小图要让开 */
    blockedLeft?: number;
  };
  swatch: {
    shape: 'round' | 'circle' | 'square';
    size: number;
    /** n 块（1–6）色卡的左上角 */
    slots: (n: number) => Slot[];
    /** 色彩索引：每块色卡旁写色名和色值 */
    labels?: 'left' | 'right';
  };
  /** 底色倾向：derived 取自主面料（中间明度）；light 浅中性色；dark 深色 */
  bg: 'derived' | 'light' | 'dark';
}

export function rowRight(count: number, size: number, gap: number, right: number, y: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({ x: right - size - (count - 1 - i) * (size + gap), y }));
}
export function rowLeft(count: number, size: number, gap: number, x: number, y: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({ x: x + i * (size + gap), y }));
}
function column(count: number, size: number, gap: number, x: number, y: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({ x, y: y + i * (size + gap) }));
}
/** cols 列的格子，按行填满 */
function gridSlots(count: number, cols: number, size: number, gap: number, x: number, y: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({ x: x + (i % cols) * (size + gap), y: y + Math.floor(i / cols) * (size + gap) }));
}

/** 参考图里斜切版小图的摆法：小图贴着框边叠放，不压在中间（也是生成版式 inset 拼法的默认候选） */
export const SLANT_INSETS: number[][][] = [
  [[0.56, 0.05, 0.3, 0.54], [0.64, 0.38, 0.31, 0.56], [0.04, 0.62, 0.24, 0.32]],
  [[0.68, 0.04, 0.28, 0.45], [0.68, 0.52, 0.28, 0.44], [0.4, 0.64, 0.25, 0.32]],
  [[0.14, 0.05, 0.3, 0.54], [0.05, 0.38, 0.31, 0.56], [0.72, 0.62, 0.24, 0.32]],
  [[0.04, 0.04, 0.28, 0.45], [0.04, 0.52, 0.28, 0.44], [0.35, 0.64, 0.25, 0.32]],
  [[0.74, 0.04, 0.22, 0.36], [0.74, 0.6, 0.22, 0.36], [0.04, 0.04, 0.22, 0.36]]
];
/** 圆形版：大圆压住框的左下，小图只能放在大圆右边 */
const CIRCLE_INSETS: number[][][] = [
  [[0.25, 0.06, 0.2, 0.5], [0.31, 0.43, 0.18, 0.5], [0.72, 0.06, 0.24, 0.4]],
  [[0.74, 0.05, 0.22, 0.44], [0.74, 0.52, 0.22, 0.43], [0.27, 0.05, 0.2, 0.42]],
  [[0.26, 0.05, 0.21, 0.44], [0.5, 0.05, 0.21, 0.44], [0.74, 0.05, 0.22, 0.44]],
  [[0.78, 0.04, 0.18, 0.3], [0.78, 0.66, 0.18, 0.3], [0.27, 0.04, 0.18, 0.3]]
];

const fixedSlots = (slots: Slot[]) => (n: number) => slots.slice(0, Math.max(0, Math.min(n, slots.length)));

/** 三种参考图版式（坐标与原来完全一致） */
export const FIXED_LAYOUTS: Record<'slant' | 'hex' | 'circle', TextileLayoutSpec> = {
  slant: {
    key: 'slant',
    style: 'slant',
    name: '斜切',
    hero: { kind: 'polygon', points: [[1245, 0], [2000, 0], [2000, 1414], [1640, 1414], [845, 1178]] },
    lines: '<polyline points="1245,0 845,1178 1640,1414" fill="none" stroke="{WHITE}" stroke-width="9" stroke-linejoin="miter" stroke-miterlimit="10"/>',
    panels: [],
    text: { mode: 'band', band: { y: 905, h: 310 } },
    title: { x: 945, y: 925, size: 60 },
    desc: { x: 945, y: 1012, size: 24, maxWidth: 1000, lineGap: 20, maxBottom: 1200, letterSpacingEm: 0.08 },
    code: { x: 1990, y: 1352, size: 36, align: 'right', on: 'hero' },
    moodFrame: { x: 85, y: 68, w: 960, h: 822 },
    mood: { mode: 'inset', frame: 'white', insets: SLANT_INSETS },
    swatch: {
      shape: 'round',
      size: 198,
      slots: fixedSlots([
        { x: 80, y: 935 }, { x: 313, y: 935 }, { x: 545, y: 935 },
        { x: 80, y: 1162 }, { x: 313, y: 1162 }, { x: 545, y: 1162 }
      ])
    },
    bg: 'derived'
  },
  hex: {
    key: 'hex',
    style: 'hex',
    name: '六边形',
    hero: { kind: 'polygon', points: [[1035, 60], [2000, 60], [2000, 1050], [1045, 1050], [785, 632]] },
    lines: '<polyline points="2000,157 1040,157 787,632 1040,1112 2000,1112" fill="none" stroke="{WHITE}" stroke-width="7" stroke-linejoin="miter" stroke-miterlimit="10"/>',
    panels: [],
    text: { mode: 'band', band: { y: 722, h: 268 } },
    title: { x: 975, y: 733, size: 42 },
    desc: { x: 985, y: 795, size: 27, maxWidth: 940, lineGap: 34, maxBottom: 985, letterSpacingEm: 0.12 },
    code: { x: 60, y: 1255, size: 40, align: 'left', on: 'bg' },
    moodFrame: { x: 35, y: 120, w: 700, h: 970 },
    mood: { mode: 'mosaic', frame: 'white' },
    // 一排靠右对齐，块数变了也贴着右边
    swatch: { shape: 'round', size: 172, slots: n => rowRight(Math.max(0, Math.min(6, n)), 172, 45, 1968, 1185) },
    bg: 'derived'
  },
  circle: {
    key: 'circle',
    style: 'circle',
    name: '圆形',
    hero: { kind: 'circle', cx: 350, cy: 760, r: 790 },
    lines: '<circle cx="350" cy="760" r="790" fill="none" stroke="{WHITE}" stroke-width="7"/>',
    panels: [],
    text: { mode: 'band', band: { y: 278, h: 322 } },
    title: { x: 30, y: 322, size: 52 },
    desc: { x: 24, y: 400, size: 22, maxWidth: 990, lineGap: 22, maxBottom: 545, letterSpacingEm: 0.06 },
    code: { x: 1030, y: 560, size: 26, align: 'right', on: 'bg' },
    moodFrame: { x: 855, y: 55, w: 1130, h: 835 },
    mood: { mode: 'inset', frame: 'white', insets: CIRCLE_INSETS, blockedLeft: 0.25 },
    swatch: {
      shape: 'circle',
      size: 235,
      slots: fixedSlots([
        { x: 1190, y: 905 }, { x: 1450, y: 905 }, { x: 1710, y: 905 },
        { x: 1030, y: 1145 }, { x: 1290, y: 1145 }, { x: 1550, y: 1145 }
      ])
    },
    bg: 'derived'
  }
};

// ———————————————————————————— 生成版式 ————————————————————————————

/** 生成版式的骨架（前端 TEXTILE_LAYOUT_STYLES 与此一致） */
export const TEXTILE_STYLES = [
  { id: 'editorial', name: '时尚杂志' },
  { id: 'immersive', name: '满版沉浸' },
  { id: 'central', name: '中轴主体' },
  { id: 'cinematic', name: '横向分镜' },
  { id: 'organic', name: '圆形拱形' },
  { id: 'scrapbook', name: '设计手账' },
  { id: 'bento', name: '模块格子' },
  { id: 'gallery', name: '美术馆留白' },
  { id: 'index', name: '色彩索引' }
] as const;
export type TextileStyleId = (typeof TEXTILE_STYLES)[number]['id'];
export const TEXTILE_STYLE_IDS: string[] = TEXTILE_STYLES.map(s => s.id);

/** 可复现的伪随机（mulberry32） */
export function seededRandom(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T>(rnd: Rng, list: readonly T[]): T => list[Math.floor(rnd() * list.length) % list.length];
const n6 = (n: number) => Math.max(0, Math.min(6, n));

const heroLine = (h: HeroShape, offset: number, width: number, color = '{INK}'): string => {
  if (h.kind === 'circle') return `<circle cx="${h.cx}" cy="${h.cy}" r="${h.r + offset}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  if (h.kind === 'rect') return `<rect x="${h.x - offset}" y="${h.y - offset}" width="${h.w + offset * 2}" height="${h.h + offset * 2}" rx="${h.r ? h.r + offset : 0}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  if (h.kind === 'arch') {
    const g = { kind: 'arch' as const, x: h.x - offset, y: h.y - offset, w: h.w + offset * 2, h: h.h + offset * 2 };
    return `<path d="${heroPath(g)}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  }
  return '';
};

/** 主面料形状的 SVG path（画布坐标） */
export function heroPath(h: HeroShape): string {
  if (h.kind === 'polygon') return `M ${h.points.map(p => p.join(',')).join(' L ')} Z`;
  if (h.kind === 'circle') return `M ${h.cx - h.r},${h.cy} a ${h.r},${h.r} 0 1 0 ${h.r * 2},0 a ${h.r},${h.r} 0 1 0 ${-h.r * 2},0 Z`;
  if (h.kind === 'arch') {
    const r = h.w / 2;
    return `M ${h.x},${h.y + h.h} L ${h.x},${h.y + r} A ${r},${r} 0 0 1 ${h.x + h.w},${h.y + r} L ${h.x + h.w},${h.y + h.h} Z`;
  }
  const r = Math.min(h.r || 0, h.w / 2, h.h / 2);
  if (!r) return `M ${h.x},${h.y} H ${h.x + h.w} V ${h.y + h.h} H ${h.x} Z`;
  return `M ${h.x + r},${h.y} H ${h.x + h.w - r} A ${r},${r} 0 0 1 ${h.x + h.w},${h.y + r} V ${h.y + h.h - r} A ${r},${r} 0 0 1 ${h.x + h.w - r},${h.y + h.h} H ${h.x + r} A ${r},${r} 0 0 1 ${h.x},${h.y + h.h - r} V ${h.y + r} A ${r},${r} 0 0 1 ${h.x + r},${h.y} Z`;
}

export function heroBox(h: HeroShape): Rect {
  if (h.kind === 'circle') return { x: h.cx - h.r, y: h.cy - h.r, w: h.r * 2, h: h.r * 2 };
  if (h.kind === 'polygon') {
    const xs = h.points.map(p => p[0]);
    const ys = h.points.map(p => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return { x: h.x, y: h.y, w: h.w, h: h.h };
}

/** 绕中心旋转的矩形（手账版的主面料） */
function rotatedRect(cx: number, cy: number, w: number, h: number, deg: number): Pt[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as Pt[]).map(([x, y]) => [Math.round(cx + x * c - y * s), Math.round(cy + x * s + y * c)] as Pt);
}

/** 左右镜像：内容不变，整体翻过来（文字仍左对齐，只换位置） */
export function mirrorLayout(L: TextileLayoutSpec): TextileLayoutSpec {
  const W = TEXTILE_W;
  const mx = (r: Rect): Rect => ({ ...r, x: W - r.x - r.w });
  const hero: HeroShape =
    L.hero.kind === 'polygon'
      ? { kind: 'polygon', points: L.hero.points.map(([x, y]) => [W - x, y] as Pt) }
      : L.hero.kind === 'circle'
        ? { ...L.hero, cx: W - L.hero.cx }
        : { ...L.hero, x: W - L.hero.x - L.hero.w };
  const descX = W - L.desc.x - L.desc.maxWidth;
  const size = L.swatch.size;
  const slots = L.swatch.slots;
  return {
    ...L,
    hero,
    lines: L.lines ? `<g transform="translate(${W},0) scale(-1,1)">${L.lines}</g>` : '',
    panels: L.panels.map(p => ({ ...p, ...mx(p) })),
    text: L.text.mode === 'band' ? L.text : { ...L.text },
    title: { ...L.title, x: descX + (L.title.x - L.desc.x) },
    desc: { ...L.desc, x: descX },
    code: { ...L.code, x: W - L.code.x, align: L.code.align === 'left' ? 'right' : 'left' },
    moodFrame: mx(L.moodFrame),
    mood: { ...L.mood, insets: L.mood.insets?.map(set => set.map(([x, y, w, h]) => [1 - x - w, y, w, h])) },
    swatch: {
      ...L.swatch,
      // 镜像后仍按阅读顺序（从上到下、从左到右）排，自选副面料的顺序不会倒过来
      slots: n => slots(n).map(s => ({ x: W - s.x - size, y: s.y })).sort((a, b) => a.y - b.y || a.x - b.x),
      labels: L.swatch.labels === 'right' ? 'left' : L.swatch.labels === 'left' ? 'right' : undefined
    }
  };
}

type Skeleton = (rnd: Rng) => Omit<TextileLayoutSpec, 'key' | 'style' | 'name'> & { mirror?: boolean };

const SKELETONS: Record<TextileStyleId, Skeleton> = {
  // 01 时尚杂志：主面料占左侧整版，右侧氛围图网格 + 标题正文，底部一排色卡
  editorial: rnd => {
    const shape = pick(rnd, ['rect', 'arch'] as const);
    const hero: HeroShape = shape === 'rect' ? { kind: 'rect', x: 0, y: 0, w: 880, h: TEXTILE_H } : { kind: 'arch', x: 70, y: 70, w: 810, h: 1274 };
    return {
      hero,
      lines: shape === 'arch' && rnd() < 0.6 ? heroLine(hero, 18, 2) : '',
      rule: true,
      panels: [],
      text: { mode: 'plain' },
      title: { x: 960, y: 820, size: 64 },
      desc: { x: 960, y: 960, size: 24, maxWidth: 960, lineGap: 18, maxBottom: 1150, letterSpacingEm: 0.08 },
      code: { x: 1930, y: 1352, size: 30, align: 'right', on: 'bg' },
      moodFrame: { x: 960, y: 70, w: 970, h: 700 },
      mood: pick(rnd, [{ mode: 'mosaic', frame: 'white' }, { mode: 'inset', frame: 'white', insets: SLANT_INSETS }, { mode: 'mosaic', frame: 'none', radius: 14 }] as const),
      swatch: { shape: pick(rnd, ['round', 'square'] as const), size: 140, slots: n => rowLeft(n6(n), 140, 26, 960, 1180) },
      bg: pick(rnd, ['light', 'derived'] as const),
      mirror: rnd() < 0.5
    };
  },
  // 02 满版沉浸：主面料铺满，氛围图、色卡、文字作为模块浮在面料上
  immersive: rnd => {
    const radius = pick(rnd, [0, 24]);
    return {
      hero: { kind: 'rect', x: 0, y: 0, w: TEXTILE_W, h: TEXTILE_H },
      heroFirst: true,
      lines: rnd() < 0.5 ? `<rect x="40" y="40" width="1920" height="1334" fill="none" stroke="{WHITE}" stroke-width="2" opacity="0.85"/>` : '',
      panels: [{ x: 1240, y: 870, w: 670, h: 454, tone: 'dark', opacity: 0.78, radius }],
      text: { mode: 'plain', panel: 0 },
      title: { x: 1290, y: 910, size: 56 },
      desc: { x: 1290, y: 1000, size: 23, maxWidth: 570, lineGap: 18, maxBottom: 1290, letterSpacingEm: 0.08 },
      code: { x: 1910, y: 90, size: 34, align: 'right', on: 'hero' },
      moodFrame: { x: 90, y: 90, w: 860, h: 760 },
      mood: pick(rnd, [{ mode: 'inset', frame: 'white', insets: SLANT_INSETS }, { mode: 'mosaic', frame: 'white' }] as const),
      swatch: { shape: pick(rnd, ['round', 'circle'] as const), size: 150, slots: n => rowLeft(n6(n), 150, 28, 90, 960) },
      bg: 'derived',
      mirror: rnd() < 0.5
    };
  },
  // 03 中轴主体：主面料居中，一侧氛围图，另一侧文字与色卡
  central: rnd => {
    const shape = pick(rnd, ['arch', 'rect', 'round'] as const);
    const hero: HeroShape = shape === 'arch' ? { kind: 'arch', x: 680, y: 70, w: 640, h: 1274 } : { kind: 'rect', x: 680, y: 70, w: 640, h: 1274, r: shape === 'round' ? 40 : 0 };
    return {
      hero,
      lines: rnd() < 0.6 ? heroLine(hero, 18, 2) : '',
      panels: [],
      text: { mode: 'plain' },
      title: { x: 1390, y: 100, size: 58 },
      desc: { x: 1390, y: 200, size: 23, maxWidth: 540, lineGap: 18, maxBottom: 780, letterSpacingEm: 0.08 },
      code: { x: 1930, y: 1300, size: 30, align: 'right', on: 'bg' },
      moodFrame: { x: 70, y: 70, w: 550, h: 1274 },
      mood: pick(rnd, [{ mode: 'mosaic', frame: 'white' }, { mode: 'mosaic', frame: 'none', radius: 14 }] as const),
      swatch: { shape: pick(rnd, ['round', 'circle', 'square'] as const), size: 160, slots: n => gridSlots(n6(n), 3, 160, 25, 1390, 850) },
      bg: pick(rnd, ['derived', 'light', 'dark'] as const),
      mirror: rnd() < 0.5
    };
  },
  // 04 横向分镜：上下分层，面料一层、氛围图一层、文字色卡一层
  cinematic: rnd => {
    const heroTop = rnd() < 0.5;
    const frame = pick(rnd, [{ mode: 'strip', frame: 'none', radius: 0 }, { mode: 'strip', frame: 'none', radius: 16 }, { mode: 'strip', frame: 'white' }] as const);
    if (heroTop) {
      return {
        hero: { kind: 'rect', x: 0, y: 0, w: TEXTILE_W, h: 560 },
        lines: '',
        panels: [],
        text: { mode: 'plain' },
        title: { x: 70, y: 1070, size: 54 },
        desc: { x: 70, y: 1155, size: 22, maxWidth: 780, lineGap: 16, maxBottom: 1350, letterSpacingEm: 0.08 },
        code: { x: 1930, y: 480, size: 32, align: 'right', on: 'hero' },
        moodFrame: { x: 70, y: 620, w: 1860, h: 400 },
        mood: frame,
        swatch: { shape: pick(rnd, ['round', 'circle'] as const), size: 150, slots: n => rowRight(n6(n), 150, 24, 1930, 1110) },
        bg: pick(rnd, ['derived', 'dark', 'light'] as const),
        mirror: rnd() < 0.3
      };
    }
    return {
      hero: { kind: 'rect', x: 0, y: 530, w: TEXTILE_W, h: 530 },
      lines: '',
      panels: [],
      text: { mode: 'plain' },
      title: { x: 70, y: 1100, size: 50 },
      desc: { x: 70, y: 1180, size: 22, maxWidth: 780, lineGap: 16, maxBottom: 1370, letterSpacingEm: 0.08 },
      code: { x: 1930, y: 980, size: 32, align: 'right', on: 'hero' },
      moodFrame: { x: 70, y: 70, w: 1860, h: 400 },
      mood: frame,
      swatch: { shape: pick(rnd, ['round', 'circle'] as const), size: 140, slots: n => rowRight(n6(n), 140, 24, 1930, 1140) },
      bg: pick(rnd, ['derived', 'dark', 'light'] as const),
      mirror: rnd() < 0.3
    };
  },
  // 05 圆形拱形：大圆/拱形面料窗口，搭配小氛围图，柔和聚焦
  organic: rnd => {
    const shape = pick(rnd, ['circle', 'arch'] as const);
    const hero: HeroShape = shape === 'circle' ? { kind: 'circle', cx: 1420, cy: 680, r: 540 } : { kind: 'arch', x: 1000, y: 70, w: 860, h: 1180 };
    return {
      hero,
      lines: rnd() < 0.7 ? heroLine(hero, 22, 2) : '',
      panels: [],
      text: { mode: 'plain' },
      title: { x: 70, y: 845, size: 56 },
      desc: { x: 70, y: 935, size: 22, maxWidth: 760, lineGap: 16, maxBottom: 1180, letterSpacingEm: 0.08 },
      code: { x: 1930, y: 1340, size: 28, align: 'right', on: 'bg' },
      moodFrame: { x: 70, y: 70, w: 760, h: 720 },
      mood: pick(rnd, [{ mode: 'inset', frame: 'white', insets: SLANT_INSETS }, { mode: 'mosaic', frame: 'none', radius: 24 }] as const),
      swatch: { shape: 'circle', size: 120, slots: n => rowLeft(n6(n), 120, 22, 70, 1225) },
      bg: pick(rnd, ['derived', 'light'] as const),
      mirror: rnd() < 0.5
    };
  },
  // 06 设计手账：照片错位叠放、轻微旋转、胶带，像设计师的灵感工作台
  scrapbook: rnd => {
    const deg = (rnd() < 0.5 ? -1 : 1) * (2 + rnd() * 2.5);
    const pts = rotatedRect(1450, 560, 840, 840, deg);
    const tape = (x: number, y: number, a: number) => `<rect x="${x - 70}" y="${y - 20}" width="140" height="40" fill="#F3EEE2" opacity="0.78" transform="rotate(${a} ${x} ${y})"/>`;
    return {
      hero: { kind: 'polygon', points: pts },
      // 面料像一张贴上去的样卡：白边 + 两角胶带
      lines: `<polygon points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="{WHITE}" stroke-width="18" stroke-linejoin="round"/>` + tape(pts[0][0] + 40, pts[0][1] + 10, -38 + deg) + tape(pts[2][0] - 40, pts[2][1] - 10, -38 + deg),
      panels: [{ x: 1060, y: 1050, w: 870, h: 300, tone: 'light', opacity: 0.96, radius: 4 }],
      text: { mode: 'plain', panel: 0 },
      title: { x: 1100, y: 1075, size: 48 },
      desc: { x: 1100, y: 1150, size: 21, maxWidth: 790, lineGap: 15, maxBottom: 1335, letterSpacingEm: 0.06 },
      code: { x: 90, y: 1310, size: 30, align: 'left', on: 'bg' },
      moodFrame: { x: 70, y: 70, w: 880, h: 920 },
      mood: { mode: 'scrapbook', frame: 'none' },
      swatch: { shape: 'square', size: 140, slots: n => rowLeft(n6(n), 140, 22, 90, 1110) },
      bg: pick(rnd, ['light', 'derived'] as const),
      mirror: rnd() < 0.5
    };
  },
  // 07 模块格子（Bento）：大小不一的圆角模块，现代网格
  bento: rnd => {
    const r = 28;
    const big = 830;
    const small = 420;
    const g = 24;
    const heroRowTop = rnd() < 0.6;
    const yBig = heroRowTop ? 70 : 70 + small + g;
    const ySmall = heroRowTop ? 70 + big + g : 70;
    const tone = pick(rnd, ['dark', 'light'] as const);
    return {
      hero: { kind: 'rect', x: 70, y: yBig, w: 1020, h: big, r },
      lines: '',
      panels: [
        { x: 70, y: ySmall, w: 1020, h: small, tone, opacity: 1, radius: r },
        { x: 1114, y: ySmall, w: 816, h: small, tone: tone === 'dark' ? 'light' : 'dark', opacity: 0.22, radius: r }
      ],
      text: { mode: 'plain', panel: 0 },
      title: { x: 125, y: ySmall + 45, size: 52 },
      desc: { x: 125, y: ySmall + 128, size: 22, maxWidth: 740, lineGap: 16, maxBottom: ySmall + small - 40, letterSpacingEm: 0.08 },
      code: { x: 1040, y: ySmall + 40, size: 26, align: 'right', on: 'panel', panel: 0 },
      moodFrame: { x: 1114, y: yBig, w: 816, h: big },
      mood: { mode: 'mosaic', frame: 'none', radius: 22 },
      swatch: {
        shape: pick(rnd, ['round', 'circle'] as const),
        size: 150,
        slots: n => {
          const k = n6(n);
          const cols = Math.min(3, k) || 1;
          const rows = Math.ceil(k / 3) || 1;
          const x0 = 1114 + (816 - (cols * 150 + (cols - 1) * 40)) / 2;
          const y0 = ySmall + (small - (rows * 150 + (rows - 1) * 40)) / 2;
          return gridSlots(k, 3, 150, 40, Math.round(x0), Math.round(y0));
        }
      },
      bg: pick(rnd, ['derived', 'light', 'dark'] as const),
      mirror: rnd() < 0.5
    };
  },
  // 08 美术馆留白：大量留白，面料和氛围图像展品一样独立陈列
  gallery: rnd => {
    const hero: HeroShape = { kind: 'rect', x: 200, y: 160, w: 720, h: 900 };
    return {
      hero,
      lines: heroLine(hero, 26, 1.5) + `<rect x="1080" y="160" width="720" height="470" fill="none" stroke="{INK}" stroke-width="1.5" opacity="0.6"/>`,
      panels: [],
      text: { mode: 'plain' },
      title: { x: 1080, y: 700, size: 50 },
      desc: { x: 1080, y: 790, size: 21, maxWidth: 720, lineGap: 16, maxBottom: 1060, letterSpacingEm: 0.1 },
      code: { x: 1800, y: 1195, size: 26, align: 'right', on: 'bg' },
      moodFrame: { x: 1080, y: 160, w: 720, h: 470 },
      mood: { mode: pick(rnd, ['mosaic', 'strip'] as const), frame: 'none', radius: 0 },
      swatch: { shape: pick(rnd, ['circle', 'square'] as const), size: 100, slots: n => rowLeft(n6(n), 100, 44, 200, 1170) },
      bg: 'light',
      mirror: rnd() < 0.5
    };
  },
  // 09 色彩索引：色卡竖排成独立的色彩档案，旁边写色名色值
  index: rnd => {
    return {
      hero: { kind: 'rect', x: 520, y: 0, w: 860, h: TEXTILE_H },
      lines: rnd() < 0.6 ? `<line x1="490" y1="70" x2="490" y2="1344" stroke="{INK}" stroke-width="1.5" opacity="0.7"/>` : '',
      panels: [],
      text: { mode: 'plain' },
      title: { x: 1440, y: 880, size: 52 },
      desc: { x: 1440, y: 970, size: 21, maxWidth: 490, lineGap: 16, maxBottom: 1290, letterSpacingEm: 0.06 },
      code: { x: 1930, y: 1330, size: 28, align: 'right', on: 'bg' },
      moodFrame: { x: 1440, y: 70, w: 490, h: 760 },
      mood: { mode: 'mosaic', frame: pick(rnd, ['white', 'none'] as const), radius: 0 },
      swatch: { shape: pick(rnd, ['square', 'round'] as const), size: 168, slots: n => column(n6(n), 168, 50, 70, 78), labels: 'right' },
      bg: pick(rnd, ['derived', 'light', 'dark'] as const),
      mirror: rnd() < 0.5
    };
  }
};

export function isTextileStyle(v: unknown): v is TextileStyleId {
  return typeof v === 'string' && TEXTILE_STYLE_IDS.includes(v);
}

/** 生成版式：同一 style + seed 永远得到同一个版式 */
export function generateTextileLayout(style: TextileStyleId, seed: number): TextileLayoutSpec {
  const rnd = seededRandom(seed);
  const { mirror, ...rest } = SKELETONS[style](rnd);
  const name = TEXTILE_STYLES.find(s => s.id === style)!.name;
  const spec: TextileLayoutSpec = { ...rest, key: `${style}:${seed}`, style, name };
  return mirror ? mirrorLayout(spec) : spec;
}

/** 版式里各模块占的矩形（用于自检：互不重叠、都在画布里） */
export function layoutBlocks(L: TextileLayoutSpec, swatchCount = 6): Record<string, Rect> {
  const slots = L.swatch.slots(swatchCount);
  const labelW = L.swatch.labels ? 230 : 0;
  const sx0 = Math.min(...slots.map(s => s.x)) - (L.swatch.labels === 'left' ? labelW : 0);
  const sy0 = Math.min(...slots.map(s => s.y));
  const sx1 = Math.max(...slots.map(s => s.x)) + L.swatch.size + (L.swatch.labels === 'right' ? labelW : 0);
  const sy1 = Math.max(...slots.map(s => s.y)) + L.swatch.size;
  const codeW = L.code.size * 6;
  return {
    mood: L.moodFrame,
    text: { x: L.desc.x, y: L.title.y, w: L.desc.maxWidth, h: L.desc.maxBottom - L.title.y },
    swatch: { x: sx0, y: sy0, w: sx1 - sx0, h: sy1 - sy0 },
    code: { x: L.code.align === 'right' ? L.code.x - codeW : L.code.x, y: L.code.y, w: codeW, h: L.code.size * 1.3 }
  };
}
