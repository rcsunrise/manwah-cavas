import { describe, expect, it, vi } from 'vitest';

// 对话模型打桩：记下每个模型的调用次数；构思总是返回同一个名字（和“已做过”撞名）
const calls: string[] = [];
vi.mock('../services/posterTemplate/chatFallback', () => ({
  CHAT_FALLBACK_MODELS: ['gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-astra'],
  chatCompletionText: async (p: { models?: string[]; prompt: string }) => {
    const model = p.models?.[0] || 'default';
    // 单椅判断（不带 models）不计
    if (!p.models) return { text: '否', model };
    calls.push(model);
    return { text: JSON.stringify({ name: '云栖', subtitle: '副标题', scene: '客厅', details: [] }), model };
  }
}));

import { CONCEPT_BUDGET_MS, generatePosterConcept } from '../services/posterTemplate/posterConcept';

describe('构思：astra / sol 并发，撞名重试共用一个时限', () => {
  it('一轮构思同时问 astra 和 sol', async () => {
    calls.length = 0;
    const c = await generatePosterConcept({});
    expect(calls.sort()).toEqual(['gpt-6-astra', 'gpt-6.1-sol']);
    expect(c.name).toBe('云栖');
  });

  it('时间充裕时撞名会重新构思一轮', async () => {
    calls.length = 0;
    await generatePosterConcept({ used: [{ name: '云栖' }] });
    expect(calls).toHaveLength(4);
  });

  it('剩余时间不够时不再重新构思，沿用撞名那版', async () => {
    calls.length = 0;
    const c = await generatePosterConcept({ used: [{ name: '云栖' }], startedAt: Date.now() - CONCEPT_BUDGET_MS + 30_000 });
    expect(calls).toHaveLength(2);
    expect(c.name).toBe('云栖');
  });
});
