// src/features/space-studio/components/SpaceStudioCanvas.tsx
import { formatRenderTiming } from '../engine/renderTiming';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { getShotDisplayCode } from '../data/shotTemplates';
import { buildShotExportFileName } from '../engine/exportFileName';
import { confirmDialog } from '../../../utils/confirmDialog';
import { SPACE_AUTO_FALLBACK_MODELS, formatGenerationMeta, formatGenerationModelLabel } from '../../../config/imageModelRegistry';
import { motion, AnimatePresence } from 'motion/react';
import {
  Camera,
  Maximize2,
  Minimize2,
  Download,
  Loader2,
  FileImage,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  Eye,
  Ratio,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Scan,
  Maximize,
  AlertCircle,
  Move,
  Star,
  Check,
  ListChecks,
  User,
  Activity,
  Layers,
  Sparkle,
  History,
  Columns,
  Users,
  Home,
  ChevronUp,
  ChevronDown,
  GripHorizontal,
  Tag,
  X,
  XCircle,
  Trash2,
  Compass,
  Upload,
  Clipboard,
  AlertTriangle,
  MoreHorizontal,
  Wand2
} from 'lucide-react';
import {
  ShotInstance,
  SceneMaster,
  ImageAspectRatio,
  IMAGE_ASPECT_SPECS,
  RenderResolution,
  calculateRenderDimensions,
  DisaggregatedProductItem,
  StylePreset,
  SpacePreset,
  GenerationJob
} from '../../../types/spaceStudio';
import { CandidateItem, ShotCandidateBatch } from '../../../types/spaceAssetLibrary';
import { SceneProductAnnotationOverlay } from './SceneProductAnnotationOverlay';
import { CanvasOutpaintOverlay, OutpaintParams } from './CanvasOutpaintOverlay';
import { CanvasInpaintModal, InpaintSubmitPayload } from './CanvasInpaintModal';

/**
 * 健壮的原生 Blob 下载辅助函数，确保规范挂载 DOM 且遵循用户手势，避免 Edge/Chrome 丢弃文件名或降级为 UUID
 */
function safeDownloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }, 2000);
}

interface SpaceStudioCanvasProps {
  activeShot: ShotInstance;
  sceneMaster: SceneMaster | null;
  aspectRatio: ImageAspectRatio;
  onChangeAspectRatio: (ratio: ImageAspectRatio) => void;
  resolution?: RenderResolution;
  onChangeResolution?: (res: RenderResolution) => void;
  isGenerating: boolean;
  onGenerateCurrent: () => void;
  onCancelRendering?: () => void;
  renderingShotCode?: string;
  onOutpaint?: (params: OutpaintParams) => Promise<void>;
  isOutpainting?: boolean;
  onInpaintEdit?: (payload: InpaintSubmitPayload) => Promise<void>;
  isInpainting?: boolean;
  onOpenCompareModal?: () => void;
  onRenderHumanPass?: () => void;
  onSelectRevision?: (shotId: string, revisionId: string) => void;
  onDeleteRevision?: (shotId: string, revisionId: string) => void;
  onDeleteRevisions?: (shotId: string, revisionIds: string[]) => void;

  // New Phase 2 Candidate Batch Props
  candidateBatch?: ShotCandidateBatch | null;
  selectedCandidateId?: string;
  onSelectCandidate?: (candidate: CandidateItem) => void;
  onApplyCandidateAsFinal?: (candidate: CandidateItem) => void;
  onRegenerateBatch?: () => void;
  onKeepSpaceRefreshModel?: () => void;
  onKeepModelRefreshPose?: () => void;
  onKeepProductRefreshScene?: () => void;
  onToggleFavoriteCandidate?: (candidateId: string) => void;

  // 全案产品 1~14 交互打标与镜头视锥联动
  annotations?: DisaggregatedProductItem[];
  showAnnotations?: boolean;
  onToggleShowAnnotations?: () => void;
  onSelectAnnotation?: (item: DisaggregatedProductItem | null) => void;
  onUpdateAnnotationPosition?: (
    id: string,
    newBoundingBox: { ymin: number; xmin: number; ymax: number; xmax: number }
  ) => void;
  onHideAnnotation?: (id: string) => void;
  // 空间场景与产品实时生图上下文 (支持智能扩图等下游工具实时继承)
  stylePreset?: StylePreset;
  spacePreset?: SpacePreset;
  styleName?: string;
  roomName?: string;
  productName?: string;
  productMaterial?: string;
  currentPositivePrompt?: string;
  selectedAnnotationId?: string | null;
  onLocateInDrawer?: (id: string) => void;
  currentJob?: GenerationJob | null;

  theme?: 'dark' | 'light';
  onOpenResetModal?: () => void;
  onClearCurrentShotImage?: () => void;
  hasGenerations?: boolean;
  onUploadShotPhoto?: (file: File) => void;
  onPasteShotPhoto?: () => void;
  autoModelFallback?: boolean;
  onEnableAutoFallback?: () => void;
  renderMode?: 'orchestration' | 'studio_swap';
  // A00 母版清除家具后的空场景（仅极简换景模式的 A00 传入）
  emptyPlate?: { status: 'idle' | 'generating' | 'ready' | 'failed'; error?: string };
  onGenerateEmptyPlate?: () => void;
  // 仅 A00：作为后续镜头空间参考的版本
  sceneReferenceRevisionId?: string;
  onSetSceneReference?: (revisionId: string | null) => void;
}

export const SpaceStudioCanvas: React.FC<SpaceStudioCanvasProps> = ({
  activeShot,
  sceneMaster,
  aspectRatio,
  onChangeAspectRatio,
  resolution = '2K',
  onChangeResolution,
  isGenerating,
  onGenerateCurrent,
  onCancelRendering,
  onUploadShotPhoto,
  onPasteShotPhoto,
  renderingShotCode,
  onOutpaint,
  isOutpainting = false,
  onInpaintEdit,
  isInpainting = false,
  onOpenCompareModal,
  onRenderHumanPass,
  onSelectRevision,
  onDeleteRevision,
  onDeleteRevisions,
  candidateBatch,
  selectedCandidateId,
  onSelectCandidate,
  onApplyCandidateAsFinal,
  onRegenerateBatch,
  onKeepSpaceRefreshModel,
  onKeepModelRefreshPose,
  onKeepProductRefreshScene,
  onToggleFavoriteCandidate,
  annotations,
  showAnnotations = false,
  onToggleShowAnnotations,
  onSelectAnnotation,
  onUpdateAnnotationPosition,
  onHideAnnotation,
  currentJob,
  selectedAnnotationId,
  onLocateInDrawer,
  stylePreset,
  spacePreset,
  styleName,
  roomName,
  productName,
  productMaterial,
  currentPositivePrompt,
  theme = 'dark',
  onOpenResetModal,
  onClearCurrentShotImage,
  hasGenerations,
  autoModelFallback,
  onEnableAutoFallback,
  renderMode = 'orchestration',
  emptyPlate,
  onGenerateEmptyPlate,
  sceneReferenceRevisionId,
  onSetSceneReference
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  // 删除版本用页面内二次确认（嵌入式浏览器里 window.confirm 不弹框、直接返回 false）
  const [pendingDeleteRevisionId, setPendingDeleteRevisionId] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingDeleteRevisionId) return;
    const t = setTimeout(() => setPendingDeleteRevisionId(null), 4000);
    return () => clearTimeout(t);
  }, [pendingDeleteRevisionId]);
  // 生成记录批量勾选删除
  const [isRevisionSelectMode, setIsRevisionSelectMode] = useState(false);
  const [selectedRevisionIds, setSelectedRevisionIds] = useState<string[]>([]);
  useEffect(() => {
    setIsRevisionSelectMode(false);
    setSelectedRevisionIds([]);
  }, [activeShot.id]);
  const [isRatioDropdownOpen, setIsRatioDropdownOpen] = useState(false);
  const [isCompareMode, setIsCompareMode] = useState(false);
  const [isResDropdownOpen, setIsResDropdownOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isOutpaintingMode, setIsOutpaintingMode] = useState(false);
  const [isInpaintMode, setIsInpaintMode] = useState(false);
  const [imageAspect, setImageAspect] = useState<number | null>(null);

  const revisionsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeRevisionRef = useRef<HTMLDivElement | null>(null);

  // 选中的版本变更时，平滑滚动至视野内，确保当前激活版本始终清晰可见
  useEffect(() => {
    if (activeRevisionRef.current && revisionsScrollRef.current) {
      const container = revisionsScrollRef.current;
      const el = activeRevisionRef.current;
      const elLeft = el.offsetLeft;
      const elRight = elLeft + el.offsetWidth;
      const viewLeft = container.scrollLeft;
      const viewRight = viewLeft + container.clientWidth;

      if (elLeft < viewLeft) {
        container.scrollTo({ left: elLeft - 8, behavior: 'smooth' });
      } else if (elRight > viewRight) {
        container.scrollTo({ left: elRight - container.clientWidth + 8, behavior: 'smooth' });
      }
    }
  }, [activeShot.currentRevisionId, activeShot.revisions.length]);

  // 点击外部自动收起所有顶部下拉面板
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#space-studio-top-hud')) {
        setIsDownloadMenuOpen(false);
        setIsResDropdownOpen(false);
        setIsRatioDropdownOpen(false);
        setIsMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 视口交互状态：自由缩放 (Zoom) 与光标平移 (Pan)
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [imageError, setImageError] = useState<boolean>(false);
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);
  const mainImageRef = useRef<HTMLImageElement | null>(null);
  const [triedFallback, setTriedFallback] = useState<boolean>(false);

  // 底部精修方案候选区：可折叠与自由拖拽调节高度
  const [isBatchDrawerCollapsed, setIsBatchDrawerCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('space_batch_drawer_collapsed') === 'true';
    }
    return false;
  });

  const [batchDrawerHeight, setBatchDrawerHeight] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('space_batch_drawer_height');
      const val = parseInt(saved || '200', 10);
      return !isNaN(val) && val >= 110 && val <= 450 ? val : 200;
    }
    return 200;
  });

  const [isResizingDrawer, setIsResizingDrawer] = useState<boolean>(false);
  const resizeStartY = useRef<number>(0);
  const resizeStartHeight = useRef<number>(200);

  const handleStartResizeDrawer = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingDrawer(true);
    resizeStartY.current = e.clientY;
    resizeStartHeight.current = batchDrawerHeight;
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingDrawer) return;
      const deltaY = resizeStartY.current - e.clientY;
      const nextHeight = Math.max(110, Math.min(450, resizeStartHeight.current + deltaY));
      setBatchDrawerHeight(nextHeight);
    };

    const handleMouseUp = () => {
      if (isResizingDrawer) {
        setIsResizingDrawer(false);
        if (typeof window !== 'undefined') {
          localStorage.setItem('space_batch_drawer_height', String(batchDrawerHeight));
        }
      }
    };

    if (isResizingDrawer) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingDrawer, batchDrawerHeight]);

  const toggleCollapseBatchDrawer = () => {
    setIsBatchDrawerCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('space_batch_drawer_collapsed', String(next));
      }
      return next;
    });
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const isLight = theme === 'light';

  // Active revision image or sceneMaster image if active shot is A00
  const currentRevision = activeShot.revisions.find(
    (r) => r.id === activeShot.currentRevisionId
  ) || activeShot.revisions[activeShot.revisions.length - 1];

  // Base revision for comparison (prefer scene revision without human, or first revision)
  const baseRevision = activeShot.revisions.find(
    (r) => r.revisionType === 'scene' || (!r.id.includes('human') && r.id !== currentRevision?.id)
  ) || activeShot.revisions[activeShot.revisions.length - 1];

  // 1. 严格版本类型与批次语义提取（判定是否包含人物/模特）
  const isRevisionHuman = Boolean(
    currentRevision?.revisionType === 'human' ||
    currentRevision?.id?.includes('human') ||
    currentRevision?.label?.includes('模特') ||
    currentRevision?.label?.includes('人物')
  );

  const isBatchHuman = Boolean(
    candidateBatch?.candidates?.some((c) =>
      Boolean(
        c.summaryTag?.includes('人物') ||
        c.summaryTag?.includes('模特') ||
        c.summaryTag?.toLowerCase().includes('human') ||
        c.id?.includes('human') ||
        (c as any)?.isHumanPass
      )
    )
  );

  // 2. 校验当前候选批次（candidateBatch）是否与当前选中的版本（currentRevision）匹配：
  // 严格同构校验：纯空间版本只能匹配纯空间批次，绝不匹配人物批次；人物版本同理
  const isCandidateBatchMatchingCurrentRevision = Boolean(
    candidateBatch &&
    currentRevision &&
    isRevisionHuman === isBatchHuman &&
    (
      candidateBatch.candidates.some((c) => c.id === currentRevision.promptSnapshotId) ||
      (!isBatchHuman && !isRevisionHuman) ||
      (isBatchHuman && isRevisionHuman)
    )
  );

  // 3. 提取候选首选项（仅在批次同构匹配时生效）
  const activeCandidate = isCandidateBatchMatchingCurrentRevision
    ? (candidateBatch?.candidates.find((c) => c.id === selectedCandidateId) || candidateBatch?.candidates[0])
    : undefined;

  // 4. 提取当前版本简明标题
  const currentRevisionTitle = useMemo(() => {
    if (!currentRevision) return '未生成';
    const isUp = currentRevision.provenance === 'PROVIDED' || currentRevision.label?.includes('实拍');
    const isEd = currentRevision.id.includes('rev-edit-') || currentRevision.label?.includes('精修') || currentRevision.label?.includes('重绘');
    const isOut = currentRevision.id.includes('outpaint') || currentRevision.label?.includes('扩图');
    const isHum = currentRevision.revisionType === 'human' || currentRevision.id.includes('human');
    const typeLabel = isUp ? '实拍原图' : isEd ? '局部精修' : isOut ? '智能扩图' : isHum ? '人物入座' : '空间换景';
    const num = currentRevision.revisionNumber || (activeShot.revisions.length || 1);
    return currentRevision.label || `${typeLabel} v${num}`;
  }, [currentRevision, activeShot.revisions.length]);

  const currentRevisionGenMeta = currentRevision
    ? formatGenerationMeta({
        model: currentRevision.generationModel,
        createdAt: currentRevision.createdAt,
        durationMs: currentRevision.generationDurationMs
      })
    : '';

  // 5. 提取当前图片代理 Key（此时 activeCandidate 已安全完成初始化，彻底根治 TDZ ReferenceError）
  const primaryKey = currentRevision?.objectKey || (activeShot.templateCode === 'A00' ? sceneMaster?.objectKey : undefined);
  const extractedKey = primaryKey || (() => {
    const url = currentRevision?.imageUrl || activeCandidate?.imageUrl || sceneMaster?.imageUrl;
    if (!url || typeof url !== 'string') return undefined;
    if (url.includes('storage.googleapis.com')) {
      try {
        const u = new URL(url);
        const parts = u.pathname.split('/');
        return parts.slice(2).join('/');
      } catch {}
    }
    return undefined;
  })();
  const effectiveProxyKey = primaryKey || extractedKey;
  const localFileUrl = effectiveProxyKey ? `/api/space/storage/local-file?key=${encodeURIComponent(effectiveProxyKey)}` : undefined;

  // 4. 定稿版本图片：当前选中的版本已有明确定稿图片时优先
  const revisionFinalUrl = !triedFallback
    ? (currentRevision?.imageUrl || (activeShot.templateCode === 'A00' ? sceneMaster?.imageUrl : undefined))
    : undefined;

  // 5. 核心图片优先级校正：
  // 当当前版本为局部重绘/扩图产生的定稿版本（如 rev-edit-* / rev-outpaint-*）时，定稿图 revisionFinalUrl 具有绝对最高优先级；
  // 仅在非精修版本、候选批次严格匹配、且用户在底部明确选择品鉴某张候选卡片时，才展示该候选卡片；
  // 历史候选方案绝不遮蔽最新定稿与重绘画面！
  const isEditRevision = Boolean(
    currentRevision?.id?.startsWith('rev-edit-') ||
    currentRevision?.id?.startsWith('rev-outpaint-') ||
    currentRevision?.promptSnapshotId?.startsWith('inpaint-') ||
    currentRevision?.promptSnapshotId?.startsWith('outpaint-')
  );

  const isExplicitCandidateSelected = Boolean(
    !isEditRevision &&
    selectedCandidateId &&
    isCandidateBatchMatchingCurrentRevision &&
    candidateBatch?.candidates?.some((c) => c.id === selectedCandidateId)
  );

  const hasAnyActualImage = Boolean(
    revisionFinalUrl ||
    (isExplicitCandidateSelected ? activeCandidate?.imageUrl : undefined) ||
    (isCandidateBatchMatchingCurrentRevision ? activeCandidate?.imageUrl : undefined)
  );

  const rawCandidateUrl = triedFallback
    ? (localFileUrl || (isEditRevision ? currentRevision?.imageUrl : activeCandidate?.imageUrl) || currentRevision?.imageUrl)
    : (
        (isEditRevision ? revisionFinalUrl : undefined) ||
        (isExplicitCandidateSelected ? activeCandidate?.imageUrl : undefined) ||
        revisionFinalUrl ||
        (isCandidateBatchMatchingCurrentRevision ? activeCandidate?.imageUrl : undefined) ||
        (hasAnyActualImage ? localFileUrl : undefined)
      );

  const currentImageUrl =
    typeof rawCandidateUrl === 'string' && rawCandidateUrl.trim().length > 0
      ? rawCandidateUrl.trim()
      : undefined;

  const isFailed = !isGenerating && (
    activeShot.status === 'failed' ||
    (currentJob?.status === 'failed' && currentJob?.targetCode === activeShot.templateCode)
  );

  // 统一镜头方案与历史版本胶卷模型 (Unified Shot Reel)
  const unifiedCards = useMemo(() => {
    const cards: Array<{
      key: string;
      id: string;
      itemType: 'revision' | 'candidate';
      revisionId?: string;
      candidate?: CandidateItem;
      imageUrl: string;
      badgeText: string;
      badgeColorClass: string;
      summaryTag?: string;
      /** 出图模型 · 时间 · 耗时 */
      genMeta?: string;
      /** 分段耗时（鼠标悬停显示） */
      genTiming?: string;
      genFallback?: boolean;
      isSelected: boolean;
      isFavorite?: boolean;
      createdAt?: string;
      canDelete?: boolean;
    }> = [];

    // 1. 优先平铺全部历史生成定稿版本 (activeShot.revisions)，保持倒序（最新版本在前）
    const sortedRevisions = [...activeShot.revisions].sort((a, b) => {
      const numA = a.revisionNumber || 0;
      const numB = b.revisionNumber || 0;
      return numB - numA;
    });

    for (const rev of sortedRevisions) {
      const isSelected = rev.id === (currentRevision?.id || activeShot.currentRevisionId);
      const isUp = rev.provenance === 'PROVIDED' || rev.label?.includes('实拍');
      const isEd = rev.id.includes('rev-edit-') || rev.label?.includes('精修') || rev.label?.includes('重绘');
      const isOut = rev.id.includes('outpaint') || rev.label?.includes('扩图');
      const isHum = rev.revisionType === 'human' || rev.id.includes('human');
      const typeLabel = isUp ? '实拍原图' : isEd ? '局部精修' : isOut ? '智能扩图' : isHum ? '人物入座' : '空间换景';
      const num = rev.revisionNumber || 1;
      const badgeText = rev.label || `${typeLabel} v${num}`;

      const badgeColor = isHum
        ? 'bg-purple-900/80 text-purple-300 border-purple-500/30'
        : isEd
        ? 'bg-emerald-900/80 text-emerald-300 border-emerald-500/30'
        : isOut
        ? 'bg-cyan-900/80 text-cyan-300 border-cyan-500/30'
        : isUp
        ? 'bg-sky-900/80 text-sky-300 border-sky-500/30'
        : 'bg-amber-900/80 text-amber-300 border-amber-500/30';

      const imgUrl = rev.imageUrl || (rev.id === currentRevision?.id ? (localFileUrl || '') : '') || '';

      cards.push({
        key: `rev-${rev.id}`,
        id: rev.id,
        itemType: 'revision',
        revisionId: rev.id,
        imageUrl: imgUrl,
        badgeText,
        badgeColorClass: badgeColor,
        summaryTag: rev.metaSummary || rev.label || `版本 v${num}`,
        genMeta: formatGenerationMeta({ model: rev.generationModel, createdAt: rev.createdAt, durationMs: rev.generationDurationMs }),
        genTiming: rev.generationTiming,
        genFallback: rev.generationFallback,
        isSelected,
        createdAt: rev.createdAt,
        canDelete: activeShot.revisions.length > 1 && Boolean(onDeleteRevision)
      });
    }

    // 2. 追加当前批次中尚未设为定稿的候选变体 (若有候选变体方案 #2, #3, #4)
    if (candidateBatch && candidateBatch.candidates) {
      const existingImages = new Set(cards.map((c) => c.imageUrl).filter(Boolean));
      for (const cand of candidateBatch.candidates) {
        if (!existingImages.has(cand.imageUrl)) {
          const isSelected = selectedCandidateId === cand.id;
          cards.push({
            key: `cand-${cand.id}`,
            id: cand.id,
            itemType: 'candidate',
            candidate: cand,
            imageUrl: cand.imageUrl,
            badgeText: `方案 #${cand.variantIndex || 1}`,
            badgeColorClass: 'bg-blue-900/80 text-blue-300 border-blue-500/30',
            summaryTag: cand.summaryTag || `候选变体 ${cand.variantIndex || 1}`,
            genMeta: formatGenerationMeta({ model: cand.model, createdAt: cand.createdAt, durationMs: cand.durationMs }),
            genTiming: formatRenderTiming((cand as any).timing, cand.durationMs) || undefined,
            genFallback: cand.isFallback,
            isSelected,
            isFavorite: cand.isFavorite,
            createdAt: cand.createdAt,
            canDelete: false
          });
        }
      }
    }

    return cards;
  }, [activeShot.revisions, activeShot.currentRevisionId, currentRevision?.id, localFileUrl, candidateBatch, selectedCandidateId, onDeleteRevision]);

  const failureError =
    activeShot.error ||
    (currentJob?.status === 'failed' && currentJob?.targetCode === activeShot.templateCode ? currentJob.error : '') ||
    '上游模型调用异常或网络连接超时 (300s)';

  // 当切换镜头或图片重置时，平滑重设视口与状态
  useEffect(() => {
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setImageError(false);
    setImageLoaded(false);
    setImageAspect(null);
    setTriedFallback(false);

    // 缓存命中时图片可能在本 effect 执行前就已触发 onLoad，随后被上面的重置覆盖且不会再次触发，
    // 导致画布永久停留在加载转圈。这里补检已完成解码的图片，直接恢复为已加载状态。
    const img = mainImageRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setImageLoaded(true);
      setImageAspect(img.naturalWidth / img.naturalHeight);
    }
  }, [activeShot.id, activeShot.currentRevisionId, currentImageUrl]);

  // 复位变换
  const handleResetTransform = useCallback(() => {
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
  }, []);

  // 缩放步进
  const handleZoomChange = (delta: number) => {
    setZoom((prev) => {
      const next = Math.round(Math.min(4.0, Math.max(0.25, prev + delta)) * 100) / 100;
      if (next === 1.0) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  };

  // 滚轮缩放
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoomFactor = -e.deltaY * 0.0015;
    setZoom((prev) => {
      const newZoom = Math.min(4.0, Math.max(0.25, prev + zoomFactor));
      if (Math.abs(newZoom - 1.0) < 0.03) {
        setPan({ x: 0, y: 0 });
        return 1.0;
      }
      return Math.round(newZoom * 100) / 100;
    });
  };

  // 鼠标拖拽平移按下
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({
      x: e.clientX - pan.x,
      y: e.clientY - pan.y
    });
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      setPan({
        x: Math.round(e.clientX - dragStart.x),
        y: Math.round(e.clientY - dragStart.y)
      });
    };

    const handleMouseUp = () => {
      if (isDragging) {
        setIsDragging(false);
      }
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, dragStart]);

  // 双击缩放
  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (zoom > 1.1) {
      handleResetTransform();
    } else {
      setZoom(2.0);
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const offsetX = (e.clientX - (rect.left + rect.width / 2)) * -1;
        const offsetY = (e.clientY - (rect.top + rect.height / 2)) * -1;
        setPan({ x: Math.round(offsetX), y: Math.round(offsetY) });
      }
    }
  };

  // 图像加载异常自动捕获与智能降级
  const handleImageError = () => {
    if (!triedFallback) {
      if (localFileUrl && currentImageUrl !== localFileUrl) {
        console.warn('[SpaceStudioCanvas] Image URL failed or blocked, falling back to same-origin proxy:', localFileUrl);
        setTriedFallback(true);
        setImageError(false);
        return;
      }
    }
    console.error('[SpaceStudioCanvas] Image failed to load completely');
    setImageError(true);
    setImageLoaded(false);
  };

  // Derive aspect ratio CSS classes (without hardcoded max-width barriers)
  const getAspectRatioClass = (ratio: ImageAspectRatio) => {
    switch (ratio) {
      case '3:4':
        return 'aspect-[3/4]';
      case '16:9':
        return 'aspect-[16/9]';
      case '1:1':
        return 'aspect-square';
      case '4:3':
        return 'aspect-[4/3]';
      case '9:16':
        return 'aspect-[9/16]';
      case '2:3':
        return 'aspect-[2/3]';
      case '3:2':
        return 'aspect-[3/2]';
      default:
        return 'aspect-[4/3]';
    }
  };

  const getAspectRatioNumeric = (ratio: ImageAspectRatio): number => {
    switch (ratio) {
      case '16:9': return 16 / 9;
      case '4:3': return 4 / 3;
      case '3:2': return 3 / 2;
      case '1:1': return 1;
      case '3:4': return 3 / 4;
      case '2:3': return 2 / 3;
      case '9:16': return 9 / 16;
      default: return 4 / 3;
    }
  };

  const handleDownloadFullResolution = async (format: 'jpg' | 'png' = 'jpg') => {
    if (!currentImageUrl || isDownloading) return;
    setIsDownloading(true);
    setIsDownloadMenuOpen(false);

    try {
      // 1. 若当前图具备服务端存储 Key，优先直连服务端 Lanczos3 超采样导出接口（保证 3MB~12MB 纯正画质与规范文件名）
      // 选中了某张候选时导出那一张；候选没有存储 Key 时走下方前端导出，避免下载成当前版本的图
      const exportKey = isExplicitCandidateSelected ? activeCandidate?.objectKey : primaryKey;
      if (exportKey) {
        const exportUrl = `/api/space/storage/export-image?key=${encodeURIComponent(
          exportKey
        )}&format=${format}&resolution=${encodeURIComponent(
          resolution || '4K'
        )}&shotCode=${encodeURIComponent(activeShot.templateCode)}&fileName=${encodeURIComponent(buildExportFileName(format))}`;

        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = exportUrl;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          if (a.parentNode) {
            a.parentNode.removeChild(a);
          }
          setIsDownloading(false);
        }, 1500);
        return;
      }

      // 2. 若无服务端 Key（纯临时/第三方 URL），启动前端离屏 Canvas 高保真渲染
      const img = new Image();
      img.crossOrigin = 'anonymous';

      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = currentImageUrl;
      });

      // 计算期望的输出物理分辨率（若当前指定了 4K，确保导出像素不低于 4096）
      const dimInfo = calculateRenderDimensions(aspectRatio, resolution || '2K');
      let targetW = img.naturalWidth || dimInfo.width;
      let targetH = img.naturalHeight || dimInfo.height;

      // 如果用户当前设定了 4K，且原图小于 4K，执行高精超采样导出
      if (resolution === '4K' && targetW < 3800) {
        targetW = dimInfo.width; // 4096
        targetH = dimInfo.height; // 3072
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法初始化离屏渲染上下文');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      if (format === 'jpg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
      const quality = format === 'png' ? undefined : 0.98; // 98% 工业级摄影画册无损高保真

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            fallbackDirectDownload(format);
            return;
          }
          const fileName = buildExportFileName(format);
          safeDownloadBlob(blob, fileName);
          setIsDownloading(false);
        },
        mimeType,
        quality
      );
    } catch (e) {
      console.warn('高保真导出受限，启动保真直链下载:', e);
      fallbackDirectDownload(format);
    }
  };

  // 导出命名：带户型、美学、版本和生成时间；同一批多张候选再加方案序号
  function buildExportFileName(format: 'jpg' | 'png'): string {
    const candidates = candidateBatch?.candidates || [];
    const candidateIndex = isExplicitCandidateSelected ? candidates.findIndex((c) => c.id === selectedCandidateId) : -1;
    return buildShotExportFileName({
      // 有版本时只用版本自己记录的户型与美学；旧版本没有记录就不写，避免标成后来切换的美学
      spaceName: currentRevision ? currentRevision.exportLabels?.space : spacePreset?.name,
      styleName: currentRevision ? currentRevision.exportLabels?.style : stylePreset?.name || styleName,
      shotCode: getShotDisplayCode(activeShot),
      actionLabel: currentRevision?.exportLabels?.action,
      revisionNumber: currentRevision?.revisionNumber,
      candidateNumber: candidates.length > 1 && candidateIndex >= 0 ? candidateIndex + 1 : undefined,
      modelLabel: formatGenerationModelLabel(
        (candidateIndex >= 0 ? candidates[candidateIndex]?.model : undefined) || currentRevision?.generationModel
      ),
      createdAt: currentRevision?.createdAt,
      resolution: resolution || '2K',
      format
    });
  }

  const fallbackDirectDownload = async (format: 'jpg' | 'png') => {
    if (!currentImageUrl) return;
    const fileName = buildExportFileName(format);
    try {
      const response = await fetch(currentImageUrl);
      const blob = await response.blob();
      safeDownloadBlob(blob, fileName);
    } catch {
      const a = document.createElement('a');
      a.href = currentImageUrl;
      a.setAttribute('download', fileName);
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) {
          a.parentNode.removeChild(a);
        }
      }, 1500);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      id="space-studio-canvas-root"
      className={`flex-1 h-full flex flex-col relative overflow-hidden select-none transition-colors ${
        isLight ? 'bg-[#F2EFE9]' : 'bg-[#0f1118]'
      } ${isFullscreen ? 'fixed inset-0 z-50 p-4' : ''}`}
    >
      {/* 1. TOP FLOATING HUD BAR (精致流线型布局，无横向溢出，绝对定位不被裁切) */}
      <div
        id="space-studio-top-hud"
        className={`h-12 border-b backdrop-blur-md px-3 sm:px-4 flex items-center justify-between z-30 shrink-0 transition-colors gap-2 overflow-visible relative ${
          isLight ? 'bg-white/95 border-stone-200 text-stone-800 shadow-2xs' : 'bg-[#161822]/95 border-white/10 text-stone-100'
        }`}
      >
        {/* 左侧：镜头标识与状态 */}
        <div className="flex items-center gap-1.5 min-w-0 shrink-0">
          <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs whitespace-nowrap shrink-0 ${
            isLight ? 'bg-stone-50 border-stone-200 text-stone-900 shadow-2xs font-medium' : 'bg-black/40 border-white/10 text-white'
          }`}>
            <span className={`font-mono font-bold ${isLight ? 'text-amber-800' : 'text-amber-400'}`}>{getShotDisplayCode(activeShot)}</span>
            <span className={isLight ? 'text-stone-300' : 'text-neutral-500'}>·</span>
            <span className="font-semibold max-w-[100px] sm:max-w-[160px] md:max-w-[220px] truncate" title={activeShot.name}>{activeShot.name}</span>
          </div>

          <span
            className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${
              isLight ? 'bg-stone-100/90 border-stone-200 text-stone-600' : 'bg-black/20 border-white/5 text-neutral-400'
            }`}
            title={`${activeShot.camera.lensMm}mm 焦段 · ${activeShot.camera.heightCm}cm 黄金视高 · 构图基准`}
          >
            <span>{activeShot.templateCode === 'A00' ? 26 : activeShot.camera.lensMm}mm</span>
          </span>

          {/* 紧凑状态微章 */}
          {isFailed ? (
            <span className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap shrink-0 ${
              isLight ? 'text-rose-800 bg-rose-50 border-rose-300' : 'text-rose-400 bg-rose-950/60 border-rose-800/60'
            }`}>
              <AlertCircle className="w-2.5 h-2.5" /> 失败
            </span>
          ) : currentImageUrl && !imageError ? (
            <span className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap shrink-0 ${
              isLight ? 'text-emerald-800 bg-emerald-50 border-emerald-300' : 'text-emerald-400 bg-emerald-950/60 border-emerald-800/60'
            }`}>
              <CheckCircle2 className="w-2.5 h-2.5" /> 完成
            </span>
          ) : isGenerating ? (
            <span className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full animate-pulse font-semibold border whitespace-nowrap shrink-0 ${
              isLight ? 'text-amber-900 bg-amber-100 border-amber-300' : 'text-amber-300 bg-amber-500/20 border-amber-500/40'
            }`}>
              <RefreshCw className="w-2.5 h-2.5 animate-spin" /> 生成中
            </span>
          ) : null}
        </div>

        {/* 中间：去杂化紧凑版本指示器 + 对比按钮（彻底释放顶部视界空间，杜绝挤压与误触） */}
        <div className="flex-1 min-w-0 flex items-center justify-center gap-2 px-2 overflow-hidden">
          {activeShot.revisions.length > 0 && (
            <button
              type="button"
              onClick={() => setIsBatchDrawerCollapsed(false)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-mono shrink-0 transition cursor-pointer hover:border-amber-500/50 ${
                isLight ? 'bg-stone-100 border-stone-200 text-stone-700 hover:bg-stone-200 shadow-2xs' : 'bg-black/40 border-white/10 text-neutral-200 hover:bg-white/10'
              }`}
              title={`当前展示：${currentRevisionTitle} (共 ${activeShot.revisions.length} 个版本，点击展开下方方案胶卷)`}
            >
              <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-bold text-amber-500">{currentRevisionTitle}</span>
              {activeShot.revisions.length > 1 && (
                <span className="text-[10px] text-neutral-400 font-normal">
                  ({activeShot.revisions.length} 个版本)
                </span>
              )}
            </button>
          )}

          {/* 前后对比按钮：当有至少 2 个版本时呈现 */}
          {activeShot.revisions.length > 1 && (
            <button
              onClick={() => setIsCompareMode(!isCompareMode)}
              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border transition flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                isCompareMode
                  ? 'bg-amber-500 text-black border-amber-400 shadow-xs'
                  : isLight ? 'border-stone-300 bg-white text-stone-700 hover:bg-stone-200' : 'border-white/10 text-neutral-300 hover:bg-white/10'
              }`}
              title="同镜头前后版本对比模式"
            >
              <Columns className="w-3 h-3 shrink-0" />
              <span className="whitespace-nowrap">{isCompareMode ? '退出对比' : '对比'}</span>
            </button>
          )}
        </div>

        {/* 右侧：规格切换、核心导出与工具菜单（强制 shrink-0 且 ml-auto，绝不被挤出视窗或被遮挡） */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto z-10">
          {/* 出图精度 (Resolution) 下拉胶囊 */}
          <div className="relative shrink-0">
            <button
              onClick={() => {
                setIsResDropdownOpen(!isResDropdownOpen);
                setIsRatioDropdownOpen(false);
                setIsDownloadMenuOpen(false);
                setIsMoreMenuOpen(false);
              }}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLight
                  ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-800 shadow-2xs'
                  : 'border-white/10 bg-black/40 hover:bg-black/60 text-neutral-200'
              }`}
              title="切换当前镜头出图精度 (Resolution)"
            >
              <span className="font-bold text-amber-500 font-mono">{resolution}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {isResDropdownOpen && (
              <div className={`absolute right-0 top-full mt-2 w-48 border rounded-xl shadow-2xl p-1.5 z-50 space-y-1 ${
                isLight ? 'bg-white border-stone-200 text-stone-800 ring-1 ring-black/5' : 'bg-[#181a24] border-white/15 text-neutral-200 ring-1 ring-white/10'
              }`}>
                <div className={`px-2 py-1 text-[10px] font-semibold border-b ${isLight ? 'border-stone-100 text-stone-400' : 'border-white/10 text-neutral-400'}`}>
                  选择出图精度 (Resolution)
                </div>
                {(['1K', '2K', '4K'] as const).map((r) => {
                  const isSelected = r === resolution;
                  const dim = calculateRenderDimensions(aspectRatio, r);
                  const title = r === '1K' ? '1K 快速预览' : r === '2K' ? '2K 旗舰超清' : '4K 展厅大片';
                  return (
                    <button
                      key={r}
                      onClick={() => {
                        onChangeResolution?.(r);
                        setIsResDropdownOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition cursor-pointer ${
                        isSelected
                          ? isLight ? 'bg-amber-100 text-amber-900 font-semibold' : 'bg-amber-500/20 text-amber-300 font-semibold'
                          : isLight ? 'text-stone-700 hover:bg-stone-100' : 'text-neutral-300 hover:bg-white/5'
                      }`}
                    >
                      <div className="flex flex-col">
                        <span className="font-mono font-bold">{title}</span>
                        <span className="text-[10px] opacity-60 font-mono">{dim.text}</span>
                      </div>
                      {isSelected && <span className="text-[10px] text-amber-500 font-bold font-mono">当前</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 画幅比例下拉胶囊 */}
          <div className="relative shrink-0">
            <button
              onClick={() => {
                setIsRatioDropdownOpen(!isRatioDropdownOpen);
                setIsResDropdownOpen(false);
                setIsDownloadMenuOpen(false);
                setIsMoreMenuOpen(false);
              }}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono transition cursor-pointer whitespace-nowrap shrink-0 ${
                isLight
                  ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-800 shadow-2xs'
                  : 'border-white/10 bg-black/40 hover:bg-black/60 text-neutral-200'
              }`}
              title="切换画幅比例"
            >
              <Ratio className={`w-3.5 h-3.5 shrink-0 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
              <span className="font-mono">{aspectRatio}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {isRatioDropdownOpen && (
              <div className={`absolute right-0 top-full mt-2 w-52 border rounded-xl shadow-2xl p-1.5 z-50 space-y-1 ${
                isLight ? 'bg-white border-stone-200 text-stone-800 ring-1 ring-black/5' : 'bg-[#181a24] border-white/15 text-neutral-200 ring-1 ring-white/10'
              }`}>
                <div className={`px-2 py-1 text-[10px] font-semibold border-b ${isLight ? 'border-stone-100 text-stone-400' : 'border-white/10 text-neutral-400'}`}>
                  选择摄影画幅规格
                </div>
                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {Object.keys(IMAGE_ASPECT_SPECS).map((r) => {
                    const spec = IMAGE_ASPECT_SPECS[r];
                    const isSelected = r === aspectRatio;
                    return (
                      <button
                        key={r}
                        onClick={() => {
                          onChangeAspectRatio(r);
                          setIsRatioDropdownOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition cursor-pointer ${
                          isSelected
                            ? isLight ? 'bg-amber-100 text-amber-900 font-semibold' : 'bg-amber-500/20 text-amber-300 font-semibold'
                            : isLight ? 'text-stone-700 hover:bg-stone-100' : 'text-neutral-300 hover:bg-white/5'
                        }`}
                      >
                        <span className="font-mono">{spec.label}</span>
                        <span className="text-[10px] opacity-60 font-mono">{spec.sublabel.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 核心操作：导出原图（常驻显示：画面就绪时为高亮操作钮，计算生成中显示状态提示，绝不跳变或消失） */}
          {currentImageUrl && !imageError ? (
            <div className="relative shrink-0">
              <div className="flex items-center shadow-xs rounded-lg overflow-hidden border border-amber-500/40">
                <button
                  onClick={() => handleDownloadFullResolution('jpg')}
                  disabled={isDownloading}
                  className="flex items-center gap-1.5 px-3 py-1 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold transition cursor-pointer text-xs whitespace-nowrap shrink-0 disabled:opacity-50"
                  title="直接下载高保真画册原图 (JPEG 98% 超清品质)"
                >
                  {isDownloading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                  )}
                  <span className="font-mono text-xs whitespace-nowrap">导出原图</span>
                </button>

                <button
                  onClick={() => {
                    setIsDownloadMenuOpen(!isDownloadMenuOpen);
                    setIsResDropdownOpen(false);
                    setIsRatioDropdownOpen(false);
                    setIsMoreMenuOpen(false);
                  }}
                  disabled={isDownloading}
                  className="px-1.5 py-1 bg-amber-500 hover:bg-amber-400 text-stone-950 border-l border-amber-600/30 transition cursor-pointer text-xs disabled:opacity-50"
                  title="选择导出格式与品质规格"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isDownloadMenuOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* 下拉面板：z-50，置于最顶层，彻底解决遮挡问题 */}
              {isDownloadMenuOpen && (
                <div className={`absolute right-0 top-full mt-2 w-72 border rounded-2xl shadow-2xl p-2 z-50 space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-150 ${
                  isLight ? 'bg-white border-stone-200 text-stone-800 ring-1 ring-black/5' : 'bg-[#181a24] border-white/15 text-neutral-200 ring-1 ring-white/10'
                }`}>
                  <div className={`px-2 py-1 text-[11px] font-bold border-b flex items-center justify-between ${
                    isLight ? 'border-stone-100 text-stone-500' : 'border-white/10 text-neutral-400'
                  }`}>
                    <span>选择原图导出规格</span>
                    <span className="text-[10px] font-mono opacity-60">真实物理尺寸</span>
                  </div>

                  <button
                    onClick={() => handleDownloadFullResolution('jpg')}
                    className={`w-full text-left p-2.5 rounded-xl text-xs flex items-center justify-between transition cursor-pointer border ${
                      isLight ? 'hover:bg-amber-50/80 border-transparent hover:border-amber-200 text-stone-800' : 'hover:bg-amber-500/10 border-transparent hover:border-amber-500/30 text-neutral-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                        <FileImage className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold flex items-center gap-1.5">
                          <span>超清 JPEG</span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono font-bold">98% 品质 (推荐)</span>
                        </div>
                        <div className="text-[10px] opacity-60 mt-0.5">体积约 3~6 MB · 保持真实物理尺寸</div>
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => handleDownloadFullResolution('png')}
                    className={`w-full text-left p-2.5 rounded-xl text-xs flex items-center justify-between transition cursor-pointer border ${
                      isLight ? 'hover:bg-emerald-50/80 border-transparent hover:border-emerald-200 text-stone-800' : 'hover:bg-emerald-500/10 border-transparent hover:border-emerald-500/30 text-neutral-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold flex items-center gap-1.5">
                          <span>无损原画 PNG</span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono font-bold">100% 原始位图</span>
                        </div>
                        <div className="text-[10px] opacity-60 mt-0.5">体积约 8~18 MB · 工业印刷级无损</div>
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="relative shrink-0">
              <button
                disabled
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-mono transition whitespace-nowrap shrink-0 opacity-45 cursor-not-allowed ${
                  isLight
                    ? 'border-stone-300 bg-stone-100 text-stone-400'
                    : 'border-white/10 bg-white/5 text-neutral-500'
                }`}
                title={isGenerating ? "AI 摄影大模型正在计算渲染中，渲染完成后即可点击下载" : "当前镜头尚未生成图片，生成后即可下载"}
              >
                {isGenerating ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-amber-500" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="font-mono text-xs whitespace-nowrap">
                  {isGenerating ? "生成后可导出" : "导出原图"}
                </span>
              </button>
            </div>
          )}

          {/* 方案抽屉快捷展开/收起按钮 */}
          {candidateBatch && candidateBatch.candidates.length > 0 && (
            <button
              onClick={toggleCollapseBatchDrawer}
              className={`px-2 py-1 rounded-lg border transition cursor-pointer flex items-center gap-1 text-xs whitespace-nowrap shrink-0 ${
                isBatchDrawerCollapsed
                  ? isLight
                    ? 'border-amber-400 bg-amber-100 text-amber-900 font-bold shadow-xs'
                    : 'border-amber-500/50 bg-amber-500/20 text-amber-300 font-bold shadow-xs'
                  : isLight
                  ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700 shadow-2xs'
                  : 'border-white/10 bg-black/40 hover:bg-black/60 text-neutral-300 hover:text-white'
              }`}
              title={isBatchDrawerCollapsed ? '展开精修方案抽屉' : '收起方案抽屉以最大化主视窗'}
            >
              {isBatchDrawerCollapsed ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronUp className="w-3.5 h-3.5 shrink-0" />}
              <span className="text-[11px] whitespace-nowrap">方案({candidateBatch.candidates.length})</span>
            </button>
          )}

          {/* 空间打标（若有） */}
          {annotations && annotations.length > 0 && (
            <button
              onClick={onToggleShowAnnotations}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                showAnnotations
                  ? isLight ? 'border-rose-400 bg-rose-50 text-rose-900 shadow-xs' : 'border-rose-500/50 bg-rose-950/40 text-rose-300 shadow-xs'
                  : isLight ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700 shadow-2xs' : 'border-white/10 bg-black/40 text-neutral-300'
              }`}
              title={showAnnotations ? '隐藏产品标注' : `显示产品标注 (${annotations.length})`}
            >
              <Tag className={`w-3.5 h-3.5 ${showAnnotations ? 'text-rose-500' : 'text-amber-500'}`} />
            </button>
          )}

          {/* 更多功能下拉收纳菜单（收纳清空全部版本等低频操作，避免横向挤爆工具栏） */}
          <div className="relative shrink-0">
            <button
              onClick={() => {
                setIsMoreMenuOpen(!isMoreMenuOpen);
                setIsDownloadMenuOpen(false);
                setIsResDropdownOpen(false);
                setIsRatioDropdownOpen(false);
              }}
              className={`p-1.5 rounded-lg border transition cursor-pointer ${
                isLight
                  ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700 shadow-2xs'
                  : 'border-white/10 bg-black/40 hover:bg-black/60 text-neutral-300 hover:text-white'
              }`}
              title="更多操作"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {isMoreMenuOpen && (
              <div className={`absolute right-0 top-full mt-2 w-52 border rounded-xl shadow-2xl p-1.5 z-50 space-y-1 animate-in fade-in duration-150 ${
                isLight ? 'bg-white border-stone-200 text-stone-800 ring-1 ring-black/5' : 'bg-[#181a24] border-white/15 text-neutral-200 ring-1 ring-white/10'
              }`}>
                {currentImageUrl && onClearCurrentShotImage && (
                  <button
                    onClick={async () => {
                      setIsMoreMenuOpen(false);
                      const msg = activeShot.revisions.length > 1
                        ? `确定清空镜头 ${getShotDisplayCode(activeShot)} 的全部 ${activeShot.revisions.length} 个生成版本吗？`
                        : `确定清除镜头 ${getShotDisplayCode(activeShot)} 的生成画面吗？`;
                      if (await confirmDialog(msg, { confirmText: '清空' })) {
                        onClearCurrentShotImage();
                      }
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    <span>清空本镜头所有版本</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 全屏品鉴按钮 */}
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className={`p-1.5 rounded-lg border transition cursor-pointer ${
              isLight
                ? 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700 shadow-2xs'
                : 'border-white/10 bg-black/40 hover:bg-black/60 text-neutral-300 hover:text-white'
            }`}
            title={isFullscreen ? '退出全屏' : '全屏品鉴'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 2. CENTER ARTWORK STAGE (Adaptive Full-Bleed Flex Layout) */}
      <main className="flex-1 min-h-0 w-full flex flex-col items-center justify-between p-2 sm:p-3 relative overflow-hidden">
        {/* Main Artwork Stage Viewport (Maximized Physical Area) */}
        <div className="flex-1 min-h-0 w-full flex items-center justify-center relative overflow-hidden p-1">
          <div
            ref={containerRef}
            style={{
              aspectRatio: `${getAspectRatioNumeric(aspectRatio)}`
            }}
            className={`relative max-w-full max-h-full h-auto w-auto rounded-2xl border overflow-hidden flex items-center justify-center transition-all duration-150 ${
              isLight
                ? 'bg-[#FAF8F5] border-stone-300/80 shadow-md text-stone-800'
                : 'bg-black/60 border-white/10 shadow-2xl text-white'
            } group`}
          >
            <AnimatePresence mode="wait">
            <motion.div
              key={`${activeShot.id}-${activeShot.currentRevisionId || 'rev0'}-${currentImageUrl ? 'img' : isGenerating ? 'gen' : isFailed ? 'fail' : 'empty'}`}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.01 }}
              transition={{ duration: 0.2 }}
              className="w-full h-full flex items-center justify-center relative overflow-hidden"
            >
              {/* 若已有历史图纸但最新一次重试报错，顶部显式挂载浮动警告条 */}
              {isFailed && currentImageUrl && !imageError && (
                <div className={`absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-4 py-2 rounded-xl border shadow-lg backdrop-blur-md max-w-lg ${
                  isLight ? 'bg-rose-50/95 border-rose-300 text-rose-900' : 'bg-rose-950/95 border-rose-700 text-rose-200'
                }`}>
                  <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                  <div className="text-[11px] flex-1 leading-tight line-clamp-2">
                    <span className="font-bold">生成异常提示：</span>{failureError}
                  </div>
                  <button
                    onClick={onGenerateCurrent}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>重试</span>
                  </button>
                </div>
              )}
              {/* Interactive Viewport */}
              {isCompareMode && baseRevision?.imageUrl && currentImageUrl && baseRevision.imageUrl !== currentImageUrl ? (
                <div className="relative w-full h-full flex items-center divide-x divide-amber-500/30 overflow-hidden bg-black/80">
                  {/* Left: Base Version (纯空间家具场景) */}
                  <div className="relative flex-1 h-full flex items-center justify-center overflow-hidden group/left">
                    <img
                      src={baseRevision.imageUrl}
                      alt="Base Space"
                      className="w-full h-full object-contain select-none"
                    />
                    <div className="absolute top-3 left-3 px-2 py-1 rounded-md bg-black/80 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1 backdrop-blur-md">
                      <Home className="w-3 h-3 text-emerald-400" />
                      <span>纯空间场景 (v{baseRevision.revisionNumber || 1})</span>
                    </div>
                  </div>
                  {/* Right: Current Version (人物入座版) */}
                  <div className="relative flex-1 h-full flex items-center justify-center overflow-hidden group/right">
                    <img
                      src={currentImageUrl}
                      alt="Human Pass"
                      className="w-full h-full object-contain select-none"
                    />
                    <div className="absolute top-3 right-3 px-2 py-1 rounded-md bg-purple-950/80 text-amber-300 border border-purple-400/30 text-[10px] font-bold flex items-center gap-1 backdrop-blur-md">
                      <Users className="w-3 h-3 text-amber-400" />
                      <span>人物入座方案 (当前已选)</span>
                    </div>
                  </div>
                  {/* Center Divider Tag */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full bg-amber-500 text-black font-extrabold text-[10px] shadow-lg pointer-events-none tracking-wider flex items-center gap-1 z-30">
                    <Columns className="w-3 h-3" />
                    <span>A/B 对比</span>
                  </div>
                </div>
              ) : currentImageUrl && !imageError ? (
                <div
                  onWheel={handleWheel}
                  onMouseDown={handleMouseDown}
                  onDoubleClick={handleDoubleClick}
                  className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <div
                    style={{
                      transform: `translate3d(${pan.x}px, ${pan.y}px, 0px) scale(${zoom})`,
                      transformOrigin: 'center center',
                      transition: isDragging ? 'none' : 'transform 0.12s cubic-bezier(0.2, 0, 0, 1)'
                    }}
                    className="w-full h-full flex items-center justify-center pointer-events-none will-change-transform"
                  >
                    {/* 关键：真实图片边界容器 (Strict Image Content Box) */}
                    {/* 当 fitMode 为 contain 时，严格约束宽高比使容器边界 100% 贴合实际图片像素，彻底消除 Letterbox/Pillarbox 导致的打标偏位 */}
                    <div
                      className={`relative flex items-center justify-center ${
                        fitMode === 'cover' ? 'w-full h-full' : 'max-w-full max-h-full'
                      }`}
                      style={{
                        aspectRatio: imageAspect ? `${imageAspect}` : undefined
                      }}
                    >
                      <img
                        ref={mainImageRef}
                        src={currentImageUrl}
                        alt={activeShot.name}
                        onLoad={(e) => {
                          setImageLoaded(true);
                          setImageError(false);
                          const { naturalWidth, naturalHeight } = e.currentTarget;
                          if (naturalWidth && naturalHeight) {
                            setImageAspect(naturalWidth / naturalHeight);
                          }
                        }}
                        onError={handleImageError}
                        className={`w-full h-full select-none block ${
                          fitMode === 'cover' ? 'object-cover' : 'object-contain'
                        } ${!imageLoaded ? 'opacity-0' : 'opacity-100'} transition-opacity duration-300`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                      />

                      {/* Scene Product Annotation Overlay 1~14 with Frustum Linkage */}
                      {annotations && annotations.length > 0 && imageLoaded && (
                        <SceneProductAnnotationOverlay
                          annotations={annotations}
                          activeShotCode={activeShot.templateCode}
                          selectedAnnotationId={selectedAnnotationId || null}
                          onSelectAnnotation={onSelectAnnotation || (() => {})}
                          onUpdateAnnotationPosition={onUpdateAnnotationPosition}
                          onHideAnnotation={onHideAnnotation}
                          onClose={() => onSelectAnnotation?.(null)}
                          onLocateInDrawer={onLocateInDrawer}
                          visible={showAnnotations}
                        />
                      )}
                    </div>
                  </div>

                  {!imageLoaded && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-xs">
                      <RefreshCw className="w-6 h-6 text-amber-400 animate-spin" />
                    </div>
                  )}

                  {/* 智能扩图交互图层 (Canvas Crop & Expand Handles Overlay) */}
                  {isOutpaintingMode && (
                    <CanvasOutpaintOverlay
                      currentImageUrl={currentImageUrl}
                      imageAspect={imageAspect}
                      shotCode={activeShot.templateCode}
                      roomName={roomName || activeShot.name}
                      styleName={styleName || stylePreset?.name?.split(' (')[0] || '都会收藏家'}
                      stylePreset={stylePreset}
                      spacePreset={spacePreset}
                      productName={productName}
                      productMaterial={productMaterial}
                      currentPositivePrompt={currentPositivePrompt}
                      isGenerating={isOutpainting}
                      onConfirmOutpaint={async (params) => {
                        if (onOutpaint) {
                          await onOutpaint(params);
                          setIsOutpaintingMode(false);
                        }
                      }}
                      onCancel={() => setIsOutpaintingMode(false)}
                      onCancelRendering={onCancelRendering}
                      theme={theme}
                    />
                  )}

                  {/* 局部重绘与二次指令修改模态窗 (Surgical Inpainting & Instruction Edit Modal) */}
                  {isInpaintMode && currentImageUrl && (
                    <CanvasInpaintModal
                      isOpen={isInpaintMode}
                      onClose={() => setIsInpaintMode(false)}
                      currentImageUrl={currentImageUrl}
                      shotCode={activeShot.templateCode}
                      roomName={roomName || activeShot.name}
                      styleName={styleName || stylePreset?.name?.split(' (')[0] || '现代美式'}
                      productName={productName || '主沙发'}
                      isSubmitting={isInpainting}
                      onSubmit={async (payload) => {
                        if (onInpaintEdit) {
                          await onInpaintEdit(payload);
                          setIsInpaintMode(false);
                        }
                      }}
                      theme={theme}
                    />
                  )}

                  {/* A00 空场景参考：母版清除家具后的空房间，作为后续镜头的空间参考 */}
                  {emptyPlate && imageLoaded && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className={`absolute top-3 left-3 z-30 flex items-center gap-2 p-1.5 pr-2.5 rounded-xl backdrop-blur-md border text-[11px] max-w-[calc(100%-24px)] ${
                        isLight ? 'bg-white/90 border-stone-200 text-stone-700 shadow-sm' : 'bg-black/70 border-white/10 text-neutral-200'
                      }`}
                    >
                      <div className={`w-7 h-7 rounded-md shrink-0 flex items-center justify-center ${isLight ? 'bg-stone-100' : 'bg-white/10'}`}>
                        {emptyPlate.status === 'generating' ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin opacity-70" />
                        ) : (
                          <FileImage className="w-3.5 h-3.5 opacity-60" />
                        )}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold whitespace-nowrap">清除家具 · 空场景</span>
                        <span
                          className={`whitespace-nowrap truncate ${
                            emptyPlate.status === 'failed' ? 'text-rose-500' : emptyPlate.status === 'ready' ? 'text-emerald-600' : 'opacity-70'
                          }`}
                          title={emptyPlate.error}
                        >
                          {emptyPlate.status === 'generating'
                            ? '正在清除家具…'
                            : emptyPlate.status === 'ready'
                            ? '已加入下方生成记录'
                            : emptyPlate.status === 'failed'
                            ? '生成失败'
                            : '未生成 · 母版已是空场景可不生成'}
                        </span>
                      </div>
                      {onGenerateEmptyPlate && emptyPlate.status !== 'generating' && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onGenerateEmptyPlate();
                          }}
                          className={`ml-1 px-2 py-1 rounded-md whitespace-nowrap shrink-0 cursor-pointer transition ${
                            isLight ? 'bg-stone-100 hover:bg-stone-200 text-stone-700' : 'bg-white/10 hover:bg-white/20 text-white'
                          }`}
                        >
                          {emptyPlate.status === 'ready' ? '重新生成' : emptyPlate.status === 'failed' ? '重试' : '生成'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Watermark in bottom right */}
                  <div className={`absolute bottom-3 right-3 px-2.5 py-1 rounded-md backdrop-blur-md border text-[10px] font-mono pointer-events-none flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    isLight ? 'bg-white/80 border-stone-200 text-stone-600 shadow-2xs' : 'bg-black/70 border-white/10 text-neutral-300'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${renderMode === 'studio_swap' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    <span>{renderMode === 'studio_swap' ? 'MANWAH · 极简影棚背景置换直通' : 'MANWAH · 视觉驱动摄影母版'}</span>
                  </div>

                  {/* FLOATING INTERACTION HUD */}
                  <div className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-max max-w-[calc(100%-24px)] whitespace-nowrap flex items-center gap-1 px-2.5 py-1 rounded-full backdrop-blur-xl border shadow-xl ${
                    isLight ? 'bg-white/95 border-stone-200 text-stone-800' : 'bg-black/80 border-white/15 text-white'
                  }`}>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleZoomChange(-0.25);
                      }}
                      className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                        isLight ? 'hover:bg-stone-100 text-stone-600' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                      title="缩小 (-25%)"
                    >
                      <ZoomOut className="w-3.5 h-3.5 shrink-0" />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResetTransform();
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold min-w-[48px] text-center cursor-pointer shrink-0 whitespace-nowrap ${
                        isLight ? 'text-amber-800' : 'text-amber-400'
                      }`}
                    >
                      {Math.round(zoom * 100)}%
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleZoomChange(0.25);
                      }}
                      className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                        isLight ? 'hover:bg-stone-100 text-stone-600' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                      title="放大 (+25%)"
                    >
                      <ZoomIn className="w-3.5 h-3.5 shrink-0" />
                    </button>

                    <div className={`w-px h-3.5 mx-0.5 shrink-0 ${isLight ? 'bg-stone-200' : 'bg-white/20'}`} />

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setFitMode((prev) => (prev === 'contain' ? 'cover' : 'contain'));
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-medium transition flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                        fitMode === 'cover'
                          ? isLight ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-amber-500/30 text-amber-300 border border-amber-500/40'
                          : isLight ? 'hover:bg-stone-100 text-stone-600' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                    >
                      {fitMode === 'contain' ? <Scan className="w-3 h-3 shrink-0" /> : <Maximize className="w-3 h-3 shrink-0" />}
                      <span className="whitespace-nowrap">{fitMode === 'contain' ? '适应' : '填满'}</span>
                    </button>

                    <div className={`w-px h-3.5 mx-0.5 shrink-0 ${isLight ? 'bg-stone-200' : 'bg-white/20'}`} />

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsOutpaintingMode(true);
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition flex items-center gap-1 cursor-pointer border shrink-0 whitespace-nowrap ${
                        isOutpaintingMode
                          ? 'bg-amber-500 text-black border-amber-400 shadow-xs'
                          : isLight ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300/80 shadow-2xs' : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30'
                      }`}
                      title="智能扩图 (直接拖拽边框手柄向四周/左右/上下延展大视窗)"
                    >
                      <Maximize2 className="w-3 h-3 text-amber-500 shrink-0" />
                      <span className="whitespace-nowrap">智能扩图</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsInpaintMode(true);
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold transition flex items-center gap-1 cursor-pointer border shrink-0 whitespace-nowrap ${
                        isInpaintMode
                          ? 'bg-rose-500 text-white border-rose-400 shadow-xs'
                          : isLight ? 'bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-300/80 shadow-2xs' : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/30'
                      }`}
                      title="局部重绘与二次指令修改 (涂抹/多边形框选指定区域或输入修改指令)"
                    >
                      <Sparkles className="w-3 h-3 text-rose-500 shrink-0" />
                      <span className="whitespace-nowrap">局部重绘</span>
                    </button>

                    {(zoom !== 1.0 || pan.x !== 0 || pan.y !== 0) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleResetTransform();
                        }}
                        className={`p-1.5 rounded-full transition cursor-pointer shrink-0 ${
                          isLight ? 'hover:bg-stone-100 text-amber-700' : 'hover:bg-white/10 text-amber-400'
                        }`}
                        title="复位视口"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>
              ) : isFailed ? (
                <div className={`flex flex-col items-center justify-center p-6 text-center space-y-3.5 max-w-md mx-4 rounded-2xl border ${
                  isLight ? 'bg-rose-50/95 border-rose-200 text-stone-800 shadow-sm' : 'bg-rose-950/30 border-rose-900/60 text-white shadow-xl'
                }`}>
                  <div className="w-12 h-12 rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-500 flex items-center justify-center">
                    <AlertTriangle className="w-6 h-6 text-rose-500" />
                  </div>
                  <div className="space-y-1.5 w-full">
                    <h4 className={`text-sm font-bold ${isLight ? 'text-rose-900' : 'text-rose-300'}`}>
                      模型生成未完成 / 接口异常响应
                    </h4>
                    <div className={`text-xs px-3 py-2 rounded-lg border font-mono break-all leading-relaxed text-left max-h-36 overflow-y-auto ${
                      isLight ? 'bg-white border-rose-200 text-rose-700' : 'bg-black/50 border-rose-800/60 text-rose-300'
                    }`}>
                      {failureError}
                    </div>
                  </div>
                  <p className={`text-[11px] leading-relaxed text-left ${isLight ? 'text-stone-600' : 'text-neutral-400'}`}>
                    💡 <strong>故障容灾提示：</strong>若当前选定模型网络超时或上游接口不可用，可在右侧控制面板开启<strong className="text-amber-500 font-bold">【多模型故障自动轮换 (Auto-Fallback)】</strong>，系统将在主模型失败时自动顺延轮换（{SPACE_AUTO_FALLBACK_MODELS.map((m) => m.label).join(' ➔ ')}）。
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      onClick={onGenerateCurrent}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>立即重试生成</span>
                    </button>
                    {autoModelFallback === false && onEnableAutoFallback && (
                      <button
                        onClick={() => {
                          onEnableAutoFallback();
                          setTimeout(() => onGenerateCurrent(), 50);
                        }}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                        title="开启自动轮换并自动重试备选高可用模型"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>开启自动轮换并重试</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (imageError && currentImageUrl) ? (
                <div className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-sm">
                  <div className="w-12 h-12 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-400 flex items-center justify-center">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <h4 className={`text-xs font-bold ${isLight ? 'text-stone-800' : 'text-white'}`}>图像读取异常</h4>
                  <p className={`text-[11px] leading-relaxed ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                    当前画面图像无法加载（可能网络连接超时或资源失效）。您可以重新生成，或清除当前异常记录恢复初始状态。
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      onClick={onGenerateCurrent}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>重新生成当前画面</span>
                    </button>
                    {onUploadShotPhoto && (
                      <>
                        <input
                          id="canvas-upload-shot-input"
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) onUploadShotPhoto(file);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => document.getElementById('canvas-upload-shot-input')?.click()}
                          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
                          title="上传摄影师实拍的镜头照片，上传后可立即添加模特"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>上传拍摄照片 (+添模特)</span>
                        </button>
                      </>
                    )}
                    {onPasteShotPhoto && (
                      <button
                        type="button"
                        onClick={onPasteShotPhoto}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition flex items-center gap-1 cursor-pointer active:scale-95 ${
                          isLight
                            ? 'border-purple-300 bg-purple-50/70 text-purple-900 hover:bg-purple-100'
                            : 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20'
                        }`}
                        title="从剪贴板粘贴实拍照片 (Ctrl+V)"
                      >
                        <Clipboard className="w-3 h-3 text-purple-400" />
                        <span>粘贴照片</span>
                      </button>
                    )}
                    {onClearCurrentShotImage && (
                      <button
                        onClick={onClearCurrentShotImage}
                        className={`px-3 py-2 rounded-xl border text-xs font-medium transition flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                          isLight
                            ? 'border-stone-300 bg-white hover:bg-rose-50 text-stone-700 hover:text-rose-600'
                            : 'border-white/10 bg-black/40 hover:bg-rose-950/40 text-neutral-300 hover:text-rose-300'
                        }`}
                        title="清除当前镜头的损坏画面记录"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                        <span>清除画面</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : isGenerating ? (
                <div className={`w-full h-full flex flex-col items-center justify-center gap-3 p-8 text-center ${
                  isLight ? 'bg-white/95' : 'bg-black/80'
                }`}>
                  <div className="relative">
                    <div className="w-14 h-14 rounded-full border-2 border-amber-500/30 border-t-amber-500 animate-spin" />
                    <Camera className="w-6 h-6 text-amber-500 absolute inset-0 m-auto animate-pulse" />
                  </div>
                  <div className={`text-xs font-bold ${isLight ? 'text-amber-900' : 'text-amber-300'}`}>
                    AI 摄影大模型正在计算渲染方案...
                  </div>
                  <p className={`text-[10px] max-w-xs ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                    正在执行空间几何锁定、模特面容对齐与落座物理真值护航
                  </p>
                  {onCancelRendering && (
                    <button
                      type="button"
                      onClick={onCancelRendering}
                      className="mt-2 px-4 py-2 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                    >
                      <XCircle className="w-4 h-4 text-rose-500" />
                      <span>打断本次计算</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-sm">
                  <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${
                    isLight ? 'border-amber-300/80 bg-amber-100/70 text-amber-800' : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                  }`}>
                    <Camera className="w-6 h-6" />
                  </div>
                  <h4 className={`text-xs font-bold ${isLight ? 'text-stone-900' : 'text-white'}`}>
                    {getShotDisplayCode(activeShot)} · {activeShot.name}
                  </h4>
                  <p className={`text-[11px] leading-relaxed ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                    {(() => {
                      if (activeShot.templateCode === 'A00') {
                        return '当前为 A00 空间母版。点击下方按钮生成并锁定空间世界（户型·家具·材质真值），确立全案镜头的物理基准。';
                      }
                      let assetTargetName = '独立产品真值资产';
                      if (activeShot.templateCode === 'A09') {
                        assetTargetName = '独立餐桌椅、餐边柜、移动餐车等客餐厅配套产品资产';
                      } else if (activeShot.templateCode === 'A06') {
                        assetTargetName = '独立 3人位主沙发产品资产（客厅空间靠墙展示·体现零靠墙闭合贴墙形态）';
                      } else if (activeShot.templateCode === 'A08') {
                        assetTargetName = '独立单人位电动功能沙发资产（摆放于母版空旷开阔的客厅中央）';
                      } else if (['A03', 'A04', 'A05'].includes(activeShot.templateCode)) {
                        assetTargetName = '独立 3人位主沙发产品真值资产';
                      } else if (activeShot.templateCode === 'A02' || activeShot.templateCode === 'A07') {
                        assetTargetName = '独立主沙发与客厅起居配套产品套组资产';
                      }

                      return sceneMaster?.isLocked
                        ? `母版空间与硬装已锁定作为空间与摆放参考。直接联动关联的${assetTargetName}，生成高定专属镜头方案。`
                        : `以选定空间场景与关联的${assetTargetName}为基准，直接生成高定商业镜头方案（母版作为空间与摆放参考）。`;
                    })()}
                  </p>
                  <button
                    onClick={onGenerateCurrent}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black text-xs font-bold shadow-lg shadow-amber-500/20 transition flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {activeShot.templateCode === 'A00'
                        ? (sceneMaster?.isLocked ? '重新生成并锁定 A00 母版' : '生成并锁定 A00 空间母版')
                        : `生成 ${getShotDisplayCode(activeShot)} 镜头方案`}
                    </span>
                  </button>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        </div>

        {/* 3. BOTTOM CANDIDATE & REVISION UNIFIED FILMSTRIP (镜头生成记录与方案一体化大图胶卷) */}
        {unifiedCards.length > 0 && (
          isBatchDrawerCollapsed ? (
            /* COLLAPSED FLOATING PILL (极简胶囊态: 仅 38px 高度，释放 95% 主视窗呈现面积) */
            <div className="w-full max-w-3xl shrink-0 px-2 pt-1 pb-1 z-20 animate-in fade-in slide-in-from-bottom-2 duration-150">
              <div className={`p-1.5 px-3.5 rounded-full border backdrop-blur-xl shadow-xl flex items-center justify-between gap-3 ${
                isLight ? 'bg-white/95 border-stone-200 text-stone-900 shadow-stone-200/50' : 'bg-[#14161f]/95 border-white/15 text-white'
              }`}>
                {/* 方案标记 */}
                <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                  <span className="text-xs font-bold flex items-center gap-1.5 text-amber-500 whitespace-nowrap shrink-0">
                    <Sparkle className="w-3.5 h-3.5 shrink-0" />
                    <span>镜头方案胶卷 ({unifiedCards.length} 版)</span>
                  </span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                    isLight ? 'bg-stone-100 border-stone-200 text-stone-700' : 'bg-black/40 border-white/10 text-neutral-300'
                  }`}>
                    当前: {currentRevisionTitle}
                  </span>
                </div>

                {/* 快捷操作 */}
                <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                  <button
                    onClick={onRegenerateBatch}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-300 hover:text-white flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                    title="重新生成当前镜头方案"
                  >
                    <RefreshCw className="w-3 h-3 text-amber-400 shrink-0" />
                    <span>换一批</span>
                  </button>

                  <button
                    onClick={onKeepSpaceRefreshModel}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 border border-white/10 text-[10px] text-neutral-300 hover:text-purple-300 flex items-center gap-1 transition cursor-pointer hidden md:flex whitespace-nowrap shrink-0"
                    title="保持空间不变，重生人物"
                  >
                    <User className="w-3 h-3 text-purple-400 shrink-0" />
                    <span>重生人物</span>
                  </button>

                  {activeCandidate && (
                    <button
                      onClick={() => onApplyCandidateAsFinal?.(activeCandidate)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-stone-950 font-bold text-[10px] flex items-center gap-1 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3 h-3 stroke-[3] shrink-0" />
                      <span>设为当前结果</span>
                    </button>
                  )}
                </div>

                {/* 展开抽屉 */}
                <button
                  onClick={toggleCollapseBatchDrawer}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-400 text-[10px] font-bold flex items-center gap-1 transition cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                  title="展开镜头历史版本与候选方案胶卷"
                >
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  <span>展开方案胶卷</span>
                </button>
              </div>
            </div>
          ) : (
            /* EXPANDED RESIZABLE DRAWER (自由拉伸调节高度与全景胶卷式大图缩略图) */
            <div
              style={{ height: `${batchDrawerHeight}px` }}
              className="w-full max-w-4xl shrink-0 px-2 pb-1 z-20 flex flex-col relative transition-[height] duration-75 select-none"
            >
              {/* 顶部 Resizable 拖拽手柄条 */}
              <div
                onMouseDown={handleStartResizeDrawer}
                onDoubleClick={toggleCollapseBatchDrawer}
                className="h-3.5 w-full flex items-center justify-center cursor-row-resize group/splitter py-0.5 shrink-0"
                title="上下拖拽调整抽屉高度 · 双击快速收起/展开"
              >
                <div className="w-14 h-1 rounded-full bg-white/20 group-hover/splitter:bg-amber-400 group-hover/splitter:w-24 group-hover/splitter:h-1.5 transition-all shadow-xs" />
              </div>

              {/* 方案卡片面板主体 */}
              <div className="flex-1 rounded-2xl bg-[#14161f]/95 border border-white/10 backdrop-blur-md shadow-2xl flex flex-col p-2.5 gap-2 overflow-hidden min-h-0">
                {/* 标题栏与操作条 */}
                {/* 左侧标题可收缩（说明文字截断并可悬停查看全文），右侧动作条固定单行，窄屏时不再被挤出面板 */}
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1.5 shrink-0 min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0">
                      <Sparkle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>生成记录 ({unifiedCards.length} 版)</span>
                    </span>
                    <span
                      className="text-[10px] text-neutral-400 font-mono truncate min-w-0"
                      title={`当前展示: ${currentRevisionTitle}${currentRevisionGenMeta ? ` · ${currentRevisionGenMeta}` : ''}${currentRevision?.generationTiming ? `\n出图分段耗时：${currentRevision.generationTiming}` : ''}`}
                    >
                      {currentRevisionTitle}{currentRevisionGenMeta ? ` · ${currentRevisionGenMeta}` : ''}
                    </span>

                    {/* 预设尺寸快速切换 */}
                    <div className="hidden 2xl:flex items-center gap-1 ml-1 text-[9px] font-mono text-neutral-400 whitespace-nowrap shrink-0">
                      <button
                        onClick={() => { setBatchDrawerHeight(140); setIsBatchDrawerCollapsed(false); }}
                        className={`px-1.5 py-0.5 rounded hover:text-white cursor-pointer whitespace-nowrap shrink-0 ${batchDrawerHeight < 170 ? 'text-amber-400 font-bold bg-white/10' : ''}`}
                        title="紧凑高度 (140px)"
                      >
                        紧凑
                      </button>
                      <span>|</span>
                      <button
                        onClick={() => { setBatchDrawerHeight(200); setIsBatchDrawerCollapsed(false); }}
                        className={`px-1.5 py-0.5 rounded hover:text-white cursor-pointer whitespace-nowrap shrink-0 ${batchDrawerHeight >= 170 && batchDrawerHeight <= 250 ? 'text-amber-400 font-bold bg-white/10' : ''}`}
                        title="舒适高度 (200px)"
                      >
                        舒适
                      </button>
                      <span>|</span>
                      <button
                        onClick={() => { setBatchDrawerHeight(300); setIsBatchDrawerCollapsed(false); }}
                        className={`px-1.5 py-0.5 rounded hover:text-white cursor-pointer whitespace-nowrap shrink-0 ${batchDrawerHeight > 250 ? 'text-amber-400 font-bold bg-white/10' : ''}`}
                        title="大图高度 (300px)"
                      >
                        大图
                      </button>
                    </div>
                  </div>

                  {/* 批量勾选模式的动作条 */}
                  {isRevisionSelectMode && (() => {
                    const selectableIds = unifiedCards.filter((c) => c.itemType === 'revision' && c.canDelete).map((c) => c.id);
                    const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedRevisionIds.includes(id));
                    return (
                      <div className="flex items-center gap-1 flex-nowrap justify-end shrink-0">
                        <span className="text-[10px] text-amber-300 font-mono whitespace-nowrap px-1">已选 {selectedRevisionIds.length}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedRevisionIds(allSelected ? [] : selectableIds)}
                          className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-300 hover:text-white transition cursor-pointer whitespace-nowrap"
                        >
                          {allSelected ? '取消全选' : '全选'}
                        </button>
                        <button
                          type="button"
                          disabled={selectedRevisionIds.length === 0}
                          onClick={async () => {
                            const ids = selectedRevisionIds;
                            const isAll = ids.length >= activeShot.revisions.length;
                            const message = `确定删除选中的 ${ids.length} 个版本吗？删除后无法恢复。${isAll ? '\n这会清空这个镜头的全部版本。' : ''}`;
                            if (await confirmDialog(message)) {
                              onDeleteRevisions?.(activeShot.id, ids);
                              setSelectedRevisionIds([]);
                              setIsRevisionSelectMode(false);
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:hover:bg-rose-600 text-[10px] font-bold text-white transition cursor-pointer whitespace-nowrap flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3 shrink-0" />
                          删除所选
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsRevisionSelectMode(false);
                            setSelectedRevisionIds([]);
                          }}
                          className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-300 hover:text-white transition cursor-pointer whitespace-nowrap"
                        >
                          完成
                        </button>
                      </div>
                    );
                  })()}

                  {/* 右侧动作条 */}
                  <div className={`${isRevisionSelectMode ? 'hidden' : 'flex'} items-center gap-1 flex-nowrap justify-end shrink-0`}>
                    {onDeleteRevisions && unifiedCards.some((c) => c.itemType === 'revision' && c.canDelete) && (
                      <button
                        type="button"
                        onClick={() => setIsRevisionSelectMode(true)}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/40 text-[10px] text-neutral-300 hover:text-white transition cursor-pointer whitespace-nowrap flex items-center gap-1"
                        title="勾选多个版本后一起删除"
                      >
                        <ListChecks className="w-3 h-3 text-rose-300 shrink-0" />
                        <span>批量</span>
                      </button>
                    )}
                    <button
                      onClick={onRegenerateBatch}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-neutral-300 hover:text-white flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                      title="重新生成当前镜头方案"
                    >
                      <RefreshCw className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>换一批</span>
                    </button>

                    <button
                      onClick={onKeepSpaceRefreshModel}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 border border-white/10 hover:border-purple-500/40 text-[10px] text-neutral-300 hover:text-purple-300 flex items-center gap-1 transition cursor-pointer hidden md:flex whitespace-nowrap shrink-0"
                      title="锁空间与家具不变，重新生成人物构图与细节"
                    >
                      <User className="w-3 h-3 text-purple-400 shrink-0" />
                      <span className="hidden 2xl:inline">保持空间重生人物</span>
                      <span className="2xl:hidden">重生人物</span>
                    </button>

                    <button
                      onClick={onKeepModelRefreshPose}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-500/40 text-[10px] text-neutral-300 hover:text-emerald-300 flex items-center gap-1 transition cursor-pointer hidden md:flex whitespace-nowrap shrink-0"
                      title="轮换已导入角色并重新生成"
                    >
                      <RefreshCw className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="hidden 2xl:inline">替换角色重生</span>
                      <span className="2xl:hidden">换角色</span>
                    </button>

                    {activeCandidate && (
                      <button
                        onClick={() => onApplyCandidateAsFinal?.(activeCandidate)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-stone-950 font-bold text-[10px] flex items-center gap-1 shadow-md transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3 h-3 stroke-[3] shrink-0" />
                        <span className="hidden 2xl:inline">设为当前镜头结果</span>
                        <span className="2xl:hidden">设为当前</span>
                      </button>
                    )}

                    {/* A00：把当前选中的版本（如清除家具后的空场景）设为后续镜头的场景参考 */}
                    {onSetSceneReference && !activeCandidate && currentRevision && (
                      sceneReferenceRevisionId === currentRevision.id ? (
                        <button
                          onClick={() => onSetSceneReference(null)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-bold text-[10px] flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                          title="取消后，后续镜头改用 A00 当前展示的版本作为场景参考"
                        >
                          <Check className="w-3 h-3 stroke-[3] shrink-0" />
                          <span>已设为场景参考 · 取消</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => onSetSceneReference(currentRevision.id)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-[10px] flex items-center gap-1 shadow-md transition cursor-pointer whitespace-nowrap shrink-0"
                          title="后续镜头将以此版本作为窗口2的空间参考"
                        >
                          <Layers className="w-3 h-3 shrink-0" />
                          <span>设为场景参考</span>
                        </button>
                      )
                    )}

                    {/* 收起抽屉按钮 */}
                    <button
                      onClick={toggleCollapseBatchDrawer}
                      className="p-1 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer ml-1 shrink-0"
                      title="收起此面板以最大化主视窗呈现面积"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 缩略图横排自适应胶卷列表 */}
                <div
                  ref={revisionsScrollRef}
                  className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden flex items-center justify-start gap-2.5 py-0.5"
                >
                  {unifiedCards.map((card) => {
                    const isSelected = card.isSelected;
                    return (
                      <div
                        key={card.key}
                        title={card.genTiming ? `出图分段耗时：${card.genTiming}` : undefined}
                        onClick={() => {
                          if (isRevisionSelectMode) {
                            if (card.itemType === 'revision' && card.canDelete) {
                              setSelectedRevisionIds((prev) => (prev.includes(card.id) ? prev.filter((id) => id !== card.id) : [...prev, card.id]));
                            }
                            return;
                          }
                          if (card.itemType === 'revision') {
                            onSelectRevision?.(activeShot.id, card.id);
                          } else if (card.candidate) {
                            onSelectCandidate?.(card.candidate);
                          }
                        }}
                        className={`group relative h-full aspect-[16/10] max-h-full rounded-xl overflow-hidden border cursor-pointer transition-all duration-150 flex flex-col bg-black/40 shrink-0 ${
                          isRevisionSelectMode && selectedRevisionIds.includes(card.id)
                            ? 'border-rose-500 ring-2 ring-rose-500/60 shadow-lg'
                            : isSelected
                            ? 'border-amber-500 ring-2 ring-amber-500/50 shadow-lg'
                            : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        {card.imageUrl ? (
                          <img
                            src={card.imageUrl}
                            alt={card.badgeText}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-stone-900/80 text-neutral-400 p-2 text-center text-xs">
                            <Layers className="w-6 h-6 mb-1 opacity-40 text-amber-400" />
                            <span>{card.badgeText}</span>
                          </div>
                        )}

                        {/* Top Left Badge */}
                        <span className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded backdrop-blur text-[9px] font-mono border ${card.badgeColorClass}`}>
                          {card.badgeText}
                        </span>

                        {/* Top Right Actions */}
                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                          {isRevisionSelectMode && card.itemType === 'revision' && card.canDelete && (
                            <span
                              role="checkbox"
                              aria-checked={selectedRevisionIds.includes(card.id)}
                              aria-label={`选择 ${card.badgeText}`}
                              className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shadow ${
                                selectedRevisionIds.includes(card.id) ? 'bg-rose-600 border-rose-500 text-white' : 'bg-black/50 border-white/70'
                              }`}
                            >
                              {selectedRevisionIds.includes(card.id) && <Check className="w-3.5 h-3.5" />}
                            </span>
                          )}
                          {!isRevisionSelectMode && card.itemType === 'revision' && card.canDelete && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (pendingDeleteRevisionId === card.id) {
                                  setPendingDeleteRevisionId(null);
                                  onDeleteRevision?.(activeShot.id, card.id);
                                } else {
                                  setPendingDeleteRevisionId(card.id);
                                }
                              }}
                              className={
                                pendingDeleteRevisionId === card.id
                                  ? 'h-5 px-2 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center gap-1 shadow-lg cursor-pointer whitespace-nowrap'
                                  : 'w-5 h-5 rounded-full bg-black/60 hover:bg-red-600/90 text-white/70 hover:text-white flex items-center justify-center transition cursor-pointer'
                              }
                              title={pendingDeleteRevisionId === card.id ? `再点一次删除【${card.badgeText}】` : '删除此版本'}
                            >
                              {pendingDeleteRevisionId === card.id ? (
                                <>
                                  <Trash2 className="w-3 h-3" /> 确认删除
                                </>
                              ) : (
                                <X className="w-3 h-3" />
                              )}
                            </button>
                          )}

                          {!isRevisionSelectMode && card.itemType === 'candidate' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (card.candidate) {
                                  onToggleFavoriteCandidate?.(card.candidate.id);
                                }
                              }}
                              className={`w-5 h-5 rounded-full flex items-center justify-center transition ${
                                card.isFavorite
                                  ? 'bg-amber-500 text-black'
                                  : 'bg-black/50 hover:bg-black/80 text-white/60 hover:text-amber-400'
                              }`}
                            >
                              <Star className="w-2.5 h-2.5 fill-current" />
                            </button>
                          )}
                        </div>

                        {/* Scene Reference Indicator (A00) */}
                        {card.itemType === 'revision' && sceneReferenceRevisionId === card.id && (
                          <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1 text-[8px] font-bold px-1.5 py-0.5 bg-emerald-500 text-black rounded whitespace-nowrap shadow-xs z-10">
                            <Layers className="w-2 h-2" /> 场景参考
                          </div>
                        )}

                        {/* Selected Indicator */}
                        {isSelected && (
                          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[8px] font-bold px-1.5 py-0.5 bg-amber-500 text-black rounded whitespace-nowrap shadow-xs">
                            <Check className="w-2 h-2 stroke-[3]" /> 当前展示
                          </div>
                        )}

                        {/* Summary Footer：摘要 + 出图模型 · 时间 · 耗时 */}
                        <div
                          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-1.5 pt-4 text-[9px] text-neutral-300 font-medium pointer-events-none"
                          title={card.genMeta || undefined}
                        >
                          <div className="truncate">{card.summaryTag}</div>
                          {card.genMeta && (
                            <div className={`truncate font-mono text-[8px] ${card.genFallback ? 'text-amber-300' : 'text-neutral-400'}`}>
                              {card.genFallback ? '备用 · ' : ''}{card.genMeta}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )
        )}
      </main>
    </div>
  );
};
