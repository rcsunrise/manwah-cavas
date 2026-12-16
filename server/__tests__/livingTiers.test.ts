import { beforeEach, describe, expect, it } from 'vitest';
import {
  directionSetting,
  findSceneDirection,
  findSceneStaging,
  LIVING_DIRECTIONS,
  LIVING_STAGINGS,
  LIVING_TIERS,
  LIVING_TIMES,
  pickSceneCandidates,
  pickSceneFraming,
  pickSceneStaging,
  pickSceneTime,
  resetSceneMemory
} from '../services/posterTemplate/sceneDirections';
import { buildConceptPrompt, buildTemplateAHeroPrompt, sanitizeConcept } from '../services/posterTemplate/posterConcept';
import { isScenePreferenceValue, LIVING_TIER_OPTIONS } from '../../src/types/creativeCanvas';
import { posterPromptTags } from '../../src/utils/posterRegen';
import { tierPersonRule } from '../services/imageTextEditService';
import { captureDeletion, reapplyDeletion, restoreDeletion } from '../../src/utils/canvasUndo';

describe('背景偏向：室内高 / 中 / 低', () => {
  beforeEach(() => resetSceneMemory());

  it('每档 7–8 个方向，id 不重复，都能找回并认出档位', () => {
    for (const tier of LIVING_TIERS) {
      const list = LIVING_DIRECTIONS.filter(d => directionSetting(d) === tier);
      expect(list.length).toBeGreaterThanOrEqual(7);
    }
    expect(new Set(LIVING_DIRECTIONS.map(d => d.id)).size).toBe(LIVING_DIRECTIONS.length);
    expect(directionSetting(findSceneDirection('gent_skyline_dusk')!)).toBe('indoor_mid');
  });

  it('选了某档只在这档里轮换，整档轮完之前不重复；不限不会出客厅', () => {
    for (const tier of LIVING_TIERS) {
      const used: string[] = [];
      const total = LIVING_DIRECTIONS.filter(d => directionSetting(d) === tier).length;
      for (let i = 0; i < total; i++) {
        const c = pickSceneCandidates(used, 3, Math.random, tier);
        expect(c.every(d => directionSetting(d) === tier)).toBe(true);
        expect(used).not.toContain(c[0].id);
        used.push(c[0].id);
      }
    }
    for (let i = 0; i < 20; i++) expect(pickSceneCandidates([], 3).some(d => d.family.startsWith('living_'))).toBe(false);
  });

  it('时刻、地面、机位按档位轮换', () => {
    expect(LIVING_TIMES.indoor_mid.map(t => t.id)).toContain(pickSceneTime('u', Math.random, 'indoor_mid').id);
    const st = pickSceneStaging('u', [], Math.random, 'indoor_low');
    expect(LIVING_STAGINGS.indoor_low.map(s => s.id)).toContain(st.id);
    expect(findSceneStaging(st.id)?.id).toBe(st.id);
    for (let i = 0; i < 6; i++) expect(['close', 'standard', 'tele']).toContain(pickSceneFraming('u', [], Math.random, 'indoor_low').id);
    // 室内中不用长焦（沙发塞满、天花压低），贵族只用退远的机位
    for (let i = 0; i < 6; i++) expect(['standard', 'wide_env']).toContain(pickSceneFraming('u', [], Math.random, 'indoor_mid').id);
    for (let i = 0; i < 6; i++) expect(['wide_env', 'airy']).toContain(pickSceneFraming('u', [], Math.random, 'indoor_high').id);
  });

  it('构思和主场景提示词按真实客厅写，人物服装按档位', () => {
    const candidates = LIVING_DIRECTIONS.filter(d => d.family === 'living_high').slice(0, 3);
    const cp = buildConceptPrompt({ scenePreference: 'indoor_high', sceneCandidates: candidates } as any);
    expect(cp).toContain('真实住宅客厅');
    expect(cp).toContain('贵族系列调性');
    expect(cp).not.toContain('不能是封闭的室内房间');

    const hero = buildTemplateAHeroPrompt(sanitizeConcept({ name: '静川', livingTier: 'indoor_mid', person: '一位男士半躺在打开的功能位上' }));
    expect(hero).toContain('[背景：真实住宅客厅]');
    expect(hero).not.toContain('背景不能是一面平墙');
    expect(hero).toContain('都市精英');
    expect(hero).toContain('44%–52%');
    expect(hero).toContain('露出天花');
    // 旧概念没记 livingTier：按场景方向认出档位
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '静川', sceneDirection: 'meiju_tea_time' }))).toContain('美居系列调性');
    expect(buildTemplateAHeroPrompt(sanitizeConcept({ name: '晴拥' }))).toContain('背景不能是一面平墙');
  });

  it('前端选项和服务端一致；加入人物按钮带上档位服装', () => {
    expect(LIVING_TIER_OPTIONS.map(o => o.id)).toEqual(LIVING_TIERS);
    expect(LIVING_TIERS.every(isScenePreferenceValue)).toBe(true);
    const tag = posterPromptTags({ template: 'A', concept: { functionOpen: true, livingTier: 'indoor_low' } })[0];
    expect(tag.label).toBe('加入人物（功能位） · 美居');
    expect(tag.text.indexOf('居家针织衫')).toBeLessThan(tag.text.indexOf('脚托'));
    expect(posterPromptTags({ template: 'A', concept: { livingTier: 'indoor_high' } })[0].text).toContain('腕表');
    expect(posterPromptTags({ template: 'A', concept: {} })[0].label).toBe('加入人物');
  });

  it('改图涉及人物时按档位补样貌服装，没档位不加', () => {
    expect(tierPersonRule('indoor_mid')).toContain('绅士系列');
    expect(tierPersonRule('indoor_mid')).toContain('只有 1 位人物');
    expect(tierPersonRule(undefined)).toBe('');
    expect(tierPersonRule('indoor')).toBe('');
  });
});

describe('画布删除撤销', () => {
  const n = (id: string) => ({ id, position: { x: 0, y: 0 }, data: {} }) as any;
  const e = (id: string, source: string, target: string) => ({ id, source, target }) as any;
  it('撤销放回节点和连线，之后新出的节点保留；重做再删一次', () => {
    const nodes = [n('a'), n('b'), n('c')];
    const edges = [e('ab', 'a', 'b'), e('bc', 'b', 'c')];
    const entry = captureDeletion(nodes, edges, ['b'])!;
    expect(entry.nodes.map(x => x.id)).toEqual(['b']);
    expect(entry.edges.map(x => x.id)).toEqual(['ab', 'bc']);
    const after = reapplyDeletion({ nodes, edges }, entry);
    expect(after.nodes.map(x => x.id)).toEqual(['a', 'c']);
    expect(after.edges).toEqual([]);
    const back = restoreDeletion({ nodes: [...after.nodes, n('d')], edges: after.edges }, entry);
    expect(back.nodes.map(x => x.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(back.edges.map(x => x.id)).toEqual(['ab', 'bc']);
    // 连线另一端已经不在了就不放回
    const partial = restoreDeletion({ nodes: [n('a')], edges: [] }, entry);
    expect(partial.edges.map(x => x.id)).toEqual(['ab']);
    expect(captureDeletion(nodes, edges, ['zz'])).toBeNull();
  });
});
