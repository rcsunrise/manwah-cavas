/**
 * 海报接口走后台任务：POST 带 X-Poster-Job: 1，服务端立刻回 jobId，这里再长轮询 /api/poster-templates/jobs/:id 取结果。
 * 云端单次请求 300 秒上限不再卡住慢的构思 / 出图；轮询中途断网会自动重连，任务结果在服务端保留 30 分钟。
 * 服务端还没部署这个功能时（直接回了结果、没有 jobId）就按原结果用。
 */
const POLL_WAIT_SECONDS = 25;
/** 连续多少次轮询连不上才放弃（每次间隔逐渐拉长，合计约 1 分半） */
const MAX_POLL_NETWORK_FAILURES = 8;
/** 前端最多等多久（服务端 15 分钟会自己结束任务，这里留点余量） */
const MAX_TOTAL_WAIT_MS = 17 * 60_000;

type Fetch = typeof fetch;

export class PosterJobError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function errorOf(res: { ok: boolean; status: number }, json: any): string | null {
  if (res.ok && json?.success) return null;
  // 海报接口的 error 是 {message}，摄影画册接口的 error 是字符串
  const e = json?.error;
  return (typeof e === 'string' ? e : e?.message) || json?.message || `请求失败 (${res.status})`;
}

export async function postPosterJson(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  opts: {
    fetchImpl?: Fetch;
    sleepImpl?: (ms: number) => Promise<void>;
    now?: () => number;
    /** 轮询地址前缀，默认海报的 /api/poster-templates/jobs；摄影画册出图用 /api/space/shoot/jobs */
    jobsBase?: string;
    /** 打断：停止等待（后台任务本身不会停） */
    signal?: AbortSignal;
  } = {}
): Promise<any> {
  const doFetch = opts.fetchImpl || fetch;
  const wait = opts.sleepImpl || sleep;
  const now = opts.now || Date.now;
  const jobsBase = opts.jobsBase || '/api/poster-templates/jobs';
  const signal = opts.signal;
  const step = /\/concept$/.test(url) ? '构思（没有出图、没有扣点）' : '这一步';
  const throwIfAborted = () => {
    if (signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
  };

  let res: Response;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Poster-Job': '1' },
      body: JSON.stringify(body),
      signal
    });
  } catch (e: any) {
    throwIfAborted();
    throw new PosterJobError(`与服务器的连接中断（${e?.message || 'Failed to fetch'}）：${step}没有提交成功，稍后重试即可`);
  }
  const first = await res.json().catch(() => null);
  if (!(res.status === 202 && first?.jobId)) {
    // 旧服务端：直接就是结果
    const err = errorOf(res, first);
    if (err) throw new PosterJobError(err, res.status);
    return first;
  }

  const jobId = String(first.jobId);
  const startedAt = now();
  let failures = 0;
  while (now() - startedAt < MAX_TOTAL_WAIT_MS) {
    throwIfAborted();
    let poll: Response;
    try {
      poll = await doFetch(`${jobsBase}/${encodeURIComponent(jobId)}?wait=${POLL_WAIT_SECONDS}`, { headers, signal });
    } catch (e: any) {
      throwIfAborted();
      if (++failures >= MAX_POLL_NETWORK_FAILURES) {
        throw new PosterJobError(`与服务器的连接中断（${e?.message || 'Failed to fetch'}），等了一阵仍连不上；后台任务可能已完成，稍后重试即可`);
      }
      await wait(Math.min(15_000, 1000 * 2 ** (failures - 1)));
      continue;
    }
    throwIfAborted();
    const json = await poll.json().catch(() => null);
    if (json?.jobStatus === 'running') {
      failures = 0;
      continue;
    }
    if (json?.jobStatus === 'done' || poll.status === 404) {
      const err = errorOf(poll, json);
      if (err) throw new PosterJobError(err, poll.status);
      return json;
    }
    // 网关 502/504 之类：当作一次网络失败再试
    if (++failures >= MAX_POLL_NETWORK_FAILURES) throw new PosterJobError(errorOf(poll, json) || '查询后台任务失败', poll.status);
    await wait(Math.min(15_000, 1000 * 2 ** (failures - 1)));
  }
  throw new PosterJobError(`${step}等了 ${Math.round(MAX_TOTAL_WAIT_MS / 60_000)} 分钟仍没有结果，请重试`);
}
