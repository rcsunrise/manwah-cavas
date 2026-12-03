// server/services/video/videoPromptExpandService.ts
// 「AI扩写融合重点」：看产品图 + 用户原始描述 + 所选展示重点，由多模态大模型改写成可直接使用的视频提示词，
// 同时按图片推荐该产品真正具备的展示重点（替代固定的预设卖点列表）。
import { resolveApiConfig } from '../../ai/providerConfig';
import { VideoSourceImageResolver } from './videoSourceImageResolver';

const EXPAND_TIMEOUT_MS = 60_000;
const DEFAULT_MODEL = 'gemini-3.6-flash';
// 平台没开通 3.7/3.8/luna：选了它们的按 DEFAULT_MODEL（gemini-3.6-flash）走
const ALLOWED_MODELS = new Set(['gemini-3.6-flash', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-5.6-sol', 'gemini-4-argon']);

export interface VideoPromptExpandRequest {
  /** generate_video：直接作为单镜头视频提示词；product_showcase：作为交给 AI 导演的创意要求 */
  mode: 'generate_video' | 'product_showcase';
  userPrompt?: string;
  productTitle?: string;
  focusPoints?: string[];
  imageUrl?: string;
  /** 合成海报原图地址（用于读取底栏细节特写小图与说明文字） */
  posterImageUrl?: string;
  /** 海报底栏结构化细节要求 */
  posterDetails?: Array<{ title: string; desc?: string }>;
  durationSeconds?: number;
  videoModelName?: string;
  supportsLastFrame?: boolean;
  directorModelKey?: string;
}

export interface VideoPromptExpandResult {
  prompt: string;
  suggestedFocusPoints: string[];
  model: string;
  usedImage: boolean;
  usedPosterDetails?: boolean;
}

export async function expandVideoPrompt(req: VideoPromptExpandRequest): Promise<VideoPromptExpandResult> {
  const model = ALLOWED_MODELS.has(req.directorModelKey || '') ? req.directorModelKey! : DEFAULT_MODEL;
  const duration = Number(req.durationSeconds) > 0 ? Math.round(Number(req.durationSeconds)) : 5;
  const focus = (req.focusPoints || []).filter(Boolean);
  const structuredDetails = (req.posterDetails || [])
    .filter(d => d && typeof d.title === 'string' && d.title.trim())
    .map(d => ({ title: d.title.trim(), desc: d.desc?.trim() || '' }));

  const visionBundle = await VideoSourceImageResolver.extractPosterVisionBundle(req.imageUrl, req.posterImageUrl);
  const heroVision = visionBundle.heroVisionDataUrl || null;
  const detailStripVision = visionBundle.detailStripVisionDataUrl || null;
  const hasPosterDetails = Boolean(detailStripVision || structuredDetails.length > 0);

  const posterDetailsText =
    structuredDetails.length > 0
      ? structuredDetails.map((d, i) => `${i + 1}. ${d.title}${d.desc ? `（${d.desc}）` : ''}`).join('；')
      : detailStripVision
      ? '见附图2（海报底部细节要求栏图片，请逐格识读其中的细节小图视觉特征与文字说明）'
      : '无单独海报底栏';

  const isDirect = req.mode === 'generate_video';
  const task = isDirect
    ? `把用户的想法与海报信息改写成一条可以直接交给图生视频模型的中文提示词。
核心设定（收到海报后：优先锁定主图场景 + 深度融合底栏细节画面切换与运镜）：
1. 锁定主图场景为唯一画面世界：以【附图1：场景主图（海报大图）】的真实空间环境、光影氛围与产品整体造型作为整段视频的唯一画面世界；严禁把整张排版海报的边框、底部多宫格贴片、色卡条或任何文字标题画入视频，也严禁要求保留图中文字。
2. 读取并转化海报底栏细节图片与运镜切换（拒绝呆板原地微移）：
   - ${hasPosterDetails ? '仔细读取并分析【海报底部细节要求】（附图2细节特写小图及下方细节列表）中每一格展示的具体部位、材质肌理（如织纹颗粒、皮面光泽、缝线走向）、造型弧度与五金质感，将它们全部转化为具体、生动的视觉文字并融入镜头调度！' : '仔细观察产品图中的核心造型、面料肌理、缝线与底座细节，融入有层次的镜头调度！'}
   - 结合 ${duration} 秒时长编排有节奏的画面景别切换与丝滑运镜衔接（绝不能只写呆板的平移 2%~3%）：从【场景主图】全景/中全景起幅（缓慢推镜或轻柔弧线运镜建立空间与产品整体气场） → ${duration <= 5 ? '顺势推近切入 1~2 个最核心海报细节的近景特写做浅景深掠拍' : '依次流畅切入或推进扫拍海报底栏所要求的各个细节特写画面，为每个细节匹配贴合其结构的具体运镜（如缓慢推近特写坐面肌理、浅景深横移扫过圆弧扶手曲线、低角度平移掠过金属脚光泽、顺势上摇展现分段靠背饱满轮廓）'} → 最后平滑切回或拉回主场景全景稳定收尾。
   - 所有细节特写镜头都发生在【场景主图】同一个真实空间与同一时段光影下（背景为该主场景的自然浅景深虚化，严禁跳成白墙或棚拍背景）。
3. ${req.supportsLastFrame ? '若用户明确要求演示电动伸展/躺平等机构动作且有尾帧支撑，可在功能段落锁定机位平滑过渡。' : '所选模型无尾帧约束时，产品本身保持静止不变形，依靠摄影机的景别切换、推拉与横摇掠光来赋予画面丰富的动态电影感。'}
4. 优化文字表现力：删掉“4K大片感”“高级感”等空泛套话，全部写成具象的部位名称、材质受光质感、景别转换与摄影机运镜轨迹；结尾收口保真约束：全画幅连续实景摄影画面，产品形状、比例、材质、颜色全程与场景主图一致，无海报排版分栏框、无贴片小图、无文字无水印。
5. 总长度 130~260 字，合成一段连贯流畅的中文描述，不要分点编号。`
    : `把用户的想法与海报信息改写成交给“AI 导演”的创意分镜要求（导演随后会据此规划多镜头切换与每镜英文提示词）。
核心设定（收到海报后：优先锁定主图场景 + 深度拆解底栏细节画面切换与运镜）：
1. 锁定主图场景：明确以【附图1：场景主图（海报大图）】的真实空间环境与光线作为全片统一的画面世界，忽略海报排版边框、底部贴片框与海报文字标题。
2. 深度融合海报底栏细节与运镜节奏：${hasPosterDetails ? '逐一读取并分析【海报底部细节要求】（附图2细节小图及细节列表）中的各个部位特征（材质纹理、造型弧度、五金/缝线工艺），明确写出开场主场景全景起幅后，按什么顺序切换哪些细节特写画面、每个细节用什么具体运镜方式（如推近特写、浅景深横移掠光、低机位平移、上摇等）去展现什么具体视觉质感，最后如何回到主场景收尾。' : '结合产品可见结构与卖点，规划从主场景全景到各关键细节特写的画面切换顺序与运镜方式。'}
3. 用具体、画面感强的中文撰写（单镜头参考时长 ${duration} 秒），删去空泛形容词，不要直接写英文提示词。
4. 总长度 100~220 字，一段连贯文字。`;

  const prompt = `你是家具电商视频的资深视觉导演与创意策划。${task}

【输入】
- 产品名（仅供参考）：${req.productTitle?.trim() || '未提供'}
- 用户原始描述：${req.userPrompt?.trim() || '未填写'}
- 用户已选展示重点：${focus.length > 0 ? focus.join('、') : '未选择'}
- 海报底部设定的细节要求：${posterDetailsText}
- 视频模型：${req.videoModelName || '未指定'}
- 镜头时长设定：${duration} 秒
${heroVision ? '- 附图1是【场景主图（海报大图）】，是视频唯一的空间环境与产品整体造型事实来源。' : '- 本次没有产品图片，只能依据文字，不要编造部件。'}
${detailStripVision ? '- 附图2是【海报底部细节要求栏】，请仔细读取其中每一格细节图片展示的部位、纹理质感与旁边的文字说明，将它们转化为具体的细节特写画面切换与运镜描述（注意：严禁把附图2的分栏排版框或文字本身画入视频）。' : ''}

另外，请${hasPosterDetails ? '优先提取海报底栏要求的各个细节（结合细节图观察优化为具体短语）并补充其他可见亮点，' : '根据图片'}输出 4~6 个具体可见的展示重点（每个 4~12 个中文字符，如“细密交织杂色坐面”“圆润包覆弧形扶手”“拉丝银色短柱金属脚”），不要写图中看不出的功能。

只输出 JSON（不要 Markdown 包裹）：
{"prompt": "改写后的具体提示词", "suggestedFocusPoints": ["卖点1", "卖点2"]}`;

  const config = await resolveApiConfig();
  if (!config.apiKey) throw new Error('未配置大模型 API Key，无法扩写');
  const baseUrl = config.baseUrl.replace(/\/+$/, '').replace(/\/(v1beta|v1)$/, '');
  const content: any = heroVision
    ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: heroVision } },
        ...(detailStripVision ? [{ type: 'image_url', image_url: { url: detailStripVision } }] : [])
      ]
    : prompt;

  let response: globalThis.Response | null = null;
  let lastError: any = null;
  for (let attempt = 1; attempt <= 2 && !response; attempt++) {
    try {
      response = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You write prompts for furniture e-commerce product videos. Output strictly valid JSON without markdown wrapping.' },
            { role: 'user', content }
          ],
          temperature: 0.5
        }),
        signal: AbortSignal.timeout(EXPAND_TIMEOUT_MS)
      });
    } catch (err: any) {
      lastError = err;
      console.warn(`[VideoPromptExpand] attempt ${attempt} failed:`, err?.cause?.code || err?.message);
      if (err?.name === 'TimeoutError') break; // 超时不重试，避免让用户等两倍时间
    }
  }
  if (!response) throw new Error(lastError?.name === 'TimeoutError' ? '扩写超时，请稍后重试' : '扩写请求失败，请检查网络后重试');
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`扩写模型返回错误 ${response.status}：${text.slice(0, 200)}`);
  }
  const data: any = await response.json();
  const raw: string = data?.choices?.[0]?.message?.content || '';
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('扩写模型没有返回可用结果');
  const parsed = JSON.parse(match[0]);
  const expanded = typeof parsed.prompt === 'string' ? parsed.prompt.trim() : '';
  if (!expanded) throw new Error('扩写模型没有返回可用结果');
  const suggested: string[] = Array.isArray(parsed.suggestedFocusPoints)
    ? parsed.suggestedFocusPoints
        .map((p: any) => String(p || '').trim())
        .filter((p: string) => p.length >= 2 && p.length <= 20)
        .slice(0, 6)
    : [];
  return { prompt: expanded, suggestedFocusPoints: suggested, model, usedImage: Boolean(heroVision), usedPosterDetails: hasPosterDetails };
}
