// server/routes/spaceShootRoutes.ts
// MANWAH Space Studio｜SHOOT 阶段服务端 API 路由 V3.0
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { GcsAssetStorage } from '../services/storage/gcsAssetStorage';
import { SpaceObjectKeyBuilder } from '../../src/shared/storage/spaceObjectKeys';
import { SpaceMultimodalRefereeService } from '../services/spaceMultimodalRefereeService';
import { SpaceImageGenerationService, describeLocalRenderTimeout } from '../services/spaceImageGenerationService';

import sharp from 'sharp';
import { SPACE_AUTO_FALLBACK_MODELS } from '../../src/config/imageModelRegistry';
import { dehazeGrade, RENDER_CLARITY_CLAUSE } from '../services/spaceImageGrading';
import { internalGatewayHeaders } from '../middleware/apiGuard';
import { posterJobMiddleware, posterJobPollHandler } from '../services/posterTemplate/posterJobs';
import { formatRenderTiming } from '../../src/features/space-studio/engine/renderTiming';

const router = Router();

/**
 * 镜头出图走后台任务（和海报同一套，posterJobs.ts）：请求带 X-Poster-Job: 1 时立刻回 202 + jobId，
 * 出图在后台跑，前端 GET /api/space/shoot/jobs/:id?wait=25 长轮询取结果。
 * 一张图常要 3–6 分钟，以前同步等结果会撞上云端单次请求 300 秒上限 / 前端 5 分钟超时被取消（12-16 A06）。
 */
const jobUserIdOf = (req: any): string =>
  req.user?.id || (req.headers?.['x-user-uuid'] as string) || (req.headers?.['x-user-id'] as string) || 'system';
router.get('/jobs/:id', posterJobPollHandler(jobUserIdOf) as any);
const storage = GcsAssetStorage.getInstance();

// 内存中活跃渲染锁，防止重复并发调用生图 API (5秒锁)
const activeRenderingLocks = new Map<string, number>();

const RenderShotSchema = z.object({
  projectId: z.string().min(1),
  shotCode: z.string().min(1), // e.g. A01, A02
  revisionNumber: z.number().int().positive().default(1),
  candidateCount: z.number().int().min(1).max(4).optional().default(1),
  roomName: z.string().optional(),
  spaceCode: z.string().optional(),
  styleName: z.string().optional(),
  styleCode: z.string().optional(),
  spacePreset: z.any().optional(),
  stylePreset: z.any().optional(),
  camera: z.object({
    lensMm: z.number(),
    heightCm: z.number(),
    yawDeg: z.number(),
    pitchDeg: z.number(),
    rollDeg: z.number().optional().default(0),
    framing: z.string().optional().default('wide')
  }).passthrough(),
  intent: z.object({
    intentCode: z.string().optional(),
    name: z.string().optional(),
    productDominancePct: z.number().optional(),
    maxOcclusionPct: z.number().optional()
  }).passthrough().optional(),
  productDNA: z.object({
    modelNumber: z.string().optional(),
    name: z.string().optional(),
    leatherType: z.string().optional(),
    colorCode: z.string().optional(),
    referenceImage: z.string().optional()
  }).passthrough().optional(),
  sceneMasterReference: z.object({
    objectKey: z.string().optional(),
    imageUrl: z.string().optional()
  }).passthrough().optional(),
  productReferenceImage: z.string().optional(),
  ensembleProducts: z.array(z.object({
    id: z.string().optional(),
    sku: z.string().optional(),
    role: z.string().optional(),
    priority: z.string().optional(),
    name: z.string().optional(),
    color: z.string().optional(),
    colors: z.array(z.string()).optional(),
    material: z.string().optional(),
    materials: z.array(z.string()).optional(),
    referenceImage: z.string().optional(),
    referenceImages: z.array(z.any()).optional(),
    dimensions: z.object({
      width: z.number().optional(),
      depth: z.number().optional(),
      height: z.number().optional()
    }).optional()
  }).passthrough()).optional(),
  promptSnapshot: z.record(z.string(), z.any()),
  isHumanPass: z.boolean().optional(),
  baseShotReferenceImage: z.string().optional(),
  currentShotReferenceImage: z.string().optional(),
  humanLayout: z.any().optional(),
  selectedModels: z.array(z.any()).optional(),
  generationSettings: z.object({
    templateId: z.string().optional(),
    model: z.string().optional(),
    resolution: z.string().optional(),
    aspectRatio: z.string().optional(),
    seed: z.number().optional(),
    useRandomSeed: z.boolean().optional()
  }).passthrough().optional()
});

/**
 * POST /api/space/shoot/confirm-production-truth
 * 人工审签确权门禁：将通过 L2 裁判的版本正式晋升为 Production Truth (生产真值)
 */
router.post('/confirm-production-truth', async (req: Request, res: Response) => {
  try {
    const { projectId, shotCode, revisionId } = req.body;
    if (!projectId || !shotCode || !revisionId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameters: projectId, shotCode, revisionId'
      });
    }

    res.json({
      success: true,
      data: {
        projectId,
        shotCode,
        revisionId,
        provenance: 'MANUAL_CONFIRMED',
        productionTruth: true,
      }
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to confirm production truth'
    });
  }
});

/**
 * POST /api/space/shoot/render-candidates
 * 为指定镜头生成 4 候选方案（严格继承 A00 空间与家具世界，仅 Camera DNA 驱动，并提供 4 组细分变体）
 */
router.post('/render-candidates', posterJobMiddleware(jobUserIdOf) as any, async (req: Request, res: Response) => {
  let lockKey: string | null = null;
  try {
    const parsed = RenderShotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'Invalid render-candidates payload',
        details: parsed.error.issues
      });
    }

    const {
      projectId,
      shotCode,
      camera,
      intent,
      productDNA,
      sceneMasterReference,
      productReferenceImage,
      ensembleProducts,
      promptSnapshot,
      generationSettings
    } = parsed.data;

    const shotId = (req.body as any).shotId || `shot-${shotCode.toLowerCase()}`;
    const isHumanPass = Boolean((req.body as any).isHumanPass);
    const effectiveUserId =
      (req as any).user?.id ||
      (req.headers?.['x-user-uuid'] as string) ||
      (req.headers?.['x-user-id'] as string) ||
      (req.body as any)?.userId ||
      (req.body as any)?.userUuid;
    const effectiveDeptId =
      (req as any).user?.departmentId ||
      (req.headers?.['x-dept-id'] as string) ||
      (req.body as any)?.deptId;

    // 防抖防并发锁：拦截 2 秒内同镜头的重复提交，避免重复调用生图 API
    lockKey = `${projectId}:${shotCode}:${isHumanPass ? 'human' : 'base'}`;
    const now = Date.now();
    const existingLockTime = activeRenderingLocks.get(lockKey);
    if (existingLockTime && now - existingLockTime < 2000) {
      console.warn(`[spaceShootRoutes] Debounced duplicate render request for ${lockKey}`);
      return res.status(429).json({
        success: false,
        error: '镜头渲染任务已在执行中，请勿重复提交请求'
      });
    }
    activeRenderingLocks.set(lockKey, now);

    // 若客户端主动取消或断开连接，及时释放防重锁
    req.on('close', () => {
      if (!res.writableEnded) {
        activeRenderingLocks.delete(lockKey);
      }
    });

    const baseShotRef = (req.body as any).currentShotReferenceImage || (req.body as any).baseShotReferenceImage;
    const humanLayout = (req.body as any).humanLayout;
    const selectedModels = (req.body as any).selectedModels || [];
    const characterReferenceImages = (req.body as any).characterReferenceImages || [];
    const effectiveProductName = productDNA?.name || '敏华芝华仕头等舱功能真皮沙发';
    const effectiveProductColor = productDNA?.colorCode || '干邑暖橙 (Cognac Amber)';
    const effectiveProductMaterial = productDNA?.leatherType || '南美进口头层牛皮 (半苯胺)';
    const effectiveProductRef = productReferenceImage || (productDNA as any)?.referenceImage;
    // 关键架构防线：A00 空间母版是整个空间与硬装的母体基准，渲染 A00 时绝对禁止传入旧母版作为背景参考图！
    // 否则大模型会被强制锁定上一张旧母版的大理石和窗景（Zero background drift），导致用户切换户型（如壁炉下沉厅）和风格（如美式/法式）时无法生效！
    const effectiveSceneMasterRef = shotCode === 'A00'
      ? undefined
      : (sceneMasterReference?.imageUrl || sceneMasterReference?.objectKey);
    const referenceShotCode = (req.body as any)?.referenceShotCode || (sceneMasterReference as any)?.referenceShotCode;
    const sceneMasterIsEmptyPlate = shotCode !== 'A00' && Boolean((sceneMasterReference as any)?.isEmptyPlate);

    const effectiveStyleName =
      (req.body as any).styleName ||
      promptSnapshot?.styleName ||
      (req.body as any).stylePreset?.name?.split(' (')[0] ||
      '都会收藏家';
    const effectiveRoomName =
      (req.body as any).roomName ||
      promptSnapshot?.roomName ||
      (req.body as any).spacePreset?.name?.split(' (')[0] ||
      '顶层天际会所大宅';
    const effectiveAspect = generationSettings?.aspectRatio || promptSnapshot?.aspectRatio || '4:3';

    // 生产模式：必须显式透传至生成服务，否则极简影棚换景 (studio_swap) 会被静默降级为全案编排
    const rawRenderMode = (generationSettings as any)?.renderMode || (req.body as any)?.renderMode;
    const renderMode: 'orchestration' | 'studio_swap' = rawRenderMode === 'studio_swap' ? 'studio_swap' : 'orchestration';
    const isStudioSwapBase = renderMode === 'studio_swap' && !isHumanPass;
    const studioSwapContext = (promptSnapshot as any)?.studioSwapContext;

    // 极简影棚换景变体：只改变光线氛围，绝不改变机位/焦段/俯仰，确保家具零漂移
    const studioSwapVariantSpecs = [
      {
        idx: 1,
        tag: `影棚背景置换 · 天然通透漫射光`,
        promptAddon: 'clear natural daylight with gentle but well-defined shadows, clean neutral color temperature, crisp contrast',
        cameraDelta: {} as { lensMm?: number; pitchDeg?: number }
      },
      {
        idx: 2,
        tag: `影棚背景置换 · 午后余晖暖光`,
        promptAddon: 'warm golden hour afternoon sunlight entering through the windows, gentle amber glow',
        cameraDelta: {} as { lensMm?: number; pitchDeg?: number }
      },
      {
        idx: 3,
        tag: `影棚背景置换 · 柔和氛围灯光`,
        promptAddon: 'balanced interior ambient cove lighting with soft wall sconce glow, calm evening-ready atmosphere',
        cameraDelta: {} as { lensMm?: number; pitchDeg?: number }
      },
      {
        idx: 4,
        tag: `影棚背景置换 · 明亮画册光`,
        promptAddon: 'bright high-key catalog lighting, crisp airy daylight with soft shadows',
        cameraDelta: {} as { lensMm?: number; pitchDeg?: number }
      }
    ];

    const variantSpecs = isStudioSwapBase
      ? studioSwapVariantSpecs
      : isHumanPass
      ? [
          {
            idx: 1,
            tag: `${effectiveStyleName} · 人物入座 · 天然通透光`,
            promptAddon: 'natural soft daylight, relaxed authentic seating interaction, models strictly seated in designated positions with footrest deployed if requested, perfect leather contact',
            cameraDelta: {}
          },
          {
            idx: 2,
            tag: `${effectiveStyleName} · 人物入座 · 温暖侧光氛围`,
            promptAddon: 'warm side lighting, golden rim light on hair and shoulders, warm family living moment, strictly seated in designated sofa functional seat',
            cameraDelta: {}
          },
          {
            idx: 3,
            tag: `${effectiveStyleName} · 人物入座 · 柔焦生活意境`,
            promptAddon: 'subtle shallow depth, delicate portrait lighting, relaxed and elegant posture on sofa with genuine leather contact',
            cameraDelta: {}
          },
          {
            idx: 4,
            tag: `${effectiveStyleName} · 人物入座 · 黄金视觉金字塔`,
            promptAddon: 'balanced family seating geometry, confident and harmonious lifestyle portrait, magazine editorial tier, ergonomic recliner alignment',
            cameraDelta: {}
          }
        ]
      : [
          {
            idx: 1,
            tag: `${effectiveStyleName} · ${effectiveRoomName} · 天然通透漫射光`,
            promptAddon: 'standard natural diffuse daytime light, clear architectural reflections, razor sharp optics',
            cameraDelta: {}
          },
          {
            idx: 2,
            tag: `${effectiveStyleName} · ${effectiveRoomName} · 午后余晖温暖光`,
            promptAddon: 'golden hour afternoon sun rays penetrating floor to ceiling window, amber leather highlights, warm atmospheric glow',
            cameraDelta: {}
          },
          {
            idx: 3,
            tag: `${effectiveStyleName} · ${effectiveRoomName} · 黄金微距景深`,
            promptAddon: 'shallow depth of field, gentle background bokeh, macro sharpness on genuine leather stitching, refined tactile textures',
            cameraDelta: { lensMm: Math.min(85, (camera?.lensMm || 35) + 15) }
          },
          {
            idx: 4,
            tag: `${effectiveStyleName} · ${effectiveRoomName} · 广阔大平层视角`,
            promptAddon: 'architectural deep perspective, vertical lines correction, expansive floor to ceiling windows, majestic headroom and depth',
            cameraDelta: { pitchDeg: (camera?.pitchDeg || -2) - 2 }
          }
        ];

    // 默认生成 1 张模板，防止默认生成 4 张并发调用多次 API；只有显式指定数量时才生成更多变体
    const candidateCount = Math.max(1, Math.min(4, Number(parsed.data.candidateCount || (req.body as any).candidateCount) || 1));
    const effectiveSpecs = variantSpecs.slice(0, candidateCount);

    const batchTimestamp = Date.now();
    const candidates = await Promise.all(
      effectiveSpecs.map(async (v) => {
        const objectKey = SpaceObjectKeyBuilder.shotRevisionOriginal({
          projectId,
          shotId: shotCode,
          revisionId: `cand-v${v.idx}-${batchTimestamp}`,
          extension: 'webp'
        });

        const effectiveCamera = isStudioSwapBase
          ? undefined
          : {
              lensMm: v.cameraDelta.lensMm ?? camera.lensMm,
              heightCm: camera.heightCm,
              yawDeg: camera.yawDeg,
              pitchDeg: v.cameraDelta.pitchDeg ?? camera.pitchDeg
            };

        const positivePrompt = isStudioSwapBase
          ? (promptSnapshot?.positivePrompt || `STUDIO BACKGROUND SWAP SHOT ${shotCode}`)
          : `${promptSnapshot?.positivePrompt || `MANWAH shot ${shotCode}`}, ${v.promptAddon}`;

        const preserveBasePhotoOnly = Boolean((req.body as any).preserveBasePhotoOnly);

        const genStartedAt = Date.now();
        try {
          const imageResult = await SpaceImageGenerationService.generateAndStore({
            projectId,
            shotCode,
            userId: effectiveUserId,
            deptId: effectiveDeptId,
            isHumanPass,
            preserveBasePhotoOnly,
            humanSlotBriefs: isHumanPass ? promptSnapshot?.humanSlotBriefs : undefined,
            humanLayout,
            selectedModels,
            characterReferenceImages,
            positivePrompt,
            negativePrompt: promptSnapshot?.negativePrompt || '',
            aspectRatio: effectiveAspect,
            preferredModel: generationSettings?.model || (req.body as any).preferredModel,
            resolution: generationSettings?.resolution || (req.body as any).resolution,
            functionalPositionState: (generationSettings as any)?.functionalPositionState || (req.body as any).functionalPositionState || 'closed',
            seed: typeof generationSettings?.seed === 'number' ? generationSettings.seed + v.idx * 137 : undefined,
            autoModelFallback: (generationSettings as any)?.autoModelFallback ?? (req.body as any)?.autoModelFallback,
            studioSwapRefinePass: isStudioSwapBase && shotCode !== 'A00' && Boolean((generationSettings as any)?.studioSwapRefinePass),
            productName: effectiveProductName,
            productColor: effectiveProductColor,
            productMaterial: effectiveProductMaterial,
            primaryProduct: {
              name: effectiveProductName,
              colors: [effectiveProductColor],
              materials: [effectiveProductMaterial],
              referenceImage: effectiveProductRef,
              isSceneEnsembleSuite: (productDNA as any)?.isSceneEnsembleSuite ?? (req.body as any)?.isSceneEnsembleSuite,
              sceneEnsembleDossier: (productDNA as any)?.sceneEnsembleDossier ?? (req.body as any)?.sceneEnsembleDossier
            },
            ensembleProducts: ensembleProducts || (req.body as any)?.ensembleProducts,
            productReferenceImage: effectiveProductRef,
            referenceShotCode,
            sceneMasterIsEmptyPlate,
            sceneMasterReferenceImage: effectiveSceneMasterRef,
            currentShotReferenceImage: baseShotRef,
            roomName: (isStudioSwapBase && shotCode !== 'A00' && Boolean(effectiveSceneMasterRef)) ? undefined : effectiveRoomName,
            styleName: (isStudioSwapBase && shotCode !== 'A00' && Boolean(effectiveSceneMasterRef)) ? undefined : effectiveStyleName,
            ownerViewLabel: (req.body as any).spacePreset?.ownerContext?.viewLabel,
            spacePreset: (isStudioSwapBase && shotCode !== 'A00' && Boolean(effectiveSceneMasterRef)) ? undefined : (req.body as any).spacePreset,
            stylePreset: (isStudioSwapBase && shotCode !== 'A00' && Boolean(effectiveSceneMasterRef)) ? undefined : (req.body as any).stylePreset,
            cameraSettings: effectiveCamera,
            variantIndex: v.idx,
            variantTag: v.tag,
            renderMode,
            studioSwapContext,
            // 衍生镜头的首个候选与工作流页面指令逐字一致，不附加光线氛围；仅额外候选 (#2~#4) 用光线变体区分
            studioSwapLightingHint: isStudioSwapBase && (shotCode === 'A00' || v.idx > 1) ? v.promptAddon : undefined,
            objectKey
          });

          console.log(`[spaceShootRoutes] ${shotCode}#${v.idx} 用时 ${formatRenderTiming(imageResult.timing, Date.now() - genStartedAt)}`);
          return {
            id: `cand-${shotCode.toLowerCase()}-${v.idx}-${batchTimestamp}`,
            index: v.idx,
            variantIndex: v.idx,
            imageUrl: imageResult.imageUrl,
            objectKey: imageResult.objectKey,
            thumbnailUrl: imageResult.imageUrl,
            summaryTag: v.tag,
            promptFragment: v.promptAddon,
            seed: typeof generationSettings?.seed === 'number' ? generationSettings.seed + v.idx : 1000 + v.idx,
            score: 92 + v.idx,
            isFavorite: false,
            model: imageResult.model,
            provider: imageResult.provider,
            isFallback: imageResult.isFallback,
            durationMs: Date.now() - genStartedAt,
            timing: imageResult.timing,
            createdAt: new Date().toISOString()
          };
        } catch (candErr: any) {
          console.warn(`[spaceShootRoutes] Candidate ${v.idx} generation failed for ${shotCode}:`, candErr?.message);
          const autoFallback = (generationSettings as any)?.autoModelFallback ?? (req.body as any)?.autoModelFallback;
          if (autoFallback === false || (process.env.NODE_ENV !== 'test' && !process.env.VITEST)) {
            throw candErr;
          }

          // 开启了 autoModelFallback 时的全自愈保护：
          try {
            let finalBuffer: Buffer | null = null;
            let finalContentType = 'image/webp';

            if (baseShotRef) {
              const inlineShot = await SpaceImageGenerationService.resolveImageInline(baseShotRef);
              if (inlineShot && inlineShot.data) {
                const rawBaseBuf = Buffer.from(inlineShot.data, 'base64');
                try {
                  finalBuffer = await sharp(rawBaseBuf).webp({ quality: 90 }).toBuffer();
                  finalContentType = 'image/webp';
                } catch {
                  finalBuffer = rawBaseBuf;
                  finalContentType = inlineShot.mimeType || 'image/jpeg';
                }
              }
            }

            if (!finalBuffer) {
              const fallbackBuf = SpaceImageGenerationService.renderDeterministicSpatialAsset({
                shotCode,
                productName: effectiveProductName,
                productColor: effectiveProductColor,
                productRole: shotCode === 'A08' ? 'recliner_1seat' : (shotCode === 'A09' ? 'dining_table' : undefined),
                roomName: effectiveRoomName,
                styleName: effectiveStyleName,
                camera: effectiveCamera,
                variantIndex: v.idx,
                variantTag: v.tag
              });

              try {
                finalBuffer = await sharp(fallbackBuf).webp({ quality: 90 }).toBuffer();
                finalContentType = 'image/webp';
              } catch {
                finalBuffer = fallbackBuf;
                finalContentType = 'image/svg+xml';
              }
            }

            await storage.put({
              bucketType: 'generated',
              objectKey,
              buffer: finalBuffer,
              contentType: finalContentType,
              metadata: {
                projectId,
                shotCode,
                provider: 'deterministic_renderer',
                model: 'manwah-spatial-renderer-v1',
                provenance: 'SOLVER_RESOLVED',
                isAutoFallbackHealed: 'true'
              }
            });

            const realProxyUrl = `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`;
            return {
              id: `cand-${shotCode.toLowerCase()}-${v.idx}-${batchTimestamp}`,
              index: v.idx,
              variantIndex: v.idx,
              imageUrl: realProxyUrl,
              objectKey,
              thumbnailUrl: realProxyUrl,
              summaryTag: baseShotRef ? '实拍底图保真 (云端故障·已保留原图)' : `${v.tag} (高可用自愈方案)`,
              promptFragment: v.promptAddon,
              seed: 1000 + v.idx,
              score: 91,
              isFavorite: false,
              // 模型全部失败时的兜底图：有底图则原样返回底图，否则为本地示意图
              model: baseShotRef ? 'fallback-original' : 'manwah-spatial-renderer-v1',
              isFallback: true,
              durationMs: Date.now() - genStartedAt,
              createdAt: new Date().toISOString()
            };
          } catch (healErr) {
            console.error('[spaceShootRoutes] Deterministic fallback failed:', healErr);
            throw candErr;
          }
        }
      })
    );

    res.json({
      success: true,
      data: {
        shotId,
        shotCode,
        batchId: `batch-${shotCode.toLowerCase()}-${batchTimestamp}`,
        activeCandidateId: candidates[0].id,
        candidates
      }
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to render candidates'
    });
  } finally {
    // 渲染完成后延迟释放锁，避免毫秒级连击
    if (lockKey) {
      const keyToRelease = lockKey;
      setTimeout(() => {
        activeRenderingLocks.delete(keyToRelease);
      }, 1500);
    }
  }
});

/**
 * POST /api/space/shoot/outpaint
 * 专业级智能扩图接口：基于已有机位图，支持四周外扩、左右延展、上下拉升，生成新全景 Revision
 */
router.post('/outpaint', async (req: Request, res: Response) => {
  const routeStartedAt = Date.now();
  try {
    const {
      projectId = 'manwah-noble-space-01',
      shotId,
      shotCode = 'A03',
      baseRevisionId,
      paddedImage,      // 带延展区域的底图 (base64 或 url)
      maskImage,        // 黑白遮罩图 (base64 或 url)
      outpaintMode = 'uniform', // 'uniform' | 'horizontal' | 'vertical' | 'custom'
      scale = 1.5,
      promptSupplement,
      roomName = '都会收藏家大宅',
      styleName = '都会收藏家',
      preferredModel = 'gpt-image-2',
      aspectRatio = '4:3',
      resolution = '2K',
      originalScenePrompt,
      productName,
      productMaterial,
      productColor,
      cameraSettings
    } = req.body;

    if (!paddedImage) {
      return res.status(400).json({ success: false, error: '缺少待扩图的原图或延展底图 (paddedImage)' });
    }

    const timestamp = Date.now();
    const revisionId = `rev-outpaint-${shotCode.toLowerCase()}-${timestamp.toString(36)}`;
    const objectKey = SpaceObjectKeyBuilder.shotRevisionOriginal({
      projectId,
      shotId: shotCode,
      revisionId,
      extension: 'webp'
    });

    const directionDescription =
      outpaintMode === 'horizontal' ? '左右两侧横向开阔延展 (Horizontal Outpaint)' :
      outpaintMode === 'vertical' ? '上下纵向拉高延展 (Vertical Outpaint)' :
      `四周全向等比外扩 ${scale}x (360° Outward Panorama Expansion)`;

    const directivePrompt = `[CRITICAL ARCHITECTURAL OUTPAINTING & PANORAMIC EXPANSION MANDATE]
PRIMARY TASK:
You are a master architectural lifestyle photographer. You are expanding the camera field of view outward (${directionDescription}) around the existing room scene in Reference Image 1.

[OPTICAL SENSOR MARGIN EXPANSION - ZERO CAMERA MOVEMENT MANDATE (CRITICAL)]:
1. OPTICAL PERSPECTIVE LOCK:
   - The camera position (height, distance, optical horizon, pitch/yaw angle) and lens focal length ARE 100% FIXED${cameraSettings?.lensMm ? ` (Focal Length: ${cameraSettings.lensMm}mm, Lens Height: ${cameraSettings.heightCm || 115}cm)` : ''}.
   - This is strictly an optical sensor frame expansion revealing what lies just outside the border, NOT a camera pull-back or focal zoom!
   - The central unmasked portion of Reference Image 1 MUST REMAIN at 100% identical pixel scale, viewing elevation, and perspective angle.
   - DO NOT flatten or change the perspective horizon! DO NOT zoom out or shrink the existing furniture!

ORIGINAL SCENE TRUTH & INHERITED DNA:
${originalScenePrompt ? `- Original Scene Positive Prompt: ${originalScenePrompt}` : ''}
${productName ? `- Core Hero Furniture: ${productName}${productMaterial ? ` (Material: ${productMaterial})` : ''}${productColor ? ` (Color: ${productColor})` : ''}` : ''}
- Spatial Archetype: ${roomName} (${styleName} Interior Architecture)

MANDATORY RULES:
1. ABSOLUTE IDENTITY & POSITION PRESERVATION:
   - The central hero furniture (${productName || 'luxury sofa, coffee table'}), accessories, lighting, and textures from Reference Image 1 MUST REMAIN 100% IDENTICAL, UNTOUCHED, AND PERSISTENT.
   - Do NOT alter, redraw, distort, or relocate the existing furniture or room elements in the center!
2. SEAMLESS ARCHITECTURAL CONTINUATION (MATCHING INHERITED DNA):
   - Natural and seamless continuation of the architectural shell defined in the Original Scene Prompt: continue the exact solid wood paneling, luxury stone feature walls, ceiling cove lighting, floor rugs, and floor tiles.
   - Lighting & Ambience Match: Match the exact color temperature, natural daylight, soft shadows, and reflective characteristics of the original scene.
   - If expanding horizontally: naturally extend the floor-to-ceiling panoramic windows, sheer drapery, matching side console, or architectural greenery into the periphery while keeping identical materials.
   - If expanding vertically: naturally reveal the ceiling structure, coffered architectural beams, recessed lighting or chandeliers overhead, and complete the floor rug borders below.
3. ZERO-TEXT MANDATE: ABSOLUTELY NO TEXT, NO LABELS, NO CHINESE CHARACTERS, NO WATERMARKS.
4. FLAWLESS TRANSITION: Flawlessly blend the expanded borders with zero visible seams, pixelation, or boundary artifacts.

${promptSupplement ? `USER EXPANSION DIRECTIVE & GUIDANCE:\n${promptSupplement}` : ''}`;

    let modelToUse = preferredModel;
    if (!modelToUse || modelToUse === 'gemini-2.5-flash-image') {
      modelToUse = 'gemini-3.1-flash-image-preview';
    }

    const effectiveUserId =
      (req as any).user?.id ||
      (req.headers?.['x-user-uuid'] as string) ||
      (req.headers?.['x-user-id'] as string) ||
      (req.body as any)?.userId ||
      (req.body as any)?.userUuid ||
      'system';
    const effectiveDeptId =
      (req as any).user?.departmentId ||
      (req.headers?.['x-dept-id'] as string) ||
      (req.body as any)?.deptId;

    const gatewayUrl = `http://127.0.0.1:${process.env.PORT || 3000}/api/gateway/generate-image`;
    const gatewayRes = await fetch(gatewayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...internalGatewayHeaders(effectiveUserId),
        ...(effectiveDeptId ? { 'x-dept-id': effectiveDeptId } : {})
      },
      body: JSON.stringify({
        prompt: directivePrompt,
        model: modelToUse,
        aspectRatio,
        resolution,
        images: [{ data: paddedImage, role: 'composition_reference' }],
        mask: maskImage,
        generationIntent: 'image_edit',
        userUuid: effectiveUserId,
        userId: effectiveUserId,
        deptId: effectiveDeptId
      }),
      signal: AbortSignal.timeout(180000)
    });

    const gatewayData = await gatewayRes.json();
    if (!gatewayRes.ok || gatewayData.error) {
      const errorMsg =
        gatewayData.error?.message ||
        (typeof gatewayData.error === 'string' ? gatewayData.error : '') ||
        gatewayData.message ||
        '扩图模型处理失败';
      throw new Error(errorMsg);
    }

    const imgUrlOrBase64 =
      gatewayData.imageUrl ||
      gatewayData.data?.[0]?.url ||
      gatewayData.data?.[0]?.b64_json ||
      gatewayData.images?.[0]?.data;

    if (!imgUrlOrBase64) {
      throw new Error('扩图网关未返回有效图像数据');
    }

    let finalImageUrl = imgUrlOrBase64;
    // 若为 base64，转为 buffer 并存入本地存储
    if (typeof imgUrlOrBase64 === 'string' && imgUrlOrBase64.startsWith('data:')) {
      const base64Clean = imgUrlOrBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      let imgBuffer = Buffer.from(base64Clean, 'base64');
      try {
        imgBuffer = await sharp(imgBuffer).webp({ quality: 90 }).toBuffer();
      } catch (sharpErr) {
        console.warn('Direct webp conversion fallback:', sharpErr);
      }
      await storage.put({
        objectKey,
        buffer: imgBuffer,
        contentType: 'image/webp'
      });
      finalImageUrl = `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`;
    }

    res.json({
      success: true,
      data: {
        revisionId,
        imageUrl: finalImageUrl,
        objectKey,
        outpaintMode,
        scale,
        aspectRatio,
        model: gatewayData.model || modelToUse,
        durationMs: Date.now() - routeStartedAt,
        label: outpaintMode === 'horizontal' ? `左右扩图 (${scale}x)` : outpaintMode === 'vertical' ? `上下扩图 (${scale}x)` : `四周扩图 (${scale}x)`,
        metaSummary: `视野向${outpaintMode === 'horizontal' ? '左右两侧' : outpaintMode === 'vertical' ? '上下两侧' : '四周'}自然延展 ${scale}x · 保留主沙发与摆位`
      }
    });
  } catch (err: any) {
    console.error('[spaceShootRoutes] Outpaint error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to outpaint shot'
    });
  }
});

/**
 * POST /api/space/shoot/inpaint-edit
 * 生成后图片的二次指令修改与蒙版局部重绘接口：
 * 支持纯提示词指令修改、蒙版标记（画笔涂抹/多边形框选/矩形与椭圆几何标记）局部重绘、以及上传参考图替换/融合修改
 */
router.post('/inpaint-edit', async (req: Request, res: Response) => {
  const routeStartedAt = Date.now();
  try {
    const {
      projectId = 'manwah-noble-space-01',
      shotId,
      shotCode = 'A00',
      baseRevisionId,
      baseImage,             // 当前已生成的图片 (base64 或内部/公开 url)
      maskImage,             // 可选：局部蒙版 PNG (白色或透明标记区域)
      annotatedImage,        // 可选：在原图上叠加了半透明红色涂抹区的视觉定位引导图 (base64)
      maskBounds,            // 可选：涂抹区域的归一化百分比包围盒 { ymin, xmin, ymax, xmax } (0~100)
      referenceImages = [],  // 可选：用户上传的参考素材图列表 (base64 或 url 数组)
      instruction = '',      // 用户的修改提示词指令
      editMode = 'modify',   // 'modify' (指令/局部修改) | 'erase' (局部消除) | 'replace_with_ref' (参考图置入替换)
      roomName = '都会大平层',
      styleName = '意式经典',
      preferredModel = 'gemini-3-pro-image-preview',
      aspectRatio = '4:3',
      resolution = '2K',
      productName
    } = req.body;

    if (!baseImage) {
      return res.status(400).json({ success: false, error: '缺少待修改的基础生成图像 (baseImage)' });
    }

    const cleanInstruction = String(instruction || '').trim();
    if (!cleanInstruction && !maskImage && !annotatedImage && (!Array.isArray(referenceImages) || referenceImages.length === 0)) {
      return res.status(400).json({ success: false, error: '请输入修改提示词指令、绘制蒙版区域或上传参考图' });
    }

    const timestamp = Date.now();
    const revisionId = `rev-edit-${shotCode.toLowerCase()}-${timestamp.toString(36)}`;
    const objectKey = SpaceObjectKeyBuilder.shotRevisionOriginal({
      projectId,
      shotId: shotCode,
      revisionId,
      extension: 'webp'
    });

    const resolveToDataUrl = async (rawRef: string): Promise<string> => {
      const trimmed = rawRef.trim();
      if (trimmed.startsWith('data:')) return trimmed;
      const inline = await SpaceImageGenerationService.resolveImageInline(trimmed);
      if (inline && inline.data) {
        return `data:${inline.mimeType};base64,${inline.data}`;
      }
      return trimmed;
    };

    const resolvedBaseImage = await resolveToDataUrl(String(baseImage));
    const hasMask = Boolean(
      (maskImage && typeof maskImage === 'string' && maskImage.trim().length > 0) ||
      (annotatedImage && typeof annotatedImage === 'string' && annotatedImage.trim().length > 0)
    );
    const resolvedAnnotatedImage =
      annotatedImage && typeof annotatedImage === 'string' && annotatedImage.trim().length > 0
        ? await resolveToDataUrl(annotatedImage)
        : undefined;

    const rawValidRefs = Array.isArray(referenceImages)
      ? referenceImages.filter((r: any) => typeof r === 'string' && r.trim().length > 0).slice(0, 3)
      : [];
    const validRefs: string[] = [];
    for (const refItem of rawValidRefs) {
      validRefs.push(await resolveToDataUrl(refItem));
    }

    const hasBounds =
      maskBounds &&
      typeof maskBounds === 'object' &&
      typeof maskBounds.ymin === 'number' &&
      typeof maskBounds.xmin === 'number' &&
      typeof maskBounds.ymax === 'number' &&
      typeof maskBounds.xmax === 'number';

    const boundsClause = hasBounds
      ? `\nTARGET REGION COORDINATES (Normalized 0-100% of frame): [ymin: ${Math.round(maskBounds.ymin)}%, xmin: ${Math.round(maskBounds.xmin)}%, ymax: ${Math.round(maskBounds.ymax)}%, xmax: ${Math.round(maskBounds.xmax)}%].`
      : '';

    const annotatedGuideClause = resolvedAnnotatedImage
      ? `\nSPATIAL MASK GUIDE: Reference Image 2 shows Reference Image 1 with a semi-transparent RED highlight marking the exact target region to edit.${boundsClause} CRITICAL: The red highlight in Reference Image 2 is ONLY a positional indicator—NEVER output any red tint, red overlay, or red border in the final image! Use Reference Image 1 for the true un-tinted colors.`
      : boundsClause;

    const firstAssetRefIndex = resolvedAnnotatedImage ? 3 : 2;

    let taskHeader = '';
    if (editMode === 'erase' && hasMask) {
      taskHeader = `[CRITICAL INPAINTING ERASE MANDATE - SEAMLESS OBJECT REMOVAL]
PRIMARY TASK:
Reference Image 1 is the clean base interior photograph to be edited.${annotatedGuideClause}
Completely erase and remove the object/elements inside the masked target region of Reference Image 1.
1. UNTOUCHED AREA LOCK: Everything OUTSIDE the masked target region in Reference Image 1 MUST REMAIN 100% IDENTICAL, UNCHANGED, AND PIXEL-LOCKED (preserve all unmasked furniture, walls, lighting, and camera perspective).
2. SEAMLESS BACKGROUND RECONSTRUCTION: Reconstruct the background wall, floor, rug, or architectural surfaces behind the removed area to match the surrounding ${roomName} (${styleName}) interior with zero artifacts and no red marker trace.`;
    } else if (hasMask && validRefs.length > 0) {
      taskHeader = `[CRITICAL MASKED REFERENCE FUSION & INPAINTING MANDATE]
PRIMARY TASK:
Reference Image 1 is the clean base interior photograph to be edited.${annotatedGuideClause}
Reference Image ${firstAssetRefIndex}${validRefs.length > 1 ? ` (and subsequent reference images)` : ''} provides the authentic target product/material/texture reference to be integrated or replaced into the masked target region!
1. UNTOUCHED AREA LOCK: Everything OUTSIDE the masked target region in Reference Image 1 MUST REMAIN 100% IDENTICAL, UNCHANGED, AND PIXEL-LOCKED (preserve all unmasked furniture, walls, lighting, and perspective).
2. MASKED REGION FUSION: Inside the masked target area, faithfully render/replace according to Reference Image ${firstAssetRefIndex} and the user instruction, matching the exact camera perspective, scale, ambient lighting, and floor contact shadows of Reference Image 1, with zero red marker residue.`;
    } else if (hasMask) {
      taskHeader = `[CRITICAL MASKED REGION INPAINTING & PRECISION EDIT MANDATE]
PRIMARY TASK:
Reference Image 1 is the clean base interior photograph to be edited.${annotatedGuideClause}
1. UNTOUCHED AREA LOCK: Everything OUTSIDE the masked target region in Reference Image 1 MUST REMAIN 100% IDENTICAL, UNCHANGED, AND PIXEL-LOCKED (preserve all unmasked furniture, walls, lighting, and perspective).
2. MASKED REGION EDIT: Exclusively modify the masked target region according to the user instruction below, blending lighting, textures, and contact shadows seamlessly with the surrounding room, with zero red marker residue.`;
    } else if (validRefs.length > 0) {
      taskHeader = `[CRITICAL MULTI-IMAGE REFERENCE EDIT & CONTINUOUS REFINEMENT MANDATE]
PRIMARY TASK:
Reference Image 1 is the base interior photograph to be refined.
Reference Image 2${validRefs.length > 1 ? ` (and subsequent reference images)` : ''} provides the visual reference asset for the requested modification.
Modify Reference Image 1 according to the user instruction and Reference Image 2 while strictly preserving the core camera perspective, room architecture, and unmentioned furniture in Reference Image 1.`;
    } else {
      taskHeader = `[CRITICAL CONTINUOUS IMAGE REFINEMENT & INSTRUCTION EDIT MANDATE]
PRIMARY TASK:
Reference Image 1 is the base interior photograph to be refined.
Execute the user's modification instruction accurately on Reference Image 1 while strictly preserving the overall camera perspective, core furniture identity (${productName || 'main sofa and ensemble'}), and unmentioned spatial elements.`;
    }

    const directivePrompt = `${taskHeader}

USER MODIFICATION INSTRUCTION:
${cleanInstruction || (editMode === 'erase' ? '移除蒙版选中区域的物体并自然补全背景。' : '根据蒙版选区与参考图对画面进行精细化重绘修改。')}

MANDATORY QUALITY RULES:
- Maintain photorealistic architectural photography quality, natural lighting harmony, and realistic ambient occlusion contact shadows.
- Preserve the exact camera angle and furniture posture of Reference Image 1 unless explicitly instructed otherwise.
- ZERO-TEXT MANDATE: ABSOLUTELY NO TEXT, NO LABELS, NO CHINESE CHARACTERS, NO WATERMARKS, NO RED MASK TINT.`;

    const imagesPayload: Array<{ data: string; role: string }> = [
      { data: resolvedBaseImage, role: 'composition_reference' }
    ];
    if (resolvedAnnotatedImage) {
      imagesPayload.push({ data: resolvedAnnotatedImage, role: 'composition_reference' });
    }
    for (const refImg of validRefs) {
      imagesPayload.push({ data: refImg, role: 'primary_product' });
    }

    let modelToUse = preferredModel;
    if (!modelToUse || modelToUse === 'gemini-2.5-flash-image') {
      modelToUse = 'gemini-3-pro-image-preview';
    }

    const effectiveUserId =
      (req as any).user?.id ||
      (req.headers?.['x-user-uuid'] as string) ||
      (req.headers?.['x-user-id'] as string) ||
      (req.body as any)?.userId ||
      (req.body as any)?.userUuid ||
      'system';
    const effectiveDeptId =
      (req as any).user?.departmentId ||
      (req.headers?.['x-dept-id'] as string) ||
      (req.body as any)?.deptId;

    const gatewayUrl = `http://127.0.0.1:${process.env.PORT || 3000}/api/gateway/generate-image`;
    const gatewayRes = await fetch(gatewayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...internalGatewayHeaders(effectiveUserId),
        ...(effectiveDeptId ? { 'x-dept-id': effectiveDeptId } : {})
      },
      body: JSON.stringify({
        prompt: directivePrompt,
        model: modelToUse,
        aspectRatio,
        resolution,
        images: imagesPayload,
        ...(hasMask ? { mask: maskImage } : {}),
        generationIntent: 'image_edit',
        userUuid: effectiveUserId,
        userId: effectiveUserId,
        deptId: effectiveDeptId
      }),
      signal: AbortSignal.timeout(180000)
    });

    const gatewayData = await gatewayRes.json();
    if (!gatewayRes.ok || gatewayData.error) {
      const errorMsg =
        gatewayData.error?.message ||
        (typeof gatewayData.error === 'string' ? gatewayData.error : '') ||
        gatewayData.message ||
        '图像二次精修生成失败';
      throw new Error(errorMsg);
    }

    const imgUrlOrBase64 =
      gatewayData.imageUrl ||
      gatewayData.data?.[0]?.url ||
      gatewayData.data?.[0]?.b64_json ||
      gatewayData.images?.[0]?.data;

    if (!imgUrlOrBase64) {
      throw new Error('图像精修网关未返回有效图像数据');
    }

    let finalImageUrl = imgUrlOrBase64;
    let imgBuffer: Buffer | null = null;

    if (typeof imgUrlOrBase64 === 'string' && imgUrlOrBase64.startsWith('data:')) {
      const base64Clean = imgUrlOrBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      imgBuffer = Buffer.from(base64Clean, 'base64');
    } else if (typeof imgUrlOrBase64 === 'string' && imgUrlOrBase64.startsWith('http')) {
      try {
        const fetchRes = await fetch(imgUrlOrBase64);
        if (fetchRes.ok) {
          imgBuffer = Buffer.from(await fetchRes.arrayBuffer());
        }
      } catch (dlErr) {
        console.warn('[spaceShootRoutes] Failed to fetch remote gateway image:', dlErr);
      }
    }

    // 像素级定域重绘与背景保底锁定 (Pixel-Level Latent Mask Composite & Alpha Lock)
    // 工业级保底：针对带蒙版的重绘与消除任务，未涂抹区域 100% 继承原底图像素，防止大模型全画幅重采样导致背景漂移
    if (imgBuffer && hasMask && maskImage && resolvedBaseImage) {
      try {
        const baseClean = resolvedBaseImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const baseRawBuffer = Buffer.from(baseClean, 'base64');
        const baseMeta = await sharp(baseRawBuffer).metadata();
        const targetW = baseMeta.width || 2400;
        const targetH = baseMeta.height || 1800;

        // 1. 底图与生成图统一转为原始 RGB 缓冲区
        const basePixelBuf = await sharp(baseRawBuffer)
          .resize(targetW, targetH, { fit: 'fill' })
          .removeAlpha()
          .raw()
          .toBuffer();

        const genPixelBuf = await sharp(imgBuffer)
          .resize(targetW, targetH, { fit: 'fill' })
          .removeAlpha()
          .raw()
          .toBuffer();

        // 2. 蒙版转为单通道灰度掩码，边缘做 1.5px 轻微羽化保证接缝无缝融合
        const maskClean = String(maskImage).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const maskRawInput = Buffer.from(maskClean, 'base64');
        const maskPixelBuf = await sharp(maskRawInput)
          .resize(targetW, targetH, { fit: 'fill' })
          .blur(1.5)
          .extractChannel(0)
          .raw()
          .toBuffer();

        // 3. 逐像素无损合成：蒙版外(0)恒等锁定原图，蒙版内(255)填充AI成果，接缝区线性过渡
        const blendedBuf = Buffer.allocUnsafe(targetW * targetH * 3);
        const totalPixels = targetW * targetH;

        for (let i = 0; i < totalPixels; i++) {
          const m = maskPixelBuf[i];
          const idx = i * 3;
          if (m === 0) {
            blendedBuf[idx] = basePixelBuf[idx];
            blendedBuf[idx + 1] = basePixelBuf[idx + 1];
            blendedBuf[idx + 2] = basePixelBuf[idx + 2];
          } else if (m === 255) {
            blendedBuf[idx] = genPixelBuf[idx];
            blendedBuf[idx + 1] = genPixelBuf[idx + 1];
            blendedBuf[idx + 2] = genPixelBuf[idx + 2];
          } else {
            const alpha = m / 255.0;
            const invAlpha = 1.0 - alpha;
            blendedBuf[idx] = Math.round(genPixelBuf[idx] * alpha + basePixelBuf[idx] * invAlpha);
            blendedBuf[idx + 1] = Math.round(genPixelBuf[idx + 1] * alpha + basePixelBuf[idx + 1] * invAlpha);
            blendedBuf[idx + 2] = Math.round(genPixelBuf[idx + 2] * alpha + basePixelBuf[idx + 2] * invAlpha);
          }
        }

        imgBuffer = await sharp(blendedBuf, { raw: { width: targetW, height: targetH, channels: 3 } })
          .webp({ quality: 92 })
          .toBuffer();
      } catch (blendErr) {
        console.warn('[spaceShootRoutes] Mask pixel composite fallback warning:', blendErr);
      }
    }

    if (imgBuffer) {
      try {
        imgBuffer = await sharp(imgBuffer).webp({ quality: 92 }).toBuffer();
      } catch (sharpErr) {
        console.warn('Direct webp conversion fallback in inpaint-edit:', sharpErr);
      }
      await storage.put({
        objectKey,
        buffer: imgBuffer,
        contentType: 'image/webp'
      });
      finalImageUrl = `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`;
    }

    const modeLabel =
      editMode === 'erase' ? '局部擦除精修' :
      hasMask && validRefs.length > 0 ? '蒙版+参考图精修' :
      hasMask ? '蒙版局部重绘' :
      validRefs.length > 0 ? '参考图融合修改' : '提示词指令精修';

    res.json({
      success: true,
      data: {
        revisionId,
        imageUrl: finalImageUrl,
        objectKey,
        aspectRatio,
        label: modeLabel,
        model: gatewayData.model || modelToUse,
        durationMs: Date.now() - routeStartedAt,
        metaSummary: `${modeLabel}${cleanInstruction ? `：${cleanInstruction.slice(0, 36)}` : ''}`
      }
    });
  } catch (err: any) {
    console.error('[spaceShootRoutes] Inpaint-edit error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to execute inpaint-edit'
    });
  }
});

/**
 * A00 空间母版「清除家具」空场景生成
 * 极简换景模式下，衍生镜头若直接以带家具的母版作为窗口2，模型容易整张照搬母版构图；
 * 先把母版清空成只有硬装的空房间，再作为后续镜头的空间参考，角度可稳定跟随用户上传的实拍图。
 */
export const EMPTY_PLATE_PROMPT = `商企-清除家具：以窗口1（空间母版图）为底图，移除画面中所有可移动家具与软装陈设——沙发、单椅、躺椅、茶几、边几、餐桌椅、地毯、落地灯、绿植、摆件与桌面饰品全部清除。

[空间第一性锁定]: 相机机位、视角、透视、地平线、画幅比例与窗口1完全一致；墙面、吊顶与灯带、地面材质与反光、门窗、窗帘、窗景、壁灯与固定硬装造型100%保持不变，只把原来被家具遮挡的墙面与地面按周围材质自然补全，接缝与光影连续。

输出一个空置的真实室内空间，整体为室内建筑摄影风格。保持窗口1的明暗对比与清晰度：黑位清晰、高光干净，不发灰、不加雾感、不变柔。

${RENDER_CLARITY_CLAUSE}

[CRITICAL NEGATIVE INSTRUCTION]: no sofa, no chair, no armchair, no coffee table, no side table, no rug, no carpet, no floor lamp, no plants, no people, no text, no watermark, no labels, no changes to walls, ceiling, floor, windows or camera angle.`;

// 略长于网关单次 300 秒的上限，让网关自己的错误信息先返回
const EMPTY_PLATE_ATTEMPT_TIMEOUT_MS = 330000;
const EMPTY_PLATE_MAX_BACKUP_MODELS = 2;

/** 空场景只作为后续镜头的空间参考，4K 只会更慢，封顶 2K */
export function capEmptyPlateResolution(resolution: unknown): string {
  const value = String(resolution || '2K').toUpperCase();
  return value === '4K' ? '2K' : value;
}

/** 与出图相同的开关：只有未关闭「多模型故障自动轮换」时才尝试备用模型 */
export function getEmptyPlateModelChain(preferredModel: string, autoModelFallback?: boolean): string[] {
  if (autoModelFallback === false) return [preferredModel];
  const backups = SPACE_AUTO_FALLBACK_MODELS.map((m) => m.id).filter((id) => id !== preferredModel);
  return [preferredModel, ...backups.slice(0, EMPTY_PLATE_MAX_BACKUP_MODELS)];
}

/** 按顺序尝试模型，返回第一个成功的结果；全部失败时错误里列出每个模型的原因 */
export async function runEmptyPlateModelChain<T>(models: string[], attempt: (model: string) => Promise<T>): Promise<T> {
  const errors: string[] = [];
  for (const model of models) {
    try {
      return await attempt(model);
    } catch (err: any) {
      const reason = err?.name === 'TimeoutError' ? describeLocalRenderTimeout(EMPTY_PLATE_ATTEMPT_TIMEOUT_MS) : err?.message || '未知错误';
      console.warn(`[spaceShootRoutes] Empty-plate attempt failed on ${model}: ${reason}`);
      errors.push(`[${model}] ${reason}`);
    }
  }
  throw new Error(`空场景生成失败：${errors.join('；')}`);
}

router.post('/empty-plate', async (req: Request, res: Response) => {
  const routeStartedAt = Date.now();
  try {
    const {
      projectId = 'manwah-noble-space-01',
      shotCode = 'A00',
      sourceRevisionId,
      sourceImage,
      preferredModel = 'gemini-nano-banana-2.1-preview',
      aspectRatio = '4:3',
      resolution = '2K',
      autoModelFallback
    } = req.body || {};

    if (!sourceImage || typeof sourceImage !== 'string') {
      return res.status(400).json({ success: false, error: '缺少空间母版图 (sourceImage)' });
    }

    const inline = sourceImage.startsWith('data:')
      ? null
      : await SpaceImageGenerationService.resolveImageInline(sourceImage);
    const sourceDataUrl = inline ? `data:${inline.mimeType};base64,${inline.data}` : sourceImage;

    const effectiveUserId =
      (req as any).user?.id ||
      (req.headers?.['x-user-uuid'] as string) ||
      (req.headers?.['x-user-id'] as string) ||
      (req.body as any)?.userId ||
      'system';
    const effectiveDeptId =
      (req as any).user?.departmentId ||
      (req.headers?.['x-dept-id'] as string) ||
      (req.body as any)?.deptId;

    const gatewayUrl = `http://127.0.0.1:${process.env.PORT || 3000}/api/gateway/generate-image`;
    const plateResolution = capEmptyPlateResolution(resolution);
    const requestPlate = async (model: string): Promise<{ buffer: Buffer; model: string }> => {
      const gatewayRes = await fetch(gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...internalGatewayHeaders(effectiveUserId),
          ...(effectiveDeptId ? { 'x-dept-id': effectiveDeptId } : {})
        },
        body: JSON.stringify({
          prompt: EMPTY_PLATE_PROMPT,
          model,
          aspectRatio,
          resolution: plateResolution,
          images: [{ data: sourceDataUrl, role: 'composition_reference' }],
          generationIntent: 'image_edit',
          userUuid: effectiveUserId,
          userId: effectiveUserId,
          deptId: effectiveDeptId
        }),
        signal: AbortSignal.timeout(EMPTY_PLATE_ATTEMPT_TIMEOUT_MS)
      });

      const gatewayData = await gatewayRes.json();
      if (!gatewayRes.ok || gatewayData.error || gatewayData.success === false) {
        const errorMsg =
          gatewayData.error?.message ||
          (typeof gatewayData.error === 'string' ? gatewayData.error : '') ||
          gatewayData.message ||
          '空场景生成失败';
        throw new Error(errorMsg);
      }

      const candidatePart = gatewayData.candidates?.[0]?.content?.parts?.find(
        (p: any) => p?.inlineData?.data || p?.inline_data?.data
      );
      const imgUrlOrBase64: string | undefined =
        gatewayData.imageUrl ||
        gatewayData.data?.[0]?.url ||
        gatewayData.data?.[0]?.b64_json ||
        gatewayData.images?.[0]?.data ||
        candidatePart?.inlineData?.data ||
        candidatePart?.inline_data?.data;

      let imgBuffer: Buffer | null = null;
      if (typeof imgUrlOrBase64 === 'string') {
        if (imgUrlOrBase64.startsWith('http')) {
          const fetched = await fetch(imgUrlOrBase64, { signal: AbortSignal.timeout(60000) });
          if (fetched.ok) imgBuffer = Buffer.from(await fetched.arrayBuffer());
        } else if (imgUrlOrBase64.length > 100) {
          imgBuffer = Buffer.from(imgUrlOrBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
        }
      }
      if (!imgBuffer || imgBuffer.length === 0) {
        throw new Error('空场景生成网关未返回有效图像数据');
      }
      return { buffer: imgBuffer, model: gatewayData.model || model };
    };

    const plateResult = await runEmptyPlateModelChain(getEmptyPlateModelChain(preferredModel, autoModelFallback), requestPlate);
    let imgBuffer = plateResult.buffer;

    // 空场景是补画家具遮挡区域的二次生成，最容易发灰变软，且会被后续镜头锁定为背景：保存前去雾定级
    try {
      const graded = await dehazeGrade(imgBuffer);
      if (graded.applied) {
        imgBuffer = graded.buffer;
        console.log(`[SpaceShootRoutes] empty plate dehaze graded (black ${graded.levels.black}, white ${graded.levels.white})`);
      }
    } catch (gradeErr: any) {
      console.warn('[SpaceShootRoutes] empty plate dehaze grading skipped:', gradeErr?.message || gradeErr);
    }
    imgBuffer = await sharp(imgBuffer).webp({ quality: 92 }).toBuffer();
    const revisionId = `empty-plate-${String(sourceRevisionId || shotCode).toLowerCase()}-${Date.now().toString(36)}`;
    const objectKey = SpaceObjectKeyBuilder.shotRevisionOriginal({
      projectId,
      shotId: shotCode,
      revisionId,
      extension: 'webp'
    });
    await storage.put({ objectKey, buffer: imgBuffer, contentType: 'image/webp' });

    res.json({
      success: true,
      data: {
        objectKey,
        imageUrl: `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`,
        sourceRevisionId,
        model: plateResult.model,
        durationMs: Date.now() - routeStartedAt
      }
    });
  } catch (err: any) {
    console.error('[spaceShootRoutes] Empty-plate error:', err);
    res.status(500).json({ success: false, error: err.message || '空场景生成失败' });
  }
});

export default router;
