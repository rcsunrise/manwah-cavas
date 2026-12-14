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
