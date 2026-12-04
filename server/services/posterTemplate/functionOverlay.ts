import type { OverlayOptions } from 'sharp';
import { renderText } from './posterFonts';
import type { FunctionEffectKind } from './posterConcept';
import type { PixelRect } from './templateA';

/**
 * 功能卖点标注层：按摩 / 加热 / 律动等功能的示意符号（矢量）+ 标注卡（真实字体）。
 * 生图模型画透视、按摩球和中文标注时会把沙发重画变形、字也是乱码，所以主场景只出干净照片，
 * 符号和文字全部在这里画，位置来自视觉模型对沙发部位的定位。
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
  /** 主角产品整体位置：标注卡放在它两侧 */
  productRect?: PixelRect | null;
  /** 标注卡要避开的区域（标题区） */
  avoid?: PixelRect[];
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

const overlaps = (a: PixelRect, b: PixelRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * 标注卡位置：放在产品左右两侧（按落点在产品哪半边），避开标题区，同侧多张自上而下不重叠。
 * 返回每张卡的左上角坐标，顺序与 anchors 一致。
 */
export function placeCallouts(
  anchors: Point[],
  sizes: Array<{ w: number; h: number }>,
  opts: { width: number; height: number; scale: number; productRect?: PixelRect | null; avoid?: PixelRect[] }
): Point[] {
  const { width: W, height: H, scale: S } = opts;
  const margin = 36 * S;
  const gap = 64 * S;
  const product = opts.productRect || {
    left: Math.min(...anchors.map(a => a.x)),
    right: Math.max(...anchors.map(a => a.x)),
    top: Math.min(...anchors.map(a => a.y)),
    bottom: Math.max(...anchors.map(a => a.y))
  };
  const midX = (product.left + product.right) / 2;
  const placed: Array<Point & { i: number; side: 'left' | 'right' }> = anchors.map((a, i) => {
    const { w, h } = sizes[i];
    let side: 'left' | 'right' = a.x < midX ? 'left' : 'right';
    const xFor = (sd: 'left' | 'right') => (sd === 'left' ? product.left - gap - w : product.right + gap);
    if (xFor(side) < margin || xFor(side) + w > W - margin) {
      const other = side === 'left' ? 'right' : 'left';
      if (xFor(other) >= margin && xFor(other) + w <= W - margin) side = other;
    }
    const x = clamp(xFor(side), margin, W - margin - w);
    let y = clamp(a.y - h / 2, margin, H - margin - h);
    for (const av of opts.avoid || []) {
      if (overlaps({ left: x, right: x + w, top: y, bottom: y + h }, av)) y = Math.min(H - margin - h, av.bottom + 24 * S);
    }
    return { x, y, i, side };
  });
  // 同侧的卡自上而下排开，互不重叠；超出底边就整体上移
  for (const side of ['left', 'right'] as const) {
    const group = placed.filter(p => p.side === side).sort((p, q) => p.y - q.y);
    for (let k = 1; k < group.length; k++) {
      const prev = group[k - 1];
      const minY = prev.y + sizes[prev.i].h + 22 * S;
      if (group[k].y < minY) group[k].y = minY;
    }
    const last = group[group.length - 1];
    if (last) {
      const overflow = last.y + sizes[last.i].h - (H - margin);
      if (overflow > 0) for (const p of group) p.y = Math.max(margin, p.y - overflow);
    }
  }
  return placed.sort((p, q) => p.i - q.i).map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }));
}

/** 生成功能标注的全部叠加层（符号 → 引线 → 标注卡底 → 文字），直接拼进主场景的 composite 列表 */
export async function functionOverlayLayers(input: FunctionOverlayInput): Promise<OverlayOptions[]> {
  const { width: W, height: H, scale: S, accent } = input;
  const effects = input.effects.filter(e => e.rect.right > e.rect.left && e.rect.bottom > e.rect.top);
  if (!effects.length) return [];

  const symbols = effects.map((e, i) => effectSymbol(e.kind, e.rect, S, accent, i));

  const padX = 24 * S;
  const padY = 16 * S;
  const texts = await Promise.all(
    effects.map(async e => {
      const label = await renderText(e.label, { role: 'serif', size: 34 * S, weight: 600, color: '#2B2622', letterSpacingEm: 0.08 });
      const desc = e.desc ? await renderText(e.desc, { role: 'sans', size: 20 * S, weight: 400, color: '#6B5F55', letterSpacingEm: 0.06 }) : null;
      return { label, desc };
    })
  );
  const sizes = texts.map(t => ({
    w: Math.round(Math.max(t.label.width, t.desc?.width || 0) + padX * 2 + 14 * S),
    h: Math.round(t.label.height + (t.desc ? 6 * S + t.desc.height : 0) + padY * 2)
  }));
  const cards = placeCallouts(
    symbols.map(s => s.anchor),
    sizes,
    { width: W, height: H, scale: S, productRect: input.productRect, avoid: input.avoid }
  );

  const leaders = symbols.map((s, i) => {
    const c = cards[i];
    const { w, h } = sizes[i];
    const fromX = c.x + w / 2 < s.anchor.x ? c.x + w : c.x;
    const fromY = c.y + h / 2;
    return `
<line x1="${r1(fromX)}" y1="${r1(fromY)}" x2="${r1(s.anchor.x)}" y2="${r1(s.anchor.y)}" stroke="#FFFFFF" stroke-opacity="0.92" stroke-width="${r1(2.5 * S)}" filter="url(#shadow)"/>
<circle cx="${r1(s.anchor.x)}" cy="${r1(s.anchor.y)}" r="${r1(8 * S)}" fill="#FFFFFF" stroke="${accent}" stroke-width="${r1(3 * S)}" filter="url(#shadow)"/>`;
  });
  const cardRects = cards.map((c, i) => {
    const { w, h } = sizes[i];
    return `
<rect x="${c.x}" y="${c.y}" width="${w}" height="${h}" rx="${r1(18 * S)}" fill="#FFFFFF" fill-opacity="0.86" filter="url(#shadow)"/>
<rect x="${r1(c.x + 12 * S)}" y="${r1(c.y + padY + 4 * S)}" width="${r1(4 * S)}" height="${r1(h - padY * 2 - 8 * S)}" rx="${r1(2 * S)}" fill="${accent}"/>`;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="${r1(5 * S)}" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%">
    <feDropShadow dx="0" dy="${r1(3 * S)}" stdDeviation="${r1(6 * S)}" flood-color="#000000" flood-opacity="0.22"/>
  </filter>
</defs>
${symbols.map(s => s.svg).join('\n')}
${leaders.join('\n')}
${cardRects.join('\n')}
</svg>`;

  const layers: OverlayOptions[] = [{ input: Buffer.from(svg), left: 0, top: 0 }];
  texts.forEach((t, i) => {
    const c = cards[i];
    const x = Math.round(c.x + padX + 14 * S);
    let y = Math.round(c.y + padY);
    layers.push({ input: t.label.buffer, left: x, top: y });
    y += t.label.height + 6 * S;
    if (t.desc) layers.push({ input: t.desc.buffer, left: x, top: y });
  });
  return layers;
}
