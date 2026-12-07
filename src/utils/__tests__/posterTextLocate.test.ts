import { describe, expect, it } from 'vitest';
import { locateDetailTextEdits, locateTextEditTarget } from '../posterTextLocate';

const poster = (id: string, name: string, details: Array<{ title: string; desc: string }>, withText = true) => ({
  id,
  type: 'generatedImageNode',
  data: { imageUrl: `https://x/${id}.webp`, withText, templatePoster: { template: 'A', concept: { name, details } } }
});

// 2026-12-06 云端画布 d5be503f：要改「雪酌」第 3 格描述，没带节点 id，结果落到最新的「听竹」上
const xuezhuo = poster('poster-xuezhuo', '雪酌', [
  { title: '臂弯有度', desc: '宽厚承托 · 圆润包裹' },
  { title: '随手安放', desc: '平面置物 · 包边收口' },
  { title: '抬首有依', desc: '升枕承颈 · 分区车缝 · 倚靠自在' }
]);
const tingzhu = poster('poster-tingzhu', '听竹', [
  { title: '臂弯有度', desc: '宽厚承托 · 圆润包裹' },
  { title: '抬首有依', desc: '优质承托 · 分区车缝' }
]);
const nodes = [xuezhuo, tingzhu];

describe('改字前按原文定位细节格', () => {
  it('没带节点 id 也能找到雪酌第 3 格，并保留这一格的标题', () => {
    const hit = locateDetailTextEdits(nodes, [{ oldText: '升枕承颈·分区车缝·倚靠自在', newText: '双层拉点 · 环抱包裹 · 倚靠更舒适' }]);
    expect(hit).toEqual({ nodeId: 'poster-xuezhuo', texts: [{ slot: 3, title: '抬首有依', desc: '双层拉点 · 环抱包裹 · 倚靠更舒适' }] });
  });

  it('几张海报都有这句时，优先指定 / 选中的那张，否则取最新一张', () => {
    const edit = [{ oldText: '宽厚承托 · 圆润包裹', newText: '宽厚承托 · 柔软包裹' }];
    expect(locateDetailTextEdits(nodes, edit, ['poster-xuezhuo'])?.nodeId).toBe('poster-xuezhuo');
    expect(locateDetailTextEdits(nodes, edit)?.nodeId).toBe('poster-tingzhu');
  });

  it('同一格的标题和描述一起改', () => {
    const hit = locateDetailTextEdits(nodes, [
      { oldText: '抬首有依', newText: '靠头舒适' },
      { oldText: '升枕承颈 · 分区车缝 · 倚靠自在', newText: '双层拉点 · 环抱包裹' }
    ]);
    expect(hit?.texts).toEqual([{ slot: 3, title: '靠头舒适', desc: '双层拉点 · 环抱包裹' }]);
  });

  it('有一处对不上细节格、或没写原文，就不算细节格修改', () => {
    expect(locateDetailTextEdits(nodes, [{ oldText: '画面里的广告语', newText: 'x' }])).toBeNull();
    expect(locateDetailTextEdits(nodes, [{ newText: '新标题' }])).toBeNull();
  });
});

describe('其他改字的目标图', () => {
  it('按原文找到含这句话的海报', () => {
    expect(locateTextEditTarget(nodes, [{ oldText: '雪酌', newText: '雪绵' }])?.id).toBe('poster-xuezhuo');
  });

  it('找不到原文时用指定 / 选中的图；都没有返回 null，不再默认改最新一张', () => {
    const other = { id: 'img-1', type: 'generatedImageNode', data: { imageUrl: 'https://x/1.webp' } };
    expect(locateTextEditTarget([...nodes, other], [{ oldText: '不存在的字', newText: 'x' }], [null, 'img-1'])?.id).toBe('img-1');
    expect(locateTextEditTarget([...nodes, other], [{ oldText: '不存在的字', newText: 'x' }])).toBeNull();
  });
});

describe('给对话模型的画布摘要', () => {
  it('别的对话生成的海报也列出 id 和细节格原文，并说明细节格用 template_details', async () => {
    const { buildCanvasSummary } = await import('../agentActionProtocol');
    const summary = buildCanvasSummary({
      dna: null,
      dnaReady: true,
      plan: null,
      planSettings: {},
      nodes: [],
      allNodes: nodes,
      conversationId: 'conv-now'
    } as any);
    expect(summary).toContain('poster-xuezhuo');
    expect(summary).toContain('升枕承颈 · 分区车缝 · 倚靠自在');
    expect(summary).toContain('一律用 template_details 的 detailTexts');
  });
});
