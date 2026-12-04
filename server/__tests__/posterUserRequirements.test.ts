import { describe, expect, it } from 'vitest';
import { cropRectForBox } from '../services/posterTemplate/detailCrop';
import { buildConceptPrompt, buildTemplateAHeroPrompt, sanitizeConcept } from '../services/posterTemplate/posterConcept';
import { DARK_DIRECTIONS, pickSceneCandidates, pickSceneDirection } from '../services/posterTemplate/sceneDirections';
import { posterPromptTags } from '../../src/utils/posterRegen';
import { describePlanParams, extractAgentActions } from '../../src/utils/agentActionProtocol';

describe('细节格：整个部位都要在裁切框里', () => {
  it('竖长的扶手不会被切掉顶部或底部', () => {
    const box = { left: 0.2, top: 0.3, width: 0.08, height: 0.3 };
    const rect = cropRectForBox(box, 2048, 1175, 1.05);
    expect(rect.top).toBeLessThanOrEqual(box.top * 1175);
    expect(rect.top + rect.height).toBeGreaterThanOrEqual((box.top + box.height) * 1175);
    expect(rect.left).toBeLessThanOrEqual(box.left * 2048);
    expect(rect.left + rect.width).toBeGreaterThanOrEqual((box.left + box.width) * 2048);
  });
});

describe('场景：整体明亮，不再自动轮换到夜景 / 星空', () => {
  it('候选和单选都不出暗调方向', () => {
    for (let i = 0; i < 40; i++) {
      const r = () => ((i * 7919) % 97) / 97;
      expect(pickSceneCandidates([], 3, r).some(d => DARK_DIRECTIONS.has(d.id))).toBe(false);
      expect(DARK_DIRECTIONS.has(pickSceneDirection([], () => i / 40).id)).toBe(false);
    }
  });

  it('构思和出图提示词要求明亮、常规茶几贴近沙发', () => {
    const prompt = buildConceptPrompt({});
    expect(prompt).toContain('整体明亮通透');
    expect(prompt).toContain('不要离沙发很远');
    expect(prompt).not.toContain('夜晚星光');
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '苔痕' }));
    expect(hero).toContain('不要夜景');
    expect(hero).toContain('离沙发约一臂距离');
    expect(hero).not.toContain('简洁的矩形、圆形或椭圆');
    expect(hero).toContain('画面里不要出现人物');
  });
});

describe('用户的个性化要求与附图', () => {
  it('用户要求原样进构思，附图逐张判断用途', () => {
    const prompt = buildConceptPrompt({
      hint: '主图要有中文标题（四字以内），沙发上有两个相同带图案的抱枕，扶手要完整',
      productImage: { data: 'x', mimeType: 'image/jpeg' },
      attachments: [
        { data: 'a', mimeType: 'image/jpeg' },
        { data: 'b', mimeType: 'image/jpeg' }
      ]
    });
    expect(prompt).toContain('四字以内');
    expect(prompt).toContain('第2张：用户附图1');
    expect(prompt).toContain('第3张：用户附图2');
    expect(prompt).toContain('attachmentRoles');
  });

  it('概念保留附图序号、附图用途、功能位与人物', () => {
    const c = sanitizeConcept({
      name: '苔痕',
      functionOpen: true,
      person: '一位年轻女性半躺在打开的功能位上看书',
      attachmentRoles: ['detail', 'scene', 'whatever'],
      details: [
        { key: 'armrest', locate: '整只扶手', title: '饱满扶手', desc: '整只扶手圆润包覆，侧面拉手开槽，金属圆脚稳固支撑', photo: 1 },
        { key: 'backrest', locate: '靠背', title: '分段靠背', desc: '分区承托', photo: 0 },
        { key: 'foot', locate: '沙发脚', title: '金属底座', desc: '稳固支撑' }
      ]
    });
    expect(c.details[0].photo).toBe(1);
    expect(c.details[0].desc.length).toBeGreaterThan(20);
    expect(c.details[1].photo).toBeUndefined();
    expect(c.attachmentRoles).toEqual(['detail', 'scene', 'ignore']);
    expect(c.functionOpen).toBe(true);
    const hero = buildTemplateAHeroPrompt(c, undefined, { detailPhotos: 1 });
    expect(hero).toContain('[人物] 一位年轻女性');
    expect(hero).toContain('产品细节实拍');
  });

  it('确认卡片带上全部附图，长要求不被截成 300 字', () => {
    const longHint = '要求'.repeat(400);
    const msg = extractAgentActions(
      `好的<agent_actions>{"plan": {"actionId": "template_poster", "title": "4/3 产品海报", "params": {"hint": "${longHint}", "attachmentUrls": ["https://a.example/1.jpg", "https://a.example/2.jpg", "javascript:x"]}}}</agent_actions>`
    );
    expect(msg.planCard?.params?.attachmentUrls).toEqual(['https://a.example/1.jpg', 'https://a.example/2.jpg']);
    expect(msg.planCard?.params?.hint?.length).toBe(800);
    const items = describePlanParams('template_poster', msg.planCard!.params);
    expect(items.some(i => i.label === '附图')).toBe(true);
  });
});

describe('出图后的提示词标签', () => {
  it('功能位打开却没有人物时，第一个就是“加入人物”', () => {
    const tags = posterPromptTags({ template: 'A', concept: { functionOpen: true, person: '' } });
    expect(tags[0].label).toContain('加入人物');
    expect(tags[0].text).toContain('功能位');
    expect(posterPromptTags({ template: 'B' })).toEqual([]);
  });
});

import { cutDetailDesc } from '../services/posterTemplate/posterConcept';
describe('细节说明不出现半句话', () => {
  it('在逗号处截断时去掉挂着的半截连接词，并补句号', () => {
    const d = cutDetailDesc('采用精工锻造的柱状金属脚，表面呈现哑光银色光泽，稳固支撑结构的同时，也为整体造型增添了轻盈感与现代气息', 40);
    expect(d).toBe('采用精工锻造的柱状金属脚，表面呈现哑光银色光泽。');
    expect(cutDetailDesc('圆润包覆 · 分割缝线', 40)).toBe('圆润包覆 · 分割缝线');
    expect(cutDetailDesc('靠背以拉点工艺分为上下两区。精准贴合人体脊椎曲线，久坐不累，同时还带来更柔软的坐感体验和包裹感受', 40)).toBe('靠背以拉点工艺分为上下两区。');
  });
});

import { COFFEE_TABLE_STYLES, coffeeTableRule, pickCoffeeTableCandidates } from '../services/posterTemplate/coffeeTables';
describe('茶几款式：现代轻奢大理石，按产品轮换、按配色挑选', () => {
  it('候选来自没用过的款式，构思列出候选，出图写进选中的那一款', () => {
    const used = COFFEE_TABLE_STYLES.slice(0, 8).map(s => s.id);
    const cands = pickCoffeeTableCandidates(used, 3, () => 0.5);
    expect(cands).toHaveLength(3);
    expect(cands.every(c => !used.includes(c.id))).toBe(true);
    const prompt = buildConceptPrompt({ tableCandidates: cands });
    for (const c of cands) expect(prompt).toContain(c.id);
    const style = COFFEE_TABLE_STYLES[0];
    expect(coffeeTableRule(style)).toContain(style.label);
    expect(coffeeTableRule(style)).toContain('不要细金属框架');
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '苔镜', tableStyle: style.id }));
    expect(hero).toContain(style.brief);
    expect(sanitizeConcept({ tableStyle: 'nope' }).tableStyle).toBeUndefined();
  });
});

import { PILLOW_RULE } from '../services/posterTemplate/posterConcept';
describe('抱枕颜色和沙发区分开', () => {
  it('构思和出图都要求抱枕和沙发明显区分', () => {
    expect(buildConceptPrompt({})).toContain(PILLOW_RULE);
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '托岚' }))).toContain('和沙发面料明显区分开');
  });
});

import { isSingleSeatDna, NO_PILLOW_RULE, stripPillowMentions, wantsPillow } from '../services/posterTemplate/posterConcept';
describe('单椅默认不放抱枕', () => {
  it('DNA 品类是单椅时构思和出图都不放抱枕', () => {
    expect(isSingleSeatDna({ subcategory: '功能单椅' })).toBe(true);
    expect(isSingleSeatDna({ category: '三人位沙发' })).toBe(false);
    expect(buildConceptPrompt({ dna: { subcategory: '单人功能沙发' } })).toContain(NO_PILLOW_RULE);
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '泊暖', singleSeat: true, pillows: false, props: '胡桃木茶几，一对焦糖色几何抱枕，羊毛地毯' }));
    expect(hero).toContain('沙发上不放抱枕');
    expect(hero).not.toContain('一对同款抱枕');
    expect(hero).not.toContain('焦糖色几何抱枕');
    expect(hero).toContain('地毯上、地面上');
  });
  it('旧概念没有 pillows 字段时按 DNA 判断；多人沙发照放', () => {
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '泊暖' }), { subcategory: '休闲椅' })).toContain('沙发上不放抱枕');
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '泊暖' }), { subcategory: '三人位' })).toContain('沙发上摆一对同款抱枕');
  });
  it('用户明确要抱枕才放；“不要抱枕”不算', () => {
    expect(wantsPillow('单椅上放一个格纹抱枕')).toBe(true);
    expect(wantsPillow('不要抱枕，湖景')).toBe(false);
    expect(stripPillowMentions('胡桃木圆几，一对雾蓝抱枕，羊毛地毯')).toBe('胡桃木圆几，羊毛地毯');
  });
  it('不放抱枕的海报，提示词标签是“加个抱枕”', () => {
    const labels = posterPromptTags({ template: 'A', concept: { pillows: false } }).map(t => t.label);
    expect(labels).toContain('加个抱枕');
    expect(labels).not.toContain('换抱枕图案');
  });
});

import { isArmTarget } from '../services/posterTemplate/detailCrop';
describe('扶手格避开遮挡', () => {
  it('扶手类部位会做左右候选与遮挡检查；出图要求花瓶绿植不挡扶手', () => {
    expect(isArmTarget({ key: 'armrest', locate: 'x' })).toBe(true);
    expect(isArmTarget({ key: 'detail_1', locate: '整只扶手' })).toBe(true);
    expect(isArmTarget({ key: 'foot', locate: '沙发脚' })).toBe(false);
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '岩织' }))).toContain('不能挡在沙发两侧扶手前面');
  });
});

import sharpLib from 'sharp';
import { circleCropRect } from '../services/posterTemplate/detailCrop';
import { ARM_DETAIL_LOCATE, sanitizeFabricConcept } from '../services/posterTemplate/fabricConcept';
import { DETAIL_CIRCLE_BG, farSideOfSofa, onDetailBackground } from '../services/posterTemplate/fabricPoster';
describe('氛围海报：圆形细节底色、整只扶手、抱枕朝向', () => {
  it('细节 1 固定是整只扶手，按扶手做遮挡检查、不做紧贴精定位', () => {
    const c = sanitizeFabricConcept({ details: [{ key: 'detail1', locate: '扶手上的按钮' }, { key: 'detail2', locate: '沙发脚' }] });
    expect(c.details[0].locate).toBe(ARM_DETAIL_LOCATE);
    expect(isArmTarget(c.details[0])).toBe(true);
    expect(c.details[1].locate).toBe('沙发脚');
  });
  it('圆形取景把部位框的对角线装进圆里', () => {
    const box = { left: 0.1, top: 0.3, width: 0.2, height: 0.4 };
    const r = circleCropRect(box, 2000, 1000);
    expect(r.width).toBe(r.height);
    expect(r.width).toBeGreaterThanOrEqual(Math.round(Math.hypot(400, 400)));
  });
  it('近端更低的一侧离镜头近，抱枕放另一端；两端一样高按右侧', async () => {
    const make = async (leftBottom: number, rightBottom: number) => {
      const w = 400, h = 200;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><polygon points="0,20 ${w},20 ${w},${rightBottom} 0,${leftBottom}" fill="#666"/></svg>`;
      return sharpLib(Buffer.from(svg)).png().toBuffer();
    };
    expect(await farSideOfSofa(await make(195, 150))).toBe('right');
    expect(await farSideOfSofa(await make(150, 195))).toBe('left');
    expect(await farSideOfSofa(await make(190, 190))).toBe('right');
  });
  it('白底细节图的白色背景换成暖浅灰，尺寸不变', async () => {
    const img = await sharpLib({ create: { width: 200, height: 200, channels: 3, background: '#ffffff' } })
      .composite([{ input: await sharpLib({ create: { width: 80, height: 80, channels: 3, background: '#556655' } }).png().toBuffer(), left: 60, top: 60 }])
      .png()
      .toBuffer();
    const out = await onDetailBackground(img);
    const { data, info } = await sharpLib(out).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([200, 200]);
    const hex = '#' + [0, 1, 2].map(i => data[i].toString(16).padStart(2, '0')).join('');
    expect(hex.toUpperCase()).toBe(DETAIL_CIRCLE_BG.toUpperCase());
  });
});

import { wantsPerson } from '../services/posterTemplate/posterConcept';
describe('默认不要人物', () => {
  it('只有明确要求才加人物', () => {
    expect(wantsPerson(undefined)).toBe(false);
    expect(wantsPerson('扶手要完整，画面明亮')).toBe(false);
    expect(wantsPerson('不要人物')).toBe(false);
    expect(wantsPerson('画面里不要出现模特')).toBe(false);
    expect(wantsPerson('加一位模特半躺在上面')).toBe(true);
    expect(wantsPerson('要有人物')).toBe(true);
  });
});

import { sanitizeFunctionEffects, stripEffectMentions, wantsFunctionEffects } from '../services/posterTemplate/posterConcept';
import { functionOverlayLayers, placeCallouts } from '../services/posterTemplate/functionOverlay';
describe('功能标注：生图不画，排版叠加', () => {
  it('用户提到按摩 / 加热 / 律动才做功能标注；构思提示词要求场景里不写透视和符号', () => {
    expect(wantsFunctionEffects('背部有按摩功能，座位有加热和律动')).toBe(true);
    expect(wantsFunctionEffects('偏未来感的湖景')).toBe(false);
    expect(buildConceptPrompt({ hint: '背部按摩，用符号体现' })).toContain('functionEffects');
    expect(buildConceptPrompt({ hint: '湖景' })).not.toContain('[功能标注');
  });
  it('清洗模型输出：kind 不认识归 feature，label 为空丢弃，最多 4 项', () => {
    const fx = sanitizeFunctionEffects([
      { kind: 'massage', label: '柔性按摩', desc: '双球上下揉按' },
      { kind: 'xx', label: '无线充电' },
      { kind: 'heat', label: '' },
      { kind: 'heat', label: 'a' }, { kind: 'heat', label: 'b' }, { kind: 'heat', label: 'c' }
    ]);
    expect(fx).toHaveLength(4);
    expect(fx[1].kind).toBe('feature');
    expect(fx[0].locate).toContain('靠背');
  });
  it('有功能标注时，出图提示词去掉透视 / 符号描述并明确不画', () => {
    expect(stripEffectMentions('一位女士半躺放松，背部透视可见两个按摩球，底部有律动波纹符号，手拿书')).toBe('一位女士半躺放松，手拿书');
    const hero = buildTemplateAHeroPrompt(sanitizeConcept({
      name: '律境', person: '一位女士半躺放松，背部透视可见按摩球',
      functionEffects: [{ kind: 'massage', label: '柔性按摩', desc: '双球上下揉按' }]
    }));
    expect(hero).toContain('[功能示意不要画]');
    expect(hero).not.toContain('透视可见按摩球');
  });
  it('标注卡放在产品两侧、避开标题区、同侧不重叠', () => {
    const cards = placeCallouts(
      [{ x: 800, y: 400 }, { x: 1100, y: 500 }, { x: 1150, y: 520 }],
      [{ w: 220, h: 90 }, { w: 220, h: 90 }, { w: 220, h: 90 }],
      { width: 2048, height: 1175, scale: 1, productRect: { left: 700, top: 300, right: 1300, bottom: 1000 }, avoid: [{ left: 0, top: 0, right: 900, bottom: 420 }] }
    );
    expect(cards[0].x + 220).toBeLessThanOrEqual(700);
    expect(cards[0].y).toBeGreaterThanOrEqual(420);
    expect(cards[1].x).toBeGreaterThanOrEqual(1300);
    expect(Math.abs(cards[2].y - cards[1].y)).toBeGreaterThanOrEqual(90);
  });
  it('能画出叠加层（符号 SVG + 文字）', async () => {
    const layers = await functionOverlayLayers({
      width: 1024, height: 588, scale: 0.5, accent: '#8E6FB8', productRect: { left: 300, top: 150, right: 700, bottom: 550 },
      effects: [
        { kind: 'massage', label: '柔性按摩', desc: '双球上下揉按', rect: { left: 350, top: 170, right: 480, bottom: 330 } },
        { kind: 'rhythm', label: '律动放松', rect: { left: 450, top: 450, right: 600, bottom: 540 } }
      ]
    });
    expect(layers.length).toBe(4);
    const png = await sharpLib({ create: { width: 1024, height: 588, channels: 3, background: '#888' } }).composite(layers).png().toBuffer();
    expect(png.length).toBeGreaterThan(1000);
  });
});
