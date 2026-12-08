import { describe, expect, it } from 'vitest';
import { COPY_LIMITS, COPY_MODELS, clipAtPunct, copyPrompt, parseDetailCopy, parseMainCopy } from '../services/posterTemplate/copyFromImage';

describe('海报文案反推', () => {
  it('提示词带上用户写的特点；没写特点就只看图', () => {
    expect(copyPrompt('main', '电动 按摩 加热')).toContain('「电动 按摩 加热」');
    expect(copyPrompt('main', '')).toContain('只根据图里看得见的');
    expect(copyPrompt('detail', '侧袋', { hasDetailPhoto: true })).toContain('细节实拍');
    expect(copyPrompt('detail', '侧袋', { hasDetailPhoto: false })).toContain('还没有实拍');
    // 5–6 格底部只放得下一行：一句短句；3 格写完整的话
    expect(copyPrompt('detail', '', { detailCount: 6 })).toContain('一句 10–16 字的短句');
    expect(copyPrompt('detail', '', { detailCount: 3 })).toContain('18–26 字');
    expect(copyPrompt('detail', '', { detailCount: 4 })).toContain('16–22 字');
  });

  it('学同行沙发海报：细节标题要写出部位名，不要意象化', () => {
    const p = copyPrompt('detail', '');
    expect(p).toContain('部位名一定要出现');
    expect(p).toContain('扶手、靠背、头枕');
    expect(p).not.toContain('不要直白的部位名称');
    // 主文案：副标题逗号两短句、不要句号
    expect(copyPrompt('main', '')).toContain('一个逗号分成两个短句');
  });

  it('模型和智能体对话默认的一致（gpt-6 → gpt-6-astra 优先）', () => {
    expect(COPY_MODELS[0]).toBe('gpt-6-astra');
  });

  it('主文案：取最后一行 JSON，去掉引号、按海报字数截断', () => {
    const r = parseMainCopy('思路……\n{"name": "「暖拥之境」", "subtitle": "一键加热按摩，把疲惫轻轻揉开，回到松弛。", "inspiration": "灵感源于冬日壁炉旁那一刻被包裹的温度与安心感受"}');
    expect(r!.name).toBe('暖拥之境');
    expect(Array.from(r!.subtitle).length).toBeLessThanOrEqual(COPY_LIMITS.subtitle);
    expect(Array.from(r!.inspiration).length).toBeLessThanOrEqual(COPY_LIMITS.inspiration);
    expect(parseMainCopy('没有 JSON')).toBeNull();
    expect(parseMainCopy('{"name":"月弧","subtitle":"于静谧之间，安放从容。","inspiration":"x"}')!.subtitle).toBe('于静谧之间，安放从容');
  });

  it('细节文案：标题只留汉字，正文短语用“ · ”连接', () => {
    const r = parseDetailCopy('{"title": "揉按舒展", "desc": "背部按摩•分段包覆・松弛自在"}');
    expect(r).toEqual({ title: '揉按舒展', desc: '背部按摩 · 分段包覆 · 松弛自在' });
  });

  it('细节正文有温度：写体感和生活片刻；其他格写过的场景不重复', () => {
    expect(copyPrompt('detail', '')).toContain('生活片刻');
    const p = copyPrompt('detail', '', { siblings: ['头枕可调，追剧更放松。'] });
    expect(p).toContain('「头枕可调，追剧更放松。」');
    expect(p).toContain('不要重复');
    expect(copyPrompt('detail', '')).not.toContain('其他细节格已经写了');
  });

  it('正文超长时在标点处截断，不切半个词', () => {
    const long = '圆弧扶手包覆饱满软包，手臂搭上去自然放松，倚着追剧也舒服，陪你闲坐一个慢慢的午后时光。';
    const r = clipAtPunct(long, 40);
    expect(Array.from(r).length).toBeLessThanOrEqual(40);
    expect(r.endsWith('。')).toBe(true);
    expect(clipAtPunct('短句。', 40)).toBe('短句。');
  });
});
