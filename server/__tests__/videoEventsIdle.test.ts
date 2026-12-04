import { describe, expect, it, vi, afterAll } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';

const jobs: any[] = [];
vi.mock('../services/video/videoJobService', () => ({
  VideoJobService: {
    getInstance: () => ({
      listJobsByCanvas: () => jobs,
      subscribeCanvasEvents: () => () => {}
    })
  }
}));

const { default: router } = await import('../routes/videoRoutes');
const app = express();
app.use(router);
const server = app.listen(0);
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
afterAll(() => server.close());

describe('video-events：空闲不挂长连接', () => {
  it('没有进行中任务时直接 204（EventSource 收到 204 不再重连）', async () => {
    jobs.length = 0;
    jobs.push({ id: 'a', status: 'completed' });
    const res = await fetch(`${base()}/api/canvases/c1/video-events`);
    expect(res.status).toBe(204);
  });

  it('有进行中任务时建立 SSE，并带 retry 字段', async () => {
    jobs.length = 0;
    jobs.push({ id: 'b', status: 'running' });
    const ac = new AbortController();
    const res = await fetch(`${base()}/api/canvases/c1/video-events`, { signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain('retry: 5000');
    ac.abort();
  });
});
