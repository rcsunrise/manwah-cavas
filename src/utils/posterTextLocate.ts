/**
 * “修改图中文字”之前先在 4/3 产品海报（模板 A）的排版数据里找原文：
 * 底部细节格的标题 / 描述、主标题都是程序用真实字体排上去的，能在 templatePoster.concept 里找到。
 * 找到了就知道是哪一张海报；细节格文字改走 template_details 重新排版（不生图、不扣点），
 * 不再用 OCR + 局部重绘，也不会因为没指定节点而改到画布上最新的另一张图。
 */

export interface TextEdit {
  oldText?: string;
  newText: string;
}

export interface DetailTextPatch {
  slot: number;
  title: string;
  desc: string;
}

interface NodeLike {
  id: string;
  type?: string;
  data?: any;
}

/** 去掉空格和常见分隔符再比较：“升枕承颈 · 分区车缝”与“升枕承颈·分区车缝”算同一句 */
export const normalizeText = (s: string) => String(s || '').replace(/[\s·・•.,，。、:：!！?？'"“”‘’「」『』()（）\-—_|｜]/g, '');

const isPosterA = (n?: NodeLike) => Boolean(n?.data?.templatePoster?.template === 'A' && n?.data?.imageUrl);

/** 候选海报的先后：明确指定 → 选中 → 画布上从新到旧 */
function orderedPosters(nodes: NodeLike[], preferredIds: Array<string | null | undefined>): NodeLike[] {
  const posters = nodes.filter(isPosterA);
  const seen = new Set<string>();
  const out: NodeLike[] = [];
  for (const id of preferredIds) {
    const n = id ? posters.find(p => p.id === id) : undefined;
    if (n && !seen.has(n.id)) { seen.add(n.id); out.push(n); }
  }
  for (const n of [...posters].reverse()) {
    if (!seen.has(n.id)) { seen.add(n.id); out.push(n); }
  }
  return out;
}

/**
 * 每处修改的原文都能在同一张海报的细节格（标题或描述）里找到时，返回这张海报和要改的格子；
 * 否则返回 null。没写原文的修改（如只给新标题）不算细节格修改。
 */
export function locateDetailTextEdits(
  nodes: NodeLike[],
  edits: TextEdit[],
  preferredIds: Array<string | null | undefined> = []
): { nodeId: string; texts: DetailTextPatch[] } | null {
  if (!edits.length || edits.some(e => !e.oldText || !normalizeText(e.oldText))) return null;
  for (const poster of orderedPosters(nodes, preferredIds)) {
    const details: any[] = Array.isArray(poster.data.templatePoster.concept?.details) ? poster.data.templatePoster.concept.details : [];
    if (!details.length) continue;
    const patches = new Map<number, DetailTextPatch>();
    let all = true;
    for (const e of edits) {
      const want = normalizeText(e.oldText!);
      const idx = details.findIndex((d, i) => {
        const cur = patches.get(i + 1);
        return normalizeText(cur?.title ?? d?.title) === want || normalizeText(cur?.desc ?? d?.desc) === want;
      });
      if (idx < 0) { all = false; break; }
      const d = details[idx];
      const cur = patches.get(idx + 1) || { slot: idx + 1, title: String(d?.title || ''), desc: String(d?.desc || '') };
      if (normalizeText(cur.title) === want) cur.title = e.newText;
      else cur.desc = e.newText;
      patches.set(idx + 1, cur);
    }
    if (all) return { nodeId: poster.id, texts: [...patches.values()].sort((a, b) => a.slot - b.slot) };
  }
  return null;
}

/**
 * 不是细节格时找改字的目标图：先按原文在海报的主标题 / 细节格里找含这句话的那张，
 * 找不到再用明确指定 / 选中的图。都没有时返回 null（调用方要请用户 @ 或选中，不再默认改最新一张）。
 */
export function locateTextEditTarget(
  nodes: NodeLike[],
  edits: TextEdit[],
  preferredIds: Array<string | null | undefined> = []
): NodeLike | null {
  const hasImage = (n?: NodeLike) => typeof n?.data?.imageUrl === 'string' && Boolean(n.data.imageUrl);
  const wants = edits.map(e => normalizeText(e.oldText || '')).filter(Boolean);
  if (wants.length) {
    const hit = orderedPosters(nodes, preferredIds).find(p => {
      const c = p.data.templatePoster.concept || {};
      const texts = [c.name, c.title, c.subtitle, c.idea, ...(Array.isArray(c.details) ? c.details.flatMap((d: any) => [d?.title, d?.desc]) : [])]
        .map(t => normalizeText(t || ''))
        .filter(Boolean);
      return wants.every(w => texts.some(t => t.includes(w)));
    });
    if (hit) return hit;
  }
  for (const id of preferredIds) {
    const n = id ? nodes.find(x => x.id === id && hasImage(x)) : undefined;
    if (n) return n;
  }
  return null;
}
