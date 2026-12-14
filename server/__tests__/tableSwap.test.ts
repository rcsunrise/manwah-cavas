import { describe, expect, it } from 'vitest';
import { catalogTablesOf } from '../services/posterTemplate/coffeeTableCatalog';
import { catalogSwapPrompt, parseTableSwap, pickRandomTableStyle, randomSwapPrompt } from '../services/posterTemplate/tableSwap';
import { COFFEE_TABLE_STYLES } from '../services/posterTemplate/coffeeTables';
import { posterPromptTags, TABLE_SWAP_TAGS } from '../../src/utils/posterRegen';

describe('换茶几', () => {
  it('认出系列和随机，普通的茶几调整不算换茶几', () => {
    expect(parseTableSwap('调整这张画面：更换茶几希望生产贵族系列的茶几')).toEqual({ mode: 'series', series: 'noble' });
    expect(parseTableSwap('茶几换成绅士系列的茶几，其他内容都不变')).toEqual({ mode: 'series', series: 'gentleman' });
    expect(parseTableSwap('茶几换成美居的')).toEqual({ mode: 'series', series: 'meiju' });
    expect(parseTableSwap('茶几随机换一款新的，其他内容都不变')).toEqual({ mode: 'random' });
    expect(parseTableSwap('调整这张画面：茶几移到沙发正前方约一臂距离，换成简洁的展厅常规款茶几')).toBeNull();
    expect(parseTableSwap('画面更明亮')).toBeNull();
  });

  it('建议按钮里的四句话都能触发换茶几', () => {
    expect(TABLE_SWAP_TAGS.map(t => parseTableSwap(t.text)?.mode)).toEqual(['series', 'series', 'series', 'random']);
    const labels = posterPromptTags({ template: 'A', concept: {} }).map(t => t.label);
    expect(labels).toEqual(expect.arrayContaining(['换贵族茶几', '换绅士茶几', '换美居茶几', '随机换茶几']));
  });

  it('提示词只换茶几、其他保持原样；随机款避开现在这款', () => {
    const table = catalogTablesOf('noble')[0];
    if (table) {
      const p = catalogSwapPrompt(table);
      expect(p).toContain(`「${table.name}」`);
      expect(p).toContain('搭配产品参考');
      expect(p).toContain('其他一切都保持原样');
    }
    const cur = COFFEE_TABLE_STYLES[0].id;
    for (let i = 0; i < 20; i++) expect(pickRandomTableStyle(cur).id).not.toBe(cur);
    expect(randomSwapPrompt(COFFEE_TABLE_STYLES[1])).toContain('原来的茶几完全去掉');
  });
});

describe('对话里换茶几的本轮提醒', () => {
  it('换系列 / 随机时提醒直接出 edit_image，别的话不加', async () => {
    const { tableSwapTurnHint } = await import('../services/posterTemplate/tableSwap');
    const h = tableSwapTurnHint('调整这张画面：茶几换成绅士系列的茶几，其他内容都不变');
    expect(h).toContain('绅士');
    expect(h).toContain('edit_image');
    expect(h).toContain('不需要用户上传参考图');
    expect(tableSwapTurnHint('茶几随机换一款新的')).toContain('茶几随机换一款新的，其他内容都不变');
    expect(tableSwapTurnHint('画面更明亮')).toBe('');
  });
});

describe('调整画面只改主场景（文字按原排版）', () => {
  it('原海报、heroFor 对得上时改主场景；涉及细节栏 / 文字、主场景对不上时改整图', async () => {
    const { sceneEditHero } = await import('../../src/utils/posterRegen');
    const tp = { template: 'A', concept: {} };
    const fresh = { imageUrl: 'p1', rawImageUrl: 'p1', heroImageUrl: 'h1', templatePoster: tp };
    expect(sceneEditHero(fresh, '茶几换成贵族系列的茶几，其他内容都不变')).toBe('h1');
    expect(sceneEditHero(fresh, '换一下底部细节图')).toBeUndefined();
    expect(sceneEditHero(fresh, '标题改大一点')).toBeUndefined();
    expect(sceneEditHero({ ...fresh, templatePoster: { template: 'B' } }, '画面更明亮')).toBeUndefined();
    // 旧方式改过的海报：主场景还是改之前的，不能拿来重排
    expect(sceneEditHero({ ...fresh, imageUrl: 'p2', rawImageUrl: 'p2', editedFrom: 'x' }, '画面更明亮')).toBeUndefined();
    // 新方式改过：heroFor 记着对应的海报
    const edited = { imageUrl: 'p3', rawImageUrl: 'p3', editedFrom: 'x', heroImageUrl: 'h3', templatePoster: { ...tp, heroFor: 'p3' } };
    expect(sceneEditHero(edited, '画面更明亮')).toBe('h3');
    // 之后被改字 / 局部重绘换了图：对不上了
    expect(sceneEditHero({ ...edited, imageUrl: 'p4' }, '画面更明亮')).toBeUndefined();
  });
});
