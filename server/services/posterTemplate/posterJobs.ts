import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * 海报接口的后台任务：云端单次请求 300 秒上限，构思 / 出图慢的时候浏览器只会收到 Failed to fetch。
 * 请求带 `X-Poster-Job: 1` 时立刻回 202 + jobId，同一个路由处理函数照常在后台跑，
 * 它原本要发给浏览器的 res.status(...).json(...) 存进任务；前端再用 GET /jobs/:id?wait=25 长轮询取结果。
 * 长轮询让实例上一直有请求在处理，云端按请求分配 CPU 时后台任务也不会被停住。
 * 任务只存在本进程内存里：服务重启后查不到（前端提示重试）。
 */
export interface PosterJob {
  id: string;
  userId: string;
  path: string;
  status: 'running' | 'done';
  httpStatus?: number;
  body?: any;
  createdAt: number;
  finishedAt?: number;
}

export const POSTER_JOB_HEADER = 'x-poster-job';
/** 做完的任务保留多久（前端断网重连、晚一点来取都还在） */
export const POSTER_JOB_KEEP_MS = 30 * 60_000;
/** 处理函数一直没回应就按失败结束，免得前端无限等 */
export const POSTER_JOB_MAX_RUN_MS = 15 * 60_000;
/** 一次长轮询最多挂多久（远低于 300 秒上限） */
export const POSTER_JOB_MAX_WAIT_MS = 25_000;

const jobs = new Map<string, PosterJob>();
const waiters = new Map<string, Set<() => void>>();

function sweep(now = Date.now()): void {
  for (const [id, job] of jobs) {
    if (job.status === 'done' && now - (job.finishedAt || now) > POSTER_JOB_KEEP_MS) jobs.delete(id);
    else if (job.status === 'running' && now - job.createdAt > POSTER_JOB_MAX_RUN_MS) {
      finishPosterJob(job, 504, { success: false, error: { message: `后台任务超过 ${Math.round(POSTER_JOB_MAX_RUN_MS / 60_000)} 分钟没有结果，已放弃，请重试` } });
    }
  }
}

export function createPosterJob(userId: string, path: string): PosterJob {
  sweep();
  const job: PosterJob = { id: randomUUID(), userId, path, status: 'running', createdAt: Date.now() };
  jobs.set(job.id, job);
  return job;
}

export function finishPosterJob(job: PosterJob, httpStatus: number, body: any): void {
  if (job.status === 'done') return;
  job.status = 'done';
  job.httpStatus = httpStatus;
  job.body = body;
  job.finishedAt = Date.now();
  const ws = waiters.get(job.id);
  waiters.delete(job.id);
  ws?.forEach(w => w());
}

/** 同一用户才能取；不存在 / 不是本人都当查不到 */
export function getPosterJob(id: string, userId: string): PosterJob | undefined {
  sweep();
  const job = jobs.get(id);
  return job && job.userId === userId ? job : undefined;
}

/** 等任务做完，最多 ms 毫秒 */
export function waitPosterJob(job: PosterJob, ms: number): Promise<void> {
  if (job.status === 'done' || ms <= 0) return Promise.resolve();
  return new Promise(resolve => {
    let set = waiters.get(job.id);
    if (!set) waiters.set(job.id, (set = new Set()));
    const done = () => {
      clearTimeout(timer);
      set!.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    set.add(done);
  });
}

/**
 * 挂在海报路由上（认证之后）：带任务头的 POST 先回 jobId，再把 res.status / res.json 换成写进任务，交给原来的处理函数。
 * 只适用于用 res.status(...).json(...) 回结果的处理函数。
 */
export function posterJobMiddleware(userIdOf: (req: any) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST' || req.get(POSTER_JOB_HEADER) !== '1') return next();
    const job = createPosterJob(userIdOf(req), req.path);
    res.status(202).json({ success: true, jobId: job.id });
    let code = 200;
    (res as any).status = (c: number) => {
      code = c;
      return res;
    };
    (res as any).json = (body: any) => {
      finishPosterJob(job, code, body);
      return res;
    };
    next();
  };
}

/** GET /jobs/:id?wait=秒：做完了按原处理函数的状态码和内容返回（多一个 jobStatus:'done'），没做完回 {jobStatus:'running'} */
export function posterJobPollHandler(userIdOf: (req: any) => string) {
  return async (req: Request, res: Response) => {
    const job = getPosterJob(String(req.params.id || ''), userIdOf(req));
    if (!job) {
      return res.status(404).json({ success: false, code: 'POSTER_JOB_NOT_FOUND', error: { message: '后台任务已不存在（服务可能重启过或已过期），没有拿到结果，请重试' } });
    }
    const waitMs = Math.max(0, Math.min(POSTER_JOB_MAX_WAIT_MS, Math.round(Number(req.query.wait) * 1000) || 0));
    await waitPosterJob(job, waitMs);
    if (job.status !== 'done') return res.json({ success: true, jobStatus: 'running', elapsedMs: Date.now() - job.createdAt });
    const body = job.body && typeof job.body === 'object' && !Array.isArray(job.body) ? { ...job.body, jobStatus: 'done' } : { success: false, jobStatus: 'done', error: { message: '后台任务没有返回内容' } };
    return res.status(job.httpStatus || 200).json(body);
  };
}

/** 测试用 */
export function __resetPosterJobs(): void {
  jobs.clear();
  waiters.clear();
}
