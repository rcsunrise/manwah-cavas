// server/services/video/videoDirectorService.ts
import crypto from 'crypto';
import {
  VideoDirectorPlan,
  VideoShotPlan,
  VideoShotType,
  VideoProductFacts,
  VideoDirectorBriefRequest
} from '../../../src/types/creativeCanvasVideo';
import { resolveApiConfig } from '../../ai/providerConfig';
import { VideoSourceImageResolver } from './videoSourceImageResolver';

const GENERIC_NODE_TITLES = new Set(['产品主图', '主图', '产品图', '参考图', '参考原图', '商品图', '产品图片', 'product_photo']);

const DIRECTOR_TIMEOUT_MS = 90_000;
const MAX_VISION_IMAGES = 2;
const SHOT_TYPES: VideoShotType[] = ['hero', 'function', 'detail', 'closing'];

// 卖点中出现这些词即视为功能演示需求（电动躺平、脚托、旋转、开合等）
const FUNCTION_KEYWORDS = /电动|伸展|躺|零重力|旋转|开合|摇摆|升降|脚托|recline|swivel|rock/i;

// 每个镜头统一的产品与环境保真约束（拼在提示词末尾，不依赖导演模型是否记得写）
const LOCKED_RULES = [
  '以场景主图（海报大图）作为视频唯一画面空间，严禁将海报分栏框、底部贴片或文字标题画入视频',
  '读取并融合海报底栏设定的细节特征，通过推进、特写切换与丝滑掠光运镜呈现真实工艺质感',
  '产品形状、比例、面料材质与颜色全程与场景主图一致',
  '所有景别切换均保持同一主图空间与光线，不跳白底棚拍、不做 360° 剧烈旋转变形'
];

// 导演 LLM 调用：超时保护；仅在请求未送达（连接被重置等）时重试，超时不重试以免让用户等两倍时间
async function fetchDirectorWithRetry(url: string, init: RequestInit): Promise<globalThis.Response> {
  let lastError: any;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(DIRECTOR_TIMEOUT_MS) });
    } catch (err: any) {
      lastError = err;
      console.warn(`[VideoDirectorService] chat/completions attempt ${attempt} failed:`, err?.cause?.code || err?.message);
      if (err?.name === 'TimeoutError') break;
    }
  }
  throw lastError;
}

interface ShotDraft {
  shotType: VideoShotType;
  title: string;
  composition: string;
  cameraMotion: string;
  subjectMotion: string;
  cameraLocked: boolean;
  needsEndFrame: boolean;
  firstFrameHint?: string;
  endFrameHint?: string;
  prompt: string;
}

/** 清理模型偶发写出的“保留图中已有文字/排版边框”等错误表述，防止海报文字或底部细节栏被要求保留 */
export function stripPosterTextPreservation(prompt: string): string {
  return prompt
    .replace(/,?\s*and any existing (?:text|titles?|captions?|typography|poster layout|inset panels?)\b/gi, '')
    .replace(/\b(?:preserve|keep|retain)\s+(?:the\s+)?(?:any\s+)?existing\s+(?:text|titles?|captions?|typography|poster layout)[,.]?\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 在导演给出的镜头描述后拼上保真约束：限定仅以场景主图（海报大图）出画面、机位锁定、产品与环境不变
 */
function composeShotPrompt(draft: ShotDraft): string {
  const cleaned = stripPosterTextPreservation(draft.prompt).replace(/[.。]?$/, '.');
  const parts = [cleaned];
  if (draft.cameraLocked) {
    parts.push('Static locked-off camera on a tripod; the camera does not move at all.');
  }
  if (draft.shotType === 'function') {
    parts.push(
      draft.needsEndFrame
        ? 'Only the mechanism moves, smoothly and continuously, from the state in the first frame to the state in the last frame.'
        : 'Only the mechanism moves, slowly and in a mechanically plausible way.'
    );
  }
  parts.push(
    // 限定仅以海报大图（场景主图）的全画幅实景空间作为视频画面，排除底部细节小图栏、排版边框与文字
    'Frame the shot strictly as a full-bleed real-world camera view of the main hero scene only, excluding any poster layout borders, bottom detail inset strips, split-screen panels, or collage frames.',
    // 提示词开头已有产品锚定短语，这里用 the product 指代，避免重复
    'The product keeps exactly the same shape, proportions, cushion layout, upholstery material and color as in the main hero scene throughout the shot; no morphing, no added or missing parts.',
    'Background, lighting and color grading stay consistent with the main hero scene. Photorealistic, no text, no titles, no watermark.'
  );
  return parts.join(' ');
}

function toShotPlan(draft: ShotDraft, idx: number, durationSeconds: number, sourceAssetVersionId?: string | null): VideoShotPlan {
  return {
    shotId: `shot-${idx + 1}-${crypto.randomBytes(3).toString('hex')}`,
    order: idx + 1,
    title: draft.title,
    composition: draft.composition,
    cameraMotion: draft.cameraMotion,
    subjectMotion: draft.subjectMotion,
    durationSeconds,
    prompt: composeShotPrompt(draft),
    negativeConstraints: ['morphing', 'deformation', 'background change', 'text', 'watermark'],
    referenceAssetVersionIds: sourceAssetVersionId ? [sourceAssetVersionId] : [],
    shotType: draft.shotType,
    cameraLocked: draft.cameraLocked,
    needsEndFrame: draft.needsEndFrame,
    firstFrameHint: draft.firstFrameHint,
    endFrameHint: draft.endFrameHint
  };
}

/** 直接由一条分镜大纲生成镜头（导演漏镜头或不可用时兜底），不写材质颜色断言，保真靠首帧 */
function outlineDraft(s: { title: string; content: string; camera?: string }, anchor: string): ShotDraft {
  const camera = s.camera || '极慢运镜';
  const locked = /锁定|固定|静止机位/.test(camera);
  return {
    shotType: /细节|纹理|特写|材质|缝线/.test(s.title + s.content) ? 'detail' : /收尾|结尾|拉远/.test(s.title + camera) ? 'closing' : 'hero',
    title: s.title,
    composition: s.content,
    cameraMotion: camera,
    subjectMotion: locked ? '产品按画面描述动作' : '产品静止',
    cameraLocked: locked,
    needsEndFrame: false,
    prompt: `${anchor ? `The ${anchor}` : 'The product shown in the first frame'}. ${s.content}. Camera: ${camera}, slow and steady; the product keeps its shape, color and material.`
  };
}

function normalizeDraft(raw: any, allowEndFrame: boolean): ShotDraft | null {
  if (!raw || typeof raw.prompt !== 'string' || !raw.prompt.trim()) return null;
  const shotType: VideoShotType = SHOT_TYPES.includes(raw.shotType) ? raw.shotType : 'hero';
  const isFunction = shotType === 'function';
  return {
    shotType,
    title: String(raw.title || '镜头'),
    composition: String(raw.composition || '产品居中'),
    cameraMotion: String(raw.cameraMotion || (isFunction ? '机位锁定' : '缓慢横移')),
    subjectMotion: String(raw.subjectMotion || (isFunction ? '功能机构动作' : '产品静止')),
    // 功能镜头强制锁机位：产品和镜头同时运动是变形的主要来源
    cameraLocked: isFunction || raw.cameraLocked === true,
    // 所选视频模型不支持尾帧时，尾帧要求没有意义，不再让界面提示用户补图
    needsEndFrame: allowEndFrame && (isFunction || raw.needsEndFrame === true),
    firstFrameHint: raw.firstFrameHint ? String(raw.firstFrameHint) : undefined,
    endFrameHint: allowEndFrame && raw.endFrameHint ? String(raw.endFrameHint) : undefined,
    prompt: raw.prompt
  };
}

export class VideoDirectorService {
  /**
   * Generates a structured director brief and shot list
   */
  public static async generateDirectorBrief(
    request: VideoDirectorBriefRequest
  ): Promise<VideoDirectorPlan> {
    const {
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
    } = request;
    // 按构思分镜：对话里定好的镜头大纲，镜头数、顺序、每镜时长都以它为准
    const outline = (Array.isArray(shotOutline) ? shotOutline : [])
      .filter(s => s && typeof s.title === 'string' && typeof s.content === 'string' && Number(s.durationSeconds) > 0)
      .slice(0, 8)
      .map(s => ({
        title: s.title.trim().slice(0, 30),
        content: s.content.trim().slice(0, 200),
        camera: typeof s.camera === 'string' ? s.camera.trim().slice(0, 60) : '',
        durationSeconds: Math.round(Number(s.durationSeconds))
      }));
    const isOutline = style === 'outline' && outline.length > 0;
    // 未告知时按支持处理（与旧行为一致）
    const allowEndFrame = supportsLastFrame !== false;

    const planVersionId = `plan-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const isSingleTake = style === 'single_take' && !isOutline;
    // 面板所选时长是唯一真值：每个镜头都按该时长提交生成，方案中的镜头时长与之保持一致
    const shotDurationSeconds = Number(targetDurationSeconds) > 0 ? Math.round(Number(targetDurationSeconds)) : 5;

    // Sanitize productTitle to ensure no image-node ID leaks into prompts
    let cleanedProductTitle = (productTitle || '').trim();
    const isNodePlaceholder =
      cleanedProductTitle.startsWith('node-') ||
      cleanedProductTitle.startsWith('img-node-') ||
      cleanedProductTitle.startsWith('asset-') ||
      cleanedProductTitle.startsWith('ref-') ||
      cleanedProductTitle.match(/^[a-z0-9-_]{8,}$/i) ||
      // 画布节点的通用标题不是产品名，直接写进提示词会让模型生成“产品主图”这类无意义描述
      GENERIC_NODE_TITLES.has(cleanedProductTitle) ||
      /\.(jpe?g|png|webp|gif)$/i.test(cleanedProductTitle);

    const hasRealProductTitle = Boolean(cleanedProductTitle) && !isNodePlaceholder;
    if (!hasRealProductTitle) {
      cleanedProductTitle = '';
    }

    // Resolve model name
    const modelMap: Record<string, string> = {
      'gemini-3.7-flash': 'gemini-3.6-flash',
      'gemini-3.8-flash': 'gemini-3.6-flash',
      'gpt-6': 'gpt-6-astra',
      'gpt-6-astra': 'gpt-6-astra',
      'gpt-5.6': 'gpt-5.6-sol',
      'gpt-5.6-sol': 'gpt-5.6-sol',
      'gpt-5.6-luna': 'gpt-6.1-sol',
      'gemini-3.6-flash': 'gemini-3.6-flash',
      'gpt-6.1-sol': 'gpt-6.1-sol'
    };
    const targetModel = modelMap[directorModelKey || ''] || 'gemini-3.6-flash';

    // Aggregate focus points
    const activeFocusList: string[] = [];
    if (Array.isArray(focusPoints) && focusPoints.length > 0) {
      activeFocusList.push(...focusPoints);
    } else if (focusPoint && focusPoint.trim()) {
      activeFocusList.push(...focusPoint.split('、').map(p => p.trim()).filter(Boolean));
    }
    const focusString = activeFocusList.join('、') || '整体造型与材质质感';
    const functionFocus = activeFocusList.filter(p => FUNCTION_KEYWORDS.test(p));

    // 结构化海报底栏细节（来自画布海报节点的 concept.details）
    const structuredPosterDetails = (Array.isArray(posterDetails) ? posterDetails : [])
      .filter(d => d && typeof d.title === 'string' && d.title.trim())
      .map(d => ({ title: d.title.trim(), desc: d.desc?.trim() || '' }));

    // 拆解场景主图 + 海报底栏细节特写图给多模态导演：既锁定主图空间，又看清海报底下要求的每一格细节图与文字
    const imageSources = [sourceImageUrl, ...(referenceImages || []).map(img => img?.url)]
      .filter((url, idx, arr): url is string => Boolean(url) && arr.indexOf(url) === idx)
      .slice(0, MAX_VISION_IMAGES);
    const visionImages: string[] = [];
    let hasPosterDetailStripVision = false;
    if (imageSources.length > 0 || posterImageUrl) {
      const bundle = await VideoSourceImageResolver.extractPosterVisionBundle(imageSources[0], posterImageUrl);
      if (bundle.heroVisionDataUrl) visionImages.push(bundle.heroVisionDataUrl);
      if (bundle.detailStripVisionDataUrl) {
        visionImages.push(bundle.detailStripVisionDataUrl);
        hasPosterDetailStripVision = true;
      }
      for (const extraUrl of imageSources.slice(1)) {
        if (visionImages.length >= 3) break;
        try {
          visionImages.push(await VideoSourceImageResolver.toVisionDataUrl(extraUrl));
        } catch (err: any) {
          console.warn('[VideoDirectorService] Failed to prepare extra reference image:', err?.message || err);
        }
      }
    }
    const hasPosterDetails = hasPosterDetailStripVision || structuredPosterDetails.length > 0;
    const posterDetailsSummary =
      structuredPosterDetails.length > 0
        ? structuredPosterDetails.map((d, i) => `${i + 1}. ${d.title}${d.desc ? `（${d.desc}）` : ''}`).join('；')
        : hasPosterDetailStripVision
        ? '见附图2（海报底部细节要求栏，请逐格识读其中细节图片展示的部位造型、纹理材质与文字说明）'
        : '未附带海报底栏';

    const prompt = `你是专做家具电商视频的影视级广告导演。收到产品图或合成海报后，你必须遵循以下核心工作流：
1. 优先锁定【场景主图（海报大图）】作为视频生成的唯一空间世界与起幅画面（排除海报排版分栏框、底部贴片与任何文字标题）；
2. 同时深入读取并分析【海报底下要求的各个细节】（细节特写小图的部位结构、面料肌理、缝线工艺、五金光泽及说明文字），将这些细节画面切换与富有电影感的运镜带入提示词，优化为具体、鲜活的视觉描述，绝不能让视频停留在呆板的原地微移！

【事实来源】
${visionImages.length > 0 ? '- 附图1是【场景主图（海报大图）】，是视频唯一的空间环境、光线与产品整体造型事实来源。' : '- 本次未能附带产品图片，只能依据下方文字信息，不要编造图片中可能不存在的部件。'}
${hasPosterDetailStripVision ? '- 附图2是【海报底部细节要求栏（含细节特写图与说明文字）】：请逐格分析其中每个细节部位的真实材质肌理、弧度轮廓与工艺特征，将其转化为具体的镜头景别切换与运镜描述；注意严禁把附图2的分栏边框、拼图贴片或文字画进视频画面！' : ''}
- 用户填写的产品名与卖点仅供参考；若与图片矛盾（例如写“真皮”但图中是布艺），以图片为准，并在 summary 中指出。

【输入信息】
- 产品名（仅供参考）: ${cleanedProductTitle || '未提供'}
- 品类: ${productCategory || '家具'}
- 展示重点: ${focusString}
- 海报底部设定的细节要求: ${posterDetailsSummary}
- 产品DNA: ${dnaSummary || productDetails || '未提供'}
- 用户创意要求: ${userPrompt || '未提供'}
- 创作模式: ${mode === 'product_showcase' ? '产品展示' : '自由生成'}
- 视频生成模型: ${videoModelName || '未指定'}（${allowEndFrame ? '支持首尾帧' : '不支持尾帧，只能以首帧图生视频'}）
${isOutline
  ? '- 每个镜头时长: 见下方分镜大纲（各镜头不同；按各自时长合理安排推进、景别切换与掠光运镜节奏）'
  : `- 每个镜头时长: ${shotDurationSeconds} 秒（每个镜头都按这个时长生成；运镜与细节切换节奏需饱满流畅，拒绝只平移 2%~3% 的呆板画面）`}

【分镜结构】
${isOutline
  ? `- 按构思分镜：用户已在对话里定好分镜大纲，必须严格输出 ${outline.length} 个镜头，顺序、镜头标题与大纲一一对应，不得增删或合并镜头。你的工作是结合场景主图与海报底栏细节特征，把每条大纲落成具体的构图、富有动感的运镜与英文提示词，shotType 按镜头内容判断。
- 大纲若出现会导致变形的极端动作（如 360° 快速旋转、切去异地场景），保留镜头意图并优化为稳健电影感运镜（如 20° 弧线环移、主场景内推近切换特写），在 summary 里说明。
${outline.map((s, i) => `  ${i + 1}. ${s.title}（${s.durationSeconds} 秒）${s.camera ? `｜运镜：${s.camera}` : ''}｜画面：${s.content}`).join('\n')}`
  : isSingleTake
  ? `- 一镜到底（单条连贯大片）：输出 1 个连贯而富有层次的动态镜头（默认 shotType=hero；明确要求机构动作时用 function）。以【场景主图】全景/中全景起幅建立空间氛围，随后通过丝滑的镜头推进（smooth dolly-in）、横移与摇移衔接（fluid pan/tilt/glide），${hasPosterDetails ? '依次扫过并特写呈现海报底栏所要求的核心细节部位（把每个细节的材质肌理、弧线轮廓、五金高光具体写进运镜轨迹中）' : '依次扫过沙发的坐面肌理、扶手轮廓与靠背层次'}，在 ${shotDurationSeconds} 秒内形成鲜活的起承转合，绝不能只写原地轻微横移！`
  : `- 多镜头混剪：输出 3~5 个镜头，顺序为 hero（场景主图全景推镜亮相）→ ${hasPosterDetails ? 'detail 镜头群（严格对照海报底栏设定的各个细节项，逐一安排专属近景/特写切换镜头，把海报细节小图里看到的材质颗粒、缝线、弧面、五金特征与专属运镜写透！）' : 'function（确实存在的功能，可没有）→ detail（材质/工艺特写运镜）'} → closing（回到主场景全景舒缓收尾，镜头数满 5 镜时可合并在最后一镜）。`}

【硬性规则】
1. 运镜鲜活且稳健：在产品静止时，摄影机应运用真实的电影运镜赋予画面生命力——如缓慢推近切入近景（smooth dolly-in to medium close-up）、浅景深侧向滑轨掠过表面纹理（shallow-DOF lateral tracking across upholstery/stitching）、低角度横摇展现底座金属脚高光（low-angle pan across legs）、15°~25° 轻柔弧线环移（gentle arc shot）；禁止呆板的“仅移动 2%~3% 无摇移无推拉”，同时禁止会导致变形的 360° 大幅旋转与剧烈甩镜。若产品机构在动（function 镜头），则 cameraLocked=true 锁定机位。
2. 空间与光影连续统一：所有镜头（包括全部细节近景/特写切换）必须处在【场景主图】同一个真实空间与同一时段光影中（特写镜头背景为主场景自然浅景深虚化，严禁跳成白墙、纯色棚拍或其他房间）。
3. 细节描述必须具象化：${hasPosterDetails ? '凡涉及海报底栏细节的段落，必须在 prompt 中把该细节图呈现的真实部位位置、纹理颗粒、裁剪缝线、弧面光影或金属反光写成具体英文视觉描述，并在 detail 镜头的 firstFrameHint 注明对应细节部位。' : '把材质颗粒、缝线、高光变化写成具体英文视觉描述。'}
${allowEndFrame
  ? '4. function 镜头只演示图片或卖点中确实存在的功能（电动躺平、脚托伸出、旋转、开合等），needsEndFrame=true，并在 endFrameHint 写明需要用户补充的“动作完成态”实拍图及机位。'
  : '4. 所选视频模型不支持尾帧：默认不安排大幅机构变形动作（躺平、脚托伸出），依靠镜头推拉、景别切换与光影掠拍展现产品魅力；仅当用户明确要求演示功能时才安排小幅机位锁定 function 镜头。'}
5. prompt 用英文，以 productFacts.anchorEn 开头，把构图、景别切换、具体部位视觉质感与摄影机运动轨迹写清楚，不要堆砌空泛形容词。
6. 画面纯净边界：视频画面必须是全画幅的【场景主图（海报大图）】实景摄影画面，严禁把海报底栏排版框、多宫格分屏贴片、色卡条或任何文字标题画入视频，严禁写出 preserve existing text / keep layout panels 等指令。
7. 任何字段都不得出现节点 ID（如 img-node-1、asset-xxx）或文件名。

请只输出 JSON（不要 Markdown 包裹）：
{
  "productFacts": {
    "category": "品类（中文，如：单人电动旋转功能椅）",
    "material": "面料/材质（中文，按图识别）",
    "color": "主色（中文）",
    "keyFeatures": ["可见的结构特征，如：方格绗缝靠背、侧面控制面板、圆形旋转底盘"],
    "functions": ["图片或卖点中确实存在的功能"],
    "anchorEn": "one English noun phrase that pins color + material + category + 1-2 key features, e.g. 'brown woven chenille power swivel recliner armchair with channel-tufted cushions'"
  },
  "summary": "方案构想（中文，2~3 句；如材质与用户填写不一致需指出）",
  "shots": [
    {
      "shotType": "hero | function | detail | closing",
      "title": "镜头名称（中文）",
      "composition": "构图与机位（中文）",
      "cameraMotion": "运镜（中文；锁机位写“机位锁定”）",
      "subjectMotion": "主体运动（中文；静止写“产品静止”）",
      "cameraLocked": true,
      "needsEndFrame": false,
      "firstFrameHint": "首帧素材建议（中文，可空字符串）",
      "endFrameHint": "尾帧素材建议（中文，可空字符串）",
      "prompt": "English prompt starting with anchorEn"
    }
  ]
}`;

    try {
      const config = await resolveApiConfig();
      // tiantoken / vectorengine / routerhub 均提供 OpenAI 兼容的 /v1/chat/completions
      if (config.apiKey) {
        const cleanBaseUrl = config.baseUrl.replace(/\/+$/, '').replace(/\/(v1beta|v1)$/, '');
        const targetUrl = `${cleanBaseUrl}/v1/chat/completions`;

        const userMessageContent: any = visionImages.length > 0
          ? [
              { type: 'text', text: prompt },
              ...visionImages.map(url => ({ type: 'image_url', image_url: { url } }))
            ]
          : prompt;

        const startedAt = Date.now();
        const response = await fetchDirectorWithRetry(targetUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [
              {
                role: 'system',
                content: 'You are a commercial director for furniture e-commerce videos. Output strictly valid JSON without markdown wrapping.'
              },
              {
                role: 'user',
                content: userMessageContent
              }
            ],
            temperature: 0.3
          })
        });

        if (response.ok) {
          const data = await response.json();
          const content = data?.choices?.[0]?.message?.content || '';
          const match = content.match(/\{[\s\S]*\}/);
          console.log(`[VideoDirectorService] ${targetModel} responded in ${Date.now() - startedAt}ms (images: ${visionImages.length})`);
          if (match) {
            const parsed = JSON.parse(match[0]);
            const facts: VideoProductFacts | undefined = parsed.productFacts
              ? {
                  category: String(parsed.productFacts.category || ''),
                  material: String(parsed.productFacts.material || ''),
                  color: String(parsed.productFacts.color || ''),
                  keyFeatures: Array.isArray(parsed.productFacts.keyFeatures) ? parsed.productFacts.keyFeatures.map(String) : [],
                  functions: Array.isArray(parsed.productFacts.functions) ? parsed.productFacts.functions.map(String) : [],
                  anchorEn: parsed.productFacts.anchorEn ? String(parsed.productFacts.anchorEn) : undefined
                }
              : undefined;
            const anchor = facts?.anchorEn || cleanedProductTitle;
            const drafts = (Array.isArray(parsed.shots) ? parsed.shots : [])
              .map((raw: any) => normalizeDraft(raw, allowEndFrame))
              .filter((d: ShotDraft | null): d is ShotDraft => d !== null)
              .slice(0, isOutline ? outline.length : isSingleTake ? 1 : 5)
              // 导演偶尔漏写锚定短语，补在开头，保证每条提示词都钉住颜色与材质
              .map((d: ShotDraft) =>
                anchor && !d.prompt.toLowerCase().includes(anchor.toLowerCase()) ? { ...d, prompt: `${anchor}, ${d.prompt}` } : d
              );

            if (isOutline && drafts.length < outline.length) {
              // 导演漏了镜头：缺的按大纲直接补，保证镜头数与大纲一致
              for (let i = drafts.length; i < outline.length; i++) drafts.push(outlineDraft(outline[i], anchor));
            }
            if (drafts.length > 0) {
              const shots = drafts.map((draft: ShotDraft, idx: number) =>
                toShotPlan(
                  isOutline ? { ...draft, title: outline[idx].title } : draft,
                  idx,
                  isOutline ? outline[idx].durationSeconds : shotDurationSeconds,
                  sourceAssetVersionId
                )
              );
              return {
                planVersionId,
                summary: parsed.summary || `围绕【${focusString}】的分镜方案`,
                lockedRules: LOCKED_RULES,
                shots,
                estimatedDurationSeconds: shots.reduce((acc: number, cur: VideoShotPlan) => acc + cur.durationSeconds, 0),
                directorModel: targetModel,
                createdAt: new Date().toISOString(),
                productFacts: facts
              };
            }
          }
          console.warn(`[VideoDirectorService] Model ${targetModel} returned no usable shots:`, content.slice(0, 500));
        } else {
          const errText = await response.text();
          console.warn(`[VideoDirectorService] Model ${targetModel} returned status ${response.status}:`, errText);
        }
      }
    } catch (err) {
      console.warn('[VideoDirectorService] LLM director call failed, falling back to deterministic plan:', err);
    }

    // 模板兜底：不认识图片，因此不写任何材质/颜色断言，只用“首帧中的产品”指代，保真全靠首帧
    const anchor = cleanedProductTitle ? `${cleanedProductTitle} (the product shown in the first frame)` : 'product shown in the first frame';
    const heroDraft: ShotDraft = {
      shotType: 'hero',
      title: '全景亮相：整体造型',
      composition: '3/4 前侧机位，产品居中完整入画',
      cameraMotion: '极慢横向平移，幅度不超过 10°',
      subjectMotion: '产品静止',
      cameraLocked: false,
      needsEndFrame: false,
      prompt: isSingleTake && userPrompt
        ? `The ${anchor}, full product in frame. ${userPrompt}`
        : `The ${anchor}, full product centered in frame, three-quarter front view. Very slow, gentle lateral camera slide of less than 10 degrees; the product stays completely still.`
    };
    if (isOutline) {
      // 导演不可用时直接按大纲出镜头，保证镜头数、顺序、时长与对话一致
      const outlineShots = outline.map((s, idx) => toShotPlan(outlineDraft(s, anchor), idx, s.durationSeconds, sourceAssetVersionId));
      return {
        planVersionId,
        summary: `按对话分镜：${outline.length} 个镜头，共 ${outlineShots.reduce((acc, cur) => acc + cur.durationSeconds, 0)} 秒。导演模型暂不可用，提示词按大纲直接生成，可逐镜微调。`,
        lockedRules: LOCKED_RULES,
        shots: outlineShots,
        estimatedDurationSeconds: outlineShots.reduce((acc, cur) => acc + cur.durationSeconds, 0),
        directorModel: `${targetModel} 不可用 · 按大纲生成`,
        createdAt: new Date().toISOString()
      };
    }
    const drafts: ShotDraft[] = [heroDraft];
    if (!isSingleTake) {
      // 不支持尾帧的模型不做功能演示镜头（没有尾帧约束极易变形）
      for (const fn of allowEndFrame ? functionFocus.slice(0, 2) : []) {
        drafts.push({
          shotType: 'function',
          title: `功能演示：${fn}`,
          composition: '正侧面或 3/4 侧面机位，完整呈现机构动作范围',
          cameraMotion: '机位锁定',
          subjectMotion: fn,
          cameraLocked: true,
          needsEndFrame: true,
          endFrameHint: `请上传“${fn}”动作完成后的实拍图，与首帧同机位（建议正侧面）`,
          prompt: `The ${anchor}, side view, demonstrating: ${fn}.`
        });
      }
      if (structuredPosterDetails.length > 0) {
        for (const d of structuredPosterDetails.slice(0, 4)) {
          drafts.push({
            shotType: 'detail',
            title: `细节特写：${d.title}`,
            composition: `主场景同一光影下的「${d.title}」近景特写`,
            cameraMotion: '缓慢推近衔接浅景深横向掠光平移',
            subjectMotion: '产品静止，自然光掠过细节肌理',
            cameraLocked: false,
            needsEndFrame: false,
            firstFrameHint: `对应海报底栏细节「${d.title}${d.desc ? `（${d.desc}）` : ''}」部位`,
            prompt: `Medium close-up within the same hero scene focusing on ${d.title}${d.desc ? ` (${d.desc})` : ''} of the ${anchor}, smooth slow dolly-in followed by a gentle shallow-depth-of-field lateral camera glide as natural light grazes across the authentic surface texture and craftsmanship.`
          });
        }
      } else {
        drafts.push({
          shotType: 'detail',
          title: '材质细节',
          composition: '原图局部特写',
          cameraMotion: '缓慢推近衔接浅景深横向平移',
          subjectMotion: '产品静止，柔光缓慢扫过表面',
          cameraLocked: false,
          needsEndFrame: false,
          firstFrameHint: '用原图裁出最能体现面料/工艺的局部作为首帧',
          prompt: `Close-up of the upholstery surface of the ${anchor}, smooth gentle dolly-in and slow lateral camera glide, soft light gently grazing across the texture.`
        });
      }
    }
    const shots = drafts.map((draft, idx) => toShotPlan(draft, idx, shotDurationSeconds, sourceAssetVersionId));

    return {
      planVersionId,
      summary: `模板方案：${isSingleTake ? '单镜头全景亮相' : '全景亮相 → 功能演示 → 材质细节'}，围绕【${focusString}】。功能镜头请补充动作完成态实拍图作为尾帧，细节镜头请用原图局部作为首帧。`,
      lockedRules: LOCKED_RULES,
      shots,
      estimatedDurationSeconds: shots.reduce((acc, cur) => acc + cur.durationSeconds, 0),
      // 导演模型不可用时走模板兜底，如实标注，避免界面误显示为模型生成
      directorModel: `${targetModel} 不可用 · 模板方案`,
      createdAt: new Date().toISOString()
    };
  }
}
