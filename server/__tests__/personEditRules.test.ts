import { describe, expect, it } from 'vitest';
import { PERSON_EDIT_RULES, involvesPerson, parseLastJson, personReviewIssues, cropPersonRegion, wantsFunctionSeat, parseOpenSeat, openSeatHint, structureReviewPrompt } from '../services/imageTextEditService';
import { posterPromptTags } from '../../src/utils/posterRegen';

describe('修改画面：是否涉及人物', () => {
  it('画布 d5be503f 里那几条加人物 / 调人物的指令都算', () => {
    expect(involvesPerson('移除打开脚托位置的抱枕，加入一位成年女性自然躺靠在沙发上，身体舒展并由打开的脚托承托')).toBe(true);
    expect(involvesPerson('加入一位穿着简洁的成年模特，自然放松地半躺在沙发打开的功能位上')).toBe(true);
    expect(involvesPerson('将现有人物调整至脚托已打开的对应座位上自然半躺，背部倚靠该座位靠背')).toBe(true);
  });

  it('换背景、只去掉人物的不算', () => {
    expect(involvesPerson('将主场景背景改为高端大平层客厅：开阔通透、落地窗与城市远景')).toBe(false);
    expect(involvesPerson('移除画面中的人物，保留沙发和场景')).toBe(false);
    expect(involvesPerson('去掉人物，换成湖景')).toBe(false);
  });
});

describe('人物规则', () => {
  it('包含抱枕、坐座位正中、手脚数量三条', () => {
    expect(PERSON_EDIT_RULES).toContain('最多保留 1 个抱枕');
    expect(PERSON_EDIT_RULES).toContain('人物身边的扶手上');
    expect(PERSON_EDIT_RULES).toContain('拼缝');
    expect(PERSON_EDIT_RULES).toContain('多余的手');
  });

  it('“加入人物”标签要求坐在座位正中、身边不放抱枕', () => {
    const tag = posterPromptTags({ template: 'A', concept: { functionOpen: true } })[0];
    expect(tag.label).toContain('加入人物');
    expect(tag.text).toContain('正中');
    expect(tag.text).toContain('不放抱枕');
  });
});

describe('人物复核结果解析', () => {
  it('取描述文字后面最后一个 JSON（容忍代码块）', () => {
    expect(parseLastJson('第一只手在她腿上 {不是json}，第二只……\n```json\n{"attached":2,"detached":1}\n```')).toEqual({ attached: 2, detached: 1 });
    expect(parseLastJson('看不清')).toBeNull();
  });

  it('全部通过', () => {
    expect(personReviewIssues({ hand: [{ person: true, attached: 2, detached: 0 }, null], pillow: { near: false }, seam: { onSeam: false } })).toEqual([]);
  });

  it('两个看手的模型任一看到多余的手就算；抱枕、拼缝各自判断', () => {
    const issues = personReviewIssues({
      hand: [{ person: true, attached: 2, detached: 1 }, { person: true, attached: 2, detached: 0 }],
      pillow: { near: 'true' },
      seam: { onSeam: true }
    });
    expect(issues).toEqual(['出现了多余的手或肢体', '人物身边还有抱枕', '人物坐在两个座位之间的拼缝上']);
  });

  it('没画出人物', () => {
    expect(personReviewIssues({ hand: [{ person: false, attached: 0, detached: 0 }], pillow: null, seam: null })).toEqual(['画面里没有出现人物']);
  });

  it('一个回答都没拿到返回 null（当作没复核，不触发重出）', () => {
    expect(personReviewIssues({ hand: [null, null], pillow: null, seam: null })).toBeNull();
  });
});

describe('人物区域裁切', () => {
  it('框不合法返回 null，合法框裁出放大 1.3 倍的区域', async () => {
    const sharp = (await import('sharp')).default;
    const img = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: '#888' } }).png().toBuffer();
    expect(await cropPersonRegion(img, null)).toBeNull();
    expect(await cropPersonRegion(img, [500, 500, 400, 600])).toBeNull();
    const crop = await cropPersonRegion(img, [281, 547, 521, 828]);
    const meta = await sharp(crop!).metadata();
    // 原框约 575×369 像素，放大 1.3 倍后约 748×479，再缩到 1280 内
    expect(meta.width! / meta.height!).toBeCloseTo(748 / 479, 1);
  });
});

describe('4/3 海报整图修改时底部细节栏原样保留', () => {
  it('只替换上方画面，底部 23.5% 取原图', async () => {
    const sharp = (await import('sharp')).default;
    const { keepBottomStrip } = await import('../services/imageTextEditService');
    const original = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: '#ff0000' } }).png().toBuffer();
    const edited = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: '#0000ff' } }).png().toBuffer();
    const out = await keepBottomStrip(edited, original, 1 - 0.765);
    const px = async (y: number) => [...(await sharp(out).extract({ left: 1000, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    expect(await px(100)).toEqual([0, 0, 255]);
    expect(await px(1500)).toEqual([255, 0, 0]);
    expect(await px(Math.round(1536 * 0.765) + 1)).toEqual([255, 0, 0]);
    expect(await keepBottomStrip(edited, original, undefined)).toBe(edited);
  });

  it('要求里明确要改细节栏时不保留；非模板 A 不保留', async () => {
    const { bottomStripToKeep } = await import('../../src/utils/posterRegen');
    const tp = { template: 'A' };
    expect(bottomStripToKeep(tp, '加入一位模特半躺在功能位上')).toBeCloseTo(0.235, 3);
    expect(bottomStripToKeep(tp, '细节格背景与主画面一致')).toBeUndefined();
    expect(bottomStripToKeep(tp, '底部三格换成实拍')).toBeUndefined();
    expect(bottomStripToKeep({ template: 'D' }, '加入人物')).toBeUndefined();
  });
});

describe('功能位与沙发结构（2026-12-07 雪序：人物坐到第 2 座、另开了脚托）', () => {
  it('要求里说功能位 / 脚托才去定位', () => {
    expect(wantsFunctionSeat('加入一位模特，半躺在沙发打开的功能位那个座位的正中，双腿放在这个座位的脚托上')).toBe(true);
    expect(wantsFunctionSeat('加入一位模特自然地坐在沙发某一个座位的正中')).toBe(false);
  });

  it('定位回答整理成座位序号和位置描述', () => {
    const seat = parseOpenSeat(parseLastJson('第 3 个座位脚托已伸出。\n{"seats":3,"open":[3],"box_2d":[276,569,531,850]}'));
    expect(seat).toEqual({ seats: 3, open: [3], box: [276, 569, 531, 850] });
    const hint = openSeatHint(seat!);
    expect(hint).toContain('从左数第 3 个座位');
    expect(hint).toContain('最右端');
    expect(hint).toContain('57%–85%');
    expect(hint).toContain('不要另外打开');
    expect(parseOpenSeat({ seats: 3, open: [] })).toBeNull();
    expect(parseOpenSeat({ seats: 3, open: [5] })).toBeNull();
    expect(parseOpenSeat(null)).toBeNull();
  });

  it('结构对比的问题带上原图伸出的座位', () => {
    expect(structureReviewPrompt({ seats: 3, open: [3] })).toContain('从左数第 3 个座位');
    expect(structureReviewPrompt(null)).not.toContain('原图脚托伸出的是');
  });

  it('没坐功能位、沙发结构被改都算问题；不要求功能位时不看座位', () => {
    const structure = { structureSame: false, personSeat: 2, onOpenSeat: false };
    const base = { hand: [{ person: true, attached: 2, detached: 0 }], pillow: { near: false }, seam: { onSeam: false } };
    expect(personReviewIssues({ ...base, structure, checkOpenSeat: true })).toEqual([
      '人物没有坐在脚托已伸出的那个座位上',
      '沙发结构被改了（座位、扶手箱或脚托和原图不一致）'
    ]);
    expect(personReviewIssues({ ...base, structure: { structureSame: true, onOpenSeat: false } })).toEqual([]);
    expect(personReviewIssues({ ...base, structure: null, checkOpenSeat: true })).toEqual([]);
  });

  it('人物规则写明不另开脚托、不加扶手箱', () => {
    expect(PERSON_EDIT_RULES).toContain('不要为了放人物去打开别的座位的脚托');
    expect(PERSON_EDIT_RULES).toContain('不要新增扶手箱');
  });
});
