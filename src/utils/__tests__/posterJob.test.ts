import { describe, expect, it } from 'vitest';
import { postPosterJson } from '../posterJob';

const json = (status: number, body: any) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as any;
const noSleep = async () => {};

/** 按顺序返回预设结果；Error 表示这次 fetch 网络失败 */
function fakeFetch(steps: Array<any>) {
  const calls: string[] = [];
  const impl = (async (url: string, init?: any) => {
    calls.push(`${init?.method || 'GET'} ${url}`);
    const s = steps.shift();
    if (s instanceof Error) throw s;
    return s;
  }) as any;
  return { impl, calls };
}

describe('postPosterJson', () => {
  it('提交后长轮询，拿到结果', async () => {
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j1' }),
      json(200, { success: true, jobStatus: 'running' }),
      json(200, { success: true, jobStatus: 'done', concept: { name: '云栖' } })
    ]);
    const r = await postPosterJson('/api/poster-templates/concept', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep });
    expect(r.concept.name).toBe('云栖');
    expect(f.calls[1]).toBe('GET /api/poster-templates/jobs/j1?wait=25');
  });

  it('轮询中途断网会重连，不算失败', async () => {
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j1' }),
      new TypeError('Failed to fetch'),
      json(502, null),
      json(200, { success: true, jobStatus: 'done', imageDataUrl: 'data:x' })
    ]);
    const r = await postPosterJson('/api/poster-templates/template-a/hero', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep });
    expect(r.imageDataUrl).toBe('data:x');
  });

  it('任务失败时带回服务端的错误信息', async () => {
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j1' }),
      json(500, { success: false, jobStatus: 'done', error: { message: 'POSTER_CONCEPT_FAILED: 网关没有响应' } })
    ]);
    await expect(postPosterJson('/api/poster-templates/concept', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep })).rejects.toThrow('网关没有响应');
  });

  it('任务丢了（服务重启）提示重试', async () => {
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j1' }),
      json(404, { success: false, code: 'POSTER_JOB_NOT_FOUND', error: { message: '后台任务已不存在（服务可能重启过或已过期），没有拿到结果，请重试' } })
    ]);
    await expect(postPosterJson('/api/poster-templates/concept', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep })).rejects.toThrow('后台任务已不存在');
  });

  it('旧服务端直接回结果时照用', async () => {
    const f = fakeFetch([json(200, { success: true, concept: { name: '旧' } })]);
    const r = await postPosterJson('/api/poster-templates/concept', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep });
    expect(r.concept.name).toBe('旧');
    expect(f.calls).toHaveLength(1);
  });

  it('一直连不上就放弃并说明', async () => {
    const f = fakeFetch([json(202, { success: true, jobId: 'j1' }), ...Array.from({ length: 8 }, () => new TypeError('Failed to fetch'))]);
    await expect(postPosterJson('/api/poster-templates/concept', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep })).rejects.toThrow('与服务器的连接中断');
  });

  it('摄影画册出图：轮询地址可换，字符串错误原样带出', async () => {
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j9' }),
      json(500, { success: false, jobStatus: 'done', error: '全部候选模型均受阻' })
    ]);
    await expect(
      postPosterJson('/api/space/shoot/render-candidates', {}, {}, { fetchImpl: f.impl, sleepImpl: noSleep, jobsBase: '/api/space/shoot/jobs' })
    ).rejects.toThrow('全部候选模型均受阻');
    expect(f.calls[1]).toBe('GET /api/space/shoot/jobs/j9?wait=25');
  });

  it('打断后停止轮询并抛 AbortError', async () => {
    const ctrl = new AbortController();
    const f = fakeFetch([
      json(202, { success: true, jobId: 'j1' }),
      json(200, { success: true, jobStatus: 'running' })
    ]);
    const impl = (async (url: string, init?: any) => {
      const r = await f.impl(url, init);
      if (url.includes('/jobs/')) ctrl.abort();
      return r;
    }) as any;
    await expect(
      postPosterJson('/api/space/shoot/render-candidates', {}, {}, { fetchImpl: impl, sleepImpl: noSleep, signal: ctrl.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.calls).toHaveLength(2);
  });
});
