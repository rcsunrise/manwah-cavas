import { describe, expect, it } from 'vitest';
import { CONCEPT_BUDGET_MS, CONCEPT_GEMINI_TIMEOUT_MS, conceptFallbackModels, withDeadline } from '../services/posterTemplate/posterConcept';

describe('构思超时', () => {
  it('按时完成就原样返回', async () => {
    await expect(withDeadline(Promise.resolve('ok'), 1000, 'x')).resolves.toBe('ok');
  });

  it('超过时限就报“没有响应”，不再等底层请求', async () => {
    const never = new Promise<string>(() => {});
    const t = Date.now();
    await expect(withDeadline(never, 50, 'gemini-3.6-flash')).rejects.toThrow('gemini-3.6-flash 0 秒内没有响应');
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it('网关不通时 4 分钟内报错，gemini 给兜底模型留出时间', () => {
    expect(CONCEPT_BUDGET_MS).toBeLessThanOrEqual(240_000);
    expect(CONCEPT_GEMINI_TIMEOUT_MS).toBeLessThan(CONCEPT_BUDGET_MS - 60_000);
  });

  it('兜底先试模型链里没有的 gpt-6-astra，刚试过的 sol 放后面', () => {
    const order = conceptFallbackModels();
    expect(order[0]).toBe('gpt-6-astra');
    expect(order).toHaveLength(3);
  });
});
