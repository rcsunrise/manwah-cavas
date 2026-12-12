import { beforeEach, describe, expect, it } from 'vitest';
import { lastJsonObject, parseProductState, pillowSeatLine, tableSpotLine } from '../services/posterTemplate/productState';
import {
  PRODUCT_ANGLE_RULE,
  SCENE_FRAMINGS,
  DARK_DIRECTIONS,
  directionSetting,
  INDOOR_DIRECTIONS,
  hintNamesScene,
  overusedNameChars,
  pickSceneCandidates,
  pickSceneFraming,
  pickSceneStaging,
  pickSceneTime,
  rememberPosterName,
  recentSceneDirections,
  reserveSceneCandidates,
  resetSceneMemory,
  SCENE_DIRECTIONS
} from '../services/posterTemplate/sceneDirections';
import { buildTemplateAHeroPrompt, packagingLetterRule, sanitizeConcept } from '../services/posterTemplate/posterConcept';

beforeEach(() => resetSceneMemory());

describe('场景丰富度', () => {
  it('方向 id 不重复，轮换池里至少 14 个类别', () => {
    const ids = SCENE_DIRECTIONS.map(d => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    const families = new Set(SCENE_DIRECTIONS.filter(d => !DARK_DIRECTIONS.has(d.id)).map(d => d.family));
    expect(families.size).toBeGreaterThanOrEqual(14);
  });

  it('只有要求里说了场景才不给候选：加人物、抱枕这类要求照常轮换', () => {
    expect(hintNamesScene('加一位女性躺在功能位上')).toBe(false);
    expect(hintNamesScene('主图要有中文标题，沙发上两个同款抱枕')).toBe(false);
    expect(hintNamesScene('用湖景')).toBe(true);
    expect(hintNamesScene('背景换成城市天台')).toBe(true);
    expect(hintNamesScene(undefined)).toBe(false);
  });

  it('并发构思占住的候选，下一张的候选会避开它们的类别', () => {
    const first = pickSceneCandidates(recentSceneDirections('u1'), 3, () => 0.3);
    const release = reserveSceneCandidates('u1', first.map(d => d.id));
    const busyFamilies = new Set(first.map(d => d.family));
    for (let i = 0; i < 10; i++) {
      const next = pickSceneCandidates(recentSceneDirections('u1'), 3, Math.random);
      expect(next.some(d => busyFamilies.has(d.family))).toBe(false);
    }
    release(first[0].id);
    expect(recentSceneDirections('u1')).toEqual([first[0].id]);
    expect(recentSceneDirections('u2')).toEqual([]);
  });

  it('整个库没轮完之前，用过的方向不会再出现在候选里', () => {
    const rotation = SCENE_DIRECTIONS.filter(d => !DARK_DIRECTIONS.has(d.id));
    const seen: string[] = [];
    // 每次选候选里的第一个，模拟连续出图，直到快轮完
    while (seen.length < rotation.length - 3) {
      const c = pickSceneCandidates(seen, 3, Math.random);
      for (const d of c) expect(seen).not.toContain(d.id);
      seen.push(c[0].id);
    }
  });

  it('地面与前景连续 4 次、机位连续 3 次不重复，画布里存的记录也算', () => {
    const st = Array.from({ length: 4 }, () => pickSceneStaging('u1').id);
    expect(new Set(st).size).toBe(4);
    const fr = Array.from({ length: 3 }, () => pickSceneFraming('u1').id);
    expect(new Set(fr).size).toBe(3);
    for (let i = 0; i < 10; i++) {
      expect(['wood_deck', 'terrazzo']).not.toContain(pickSceneStaging('u9', ['wood_deck', 'terrazzo']).id);
      resetSceneMemory();
    }
  });

  it('命名里最近用过的字列出来让模型避开', () => {
    rememberPosterName('u1', '花序');
    rememberPosterName('u1', '书序');
    const chars = overusedNameChars('u1', ['岩映']);
    expect(chars).toEqual(expect.arrayContaining(['序', '花', '书', '岩', '映']));
  });

  it('主场景按记下的机位和地面写构图，角度一律跟产品图（旧机位 id 也认）', () => {
    const p = buildTemplateAHeroPrompt(sanitizeConcept({ name: '晴拥', framing: 'near_front', staging: 'water_edge' }));
    expect(p).toContain('约 35mm 镜头，机位稍近');
    expect(p).toContain('浅水面或倒影池');
    expect(p).toContain(PRODUCT_ANGLE_RULE);
    expect(p).not.toMatch(/接近正面|偏转约 40°–50°/);
    for (const f of SCENE_FRAMINGS) expect(f.camera).not.toMatch(/正面|偏转|侧前方/);
    const old = buildTemplateAHeroPrompt(sanitizeConcept({ name: '晴拥' }));
    expect(old).toContain(PRODUCT_ANGLE_RULE);
    expect(old).toContain('沙发下有地毯或与场景相配的地面');
  });

  it('产品图识别出的角度和打开部件写进主场景提示词', () => {
    const state = parseProductState(lastJsonObject('描述……\n{"angle":"沙发朝右前方，约 45° 三分之四侧面，看得见左侧扶手外侧面","openParts":["左侧扶手外侧的翻板向外张开，露出杯托","无"]}'));
    expect(state?.openParts).toEqual(['左侧扶手外侧的翻板向外张开，露出杯托']);
    const p = buildTemplateAHeroPrompt(sanitizeConcept({ name: '弧庭' }), undefined, { productState: state });
    expect(p).toContain('[产品图拍摄角度] 沙发朝右前方，约 45°');
    expect(p).toContain('1. 左侧扶手外侧的翻板向外张开，露出杯托');
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '弧庭' }))).not.toContain('[产品图里打开的部件');
    expect(parseProductState(lastJsonObject('看不清'))).toBeNull();
  });

  it('茶几按座位数和伸出的脚托写成画面里的具体位置', () => {
    const state = parseProductState({ angle: '沙发朝右前方', openParts: ['第 1 座脚托伸出'], facing: 'right', seats: 3, openSeats: [1] });
    expect(state).toMatchObject({ facing: 'right', seats: 3, openSeats: [1] });
    const line = tableSpotLine(state);
    expect(line).toContain('茶几放在从左数第 2–3 个座位的正前方');
    expect(line).toContain('略偏右');
    const p = buildTemplateAHeroPrompt(sanitizeConcept({ name: '展晴' }), undefined, { productState: state });
    expect(p).toContain('[茶几在画面里的具体位置]');
    // 单椅、座位数不明时不写
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '展晴', singleSeat: true }), undefined, { productState: state })).not.toContain('[茶几在画面里的具体位置]');
    expect(tableSpotLine(parseProductState({ angle: '正面', openParts: [] }))).toBe('');
    expect(tableSpotLine(parseProductState({ angle: '正面', openParts: [], seats: 4, openSeats: [1, 4] }))).toContain('第 2–3 个座位');
  });

  it('功能位打开或有人物只放 1 个抱枕，放在离打开座位最远的一端；都没有时仍是一对', () => {
    const state = parseProductState({ angle: '朝左前方', openParts: [], facing: 'left', seats: 3, openSeats: [3] });
    const p = buildTemplateAHeroPrompt(sanitizeConcept({ name: '岩序', functionOpen: true, person: '一位模特半躺在右侧功能位', props: '沙发上放一对米白底雾蓝几何线纹抱枕' }), undefined, { productState: state });
    expect(p).toContain('沙发上只放 1 个抱枕');
    expect(p).toContain('放在从左数第 1 个座位（最左端那个座位');
    expect(p).toContain('人物身边、身后、腿上也不放');
    expect(p).toContain('沙发上放一个米白底雾蓝几何线纹抱枕');
    expect(p).not.toContain('一对同款抱枕');
    // 只开了脚托、没有识别结果时按“离打开的功能位最远的一端”写
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '岩序', functionOpen: true }))).toContain('离打开的功能位最远的那一端座位');
    // 脚托没打开、没有人物：照旧一对
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '岩序' }))).toContain('沙发上摆一对同款抱枕');
    expect(pillowSeatLine(parseProductState({ angle: 'x', openParts: [], seats: 3, openSeats: [1] }))).toContain('第 3 个座位');
  });

  it('背景偏向：室内只给建筑空间、户外只给露天场景，轮完这一类之前不重复', () => {
    for (const id of INDOOR_DIRECTIONS) expect(SCENE_DIRECTIONS.some(d => d.id === id)).toBe(true);
    for (const pref of ['indoor', 'outdoor'] as const) {
      const pool = SCENE_DIRECTIONS.filter(d => !DARK_DIRECTIONS.has(d.id) && directionSetting(d) === pref);
      expect(pool.length).toBeGreaterThanOrEqual(10);
      const seen: string[] = [];
      while (seen.length < pool.length - 3) {
        const c = pickSceneCandidates(seen, 3, Math.random, pref);
        expect(c.length).toBe(3);
        for (const d of c) {
          expect(directionSetting(d)).toBe(pref);
          expect(seen).not.toContain(d.id);
        }
        seen.push(c[0].id);
      }
    }
  });

  it('室内偏向不给草地碎石这类户外地面', () => {
    for (let i = 0; i < 30; i++) {
      expect(['native_ground', 'gravel_moss']).not.toContain(pickSceneStaging('u3', [], Math.random, 'indoor').id);
    }
  });

  it('时刻与天气连续 4 次不重复', () => {
    const seen = Array.from({ length: 4 }, () => pickSceneTime('u1').id);
    expect(new Set(seen).size).toBe(4);
  });
});

describe('包装膜英文字样', () => {
  it('逐字母拼出品牌名，写进主场景提示词', () => {
    expect(packagingLetterRule('底部透明包装膜，印红色飞机图标和蓝色 CHEERS 字样')).toContain('C-H-E-E-R-S，共 6 个字母');
    expect(packagingLetterRule('底部有透明包装膜')).toBe('');
    const prompt = buildTemplateAHeroPrompt(sanitizeConcept({ name: '竹息', packaging: '座位正面透明包装膜，蓝色 CHEERS 字样' }));
    expect(prompt).toContain('C-H-E-E-R-S');
    expect(prompt).toContain('不能缺字母');
  });
});
