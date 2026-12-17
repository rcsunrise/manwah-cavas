import { formatRenderTiming, type RenderTiming } from './renderTiming';
// src/features/space-studio/engine/revisionGraphEngine.ts
// MANWAH Space Studio｜Revision Graph 版本有向图谱与溯源演进引擎 V4.0
// 强制纪律：
// 1. 真实版本 DAG 图谱，任何派生镜头均明确其 parentRevisionId 与分叉路径；
// 2. 严禁生产真值漂移，AI 估算/候选必须明确 provenance = 'AI_ESTIMATED' 且 productionTruth = false；
// 3. 只有通过 L2 裁判门禁并被人工签发确认后，方可升级为 'MANUAL_CONFIRMED'，允许并入生产资产库。

import {
  ShotInstance,
  ShotRevision,
  MultimodalValidationReport,
  ProvenanceLevel
} from '../../../types/spaceStudio';

/** 下一个版本号取现有最大版本号 + 1（按数量计算在删除版本后会出现重复的 v7） */
export function nextRevisionNumber(revisions: Array<{ revisionNumber: number }> = []): number {
  return revisions.reduce((max, r) => Math.max(max, r.revisionNumber || 0), 0) + 1;
}

/** 候选图是否已存为某一版（按图片对象键、地址或候选 ID 匹配） */
export function findRevisionForCandidate<R extends { objectKey?: string; imageUrl?: string; promptSnapshotId?: string }>(
  revisions: R[] = [],
  candidate: { id?: string; objectKey?: string; imageUrl?: string }
): R | undefined {
  return revisions.find(
    (r) =>
      (candidate.objectKey && r.objectKey === candidate.objectKey) ||
      (candidate.imageUrl && r.imageUrl === candidate.imageUrl) ||
      (candidate.id && r.promptSnapshotId === candidate.id)
  );
}

/** 候选图的出图模型与耗时，写入由它生成的版本 */
export function candidateGenerationMeta(candidate: { model?: string; durationMs?: number; isFallback?: boolean; timing?: RenderTiming }) {
  const timingText = formatRenderTiming(candidate.timing, candidate.durationMs);
  return {
    ...(candidate.model ? { generationModel: candidate.model } : {}),
    ...(typeof candidate.durationMs === 'number' ? { generationDurationMs: candidate.durationMs } : {}),
    ...(timingText ? { generationTiming: timingText } : {}),
    ...(candidate.isFallback ? { generationFallback: true } : {})
  };
}

export interface GraphNode {
  id: string;
  revisionNumber: number;
  parentRevisionId?: string;
  status: 'candidate' | 'current' | 'approved' | 'rejected';
  score?: number;
  gateLevel?: 'L0' | 'L1' | 'L2';
  provenance: ProvenanceLevel;
  productionTruth: boolean;
  createdAt: string;
  isHead: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
  label?: string;
}

export interface RevisionGraphTopology {
  shotCode: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  headRevisionId?: string;
  approvedRevisionCount: number;
}

export class RevisionGraphEngine {
  /**
   * 构造单个镜头的版本分支 DAG 拓扑
   */
  public static buildTopology(shot: ShotInstance): RevisionGraphTopology {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    let approvedCount = 0;

    const currentHeadId = shot.currentRevisionId || (shot.revisions.length > 0 ? shot.revisions[0].id : undefined);

    for (const rev of shot.revisions) {
      if (rev.status === 'approved') {
        approvedCount++;
      }

      nodes.push({
        id: rev.id,
        revisionNumber: rev.revisionNumber,
        parentRevisionId: rev.parentRevisionId,
        status: rev.status,
        score: rev.score?.overall,
        gateLevel: rev.validationReport?.gateLevel,
        provenance: rev.provenance,
        productionTruth: rev.productionTruth,
        createdAt: rev.createdAt,
        isHead: rev.id === currentHeadId
      });

      if (rev.parentRevisionId) {
        edges.push({
          from: rev.parentRevisionId,
          to: rev.id,
          label: `v${rev.revisionNumber}`
        });
      }
    }

    return {
      shotCode: shot.templateCode,
      nodes,
      edges,
      headRevisionId: currentHeadId,
      approvedRevisionCount: approvedCount
    };
  }

  /**
   * 派生或创建新修订版本
   */
  public static createRevision(params: {
    shot: ShotInstance;
    parentRevisionId?: string;
    objectKey: string;
    promptSnapshotId: string;
    validationReport?: MultimodalValidationReport;
    manualConfirmed?: boolean;
  }): ShotRevision {
    const { shot, parentRevisionId, objectKey, promptSnapshotId, validationReport, manualConfirmed = false } = params;
    const revisionNumber = nextRevisionNumber(shot.revisions);
    const revId = `rev-${shot.templateCode.toLowerCase()}-${revisionNumber}-${Date.now().toString(36)}`;

    const isApproved = validationReport ? validationReport.pass : false;
    const provenance: ProvenanceLevel = manualConfirmed
      ? 'MANUAL_CONFIRMED'
      : isApproved
      ? 'DERIVED'
      : 'AI_ESTIMATED';

    const productionTruth = manualConfirmed;

    const revision: ShotRevision = {
      id: revId,
      shotId: shot.id,
      revisionNumber,
      parentRevisionId,
      objectKey,
      promptSnapshotId,
      status: isApproved ? 'approved' : 'candidate',
      score: validationReport?.score,
      validationReport,
      provenance,
      productionTruth,
      createdAt: new Date().toISOString()
    };

    return revision;
  }

  /**
   * 生产门禁批准：人工确权将通过 L2 裁判的 Revision 设为 Production Truth
   */
  public static promoteToProductionTruth(revision: ShotRevision): ShotRevision {
    if (!revision.validationReport || !revision.validationReport.pass) {
      throw new Error('[RevisionGraphEngine] 无法提升未通过 L2 裁判门禁的版本为生产真值');
    }

    return {
      ...revision,
      status: 'approved',
      provenance: 'MANUAL_CONFIRMED',
      productionTruth: true
    };
  }
}
