import { describe, it, expect } from 'vitest';
import { buildRenderCandidatesPayload } from '../engine/renderPayloadBuilder';
import { STANDARD_SHOT_TEMPLATES, SCENE_MASTER_TEMPLATE } from '../data/shotTemplates';
import { SPACE_PROTOTYPES } from '../data/spacePresets';
import { STYLE_PRESETS } from '../data/stylePresets';
import { INITIAL_MANWAH_PRODUCTS } from '../data/productAssets';
import { PlacementEngine } from '../engine/placementEngine';
import { ShotInstance, ShotRevision } from '../../../types/spaceStudio';
import { buildStudioSwapDirective } from '../../../../server/services/spaceImageGenerationService';

describe('A00 清除家具空场景作为衍生镜头空间参考', () => {
  const spacePreset = SPACE_PROTOTYPES[0];
  const stylePreset = STYLE_PRESETS[0];
  const products = INITIAL_MANWAH_PRODUCTS;
  const blueprint = PlacementEngine.generateStandardBlueprint({ spacePreset, products });

  const masterRev: ShotRevision = {
    id: 'rev-a00-1',
    shotId: 'shot-a00',
    revisionNumber: 1,
    objectKey: 'projects/p/shots/A00/master.webp',
    imageUrl: '/api/space/storage/local-file?key=master',
    promptSnapshotId: 'snap',
    status: 'approved',
    provenance: 'AI_ESTIMATED',
    productionTruth: true,
    createdAt: new Date().toISOString()
  };
  const plateRev: ShotRevision = {
    ...masterRev,
    id: 'rev-empty-plate-1',
    revisionNumber: 2,
    objectKey: 'plate-key',
    imageUrl: '/plate.webp',
    parentRevisionId: 'rev-a00-1',
    isEmptyPlate: true
  };

  const buildShots = (opts: { withPlate?: boolean; sceneRefId?: string; currentId?: string } = {}): ShotInstance[] =>
    [SCENE_MASTER_TEMPLATE, ...STANDARD_SHOT_TEMPLATES].map((tpl) => {
      const isA00 = tpl.code === 'A00';
      const revisions = isA00 ? (opts.withPlate ? [plateRev, masterRev] : [masterRev]) : [];
      return {
        id: `shot-${tpl.code.toLowerCase()}`,
        templateCode: tpl.code,
        name: tpl.name,
        aspectRatio: tpl.recommendedAspectRatio as any,
        camera: { ...tpl.defaultCamera },
        intent: { ...tpl.intent },
        status: isA00 ? 'passed' : 'draft',
        currentRevisionId: isA00 ? opts.currentId || masterRev.id : undefined,
        revisions,
        hasHumanPass: false,
        sceneReferenceRevisionId: isA00 ? opts.sceneRefId : undefined
      };
    });

  const build = (shots: ShotInstance[], renderMode: 'studio_swap' | 'orchestration') =>
    buildRenderCandidatesPayload({
      projectId: 'p',
      targetShot: shots.find((s) => s.templateCode === 'A03')!,
      candidateCount: 1,
      activeSettings: {
        model: 'gemini-nano-banana-2.1-preview',
        resolution: '2K',
        aspectRatio: '4:3',
        useRandomSeed: true,
        autoModelFallback: false,
        renderMode
      },
      selectedSpace: spacePreset,
      selectedStyle: stylePreset,
      products,
      shots,
      sceneMaster: null,
      blueprint,
      computeConfig: {
        model: 'gemini-nano-banana-2.1-preview',
        resolution: '2K',
        aspectRatio: '4:3',
        namingPreset: 'standard',
        autoModelFallback: false
      }
    });

  it('设为场景参考的空场景版本优先于 A00 当前展示的带家具母版', () => {
    const payload = build(buildShots({ withPlate: true, sceneRefId: plateRev.id }), 'studio_swap');
    expect(payload.sceneMasterReference).toEqual({ objectKey: 'plate-key', imageUrl: '/plate.webp', isEmptyPlate: true });
  });

  it('空场景只是生成在记录里、未设为场景参考时，仍使用 A00 当前版本', () => {
    const payload = build(buildShots({ withPlate: true }), 'studio_swap');
    expect(payload.sceneMasterReference?.imageUrl).toBe('/api/space/storage/local-file?key=master');
    expect(payload.sceneMasterReference?.isEmptyPlate).toBeUndefined();
  });

  it('A00 当前展示的就是空场景时，也按空场景处理', () => {
    const payload = build(buildShots({ withPlate: true, currentId: plateRev.id }), 'studio_swap');
    expect(payload.sceneMasterReference).toEqual({ objectKey: 'plate-key', imageUrl: '/plate.webp', isEmptyPlate: true });
  });

  it('场景参考指向已删除的版本时回退到 A00 当前版本', () => {
    const payload = build(buildShots({ sceneRefId: 'rev-deleted' }), 'studio_swap');
    expect(payload.sceneMasterReference?.imageUrl).toBe('/api/space/storage/local-file?key=master');
  });

  it('衍生镜头换景锁定景别与家具大小，按窗口1已有的面换成窗口2的材质', () => {
    const prompt = buildStudioSwapDirective({ shotCode: 'A02', hasSceneMasterReference: true, masterIsEmptyPlate: true });
    expect(prompt.startsWith('画面重绘，以窗口1为底图，商企-画面场景更换背景：只把背景的硬装材质换成窗口2母版空间的材质，不重新构图。')).toBe(true);
    expect(prompt).toContain('不要拉远镜头，不要缩小家具');
    expect(prompt).toContain('保持窗口1的产品角度不变');
    expect(prompt).toContain('窗口1里每一块背景面原地换成窗口2的对应材质');
    expect(prompt).toContain('不要为了完整呈现整面背景墙而改变构图或旋转空间');
    // 母版里没有壁灯，旧指令要求“沿用壁灯”导致凭空加壁灯
    expect(prompt).not.toContain('壁柱与壁灯');
    expect(prompt).not.toContain('同一个房间');
  });

  it('没有母版参考时仍按主品类型写调性背景墙', () => {
    const prompt = buildStudioSwapDirective({ shotCode: 'A03', hasSceneMasterReference: false, primaryRole: 'sofa_2seat' });
    expect(prompt).toContain('按双人位的沙发调性生成新的调性背景墙');
  });
});
