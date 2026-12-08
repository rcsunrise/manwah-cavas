import { describe, expect, it } from 'vitest';
import { buildConceptPrompt, buildTemplateAHeroPrompt, sanitizeConcept } from '../services/posterTemplate/posterConcept';
import { CONCEPT_TABLE_PLACEMENT, SINGLE_SEAT_TABLE_PLACEMENT, stripTableOffset, TABLE_PLACEMENT } from '../services/posterTemplate/coffeeTables';
import { catalogTableHeroRule } from '../services/posterTemplate/coffeeTableCatalog';

// 12-08 查 48 张主场景：约 8 张茶几被挪到扶手前面甚至沙发外侧。
// 原因是构思在场景里写“略向左错开脚托”，加上旧规则“不要挡住扶手和底部”。
describe('茶几按日常客厅摆法：沙发正前方居中', () => {
  it('出图规则：正前方、居中、不超出沙发两端，允许挡一点底座', () => {
    expect(TABLE_PLACEMENT).toContain('沙发正前方');
    expect(TABLE_PLACEMENT).toContain('不超出沙发两侧扶手的外沿');
    expect(TABLE_PLACEMENT).toContain('挡住一小段沙发底座是正常的');
    expect(TABLE_PLACEMENT).not.toContain('不要挡住沙发的扶手和底部');
  });

  it('构思不写茶几位置；出图用固定规则，并声明场景里的位置说法不算数', () => {
    const prompt = buildConceptPrompt({});
    expect(prompt).toContain(CONCEPT_TABLE_PLACEMENT);
    expect(prompt).not.toContain(TABLE_PLACEMENT);
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '墨岸', tableStyle: 'travertine_layered' }));
    expect(hero).toContain(TABLE_PLACEMENT);
    expect(hero).toContain('场景描述里关于茶几位置的说法不算数');
  });

  it('单椅：小几放侧前方，不和脚托撞', () => {
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '暖屿', singleSeat: true }));
    expect(hero).toContain(SINGLE_SEAT_TABLE_PLACEMENT);
    expect(hero).not.toContain(TABLE_PLACEMENT);
    const table = { id: 'ct-1', name: '圆几', spec: '岩板', series: 'noble', file: 'x.png' } as any;
    expect(catalogTableHeroRule(table)).toContain(TABLE_PLACEMENT);
    expect(catalogTableHeroRule(table, true)).toContain(SINGLE_SEAT_TABLE_PLACEMENT);
  });

  it('旧构思场景里的偏移、避让分句出图前去掉，其他内容保留', () => {
    const scene = '黑色沙发是画面主体。茶几置于沙发正前方约一臂距离，略向左错开脚托，长度约沙发一半、高度低于坐面。远景是林海。';
    const out = stripTableOffset(scene);
    expect(out).not.toContain('错开');
    expect(out).not.toContain('不遮扶手');
    expect(out).toContain('高度低于坐面。');
    expect(out).toContain('茶几置于沙发正前方约一臂距离');
    expect(out).toContain('黑色沙发是画面主体。');
    expect(out).toContain('远景是林海。');
    expect(stripTableOffset('沙发向左延伸，远景开阔。')).toBe('沙发向左延伸，远景开阔。');
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '墨岸', scene }));
    expect(hero).not.toContain('略向左错开脚托');
  });
});
