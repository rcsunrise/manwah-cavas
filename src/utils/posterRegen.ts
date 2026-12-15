import type { AgentActionId, AgentActionParams } from '../types/creativeCanvas';

/** 画布节点 / 对话卡片通知智能体面板去执行一个动作（走确认卡片，不直接扣点） */
export const AGENT_RUN_ACTION_EVENT = 'agent:run-action';
/** 画布节点 / 对话卡片把“关于这张图：”填进输入框，并选中该节点，方便引用修改 */
export const AGENT_COMPOSE_EVENT = 'agent:compose';

export interface PosterRegenOption {
  label: string;
  hint: string;
  actionId: AgentActionId;
  params: AgentActionParams;
}

export const POSTER_KIND_NAME: Record<string, string> = { A: '4/3 产品海报', B: '氛围海报', C: '面料色卡海报', D: '单椅功能海报' };

/**
 * 模板海报的“再次生成”候选。模板海报不是企划屏的出图结果，不能走“纯净底图”那条再生成。
 * C（面料色卡）：换排版 / 换氛围图组合只重排版不扣点；重出氛围图才扣点。
 */
export function posterRegenOptions(tp: any): PosterRegenOption[] {
  if (!tp?.template) return [];
  const nodeId = tp.productNodeId as string | undefined;
  if (tp.template === 'A') {
    return [{ label: '再出一版', hint: '换一个没用过的场景方向，重出主图（约 ￥0.5）', actionId: 'template_poster', params: nodeId ? { nodeId } : {} }];
  }
  if (tp.template === 'D') {
    // 单椅双场景：固定走单椅功能海报，带上原来的第二张整图和要求；细节实拍会从产品节点重新带上，这里不重复传
    const second: string = typeof tp.secondImageUrl === 'string' ? tp.secondImageUrl : '';
    const all: string[] = Array.isArray(tp.attachmentUrls) ? tp.attachmentUrls : [];
    const attachmentUrls = second ? [] : all;
    return [{
      label: '再出一版',
      hint: '换一个场景重出两张画面（约 ￥1）',
      actionId: 'template_poster',
      params: {
        ...(nodeId ? { nodeId } : {}),
        singleChair: true,
        ...(second ? { secondImageUrl: second } : {}),
        ...(attachmentUrls.length ? { attachmentUrls } : {}),
        ...(tp.hint ? { hint: tp.hint } : {})
      }
    }];
  }
  if (tp.template === 'B') {
    const layout: 'collage4' | 'hero3' = tp.layout === 'hero3' ? 'hero3' : 'collage4';
    const other = layout === 'hero3' ? 'collage4' : 'hero3';
    const base: AgentActionParams = { ...(nodeId ? { nodeId } : {}), fabricCode: tp.code || '', fabricLabel: tp.label || '' };
    return [
      { label: '同版式再出一套', hint: '换新的氛围方向，重出沙发/抱枕/氛围图', actionId: 'fabric_poster', params: { ...base, fabricLayout: layout } },
      {
        label: other === 'hero3' ? '换成 1 大 2 小版式再出' : '换成 4 张拼贴版式再出',
        hint: '另一种版式，同样重出一套',
        actionId: 'fabric_poster',
        params: { ...base, fabricLayout: other }
      }
    ];
  }
  if (tp.template === 'C') {
    // 当前是生成版式时，三种参考图版式都可以换回去
    const cur: string = tp.layoutStyle ? '' : tp.layout || 'slant';
    const mv = Number(tp.moodVariant) || 0;
    const LAYOUTS: Array<{ id: 'slant' | 'hex' | 'circle'; name: string }> = [
      { id: 'slant', name: '斜切' },
      { id: 'hex', name: '六边形' },
      { id: 'circle', name: '圆形' }
    ];
    const opts: PosterRegenOption[] = [
      { label: '随机排版', hint: '内容不变，换一种没用过的版式（杂志、满版、手账、色彩索引……），不扣点，几秒完成', actionId: 'textile_edit', params: { textileLayoutRandom: 1 } },
      { label: '随机排版 ×3', hint: '一次出 3 张不同版式挑着用，不扣点', actionId: 'textile_edit', params: { textileLayoutRandom: 3 } },
      ...LAYOUTS.filter(l => l.id !== cur).map(l => ({
      label: `换成${l.name}排版`,
      hint: '沿用面料和氛围图重新排版，不扣点，几秒完成',
      actionId: 'textile_edit' as AgentActionId,
      params: { textileLayout: l.id }
    }))
    ];
    if (tp.moods?.length) {
      opts.push({
        label: '氛围图换一种组合',
        hint: '同样的氛围图换拼贴摆法（大图/小图位置、格子比例），不扣点',
        actionId: 'textile_edit',
        params: { textileMoodVariant: mv + 1 }
      });
    }
    if (tp.moodStyle === 'cutout') {
      opts.push({ label: '恢复普通拼贴', hint: '去掉人物抠图，氛围图回到普通拼贴，不扣点', actionId: 'textile_edit', params: { textileMoodStyle: 'collage' } });
      opts.push({ label: '换一个抠图人物（AI，约 ￥0.5）', hint: 'AI 新出一张白底全身人物，抠图加白边压在拼贴上', actionId: 'textile_edit', params: { textileMoodStyle: 'cutout', textileCutoutAi: true } });
    } else {
      opts.push({ label: '人物抠图叠压（用现有氛围图）', hint: '从氛围图里抠出人物，加白边压在拼贴上，不扣点；背景太杂会抠不出来', actionId: 'textile_edit', params: { textileMoodStyle: 'cutout' } });
      opts.push({ label: '人物抠图叠压（AI 新出人物）', hint: 'AI 出 1 张白底全身人物再抠图，加白边压在拼贴上（约 ￥0.5）', actionId: 'textile_edit', params: { textileMoodStyle: 'cutout', textileCutoutAi: true } });
    }
    opts.push({
      label: '重出氛围图（换人物场景）',
      hint: 'AI 重新生成 3 张氛围图，换不同的人物、场景与机位（约 ￥1.5）',
      actionId: 'textile_edit',
      params: { textileMoods: 3, textileMoodVariation: true, textileMoodVariant: mv + 1 }
    });
    return opts;
  }
  return [];
}

/** 换茶几的提示词：发出去后服务端按“贵族 / 绅士 / 美居 / 随机”换茶几（server/services/posterTemplate/tableSwap.ts） */
export const TABLE_SWAP_TAGS: PosterPromptTag[] = [
  { label: '换贵族茶几', text: '调整这张画面：茶几换成贵族系列的茶几，其他内容都不变' },
  { label: '换绅士茶几', text: '调整这张画面：茶几换成绅士系列的茶几，其他内容都不变' },
  { label: '换美居茶几', text: '调整这张画面：茶几换成美居系列的茶几，其他内容都不变' },
  { label: '随机换茶几', text: '调整这张画面：茶几随机换一款新的，其他内容都不变' }
];

export interface PosterPromptTag {
  label: string;
  /** 点了填进输入框的提示词（用户可以接着改再发送） */
  text: string;
}

/**
 * 4/3 产品海报出图后给的“提示词标签”：点一下把一句写好的修改要求填进输入框，引导用户继续调整。
 * 功能位打开的沙发要有人物：出图时没加上人物就把“加入人物”放第一个。
 */
/** 室内高 / 中 / 低（贵族 / 绅士 / 美居）加人物时的服装与样貌，和服务端 LIVING_TIER_PERSON 同一套 */
export const LIVING_TIER_DRESS: Record<string, string> = {
  indoor_high: '40–55 岁、成熟稳重气质高雅，发型利落整洁，穿米白或驼色的真丝衬衫、羊绒开衫，戴一块简约腕表，神态沉静从容',
  indoor_mid: '30–45 岁的都市精英，发型干净有型，穿针织 polo 或休闲西装（女士穿亚麻西装或百褶裙），米白、驼、灰、藏青色系，戴精致腕表，姿态从容舒展',
  indoor_low: '25–35 岁的年轻家庭成员，自然蓬松的发型、笑容亲和，穿浅色居家针织衫或棉麻家居服，不戴首饰，姿态松弛随意'
};
const LIVING_TIER_SHORT: Record<string, string> = { indoor_high: '贵族', indoor_mid: '绅士', indoor_low: '美居' };

export function posterPromptTags(tp: any): PosterPromptTag[] {
  if (tp?.template !== 'A') return [];
  const concept = tp.concept || {};
  const tags: PosterPromptTag[] = [];
  if (!concept.person) {
    // 室内高 / 中 / 低的海报：动作照旧，服装和样貌按系列调性
    // 样貌服装放在最前面，按钮名也带上档位，一眼看得出区别
    const tierDress = LIVING_TIER_DRESS[concept.livingTier as string];
    const short = LIVING_TIER_SHORT[concept.livingTier as string];
    const who = tierDress ? `加入一位${short}风格的模特（${tierDress}）` : '加入一位模特（穿着简洁、姿态自然）';
    tags.push({
      label: `${concept.functionOpen ? '加入人物（功能位）' : '加入人物'}${short ? ` · ${short}` : ''}`,
      text: concept.functionOpen
        ? `调整这张画面：${who}，半躺在沙发打开的功能位那个座位的正中，双腿放在这个座位的脚托上；人物身边不放抱枕，不要挡住扶手和沙发轮廓`
        : `调整这张画面：${who}，自然地坐在沙发某一个座位的正中；人物身边不放抱枕，不要挡住扶手和沙发轮廓`
    });
  } else {
    tags.push({ label: '换一位人物', text: '调整这张画面：把人物换成（写明性别、年龄、穿着和动作），姿态自然，不要挡住扶手' });
  }
  tags.push(
    { label: '画面更明亮', text: '调整这张画面：整体提亮，用白天的明亮光线照亮沙发，让产品更清晰、更突出' },
    { label: '茶几靠近沙发', text: '调整这张画面：茶几移到沙发正前方约一臂距离，换成简洁的展厅常规款茶几' },
    // 换茶几：系列款从茶几素材库里按沙发挑真实商品，随机款换一种 AI 画的款式；只换茶几，其他内容不变
    ...TABLE_SWAP_TAGS,
    concept.pillows === false
      ? { label: '加个抱枕', text: '调整这张画面：在单椅上加一个抱枕（写明图案和颜色），颜色要和沙发面料明显区分，不要挡住扶手和靠背造型' }
      : { label: '换抱枕图案', text: '调整这张画面：沙发上两个相同的抱枕换成（写明图案和颜色）' },
    { label: '换个场景', text: '调整这张画面：背景换成（写明场景，如清晨湖边玻璃屋），保持明亮开阔' },
    { label: '细节格背景与主画面一致', text: '调整这张画面：只改底部每张细节小图方框里面的背景——沙发局部后面的白底、纯色或棚拍背景，换成和上方主画面同一场景的地面与环境（同样的材质、光线和色调），沙发局部本身不变；底部细节栏的米白底色、分隔线、文字和版式都保持原样，不要把主画面延伸到细节栏里' }
  );
  // 只改底部细节格文案（3–6 格）：预填当前文案，用户改完发送即可（走 template_details，不重新生图、不扣点）
  const details: any[] = Array.isArray(concept.details) ? concept.details.slice(0, 6) : [];
  if (details.length) {
    // 3 格沿用左/中/右；4–6 格按从左到右第几格
    const pos = details.length === 3 ? ['左格', '中格', '右格'] : details.map((_, i) => `第${i + 1}格`);
    const cur = details.map((d, i) => `${pos[i]}「${d?.title || ''}｜${d?.desc || ''}」`).join('，');
    tags.push({ label: '改细节文案', text: `只改底部细节格文案（画面和细节图不变）：${cur}。改成：` });
  }
  tags.push({ label: '换细节实拍', text: '底部细节格换成我上传的实拍（画面不变）：图1 放左格、图2 放中格、图3 放右格' });
  return tags;
}

/** 模板 A 主场景占画布高度的比例（与 server/services/posterTemplate/templateA.ts 的 TEMPLATE_A_HERO_RATIO 一致） */
export const TEMPLATE_A_HERO_RATIO = 0.765;

/**
 * 整图修改 4/3 产品海报时，底部细节栏要不要原样保留：改图模型会把细节图和小字一起重画走样。
 * 要求里明确要改细节栏（细节格、底部、小图、细节文案）时不保留。返回要保留的底部高度比例，不保留返回 undefined。
 */
export function bottomStripToKeep(tp: any, instruction: string): number | undefined {
  if (tp?.template !== 'A') return undefined;
  if (/细节格|细节栏|细节图|细节小图|底部|小图|细节文案|细节实拍/.test(String(instruction || ''))) return undefined;
  return 1 - TEMPLATE_A_HERO_RATIO;
}

/**
 * “调整画面”能不能只改无字主场景、再按原文字重新排版（文字不会被改图模型重画走样，12-14「潮憩」）。
 * 返回要改的主场景图地址；不行（不是 4/3 海报、要求涉及细节栏或文字、主场景已经和这张海报对不上）返回 undefined，走整图修改。
 * 主场景对得上：templatePoster.heroFor 记着它对应的海报图；没有记录的老海报只认没改过的原图。
 */
export function sceneEditHero(data: any, instruction: string): string | undefined {
  const tp = data?.templatePoster;
  const hero = data?.heroImageUrl;
  if (tp?.template !== 'A' || typeof hero !== 'string' || !hero) return undefined;
  if (bottomStripToKeep(tp, instruction) === undefined) return undefined;
  if (/文字|标题|文案|字体|改字|标语|副标题/.test(String(instruction || ''))) return undefined;
  if (tp.heroFor) return tp.heroFor === data.imageUrl ? hero : undefined;
  return !data.editedFrom && data.imageUrl === data.rawImageUrl ? hero : undefined;
}
