import type { OverlayOptions } from 'sharp';
import type { FunctionEffectKind } from './posterConcept';
import type { PixelRect } from './templateA';

/**
 * 功能效果层：按摩 / 加热 / 律动等功能的动效示意符号（矢量），不加文字标注。
 * 生图模型画透视、按摩球时会把沙发重画变形，所以主场景只出干净照片，
 * 效果符号在这里画，位置来自视觉模型对沙发部位的定位。
 */

export interface PlacedEffect {
  kind: FunctionEffectKind;
  label: string;
  desc?: string;
  /** 这个功能对应的沙发部位（排版画面像素坐标） */
  rect: PixelRect;
}

export interface FunctionOverlayInput {
  /** 主场景排版尺寸 */
  width: number;
  height: number;
  /** 成品倍率 */
  scale: number;
  accent: string;
  effects: PlacedEffect[];
}

interface Point { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

/** 每种功能的符号（SVG 片段）和标注线落点 */
export function effectSymbol(kind: FunctionEffectKind, rect: PixelRect, S: number, accent: string, idx: number): { svg: string; anchor: Point } {
  const w = Math.max(1, rect.right - rect.left);
  const h = Math.max(1, rect.bottom - rect.top);
  const cx = rect.left + w / 2;
  const cy = rect.top + h / 2;
  const id = `g${idx}`;

  if (kind === 'massage') {
    // 靠背上的透视窗：胶囊形半透明窗 + 中间轨道 + 两颗按摩球 + 上下箭头
    const ww = clamp(w * 0.4, 100 * S, 230 * S);
    const wh = clamp(h * 0.72, 190 * S, 440 * S);
    const x = cx - ww / 2;
    const y = cy - wh / 2;
    const br = ww * 0.27;
    const b1 = y + wh * 0.32;
    const b2 = y + wh * 0.68;
    const chevron = (yy: number, up: boolean) => {
      const d = (up ? -1 : 1) * 12 * S;
      return `<path d="M ${r1(cx - 16 * S)} ${r1(yy - d / 2)} L ${r1(cx)} ${r1(yy + d / 2)} L ${r1(cx + 16 * S)} ${r1(yy - d / 2)}" fill="none" stroke="#FFFFFF" stroke-width="${r1(4 * S)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)"/>`;
    };
    const svg = `
<defs>
  <radialGradient id="${id}ball" cx="40%" cy="35%" r="65%">
    <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
    <stop offset="55%" stop-color="${accent}" stop-opacity="0.85"/>
    <stop offset="100%" stop-color="${accent}" stop-opacity="0.55"/>
  </radialGradient>
</defs>
<rect x="${r1(x)}" y="${r1(y)}" width="${r1(ww)}" height="${r1(wh)}" rx="${r1(ww / 2)}" fill="#FFFFFF" fill-opacity="0.16" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="${r1(3 * S)}" filter="url(#glow)"/>
<line x1="${r1(cx)}" y1="${r1(y + ww * 0.42)}" x2="${r1(cx)}" y2="${r1(y + wh - ww * 0.42)}" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="${r1(2.5 * S)}" stroke-dasharray="${r1(8 * S)} ${r1(8 * S)}"/>
<circle cx="${r1(cx)}" cy="${r1(b1)}" r="${r1(br)}" fill="url(#${id}ball)" filter="url(#glow)"/>
<circle cx="${r1(cx)}" cy="${r1(b2)}" r="${r1(br)}" fill="url(#${id}ball)" filter="url(#glow)"/>
${chevron(y + wh * 0.11, true)}
${chevron(y + wh * 0.89, false)}`;
    return { svg, anchor: { x: cx, y: cy } };
  }

  if (kind === 'heat') {
    // 座面上方升起的三道热浪 + 座面暖光
    const len = clamp(h * 1.1, 110 * S, 240 * S);
    const gap = clamp(w * 0.16, 34 * S, 70 * S);
    const amp = 12 * S;
    const wave = (x0: number) => {
      const y0 = cy;
      const seg = len / 4;
      let d = `M ${r1(x0)} ${r1(y0)}`;
      for (let i = 0; i < 4; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        d += ` q ${r1(dir * amp)} ${r1(-seg / 2)} 0 ${r1(-seg)}`;
      }
      return `<path d="${d}" fill="none" stroke="url(#${id}heat)" stroke-width="${r1(6 * S)}" stroke-linecap="round" filter="url(#glow)"/>`;
    };
    const svg = `
<defs>
  <linearGradient id="${id}heat" x1="0" y1="1" x2="0" y2="0">
    <stop offset="0%" stop-color="#FF7A2F" stop-opacity="1"/>
    <stop offset="70%" stop-color="#FFB15C" stop-opacity="0.75"/>
    <stop offset="100%" stop-color="#FFD9A0" stop-opacity="0"/>
  </linearGradient>
  <radialGradient id="${id}warm" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#FF9A4D" stop-opacity="0.45"/>
    <stop offset="100%" stop-color="#FF9A4D" stop-opacity="0"/>
  </radialGradient>
</defs>
<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(Math.max(w * 0.45, 90 * S))}" ry="${r1(Math.max(h * 0.35, 40 * S))}" fill="url(#${id}warm)"/>
${wave(cx - gap)}
${wave(cx)}
${wave(cx + gap)}`;
    return { svg, anchor: { x: cx, y: cy - len * 0.5 } };
  }

  if (kind === 'rhythm') {
    // 底座两侧向外扩散的律动波纹 + 底部节拍线
    const r0 = clamp(w * 0.22, 40 * S, 120 * S);
    const arcs: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = r0 + i * 26 * S;
      const a = (35 * Math.PI) / 180;
      const op = (0.95 - i * 0.25).toFixed(2);
      for (const side of [1, -1]) {
        const x1 = cx + side * r * Math.cos(a);
        const x2 = x1;
        const yTop = cy - r * Math.sin(a);
        const yBot = cy + r * Math.sin(a);
        arcs.push(`<path d="M ${r1(x1)} ${r1(yTop)} A ${r1(r)} ${r1(r)} 0 0 ${side > 0 ? 1 : 0} ${r1(x2)} ${r1(yBot)}" fill="none" stroke="#FFFFFF" stroke-opacity="${op}" stroke-width="${r1(5 * S)}" stroke-linecap="round" filter="url(#glow)"/>`);
      }
    }
    // 节拍线：一段起伏的折线，表示随节奏律动
    const bw = Math.min(r0 * 1.4, 150 * S);
    const pts = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((t, i) => {
      const amp = [0, 10, -18, 24, -24, 18, -10, 0][i] * S;
      return `${r1(cx - bw / 2 + t * bw)},${r1(cy + amp)}`;
    });
    arcs.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${accent}" stroke-width="${r1(5 * S)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)"/>`);
    return { svg: arcs.join('\n'), anchor: { x: cx, y: cy } };
  }

  if (kind === 'recline') {
    // 脚踏旁的弧形箭头：表示伸展方向
    const r = clamp(Math.max(w, h) * 0.5, 50 * S, 140 * S);
    const sx = cx - r * 0.7, sy = cy - r * 0.5;
    const ex = cx + r * 0.7, ey = cy + r * 0.3;
    const svg = `
<path d="M ${r1(sx)} ${r1(sy)} Q ${r1(cx + r * 0.6)} ${r1(cy - r * 0.8)} ${r1(ex)} ${r1(ey)}" fill="none" stroke="#FFFFFF" stroke-width="${r1(5 * S)}" stroke-linecap="round" filter="url(#glow)"/>
<path d="M ${r1(ex - 18 * S)} ${r1(ey - 6 * S)} L ${r1(ex)} ${r1(ey)} L ${r1(ex + 2 * S)} ${r1(ey - 20 * S)}" fill="none" stroke="#FFFFFF" stroke-width="${r1(5 * S)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#glow)"/>`;
    return { svg, anchor: { x: cx, y: cy } };
  }

  // 其他功能：双圈光环
  const rr = clamp(Math.min(w, h) * 0.25, 22 * S, 60 * S);
  const svg = `
<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(rr)}" fill="none" stroke="#FFFFFF" stroke-width="${r1(4 * S)}" filter="url(#glow)"/>
<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(rr * 1.6)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="${r1(3 * S)}"/>`;
  return { svg, anchor: { x: cx, y: cy } };
}

/** 生成功能效果层：只画在对应部位上的矢量动效符号，不加文字标注，直接拼进主场景的 composite 列表 */
export async function functionOverlayLayers(input: FunctionOverlayInput): Promise<OverlayOptions[]> {
  const { width: W, height: H, scale: S, accent } = input;
  const effects = input.effects.filter(e => e.rect.right > e.rect.left && e.rect.bottom > e.rect.top);
  if (!effects.length) return [];
  const symbols = effects.map((e, i) => effectSymbol(e.kind, e.rect, S, accent, i));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="${r1(5 * S)}" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
</defs>
${symbols.map(s => s.svg).join('\n')}
</svg>`;
  return [{ input: Buffer.from(svg), left: 0, top: 0 }];
}
