import { describe, expect, it } from 'vitest';
import { CONCEPT_BACKUP_MODELS, CONCEPT_BUDGET_MS, CONCEPT_RACE_MODELS, raceFirstSuccess, withDeadline } from '../services/posterTemplate/posterConcept';
import { modelsToTry, normalizeTextModel, TEXT_MODEL_CHAIN } from '../ai/textModelChain';

describe('构思超时', () => {
  it('按时完成就原样返回', async () => {
    await expect(withDeadline(Promise.resolve('ok'), 1000, 'x')).resolves.toBe('ok');
  });

  it('超过时限就报“没有响应”，不再等底层请求', async () => {
    const never = new Promise<string>(() => {});
    const t = Date.now();
    await expect(withDeadline(never, 50, 'gpt-6-astra')).rejects.toThrow('gpt-6-astra 0 秒内没有响应');
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it('整次构思 4 分钟内有结果或报错（云端单次请求 300 秒上限）', () => {
    expect(CONCEPT_BUDGET_MS).toBeLessThanOrEqual(240_000);
  });

  it('astra 和 sol 并发构思，gpt-6-sol 做备用', () => {
    expect(CONCEPT_RACE_MODELS).toEqual(['gpt-6-astra', 'gpt-6.1-sol']);
    expect(CONCEPT_BACKUP_MODELS).toEqual(['gpt-6-sol']);
  });
});

describe('raceFirstSuccess', () => {
  const delay = <T,>(ms: number, v: T, signal: AbortSignal, fail = false) =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => (fail ? reject(new Error(String(v))) : resolve(v)), ms);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
    });

  it('用先返回的结果，并取消另一个', async () => {
    let slowAborted = false;
    const r = await raceFirstSuccess([
      s => { s.addEventListener('abort', () => { slowAborted = true; }); return delay(200, 'astra', s); },
      s => delay(10, 'sol', s)
    ]);
    expect(r).toBe('sol');
    expect(slowAborted).toBe(true);
  });

  it('先返回的失败了，等另一个成功的', async () => {
    const r = await raceFirstSuccess([s => delay(5, '坏 JSON', s, true), s => delay(30, 'astra', s)]);
    expect(r).toBe('astra');
  });

  it('全部失败抛最后一个错误', async () => {
    await expect(raceFirstSuccess([s => delay(5, 'a 失败', s, true), s => delay(10, 'b 失败', s, true)])).rejects.toThrow('b 失败');
  });
});

describe('文本模型链', () => {
  it('网关没开通的 gemini-3-flash-preview 已从链里删掉', () => {
    expect(TEXT_MODEL_CHAIN).toEqual(['gpt-6.1-sol', 'gpt-6-sol']);
  });

  it('旧 gemini flash 名字和链首都展开成整条链，保留 gpt-6-sol 兜底', () => {
    expect(normalizeTextModel('gemini-3.6-flash')).toBe('gpt-6.1-sol');
    expect(modelsToTry('gemini-3.6-flash')).toEqual(['gpt-6.1-sol', 'gpt-6-sol']);
    expect(modelsToTry('gpt-6.1-sol')).toEqual(['gpt-6.1-sol', 'gpt-6-sol']);
    expect(modelsToTry('gpt-6-astra')).toEqual(['gpt-6-astra']);
  });
});
