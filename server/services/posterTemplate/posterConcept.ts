import type { DetailTarget } from './detailCrop';
import type { TitleSide } from './templateA';
import { CHAT_FALLBACK_MODELS, chatCompletionText } from './chatFallback';
import { COPY_TONE, INSPIRATION_RULE, SOFA_EYE, SUBTITLE_RULE, detailDescRule, detailTitleRule } from './sofaCopyStyle';
import { directionSetting, isLivingTier, LIVING_TIER_BRIEF, LIVING_TIER_PERSON, LIVING_TIER_SCALE, LivingTier, findSceneDirection, findSceneFraming, findSceneStaging, hintNamesScene, PRODUCT_ANGLE_RULE, isScenePreference, namesCollide, overusedNameChars, pickSceneCandidates, pickSceneFraming, pickSceneStaging, pickSceneTime, recentSceneDirections, rememberPosterName, rememberSceneDirection, reserveSceneCandidates, SCENE_PREFERENCE_BRIEF, SceneDirection, SceneFraming, ScenePreference, SceneStaging } from './sceneDirections';
import { pillowSeatLine, ProductState, productStatePromptLines, tableSpotLine } from './productState';
import { CreativeAngle, findCreativeAngle, pickCreativeAngle } from './creativeAngles';
import { CONCEPT_TABLE_PLACEMENT, coffeeTableCandidatesRule, coffeeTableRule, CoffeeTableStyle, findCoffeeTableStyle, pickCoffeeTableCandidates, stripTableOffset, tablePlacement } from './coffeeTables';
import { CatalogCoffeeTable, catalogCandidatesRule, catalogTableHeroRule, CoffeeTableSeries, findCatalogTable } from './coffeeTableCatalog';


/** 抱枕颜色要和沙发区分开：同色同明度的抱枕会和沙发糊成一片，看不出层次 */
export const PILLOW_RULE =
  '一对同款带图案的抱枕，颜色必须和沙发面料明显区分开（不要和沙发同色系、同明度），用和场景配色呼应的点缀色或对比色，如米白、燕麦、驼色、焦糖、陶土、雾蓝、墨绿与金色等，图案清晰（几何、线条、植物纹等）；和沙发放在一起要协调、有层次。';

/**
 * 功能卖点标注（按摩、加热、律动等）：不交给生图模型画——它一画透视、按摩球、符号和中文标注，
 * 沙发就会被重画变形、字也是乱码。生图只出干净的场景，符号和标注由排版时用矢量图形 + 真实字体叠加（functionOverlay.ts）。
 */
export type FunctionEffectKind = 'massage' | 'heat' | 'rhythm' | 'recline' | 'feature';
export const FUNCTION_EFFECT_KINDS: FunctionEffectKind[] = ['massage', 'heat', 'rhythm', 'recline', 'feature'];
export const MAX_FUNCTION_EFFECTS = 4;

export interface FunctionEffect {
  kind: FunctionEffectKind;
  /** 2–6 字，如“柔性按摩” */
  label: string;
  /** 一句短说明，如“双球上下揉按” */
  desc: string;
  /** 给视觉定位用：符号画在沙发哪个部位 */
  locate: string;
}

const FUNCTION_WORD_RE = /按摩|揉按|加热|发热|恒温|热敷|律动|震动|振动|电动|躺平|零重力|USB|无线充/i;

/** 用户要求里提到了要展示的功能（按摩、加热、律动等） */
export function wantsFunctionEffects(hint: string | undefined): boolean {
  return Boolean(hint && FUNCTION_WORD_RE.test(hint));
}

const EFFECT_LOCATE: Record<FunctionEffectKind, string> = {
  massage: '沙发靠背中部（靠背正面、人物背后的那块靠背区域）',
  heat: '沙发座位的座面（坐垫上表面）',
  rhythm: '沙发座位下方的底座与座垫前沿',
  recline: '沙发伸出的脚踏',
  feature: '沙发扶手'
};

/** 不画功能示意时，把场景 / 道具 / 人物描述里的透视、符号、标注句段去掉，免得出图模型照着画 */
export function stripEffectMentions(text: string): string {
  const re = /透视|剖面|X\s*光|内部结构|按摩球|按摩头|符号|图标|箭头|波纹|声波|热浪|热气|光圈|光环|标注|示意|字样|文字/i;
  if (!re.test(text)) return text;
  return text
    .split(/(?<=[，；。、,;])/)
    .filter(seg => !re.test(seg))
    .join('')
    .replace(/[，；、,;]+$/, '');
}

export function sanitizeFunctionEffects(raw: unknown): FunctionEffect[] {
  if (!Array.isArray(raw)) return [];
  const out: FunctionEffect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as any;
    const kind: FunctionEffectKind = FUNCTION_EFFECT_KINDS.includes(r.kind) ? r.kind : 'feature';
    const label = typeof r.label === 'string' ? r.label.trim().slice(0, 6) : '';
    if (!label) continue;
    const desc = typeof r.desc === 'string' ? r.desc.trim().slice(0, 14) : '';
    const locate = typeof r.locate === 'string' && r.locate.trim() ? r.locate.trim().slice(0, 60) : EFFECT_LOCATE[kind];
    out.push({ kind, label, desc, locate });
    if (out.length >= MAX_FUNCTION_EFFECTS) break;
  }
  return out;
}

/**
 * 功能位打开或画面里有人物时只放 1 个抱枕，放在离打开座位 / 人物最远的那一端（12-12 岩序：人物半躺在右侧功能位，
 * 主场景提示词仍要“一对抱枕”，一个抱枕就落在了人物旁边的座位上）。脚托没打开、没有人物时照旧一对。
 */
export function singlePillowRule(seatLine: string, hasPerson: boolean): string {
  const where = seatLine || (hasPerson ? '离人物最远的那一端座位靠扶手的一侧' : '离打开的功能位最远的那一端座位靠扶手的一侧');
  return (
    `整张沙发只放 1 个带图案的抱枕，放在${where}。` +
    '脚托伸出的那个座位、和它相邻的座位、它那一侧的扶手上都不放抱枕' + (hasPerson ? '，人物身边、身后、腿上也不放' : '') + '；不要放第二个抱枕、靠垫或毯子。' +
    '抱枕颜色必须和沙发面料明显区分开（不要和沙发同色系、同明度），用和场景配色呼应的点缀色或对比色，图案清晰（几何、线条、植物纹等）。'
  );
}

/** 场景 / 道具里写的“一对抱枕”改成“一个”，保留颜色和图案描述 */
export function toSinglePillow(text: string): string {
  return String(text || '').replace(/(一对|两个|两只|一双|2 ?个)(同款)?([^，。；,;]{0,24}?(抱枕|靠枕|靠垫))/g, '一个$3');
}

/** 单椅（单人沙发、功能单椅、休闲椅）默认不放抱枕：座位本来就小，加抱枕会挡住造型、改变产品原样 */
export const NO_PILLOW_RULE = '这款是单椅：整个画面里都不要出现抱枕、靠垫或毯子——座位上、扶手上、地毯上、地面上、茶几旁都不放（参考图里有抱枕也不要画）；座面和靠背保持产品图原样。';

const SINGLE_SEAT_QUESTION = '图中这件家具是不是单人座（只有一个座位，如单人沙发、功能单椅、躺椅、休闲椅）？两个及以上座位的沙发回答“否”。只回答 “是” 或 “否”。';

/** 单独问一次视觉模型“是不是单椅”（构思 JSON 里的 singleSeat 字段模型常常顺手填 false，不可靠）；看不了时返回 null */
async function askSingleSeat(image: { data: string; mimeType: string }, userId: string): Promise<boolean | null> {
  try {
    const r = await withDeadline(
      chatCompletionText({
        prompt: SINGLE_SEAT_QUESTION,
        images: [{ mimeType: image.mimeType || 'image/jpeg', data: image.data.replace(/^data:[^;]+;base64,/, '') }],
        temperature: 0,
        userId,
        timeoutMs: SINGLE_SEAT_TIMEOUT_MS
      }),
      SINGLE_SEAT_TIMEOUT_MS,
      '单椅判断'
    );
    if (/^\s*是/.test(r.text)) return true;
    if (/^\s*否/.test(r.text)) return false;
    return null;
  } catch (err: any) {
    console.warn('[PosterConcept] 单椅判断失败，按构思结果处理:', err?.message || err);
    return null;
  }
}

/** 说明是多座沙发 / 组合的字眼：出现时 DNA 里的“单人位、单人功能位”只是其中一个座位 */
const MULTI_SEAT_RE = /双人|三人|四人|多人|[2-9２-９]\s*人|[二三四五]\s*人位|[1-9]\s*[+＋]\s*[1-9]|组合|转角|L\s*型|模块|贵妃位|sectional|loveseat|[2-9]\s*-?\s*seat/i;

const SINGLE_SEAT_RE = /单椅|单人|单位沙发|1\s*人位|一人位|休闲椅|功能椅|躺椅|摇椅|老虎椅|贵妃椅|懒人椅|按摩椅|armchair|recliner|lounge\s*chair|accent\s*chair/i;

/** DNA 的品类 / 名称是否说明这是单椅 */
export function isSingleSeatDna(dna: any): boolean {
  if (!dna) return false;
  const text = [dna.subcategory, dna.category, dna.name, dna.productName].filter(x => typeof x === 'string').join(' ');
  // “2+1 模块式功能沙发组合（双人座模块＋右侧单人功能位）”里的“单人”说的是其中一个座位，不是单椅（12-09 霞栖、悬衡）
  if (MULTI_SEAT_RE.test(text)) return false;
  return SINGLE_SEAT_RE.test(text);
}

/** 用户要求里是否明确要抱枕（“不要抱枕”不算） */
export function wantsPillow(hint: string | undefined): boolean {
  if (!hint) return false;
  const text = hint.replace(/(不要|不需要|不用|去掉|去除|删掉|无|没有|别)(放|加|出现)?(任何)?(抱枕|靠枕|靠垫)/g, '');
  return /抱枕|靠枕|靠垫/.test(text);
}

/** 不放抱枕时，把模型在场景 / 道具描述里顺手写的抱枕句段去掉，免得出图模型又画上去 */
export function stripPillowMentions(text: string): string {
  if (!/抱枕|靠枕|靠垫/.test(text)) return text;
  return text
    .split(/(?<=[，；。、,;])/)
    .filter(seg => !/抱枕|靠枕|靠垫/.test(seg))
    .join('')
    .replace(/[，；、,;]+$/, '');
}
/**
 * 海报概念：命名 → 意象 → 场景 / 道具 / 配色 → 细节部位 → 文案。
 * 参考海报好看的关键是整张图都在呼应名字（银弧 → 银色弧形建筑与不锈钢茶几，月弧 → 月球基地窗景），
 * 所以先单独把这条链想清楚，再拿去出图和排版。
 */

export interface PosterDetailConcept extends DetailTarget {
  /** 4–6 字，如“弧面扶手” */
  title: string;
  /** “A · B”，如“圆润包覆 · 分割缝线”；用户给了设计要求时可以是一两句更详细的工艺解读 */
  desc: string;
  /** 用户附图里拍的就是这个部位时，填附图序号（从 1 起）：细节格直接用这张实拍，不从生成图里裁 */
  photo?: number;
}

/** 用户随消息附的图各自是什么：detail=产品局部实拍，product=同款整图其他角度，scene=参考海报/场景图 */
export type AttachmentRole = 'detail' | 'product' | 'scene' | 'ignore';

export interface PosterConcept {
  name: string;
  subtitle: string;
  inspiration: string;
  /** 名字背后的意象，一句话 */
  idea: string;
  /** 主场景画面描述（给生图模型） */
  scene: string;
  /** 标志性空间结构：占据画面上半部、一眼能记住的大尺度造型 */
  signature: string;
  /** 场景配色：2–3 个主色，以及它们和产品色的关系（呼应 / 对比） */
  palette: string;
  /** 远景：窗外或空间尽头看到什么 */
  vista: string;
  /** 时间与光线 */
  lighting: string;
  /** 茶几、摆件、地毯、抱枕等如何呼应命名 */
  props: string;
  /** 产品图上真实带有的包装膜 / 品牌标识（位置、颜色、图案）；图里没有就是空串，出图时据此决定保留还是不画 */
  packaging: string;
  /** 底部细节栏底色：深色场景配深色栏（如弧光的藏蓝），否则用浅色 */
  stripColor: string;
  accentColor: string;
  titleSide: TitleSide;
  details: PosterDetailConcept[];
  /** 本次采用的场景方向（见 sceneDirections.ts），由模型从候选里按卖点挑选 */
  /** 本次茶几：文字款式库的 id（见 coffeeTables.ts），或产品选了配套系列时素材库里的真实商品 ct-商品编码（见 coffeeTableCatalog.ts） */
  tableStyle?: string;
  sceneDirection?: string;
  /** 本次创意切入角度（见 creativeAngles.ts） */
  angle?: string;
  /** 这张海报围绕的产品卖点，一句话 */
  sellingPoint?: string;
  /** 画面的主要视觉元素（3–5 个名词），给下一张避免重复 */
  keyElements?: string[];
  /** 产品图里功能位是打开的（脚踏伸出 / 靠背后仰 / 头枕升起） */
  functionOpen?: boolean;
  /** 画面里的人物（功能位打开时安排一位在使用）；没有人物为空串 */
  person?: string;
  /** 产品是单椅（只有一个座位） */
  singleSeat?: boolean;
  /** 画面放不放抱枕：单椅默认 false（用户明确要抱枕除外）；旧概念没有这个字段时按 DNA 判断 */
  pillows?: boolean;
  /** 要在主场景上标注的功能（按摩、加热、律动…）：排版时叠加矢量符号与真实字体标注，生图不画 */
  functionEffects?: FunctionEffect[];
  /** 用户附图的角色，顺序与附图一致 */
  attachmentRoles?: AttachmentRole[];
  /** 版式：standard = 模板 A；dual = 单椅双场景功能海报（模板 D，见 singleChairPoster.ts） */
  layout?: PosterLayout;
  /** dual 版式的第二张整图：用户附图序号（从 1 起），同一款单椅的另一种状态（功能位打开 / 人物使用） */
  secondProduct?: number;
  /** 用户要求画在产品上的配件，如“右侧扶手外侧收纳袋里插着一个黑色遥控器”；没有为空串 */
  productExtras?: string;
  /** 本次地面与前景（sceneDirections.ts 的 SCENE_STAGINGS），出图的 [构图] 按它写 */
  staging?: string;
  /** 本次机位与构图（SCENE_FRAMINGS） */
  framing?: string;
  /** 背景偏向选了室内高 / 中 / 低（贵族 / 绅士 / 美居调性的真实客厅）：出图按客厅写，人物服装按档位 */
  livingTier?: LivingTier;
}

/** 整张画布（所有产品）出过的海报：场景、地面、机位、命名都避开，画布存着，服务重启也不丢 */
export interface CanvasUsedPoster {
  name?: string;
  sceneDirection?: string;
  staging?: string;
  framing?: string;
}

export function sanitizeCanvasUsed(raw: unknown): CanvasUsedPoster[] {
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
  return raw
    .filter(u => u && typeof u === 'object')
    .slice(-60)
    .map((u: any) => ({ name: str(u.name, 8), sceneDirection: str(u.sceneDirection, 40), staging: str(u.staging, 40), framing: str(u.framing, 40) }));
}

export type PosterLayout = 'standard' | 'dual';

/** 同一产品已经出过的海报概念：新概念要避开这些命名、角度、卖点与视觉元素 */
export interface UsedPosterConcept {
  name: string;
  idea?: string;
  tableStyle?: string;
  sceneDirection?: string;
  angle?: string;
  sellingPoint?: string;
  keyElements?: string[];
}

export interface PosterConceptInput {
  /** 请求到达服务端的时间：构思时限从这里算起（读图、拼茶几目录也算在内），不传就从开始构思算 */
  startedAt?: number;
  dna?: any;
  /** 产品图（data URL 或纯 base64），让模型看得到真实造型 */
  productImage?: { data: string; mimeType: string };
  /** 用户给的参考海报 / 参考图：场景、光线、配色、氛围按它来，版式仍按 4/3 固定版式 */
  referenceImage?: { data: string; mimeType: string };
  /** 用户随消息附的图（产品局部实拍、其他角度、参考图都可能），由模型逐张判断用途 */
  attachments?: Array<{ data: string; mimeType: string }>;
  /** 用户补充要求，如“偏未来感”“用湖景” */
  hint?: string;
  /** 已有企划的主题或卖点，作为参考 */
  planContext?: string;
  /** 同一产品已出过的概念（旧 → 新），用于避免重名、重复场景 */
  used?: UsedPosterConcept[];
  /** 本次指定的场景方向（指定了就只用它） */
  sceneDirection?: SceneDirection;
  /** 本次茶几款式；不传时按这款产品用过的款式轮换（用户要求里提到茶几时不强加） */
  tableStyle?: CoffeeTableStyle;
  /** 给模型挑的茶几候选（按场景配色挑一款）；指定了 tableStyle 时不用 */
  tableCandidates?: CoffeeTableStyle[];
  /** 产品节点选了茶几配套系列：从这个系列的真实茶几里挑（sheet 是带编号的目录图），优先于 tableStyle / tableCandidates */
  tableCatalog?: { series: CoffeeTableSeries; items: CatalogCoffeeTable[]; sheet: { data: string; mimeType: string } };
  /** 给模型挑选的候选场景方向（不同类别）；不传时按轮换自动选 */
  sceneCandidates?: SceneDirection[];
  /** 本次时刻与天气（sceneDirections.ts 的 SCENE_TIMES 轮换），lighting 按它写 */
  sceneTime?: string;
  /** 本次地面与前景（不传时轮换），props 里的地面 / 地毯按它写 */
  sceneStaging?: SceneStaging;
  /** 本次机位（不传时轮换），存进 concept.framing 给出图用 */
  sceneFraming?: SceneFraming;
  /** 整张画布出过的海报（所有产品） */
  canvasUsed?: CanvasUsedPoster[];
  /** 产品节点“背景偏向”：室内建筑 / 户外；不填两类都轮换。要求里自己说了场景或有参考图时不管它 */
  scenePreference?: ScenePreference;
  /** 命名里避开的字（最近用得多的），不传时按用户近期命名算 */
  avoidNameChars?: string[];
  /** 本次创意切入角度；不传时按轮换自动选 */
  angle?: CreativeAngle;
  /** 底部细节格数（3–6），默认 3 */
  detailCount?: number;
  /** attachments 里前几张是用户在产品节点“细节图”窗口上传的细节实拍 */
  detailPhotoCount?: number;
  /** 用户在产品节点里录入的文案：原样使用，没录入的部分才由模型写 */
  fixedCopy?: PosterFixedCopy;
  /**
   * 用户点了“单椅功能海报”：固定走 dual 版式，不再让模型判断是不是单椅。
   * secondProduct = 第二张整图在 attachments 里的序号（从 1 起）；0 = 用户没指定，让模型从附图里认。
   */
  forceDual?: { secondProduct: number };
}

/**
 * 用户在产品节点录入的海报文案（上传素材时一起填）。原样上海报，不改写；空着的由模型按规则写。
 * photoDetails 按细节实拍的序号（与 attachments 前 detailPhotoCount 张一一对应）；
 * otherDetails 给没有实拍、由主场景裁切的格子，按顺序用。
 */
export interface PosterFixedCopy {
  name?: string;
  subtitle?: string;
  inspiration?: string;
  photoDetails?: Array<{ photo: number; title?: string; desc?: string }>;
  otherDetails?: Array<{ title?: string; desc?: string }>;
}

const FIXED_LIMITS = { name: 4, subtitle: 16, inspiration: 32, title: 7, desc: 40 };

/** 清洗前端传来的录入文案：去空白、截上限、丢掉空项 */
export function sanitizeFixedCopy(raw: any): PosterFixedCopy | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = (v: unknown, max: number) => (typeof v === 'string' ? Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '');
  const pair = (d: any) => ({ title: t(d?.title, FIXED_LIMITS.title), desc: t(d?.desc, FIXED_LIMITS.desc) });
  const out: PosterFixedCopy = {};
  const name = t(raw.name, FIXED_LIMITS.name);
  const subtitle = t(raw.subtitle, FIXED_LIMITS.subtitle);
  const inspiration = t(raw.inspiration, FIXED_LIMITS.inspiration);
  if (name) out.name = name;
  if (subtitle) out.subtitle = subtitle;
  if (inspiration) out.inspiration = inspiration;
  const photoDetails = (Array.isArray(raw.photoDetails) ? raw.photoDetails : [])
    .map((d: any) => ({ photo: Math.round(Number(d?.photo)), ...pair(d) }))
    .filter((d: any) => d.photo >= 1 && d.photo <= MAX_DETAIL_CELLS && (d.title || d.desc))
    .slice(0, MAX_DETAIL_CELLS);
  const otherDetails = (Array.isArray(raw.otherDetails) ? raw.otherDetails : []).map(pair).filter((d: any) => d.title || d.desc).slice(0, MAX_DETAIL_CELLS);
  if (photoDetails.length) out.photoDetails = photoDetails;
  if (otherDetails.length) out.otherDetails = otherDetails;
  return Object.keys(out).length ? out : undefined;
}

/**
 * 把录入文案盖到模型结果上（模型偶尔会改写，这里兜底保证原样）。
 * 实拍格按 details[].photo 对应；模型没给 photo 时，前 detailPhotoCount 格按顺序当实拍格。
 */
export function applyFixedCopy(concept: PosterConcept, fixed: PosterFixedCopy | undefined, detailPhotoCount = 0): void {
  if (!fixed) return;
  if (fixed.name) concept.name = fixed.name;
  if (fixed.subtitle) concept.subtitle = fixed.subtitle;
  if (fixed.inspiration) concept.inspiration = fixed.inspiration;
  const byPhoto = new Map((fixed.photoDetails || []).map(d => [d.photo, d]));
  const others = [...(fixed.otherDetails || [])];
  concept.details.forEach((d, i) => {
    const photo = d.photo || (i < detailPhotoCount ? i + 1 : 0);
    const copy = photo ? byPhoto.get(photo) : others.shift();
    if (!copy) return;
    if (copy.title) d.title = copy.title;
    if (copy.desc) d.desc = copy.desc;
  });
}

function fixedCopyBlock(input: PosterConceptInput): string {
  const f = input.fixedCopy;
  if (!f) return '';
  const lines: string[] = [];
  if (f.name) lines.push(`- 命名（name）：「${f.name}」——场景、意象、道具都围绕这个名字来构思`);
  if (f.subtitle) lines.push(`- 副标题（subtitle）：「${f.subtitle}」`);
  if (f.inspiration) lines.push(`- 灵感小字（inspiration）：「${f.inspiration}」`);
  for (const d of f.photoDetails || []) {
    lines.push(`- 附图${d.photo}那一格：${d.title ? `标题「${d.title}」` : '标题你来写'}；${d.desc ? `正文「${d.desc}」` : '正文你来写'}`);
  }
  (f.otherDetails || []).forEach((d, i) => {
    lines.push(`- 没有实拍的第 ${i + 1} 个细节格：${d.title ? `标题「${d.title}」` : '标题你来写'}；${d.desc ? `正文「${d.desc}」` : '正文你来写'}（部位按这段文字选）`);
  });
  if (!lines.length) return '';
  return ['', '[用户已录入的文案（一字不改，原样填进对应字段；其余没录入的按下面的规则写，风格和它们统一）]', ...lines, ''].join('\n');
}

export const MIN_DETAIL_CELLS = 3;
export const MAX_DETAIL_CELLS = 6;
export function clampDetailCount(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_DETAIL_CELLS, Math.max(MIN_DETAIL_CELLS, v)) : MIN_DETAIL_CELLS;
}

/**
 * 构思同时发给这两个对话模型，谁先返回可用 JSON 就用谁，另一个立即取消。
 * 以前先走 gemini 原生通道（网关没开通，实际是 gpt-6.1-sol、gpt-6-sol 各等 75 秒）再兜底 astra，
 * 慢的时候一次构思 3–4 分钟；并发后正常 1 分钟左右，多花一次文本调用（约 ￥0.05–0.13）。
 */
export const CONCEPT_RACE_MODELS = ['gpt-6-astra', 'gpt-6.1-sol'];
/** 两个都失败时，剩余时间里再试一次的模型 */
export const CONCEPT_BACKUP_MODELS = CHAT_FALLBACK_MODELS.filter(m => !CONCEPT_RACE_MODELS.includes(m));
/** 构思 JSON 较长（细节多时 3000+ token，sol 还会算上推理），给足输出上限，免得被截断 */
const CONCEPT_MAX_TOKENS = 12_000;
/**
 * 构思一次最多等多久，从请求到达算起（读图、拼茶几目录、撞名重试都在内）：
 * 云端单次请求 300 秒上限，超了浏览器只报 Failed to fetch。
 */
export const CONCEPT_BUDGET_MS = 240_000;
/** 剩余时间不够一次对话模型构思就不再试 */
const CONCEPT_MIN_FALLBACK_MS = 20_000;
/** 撞名重新构思至少要剩这么多时间，不够就接受撞名的那版 */
const CONCEPT_COLLISION_RETRY_MIN_MS = 60_000;
/** “是不是单椅”只是辅助判断，最多等 40 秒 */
const SINGLE_SEAT_TIMEOUT_MS = 40_000;

/** 同时跑几个任务，取第一个成功的结果并取消其余；全部失败时抛最后一个错误 */
export async function raceFirstSuccess<T>(tasks: Array<(signal: AbortSignal) => Promise<T>>): Promise<T> {
  const controllers = tasks.map(() => new AbortController());
  try {
    return await Promise.any(tasks.map((t, i) => t(controllers[i].signal)));
  } catch (err: any) {
    const errors: any[] = err instanceof AggregateError ? err.errors : [err];
    throw errors[errors.length - 1] ?? err;
  } finally {
    controllers.forEach(c => c.abort(new Error('另一个模型已先给出结果')));
  }
}

/** p 在 ms 内没结果就按超时失败（底层请求自己的超时 / 网络重试可能更长，这里统一兜住） */
export function withDeadline<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} ${Math.round(ms / 1000)} 秒内没有响应`)), Math.max(0, ms));
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

const DEFAULT_DETAILS: PosterDetailConcept[] = [
  { key: 'armrest', locate: '沙发离镜头最近一侧的完整扶手（从扶手顶面到落地处、从前端到与靠背相接处，整只扶手都在框内）', title: '饱满软包扶手', desc: '饱满扶手柔软包裹，倚靠自然放松。' },
  { key: 'backrest', locate: '离镜头最近的一个座位的靠背，含缝线与分段结构', title: '分段软包靠背', desc: '分段软包贴合背部，久坐也舒展。' },
  { key: 'foot', locate: '沙发底部一个完整露出的沙发脚（能看到从底座到地面的完整形状，前面没有茶几、摆件、地毯边遮挡），连带一小段沙发底座', title: '稳固沙发脚', desc: '沙发脚稳稳落地，简约耐看。' },
  { key: 'seat', locate: '离镜头最近的一个座包，含座面与前沿的缝线', title: '饱满座包', desc: '座包饱满回弹，窝着看书不累。' },
  { key: 'side', locate: '沙发离镜头最近一侧的侧面整体轮廓', title: '利落侧面轮廓', desc: '侧面线条利落，比例舒展耐看。' },
  { key: 'stitch', locate: '靠背或座包上一段清晰的缝线与面料纹理特写', title: '细密车缝面料', desc: '车缝平整细密，抚过触感温润。' }
];

function describeDna(dna: any): string {
  if (!dna) return '（无 DNA 数据，请以产品图为准）';
  const list = (v: any) => (Array.isArray(v) ? v.map((x: any) => (typeof x === 'string' ? x : `${x?.name || ''}：${x?.description || x?.rule || ''}`)).join('；') : String(v || ''));
  return [
    `品类：${dna.subcategory || dna.category || '沙发'}`,
    `主色：${dna.primaryColor || '以图为准'}；辅色：${list(dna.secondaryColors) || '无'}`,
    `材质：${list(dna.materials) || '以图为准'}`,
    `风格：${list(dna.style) || '以图为准'}`,
    `结构特征：${list(dna.structuralFeatures) || '以图为准'}`,
    `锁定规则：${list(dna.lockedFeatures) || '无'}`
  ].join('\n');
}

/** 发给模型的图片顺序：产品图 → 参考图 → 用户附图 */
function imageOrderBlock(input: PosterConceptInput): string {
  const lines: string[] = [];
  let n = 0;
  if (input.productImage) lines.push(`第${++n}张：产品图（要做海报的这款沙发，造型、颜色、面料以它为准）`);
  if (input.referenceImage) lines.push(`第${++n}张：用户指定的参考图（只学场景与氛围）`);
  (input.attachments || []).forEach((_, i) => lines.push(`第${++n}张：用户附图${i + 1}`));
  if (input.tableCatalog) lines.push(`第${++n}张：茶几目录（${input.tableCatalog.items.length} 款真实茶几商品，只用来挑茶几）`);
  if (lines.length < 2) return '';
  return `\n[图片顺序]\n${lines.join('\n')}\n`;
}

function attachmentBlock(input: PosterConceptInput): string {
  const k = (input.attachments || []).length;
  if (k === 0) return '';
  return [
    '',
    `[用户附图（共 ${k} 张，逐张看清楚再用）]`,
    '逐张判断用途，写进 attachmentRoles（顺序与附图一致）：',
    '- "detail"：这款产品某个部位的实拍特写（扶手、靠背、拉点、沙发脚、侧面、面料纹理等）。用户常因为整图生成后造型会变形才补拍细节：用它读懂真实造型、结构和工艺，文案按它写；底部细节格如果正好是这个部位，details[].photo 填这张附图的序号（从 1 起），细节格会直接用这张实拍。',
    '- "product"：同一款产品的其他角度整图，只用来理解造型。',
    '- "scene"：参考海报、场景或氛围图（里面的沙发不是这款产品），主场景的空间、光线、配色按它来。',
    '- "ignore"：和这次海报无关的图。',
    ...(input.detailPhotoCount
      ? [`- 其中附图1～附图${Math.min(input.detailPhotoCount, k)} 是用户在“细节图”窗口专门上传的产品细节实拍：attachmentRoles 一律填 "detail"，每张各对应底部一格（details[].photo 填它的序号），文案按实拍里的部位写。`]
      : []),
    '先逐张写清每张附图实际拍到的是哪个部位，写进 attachmentParts（如 ["整只扶手","拉点分段靠背","扶手与沙发脚"]），再据此填 details[].photo：只按图片内容对应，用户文字里的“图二 / 图四”可能写错，不能按图号硬套；同一张附图最多给一格，没有哪张附图拍到这个部位就填 0。',
    ''
  ].join('\n');
}

function hintBlock(hint: string | undefined): string {
  if (!hint) return '';
  return [
    '',
    '[用户要求（逐条满足，优先级最高，和下面的通用规则冲突时以用户为准）]',
    hint,
    '落实方式：',
    '- 命名：用户规定了字数或命名方式（如“四字以内”“参考顾家、乐至宝的产品命名，如赫兹、云舒”）就照做，名字要贴合沙发和场景；用户举的例子只是风格参考，不要直接用。',
    '- 用户点名要展示的部位（如“完整扶手”“拉点分段式靠背”“沙发角”），底部细节格就是这几个部位，顺序按用户说的；要求“完整”的部位，locate 里写明整个部位都要框进去。',
    '- 用户要求更详细的设计 / 工艺解读时，desc 写到字数上限：具体解读这个部位的造型和工艺（如包覆方式、缝线、拉点、分段、弧度、脚的材质与形状），只写图里看得见的，不编参数；仍然一两句写完，不要“不仅…还…”“…的同时…”这种长句。',
    '- 用户对场景、色调、道具、抱枕的要求（如“两个相同的带图案抱枕”）都要写进 scene / props；用户明确要抱枕时，单椅也照放。',
    ''
  ].join('\n');
}

function tableRuleFor(input: PosterConceptInput): string {
  if (input.tableCatalog) {
    const used = (input.used || []).map(u => u.tableStyle).filter((x): x is string => Boolean(x));
    return catalogCandidatesRule(input.tableCatalog.series, input.tableCatalog.items, used);
  }
  return input.tableStyle || !input.tableCandidates?.length ? coffeeTableRule(input.tableStyle, CONCEPT_TABLE_PLACEMENT) : coffeeTableCandidatesRule(input.tableCandidates);
}

function functionEffectBlock(input: PosterConceptInput): string {
  if (!wantsFunctionEffects(input.hint)) return '';
  return `[功能标注（用户要求展示功能时必须遵守）]
用户要求展示的功能（如背部按摩、座位加热、律动），写进 functionEffects，每个功能一项，最多 ${MAX_FUNCTION_EFFECTS} 项：
- kind：massage（按摩）/ heat（加热）/ rhythm（律动、震动）/ recline（电动躺、脚踏）/ feature（其他）。
- label：2–6 字，如“柔性按摩”“座位加热”“律动放松”；desc：6–12 字，写清这个功能怎么工作，如“双球上下揉按”“恒温暖意舒缓”“随乐律动按摩”。
- locate：符号放在沙发哪个部位，如“沙发靠背中部（人物背后）”“座位座面”“座位下方底座”。
这些功能效果会在排版时用矢量动效符号叠加到对应部位上（按摩画成靠背上的透视窗和两颗上下移动的按摩球，加热画成热浪，律动画成波纹），不加文字标注；label / desc 只用来记录是哪个功能，locate 要写准部位，符号就画在那里。
所以 scene、props、person 里一律不要写透视、剖面、按摩球、符号、图标、箭头、波纹、热浪、光圈、标注或任何文字——主场景只要一张干净真实的照片，沙发外观和产品图完全一致；用户要的人物照常写进 person（姿态放松，自然靠在靠背上）。
`;
}

/** 单椅 + 第二张整图（功能位打开 / 另一种状态）时改用双场景版式；只有带附图时才可能 */
function dualLayoutBlock(input: PosterConceptInput): string {
  const k = (input.attachments || []).length;
  if (!k) return '';
  const forced = input.forceDual;
  const fixed = forced && forced.secondProduct >= 1 && forced.secondProduct <= k ? forced.secondProduct : 0;
  const rule = !forced
    ? '如果产品是单椅（只有一个座位），而且用户附图里有同一款产品的另一张整图、状态和产品图明显不同（功能位打开 / 躺平 / 脚踏伸出），layout 输出 "dual"，secondProduct 填那张附图的序号（从 1 起），它的 attachmentRoles 填 "product"；和产品图同一状态的重复整图不算。其余情况 layout 输出 "standard"，secondProduct 填 0。'
    : fixed
      ? `用户已指定做单椅双场景功能海报：layout 必须输出 "dual"，singleSeat 输出 true；附图${fixed} 是同款另一种状态的整图（功能位打开 / 有人使用），secondProduct 填 ${fixed}，它的 attachmentRoles 填 "product"，不当细节格用。`
      : '用户已指定做单椅双场景功能海报：layout 必须输出 "dual"，singleSeat 输出 true；从附图里找出同一款产品另一种状态的整图（功能位打开 / 躺平 / 脚踏伸出 / 有人坐着），secondProduct 填它的序号（从 1 起），attachmentRoles 填 "product"；实在没有这样的整图才填 0。';
  return `[双场景版式（单椅 + 第二张整图时用）]
${rule}
dual 版式（4:3）：左半是产品图的竖幅主场景（不放人物，标题在上方居中，椅子上叠加功能符号）；右侧是取自产品色的深色面板，放第二张整图的同场景画面（用户要求的人物在上面放松地坐或躺）、3 个圆形细节特写和一列功能清单。dual 时：
- 两张画面是同一个场景：scene 写成能同时容纳两张画面的同一处地方（左边竖幅、右边横幅），高级、电影感、空间纵深，配色与产品色和谐；单椅不配茶几，可以有一块低矮的石台或边几。
- 命名：用户要求的字数与风格优先（如四字以内、和按摩有关、参考顾家 / 乐至宝的产品命名）；subtitle 改为一句完整的话，10–16 字，句号结尾，如“背部按摩，把休息调回自己的节奏。”。
- details 正好 3 项，依次是：靠背（含按摩）、扶手与侧面（含收纳袋）、座面（拉点 / 分段，含加热律动）；用户点名了别的部位就按用户的顺序。
- details 的 title 改为 4–7 字、直接说出部位与设计，如“分段按摩靠背”“弧形扶手与侧袋”“双拉点座面”；desc 写两句，每句 10–15 字、句号结尾：第一句解析造型与工艺（缝线、包覆、拉点、弧度、收边），第二句写功能或使用时的注意点（如“背内滚轮揉按，作用区见透视。”“侧袋收纳遥控器，坐着也能随手取用。”）；只写图里看得见的，不编参数。
- 带遥控器等配件的部位（如侧袋里的遥控器）photo 填 0：细节要从主场景里裁，实拍里没有这个配件。
- person 写的是第二张画面里的人物。
- productExtras：用户要求画在产品上的配件，写清位置和样子（如“右侧扶手外侧收纳袋里插着一个黑色遥控器，露出上半截”）；没有就输出空字符串。
- functionEffects 的 label（2–6 字）和 desc（6–12 字）会作为右下角功能清单的文字（配图标），要像产品文案，如“座面加热 / 暖意来自坐面接触区”“座底律动 / 坐垫下方传来轻振”。
`;
}

function pillowConceptRule(input: PosterConceptInput): string {
  if (wantsPillow(input.hint)) return PILLOW_RULE;
  if (isSingleSeatDna(input.dna)) return `${NO_PILLOW_RULE}props 和 scene 里都不要写抱枕，singleSeat 输出 true。`;
  return `先看产品图：如果是单椅（只有一个座位，如单人沙发、功能单椅、休闲椅），画面里不放抱枕、靠垫或毯子，props 和 scene 里都不要写抱枕，singleSeat 输出 true；两个及以上座位的沙发才放：${PILLOW_RULE}`;
}

/** 室内高 / 中 / 低：场景这一步按真实住宅客厅写（替换“开阔大场景、不能是客厅”那一套） */
function livingSceneSteps(tier: LivingTier): string {
  return `4. 场景：这张海报的背景是一间真实住宅客厅，按下面的[背景偏向]调性来。从意象推出下面五样，缺一不可：
   - 空间主体：客厅的户型与背景墙（材质、颜色、线条），以及落地窗或高窗；背景墙和窗景占据画面上半部，有纵深，不是一面平墙贴图。
   - 窗景：窗外的景观（江景、山林、城市天际线、草坪等，按候选场景），给画面纵深。
   - 配色：空间 2–3 个主色，按调性来，说明和产品色是“呼应”还是“对比”。
   - 时间与光线：按[本次时刻与天气]写；主光照亮沙发，沙发是画面里最清楚、最亮的主体（傍晚或夜景时用室内灯光把沙发照亮）。
   - 调性：${LIVING_TIER_BRIEF[tier]}
   - ${LIVING_TIER_SCALE[tier].rule}`;
}

export function buildConceptPrompt(input: PosterConceptInput): string {
  return `你是家具品牌的电商海报创意总监。请为下面这款产品构思一张 4:3 单屏产品主视觉海报的概念。
${imageOrderBlock(input)}
[产品 DNA]
${describeDna(input.dna)}
${input.productImage ? '（DNA 可能是旧的或不准：颜色、材质、结构凡与产品图不一致的，一律以产品图为准，文案里的颜色词也要按图里真实看到的颜色写。）' : ''}
${input.planContext ? `\n[已有企划参考]\n${input.planContext}\n` : ''}${hintBlock(input.hint)}${fixedCopyBlock(input)}${attachmentBlock(input)}${
    input.angle
      ? `\n[本次创意切入角度（必须采用）]\n${input.angle.label}：${input.angle.brief}\n`
      : ''
  }${sceneBlock(input)}${usedBlock(input.used)}${nameCharsBlock(input.avoidNameChars)}
[版式（固定，不用你设计）]
上方是产品主场景大图，左上角（或右上角）放标题区：两字命名 + 一句副标题 + 一行灵感小字；底部一栏 ${clampDetailCount(input.detailCount)} 格，每格是一个产品部位的真实特写 + 标题 + 一两句说明。

[怎么构思：先挖卖点，再选大场景，再让整张图呼应名字]
0. 挖卖点：看产品图和 DNA，找出这款产品最打动人的 1 个卖点（功能、坐感、材质、颜色、造型、情绪里选最突出、最具体的一个，如“电动头等舱躺姿”“米白头层真皮”“分段饱满靠背”）。
1. 选场景：按“创意切入角度”，从上面的候选场景里挑一个和这个卖点最有关系的，并想清楚卖点和场景的联系（一句话能说出来）。
2. 命名：两个汉字（用户另有要求时按用户的，最多四个字），有画面感和情绪，从卖点和场景出发。避开“云栖、栖云、云舒、暖阳”这类用滥了的词。
3. 意象：名字对应的画面意象，一句话。
${isLivingTier(input.scenePreference) ? livingSceneSteps(input.scenePreference) : `4. 场景：这是一张大场景海报，背景是灵魂，必须开阔、壮观、有纵深，不能是封闭的室内房间或“一间好看的客厅”。从意象推出下面五样，缺一不可：
   - 标志性主体：一个大尺度、一眼能记住的主体，占据画面上半部——可以是建筑结构（巨型弧形天井、连续拱廊、悬挑露台），也可以是壮阔的自然地貌（沙丘风纹、峡谷岩壁、冰川断面、层叠梯田、云海山尖、银河极光）。
   - 远景：一直延伸到地平线或天空的风景，提供纵深。
   - 配色：场景 2–3 个主色，说明和产品色是“呼应”还是“对比”。
   - 时间与光线：整体明亮通透，选白天的明亮时段（清晨柔光、上午或正午天光、午后斜光、日落前的暖光），主光要照亮沙发，要有光斑、倒影、轮廓光这类光效。不要夜景、星空、暗黑或低调光的画面，沙发必须是画面里最清楚的主体。`}
   - 道具呼应：茶几（按下面的茶几要求）、一件摆件、地毯或地面材质、抱枕的图案（单椅不放抱枕，见下），都要和名字、场景同一套语言；props 里写清茶几的材质和造型，以及抱枕的颜色和图案。
   - 抱枕：${pillowConceptRule(input)}
   - 茶几：${tableRuleFor(input).split('\n').join('\n     ')}
   - 人物：默认画面里不要人物，person 输出空字符串（功能位打开也不加人）。只有用户要求里明确要人物 / 模特时，才安排一位人物正在使用沙发（半躺放松，穿着简洁，姿态自然），写进 person。${isLivingTier(input.scenePreference) ? `只放 1 位人物，${LIVING_TIER_PERSON[input.scenePreference]}。` : ''}
5. 标杆案例（学方法，不要照抄）：
   - 银弧（造型呼应）：取自柔和弧面 → 弧形银色未来建筑天井、蓝天白云、不锈钢弧形茶几
   - 晴岚（情绪意境）：取自柔和的浅灰绿色 → 清晨山谷的玻璃平台，薄雾散开，阳光照亮草坡
   - 悠眠（功能演绎）：取自电动躺与头枕 → 午后阳光下的海边露台，打开的功能位迎着海风
   - 沙纹（造型呼应）：取自分段靠背的起伏 → 白色沙丘的风纹延伸到地平线，正午硬光
   - 赤岩（材质呼应）：取自焦糖色真皮的光泽 → 红岩峡谷流线岩壁，顶部光柱洒下
   - 镜湖（色彩呼应）：取自米白色 → 天空之镜盐湖，倒映云朵，沙发如悬浮于天地之间
6. 画面分三层：前景（地面、地毯边缘或道具，可有少量虚化的植物、水面、沙砾）、中景（沙发）、远景（标志性主体与风景）。可以大胆、可以超现实，但光影和材质要像真实摄影。
7. 标题压在画面一侧的上方：那里是天空、远景或主体的大曲面，明暗均匀、没有密集的小物件即可，不要画成一面空墙。

[文案]（用户已录入的除外）
- subtitle：${SUBTITLE_RULE}
- inspiration：${INSPIRATION_RULE}

${functionEffectBlock(input)}${dualLayoutBlock(input)}[细节 ${clampDetailCount(input.detailCount)} 格]
details 必须正好 ${clampDetailCount(input.detailCount)} 项，部位互不重复。
只能选产品上真实存在、图里看得见的部位（通常是扶手、靠背、沙发脚，也可以是侧面分割、金属饰条等），不要编造功能、参数、检测或材质承诺。
扶手一定要完整展示：locate 写成“整只扶手（从扶手顶面到落地处、从前端到与靠背相接处）”，不要只框扶手的一部分。
细节文案（用户已录入的除外），写法学同行的沙发海报：
${SOFA_EYE}
语气：${COPY_TONE}
- title：${detailTitleRule(clampDetailCount(input.detailCount))}
- desc：${detailDescRule(clampDetailCount(input.detailCount))}各格的生活片刻和说法互相不要重复（一格写了追剧，别的格就写别的）。只写图里看得见的，不编参数和材质承诺；功能只写图里能直接看出来的（如头枕翻起、分段、包覆、收边），看不出来的不要写：吊牌 / 标签 / 芯片不要写成“防伪、溯源、智能”，扶手翻起不要写成“储物”，除非用户录入或要求里明确说了。

[输出]
只输出一个 JSON 对象，不要 Markdown、不要解释：
{
  "sellingPoint": "这张海报讲的卖点，一句话，如“电动头等舱躺姿，一键半躺看星空”",
  "keyElements": ["画面主要视觉元素 3–5 个名词，如 玻璃观星房、银河、羊毛毯"],
  "name": "两个汉字",
  "subtitle": "副标题，8–13 字（硬性上限 13 字），按上面[文案]规则",
  "inspiration": "灵感小字，22–32 字，按上面[文案]规则",
  "idea": "名字对应的意象，一句话",
  "sceneDirection": "从候选场景里选中的 id（如 white_dunes）",
  "signature": "标志性主体，20–50 字：是什么建筑结构或自然地貌、什么材质、在画面什么位置、有多大",
  "vista": "远景，15–40 字",
  "palette": "场景配色，20–50 字：2–3 个主色 + 与产品色的关系（呼应或对比）",
  "lighting": "时间与光线，20–50 字：时刻、主光方向、光效",
  "props": "道具呼应，30–70 字：边几或茶几（形状与材质）、摆件、地毯或地面、一对同款抱枕的颜色与图案（颜色要和沙发明显区分；单椅不写抱枕）",
  "functionEffects": [${wantsFunctionEffects(input.hint) ? '{"kind": "massage", "label": "柔性按摩", "desc": "双球上下揉按", "locate": "沙发靠背中部（人物背后）"}' : ''}],
  "layout": "standard 或 dual（见双场景版式；没有附图一律 standard）",
  "secondProduct": 0,
  "productExtras": "",
  "singleSeat": "产品是不是单椅（只有一个座位，如单人沙发、功能单椅、休闲椅），true 或 false",
  "scene": "把上面五项连成一段完整的画面描述，180–300 字，给摄影师看。不要描述沙发本身的造型（以产品图为准），不要写茶几放在哪、往哪边偏（出图时按固定规则摆），不要出现任何文字或标牌。",
  "tableStyle": "从茶几候选或茶几目录里挑中的 id（没有候选时输出空字符串）",
  "functionOpen": "产品图里功能位是否打开（脚踏伸出 / 靠背后仰 / 头枕升起），true 或 false",
  "person": "只有用户明确要求人物时才写，20–40 字，如“一位穿浅色针织衫的年轻女性半躺在打开的功能位上看书”；两只手放在哪写清楚且只写一处，不要写双手枕在脑后、抱膝这类手被挡住的姿势；默认空字符串",
  "attachmentParts": ["每张用户附图实际拍到的部位或内容，按附图顺序；没有附图就输出空数组"],
  "attachmentRoles": ["每张用户附图的用途：detail / product / scene / ignore；没有附图就输出空数组"],
  "packaging": "只看产品图：沙发上如果真实带有包装膜或品牌标识（例如底部透明包装膜上印着红蓝色品牌字样），用一句话写明位置、颜色和图案，如“沙发底部座位正面有透明包装膜，印红色飞机图标和蓝色 CHEERS 字样”；英文品牌字样按完整拼写写出（被反光、褶皱挡住的字母按品牌名补全，CHEERS 不要写成 C EERS）；图里没有就输出空字符串 \\"\\"，不要猜、不要编",
  "stripColor": "#RRGGBB，海报底部细节栏的底色：一般用暖白 #F7F3EE；只有用户明确要深色场景时才用与场景同色系的深色",
  "accentColor": "#RRGGBB，与产品主色和场景协调的点缀色，用于标题下的短横线",
  "titleSide": "left 或 right，标题放哪一侧（这一侧上方是天空、远景或结构的大曲面，明暗均匀）",
  "details": [
    {"key": "armrest", "locate": "给视觉定位用的部位描述，只指一个局部（靠背只指一个座位的靠背），扶手要整只框进，如：沙发离镜头最近一侧的整只扶手（从顶面到落地处）", "title": "看得见的特征 + 部位名，4–6 字，如“圆弧软包扶手”", "desc": "按上面细节文案规则写，如“圆弧扶手柔软包裹，倚靠自然放松。”", "photo": 0},
    {"key": "backrest", "locate": "...", "title": "...", "desc": "..."},
    {"key": "foot", "locate": "...", "title": "...", "desc": "..."}
  ]
}`;
}

/** 超长时在上限内最后一个标点处断开（去掉断处的逗号），没有标点才硬截，避免留下半句话 */
export function cutAtPunctuation(text: unknown, max: number, fallback = ''): string {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (!s) return fallback;
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const head = chars.slice(0, max);
  for (let i = head.length - 1; i >= Math.floor(max / 2); i--) {
    if ('，。；！？、,.;!?'.includes(head[i])) return head.slice(0, i).join('');
  }
  return head.join('');
}

/**
 * 细节说明超长时优先在句末（。；！？）断开；只能在逗号处断时，去掉断下来后还挂着的半截连接词
 * （“…的同时”“不仅…”），避免海报上出现半句话。最后补一个句号。
 */
export function cutDetailDesc(text: unknown, max: number, fallback = ''): string {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (!s) return fallback;
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const head = chars.slice(0, max);
  for (let i = head.length - 1; i >= Math.floor(max / 3); i--) {
    if ('。；！？'.includes(head[i])) return head.slice(0, i).join('') + '。';
  }
  let cut = cutAtPunctuation(s, max, fallback);
  // 断在逗号后，最后一小句若是“…的同时 / 不仅… / 并且…”这种没说完的连接，整句去掉
  const clauses = cut.split(/[，,]/);
  if (clauses.length > 1 && /(的同时|同时|不仅|并且|而且|以及|既|让|使)$|^(不仅|并且|而且|同时)/.test(clauses[clauses.length - 1])) {
    cut = clauses.slice(0, -1).join('，');
  }
  return cut.replace(/[，,、；]$/, '') + '。';
}

function sceneBlock(input: PosterConceptInput): string {
  if (input.referenceImage) {
    return [
      '',
      '[参考图（最重要，必须照着它来）]',
      `${input.productImage ? '第二张图' : '附上的图'}是用户给的参考海报 / 参考图。主场景要按它来：空间与地貌、远景、构图与机位、时间与光线、配色、氛围、道具风格都尽量贴近参考图，让人一眼看出是照着它做的。`,
      '但只学场景和氛围：参考图里的沙发 / 家具、文字、Logo、排版一律不要照搬，画面里唯一的沙发是第一张图的产品；命名与文案按这款产品和参考图的意境重新构思。',
      '下面关于“候选场景”“创意角度”“避开已做过的元素”的要求，与参考图冲突时以参考图为准。',
      ''
    ].join('\n');
  }
  if (input.sceneDirection) {
    return `\n[本次场景方向（必须采用，命名、意象、道具都要和它呼应）]\n${input.sceneDirection.label}：${input.sceneDirection.brief}\n`;
  }
  const list = input.sceneCandidates || [];
  const time =
    (input.sceneTime ? `\n[本次时刻与天气（lighting 按它写，和场景搭配）]\n${input.sceneTime}\n` : '') +
    (input.sceneStaging ? `\n[本次地面与前景（props 和 scene 里的地面、地毯按它写，不要换回浅色石板加大地毯）]\n${input.sceneStaging.brief}\n` : '');
  const pref = input.scenePreference && list.length ? `\n[背景偏向（必须遵守）]\n${SCENE_PREFERENCE_BRIEF[input.scenePreference]}\n` : '';
  if (list.length === 0) return time;
  return `${pref}\n[候选场景（从中选一个和卖点最相关的，sceneDirection 填它的 id；不要再自己换成竹林、薰衣草、湖畔这类没在候选里的场景）]\n${list.map(d => `- ${d.id}｜${d.label}：${d.brief}`).join('\n')}\n${time}`;
}

/** 最近命名用得多的字：整名不撞也会反复出现“序、岩、栖”，列出来让模型换字 */
function nameCharsBlock(chars: string[] | undefined): string {
  if (!chars?.length) return '';
  return `\n[命名换字] 最近的海报命名已经用过这些字，这次的 name 不要再用其中任何一个字：${chars.slice(0, 40).join('、')}\n`;
}

function usedBlock(used: UsedPosterConcept[] | undefined): string {
  const list = (used || []).filter(u => u?.name).slice(-8);
  if (list.length === 0) return '';
  const lines = list.map(u => {
    const tags = [findCreativeAngle(u.angle)?.label, findSceneDirection(u.sceneDirection)?.label].filter(Boolean).join(' · ');
    return [
      `- ${u.name}${tags ? `（${tags}）` : ''}${u.idea ? `：${u.idea}` : ''}`,
      u.sellingPoint ? `卖点：${u.sellingPoint}` : '',
      u.keyElements?.length ? `元素：${u.keyElements.join('、')}` : ''
    ]
      .filter(Boolean)
      .join('；');
  });
  const elements = Array.from(new Set(list.flatMap(u => u.keyElements || []))).slice(0, 24);
  return [
    '',
    '[这款产品已经做过的海报，这次必须明显不同]',
    ...lines,
    '命名不能重复，也不能是同样的字换个顺序或只换一个字（做过“云栖”就不能叫“栖云”“云憩”）；卖点尽量换一个（同一卖点也要换完全不同的表现）；意象、空间、光线、配色都要换。',
    elements.length ? `这些视觉元素已经用过，这次不要再作为画面主体：${elements.join('、')}。` : '',
    ''
  ]
    .filter((line, i, arr) => line || i === 0 || i === arr.length - 1)
    .join('\n');
}

function cut(text: unknown, max: number, fallback = ''): string {
  const s = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (!s) return fallback;
  return Array.from(s).slice(0, max).join('');
}

/** 模型输出不一定守规矩：截断超长字段、补齐细节格、颜色与方向做兜底 */
/** 细节格补足 / 截到指定格数，补的格子挑还没用过的部位 */
export function fitDetailCount(concept: PosterConcept, count: number): void {
  const n = clampDetailCount(count);
  if (concept.details.length > n) concept.details = concept.details.slice(0, n);
  const keys = new Set(concept.details.map(d => d.key));
  for (const d of DEFAULT_DETAILS) {
    if (concept.details.length >= n) break;
    if (!keys.has(d.key)) { concept.details.push({ ...d }); keys.add(d.key); }
  }
}

/** 用户要求里是否明确要人物（“不要人物 / 无人物”不算） */
export function wantsPerson(hint: string | undefined): boolean {
  if (!hint) return false;
  const text = hint.replace(/(不要|不需要|不用|去掉|去除|删掉|无|没有|别)(出现)?(任何)?(人物|模特|真人|人像|人)/g, '');
  return /人物|模特|真人|人像|有人|一位|一个人|男士|女士|女性|男性|女生|男生|女孩|男孩|小孩|孩子|一家/.test(text);
}

/** GB2312 收录的 6763 个规范汉字；海报文案里出现这之外的汉字（繁体、生僻字）基本是模型吐出的乱码 */
let GB2312_HAN: Set<string> | null = null;
function gb2312Han(): Set<string> {
  if (GB2312_HAN) return GB2312_HAN;
  const set = new Set<string>();
  const dec = new TextDecoder('gb18030');
  for (let hi = 0xb0; hi <= 0xf7; hi++) {
    for (let lo = 0xa1; lo <= 0xfe; lo++) set.add(dec.decode(Uint8Array.from([hi, lo])));
  }
  GB2312_HAN = set;
  return set;
}

/** 文案含非规范汉字时视为乱码，返回 undefined（交给各字段的兜底） */
export function rejectGarbled(text: unknown): unknown {
  if (typeof text !== 'string') return text;
  const set = gb2312Han();
  for (const ch of text) {
    if (/\p{Script=Han}/u.test(ch) && !set.has(ch)) return undefined;
  }
  return text;
}

export function sanitizeConcept(raw: any): PosterConcept {
  const details: PosterDetailConcept[] = Array.isArray(raw?.details)
    ? raw.details
        .filter((d: any) => d && typeof d === 'object')
        .slice(0, MAX_DETAIL_CELLS)
        .map((d: any, i: number) => {
          const fallback = DEFAULT_DETAILS[i] || DEFAULT_DETAILS[0];
          const key = cut(d.key, 24, fallback.key).replace(/[^a-zA-Z0-9_-]/g, '') || `detail_${i + 1}`;
          const photo = Number(d.photo);
          return {
            key,
            locate: cut(d.locate, 80, fallback.locate),
            title: cut(rejectGarbled(d.title), 7, fallback.title),
            desc: cutDetailDesc(rejectGarbled(d.desc), 40, fallback.desc),
            ...(Number.isInteger(photo) && photo > 0 && photo <= 10 ? { photo } : {})
          };
        })
    : [];
  // key 重复会导致定位结果互相覆盖
  const seen = new Set<string>();
  for (const d of details) {
    if (seen.has(d.key)) d.key = `${d.key}_${seen.size + 1}`;
    seen.add(d.key);
  }
  while (details.length < MIN_DETAIL_CELLS) details.push({ ...DEFAULT_DETAILS[details.length] });

  return {
    name: cut(rejectGarbled(raw?.name), 4, '舒境'),
    // dual 版式的副标题是一整句（如“背部按摩，把休息调回自己的节奏。”）
    subtitle: cutAtPunctuation(rejectGarbled(raw?.subtitle), raw?.layout === 'dual' ? 18 : 13, ''),
    inspiration: cutAtPunctuation(rejectGarbled(raw?.inspiration), 32, ''),
    idea: cut(raw?.idea, 60, ''),
    scene: cut(raw?.scene, 520, '现代简约客厅，大面积落地窗引入柔和自然光，浅色石材圆几与羊毛地毯，一对同款抱枕，整体色调温润干净。'),
    signature: cut(raw?.signature, 90, ''),
    vista: cut(raw?.vista, 70, ''),
    palette: cut(raw?.palette, 90, ''),
    lighting: cut(raw?.lighting, 90, ''),
    props: cut(raw?.props, 120, ''),
    packaging: cut(raw?.packaging, 100, ''),
    stripColor: typeof raw?.stripColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.stripColor.trim()) ? raw.stripColor.trim() : '#F7F3EE',
    accentColor: typeof raw?.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor.trim()) ? raw.accentColor.trim() : '#A8743F',
    titleSide: raw?.titleSide === 'right' ? 'right' : 'left',
    details,
    sceneDirection: findSceneDirection(raw?.sceneDirection)?.id,
    staging: findSceneStaging(raw?.staging)?.id,
    framing: findSceneFraming(raw?.framing)?.id,
    livingTier: isLivingTier(raw?.livingTier) ? raw.livingTier : undefined,
    angle: findCreativeAngle(raw?.angle)?.id,
    tableStyle: findCoffeeTableStyle(raw?.tableStyle)?.id || findCatalogTable(raw?.tableStyle)?.id,
    sellingPoint: cut(raw?.sellingPoint, 40, ''),
    keyElements: Array.isArray(raw?.keyElements)
      ? raw.keyElements.filter((x: any) => typeof x === 'string' && x.trim()).slice(0, 5).map((x: string) => cut(x, 12))
      : [],
    functionOpen: raw?.functionOpen === true || raw?.functionOpen === 'true',
    person: cut(raw?.person, 80, ''),
    singleSeat: raw?.singleSeat === true || raw?.singleSeat === 'true',
    functionEffects: sanitizeFunctionEffects(raw?.functionEffects),
    ...(raw?.pillows === false || raw?.pillows === 'false' ? { pillows: false } : raw?.pillows === true || raw?.pillows === 'true' ? { pillows: true } : {}),
    layout: raw?.layout === 'dual' ? 'dual' : 'standard',
    ...(Number.isInteger(Number(raw?.secondProduct)) && Number(raw?.secondProduct) > 0 && Number(raw?.secondProduct) <= 10 ? { secondProduct: Number(raw.secondProduct) } : {}),
    productExtras: cut(raw?.productExtras, 60, ''),
    attachmentRoles: Array.isArray(raw?.attachmentRoles)
      ? raw.attachmentRoles.slice(0, 10).map((r: any): AttachmentRole => (r === 'detail' || r === 'product' || r === 'scene' ? r : 'ignore'))
      : []
  };
}

/**
 * 点“单椅功能海报”时用户常常不写要求：补上双场景版式需要的两条——第二张画面有人物、展示产品确实有的功能。
 * 用户已经写了人物 / 功能就不补。
 */
export function dualDefaultHint(hint: string | undefined): string {
  const base = String(hint || '').trim();
  const extra: string[] = [];
  if (!wantsPerson(base)) extra.push('第二张画面里有一位人物放松地坐着使用这把椅子。');
  if (!wantsFunctionEffects(base)) extra.push('展示这把椅子确实有的功能（如电动躺、按摩、加热、律动，以产品图、附图和产品信息为准，看不出依据的功能不要写）。');
  return [base, ...extra].filter(Boolean).join('\n');
}

/**
 * 构思入口：先定场景候选与时刻，再构思。
 * 候选要避开“这款产品在本画布出过的”和“这位用户最近（跨画布、跨产品、同批并发）用过的”方向；
 * 只有用户要求里自己说了场景、或给了参考图时才不给候选。
 */
export async function generatePosterConcept(input: PosterConceptInput, userId = 'system'): Promise<PosterConcept> {
  const hasSceneSource = hintNamesScene(input.hint) || Boolean(input.referenceImage);
  const preference = isScenePreference(input.scenePreference) && !hasSceneSource ? input.scenePreference : undefined;
  const canvas = input.canvasUsed || [];
  const ids = (list: Array<string | undefined>) => list.filter((x): x is string => Boolean(x));
  // 画布记录在前（更早），本产品与进程内存在后：最近的排在最后
  const usedIds = ids([...canvas.map(u => u.sceneDirection), ...(input.used || []).map(u => u?.sceneDirection)]);
  const candidates =
    input.sceneCandidates ||
    (input.sceneDirection || hasSceneSource ? undefined : pickSceneCandidates([...usedIds, ...recentSceneDirections(userId)], 3, Math.random, preference));
  const sceneTime = input.sceneTime || (hasSceneSource ? undefined : pickSceneTime(userId, Math.random, preference).brief);
  // 地面和机位：参考图自带构图时不轮换；用户只说了场景仍然轮换（场景不等于地面和机位）
  const sceneStaging = input.sceneStaging || (input.referenceImage ? undefined : pickSceneStaging(userId, ids(canvas.map(u => u.staging)), Math.random, preference));
  const sceneFraming = input.sceneFraming || (input.referenceImage ? undefined : pickSceneFraming(userId, ids(canvas.map(u => u.framing)), Math.random, preference));
  const avoidNameChars = input.avoidNameChars || overusedNameChars(userId, ids(canvas.map(u => u.name)));
  const release = candidates ? reserveSceneCandidates(userId, candidates.map(c => c.id)) : undefined;
  let chosen: string | undefined;
  try {
    const concept = await generatePosterConceptOnce({ ...input, scenePreference: preference, sceneCandidates: candidates, sceneTime, sceneStaging, avoidNameChars }, userId);
    chosen = concept.sceneDirection;
    if (sceneStaging) concept.staging = sceneStaging.id;
    if (sceneFraming && concept.layout !== 'dual') concept.framing = sceneFraming.id;
    if (isLivingTier(preference) && concept.layout !== 'dual') concept.livingTier = preference;
    if (!input.fixedCopy?.name) rememberPosterName(userId, concept.name);
    return concept;
  } finally {
    if (release) release(chosen);
    else if (chosen) rememberSceneDirection(userId, chosen);
  }
}

async function generatePosterConceptOnce(input: PosterConceptInput, userId: string): Promise<PosterConcept> {
  if (input.forceDual) input = { ...input, hint: dualDefaultHint(input.hint) };

  // 用户自己提了场景要求时不强加方向；否则按这款产品用过的方向轮换
  const used = (input.used || []).filter(u => u && typeof u.name === 'string' && u.name.trim());
  // 按这款产品用过的角度与场景轮换：角度决定从哪个卖点出发，候选场景来自最近没用过的类别，由模型按卖点挑一个
  const hasSceneSource = hintNamesScene(input.hint) || Boolean(input.referenceImage);
  const angle = input.angle || (hasSceneSource ? undefined : pickCreativeAngle(used.map(u => u.angle).filter((x): x is string => Boolean(x))));
  const direction = input.sceneDirection;
  // 茶几款式按这款产品用过的轮换；用户要求里自己说了茶几就按用户的
  // 选了配套系列：从系列素材库里挑，不再用文字款式库
  const tableCatalog = input.tableCatalog?.items.length ? input.tableCatalog : undefined;
  const tableStyle = tableCatalog ? undefined : input.tableStyle;
  const tableCandidates = tableCatalog || tableStyle || /茶几/.test(input.hint || '')
    ? undefined
    : input.tableCandidates || pickCoffeeTableCandidates(used.map(u => u.tableStyle).filter((x): x is string => Boolean(x)));
  const candidates =
    input.sceneCandidates ||
    (direction || hasSceneSource ? undefined : pickSceneCandidates(used.map(u => u.sceneDirection).filter((x): x is string => Boolean(x))));

  const orderedImages = [input.productImage, input.referenceImage, ...(input.attachments || []), tableCatalog?.sheet].filter(
    (img): img is { data: string; mimeType: string } => Boolean(img?.data)
  );
  const chatImages = orderedImages.map(img => ({ mimeType: img.mimeType || 'image/jpeg', data: img.data.replace(/^data:[^;]+;base64,/, '') }));

  // 和构思并行问一次“是不是单椅”，不额外等待；DNA 已说明是单椅或用户明确要抱枕时不用问
  const singleSeatCheck: Promise<boolean | null> =
    input.productImage && !isSingleSeatDna(input.dna) && !wantsPillow(input.hint) ? askSingleSeat(input.productImage, userId) : Promise.resolve(null);

  let lastErr: any = null;
  let collided: PosterConcept | null = null;
  // 整次构思（含撞名重试）共用一个时限：Cloud Run 单次请求 300 秒上限，超了浏览器只会看到 Failed to fetch
  // （12-09 撞名重试又给了 4 分钟，请求 4 分 44 秒被断开，服务端还在接着调模型）
  const deadline = (input.startedAt ?? Date.now()) + CONCEPT_BUDGET_MS;
  const left = () => deadline - Date.now();
  // 撞名时把撞到的名字也列进“已做过”再试一次；仍撞名就接受，不让整个流程失败
  for (let attempt = 0; attempt < 2; attempt++) {
    if (collided && left() < CONCEPT_COLLISION_RETRY_MIN_MS) {
      console.warn(`[PosterConcept] 剩余 ${Math.round(left() / 1000)} 秒，不够重新构思，沿用撞名的「${collided.name}」`);
      break;
    }
    const avoid = collided
      ? [...used, { name: collided.name, idea: collided.idea, sceneDirection: collided.sceneDirection, angle: collided.angle, sellingPoint: collided.sellingPoint, keyElements: collided.keyElements }]
      : used;
    const prompt = buildConceptPrompt({ ...input, used: avoid, sceneDirection: direction, sceneCandidates: candidates, angle, tableStyle, tableCandidates, tableCatalog });
    const ask = (model: string, signal?: AbortSignal) =>
      withDeadline(
        chatCompletionText({ prompt, images: chatImages, temperature: 1, userId, models: [model], timeoutMs: left(), maxTokens: CONCEPT_MAX_TOKENS, signal }),
        left(),
        model
      ).then(r => {
        const m = r.text.replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
        if (!m) throw new Error(`${r.model} 未返回 JSON`);
        return { concept: sanitizeConcept(JSON.parse(m[0])), model: r.model };
      }).catch(err => {
        if (!signal?.aborted) console.warn(`[PosterConcept] ${model} 生成海报概念失败:`, err?.message || err);
        throw err;
      });
    let concept: PosterConcept | null = null;
    const t0 = Date.now();
    // astra 和 sol 同时构思，用先返回的那个；都失败再在剩余时间里试备用模型
    try {
      if (left() >= CONCEPT_MIN_FALLBACK_MS) {
        const r = await raceFirstSuccess(CONCEPT_RACE_MODELS.map(m => (signal: AbortSignal) => ask(m, signal)));
        concept = r.concept;
        console.info(`[PosterConcept] ${r.model} 先给出构思（${Math.round((Date.now() - t0) / 1000)} 秒）`);
      }
    } catch (err: any) {
      lastErr = err;
    }
    for (const model of concept ? [] : CONCEPT_BACKUP_MODELS) {
      if (left() < CONCEPT_MIN_FALLBACK_MS) break;
      try {
        const r = await ask(model);
        concept = r.concept;
        console.info(`[PosterConcept] 并发构思都失败，已改用 ${r.model}`);
        break;
      } catch (err: any) {
        lastErr = err;
      }
    }
    if (!concept) {
      if (collided) break;
      if (left() < CONCEPT_MIN_FALLBACK_MS) {
        throw new Error(`POSTER_CONCEPT_FAILED: 模型网关 ${Math.round(CONCEPT_BUDGET_MS / 60000)} 分钟内没有给出构思（网络或网关临时中断，最后一次错误：${lastErr?.message || '超时'}），没有出图、没有扣点，稍后重试即可`);
      }
      break;
    }
    // 模型选的方向必须在候选里；没选或选了别的，按第一个候选记
    concept.sceneDirection =
      direction?.id ||
      (candidates?.some(c => c.id === concept!.sceneDirection) ? concept.sceneDirection : candidates?.[0]?.id);
    concept.angle = angle?.id;
    // 默认不要人物：用户要求里没明确提人物 / 模特时，模型写了也清掉
    if (!wantsPerson(input.hint)) concept.person = '';
    // 功能标注只在用户要求展示功能时做；做的话场景描述里的透视、符号、标注都去掉，交给排版叠加
    if (!wantsFunctionEffects(input.hint)) concept.functionEffects = [];
    if (concept.functionEffects?.length) {
      concept.scene = stripEffectMentions(concept.scene);
      concept.props = stripEffectMentions(concept.props);
      if (concept.person) concept.person = stripEffectMentions(concept.person);
    }
    // 单椅默认不放抱枕（用户明确要抱枕除外），场景 / 道具描述里写到的抱枕也去掉
    const seatVerdict = await withDeadline(singleSeatCheck, Math.max(0, Math.min(SINGLE_SEAT_TIMEOUT_MS, left())), '单椅判断').catch(() => null);
    const modelSaysSingle = Boolean(concept.singleSeat);
    // 用户点了“单椅功能海报”就按单椅处理
    concept.singleSeat = Boolean(input.forceDual) || modelSaysSingle || isSingleSeatDna(input.dna) || seatVerdict === true;
    console.info(`[PosterConcept] 单椅判断：构思=${modelSaysSingle} DNA=${isSingleSeatDna(input.dna)} 视觉=${seatVerdict} → ${concept.singleSeat ? '不放抱枕' : '放抱枕'}${wantsPillow(input.hint) ? '（用户要求抱枕）' : ''}`);
    concept.pillows = wantsPillow(input.hint) || !concept.singleSeat;
    if (!concept.pillows) {
      concept.scene = stripPillowMentions(concept.scene);
      concept.props = stripPillowMentions(concept.props);
    }
    applyDualLayout(concept, (input.attachments || []).map(a => Boolean(a?.data)), input.forceDual);
    fitDetailCount(concept, concept.layout === 'dual' ? 3 : clampDetailCount(input.detailCount));
    applyFixedCopy(concept, input.fixedCopy, input.detailPhotoCount || 0);
    // 模型挑的款式必须在候选里；没挑或挑了别的，按第一个候选
    concept.tableStyle = tableCatalog
      ? pickCatalogTable(tableCatalog.items, concept.tableStyle, used.map(u => u.tableStyle))
      : tableStyle?.id || (tableCandidates?.some(c => c.id === concept!.tableStyle) ? concept.tableStyle : tableCandidates?.[0]?.id);
    if (concept.layout === 'dual') concept.tableStyle = undefined;
    // 名字是用户录入的：撞名也照用，不重新构思
    const clash = input.fixedCopy?.name ? undefined : avoid.find(u => namesCollide(u.name, concept!.name));
    if (!clash) return concept;
    console.warn(`[PosterConcept] 命名「${concept.name}」与已做过的「${clash.name}」重复，重新构思`);
    collided = concept;
  }
  if (collided) return collided;
  throw new Error(`POSTER_CONCEPT_FAILED: ${lastErr?.message || '模型未返回可用结果'}`);
}

/**
 * dual 版式只在“单椅 + 第二张整图确实存在”时成立；否则退回 standard。
 * 成立时：细节固定 3 格，第二张整图不当细节格用，不配茶几（单椅双场景版式没有茶几位）。
 * attachmentsPresent[i] 表示第 i+1 张附图读到了。
 */
export function applyDualLayout(concept: PosterConcept, attachmentsPresent: boolean[], forced?: { secondProduct: number }): void {
  // 用户指定了第二张整图：以用户为准，不看模型的 layout / singleSeat / 用途判断
  const fixed = forced && forced.secondProduct >= 1 && forced.secondProduct <= attachmentsPresent.length ? forced.secondProduct : 0;
  const sp = fixed || concept.secondProduct || 0;
  const ok = forced
    ? sp >= 1 && sp <= attachmentsPresent.length && attachmentsPresent[sp - 1] && (fixed > 0 || (concept.attachmentRoles?.[sp - 1] ?? 'product') !== 'scene')
    : concept.layout === 'dual' &&
      Boolean(concept.singleSeat) &&
      sp >= 1 &&
      sp <= attachmentsPresent.length &&
      attachmentsPresent[sp - 1] &&
      (concept.attachmentRoles?.[sp - 1] ?? 'product') !== 'scene';
  if (!ok) {
    concept.layout = 'standard';
    delete concept.secondProduct;
    return;
  }
  concept.layout = 'dual';
  concept.secondProduct = sp;
  if (forced) concept.singleSeat = true;
  if (concept.attachmentRoles) concept.attachmentRoles[sp - 1] = 'product';
  for (const d of concept.details) if (d.photo === sp) delete d.photo;
}

/** 模型挑的茶几必须在系列素材库里；没挑或挑错，随机给一款这款产品没用过的 */
export function pickCatalogTable(items: CatalogCoffeeTable[], chosen: unknown, usedIds: Array<string | undefined> = [], random: () => number = Math.random): string | undefined {
  if (typeof chosen === 'string' && items.some(i => i.id === chosen)) return chosen;
  const used = new Set(usedIds.filter(Boolean));
  const pool = items.filter(i => !used.has(i.id));
  const from = pool.length ? pool : items;
  return from.length ? from[Math.floor(random() * from.length)].id : undefined;
}

/**
 * 模板 D 三个圆形细节的位置是固定的：上 = 靠背（配按摩机芯示意），中 = 扶手 / 侧面，下 = 座面。
 * 模型给的顺序不一定对，按 key 和标题里的部位词重排；认不出的按原顺序补空位。
 */
export function orderDualDetails<T extends { key: string; title: string; locate?: string }>(details: T[]): T[] {
  const slotOf = (d: T): number => {
    const k = d.key.toLowerCase();
    const t = `${d.title}`;
    if (/back/.test(k) || /靠背|背部|背靠|按摩/.test(t)) return 0;
    if (/arm|side|pocket/.test(k) || /扶手|侧袋|侧面|收纳/.test(t)) return 1;
    if (/seat|cushion/.test(k) || /座面|座位|坐垫|座包|拉点/.test(t)) return 2;
    return -1;
  };
  const slots: Array<T | undefined> = [undefined, undefined, undefined];
  const rest: T[] = [];
  for (const d of details.slice(0, 3)) {
    const s = slotOf(d);
    if (s >= 0 && !slots[s]) slots[s] = d;
    else rest.push(d);
  }
  return slots.map(d => d || rest.shift()).filter((d): d is T => Boolean(d));
}

/**
 * 包装膜上的英文品牌字样逐字母拼出来：只说“原样画出 CHEERS”时，生图模型常把 H 画丢成“C EERS”（12-10 紫暮、竹息两张都是）。
 * 返回空串表示描述里没有英文字样。
 */
export function packagingLetterRule(packaging: string): string {
  const words = Array.from(new Set((packaging.match(/[A-Za-z][A-Za-z0-9&'-]+/g) || []).map(w => w.toUpperCase()))).slice(0, 3);
  if (words.length === 0) return '';
  return words
    .map(w => `英文字样「${w}」逐个字母是 ${Array.from(w).join('-')}，共 ${w.length} 个字母`)
    .join('；') +
    '。每个字母都要完整画出、清楚可读、间距均匀，不能缺字母、不能留空档、不能被包装膜的反光或褶皱挡住；每一处出现的标识（每个座位正面、脚踏底面）都按这个拼写。';
}

/**
 * 主场景里有人物时的人体 / 脚踏规则（模板 A 与模板 D 第二张共用）。
 * 12-10 紫暮：双手枕在脑后又多画了一只放在腹部的手，脚踏画成两层重叠——像两张图叠在一起。
 * 双手枕脑后、抱膝这类手被挡住的姿势最容易多出手，构思和出图都避开。
 */
export const HERO_PERSON_BODY_RULE =
  '人体结构完整正常：只有一位人物，两只胳膊、两只手，每只手都连着自己的手臂、手指数量正常，两只手各在一处、清楚可见（如自然放在腹前、搭在扶手上或拿着书 / 杯子）；' +
  '不要双手枕在脑后、不要抱膝，扶手、靠背、座面、茶几上不要出现多余的手、手臂或腿，人物身上和身后不要有半透明的重影、第二个轮廓。' +
  '脚踏只有产品图里那一个，人物双腿放在它上面；不要再画第二层脚踏、重叠的脚踏轮廓或多出来的支架。';

/** 模板 A 主场景的出图提示词：只画主场景，给标题留白，不画文字和细节小窗 */
/** 室内高 / 中 / 低的主场景背景要求（替换“开阔大场景、不能是客厅”） */
function livingHeroBlock(tier: LivingTier): string {
  return `[背景：真实住宅客厅]
${LIVING_TIER_BRIEF[tier]}
${LIVING_TIER_SCALE[tier].rule}
画面分三层：前景（地毯边缘、茶几与少量道具）、中景（沙发）、远景（背景墙、落地窗与窗外景观），有空间纵深，不是一面平墙贴图。
沙发是画面里最清楚、最亮眼的主体，细节一眼看得清；傍晚或夜景时用室内灯光把沙发照亮，不要让沙发陷在阴影里。
色彩按调性来，有主次和冷暖层次；光线有方向，带自然的光影与材质反光。
`;
}

export function buildTemplateAHeroPrompt(
  concept: PosterConcept,
  dna?: any,
  opts: { hasReference?: boolean; detailPhotos?: number; productState?: ProductState | null } = {}
): string {
  const side = concept.titleSide === 'right' ? '右' : '左';
  // 旧概念没有 pillows 字段：按 DNA 判断是不是单椅
  const singleSeat = Boolean(concept.singleSeat || isSingleSeatDna(dna));
  const pillows = concept.pillows ?? !singleSeat;
  // 功能位打开（脚托伸出）或有人物：只放 1 个抱枕，放在远离打开座位的一端
  const onePillow = pillows && Boolean(concept.functionOpen || concept.person || opts.productState?.openSeats?.length);
  const pillowText = (t: string) => (!pillows ? stripPillowMentions(t) : onePillow ? toSinglePillow(t) : t);
  const hasEffects = Boolean(concept.functionEffects?.length);
  const clean = (t: string) => (hasEffects ? stripEffectMentions(t) : t);
  const catalogTable = findCatalogTable(concept.tableStyle);
  const other = concept.titleSide === 'right' ? '左' : '右';
  // 室内高 / 中 / 低：按真实客厅写背景和标题区，人物服装按档位（旧概念没记 livingTier 就看场景方向属于哪档）
  const dirSetting = findSceneDirection(concept.sceneDirection);
  const tier: LivingTier | undefined = concept.livingTier || (dirSetting && isLivingTier(directionSetting(dirSetting)) ? (directionSetting(dirSetting) as LivingTier) : undefined);
  // 旧概念没有机位记录：按标准机位（角度一律跟产品图）
  const framing = findSceneFraming(concept.framing) || findSceneFraming('standard')!;
  const staging = findSceneStaging(concept.staging);
  const dnaLines: string[] = [];
  if (dna?.primaryColor) dnaLines.push(`主色：${dna.primaryColor}`);
  if (Array.isArray(dna?.materials) && dna.materials.length) dnaLines.push(`材质：${dna.materials.join('、')}`);
  if (Array.isArray(dna?.structuralFeatures) && dna.structuralFeatures.length) {
    dnaLines.push(`结构：${dna.structuralFeatures.map((f: any) => (typeof f === 'string' ? f : `${f?.name || ''}：${f?.description || ''}`)).join('；')}`);
  }
  if (Array.isArray(dna?.lockedFeatures) && dna.lockedFeatures.length) {
    dnaLines.push(`锁定：${dna.lockedFeatures.map((f: any) => (typeof f === 'string' ? f : `${f?.name || ''}（${f?.rule || ''}）`)).join('；')}`);
  }

  const sceneLines = [
    concept.sellingPoint ? `要表现的卖点：${concept.sellingPoint}` : '',
    concept.signature ? `标志性主体：${concept.signature}` : '',
    concept.vista ? `远景：${concept.vista}` : '',
    concept.palette ? `配色：${concept.palette}` : '',
    concept.lighting ? `光线：${concept.lighting}` : '',
    concept.props ? `道具：${stripTableOffset(clean(pillowText(concept.props)))}` : ''
  ].filter(Boolean);

  return `高端家具品牌商业海报的主场景摄影，主题「${concept.name}」：${concept.idea}

${
    opts.hasReference
      ? `[参考图]
标为“场景参考”的图是用户给的参考图：场景按它来——空间与地貌、远景、构图与机位、时间与光线、配色、氛围、道具风格都尽量贴近它。
只学场景：参考图里的沙发 / 家具、人物、文字、Logo、排版和边框一律不要画进来；画面里唯一的沙发是第一张图的产品。

`
      : ''
  }${
    opts.detailPhotos
      ? `[产品细节实拍]
标为“材质参考”的 ${opts.detailPhotos} 张图是这款沙发的局部实拍（用户补拍的扶手、靠背、拉点、脚等）：造型、结构、缝线、面料纹理和颜色都按这些实拍还原，和主产品图冲突时以实拍为准。实拍里的背景、地面不要画进来。

`
      : ''
  }[场景]
${stripTableOffset(clean(pillowText(concept.scene)))}
${sceneLines.length ? '\n' + sceneLines.join('\n') + '\n' : ''}
${tier ? livingHeroBlock(tier) : `[背景是这张图的重点]
这是一张开阔的大场景海报：背景不能是一面平墙、封闭的室内房间或普通客厅。标志性主体（建筑结构或自然地貌）要大、要占据画面上半部，并向远处延伸出纵深；一直能看到地平线或天空。
画面分三层：前景（地面、地毯边缘或道具，可有少量虚化的植物、水面、沙砾）、中景（沙发）、远景（标志性主体与风景）。
整体明亮通透：白天的明亮光线，主光照亮沙发，沙发是画面里最清楚、最亮眼的主体，细节一眼看得清；不要夜景、星空、暗黑或低调光，不要让沙发陷在阴影里。
色彩饱满、有主次和冷暖对比，不要整张图一个灰调；光线有方向、有层次，带光斑、倒影或轮廓光。
`}
[构图]
横幅 16:9，${framing.camera}。
参考图中的沙发是画面唯一主角，整体完整入画、不裁切，位于画面中部略偏${other}，宽度约占画面的 ${tier ? LIVING_TIER_SCALE[tier].width : framing.width}；沙发顶部不高于画面高度的 42%，底边在 72%–80% 处，上方留出足够的空间展示结构与远景。
${PRODUCT_ANGLE_RULE}
${staging ? `地面与前景：${staging.brief}。` : '沙发下有地毯或与场景相配的地面，'}${!pillows ? '沙发上不放抱枕、靠垫或毯子。' : onePillow ? '沙发上只放 1 个抱枕。' : '沙发上摆一对同款抱枕。'}
[抱枕]
${!pillows ? NO_PILLOW_RULE : onePillow ? singlePillowRule(pillowSeatLine(opts.productState), Boolean(concept.person)) : PILLOW_RULE}
[茶几]
${catalogTable ? catalogTableHeroRule(catalogTable, singleSeat) : coffeeTableRule(findCoffeeTableStyle(concept.tableStyle), tablePlacement(singleSeat))}
${!singleSeat && tableSpotLine(opts.productState) ? tableSpotLine(opts.productState) + '\n' : ''}茶几的位置以这里的摆放规则为准，上面场景描述里关于茶几位置的说法不算数。
茶几上的花器、绿植要低矮，放在茶几远离扶手的一侧；画面里任何花瓶、绿植、枝叶都不能挡在沙发两侧扶手前面，两只扶手要完整露出。
${hasEffects ? '[功能示意不要画] 按摩、加热、律动等功能的透视窗、按摩球、热浪、波纹、箭头、图标会在后期用矢量图形叠加：画面里一律不要画这些，也不要把沙发画成剖面或半透明；沙发外观、靠背、座位和脚踏的形状与产品图完全一致。\n' : ''}${concept.person ? `[人物] ${clean(concept.person)}。人物比例真实、姿态自然放松，正在使用沙发打开的功能位；不要挡住扶手和沙发的整体轮廓。${tier ? `画面里只有这 1 位人物；${LIVING_TIER_PERSON[tier]}。` : ''}${HERO_PERSON_BODY_RULE}` : '画面里不要出现人物。'}
画面${side}上方（约画面宽度 40%、高度 40% 的区域）后期要排版标题：${tier ? '这里是背景墙上一块干净的墙面、垂下的窗帘，或落地窗上部只有天空的部分（这块区域里不要出现楼群、山体、窗框竖线和柜子格子）' : '这里是天空、远景或结构的大曲面'}，明暗均匀，不放植物、树枝、灯具、挂画、密集的小物件和强高光点（植物只能放在画面另一侧或前景角落）；但不要画成一面空墙。
商业中画幅相机质感，材质和光影像真实摄影。

[产品一致性，最重要]
沙发必须与参考图完全一致：造型、扶手、靠背分段与拉点、缝线走向、脚型、面料质感和颜色都不能改。
面料要和产品图一样真实：纱线颗粒、色点、编织起伏都清楚可见，不要画成平滑的纯色布面或塑料感；颜色不偏色、不发灰、不变深。
产品图里所有部件的开合状态原样保持：打开的脚托、后仰的靠背、升起的头枕、掀开的扶手翻板 / 储物盖 / 杯托都照样打开，收起的照样收起。${concept.functionOpen ? '\n功能位保持和产品图一样的打开状态（脚踏伸出 / 靠背后仰）。' : ''}
${opts.productState ? productStatePromptLines(opts.productState) + '\n' : ''}${dnaLines.length ? dnaLines.join('\n') + '\n' : ''}${
    concept.packaging
      ? `参考图里的产品自带包装膜与品牌标识（${concept.packaging}）：这是产品的一部分，必须原样保留——位置、大小、颜色、图案都和参考图一致，标识按原样画出，不要改字、不要重排字母、不要虚化掉。${packagingLetterRule(concept.packaging)}除此之外的保护膜、贴纸、吊牌仍然去掉。`
      : '参考图里的产品没有包装膜和品牌标识：不要给沙发添加任何包装膜、贴纸、标签、吊牌或 Logo；参考图里若有保护膜、贴纸、吊牌，一律去掉。'
  }

[禁止]
${
    concept.packaging
      ? '除沙发上原有的包装标识外，画面里不要出现任何文字、字母、数字、Logo、水印；'
      : '画面里不要出现任何文字、字母、数字、Logo、水印；'
  }不要拼图、分格、画中画、细节小窗或边框，只要一张完整的场景照片。`;
}

/**
 * 模板 D（单椅双场景）出图提示词。
 *   main：左侧竖幅 2:3 主场景，产品图原样（功能位状态不变），没有人物，上方留标题位；
 *   second：右侧横幅 4:3，同一场景，第二张整图的状态，用户要求的人物在上面放松。
 * 两张都不画透视、按摩球、符号和文字——这些在排版时用矢量叠加。
 */
export function buildSingleChairHeroPrompt(
  concept: PosterConcept,
  shot: 'main' | 'second',
  dna?: any,
  opts: { detailPhotos?: number } = {}
): string {
  const scene = stripPillowMentions(stripEffectMentions(concept.scene));
  const props = stripPillowMentions(stripEffectMentions(concept.props));
  const sceneLines = [
    concept.signature ? `标志性主体：${concept.signature}` : '',
    concept.vista ? `远景：${concept.vista}` : '',
    concept.palette ? `配色：${concept.palette}` : '',
    concept.lighting ? `光线：${concept.lighting}` : '',
    props ? `道具：${props}` : ''
  ].filter(Boolean);
  const dnaLines: string[] = [];
  if (dna?.primaryColor) dnaLines.push(`主色：${dna.primaryColor}`);
  if (Array.isArray(dna?.materials) && dna.materials.length) dnaLines.push(`材质：${dna.materials.join('、')}`);
  const extras = concept.productExtras ? `
[产品上的配件] ${concept.productExtras}。配件造型简洁真实、比例正确，只露出该露的部分，不要改变扶手和收纳袋的形状。` : '';
  const person = stripEffectMentions(concept.person || '');

  const composition =
    shot === 'main'
      ? `[构图]
竖幅 2:3，约 35mm 镜头；椅子的拍摄角度和产品图完全一致（朝向、偏转角度、机位高低都照产品图，不要转成正面、不要镜像）。椅子是画面唯一主角，完整入画不裁切，水平居中，宽度约占画面的 70%–80%；椅子顶部在画面高度的 36%–40% 处，底部在 88%–92% 处。
画面上方约 35% 是天空、远景或空间的大曲面，明暗均匀、干净，后期要在这里居中排标题，不放植物、灯具和密集的小物件。
产品图里所有部件的开合状态原样保持：打开的脚托、扶手翻板、侧袋照样打开，收起的就收起。画面里不要出现人物。`
      : `[构图]
横幅 4:3，椅子的拍摄角度和这张产品图一致（不要转成正面、不要镜像），椅子完整入画、位于画面中部略偏右，宽度约占画面 55%–65%，四周留出场景。
这一张和另一张主场景是同一个地方、同一时刻的光线与配色（标为“场景参考”的图就是主场景，空间、地面、远景、光线、色调照着它，换一个机位）。
椅子保持产品图里的状态（功能位打开 / 脚踏伸出就照样打开）。
${person ? `[人物] ${person}。人物比例真实、姿态放松，自然靠在靠背上、双腿放在伸出的脚踏上，表情惬意；人物不要挡住扶手外侧和椅子的整体轮廓。${HERO_PERSON_BODY_RULE}` : '画面里不要出现人物。'}`;

  return `高端家具品牌功能单椅的商业海报场景摄影，主题「${concept.name}」：${concept.idea}
${
    opts.detailPhotos
      ? `
[产品细节实拍]
标为“材质参考”的 ${opts.detailPhotos} 张图是这款单椅的局部实拍或另一状态：造型、缝线、拉点、面料纹理和颜色按它们还原。实拍里的背景、地面不要画进来。
`
      : ''
  }
[场景]
${scene}
${sceneLines.length ? sceneLines.join('\n') + '\n' : ''}
电影级的高级场景：开阔、有纵深和空气感，前景 / 中景（椅子）/ 远景三层分明；整体明亮通透，主光有方向，照亮椅子，带柔和轮廓光；色彩和谐，和产品色呼应。不要封闭小房间或普通客厅。

${composition}${extras}

[产品一致性，最重要]
椅子必须与标为“主产品”的图完全一致：靠背分段、侧翼、扶手弧度、侧面收纳袋、座面纵缝与拉点、底座都不能改；面料纱线颗粒清楚，颜色不偏不灰。
${dnaLines.length ? dnaLines.join('\n') + '\n' : ''}${NO_PILLOW_RULE}
[功能示意不要画] 按摩透视、按摩球、热浪、波纹、箭头、图标会在后期用矢量叠加：画面里一律不要画，也不要把椅子画成剖面或半透明。

[禁止]
画面里不要出现任何文字、字母、数字、Logo、水印；不要拼图、分格、画中画或边框，只要一张完整的场景照片。`;
}
