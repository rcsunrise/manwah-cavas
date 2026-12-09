import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { __resetPosterJobs, posterJobMiddleware, posterJobPollHandler } from '../services/posterTemplate/posterJobs';

// 模拟海报路由：慢处理函数 + 失败处理函数，都用 res.status().json() 回结果
const userIdOf = (req: any) => String(req.headers['x-user-uuid'] || 'system');
let release: (() => void) | null = null;
const app = express();
app.use(express.json());
app.get('/jobs/:id', posterJobPollHandler(userIdOf));
app.use(posterJobMiddleware(userIdOf));
app.post('/slow', async (req, res) => {
  await new Promise<void>(r => { release = r; });
  res.json({ success: true, echo: req.body.x });
});
app.post('/bad', (_req, res) => {
  res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
});

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>(r => server.close(() => r())));
beforeEach(() => { __resetPosterJobs(); release = null; });

const post = (path: string, body: any, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('海报后台任务', () => {
  it('不带任务头时照旧直接返回结果', async () => {
    const p = post('/slow', { x: 1 });
    await new Promise(r => setTimeout(r, 20));
    release!();
    const res = await p;
    expect(await res.json()).toEqual({ success: true, echo: 1 });
  });

  it('带任务头立刻回 jobId，长轮询拿到处理函数原本的结果', async () => {
    const res = await post('/slow', { x: 7 }, { 'X-Poster-Job': '1', 'x-user-uuid': 'u1' });
    expect(res.status).toBe(202);
    const { jobId } = await res.json();
    expect(jobId).toBeTruthy();

    const running = await fetch(`${base}/jobs/${jobId}?wait=0`, { headers: { 'x-user-uuid': 'u1' } });
    expect((await running.json()).jobStatus).toBe('running');

    const poll = fetch(`${base}/jobs/${jobId}?wait=5`, { headers: { 'x-user-uuid': 'u1' } });
    await new Promise(r => setTimeout(r, 30));
    release!();
    const done = await poll;
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ success: true, echo: 7, jobStatus: 'done' });
  });

  it('处理函数的错误状态码和信息原样带回', async () => {
    const { jobId } = await (await post('/bad', {}, { 'X-Poster-Job': '1' })).json();
    const done = await fetch(`${base}/jobs/${jobId}?wait=5`);
    expect(done.status).toBe(400);
    expect((await done.json()).error.message).toBe('缺少海报概念 concept');
  });

  it('别人的任务、不存在的任务都查不到', async () => {
    const { jobId } = await (await post('/bad', {}, { 'X-Poster-Job': '1', 'x-user-uuid': 'u1' })).json();
    expect((await fetch(`${base}/jobs/${jobId}`, { headers: { 'x-user-uuid': 'u2' } })).status).toBe(404);
    const missing = await fetch(`${base}/jobs/nope`);
    expect(missing.status).toBe(404);
    expect((await missing.json()).code).toBe('POSTER_JOB_NOT_FOUND');
  });
});
