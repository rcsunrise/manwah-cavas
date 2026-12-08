import { describe, it, expect } from 'vitest';
import { posterRegenOptions } from '../posterRegen';

describe('posterRegenOptions', () => {
  it('面料海报（B）给同版式与换版式两种整套重出，并带上现有型号/编号', () => {
    const opts = posterRegenOptions({ template: 'B', productNodeId: 'img-node-1', layout: 'hero3', code: '', label: '20250430-6#' });
    expect(opts).toHaveLength(2);
    expect(opts[0].actionId).toBe('fabric_poster');
    expect(opts[0].params).toMatchObject({ nodeId: 'img-node-1', fabricLayout: 'hero3', fabricCode: '', fabricLabel: '20250430-6#' });
    expect(opts[1].params.fabricLayout).toBe('collage4');
  });
  it('模板 A 只给再出一版；C 没有整套重出；非模板海报没有选项', () => {
    expect(posterRegenOptions({ template: 'A', productNodeId: 'p' })[0].actionId).toBe('template_poster');
    expect(posterRegenOptions({ template: 'C', layout: 'slant', moods: ['a'] }).map(o => o.label)).toEqual(['随机排版', '随机排版 ×3', '换成六边形排版', '换成圆形排版', '氛围图换一种组合', '人物抠图叠压（用现有氛围图）', '人物抠图叠压（AI 新出人物）', '重出氛围图（换人物场景）']);
    expect(posterRegenOptions(undefined)).toEqual([]);
  });
  it('单椅功能海报（D）再出一版固定走单椅版式，带上第二张整图，不重复带细节实拍', () => {
    const [opt] = posterRegenOptions({ template: 'D', productNodeId: 'p', secondImageUrl: 'https://x/2.jpg', attachmentUrls: ['https://x/d1.jpg', 'https://x/2.jpg'], hint: '赫兹风' });
    expect(opt.actionId).toBe('template_poster');
    expect(opt.params).toEqual({ nodeId: 'p', singleChair: true, secondImageUrl: 'https://x/2.jpg', hint: '赫兹风' });
    // 旧版 D 没记第二张整图：带上原附图，让构思从里面认
    expect(posterRegenOptions({ template: 'D', productNodeId: 'p', attachmentUrls: ['https://x/a.jpg'] })[0].params).toMatchObject({ singleChair: true, attachmentUrls: ['https://x/a.jpg'] });
  });
});
