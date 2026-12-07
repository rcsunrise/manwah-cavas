import { describe, expect, it } from 'vitest';
import { FIXED_LAYOUTS, TEXTILE_H, TEXTILE_STYLE_IDS, TEXTILE_W, generateTextileLayout, heroBox, layoutBlocks, mirrorLayout, type Rect, type TextileStyleId } from '../services/posterTemplate/textileLayouts';
import { moodCollage, resolveTextileLayout } from '../services/posterTemplate/textilePoster';

const overlap = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
const inside = (r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.w <= TEXTILE_W && r.y + r.h <= TEXTILE_H;

describe('生成版式（随机排版）', () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);

  it.each(TEXTILE_STYLE_IDS)('%s：各模块在画布内、互不重叠，主面料面积够大', style => {
    for (const seed of seeds) {
      const L = generateTextileLayout(style as TextileStyleId, seed);
      for (const n of [1, 3, 6]) {
        const b = layoutBlocks(L, n);
        for (const [k, r] of Object.entries(b)) expect(inside(r), `${L.key} ${k} 出界 ${JSON.stringify(r)}`).toBe(true);
        const keys = Object.keys(b);
        for (let i = 0; i < keys.length; i++)
          for (let j = i + 1; j < keys.length; j++) expect(overlap(b[keys[i]], b[keys[j]]), `${L.key} n=${n} ${keys[i]} 压住 ${keys[j]}`).toBe(false);
        const hero = heroBox(L.hero);
        if (!L.heroFirst) {
          // 主面料不是满版时：氛围图、色卡、文字都不压在面料上（面料包围盒按 2% 收一点，旋转的手账面料边角不算）
          const shrink = { x: hero.x + hero.w * 0.02, y: hero.y + hero.h * 0.02, w: hero.w * 0.96, h: hero.h * 0.96 };
          for (const k of ['mood', 'text', 'swatch']) expect(overlap(shrink, b[k]), `${L.key} ${k} 压住主面料`).toBe(false);
        }
        const area = Math.min(hero.w, TEXTILE_W) * Math.min(hero.h, TEXTILE_H);
        expect(area / (TEXTILE_W * TEXTILE_H)).toBeGreaterThan(0.2);
        // 文字放在面板上时要在面板里
        if (L.text.mode === 'plain' && L.text.panel !== undefined) {
          const p = L.panels[L.text.panel];
          expect(b.text.x >= p.x && b.text.y >= p.y && b.text.x + b.text.w <= p.x + p.w && b.text.y + b.text.h <= p.y + p.h, `${L.key} 文字超出面板`).toBe(true);
        }
        // 氛围图格子都在框里
        for (const r of moodCollage(L, 3)) expect(r.x >= L.moodFrame.x - 1 && r.y >= L.moodFrame.y - 1 && r.x + r.w <= L.moodFrame.x + L.moodFrame.w + 1).toBe(true);
      }
    }
  });

  it('同一 style + seed 结果一样，不同种子会变出不同组合', () => {
    const a = JSON.stringify(generateTextileLayout('editorial', 5), (k, v) => (typeof v === 'function' ? undefined : v));
    const b = JSON.stringify(generateTextileLayout('editorial', 5), (k, v) => (typeof v === 'function' ? undefined : v));
    expect(a).toBe(b);
    const variants = new Set(seeds.map(s => JSON.stringify(generateTextileLayout('central', s), (k, v) => (typeof v === 'function' ? undefined : v === undefined ? null : v)).replace(/"key":"[^"]+"/, '')));
    expect(variants.size).toBeGreaterThan(4);
  });

  it('镜像两次回到原样；resolveTextileLayout 没给骨架时用参考图版式', () => {
    const L = generateTextileLayout('gallery', 1);
    const back = mirrorLayout(mirrorLayout(L));
    expect(back.moodFrame).toEqual(L.moodFrame);
    expect(back.swatch.slots(4)).toEqual(L.swatch.slots(4));
    // 镜像后色卡仍从左到右排
    const m = mirrorLayout(generateTextileLayout('gallery', 1)).swatch.slots(4);
    expect(m.map(s => s.x)).toEqual([...m.map(s => s.x)].sort((a, b) => a - b));
    expect(resolveTextileLayout('hex')).toBe(FIXED_LAYOUTS.hex);
    expect(resolveTextileLayout('hex', 'nope', 3)).toBe(FIXED_LAYOUTS.hex);
    expect(resolveTextileLayout('hex', 'bento', 3).key).toBe('bento:3');
  });
});
