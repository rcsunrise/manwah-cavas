import { describe, expect, it } from 'vitest';
import { buildFixedPosterCopy, detailSlotsOf } from '../posterCopy';

describe('buildFixedPosterCopy', () => {
  it('returns undefined when nothing was entered', () => {
    expect(buildFixedPosterCopy(undefined, [])).toBeUndefined();
    expect(buildFixedPosterCopy({ title: ' ', body: '', details: [{ title: '', desc: '' }] }, ['https://a/1.jpg'])).toBeUndefined();
  });

  it('splits the body into subtitle (line 1) and inspiration (rest)', () => {
    const r = buildFixedPosterCopy({ title: '曜境', body: '墨色映光，舒展有度\n灵感源于墨黑皮纹与明亮天际的色彩对话' }, []);
    expect(r).toEqual({ name: '曜境', subtitle: '墨色映光，舒展有度', inspiration: '灵感源于墨黑皮纹与明亮天际的色彩对话' });
  });

  it('numbers detail copy by photo order and puts empty-slot copy into otherDetails', () => {
    // 第 2 格没有实拍（null），第 4 格是失效的 blob 预览，都不算实拍
    const slots = ['https://a/1.jpg', null, 'data:image/jpeg;base64,xx', 'blob:http://x/1'];
    const r = buildFixedPosterCopy(
      {
        details: [
          { title: '轻托离地', desc: '稳固支撑 · 利落收边 · 安定从容' },
          { title: '臂弯有度' },
          { desc: '分区支撑 · 分段车缝 · 贴合背脊' },
          { title: '肌理温存' }
        ]
      },
      slots
    );
    expect(r?.photoDetails).toEqual([
      { photo: 1, title: '轻托离地', desc: '稳固支撑 · 利落收边 · 安定从容' },
      { photo: 2, desc: '分区支撑 · 分段车缝 · 贴合背脊' }
    ]);
    expect(r?.otherDetails).toEqual([{ title: '臂弯有度' }, { title: '肌理温存' }]);
  });

  it('trims to the poster limits', () => {
    const r = buildFixedPosterCopy({ title: '一二三四五六' }, []);
    expect(r?.name).toBe('一二三四');
  });
});

describe('detailSlotsOf', () => {
  it('没上传过细节图也有 3 格，最多 6 格', () => {
    expect(detailSlotsOf(undefined)).toEqual([null, null, null]);
    expect(detailSlotsOf(['https://a/1.jpg'])).toEqual(['https://a/1.jpg', null, null]);
    expect(detailSlotsOf(Array.from({ length: 8 }, (_, i) => `https://a/${i}.jpg`))).toHaveLength(6);
  });

  it('没有细节实拍时，3 格里录的文案（如 AI 反推）也要带去生成海报', () => {
    const copy = {
      title: '墨岸',
      details: [
        { title: '外翻扶手', desc: '外翻式扶手向两侧自然外展，厚实软包托住手臂。' },
        { title: '分段式靠背', desc: '分段软包贴合背部，让一天的忙碌慢慢散去。' },
        { title: '金属高脚', desc: '金属高脚撑起沙发，视觉上更显轻盈。' }
      ]
    };
    // 修复前：detailImages 为空时传进来的是 []，三格文案全部丢失
    expect(buildFixedPosterCopy(copy, [])?.otherDetails).toBeUndefined();
    const r = buildFixedPosterCopy(copy, detailSlotsOf(undefined));
    expect(r?.otherDetails?.map(d => d.title)).toEqual(['外翻扶手', '分段式靠背', '金属高脚']);
    expect(r?.photoDetails).toBeUndefined();
  });
});
