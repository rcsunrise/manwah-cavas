import { describe, expect, it } from 'vitest';
import { COPY_LIMITS, COPY_MODELS, copyPrompt, parseDetailCopy, parseMainCopy } from '../services/posterTemplate/copyFromImage';

describe('海报文案反推', () => {
  it('提示词带上用户写的特点；没写特点就只看图', () => {
    expect(copyPrompt('main', '电动 按摩 加热')).toContain('「电动 按摩 加热」');
    expect(copyPrompt('main', '')).toContain('只根据图里看得见的');
    expect(copyPrompt('detail', '侧袋', { hasDetailPhoto: true })).toContain('细节实拍');
    expect(copyPrompt('detail', '侧袋', { hasDetailPhoto: false })).toContain('还没有实拍');
    // 6 格时细节正文只写两个短语
    expect(copyPrompt('detail', '', { detailCount: 6 })).toContain('两个 4 字短语');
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
});
