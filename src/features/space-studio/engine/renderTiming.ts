// 镜头出图分段耗时：服务端 SpaceImageGenerationService 记录，随候选图返回，
// 服务端日志和生成记录（鼠标悬停）都用同一个格式，一眼看出慢在模型出图、收图还是我们自己的处理。

export interface RenderTimingAttempt {
  model: string;
  ok: boolean;
  /** 发给网关到网关回应 */
  responseMs: number;
  /** 网关回的是图片地址时再下载 */
  downloadMs?: number;
  /** 网关自己报的：模型出图（等响应头）/ 收图片数据 / 上游合计 / 网关合计 */
  gateway?: { upstreamHeadersMs?: number; upstreamBodyMs?: number; upstreamChars?: number; upstreamTotalMs?: number; gatewayTotalMs?: number; upstreamCalls?: number };
}

export interface RenderTiming {
  prepMs?: number;
  attempts: RenderTimingAttempt[];
  refineMs?: number;
  postMs?: number;
  totalMs?: number;
}

const sec = (ms?: number) => (typeof ms === 'number' && Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)}s` : '?');

/** 例：合计 135.2s · 准备 1.3s · gemini-nano-banana-3-c 130.0s（模型出图 40.4s + 收图 94.1s 12.7M字符） · 后处理 3.9s */
export function formatRenderTiming(t: RenderTiming | undefined | null, totalMs?: number): string {
  if (!t) return '';
  const parts = [`合计 ${sec(totalMs ?? t.totalMs)}`];
  if (t.prepMs !== undefined) parts.push(`准备 ${sec(t.prepMs)}`);
  for (const a of t.attempts || []) {
    const g = a.gateway || {};
    const inner =
      g.upstreamHeadersMs !== undefined
        ? `（模型出图 ${sec(g.upstreamHeadersMs)} + 收图 ${sec(g.upstreamBodyMs)}${g.upstreamChars ? ` ${(g.upstreamChars / 1e6).toFixed(1)}M字符` : ''}）`
        : '';
    const calls = g.upstreamCalls && g.upstreamCalls > 1 ? ` 上游请求 ${g.upstreamCalls} 次` : '';
    parts.push(`${a.model}${a.ok ? '' : ' 失败'} ${sec(a.responseMs)}${inner}${a.downloadMs !== undefined ? ` 下载 ${sec(a.downloadMs)}` : ''}${calls}`);
  }
  if (t.refineMs !== undefined) parts.push(`精修 ${sec(t.refineMs)}`);
  if (t.postMs !== undefined) parts.push(`后处理 ${sec(t.postMs)}`);
  return parts.join(' · ');
}
