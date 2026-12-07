// 面料色卡海报的“随机排版”：内容不变，换一种版式骨架（与 server textileLayouts.ts 的 TEXTILE_STYLES 一致）。
// 骨架内的变化（镜像、主面料形状、底色倾向、装饰线、色卡形状）由种子决定，服务端可复现。

export const TEXTILE_LAYOUT_STYLES = [
  { id: 'editorial', name: '时尚杂志', hint: '主面料占一侧整版，另一侧氛围图网格 + 标题正文' },
  { id: 'immersive', name: '满版沉浸', hint: '面料铺满画面，氛围图、色卡、文字浮在面料上' },
  { id: 'central', name: '中轴主体', hint: '主面料居中，两侧分别是氛围图和文字色卡' },
  { id: 'cinematic', name: '横向分镜', hint: '上下分层：面料一层、氛围图一层、文字色卡一层' },
  { id: 'organic', name: '圆形拱形', hint: '大圆或拱形面料窗口，柔和聚焦' },
  { id: 'scrapbook', name: '设计手账', hint: '照片错位叠放、轻微旋转加胶带，像灵感工作台' },
  { id: 'bento', name: '模块格子', hint: '大小不一的圆角模块组成现代网格' },
  { id: 'gallery', name: '美术馆留白', hint: '大量留白，面料和氛围图像展品一样陈列' },
  { id: 'index', name: '色彩索引', hint: '色卡竖排成色彩档案，旁边写色名色值' }
] as const;

export type TextileLayoutStyleId = (typeof TEXTILE_LAYOUT_STYLES)[number]['id'];

export function isTextileLayoutStyle(v: unknown): v is TextileLayoutStyleId {
  return typeof v === 'string' && TEXTILE_LAYOUT_STYLES.some(s => s.id === v);
}

/** 版式中文名：生成版式按骨架名，参考图版式按斜切/六边形/圆形 */
export function textileLayoutName(tp: { layout?: string; layoutStyle?: string } | null | undefined): string {
  const s = TEXTILE_LAYOUT_STYLES.find(x => x.id === tp?.layoutStyle);
  if (s) return `${s.name}版`;
  return tp?.layout === 'hex' ? '六边形版' : tp?.layout === 'circle' ? '圆形版' : '斜切版';
}

/**
 * 挑 count 个骨架：优先本画布最近没用过的（recent 越靠后越新），彼此不重复；全用过了再从最早用的开始轮。
 */
export function pickTextileLayoutStyles(count: number, recent: string[], rnd: () => number = Math.random): TextileLayoutStyleId[] {
  const ids = TEXTILE_LAYOUT_STYLES.map(s => s.id) as TextileLayoutStyleId[];
  const lastUse = new Map<string, number>();
  recent.forEach((id, i) => lastUse.set(id, i));
  // 没用过的排前面（随机打乱），用过的按“越早用越靠前”
  const fresh = ids.filter(id => !lastUse.has(id)).sort(() => rnd() - 0.5);
  const used = ids.filter(id => lastUse.has(id)).sort((a, b) => lastUse.get(a)! - lastUse.get(b)!);
  return [...fresh, ...used].slice(0, Math.max(1, Math.min(count, ids.length)));
}

/** 随机种子（正整数） */
export function newLayoutSeed(rnd: () => number = Math.random): number {
  return 1 + Math.floor(rnd() * 999_999);
}
