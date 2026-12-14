import sharp from 'sharp';
import { chatCompletionText } from './chatFallback';
import {
  buildCatalogSheet,
  catalogTablesOf,
  CatalogCoffeeTable,
  COFFEE_TABLE_SERIES_LABEL,
  CoffeeTableSeries,
  findCatalogTable,
  loadCatalogTableImage
} from './coffeeTableCatalog';
import { COFFEE_TABLE_STYLES, CoffeeTableStyle, findCoffeeTableStyle } from './coffeeTables';
import { lastJsonObject } from './productState';

/**
 * 海报出图后“换茶几”：只换茶几，沙发、人物、抱枕、场景、光线、构图和文字都不动（12-14 用户在「潮弧」上要换成贵族系列，
 * 智能体不知道贵族是我们的茶几系列，反问“是品牌款式还是欧式风格”）。
 * 选了系列：从该系列目录里按画面里的沙发挑一款真实商品，把商品图作为“搭配产品参考”交给改图模型；
 * 随机：从文字款式库里换一款没用过的。
 */
export type TableSwapRequest = { mode: 'series'; series: CoffeeTableSeries } | { mode: 'random' };

const SERIES_WORDS: Array<[RegExp, CoffeeTableSeries]> = [
  [/贵族/, 'noble'],
  [/绅士/, 'gentleman'],
  [/美居/, 'meiju']
];

/** 要求里是不是“换茶几”：提到茶几，并且点了系列（贵族 / 绅士 / 美居）或说了随机 */
export function parseTableSwap(instruction: string): TableSwapRequest | null {
  const text = String(instruction || '');
  if (!/茶几/.test(text)) return null;
  for (const [re, series] of SERIES_WORDS) if (re.test(text)) return { mode: 'series', series };
  if (/随机/.test(text)) return { mode: 'random' };
  return null;
}

export interface TableSwapPlan {
  /** 写进 concept.tableStyle：ct-商品编码 或文字款式 id */
  tableStyle: string;
  /** 给用户看的名字，如「贵族 · 贝莱尔长茶几」 */
  label: string;
  /** 真实商品图（随机款没有） */
  image?: Buffer;
  /** 追加到改图提示词里的要求 */
  prompt: string;
}

const KEEP_REST =
  '除了茶几和茶几上的摆件，画面里其他一切都保持原样：沙发（造型、颜色、材质、脚托与扶手的开合状态）、人物、抱枕、地毯与地面、背景、光线、机位与构图、文字和版式都不要改。';

function placementRule(): string {
  return '新茶几放在原来那张茶几的位置、和原茶几差不多的占地范围：在沙发正前方，长边和沙发平行，左右两端不超出沙发两侧扶手的外沿，不压住伸出的脚托，不挡扶手正面；原茶几如果偏到了沙发外侧，就移回沙发正前方。茶几上最多一两件小摆件（花器、书、托盘）。';
}

export function catalogSwapPrompt(table: CatalogCoffeeTable): string {
  return (
    `[换茶几] 把画面里现有的茶几整个换成我们的真实商品「${table.name}」（规格材质：${table.spec}），标为“搭配产品参考”的那张图就是它：` +
    '造型、台面形状、台面材质与纹理、颜色、底座 / 桌腿结构都必须和参考图一致，不要换款、不要改颜色、不要加减结构；参考图里的白底、阴影不要画进来。' +
    (/凳/.test(table.name) ? '这款茶几带配套凳子，凳子按参考图一起摆在茶几旁。' : '') +
    '原来的茶几完全去掉，不要留下残影或叠在一起。茶几按规格尺寸和沙发保持真实比例，透视、光影、投影与场景一致。' +
    placementRule() +
    KEEP_REST
  );
}

export function randomSwapPrompt(style: CoffeeTableStyle): string {
  return (
    `[换茶几] 把画面里现有的茶几整个换成这一款：${style.label}——${style.brief}。颜色和材质与沙发、场景配色协调，原来的茶几完全去掉，不要留下残影。` +
    '茶几整体长度约为沙发的一半到三分之二，透视、光影、投影与场景一致。' +
    placementRule() +
    KEEP_REST
  );
}

/** 随机款：从文字款式库里挑一款，避开现在这张用的 */
export function pickRandomTableStyle(currentTableStyle?: string, random: () => number = Math.random): CoffeeTableStyle {
  const pool = COFFEE_TABLE_STYLES.filter(s => s.id !== currentTableStyle);
  return pool[Math.floor(random() * pool.length)] || COFFEE_TABLE_STYLES[0];
}

const PICK_PROMPT = (series: CoffeeTableSeries, items: CatalogCoffeeTable[], exclude?: string) =>
  [
    `图1 是一张沙发海报，图2 是我们「${COFFEE_TABLE_SERIES_LABEL[series]}」系列的茶几目录（每格左上角红色数字是编号）。`,
    '请看图1 里沙发的款式、线条、颜色和材质，从目录里挑一款造型语言和风格最搭的茶几（圆润沙发配圆润茶几，利落直线配方正茶几，颜色深浅与沙发、场景协调）。',
    exclude ? `不要选画面里现在已经在用的那款（${exclude}）。` : '',
    '清单：',
    ...items.map((t, i) => `${i + 1}｜${t.name}｜${t.spec}`),
    '先用一两句话说明理由，最后一行只输出 JSON：{"pick":编号}'
  ]
    .filter(Boolean)
    .join('\n');

/** 按画面里的沙发从系列目录里挑一款；模型失败时取第一款没在用的 */
export async function pickCatalogTableForPoster(
  posterImage: Buffer,
  series: CoffeeTableSeries,
  userId: string,
  currentTableStyle?: string
): Promise<CatalogCoffeeTable> {
  const items = catalogTablesOf(series);
  if (!items.length) throw new Error(`茶几素材库里没有「${COFFEE_TABLE_SERIES_LABEL[series]}」系列`);
  const current = findCatalogTable(currentTableStyle);
  const fallback = items.find(i => i.id !== current?.id) || items[0];
  if (items.length === 1) return items[0];
  try {
    const [poster, sheet] = await Promise.all([
      sharp(posterImage, { failOn: 'none' }).resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(),
      buildCatalogSheet(series)
    ]);
    const r = await chatCompletionText({
      prompt: PICK_PROMPT(series, items, current?.name),
      images: [
        { mimeType: 'image/jpeg', data: poster.toString('base64') },
        { mimeType: 'image/jpeg', data: sheet.toString('base64') }
      ],
      temperature: 0.2,
      userId,
      models: ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol'],
      timeoutMs: 40_000
    });
    const k = Math.round(Number(lastJsonObject(r.text)?.pick));
    const picked = Number.isFinite(k) ? items[k - 1] : undefined;
    if (picked && picked.id !== current?.id) return picked;
  } catch (err: any) {
    console.warn(`[TableSwap] 按沙发挑「${COFFEE_TABLE_SERIES_LABEL[series]}」茶几失败，用目录里的一款:`, err?.message || err);
  }
  return fallback;
}

/** 把换茶几的要求落成具体的一款：真实商品（带商品图）或随机文字款 */
export async function planTableSwap(
  req: TableSwapRequest,
  posterImage: Buffer,
  userId: string,
  currentTableStyle?: string
): Promise<TableSwapPlan> {
  if (req.mode === 'random') {
    const style = pickRandomTableStyle(currentTableStyle);
    return { tableStyle: style.id, label: `随机 · ${style.label}`, prompt: randomSwapPrompt(style) };
  }
  const table = await pickCatalogTableForPoster(posterImage, req.series, userId, currentTableStyle);
  const image = await sharp(await loadCatalogTableImage(table), { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { tableStyle: table.id, label: `${COFFEE_TABLE_SERIES_LABEL[req.series]} · ${table.name}`, image, prompt: catalogSwapPrompt(table) };
}

/** 旧款 id 的可读名字（给对话里的说明用） */
export function tableStyleLabel(id?: string): string {
  const t = findCatalogTable(id);
  if (t) return `${COFFEE_TABLE_SERIES_LABEL[t.series]} · ${t.name}`;
  return findCoffeeTableStyle(id)?.label || '';
}

/** 对话里这句话是“换茶几”时给智能体的本轮提醒（系列名是我们的茶几素材库，不是风格），不是就返回空串 */
export function tableSwapTurnHint(userText: string): string {
  const req = parseTableSwap(userText || '');
  if (!req) return '';
  const what = req.mode === 'series'
    ? `“${COFFEE_TABLE_SERIES_LABEL[req.series]}”是我们茶几素材库里的系列（贵族 / 绅士 / 美居三个系列都有真实商品图，系统会按沙发款式自动挑一款）`
    : '随机换茶几由系统从茶几款式库里换一款没用过的';
  const instruction = req.mode === 'series' ? `茶几换成${COFFEE_TABLE_SERIES_LABEL[req.series]}系列的茶几，其他内容都不变` : '茶几随机换一款新的，其他内容都不变';
  return `【本轮是换茶几】${what}。不需要用户上传参考图，也不要问用户要哪种风格、是否自由诠释；直接回复一句并附上 edit_image 动作块，instruction 写“${instruction}”，nodeId 填用户 @ 或选中的海报（没有就填画布里最近一张海报）。即使之前的回复问过参考图，这次也直接出动作块。`;
}
