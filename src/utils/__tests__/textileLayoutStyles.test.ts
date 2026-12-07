import { describe, expect, it } from 'vitest';
import { TEXTILE_STYLES } from '../../../server/services/posterTemplate/textileLayouts';
import { pickTextileLayoutStyles, TEXTILE_LAYOUT_STYLES, textileLayoutName } from '../textileLayoutStyles';
import { posterRegenOptions } from '../posterRegen';
import { extractAgentActions } from '../agentActionProtocol';

describe('随机排版', () => {
  it('前端骨架列表与服务端一致', () => {
    expect(TEXTILE_LAYOUT_STYLES.map(s => [s.id, s.name])).toEqual(TEXTILE_STYLES.map(s => [s.id, s.name]));
  });

  it('优先挑本画布没用过的骨架，彼此不重复；全用过就从最早用的开始', () => {
    const all = TEXTILE_LAYOUT_STYLES.map(s => s.id);
    const recent = all.filter(id => id !== 'gallery' && id !== 'index');
    expect(new Set(pickTextileLayoutStyles(2, recent))).toEqual(new Set(['gallery', 'index']));
    const three = pickTextileLayoutStyles(3, recent);
    expect(three).toHaveLength(3);
    expect(new Set(three).size).toBe(3);
    expect(three[2]).toBe(recent[0]);
    expect(pickTextileLayoutStyles(3, [])).toHaveLength(3);
  });

  it('版式名：生成版式按骨架名，否则斜切/六边形/圆形', () => {
    expect(textileLayoutName({ layout: 'slant', layoutStyle: 'bento' })).toBe('模块格子版');
    expect(textileLayoutName({ layout: 'hex' })).toBe('六边形版');
  });

  it('生成版式的海报菜单里三种参考图版式都能换回去', () => {
    const labels = posterRegenOptions({ template: 'C', layout: 'slant', layoutStyle: 'index', moods: [] }).map(o => o.label);
    expect(labels).toEqual(expect.arrayContaining(['随机排版', '换成斜切排版', '换成六边形排版', '换成圆形排版']));
  });

  it('对话动作：骨架只认列表里的，随机张数 1–3', () => {
    const r = extractAgentActions('好<agent_actions>{"plan": {"actionId": "textile_edit", "params": {"textileLayoutStyle": "scrapbook", "textileLayoutRandom": 3}}}</agent_actions>');
    expect(r.planCard?.params).toMatchObject({ textileLayoutStyle: 'scrapbook', textileLayoutRandom: 3 });
    const bad = extractAgentActions('好<agent_actions>{"plan": {"actionId": "textile_edit", "params": {"textileLayoutStyle": "triangle", "textileLayoutRandom": 9}}}</agent_actions>');
    expect(bad.planCard?.params?.textileLayoutStyle).toBeUndefined();
    expect(bad.planCard?.params?.textileLayoutRandom).toBeUndefined();
  });
});
