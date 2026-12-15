import type { Edge, Node } from '@xyflow/react';

/** 一次删除：被删的节点和跟着断掉的连线，撤销时原样放回 */
export interface DeletionEntry {
  nodes: Node[];
  edges: Edge[];
}

export const UNDO_LIMIT = 30;

/** 删除前记下要删的节点及其连线 */
export function captureDeletion(nodes: Node[], edges: Edge[], ids: Iterable<string>): DeletionEntry | null {
  const set = new Set(ids);
  const removed = nodes.filter(n => set.has(n.id));
  if (!removed.length) return null;
  return { nodes: removed, edges: edges.filter(e => set.has(e.source) || set.has(e.target)) };
}

/** 撤销：把删掉的节点放回（之后新出的节点保留，不回滚其他改动），连线两端都在才放回 */
export function restoreDeletion(cur: { nodes: Node[]; edges: Edge[] }, entry: DeletionEntry): { nodes: Node[]; edges: Edge[] } {
  const have = new Set(cur.nodes.map(n => n.id));
  const back = entry.nodes.filter(n => !have.has(n.id)).map(n => ({ ...n, selected: true }));
  const nodes = [...cur.nodes.map(n => (n.selected ? { ...n, selected: false } : n)), ...back];
  const ids = new Set(nodes.map(n => n.id));
  const haveEdge = new Set(cur.edges.map(e => e.id));
  const edges = [...cur.edges, ...entry.edges.filter(e => !haveEdge.has(e.id) && ids.has(e.source) && ids.has(e.target))];
  return { nodes, edges };
}

/** 重做：再删一次这些节点 */
export function reapplyDeletion(cur: { nodes: Node[]; edges: Edge[] }, entry: DeletionEntry): { nodes: Node[]; edges: Edge[] } {
  const set = new Set(entry.nodes.map(n => n.id));
  return {
    nodes: cur.nodes.filter(n => !set.has(n.id)),
    edges: cur.edges.filter(e => !set.has(e.source) && !set.has(e.target))
  };
}
