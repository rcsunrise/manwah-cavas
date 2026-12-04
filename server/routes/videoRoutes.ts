// server/routes/videoRoutes.ts
import { Router, Request, Response } from 'express';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { supabaseAdmin } from '../../src/lib/supabase';
import { getAvailableVideoCapabilities, resolveVideoCapability } from '../services/video/videoCapabilityRegistry';
import { VideoDirectorService } from '../services/video/videoDirectorService';
import { expandVideoPrompt } from '../services/video/videoPromptExpandService';
import { stitchVideos } from '../services/video/videoStitchService';
import { VideoJobService } from '../services/video/videoJobService';
import { ACTIVE_VIDEO_JOB_STATUSES } from '../../src/types/creativeCanvasVideo';

/** video-events 单条 SSE 连接最长保持时间 */
const VIDEO_EVENTS_MAX_MS = 60_000;
import { annotateCapabilityAvailability } from '../services/video/videoModelAvailability';
import { GcsVideoStorage } from '../services/storage/gcsVideoStorage';
import { SpaceImageGenerationService } from '../services/spaceImageGenerationService';
import { VideoSourceImageResolver } from '../services/video/videoSourceImageResolver';
import { AssetRepository } from '../repositories/assetRepository';
import { runGcsDiagnosticCheck } from '../../scripts/gcs_diagnostic_self_check';
import { optionalAuthenticateToken } from '../middleware/auth';
import { AuthenticatedRequest } from '../types';

const router = Router();
const upload = multer({
  limits: { fileSize: 25 * 1024 * 1024 }
});

// Cache last active diagnostic report in memory
let lastDiagnosticReport: any = null;

/**
 * GET /api/gateway/video/gcs-diagnostics
 * View-only diagnostic status query. Does NOT upload any test objects.
 * Unblocked by VIDEO_FEATURE_ENABLED.
 */
router.get('/api/gateway/video/gcs-diagnostics', async (req: Request, res: Response) => {
  try {
    const storageStatus = GcsVideoStorage.getInstance().getStatus();
    res.json({
      storageStatus,
      lastDiagnosticReport,
      hint: 'Use authorized POST /api/gateway/video/gcs-diagnostics to run active end-to-end self-check.'
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/gateway/video/gcs-diagnostics
 * Executes active diagnostic self-check (upload -> metadata -> readback -> V4 -> range 206).
 * Protected by admin authorization (or allowed in dev mode).
 * Unblocked by VIDEO_FEATURE_ENABLED.
 */
router.post('/api/gateway/video/gcs-diagnostics', optionalAuthenticateToken as any, async (req: AuthenticatedRequest, res: Response) => {
  const isDev = process.env.NODE_ENV !== 'production';
  const hasAdminRole = req.user && (req.user.role === 'admin' || req.user.role === 'dept_admin');
  const hasAdminKey = Boolean(process.env.ADMIN_SECRET && req.headers['x-admin-key'] === process.env.ADMIN_SECRET);

  if (!isDev && !hasAdminRole && !hasAdminKey) {
    res.status(403).json({
      overallPassed: false,
      failureReason: 'Admin credentials required to trigger active GCS upload self-check.'
    });
    return;
  }

  try {
    const customBucket = (req.query.bucket as string) || (req.body?.bucket as string);
    const customProject = (req.query.projectId as string) || (req.body?.projectId as string);
    const report = await runGcsDiagnosticCheck(customBucket, customProject);
    lastDiagnosticReport = report;
    res.status(report.overallPassed ? 200 : 403).json(report);
  } catch (err: any) {
    res.status(500).json({
      overallPassed: false,
      failureReason: err.message || 'Fatal diagnostic execution error'
    });
  }
});

/**
 * GET /api/gateway/video/config
 * Returns available video capabilities
 */
router.get('/api/gateway/video/config', async (req: Request, res: Response) => {
  // 标注当前令牌是否开通各模型（探测失败时不阻断，按未知处理）
  const capabilities = await annotateCapabilityAvailability(getAvailableVideoCapabilities());
  const storageStatus = GcsVideoStorage.getInstance().getStatus();
  const rawDefaultKey = process.env.VIDEO_DEFAULT_MODEL_KEY || 'sd-2.0-fast';
  const defaultModelKey = resolveVideoCapability(rawDefaultKey).key;
  res.json({
    capabilities,
    defaultModelKey,
    storage: {
      provider: storageStatus.isGcsAvailable ? 'gcs' : 'local_fallback',
      bucket: storageStatus.bucketName
    }
  });
});

/**
 * POST /api/gateway/video/upload-reference-image
 * Uploads a reference image to Supabase Storage and returns its public URL
 */
router.post('/api/gateway/video/upload-reference-image', upload.single('file'), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: { message: 'No file uploaded' } });
      return;
    }
    const ext = (file.originalname.split('.').pop() || 'png').toLowerCase();
    const fileName = `ref-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const objectKey = `reference-images/${fileName}`;

    const { error: sbErr } = await supabaseAdmin.storage
      .from('creative-canvas-assets')
      .upload(objectKey, file.buffer, {
        contentType: file.mimetype || 'image/png',
        upsert: true
      });

    if (sbErr) {
      await supabaseAdmin.storage
        .from('assets')
        .upload(objectKey, file.buffer, {
          contentType: file.mimetype || 'image/png',
          upsert: true
        });
    }

    const { data: urlData } = supabaseAdmin.storage
      .from('creative-canvas-assets')
      .getPublicUrl(objectKey);

    const publicUrl = urlData?.publicUrl || '';
    const assetVersionId = `av-ref-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    res.json({
      url: publicUrl,
      fileName: file.originalname,
      assetVersionId
    });
  } catch (err: any) {
    console.error('[videoRoutes] upload-reference-image error:', err);
    res.status(500).json({ error: { message: err.message || 'Upload failed' } });
  }
});

/**
 * POST /api/gateway/video/generate-shot-keyframe
 * Generates a static keyframe image for a shot before video synthesis
 */
router.post('/api/gateway/video/generate-shot-keyframe', async (req: Request, res: Response) => {
  try {
    const { canvasId, shotId, prompt, referenceImageUrl, productTitle, aspectRatio } = req.body;
    // 首帧必须与视频比例一致，否则图生视频会把首帧原样塞进画面、上下或左右留黑边
    const keyframeRatio = ['21:9', '16:9', '9:16', '1:1', '4:3', '3:4'].includes(aspectRatio) ? aspectRatio : '16:9';
    if (!canvasId || !prompt) {
      res.status(400).json({ error: { message: 'canvasId and prompt are required' } });
      return;
    }
    const safeShotId = shotId || `shot-${Date.now()}`;
    const objectKey = `keyframes/${canvasId}/${safeShotId}-${keyframeRatio.replace(':', 'x')}.webp`;

    // 产品参考图必须先稳稳取到：下载偶发失败时，生图服务会在没有参考图的情况下自己编一个沙发，
    // 首帧的产品就不是我们的了。这里重试取图，仍取不到就明确报错，不出一张“错产品”的图。
    let referenceForModel: string | undefined = referenceImageUrl;
    if (referenceImageUrl && typeof referenceImageUrl === 'string') {
      let lastErr: any = null;
      referenceForModel = undefined;
      for (let attempt = 1; attempt <= 3 && !referenceForModel; attempt++) {
        try {
          referenceForModel = await VideoSourceImageResolver.toVisionDataUrl(referenceImageUrl);
        } catch (e: any) {
          lastErr = e;
          await new Promise(r => setTimeout(r, 1000 * attempt));
        }
      }
      if (!referenceForModel) {
        res.status(502).json({ error: { message: `产品参考图读取失败（网络不稳），为避免生成出不是这款产品的首帧，已停止。请重试。${lastErr?.message ? `（${String(lastErr.message).slice(0, 80)}）` : ''}` } });
        return;
      }
    }

    const result = await SpaceImageGenerationService.generateAndStore({
      projectId: canvasId,
      shotCode: safeShotId,
      positivePrompt: prompt,
      objectKey,
      productName: productTitle || '现代意式真皮家具',
      productReferenceImage: referenceForModel,
      aspectRatio: keyframeRatio
    });

    res.json({
      success: true,
      shotId: safeShotId,
      keyframeUrl: result.imageUrl,
      model: result.model
    });
  } catch (err: any) {
    console.error('[videoRoutes] generate-shot-keyframe error:', err);
    res.status(500).json({ error: { message: err.message || 'Keyframe generation failed' } });
  }
});

/**
 * POST /api/gateway/video/director-brief
 * Generates structured single-shot or multi-shot plan
 */
router.post('/api/gateway/video/director-brief', async (req: Request, res: Response) => {
  try {
    const {
      canvasId,
      mode,
      style,
      userPrompt,
      focusPoint,
      focusPoints,
      dnaSummary,
      sourceAssetVersionId,
      sourceImageUrl,
      posterImageUrl,
      posterDetails,
      directorModelKey,
      referenceImages,
      productTitle,
      productCategory,
      productDetails,
      targetDurationSeconds,
      videoModelName,
      supportsLastFrame,
      shotOutline
    } = req.body;
    if (!canvasId || !userPrompt) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'canvasId and userPrompt are required' } });
      return;
    }

    const plan = await VideoDirectorService.generateDirectorBrief({
      canvasId,
      mode: mode || 'product_showcase',
      style: style || 'single_take',
      userPrompt,
      focusPoint,
      focusPoints,
      dnaSummary,
      sourceAssetVersionId,
      sourceImageUrl,
      posterImageUrl: typeof posterImageUrl === 'string' ? posterImageUrl : undefined,
      posterDetails: Array.isArray(posterDetails)
        ? posterDetails
            .filter((d: any) => d && typeof d.title === 'string' && d.title.trim())
            .slice(0, 8)
            .map((d: any) => ({
              title: String(d.title).trim().slice(0, 30),
              ...(typeof d.desc === 'string' && d.desc.trim() ? { desc: String(d.desc).trim().slice(0, 80) } : {})
            }))
        : undefined,
      directorModelKey,
      referenceImages,
      productTitle,
      productCategory,
      productDetails,
      targetDurationSeconds,
      videoModelName: typeof videoModelName === 'string' ? videoModelName : undefined,
      supportsLastFrame: typeof supportsLastFrame === 'boolean' ? supportsLastFrame : undefined,
      shotOutline: Array.isArray(shotOutline) ? shotOutline.slice(0, 8) : undefined
    });

    res.json({ plan });
  } catch (err: any) {
    console.error('[videoRoutes] director-brief error:', err);
    res.status(500).json({ error: { code: 'DIRECTOR_FAILED', message: err.message } });
  }
});

/**
 * POST /api/gateway/video/stitch
 * 把分镜视频按顺序拼接成一条成片（硬切或淡入淡出），返回成片地址
 */
router.post('/api/gateway/video/stitch', async (req: Request, res: Response) => {
  try {
    const { canvasId, clips, transition } = req.body || {};
    if (!canvasId || !Array.isArray(clips) || clips.length < 2) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: '至少需要 2 个镜头才能拼接' } });
      return;
    }
    const startedAt = Date.now();
    const result = await stitchVideos({
      canvasId: String(canvasId),
      clips: clips.slice(0, 12).map((c: any) => ({
        videoUrl: typeof c?.videoUrl === 'string' ? c.videoUrl : undefined,
        assetVersionId: typeof c?.assetVersionId === 'string' ? c.assetVersionId : undefined
      })),
      transition: transition === 'fade' ? 'fade' : 'cut'
    });
    console.log(`[videoRoutes] stitched ${result.clipCount} clips (${result.durationSeconds}s, ${(result.sizeBytes / 1024 / 1024).toFixed(1)}MB) in ${Date.now() - startedAt}ms`);
    res.json({ result });
  } catch (err: any) {
    console.error('[videoRoutes] stitch error:', err?.message || err);
    res.status(500).json({ error: { code: 'STITCH_FAILED', message: err?.message || '拼接失败' } });
  }
});

/**
 * POST /api/gateway/video/expand-prompt
 * 「AI扩写融合重点」：多模态大模型看产品图，改写创意描述并推荐展示重点
 */
router.post('/api/gateway/video/expand-prompt', async (req: Request, res: Response) => {
  try {
    const { mode, userPrompt, productTitle, focusPoints, imageUrl, posterImageUrl, posterDetails, durationSeconds, videoModelName, supportsLastFrame, directorModelKey } = req.body || {};
    const normalizedPosterDetails = Array.isArray(posterDetails)
      ? posterDetails
          .filter((d: any) => d && typeof d.title === 'string' && d.title.trim())
          .slice(0, 8)
          .map((d: any) => ({
            title: String(d.title).trim().slice(0, 30),
            ...(typeof d.desc === 'string' && d.desc.trim() ? { desc: String(d.desc).trim().slice(0, 80) } : {})
          }))
      : undefined;
    const result = await expandVideoPrompt({
      mode: mode === 'product_showcase' ? 'product_showcase' : 'generate_video',
      userPrompt: typeof userPrompt === 'string' ? userPrompt.slice(0, 1000) : '',
      productTitle: typeof productTitle === 'string' ? productTitle.slice(0, 200) : '',
      focusPoints: Array.isArray(focusPoints) ? focusPoints.map(String).slice(0, 12) : [],
      imageUrl: typeof imageUrl === 'string' ? imageUrl : undefined,
      posterImageUrl: typeof posterImageUrl === 'string' ? posterImageUrl : undefined,
      posterDetails: normalizedPosterDetails,
      durationSeconds: Number(durationSeconds) || undefined,
      videoModelName: typeof videoModelName === 'string' ? videoModelName : undefined,
      supportsLastFrame: supportsLastFrame === true,
      directorModelKey: typeof directorModelKey === 'string' ? directorModelKey : undefined
    });
    res.json(result);
  } catch (err: any) {
    console.error('[videoRoutes] expand-prompt error:', err?.message || err);
    res.status(502).json({ error: { code: 'EXPAND_FAILED', message: err?.message || '扩写失败' } });
  }
});

/**
 * POST /api/gateway/video/generations
 * Submits a new generation task with strict idempotency
 */
// 解析登录态：任务按用户所在部门的 API Key 提交与查询（未登录才回退全站 Key）
router.post('/api/gateway/video/generations', optionalAuthenticateToken as any, async (req: Request, res: Response) => {
  try {
    const idempotencyKey = (req.headers['idempotency-key'] as string) || req.body.idempotencyKey;
    if (!idempotencyKey) {
      res.status(400).json({ error: { code: 'MISSING_IDEMPOTENCY_KEY', message: 'Header Idempotency-Key is required' } });
      return;
    }

    const { canvasId, modelKey, prompt, settings } = req.body;
    if (!canvasId || !modelKey || !prompt) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'canvasId, modelKey, and prompt are required' } });
      return;
    }

    const workspaceId = (req.headers['x-workspace-id'] as string) || 'ws-default';
    const userId = (req as any).user?.id || (req.headers['x-user-id'] as string) || req.body.userId || 'system';
    const result = await VideoJobService.getInstance().submitJob({ ...req.body, userId }, idempotencyKey, workspaceId);

    res.status(result.isReused ? 200 : 202).json({
      job: result.job,
      isReused: result.isReused
    });
  } catch (err: any) {
    if (err.statusCode === 409) {
      res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT', message: err.message } });
      return;
    }
    console.error('[videoRoutes] generations submit error:', err);
    res.status(500).json({ error: { code: 'SUBMIT_FAILED', message: err.message } });
  }
});

/**
 * GET /api/gateway/video/generations/:taskId
 * Reads job state
 */
router.get('/api/gateway/video/generations/:taskId', (req: Request, res: Response) => {
  const taskId = String(req.params.taskId);
  const job = VideoJobService.getInstance().getJob(taskId);
  if (!job) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: `Job ${taskId} not found` } });
    return;
  }
  res.json({ job });
});

/**
 * GET /api/canvases/:canvasId/video-jobs
 * Lists all jobs for a canvas
 */
router.get('/api/canvases/:canvasId/video-jobs', (req: Request, res: Response) => {
  const canvasId = String(req.params.canvasId);
  const jobs = VideoJobService.getInstance().listJobsByCanvas(canvasId);
  res.json({ jobs });
});

/**
 * POST /api/gateway/video/generations/:taskId/cancel
 * Cancels a job
 */
router.post('/api/gateway/video/generations/:taskId/cancel', async (req: Request, res: Response) => {
  try {
    const taskId = String(req.params.taskId);
    const job = await VideoJobService.getInstance().cancelJob(taskId);
    res.json({ job });
  } catch (err: any) {
    res.status(500).json({ error: { code: 'CANCEL_FAILED', message: err.message } });
  }
});

/**
 * POST /api/gateway/video/generations/:taskId/retry-transfer
 * Retries transfer only for transfer_failed jobs
 */
router.post('/api/gateway/video/generations/:taskId/retry-transfer', async (req: Request, res: Response) => {
  try {
    const taskId = String(req.params.taskId);
    const job = await VideoJobService.getInstance().retryTransfer(taskId);
    res.json({ job });
  } catch (err: any) {
    res.status(500).json({ error: { code: 'RETRY_TRANSFER_FAILED', message: err.message } });
  }
});

/**
 * GET or POST /api/video-assets/:assetVersionId/playback-url
 * Issues temporary playback url, redirects directly for media tags if GET
 */
const handlePlaybackUrl = async (req: Request, res: Response) => {
  try {
    const assetVersionId = String(req.params.assetVersionId);
    let objectKey: string | null = null;
    let directUrl: string | null = null;

    try {
      const version = await AssetRepository.getAssetVersionById(assetVersionId);
      if (version?.object_key) {
        objectKey = version.object_key;
      }
    } catch {
      // ignore
    }

    if (!objectKey) {
      // Find from jobs
      const matched = VideoJobService.getInstance().findJobByAssetOrId(assetVersionId);
      if (matched) {
        if ((matched as any).videoUrl) {
          directUrl = (matched as any).videoUrl;
        } else if ((matched as any).supabaseVideoUrl) {
          directUrl = (matched as any).supabaseVideoUrl;
        }
        objectKey = `creative-canvas/videos/${matched.workspaceId}/${matched.canvasId}/${matched.id}/${assetVersionId}/original.mp4`;
      }
    }

    if (directUrl) {
      if (req.method === 'GET' && !req.headers.accept?.includes('application/json')) {
        res.redirect(302, directUrl);
        return;
      }
      res.json({
        assetVersionId,
        playbackUrl: directUrl,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        storageProvider: 'direct_provider',
        rangeSupported: true
      });
      return;
    }

    if (!objectKey) {
      res.status(404).json({ error: { code: 'ASSET_NOT_FOUND', message: 'Video asset not found' } });
      return;
    }

    const ttl = Number(process.env.GCS_SIGNED_URL_TTL_SECONDS) || 86400;
    let playback: any = null;
    try {
      playback = await GcsVideoStorage.getInstance().createPlaybackUrl(objectKey, ttl);
    } catch (signErr) {
      console.warn('[videoRoutes] GcsVideoStorage.createPlaybackUrl warning:', signErr);
    }

    if (!playback || !playback.url) {
      // 优雅降级：如果 GCS 签名失败，优先使用本地代理流或直链
      const fallbackUrl = directUrl || `/api/canvases/assets/video?key=${encodeURIComponent(objectKey)}`;
      if (req.method === 'GET' && !req.headers.accept?.includes('application/json')) {
        res.redirect(302, fallbackUrl);
        return;
      }
      res.json({
        assetVersionId,
        playbackUrl: fallbackUrl,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        storageProvider: 'fallback_stream',
        rangeSupported: true
      });
      return;
    }

    if (req.method === 'GET' && !req.headers.accept?.includes('application/json')) {
      res.redirect(302, playback.url);
      return;
    }

    res.json({
      assetVersionId,
      playbackUrl: playback.url,
      expiresAt: playback.expiresAt,
      storageProvider: playback.provider,
      rangeSupported: playback.rangeSupported
    });
  } catch (err: any) {
    console.error('[videoRoutes] handlePlaybackUrl exception:', err);
    res.status(500).json({ error: { code: 'PLAYBACK_SIGN_FAILED', message: err.message } });
  }
};

router.post('/api/video-assets/:assetVersionId/playback-url', handlePlaybackUrl);
router.get('/api/video-assets/:assetVersionId/playback-url', handlePlaybackUrl);
router.get('/api/video-assets/:assetVersionId/stream', handlePlaybackUrl);

/**
 * POST /api/video-assets/:assetVersionId/download-url
 * Issues download url
 */
router.post('/api/video-assets/:assetVersionId/download-url', async (req: Request, res: Response) => {
  try {
    const assetVersionId = String(req.params.assetVersionId);
    res.json({
      // 复用 playback-url 的 GET 重定向（按资产记录/任务解析真实存储地址）
      downloadUrl: `/api/video-assets/${encodeURIComponent(assetVersionId)}/playback-url`,
      filename: `product-showcase-${assetVersionId}.mp4`
    });
  } catch (err: any) {
    res.status(500).json({ error: { code: 'DOWNLOAD_FAILED', message: err.message } });
  }
});

/**
 * GET /api/canvases/:canvasId/video-events
 * Server-Sent Events (SSE) stream for live updates with keepalive & initial state replay
 */
router.get('/api/canvases/:canvasId/video-events', (req: Request, res: Response) => {
  const canvasId = String(req.params.canvasId);
  const service = VideoJobService.getInstance();
  const hasActiveJob = () => {
    try {
      return service.listJobsByCanvas(canvasId).some((j: any) => ACTIVE_VIDEO_JOB_STATUSES.has(j.status));
    } catch {
      return false;
    }
  };

  // Cloud Run 按请求计费：挂着的长连接整段计费。新前端已改为轮询，这里只给还没刷新的旧页面兜底——
  // 没有进行中任务直接回 204：按 EventSource 规范，204 会让浏览器停止自动重连，不再每次挂满 300 秒
  if (!hasActiveJob()) {
    res.status(204).end();
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable proxy buffering for Nginx/Cloud Run
  res.flushHeaders?.();

  // 断开后 5 秒再连（有任务时继续推送，任务都结束了就会拿到 204 停止）
  res.write(`retry: 5000\n\n`);
  res.write(`data: ${JSON.stringify({ type: 'connected', canvasId })}\n\n`);

  try {
    const existingJobs = service.listJobsByCanvas(canvasId);
    if (existingJobs && existingJobs.length > 0) {
      res.write(`data: ${JSON.stringify({ type: 'init_jobs', jobs: existingJobs })}\n\n`);
      for (const j of existingJobs) {
        res.write(`data: ${JSON.stringify({ type: 'video_job_updated', job: j })}\n\n`);
      }
    }
  } catch (initErr) {
    console.warn('[videoRoutes] SSE initial replay error:', initErr);
  }

  const unsubscribe = service.subscribeCanvasEvents(canvasId, res);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(keepAliveTimer);
    clearTimeout(maxLifeTimer);
    unsubscribe();
    try {
      res.end();
    } catch {
      // 已断开
    }
  };

  // 每 15 秒：保活；任务都结束了就主动断开，不拖到 Cloud Run 的 300 秒超时
  const keepAliveTimer = setInterval(() => {
    if (!hasActiveJob()) return close();
    try {
      res.write(': keepalive\n\n');
    } catch {
      close();
    }
  }, 15000);
  // 每条连接最多 60 秒
  const maxLifeTimer = setTimeout(close, VIDEO_EVENTS_MAX_MS);

  req.on('close', close);
});

/**
 * GET /api/canvases/assets/video
 * Range-supporting video streaming route for local fallback storage
 */
router.get('/api/canvases/assets/video', (req: Request, res: Response) => {
  const key = req.query.key as string;
  if (!key) {
    res.status(400).send('Missing video key');
    return;
  }

  const streamInfo = GcsVideoStorage.getInstance().getLocalFileStream(key);
  if (!streamInfo || !streamInfo.exists) {
    // If not found locally, redirect to demo video so playback always works gracefully
    res.redirect('https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4');
    return;
  }

  const { filePath, size } = streamInfo;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : size - 1;
    const chunkSize = end - start + 1;
    const file = fs.createReadStream(filePath, { start, end });

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4'
    });
    file.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': size,
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes'
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

export default router;
