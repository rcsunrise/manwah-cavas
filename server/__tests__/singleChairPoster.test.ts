import { describe, expect, it } from 'vitest';
import { applyDualLayout, buildSingleChairHeroPrompt, dualDefaultHint, orderDualDetails, sanitizeConcept, wantsFunctionEffects, wantsPerson } from '../services/posterTemplate/posterConcept';
import { panelColorFrom, sentenceLines } from '../services/posterTemplate/singleChairPoster';

const raw = (extra: any = {}) => ({
  name: '野息',
  subtitle: '背部按摩，把休息调回自己的节奏。',
  layout: 'dual',
  secondProduct: 2,
  singleSeat: true,
  attachmentRoles: ['detail', 'product', 'detail'],
  details: [
    { key: 'backrest', locate: '靠背', title: '分段按摩靠背', desc: '侧翼向内围合，横缝分出背腰。背内滚轮揉按，作用区见透视。', photo: 1 },
    { key: 'armrest', locate: '扶手', title: '弧形扶手与侧袋', desc: '上包顺弧外翻。侧袋收纳遥控器。', photo: 2 },
    { key: 'seat', locate: '座面', title: '双拉点座面', desc: '两道纵缝分出三幅软包。', photo: 3 }
  ],
  scene: '高山草甸上的一块平整岩台，晨雾散开。',
  ...extra
});

describe('单椅双场景版式', () => {
  it('单椅 + 第二张整图时保留 dual，第二张整图不当细节格', () => {
    const c = sanitizeConcept(raw());
    expect(c.subtitle).toBe('背部按摩，把休息调回自己的节奏。');
    applyDualLayout(c, [true, true, true]);
    expect(c.layout).toBe('dual');
    expect(c.secondProduct).toBe(2);
    expect(c.details[1].photo).toBeUndefined();
    expect(c.details[0].photo).toBe(1);
  });

  it('不是单椅、第二张图没读到或是场景图时退回 standard', () => {
    const notSingle = sanitizeConcept(raw({ singleSeat: false }));
    applyDualLayout(notSingle, [true, true, true]);
    expect(notSingle.layout).toBe('standard');
    expect(notSingle.secondProduct).toBeUndefined();

    const missing = sanitizeConcept(raw());
    applyDualLayout(missing, [true, false, true]);
    expect(missing.layout).toBe('standard');

    const scene = sanitizeConcept(raw({ attachmentRoles: ['detail', 'scene', 'detail'] }));
    applyDualLayout(scene, [true, true, true]);
    expect(scene.layout).toBe('standard');
  });

  it('点了“单椅功能海报”：以用户指定的第二张整图为准，不看模型的 layout / 单椅 / 用途判断', () => {
    const c = sanitizeConcept(raw({ layout: 'standard', secondProduct: 0, singleSeat: false, attachmentRoles: ['detail', 'scene', 'detail', 'detail'] }));
    applyDualLayout(c, [true, true, true, true], { secondProduct: 4 });
    expect(c.layout).toBe('dual');
    expect(c.secondProduct).toBe(4);
    expect(c.singleSeat).toBe(true);
    expect(c.attachmentRoles?.[3]).toBe('product');
  });

  it('点了“单椅功能海报”但没指定第二张：用模型认出的；模型也没认出就退回 standard（前端据此不出图）', () => {
    const picked = sanitizeConcept(raw({ layout: 'standard', singleSeat: false }));
    applyDualLayout(picked, [true, true, true], { secondProduct: 0 });
    expect(picked.layout).toBe('dual');
    expect(picked.secondProduct).toBe(2);

    const none = sanitizeConcept(raw({ secondProduct: 0 }));
    applyDualLayout(none, [true, true, true], { secondProduct: 0 });
    expect(none.layout).toBe('standard');

    const unreadable = sanitizeConcept(raw());
    applyDualLayout(unreadable, [true, true, false], { secondProduct: 3 });
    expect(unreadable.layout).toBe('standard');
  });

  it('单椅功能海报没写要求时补上人物和功能；写了就不重复补', () => {
    const empty = dualDefaultHint(undefined);
    expect(wantsPerson(empty)).toBe(true);
    expect(wantsFunctionEffects(empty)).toBe(true);
    const own = '一位女生半躺，展示背部按摩';
    expect(dualDefaultHint(own)).toBe(own);
  });

  it('出图提示词：主场景无人物、竖幅；第二张带人物、按主场景同场景；都不画符号', () => {
    const c = sanitizeConcept(raw({ person: '一位穿米白针织衫的年轻女性半躺放松', productExtras: '右侧收纳袋里插着一个黑色遥控器' }));
    const main = buildSingleChairHeroPrompt(c, 'main');
    const second = buildSingleChairHeroPrompt(c, 'second');
    expect(main).toContain('竖幅 2:3');
    expect(main).toContain('画面里不要出现人物');
    expect(main).toContain('遥控器');
    expect(second).toContain('横幅 4:3');
    expect(second).toContain('年轻女性');
    expect(second).toContain('场景参考');
    for (const p of [main, second]) expect(p).toContain('按摩球');
  });
});

describe('圆形细节按部位排位', () => {
  it('模型给的顺序是扶手、靠背、座面时，重排成靠背、扶手、座面', () => {
    const out = orderDualDetails([
      { key: 'armrest', title: '弧形扶手侧袋' },
      { key: 'backrest', title: '分区按摩靠背' },
      { key: 'seat', title: '拉点温感座面' }
    ]);
    expect(out.map(d => d.key)).toEqual(['backrest', 'armrest', 'seat']);
  });

  it('认不出的部位按原顺序补空位', () => {
    const out = orderDualDetails([
      { key: 'detail_1', title: '匠心细节' },
      { key: 'seat', title: '双拉点座面' },
      { key: 'detail_3', title: '温润质感' }
    ]);
    expect(out.map(d => d.key)).toEqual(['detail_1', 'detail_3', 'seat']);
  });
});

describe('单椅海报排版小工具', () => {
  it('正文按句号分行', () => {
    expect(sentenceLines('侧翼向内围合，横缝分出背腰。背内滚轮揉按。')).toBe('侧翼向内围合，横缝分出背腰。\n背内滚轮揉按。');
    expect(sentenceLines(undefined)).toBe('');
  });

  it('面板色取产品色相、压深', () => {
    const c = panelColorFrom([196, 110, 50]);
    const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(0.299 * r + 0.587 * g + 0.114 * b).toBeLessThan(100);
    expect(panelColorFrom(null)).toBe('#6B4129');
  });
});

describe('人物要求识别', () => {
  it('“女生 / 男生”也算要人物', () => {
    expect(wantsPerson('图二有一个女生坐在上面，姿态放松')).toBe(true);
    expect(wantsPerson('一个男孩在看书')).toBe(true);
    expect(wantsPerson('不要人物')).toBe(false);
  });
});
