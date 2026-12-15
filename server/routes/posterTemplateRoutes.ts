import { isLivingTier, isScenePreference, LIVING_TIER_TABLE_SERIES, LivingTier } from '../services/posterTemplate/sceneDirections';
import { Router, Response } from 'express';
import sharp from 'sharp';
import { AuthenticatedRequest } from '../types';
import { optionalAuthenticateToken } from '../middleware/auth';
import { VideoSourceImageResolver } from '../services/video/videoSourceImageResolver';
import { requestGatewayImage } from '../services/spaceImageGenerationService';
import { buildSingleChairHeroPrompt, buildTemplateAHeroPrompt, generatePosterConcept, orderDualDetails, sanitizeCanvasUsed, sanitizeConcept, sanitizeFixedCopy, UsedPosterConcept, clampDetailCount, cutDetailDesc, MAX_DETAIL_CELLS } from '../services/posterTemplate/posterConcept';
import { circleCropRect, cropDetail, isArmTarget, locateDetails, matchDetailPhotos, refineDetails } from '../services/posterTemplate/detailCrop';
import { buildCatalogSheet, catalogTablesOf, COFFEE_TABLE_SERIES_LABEL, findCatalogTable, isCoffeeTableSeries, loadCatalogTableImage } from '../services/posterTemplate/coffeeTableCatalog';
import { composeTemplateA, detailImageRects, templateADetailAspect, TEMPLATE_A_HERO_RATIO } from '../services/posterTemplate/templateA';
import { composeSingleChairPoster, SINGLE_CHAIR_MAIN_ASPECT, SINGLE_CHAIR_SECOND_ASPECT } from '../services/posterTemplate/singleChairPoster';
import {
  buildPosterFilmPrompt,
  heroFromEditedPoster,
  isNormBox,
  POSTER_FILM_DURATION,
  POSTER_FILM_MODEL_KEY,
  POSTER_FILM_RESOLUTION,
  preparePosterFilmReferences
} from '../services/posterTemplate/posterFilm';
import { buildFabricPillowPrompt, FABRIC_SOFA_PROMPT, generateFabricConcept, sanitizeFabricConcept } from '../services/posterTemplate/fabricConcept';
import { generateTextileConcept, sanitizeTextileConcept } from '../services/posterTemplate/textileConcept';
import { composeTextilePoster, deriveBackground, resolveTextileLayout, TEXTILE_MAX_SWATCHES, textileLayoutOf, textileMoodAspectFor } from '../services/posterTemplate/textilePoster';
import { copyFromImage } from '../services/posterTemplate/copyFromImage';
import { detectProductState } from '../services/posterTemplate/productState';
import { posterJobMiddleware, posterJobPollHandler } from '../services/posterTemplate/posterJobs';
import {
  centerSquare,
  composeFabricPoster,
  cutoutWhiteBackground,
  cutoutWhiteBackgroundWithBox,
  DETAIL_CIRCLE_BG,
  FabricLayoutId,
  farSideOfSofa,
  onDetailBackground,
  flattenSwatch,
  flattestSquare,
  moodAspectFor,
  moodIndexesFor
} from '../services/posterTemplate/fabricPoster';

/**
 * 模板海报（原型）：概念 → 主场景底图 → 细节裁切 + 真实字体排版。
 * 三步分开调用，前端可以逐步显示进度，也可以只换文案重新排版而不重新出图。
 *
 *   POST /api/poster-templates/concept           生成命名、场景、细节三格与文案
 *   POST /api/poster-templates/template-a/hero   按概念出主场景底图（只画场景，留出标题位）
 *   POST /api/poster-templates/template-a/compose 定位细节部位、裁切、排版合成
 */
const router = Router();
router.use(optionalAuthenticateToken as any);
// 带 X-Poster-Job: 1 的请求改走后台任务（先回 jobId，前端长轮询），不受云端单次请求 300 秒上限影响
router.get('/jobs/:id', ((req: AuthenticatedRequest, res: Response) => posterJobPollHandler(userIdOf)(req as any, res)) as any);
router.use(((req: AuthenticatedRequest, res: Response, next: any) => posterJobMiddleware(userIdOf)(req as any, res, next)) as any);

const DEFAULT_HERO_MODEL = 'gpt-image-2.6-flare-c';

/** 主场景生图断连时的备用模型：2.6 系列换 2.5（前者常超过上游约 60 秒上限，后者一般 30 秒内出图） */
export function heroFallbackModel(model: string): string | undefined {
  const bare = model.replace(/^openai\//, '');
  if (/^gpt-image-/.test(bare)) return 'gemini-nano-banana-2.1-preview';
  return undefined;
}

/** 上游断连 / 超时（可换模型重试），区别于余额不足、内容审核这类换模型也没用的错误 */
export function isUpstreamDrop(err: any): boolean {
  return /UND_ERR_SOCKET|fetch failed|socket hang up|ECONNRESET|connection dropped|timed? ?out|aborted|upstream_unavailable|502|504/i.test(String(err?.message || err));
}

function userIdOf(req: AuthenticatedRequest): string {
  return req.user?.id || (req.headers['x-user-uuid'] as string) || 'system';
}

/** 服务端会去读这些图：只接受 data URL、本服务画布资产、本项目 Supabase 公开桶，防止被用来探测内网 */
export function isAllowedImageSource(input: unknown): input is string {
  if (typeof input !== 'string') return false;
  const u = input.trim();
  if (/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(u)) return true;
  if (u.length > 2000) return false;
  if (u.startsWith('/api/canvases/assets/') && !u.includes('..')) return true;
  try {
    const storageHost = new URL(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').host;
    const parsed = new URL(u);
    return parsed.protocol === 'https:' && Boolean(storageHost) && parsed.host === storageHost && parsed.pathname.startsWith('/storage/v1/object/public/');
  } catch {
    return false;
  }
}

/** 用户随消息附的图（最多 4 张）：按需缩放成 JPEG；读不了的跳过但保留位置，序号和概念里的 photo 对得上 */
const MAX_ATTACHMENTS = 10; // 细节图窗口最多 6 张 + 对话附图最多 4 张
async function loadAttachments(input: unknown, maxEdge: number, quality: number): Promise<Array<Buffer | null>> {
  const list = Array.isArray(input) ? input.filter(x => typeof x === 'string' && x).slice(0, MAX_ATTACHMENTS) : [];
  return Promise.all(
    list.map(async (src, i) => {
      try {
        const buf = await loadImage(src, `附图${i + 1}`);
        return await sharp(buf, { failOn: 'none' }).rotate().resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality, chromaSubsampling: '4:4:4' }).toBuffer();
      } catch (err: any) {
        console.warn(`[PosterTemplate] 附图${i + 1} 读取失败，跳过:`, err?.message || err);
        return null;
      }
    })
  );
}

async function loadImage(input: unknown, label: string): Promise<Buffer> {
  if (!isAllowedImageSource(input)) {
    const err: any = new Error(`${label}地址无效或不在允许范围内`);
    err.statusCode = 400;
    throw err;
  }
  const { buffer } = await VideoSourceImageResolver.loadImageBuffer(input);
  return buffer;
}

function sendError(res: Response, err: any, fallback: string) {
  const status = err?.statusCode || 500;
  console.warn(`[PosterTemplateRoutes] ${fallback}:`, err?.message || err);
  res.status(status).json({ success: false, error: { message: err?.message || fallback } });
}

/**
 * 海报文案反推：产品节点标题框里写的特点 + 产品图（或细节实拍）→ 标题 / 正文。只调文本模型，不出图。
 * kind=main 返回 {name, subtitle, inspiration}；kind=detail 返回 {title, desc}。
 */
router.post('/copy-from-image', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { image, hints, kind, hasDetailPhoto, detailCount, siblings } = req.body || {};
    const buf = await loadImage(image, kind === 'detail' && hasDetailPhoto ? '细节图' : '产品图');
    const r = await copyFromImage({
      kind: kind === 'detail' ? 'detail' : 'main',
      image: buf,
      siblings: Array.isArray(siblings) ? siblings.filter((x: unknown) => typeof x === 'string').slice(0, 6) : [],
      hints: typeof hints === 'string' ? hints : '',
      hasDetailPhoto: Boolean(hasDetailPhoto),
      detailCount: Number(detailCount) || 3,
      userId: userIdOf(req)
    });
    res.json({ success: true, ...r });
  } catch (err: any) {
    sendError(res, err, '文案反推失败');
  }
});

router.post('/concept', async (req: AuthenticatedRequest, res: Response) => {
  const startedAt = Date.now();
  try {
    const { productImage, referenceImage, dna, hint, planContext, used } = req.body || {};
    // 同一产品已出过的海报（只取需要的字段，最多 12 条）
    const usedConcepts: UsedPosterConcept[] = Array.isArray(used)
      ? used
          .filter((u: any) => u && typeof u.name === 'string' && u.name.trim())
          .slice(-12)
          .map((u: any) => ({
            name: String(u.name).slice(0, 8),
            idea: typeof u.idea === 'string' ? u.idea.slice(0, 80) : undefined,
            sceneDirection: typeof u.sceneDirection === 'string' ? u.sceneDirection.slice(0, 40) : undefined,
            tableStyle: typeof u.tableStyle === 'string' ? u.tableStyle.slice(0, 40) : undefined,
            angle: typeof u.angle === 'string' ? u.angle.slice(0, 40) : undefined,
            sellingPoint: typeof u.sellingPoint === 'string' ? u.sellingPoint.slice(0, 60) : undefined,
            keyElements: Array.isArray(u.keyElements)
              ? u.keyElements.filter((x: any) => typeof x === 'string').slice(0, 5).map((x: string) => x.slice(0, 16))
              : undefined
          }))
      : [];
    let product: { data: string; mimeType: string } | undefined;
    if (productImage) {
      const buf = await loadImage(productImage, '产品图');
      const small = await sharp(buf, { failOn: 'none' }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      product = { data: small.toString('base64'), mimeType: 'image/jpeg' };
    }
    // 参考海报 / 参考图：构思时按它的场景与氛围来（版式仍是 4/3 固定版式）
    let reference: { data: string; mimeType: string } | undefined;
    if (referenceImage) {
      const buf = await loadImage(referenceImage, '参考图');
      const small = await sharp(buf, { failOn: 'none' }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      reference = { data: small.toString('base64'), mimeType: 'image/jpeg' };
    }
    // 产品节点选了茶几配套系列（贵族 / 绅士 / 美居）：把这个系列的真实茶几拼成目录图，让模型按沙发款式挑一款
    // 背景偏向选了室内高 / 中 / 低、节点又没选茶几系列：默认用这档对应的系列（贵族 / 绅士 / 美居）
    const tableSeries = req.body?.tableSeries || (isLivingTier(req.body?.scenePreference) && !req.body?.forceDual ? LIVING_TIER_TABLE_SERIES[req.body.scenePreference as LivingTier] : undefined);
    const tableCatalog = isCoffeeTableSeries(tableSeries) && catalogTablesOf(tableSeries).length
      ? { series: tableSeries, items: catalogTablesOf(tableSeries), sheet: { data: (await buildCatalogSheet(tableSeries)).toString('base64'), mimeType: 'image/jpeg' } }
      : undefined;
    const concept = await generatePosterConcept(
      {
        startedAt,
        dna,
        tableCatalog,
        productImage: product,
        referenceImage: reference,
        attachments: (await loadAttachments(req.body?.attachments, 1280, 85)).map(b => ({ data: b ? b.toString('base64') : '', mimeType: 'image/jpeg' })),
        hint: typeof hint === 'string' ? hint.slice(0, 1500) : undefined,
        planContext: typeof planContext === 'string' ? planContext.slice(0, 1500) : undefined,
        used: usedConcepts,
        canvasUsed: sanitizeCanvasUsed(req.body?.canvasUsed),
        ...(isScenePreference(req.body?.scenePreference) ? { scenePreference: req.body.scenePreference } : {}),
        detailCount: clampDetailCount(req.body?.detailCount),
        detailPhotoCount: Math.max(0, Math.min(MAX_DETAIL_CELLS, Math.round(Number(req.body?.detailPhotoCount) || 0))),
        // 产品节点里录入的标题 / 正文：原样上海报，没录入的才由模型写
        fixedCopy: sanitizeFixedCopy(req.body?.fixedCopy),
        // 产品节点 / 对话里点了“单椅功能海报”：固定走双场景版式（secondProduct=0 时让模型从附图里认第二张整图）
        ...(req.body?.forceDual ? { forceDual: { secondProduct: Math.max(0, Math.min(12, Math.round(Number(req.body.forceDual.secondProduct) || 0))) } } : {})
      },
      userIdOf(req)
    );
    const table = findCatalogTable(concept.tableStyle);
    res.json({
      success: true,
      concept,
      ...(table ? { table: { id: table.id, name: table.name, series: table.series, seriesLabel: COFFEE_TABLE_SERIES_LABEL[table.series] } } : {})
    });
  } catch (err: any) {
    sendError(res, err, '生成海报概念失败');
  }
});

router.post('/template-a/hero', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { concept: rawConcept, productImage, referenceImage, dna, model, resolution, attachments } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeConcept(rawConcept);
    // 用户附图按概念里判断的用途分：场景参考 / 产品细节实拍（帮生图还原造型与面料）
    // 生图通道整次请求约 60 秒就被上游断开（含上传）：参考图只给小图（长边 1024），
    // 实拍最多 2 张、场景参考最多 1 张；细节格排版时另用原图裁切，不受影响
    const attachmentBufs = await loadAttachments(attachments, 1024, 85);
    const roles = concept.attachmentRoles || [];
    const sceneAttachments = attachmentBufs.filter((b, i): b is Buffer => Boolean(b) && roles[i] === 'scene').slice(0, 1);
    const detailAttachments = attachmentBufs.filter((b, i): b is Buffer => Boolean(b) && (roles[i] === 'detail' || roles[i] === 'product')).slice(0, 2);
    const product = await loadImage(productImage, '产品图');
    const productJpeg = await sharp(product, { failOn: 'none' }).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    // 产品图的拍摄角度和打开的部件（扶手翻板、杯托、脚托……）单独看一遍，和下面读图并行；失败就按原提示词
    const productStateTask = detectProductState(productJpeg, userIdOf(req));
    // 参考图作为第二张图交给生图模型，只参考场景、光线、配色与氛围
    let referenceJpeg: Buffer | undefined;
    if (referenceImage) {
      const ref = await loadImage(referenceImage, '参考图');
      referenceJpeg = await sharp(ref, { failOn: 'none' }).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    }
    // 构思时从配套系列里挑中的真实茶几：作为第二件产品交给生图模型还原（素材图本身很小，原样转 JPEG 即可）
    const catalogTable = findCatalogTable(concept.tableStyle);
    let tableJpeg: Buffer | undefined;
    if (catalogTable) {
      try {
        tableJpeg = await sharp(await loadCatalogTableImage(catalogTable), { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
      } catch (err: any) {
        console.warn(`[PosterTemplate] 茶几素材「${catalogTable.name}」读取失败，按文字描述出图:`, err?.message || err);
      }
    }
    const productState = await productStateTask;
    if (productState) console.log(`[PosterTemplate] 产品图状态「${concept.name}」：${productState.angle}${productState.openParts.length ? '；打开：' + productState.openParts.join('；') : ''}；${productState.facing || '?'} ${productState.seats || '?'} 座，脚托 ${productState.openSeats?.join('、') || '无'}`);
    const prompt = buildTemplateAHeroPrompt(concept, dna, {
      hasReference: Boolean(referenceJpeg) || sceneAttachments.length > 0,
      detailPhotos: detailAttachments.length,
      productState
    });
    const requestedModel = typeof model === 'string' && model.trim() ? model.trim() : DEFAULT_HERO_MODEL;
    const heroRequest = (m: string) => requestGatewayImage({
      prompt,
      
      images: [
        { data: `data:image/jpeg;base64,${productJpeg.toString('base64')}`, mimeType: 'image/jpeg', role: 'primary_product' },
        ...(tableJpeg ? [{ data: `data:image/jpeg;base64,${tableJpeg.toString('base64')}`, mimeType: 'image/jpeg', role: 'secondary_product' }] : []),
        ...(referenceJpeg ? [{ data: `data:image/jpeg;base64,${referenceJpeg.toString('base64')}`, mimeType: 'image/jpeg', role: 'scene_reference' }] : []),
        ...sceneAttachments.map(b => ({ data: `data:image/jpeg;base64,${b.toString('base64')}`, mimeType: 'image/jpeg', role: 'scene_reference' })),
        ...detailAttachments.map(b => ({ data: `data:image/jpeg;base64,${b.toString('base64')}`, mimeType: 'image/jpeg', role: 'material_reference' }))
      ],
      aspectRatio: '16:9',
      resolution: resolution === '1K' || resolution === '4K' ? resolution : '2K',
      userId: userIdOf(req),
      deptId: req.headers['x-dept-id'] as string | undefined,
      timeoutMs: 300000, model: m });
    let usedModel = requestedModel;
    let fallbackFrom: string | undefined;
    let image: Buffer;
    try {
      image = await heroRequest(usedModel);
    } catch (err: any) {
      // 上游约 60 秒断连 / 超时：换备用模型重试一次（断开那次上游可能已计费，所以只重试一次）
      const fallback = heroFallbackModel(requestedModel);
      if (!fallback || !isUpstreamDrop(err)) throw err;
      console.warn(`[PosterTemplate] ${requestedModel} 生成主场景断连（${err?.message || err}），改用 ${fallback} 重试一次`);
      fallbackFrom = requestedModel;
      usedModel = fallback;
      image = await heroRequest(fallback);
    }
    // 主场景底图用高质量 JPEG 传输（PNG 约 3.7MB → JPEG 约 0.5MB）：浏览器下载、上传存储、排版时再下载，三趟都省
    const jpg = await sharp(image, { failOn: 'none' }).rotate().jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();
    const meta = await sharp(jpg).metadata();
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${jpg.toString('base64')}`,
      width: meta.width,
      height: meta.height,
      model: usedModel,
      fallbackFrom,
      prompt
    });
  } catch (err: any) {
    sendError(res, err, '生成主场景底图失败');
  }
});

router.post('/template-a/compose', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { heroImage, concept: rawConcept, outputScale, attachments } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeConcept(rawConcept);
    const hero = await loadImage(heroImage, '主场景底图');
    const attachmentBufs = await loadAttachments(attachments, 2048, 92);

    // 同一次视觉调用里顺带框出产品整体，排版时标题避开它
    const PRODUCT_KEY = '__product';
    const EFFECT_KEY = '__effect_';
    const { details: allLocated, warnings } = await locateDetails(
      hero,
      [
        ...concept.details.map(d => ({ key: d.key, locate: d.locate })),
        { key: PRODUCT_KEY, locate: '画面中的主角沙发整体（从靠背顶部到沙发脚、从一侧扶手外沿到另一侧扶手外沿）' },
        ...(concept.functionEffects || []).map((e, i) => ({ key: `${EFFECT_KEY}${i}`, locate: `画面中主角沙发的${e.locate}` }))
      ],
      userIdOf(req)
    );
    const productLocated = allLocated.find(d => d.key === PRODUCT_KEY);
    const located = allLocated.filter(d => d.key !== PRODUCT_KEY && !d.key.startsWith(EFFECT_KEY));
    // 功能标注的部位只认视觉模型真实框出来的（兜底的默认框会把符号画到错地方）
    const effects = (concept.functionEffects || [])
      .map((e, i) => {
        const d = allLocated.find(x => x.key === `${EFFECT_KEY}${i}`);
        return d?.source === 'vision' ? { kind: e.kind, label: e.label, desc: e.desc, box: d.box } : null;
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e));
    const crops = await Promise.all(
      located.map(async (d, i) => {
        // 用户补拍了这个部位：细节格直接用实拍（在实拍里框出部位再裁，框不出就整张居中裁），比从生成图里裁更真实
        const spec = concept.details[i];
        const role = spec?.photo ? (concept.attachmentRoles || [])[spec.photo - 1] : undefined;
        const photo = spec?.photo && role !== 'scene' && role !== 'ignore' ? attachmentBufs[spec.photo - 1] : null;
        if (photo) {
          try {
            const { details } = await locateDetails(photo, [{ key: spec.key, locate: spec.locate }], userIdOf(req));
            // 实拍里找不到这个部位（附图对错了格），宁可从主图裁，也不放一张对不上的图
            // 实拍本身就是特写：不限制框的大小，整个部位都放进来
            if (details[0]?.source === 'vision') {
              return await cropDetail(photo, details[0].box, templateADetailAspect(concept.details.length), { maxBoxWidthRatio: 1, maxBoxHeightRatio: 1, minWidthRatio: 0.3 });
            }
            console.warn(`[PosterTemplate] 附图${spec.photo} 里没找到「${spec.title}」，改从主图裁`);
          } catch (err: any) {
            console.warn(`[PosterTemplate] 附图${spec.photo} 做细节格失败，改从主图裁:`, err?.message || err);
          }
        }
        return cropDetail(hero, d.box, templateADetailAspect(concept.details.length));
      })
    );
    const result = await composeTemplateA({
      hero,
      outputScale: Number(outputScale) === 2 ? 2 : 1,
      title: { name: concept.name, subtitle: concept.subtitle, inspiration: concept.inspiration },
      titleSide: concept.titleSide,
      accentColor: concept.accentColor,
      stripColor: concept.stripColor,
      details: concept.details.map((d, i) => ({ image: crops[i], title: d.title, desc: d.desc })),
      productBox: productLocated?.source === 'vision' ? productLocated.box : undefined,
      effects
    });
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${result.buffer.toString('base64')}`,
      width: result.width,
      height: result.height,
      layout: result.layout,
      details: located,
      productBox: productLocated?.source === 'vision' ? productLocated.box : null,
      warnings: warnings.filter(w => !w.includes('主角沙发'))
    });
  } catch (err: any) {
    sendError(res, err, '模板排版合成失败');
  }
});

/**
 * 调整画面后重新排版（不出图、不扣点）：“调整画面”只改无字主场景，改完用原来的标题文案、字体、位置重新排版，
 * 底部细节栏从现有海报原样贴回。以前改图把带字的整张海报交给模型，标题和小字会被重画走样（12-14「潮憩」）。
 *   body: heroImage 改过的主场景；posterImage 现有海报（取底部细节栏）；concept 海报构思
 */
router.post('/template-a/rehero', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { heroImage, posterImage, concept: rawConcept, productBox: storedProductBox } = req.body || {};
    if (!rawConcept || !heroImage || !posterImage) return res.status(400).json({ success: false, error: { message: '缺少主场景、海报或构思' } });
    const concept = sanitizeConcept(rawConcept);
    const [hero, posterRaw] = await Promise.all([loadImage(heroImage, '主场景底图'), loadImage(posterImage, '海报')]);
    const pm = await sharp(posterRaw, { failOn: 'none' }).metadata();
    const scale: 1 | 2 = (pm.width || 2048) >= 3000 ? 2 : 1;
    // 细节图：按 2048×1536 的格子位置从现有海报原样取回（排版时细节栏会被整条旧细节栏盖回去，这里只是占位）
    const poster2k = await sharp(posterRaw, { failOn: 'none' }).rotate().resize(2048, 1536, { fit: 'fill' }).jpeg({ quality: 95 }).toBuffer();
    const rects = detailImageRects(concept.details.length);
    const crops = await Promise.all(concept.details.map((_, k) => (rects[k] ? sharp(poster2k).extract(rects[k]!).png().toBuffer() : poster2k)));

    // 标题避让沙发：调整画面不挪沙发，优先用原海报存下的沙发框（排版和原海报一致）；老海报没存才重新框。
    // 功能标注位置按新主场景重新框（视觉模型，不出图）
    const PRODUCT_KEY = '__product';
    const EFFECT_KEY = '__effect_';
    const b = storedProductBox;
    const keptBox = b && [b.left, b.top, b.width, b.height].every((v: any) => Number.isFinite(v)) ? { left: b.left, top: b.top, width: b.width, height: b.height } : null;
    let allLocated: Array<{ key: string; box: any; source?: string }> = keptBox ? [{ key: PRODUCT_KEY, box: keptBox, source: 'vision' }] : [];
    const toLocate = [
      ...(keptBox ? [] : [{ key: PRODUCT_KEY, locate: '画面中的主角沙发整体（从靠背顶部到沙发脚、从一侧扶手外沿到另一侧扶手外沿）' }]),
      ...(concept.functionEffects || []).map((e, i) => ({ key: `${EFFECT_KEY}${i}`, locate: `画面中主角沙发的${e.locate}` }))
    ];
    try {
      if (toLocate.length) allLocated = [...allLocated, ...(await locateDetails(hero, toLocate, userIdOf(req))).details];
    } catch (err: any) {
      console.warn('[PosterTemplate] 重新排版定位沙发失败，标题按默认位置:', err?.message || err);
    }
    const productLocated = allLocated.find(d => d.key === PRODUCT_KEY);
    const effects = (concept.functionEffects || [])
      .map((e, i) => {
        const d = allLocated.find(x => x.key === `${EFFECT_KEY}${i}`);
        return d?.source === 'vision' ? { kind: e.kind, label: e.label, desc: e.desc, box: d.box } : null;
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e));
    const composed = await composeTemplateA({
      hero,
      outputScale: scale,
      title: { name: concept.name, subtitle: concept.subtitle, inspiration: concept.inspiration },
      titleSide: concept.titleSide,
      accentColor: concept.accentColor,
      stripColor: concept.stripColor,
      details: concept.details.map((d, i) => ({ image: crops[i], title: d.title, desc: d.desc })),
      productBox: productLocated?.source === 'vision' ? productLocated.box : undefined,
      effects
    });
    // 底部细节栏整条从现有海报贴回：细节图、小字和用户之前改过的格子都不动
    const heroTop = Math.round(composed.height * TEMPLATE_A_HERO_RATIO);
    const strip = await sharp(posterRaw, { failOn: 'none' })
      .rotate()
      .resize(composed.width, composed.height, { fit: 'fill' })
      .extract({ left: 0, top: heroTop, width: composed.width, height: composed.height - heroTop })
      .toBuffer();
    const out = await sharp(composed.buffer).composite([{ input: strip, left: 0, top: heroTop }]).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer();
    res.json({ success: true, imageDataUrl: `data:image/jpeg;base64,${out.toString('base64')}`, width: composed.width, height: composed.height, layout: composed.layout });
  } catch (err: any) {
    sendError(res, err, '调整画面后重新排版失败');
  }
});

/**
 * 只换底部三格细节（不重新生图、不扣点）：保留海报上方画面（含改过的人物、文字），
 * 用用户上传的实拍重做指定格子，没换的格子照原样从主场景裁，再把新的细节栏贴回海报底部。
 *   body: posterImage 现有海报；heroImage 原主场景（没有就用海报上半部分代替，只取细节栏所以不影响）；
 *         concept 海报构思；details 原定位框；photos[{url, slot?}] 实拍（slot 从 1 起，不填自动对应）；
 *         texts[{slot, title?, desc?}] 同时改的格子文案
 */
router.post('/template-a/swap-details', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { posterImage, heroImage, concept: rawConcept, details: storedDetails, photos: rawPhotos, texts } = req.body || {};
    if (!rawConcept || !posterImage) return res.status(400).json({ success: false, error: { message: '缺少海报或构思' } });
    const concept = sanitizeConcept(rawConcept);
    const { width: W, height: H } = { width: 2048, height: 1536 };
    // 现有海报统一到 2048×1536（改图模型出的图尺寸可能略有不同）
    const poster = await sharp(await loadImage(posterImage, '海报'), { failOn: 'none' }).rotate().resize(W, H, { fit: 'fill' }).jpeg({ quality: 95 }).toBuffer();
    const heroTop = Math.round(H * TEMPLATE_A_HERO_RATIO);
    const hero = heroImage
      ? await loadImage(heroImage, '主场景底图')
      : await sharp(poster).extract({ left: 0, top: 0, width: W, height: heroTop }).toBuffer();

    for (const t of Array.isArray(texts) ? texts : []) {
      const d = concept.details[Number(t?.slot) - 1];
      if (!d) continue;
      if (typeof t.title === 'string' && t.title.trim()) d.title = t.title.trim().slice(0, 8);
      // 细节正文现在是一两句完整的话（≤40 字）：超长在句末断开，不切半句
      if (typeof t.desc === 'string') d.desc = t.desc.trim() ? cutDetailDesc(t.desc, 40) : '';
    }

    const list: Array<{ url: string; slot?: number }> = (Array.isArray(rawPhotos) ? rawPhotos : [])
      .filter((p: any) => p && typeof p.url === 'string' && p.url)
      .slice(0, 6);
    const bufs = await loadAttachments(list.map(p => p.url), 1600, 92);
    // 格子 → 实拍：用户指定了第几格就按指定；否则让视觉模型按部位自动对应，对应不上的按上传顺序补
    const photoForSlot: Array<Buffer | null> = concept.details.map(() => null);
    const free: number[] = [];
    list.forEach((p, i) => {
      const slot = Number(p.slot);
      if (bufs[i] && slot >= 1 && slot <= concept.details.length && !photoForSlot[slot - 1]) photoForSlot[slot - 1] = bufs[i]!;
      else if (bufs[i]) free.push(i);
    });
    if (free.length) {
      const targets = concept.details.map((d, k) => ({ key: String(k), label: `${d.title}（${d.locate}）` })).filter((_, k) => !photoForSlot[k]);
      let matched: Record<string, number> = {};
      try {
        matched = await matchDetailPhotos(free.map(i => bufs[i]!), targets, userIdOf(req));
      } catch (err: any) {
        console.warn('[PosterTemplate] 细节实拍自动对应失败，按上传顺序:', err?.message || err);
      }
      const used = new Set<number>();
      for (const t of targets) {
        const idx = matched[t.key];
        if (Number.isInteger(idx) && idx >= 0 && idx < free.length && !used.has(idx)) {
          photoForSlot[Number(t.key)] = bufs[free[idx]]!;
          used.add(idx);
        }
      }
      const rest = free.filter((_, j) => !used.has(j));
      for (let k = 0; k < photoForSlot.length && rest.length; k++) if (!photoForSlot[k]) photoForSlot[k] = bufs[rest.shift()!]!;
    }

    // 没换实拍的格子：从现有海报上原样取回那一格的细节图（用户看到的就是它，可能是当初的细节实拍）。
    // 以前从主场景按定位框重裁，只改文案时细节图也跟着变了（2026-12-06「听竹」改第 3 格描述，头枕特写变成了人物）
    const rects = detailImageRects(concept.details.length);
    const keepFromPoster = async (k: number): Promise<Buffer | null> => {
      const r = rects[k];
      if (!r) return null;
      try {
        return await sharp(poster).extract(r).png().toBuffer();
      } catch {
        return null;
      }
    };
    const kept = await Promise.all(concept.details.map((_, k) => (photoForSlot[k] ? null : keepFromPoster(k))));

    const boxes: any[] = Array.isArray(storedDetails) ? storedDetails : [];
    const needHeroLocate = concept.details.some((_, k) => !photoForSlot[k] && !kept[k] && !boxes[k]?.box);
    const located = needHeroLocate
      ? (await locateDetails(hero, concept.details.map(d => ({ key: d.key, locate: d.locate })), userIdOf(req))).details
      : [];
    const replaced: number[] = [];
    const crops = await Promise.all(
      concept.details.map(async (d, k) => {
        const photo = photoForSlot[k];
        if (photo) {
          replaced.push(k + 1);
          try {
            const { details } = await locateDetails(photo, [{ key: d.key, locate: d.locate }], userIdOf(req));
            if (details[0]?.source === 'vision') {
              return await cropDetail(photo, details[0].box, templateADetailAspect(concept.details.length), { maxBoxWidthRatio: 1, maxBoxHeightRatio: 1, minWidthRatio: 0.3 });
            }
          } catch (err: any) {
            console.warn(`[PosterTemplate] 第${k + 1}格实拍定位失败，整张居中裁:`, err?.message || err);
          }
          // 用户明确要用这张实拍：框不出部位也用它（整张居中裁），不退回主图
          return cropDetail(photo, { left: 0, top: 0, width: 1, height: 1 }, templateADetailAspect(concept.details.length), { maxBoxWidthRatio: 1, maxBoxHeightRatio: 1, minWidthRatio: 1 });
        }
        if (kept[k]) return kept[k]!;
        const box = boxes[k]?.box || located[k]?.box;
        return cropDetail(hero, box, templateADetailAspect(concept.details.length));
      })
    );
    const composed = await composeTemplateA({
      hero,
      outputScale: 1,
      title: { name: concept.name, subtitle: concept.subtitle, inspiration: concept.inspiration },
      titleSide: concept.titleSide,
      accentColor: concept.accentColor,
      stripColor: concept.stripColor,
      details: concept.details.map((d, i) => ({ image: crops[i], title: d.title, desc: d.desc }))
    });
    const strip = await sharp(composed.buffer).extract({ left: 0, top: heroTop, width: W, height: H - heroTop }).toBuffer();
    const out = await sharp(poster).composite([{ input: strip, left: 0, top: heroTop }]).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toBuffer();
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${out.toString('base64')}`,
      width: W,
      height: H,
      replacedSlots: replaced.sort(),
      details: concept.details.map(d => ({ title: d.title, desc: d.desc }))
    });
  } catch (err: any) {
    sendError(res, err, '替换细节格失败');
  }
});

/* ───────── 模板 D：单椅双场景功能海报（版式见 singleChairPoster.ts） ─────────
 * 构思仍走 /concept（concept.layout === 'dual'、concept.secondProduct 指向第二张整图）。
 *   POST /template-d/hero     shot=main：产品图出竖幅主场景；shot=second：第二张整图 + 主场景做场景参考出横幅（各扣一张图的点数）
 *   POST /template-d/compose  两张画面定位椅子 / 细节 / 功能部位，圆形细节、功能符号与清单排版（不出图）
 */
router.post('/template-d/hero', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { concept: rawConcept, productImage, secondImage, mainHeroImage, dna, model, resolution, attachments } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const shot: 'main' | 'second' = req.body?.shot === 'second' ? 'second' : 'main';
    const concept = sanitizeConcept(rawConcept);
    const toJpeg = async (buf: Buffer, edge: number) =>
      sharp(buf, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).resize(edge, edge, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const img = (b: Buffer, role: string) => ({ data: `data:image/jpeg;base64,${b.toString('base64')}`, mimeType: 'image/jpeg', role });
    const images: Array<{ data: string; mimeType: string; role: string }> = [];
    let detailCount = 0;
    if (shot === 'main') {
      images.push(img(await toJpeg(await loadImage(productImage, '产品图'), 1536), 'primary_product'));
      // 细节实拍最多 2 张（第二张整图不算），帮生图还原面料与缝线；上游约 60 秒断连，图不宜多
      const bufs = await loadAttachments(attachments, 1024, 85);
      const roles = concept.attachmentRoles || [];
      const details = bufs.filter((b, i): b is Buffer => Boolean(b) && roles[i] === 'detail' && i + 1 !== concept.secondProduct).slice(0, 2);
      detailCount = details.length;
      images.push(...details.map(b => img(b, 'material_reference')));
    } else {
      images.push(img(await toJpeg(await loadImage(secondImage, '第二张产品图'), 1536), 'primary_product'));
      if (mainHeroImage) images.push(img(await toJpeg(await loadImage(mainHeroImage, '主场景'), 1024), 'scene_reference'));
      if (productImage) {
        images.push(img(await toJpeg(await loadImage(productImage, '产品图'), 1024), 'material_reference'));
        detailCount = 1;
      }
    }
    const prompt = buildSingleChairHeroPrompt(concept, shot, dna, { detailPhotos: detailCount });
    const requestedModel = typeof model === 'string' && model.trim() ? model.trim() : DEFAULT_HERO_MODEL;
    const request = (m: string) =>
      requestGatewayImage({
        prompt,
        images,
        aspectRatio: shot === 'main' ? SINGLE_CHAIR_MAIN_ASPECT : SINGLE_CHAIR_SECOND_ASPECT,
        resolution: resolution === '1K' || resolution === '4K' ? resolution : '2K',
        userId: userIdOf(req),
        deptId: req.headers['x-dept-id'] as string | undefined,
        timeoutMs: 300000,
        model: m
      });
    let usedModel = requestedModel;
    let fallbackFrom: string | undefined;
    let image: Buffer;
    try {
      image = await request(usedModel);
    } catch (err: any) {
      const fallback = heroFallbackModel(requestedModel);
      if (!fallback || !isUpstreamDrop(err)) throw err;
      console.warn(`[PosterTemplate] 单椅${shot === 'main' ? '主场景' : '第二张画面'} ${requestedModel} 断连（${err?.message || err}），改用 ${fallback} 重试一次`);
      fallbackFrom = requestedModel;
      usedModel = fallback;
      image = await request(fallback);
    }
    const jpg = await sharp(image, { failOn: 'none' }).rotate().jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();
    const meta = await sharp(jpg).metadata();
    res.json({ success: true, shot, imageDataUrl: `data:image/jpeg;base64,${jpg.toString('base64')}`, width: meta.width, height: meta.height, model: usedModel, fallbackFrom, prompt });
  } catch (err: any) {
    sendError(res, err, '生成单椅场景图失败');
  }
});

router.post('/template-d/compose', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { mainHeroImage, secondHeroImage, concept: rawConcept, outputScale, attachments } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeConcept(rawConcept);
    // 圆形细节位置固定（上靠背 / 中扶手 / 下座面），先按部位排好，后面定位、裁切、排版都按这个顺序
    concept.details = orderDualDetails(concept.details);
    const [heroMain, heroSecond] = await Promise.all([loadImage(mainHeroImage, '主场景'), loadImage(secondHeroImage, '第二张画面')]);
    const attachmentBufs = await loadAttachments(attachments, 2048, 92);
    const effects = concept.functionEffects || [];
    const PRODUCT_KEY = '__product';
    const EFFECT_KEY = '__effect_';
    // 第二张画面只标按摩和律动（有人坐着，加热热浪会压在人身上）
    const secondKinds = new Set(['massage', 'rhythm']);
    const [mainLoc, secondLoc] = await Promise.all([
      locateDetails(
        heroMain,
        [
          ...concept.details.map(d => ({ key: d.key, locate: d.locate })),
          { key: PRODUCT_KEY, locate: '画面中的单椅整体（从靠背顶部到底座、从一侧扶手外沿到另一侧扶手外沿）' },
          ...effects.map((e, i) => ({ key: `${EFFECT_KEY}${i}`, locate: `画面中单椅的${e.locate}` }))
        ],
        userIdOf(req)
      ),
      effects.some(e => secondKinds.has(e.kind))
        ? locateDetails(
            heroSecond,
            effects.map((e, i) => ({ key: `${EFFECT_KEY}${i}`, locate: e.kind === 'massage' ? '画面中单椅靠背上、人物肩膀以下背后露出的那块靠背区域' : `画面中单椅的${e.locate}` })).filter((_, i) => secondKinds.has(effects[i].kind)),
            userIdOf(req)
          )
        : Promise.resolve({ details: [] as any[], warnings: [] as string[] })
    ]);
    const visionBox = (list: any[], key: string) => {
      const d = list.find(x => x.key === key);
      return d?.source === 'vision' ? d.box : null;
    };
    const productBox = visionBox(mainLoc.details, PRODUCT_KEY);
    const mainEffects = effects
      .map((e, i) => ({ kind: e.kind, label: e.label, desc: e.desc, box: visionBox(mainLoc.details, `${EFFECT_KEY}${i}`) }))
      .filter((e): e is typeof e & { box: NonNullable<typeof e.box> } => Boolean(e.box));
    const secondEffects = effects
      .map((e, i) => ({ kind: e.kind, label: e.label, desc: e.desc, box: secondKinds.has(e.kind) ? visionBox(secondLoc.details, `${EFFECT_KEY}${i}`) : null }))
      .filter((e): e is typeof e & { box: NonNullable<typeof e.box> } => Boolean(e.box));

    // 圆形细节：有对应实拍就用实拍（框出部位按正方形裁），否则从主场景裁
    const squareCrop = async (image: Buffer, box: any) => {
      const meta = await sharp(image, { failOn: 'none' }).rotate().metadata();
      const w = meta.autoOrient?.width || meta.width || 0;
      const h = meta.autoOrient?.height || meta.height || 0;
      return sharp(image, { failOn: 'none' }).rotate().extract(circleCropRect(box, w, h, 0.02)).png().toBuffer();
    };
    const located = concept.details.map(d => mainLoc.details.find(x => x.key === d.key));
    const crops = await Promise.all(
      concept.details.slice(0, 3).map(async (spec, i) => {
        const role = spec.photo ? (concept.attachmentRoles || [])[spec.photo - 1] : undefined;
        const photo = spec.photo && spec.photo !== concept.secondProduct && role !== 'scene' && role !== 'ignore' ? attachmentBufs[spec.photo - 1] : null;
        if (photo) {
          try {
            const { details } = await locateDetails(photo, [{ key: spec.key, locate: spec.locate }], userIdOf(req));
            if (details[0]?.source === 'vision') return await squareCrop(photo, details[0].box);
            // 实拍框不出部位：整张居中取正方形（实拍本身就是这个部位的特写）
            return await squareCrop(photo, { left: 0.1, top: 0.1, width: 0.8, height: 0.8 });
          } catch (err: any) {
            console.warn(`[PosterTemplate] 单椅细节附图${spec.photo} 裁切失败，改从主场景裁:`, err?.message || err);
          }
        }
        const box = located[i]?.box || { left: 0.3, top: 0.4, width: 0.4, height: 0.3 };
        return squareCrop(heroMain, box);
      })
    );
    const result = await composeSingleChairPoster({
      heroMain,
      heroSecond,
      outputScale: Number(outputScale) === 2 ? 2 : 1,
      title: { name: concept.name, subtitle: concept.subtitle },
      accentColor: concept.accentColor,
      productBox: productBox || undefined,
      mainEffects,
      secondEffects,
      details: concept.details.slice(0, 3).map((d, i) => ({ image: crops[i], title: d.title, desc: d.desc })),
      functions: effects.map(e => ({ kind: e.kind, label: e.label, desc: e.desc }))
    });
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${result.buffer.toString('base64')}`,
      width: result.width,
      height: result.height,
      layout: result.layout,
      details: located.filter(Boolean),
      productBox,
      warnings: [...mainLoc.warnings, ...secondLoc.warnings].filter(w => !w.includes('单椅整体') && !w.includes('靠背区域'))
    });
  } catch (err: any) {
    sendError(res, err, '单椅双场景海报排版失败');
  }
});

/* ───────── 模板 B：沙发面料海报（版式见 fabricPoster.ts，参考图 1、2） ─────────
 *   POST /fabric/concept  看沙发图，给出皮革色、抱枕图案、4 条氛围照描述（失败回退默认方案）
 *   POST /fabric/sofa     沙发改成纯白底（出图，耗点数）
 *   POST /fabric/pillow   生成一对同色系抱枕（出图，耗点数）
 *   POST /fabric/mood     生成第 shotIndex 张氛围照（出图，耗点数）
 *   POST /fabric/compose  抠图、定位细节、取色卡、排版合成
 */
const FABRIC_LAYOUT_IDS: FabricLayoutId[] = ['collage4', 'hero3'];
function layoutOf(value: unknown): FabricLayoutId {
  return FABRIC_LAYOUT_IDS.includes(value as FabricLayoutId) ? (value as FabricLayoutId) : 'collage4';
}

async function fabricImage(
  req: AuthenticatedRequest,
  opts: { prompt: string; aspectRatio: string; model?: unknown; resolution?: unknown; images?: Buffer[] }
) {
  const model = typeof opts.model === 'string' && opts.model.trim() ? opts.model.trim() : DEFAULT_HERO_MODEL;
  const image = await requestGatewayImage({
    prompt: opts.prompt,
    model,
    images: (opts.images || []).map(b => ({ data: `data:image/jpeg;base64,${b.toString('base64')}`, mimeType: 'image/jpeg', role: 'primary_product' })),
    aspectRatio: opts.aspectRatio,
    resolution: opts.resolution === '1K' || opts.resolution === '4K' ? (opts.resolution as string) : '2K',
    userId: userIdOf(req),
    deptId: req.headers['x-dept-id'] as string | undefined,
    timeoutMs: 300000
  });
  // 高质量 JPEG（不做色度抽样，白底抠图边缘不受影响）：PNG 一张 6–9MB，上传、回传、排版读入都慢；JPEG 约小 5–10 倍
  const jpg = await sharp(image, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 92, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
  const meta = await sharp(jpg).metadata();
  return { imageDataUrl: `data:image/jpeg;base64,${jpg.toString('base64')}`, width: meta.width, height: meta.height, model };
}

/**
 * POST /api/poster-templates/template-a/film-refs
 * 模板 A 海报 → 成片的参考图与提示词：主场景原图（不带字）+ 细节格高清裁切，上传成公网直链。
 * 不出视频、不扣点；前端拿结果走 /api/gateway/video/generations（referenceMode=multi_reference）提交。
 *   body: { heroImageUrl, details: [{ box, title }], productName?, person?, editedPosterUrl?, titleSide?, scrim? }
 *   editedPosterUrl：改过的海报（局部重绘 / 改画面 / 改字）当前那张图；给了就用它重建主场景，改图加的人物、道具才进得了成片
 *   person 取海报概念的 concept.person：空串表示海报没有人物，成片里也不安排人物镜头
 */
router.post('/template-a/film-refs', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { heroImageUrl, details, productName, person, editedPosterUrl, titleSide, scrim } = req.body || {};
    let hero = await loadImage(heroImageUrl, '主场景原图');
    if (editedPosterUrl) {
      try {
        const rebuilt = await heroFromEditedPoster(hero, await loadImage(editedPosterUrl, '改后海报'), {
          titleSide: titleSide === 'right' ? 'right' : 'left',
          scrim: scrim === true
        });
        if (rebuilt) hero = rebuilt;
      } catch (err: any) {
        // 重建失败不挡成片：退回改之前的原图
        console.warn('[PosterTemplate] 改后海报重建主场景失败，用原图:', err?.message || err);
      }
    }
    const list = (Array.isArray(details) ? details : [])
      .filter((d: any) => d && isNormBox(d.box))
      .slice(0, MAX_DETAIL_CELLS)
      .map((d: any) => ({ box: d.box, title: typeof d.title === 'string' ? d.title.trim().slice(0, 12) : '' }));
    // 图1 里有没有人以实际画面为准：concept.person 只记录出图时的设定，局部重绘加了人它不知道。
    // 视觉模型看不了时退回 concept.person（默认空 = 没有人物）
    let heroPerson = typeof person === 'string' ? person.slice(0, 80) : '';
    try {
      const { details: found } = await locateDetails(
        hero,
        [{ key: 'person', locate: '画面里的人物，框住整个人（头部、身体和衣服都要框进来）；画面里没有人就框左上角很小的一点' }],
        userIdOf(req)
      );
      const d = found[0];
      if (d?.source === 'vision') {
        const hasPerson = d.box.width * d.box.height >= 0.01;
        heroPerson = hasPerson ? heroPerson || '图1里那位人物' : '';
      }
    } catch (err: any) {
      console.warn('[PosterTemplate] 成片人物检测失败，按概念设定处理:', err?.message || err);
    }
    const referenceImageUrls = await preparePosterFilmReferences(hero, list);
    res.json({
      success: true,
      referenceImageUrls,
      prompt: buildPosterFilmPrompt(list.map(d => d.title), POSTER_FILM_DURATION, {
        productName: typeof productName === 'string' ? productName.slice(0, 12) : '',
        person: heroPerson
      }),
      hasPerson: Boolean(heroPerson),
      modelKey: POSTER_FILM_MODEL_KEY,
      settings: { durationSeconds: POSTER_FILM_DURATION, resolution: POSTER_FILM_RESOLUTION, ratio: '16:9', audioMode: 'native' }
    });
  } catch (err: any) {
    sendError(res, err, '成片参考图准备失败');
  }
});

router.post('/fabric/concept', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { productImage, hint, used } = req.body || {};
    const buf = await loadImage(productImage, '沙发图');
    // 同一沙发已出过的氛围照方向 id，新海报避开它们
    const usedIds: string[] = Array.isArray(used) ? used.filter((x: unknown) => typeof x === 'string').slice(-30).map((x: string) => x.slice(0, 24)) : [];
    const { concept, fromModel } = await generateFabricConcept(buf, typeof hint === 'string' ? hint : undefined, userIdOf(req), usedIds);
    res.json({ success: true, concept, fromModel });
  } catch (err: any) {
    sendError(res, err, '生成氛围海报概念失败');
  }
});

router.post('/fabric/sofa', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { productImage, model, resolution } = req.body || {};
    const product = await loadImage(productImage, '沙发图');
    const jpeg = await sharp(product, { failOn: 'none' }).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const out = await fabricImage(req, { prompt: FABRIC_SOFA_PROMPT, aspectRatio: '3:2', model, resolution, images: [jpeg] });
    res.json({ success: true, ...out });
  } catch (err: any) {
    sendError(res, err, '沙发改白底失败');
  }
});

router.post('/fabric/pillow', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { concept: rawConcept, model, resolution } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeFabricConcept(rawConcept);
    const out = await fabricImage(req, { prompt: buildFabricPillowPrompt(concept), aspectRatio: '1:1', model, resolution });
    res.json({ success: true, ...out });
  } catch (err: any) {
    sendError(res, err, '生成抱枕失败');
  }
});

router.post('/fabric/mood', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { concept: rawConcept, shotIndex, layout, model, resolution } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeFabricConcept(rawConcept);
    const index = Number(shotIndex);
    if (!Number.isInteger(index) || index < 0 || index >= concept.moodShots.length) {
      return res.status(400).json({ success: false, error: { message: 'shotIndex 无效' } });
    }
    const out = await fabricImage(req, {
      prompt: concept.moodShots[index].prompt,
      aspectRatio: moodAspectFor(layoutOf(layout), index),
      model,
      resolution
    });
    res.json({ success: true, shotIndex: index, ...out });
  } catch (err: any) {
    sendError(res, err, '生成氛围照失败');
  }
});

router.post('/fabric/compose', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { sofaImage, pillowImage, moodImages, concept: rawConcept, layout: rawLayout, code, label, outputScale, pillowScale, attachments } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeFabricConcept(rawConcept);
    const layout = layoutOf(rawLayout);
    const sofaRaw = await loadImage(sofaImage, '白底沙发图');
    const { buffer: sofa, box: sofaBox } = await cutoutWhiteBackgroundWithBox(sofaRaw);
    const pillows = pillowImage ? await cutoutWhiteBackground(await loadImage(pillowImage, '抱枕图')) : undefined;

    // moodImages 按 MOOD_SHOT_ORDER 的下标给，版式只取自己需要的几张
    const moodList: unknown[] = Array.isArray(moodImages) ? moodImages : [];
    const photos = await Promise.all(
      moodIndexesFor(layout).map(async i => (isAllowedImageSource(moodList[i]) ? loadImage(moodList[i], `氛围照${i + 1}`) : undefined))
    );

    // 抱枕放在离镜头远的那一端（沙发朝向反过来时放左边）
    const pillowSide = await farSideOfSofa(sofa);
    const sideWord = pillowSide === 'left' ? '最左侧' : '最右侧';

    // 细节与色卡都取自沙发本体（在沙发图上定位，不带抱枕）
    const SEAT_KEY = '__seat';
    const CREASE_KEY = '__crease';
    const detailTargets = concept.details.map(d => ({ key: d.key, locate: d.locate }));
    const { details: firstPass, warnings } = await locateDetails(
      sofaRaw,
      [
        ...detailTargets,
        { key: SEAT_KEY, locate: `沙发${sideWord}那个座位的座面（人坐的那块水平面，只框座垫上表面，不要框靠背、扶手和座垫前侧的竖直立面）` },
        {
          key: CREASE_KEY,
          locate: `沙发${sideWord}那个座位上，靠背底部与座垫后缘相接的那条折缝（抱枕靠着靠背放时底边落在这里）；只框这条交界线附近的一个扁长窄条，不要框整个靠背或座垫`
        }
      ],
      userIdOf(req)
    );
    // 细节格二次精定位：近景里再框一次，避免部位落在圆形特写边上。
    // 扶手不做：精定位要求“紧贴部位”，会收成按钮、饰条一小块；扶手要整只造型
    const detailFirst = firstPass.filter(d => d.key !== SEAT_KEY && d.key !== CREASE_KEY);
    const armKeys = new Set(detailTargets.filter(t => isArmTarget(t)).map(t => t.key));
    const refinedOthers = await refineDetails(
      sofaRaw,
      detailFirst.filter(d => !armKeys.has(d.key)),
      detailTargets,
      userIdOf(req)
    );
    const refined = detailFirst.map(d => refinedOthers.find(r => r.key === d.key) || d);
    const located = [...refined, ...firstPass.filter(d => d.key === SEAT_KEY || d.key === CREASE_KEY)];

    // 圆形细节从“沙发抠图放在暖浅灰底上”的图里裁：白底留白变成浅灰，圆形不和海报白底连成一片
    const sofaOnGrey = await sharp({ create: { width: sofaBox.srcWidth, height: sofaBox.srcHeight, channels: 3, background: DETAIL_CIRCLE_BG } })
      .composite([{ input: sofa, left: sofaBox.left, top: sofaBox.top }])
      .png()
      .toBuffer();
    // 用户发的细节实拍按内容对应到部位，对上的直接用实拍；没对上的从沙发图裁
    const userPhotos = (await loadAttachments(attachments, 1600, 90)).filter((b): b is Buffer => Boolean(b));
    const photoFor = userPhotos.length
      ? await matchDetailPhotos(
          userPhotos,
          detailTargets.map(t => ({ key: t.key, label: isArmTarget(t) ? '扶手（整只扶手的造型、按钮或饰条）' : t.locate })),
          userIdOf(req)
        )
      : {};
    const circles = await Promise.all(
      refined.map(async d => {
        const idx = photoFor[d.key];
        if (idx !== undefined) return onDetailBackground(userPhotos[idx]).catch(() => userPhotos[idx]);
        if (armKeys.has(d.key)) {
          const rect = circleCropRect(d.box, sofaBox.srcWidth, sofaBox.srcHeight);
          return sharp(sofaOnGrey).extract(rect).png().toBuffer();
        }
        return cropDetail(sofaOnGrey, d.box, 1);
      })
    );
    // 皮革色卡：在沙发抠图上找最平的一块（避开缝线和接缝），去掉明暗后做纯平底色
    const leather = await flattenSwatch(await flattestSquare(sofa));
    const pillowSwatch = pillows ? await centerSquare(pillows, 0.4) : undefined;

    // 座面框换算到“裁掉空白边后的沙发图”坐标；视觉没找到（兜底框）就不用，改按版式比例 + 轮廓兜底
    const seatLoc = located.find(d => d.key === SEAT_KEY);
    const seat =
      seatLoc && seatLoc.source === 'vision'
        ? (() => {
            const px = seatLoc.box.left * sofaBox.srcWidth - sofaBox.left;
            const py = seatLoc.box.top * sofaBox.srcHeight - sofaBox.top;
            const pw = seatLoc.box.width * sofaBox.srcWidth;
            const ph = seatLoc.box.height * sofaBox.srcHeight;
            const r = { x: px / sofaBox.width, y: py / sofaBox.height, w: pw / sofaBox.width, h: ph / sofaBox.height };
            const ok = r.x > -0.05 && r.y > -0.05 && r.w > 0.04 && r.h > 0.03 && r.x + r.w < 1.05 && r.y + r.h < 1.05;
            return ok ? { x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(1, r.w), h: Math.min(1, r.h) } : undefined;
          })()
        : undefined;

    // 靠背与座垫的折缝：取框中心，换算到裁剪后沙发图的 0~1 坐标；抱枕底边落在这里
    const creaseLoc = located.find(d => d.key === CREASE_KEY);
    const crease =
      creaseLoc && creaseLoc.source === 'vision'
        ? (() => {
            const cx = (creaseLoc.box.left + creaseLoc.box.width / 2) * sofaBox.srcWidth - sofaBox.left;
            const cy = (creaseLoc.box.top + creaseLoc.box.height / 2) * sofaBox.srcHeight - sofaBox.top;
            const p = { x: cx / sofaBox.width, y: cy / sofaBox.height };
            const xOk = pillowSide === 'left' ? p.x > 0 && p.x < 0.7 : p.x > 0.3 && p.x < 1;
            return xOk && p.y > 0.1 && p.y < 0.9 ? p : undefined;
          })()
        : undefined;

    const result = await composeFabricPoster({
      layout,
      sofa,
      seat,
      seatCrease: crease,
      pillows,
      photos,
      circles,
      swatches: [leather, pillowSwatch],
      code: typeof code === 'string' ? code.slice(0, 24) : '',
      label: typeof label === 'string' ? label.slice(0, 24) : '',
      pillowScale: Number.isFinite(Number(pillowScale)) ? Number(pillowScale) : undefined,
      pillowSide,
      outputScale: Number(outputScale) === 2 ? 2 : 1
    });
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${result.buffer.toString('base64')}`,
      width: result.width,
      height: result.height,
      layout: result.layout,
      details: located.filter(d => d.key !== SEAT_KEY && d.key !== CREASE_KEY),
      seat: seat || null,
      pillowSide,
      detailPhotos: Object.keys(photoFor),
      warnings
    });
  } catch (err: any) {
    sendError(res, err, '氛围海报合成失败');
  }
});

/* ───────── 模板 C：面料色卡海报（三种版式见 textilePoster.ts） ─────────
 *   POST /textile/concept  看主面料照片，给面料名、说明、标签型号、氛围图描述（失败回退默认文案）
 *   POST /textile/mood     按版式槽位生成一张氛围图（出图，耗点数；用户要求才调用）
 *   POST /textile/compose  避开标签取面料、取底色、排版合成（不出图、不扣点）
 */
router.post('/textile/concept', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { mainImage, hint, currentName } = req.body || {};
    const buf = await loadImage(mainImage, '主面料图');
    const { concept, fromModel, mainColor } = await generateTextileConcept(
      buf,
      typeof hint === 'string' ? hint : undefined,
      userIdOf(req),
      typeof currentName === 'string' && currentName.trim() ? { name: currentName.trim() } : undefined
    );
    res.json({ success: true, concept, fromModel, mainColor, bgColor: deriveBackground(mainColor) });
  } catch (err: any) {
    sendError(res, err, '生成面料色卡海报文案失败');
  }
});

router.post('/textile/mood', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { concept: rawConcept, index, count, layout, layoutStyle, layoutSeed, mainColor, model, resolution, variation, kind } = req.body || {};
    if (!rawConcept) return res.status(400).json({ success: false, error: { message: '缺少海报概念 concept' } });
    const concept = sanitizeTextileConcept(rawConcept, typeof mainColor === 'string' ? mainColor : undefined);
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i > 3) return res.status(400).json({ success: false, error: { message: 'index 无效' } });
    const total = Math.max(1, Math.min(4, Number(count) || 1));
    if (kind === 'cutout') {
      // 抠图用的人物：纯白无缝背景的全身像，方便后面干净地抠出来
      const style = concept.moodPrompts[0] || '';
      const cut = await fabricImage(req, {
        prompt: `${style}。画面主体是一位时装模特的全身像，从头到脚完整入镜，站姿自然，服装与面料的色调协调；背景必须是纯白色（#FFFFFF）无缝影棚背景，没有任何道具、家具、地面投影和阴影，不要文字和水印；竖构图。`,
        aspectRatio: '2:3',
        model,
        resolution
      });
      return res.json({ success: true, index: 0, kind: 'cutout', ...cut });
    }
    const out = await fabricImage(req, {
      prompt:
        concept.moodPrompts[i % concept.moodPrompts.length] +
        (Number(variation) > 0 ? '。请换一个与常见构图明显不同的人物、场景和机位，色调仍与面料协调，不要出现文字和水印。' : ''),
      aspectRatio: textileMoodAspectFor(resolveTextileLayout(layout, layoutStyle, layoutSeed), total, i),
      model,
      resolution
    });
    res.json({ success: true, index: i, ...out });
  } catch (err: any) {
    sendError(res, err, '生成氛围图失败');
  }
});

router.post('/textile/compose', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { mainImage, heroImages, swatchImages, moodImages, layout, layoutStyle, layoutSeed, name, description, code, bgColor, outputScale, moodVariant, moodStyle, cutoutImage, mainInSwatches } = req.body || {};
    const main = await loadImage(mainImage, '主面料图');
    const heroAlternatives = await Promise.all((Array.isArray(heroImages) ? heroImages.slice(0, 3) : []).map((u: unknown, i: number) => loadImage(u, `同色面料图${i + 1}`)));
    const swatchList: unknown[] = Array.isArray(swatchImages) ? swatchImages.slice(0, mainInSwatches === false ? TEXTILE_MAX_SWATCHES : TEXTILE_MAX_SWATCHES - 1) : [];
    const moodList: unknown[] = Array.isArray(moodImages) ? moodImages.slice(0, 4) : [];
    const swatches = await Promise.all(swatchList.map((u, i) => loadImage(u, `配色面料${i + 1}`)));
    const moods = await Promise.all(moodList.filter(isAllowedImageSource).map((u, i) => loadImage(u, `氛围图${i + 1}`)));
    // 定位每张氛围图里的人物（视觉模型，不出图不扣点），排版时让小图避开人物、裁切时保住人物
    const moodPersons = await Promise.all(
      moods.map(async buf => {
        try {
          const { details } = await locateDetails(
            buf,
            [{ key: 'person', locate: '画面里的人物，框住整个人（头部、身体和衣服都要框进来）；画面里没有人就框左上角很小的一点' }],
            userIdOf(req)
          );
          const d = details[0];
          if (!d || d.source !== 'vision') return null;
          // 太小的框是“没有人”的占位
          return d.box.width * d.box.height < 0.02 ? null : d.box;
        } catch {
          return null;
        }
      })
    );
    const cutoutPerson = moodStyle === 'cutout' && isAllowedImageSource(cutoutImage) ? await loadImage(cutoutImage, '人物图') : undefined;
    const result = await composeTextilePoster({
      layout: textileLayoutOf(layout),
      layoutStyle: typeof layoutStyle === 'string' ? layoutStyle : undefined,
      layoutSeed: Number.isFinite(Number(layoutSeed)) ? Math.floor(Number(layoutSeed)) : undefined,
      main,
      heroAlternatives,
      swatches,
      mainInSwatches: mainInSwatches !== false,
      moods,
      moodPersons,
      name: typeof name === 'string' ? name.slice(0, 12) : '',
      description: typeof description === 'string' ? description.slice(0, 200) : '',
      code: typeof code === 'string' ? code.slice(0, 24) : '',
      bgColor: typeof bgColor === 'string' ? bgColor : undefined,
      outputScale: Number(outputScale) === 2 ? 2 : 1,
      moodVariant: Number.isFinite(Number(moodVariant)) ? Number(moodVariant) : 0,
      moodStyle: moodStyle === 'cutout' ? 'cutout' : 'collage',
      cutoutPerson
    });
    res.json({
      success: true,
      imageDataUrl: `data:image/jpeg;base64,${result.buffer.toString('base64')}`,
      width: result.width,
      height: result.height,
      bgColor: result.bgColor,
      mainColor: result.mainColor,
      swatchColors: result.swatchColors,
      warnings: result.warnings
    });
  } catch (err: any) {
    sendError(res, err, '面料色卡海报合成失败');
  }
});

export default router;
