import { describe, expect, it } from 'vitest';
import { fitDetailTitleSize } from '../services/posterTemplate/templateA';
import { renderText } from '../services/posterTemplate/posterFonts';
import { DETAIL_TITLE_RULE, detailTitleRule } from '../services/posterTemplate/sofaCopyStyle';
import { copyPrompt } from '../services/posterTemplate/copyFromImage';
import { buildConceptPrompt } from '../services/posterTemplate/posterConcept';

// 12-08 陶境：4 格时“圆弧软包扶手”等 6 字标题剩一个字掉到第二行
describe('细节标题一行放下', () => {
  const W4 = 175; // 4 格文字区宽度（约）

  it('4 格放不下 6 字标题时缩小字号到一行放下，最小 24', async () => {
    const size = await fitDetailTitleSize('圆弧软包扶手', 32, 24, W4);
    expect(size).toBeLessThan(32);
    expect(size).toBeGreaterThanOrEqual(24);
    const r = await renderText('圆弧软包扶手', { role: 'serif', weight: 600, letterSpacingEm: 0.06, color: '#000000', size });
    expect(r.width).toBeLessThanOrEqual(W4);
  });

  it('放得下的标题保持原字号', async () => {
    expect(await fitDetailTitleSize('独立头枕', 32, 24, W4)).toBe(32);
  });

  it('4 格以上提示写短标题；3 格不变', () => {
    expect(detailTitleRule(3)).toBe(DETAIL_TITLE_RULE);
    expect(detailTitleRule(4)).toContain('标题尽量 4–5 字');
    expect(copyPrompt('detail', '', { detailCount: 4 })).toContain('标题尽量 4–5 字');
    expect(buildConceptPrompt({ detailCount: 4 } as any)).toContain('标题尽量 4–5 字');
    expect(buildConceptPrompt({ detailCount: 3 } as any)).not.toContain('标题尽量 4–5 字');
  });
});
