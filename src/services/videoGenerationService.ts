// src/services/videoGenerationService.ts
import {
  VideoCapability,
  VideoDirectorPlan,
  VideoJob,
  VideoPlaybackInfo,
  VideoSubmitPayload,
  VideoDirectorBriefRequest
} from '../types/creativeCanvasVideo';

export interface VideoConfigResponse {
  capabilities: VideoCapability[];
  defaultModelKey: string;
  storage: {
    provider: 'gcs' | 'local_fallback';
    bucket: string | null;
  };
}

const CANVAS_JOBS_REUSE_MS = 2_000;
const canvasJobsCache = new Map<string, { promise: Promise<VideoJob[]>; at: number; pending: boolean }>();

export class VideoGenerationService {
  /**
   * Fetch configured video capabilities and storage status
   */
  public static async fetchConfig(): Promise<VideoConfigResponse> {
    const res = await fetch('/api/gateway/video/config');
    if (!res.ok) {
      throw new Error(`Failed to fetch video config (${res.status})`);
    }
    return res.json();
  }

  /**
   * Uploads a reference image for video generation
   */
  public static async uploadReferenceImage(file: File): Promise<{ url: string; fileName: string; assetVersionId: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/gateway/video/upload-reference-image', {
      method: 'POST',
      body: formData
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Upload reference image failed (${res.status})`);
    }
    return res.json();
  }

  /**
   * Generates a static keyframe image for a shot
   */
  public static async generateShotKeyframe(params: {
    canvasId: string;
    shotId: string;
    prompt: string;
    referenceImageUrl?: string;
    productTitle?: string;
    /** 首帧比例，须与视频比例一致 */
    aspectRatio?: string;
  }): Promise<{ success: boolean; shotId: string; keyframeUrl: string; model: string }> {
    const res = await fetch('/api/gateway/video/generate-shot-keyframe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Keyframe generation failed (${res.status})`);
    }
    return res.json();
  }

  /**
   * Generates a director brief
   */
  public static async generateDirectorBrief(
    request: VideoDirectorBriefRequest
  ): Promise<VideoDirectorPlan> {
    const res = await fetch('/api/gateway/video/director-brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Director brief failed (${res.status})`);
    }
    const data = await res.json();
    return data.plan;
  }

  /**
   * 「AI扩写融合重点」：多模态大模型看产品图改写创意描述，并推荐展示重点
   */
  /** 把分镜视频按顺序拼成一条成片 */
  public static async stitchVideos(request: {
    canvasId: string;
    clips: Array<{ videoUrl?: string; assetVersionId?: string }>;
    transition?: 'cut' | 'fade';
  }): Promise<{ videoUrl: string; durationSeconds: number; width: number; height: number; clipCount: number; sizeBytes: number }> {
    const res = await fetch('/api/gateway/video/stitch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `拼接失败 (${res.status})`);
    return data.result;
  }

  public static async expandPrompt(request: {
    mode: 'generate_video' | 'product_showcase';
    userPrompt?: string;
    productTitle?: string;
    focusPoints?: string[];
    imageUrl?: string;
    posterImageUrl?: string;
    posterDetails?: Array<{ title: string; desc?: string }>;
    durationSeconds?: number;
    videoModelName?: string;
    supportsLastFrame?: boolean;
    directorModelKey?: string;
  }): Promise<{ prompt: string; suggestedFocusPoints: string[]; model: string; usedImage: boolean; usedPosterDetails?: boolean }> {
    const res = await fetch('/api/gateway/video/expand-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || `扩写失败 (${res.status})`);
    return data;
  }

  /**
   * Submits a video generation task with idempotency
   */
  public static async submitGeneration(
    payload: VideoSubmitPayload,
    idempotencyKey?: string
  ): Promise<{ job: VideoJob; isReused: boolean }> {
    const idempKey = idempotencyKey || `idem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const res = await fetch('/api/gateway/video/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempKey
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || `Generation submission failed (${res.status})`);
    }

    return res.json();
  }

  /**
   * Fetches single job status
   */
  public static async fetchJob(taskId: string): Promise<VideoJob> {
    const res = await fetch(`/api/gateway/video/generations/${taskId}`);
    if (!res.ok) {
      throw new Error(`Failed to fetch job (${res.status})`);
    }
    const data = await res.json();
    return data.job;
  }

  /**
   * Lists all video jobs for a canvas
   */
  public static async fetchCanvasJobs(canvasId: string): Promise<VideoJob[]> {
    // 同一画布有多处在拉（画布页 + 视频面板 + 对话面板）：合并成一个请求，结果 2 秒内复用
    const cached = canvasJobsCache.get(canvasId);
    if (cached && (cached.pending || Date.now() - cached.at < CANVAS_JOBS_REUSE_MS)) return cached.promise;
    const promise = (async () => {
      const res = await fetch(`/api/canvases/${canvasId}/video-jobs`);
      if (!res.ok) {
        throw new Error(`Failed to fetch canvas video jobs (${res.status})`);
      }
      const data = await res.json();
      return (data.jobs || []) as VideoJob[];
    })();
    const entry = { promise, at: Date.now(), pending: true };
    canvasJobsCache.set(canvasId, entry);
    try {
      const jobs = await promise;
      entry.at = Date.now();
      return jobs;
    } catch (err) {
      canvasJobsCache.delete(canvasId);
      throw err;
    } finally {
      entry.pending = false;
    }
  }

  /**
   * 画布视频任务的兜底轮询间隔（主要靠 SSE 推送）：
   * 有进行中任务 3 秒；空闲 60 秒；页面在后台时不拉，回到前台立即拉一次。
   */
  public static nextJobsPollDelay(hasActiveJob: boolean): number {
    return hasActiveJob ? 3_000 : 60_000;
  }

  /**
   * Requests job cancellation
   */
  public static async cancelJob(taskId: string): Promise<VideoJob> {
    const res = await fetch(`/api/gateway/video/generations/${taskId}/cancel`, {
      method: 'POST'
    });
    if (!res.ok) {
      throw new Error(`Failed to cancel job (${res.status})`);
    }
    const data = await res.json();
    return data.job;
  }

  /**
   * Retries storage transfer for a transfer_failed job
   */
  public static async retryTransfer(taskId: string): Promise<VideoJob> {
    const res = await fetch(`/api/gateway/video/generations/${taskId}/retry-transfer`, {
      method: 'POST'
    });
    if (!res.ok) {
      throw new Error(`Failed to retry transfer (${res.status})`);
    }
    const data = await res.json();
    return data.job;
  }

  /**
   * Obtains signed playback URL for an asset version
   */
  public static async getPlaybackUrl(assetVersionId: string): Promise<VideoPlaybackInfo> {
    const res = await fetch(`/api/video-assets/${assetVersionId}/playback-url`, {
      method: 'POST'
    });
    if (!res.ok) {
      throw new Error(`Failed to obtain playback URL (${res.status})`);
    }
    return res.json();
  }

  /**
   * Subscribes to real-time SSE stream for canvas video jobs
   */
  public static subscribeVideoEvents(
    canvasId: string,
    onJobUpdate: (job: VideoJob) => void
  ): () => void {
    const sse = new EventSource(`/api/canvases/${canvasId}/video-events`);

    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'video_job_updated' && data.job) {
          onJobUpdate(data.job);
        }
      } catch (e) {
        console.warn('[SSE] Failed to parse video event:', e);
      }
    };

    sse.onerror = () => {
      // EventSource reconnect or transient stream close - handled gracefully
    };

    return () => {
      sse.close();
    };
  }
}
