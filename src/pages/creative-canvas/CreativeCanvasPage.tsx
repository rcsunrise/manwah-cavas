import React from 'react';
import { ImageLightboxHost } from '../../components/creative-canvas/ImageLightbox';
import { startVisibilityPoll } from '../../utils/visibilityPoll';
import { useParams, useNavigate } from 'react-router-dom';
import { ReactFlowProvider } from '@xyflow/react';
import { WorkflowHeader } from '../../components/creative-canvas/WorkflowHeader';
import { MobileChatHeader } from '../../components/creative-canvas/MobileChatHeader';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import { useIsMobileView } from '../../hooks/useIsMobileView';
import { CanvasWorkspace } from '../../components/creative-canvas/CanvasWorkspace';
import { AgentPanel } from '../../components/creative-canvas/AgentPanel';
import { BatchConfirmModal } from '../../components/creative-canvas/BatchConfirmModal';
import { SaveVersionModal } from '../../components/creative-canvas/SaveVersionModal';
import { VersionHistoryModal } from '../../components/creative-canvas/VersionHistoryModal';
import { NewCanvasModal } from '../../components/creative-canvas/NewCanvasModal';
import { AssetVersionModal } from '../../components/creative-canvas/AssetVersionModal';
import { GptImagePreviewModal } from '../../components/creative-canvas/GptImagePreviewModal';
import { VideoCreationPanel } from '../../components/creative-canvas/video/VideoCreationPanel';
import { StorageManagerModal } from '../../components/creative-canvas/StorageManagerModal';
import { useCreativeCanvasWorkspace, isMainProductNodeId } from '../../hooks/useCreativeCanvasWorkspace';
import { MobileProductBar, MobileProduct } from '../../components/creative-canvas/MobileProductBar';
import { downloadFileWithFallback } from '../../lib/storage/fileDownload';
import { createDefaultNinePlan } from '../../services/posterStudioService';
import { VideoGenerationService } from '../../services/videoGenerationService';
import { ACTIVE_VIDEO_JOB_STATUSES } from '../../types/creativeCanvasVideo';

export default function CreativeCanvasPage() {
  const { workspaceId } = useParams<{ workspaceId?: string }>();
  const navigate = useNavigate();
  const [showNewCanvasModal, setShowNewCanvasModal] = React.useState(false);
  const [showStorageModal, setShowStorageModal] = React.useState(false);
  const [showAssetModal, setShowAssetModal] = React.useState(false);
  const [assetModalTarget, setAssetModalTarget] = React.useState<{
    nodeId: string;
    sceneKey: string;
    imageUrl: string;
  }>({
    nodeId: 'gen-img-node-1',
    sceneKey: 'scene-01',
    imageUrl: ''
  });

  const handleOpenPosterStudioRef = React.useRef<(idx?: number) => void>(() => {});

  const {
    nodes,
    rawNodes,
    setNodes,
    edges,
    setEdges,
    onNodesChange,
    markCanvasDirty,
    onEdgesChange,
    uploadState,
    errorMessage,
    messages,
    activeDna,
    showFullDnaDrawer,
    setShowFullDnaDrawer,
    handleUploadFile,
    addUserMessage,
    agentRun,
    isPlanGenerating,
    planError,
    selectedNodeId,
    selectedSceneIndex,
    handleGenerateNineGridPlan,
    handleReplanSingleScene,
    handleEditImageText,
    handleEditImage,
    handleNodeClick,
    generatingScenes,
    uploadedBase64,
    setUploadedBase64,
    selectedModel,
    setSelectedModel,
    planAgentModel,
    setPlanAgentModel,
    planReasoningEffort,
    setPlanReasoningEffort,
    selectedResolution,
    setSelectedResolution,
    templateA4K,
    setTemplateA4K,
    handleGenerateSceneImage,
    handleGenerateTemplatePoster,
    handleGenerateFabricPoster,
    handleEditFabricPoster,
    handleSwapTemplateDetails,
    handleGenerateTextilePoster,
    handleEditTextilePoster,
    handleAddProductNode,
    handleApproveSceneImage,
    handleRejectSceneImage,

    // C3B Batch Queue Hooks
    batchState,
    queueItems,
    showBatchConfirmModal,
    setShowBatchConfirmModal,
    batchConfirmInfo,
    batchWithText,
    setBatchWithText,
    handleTriggerBatchMissingModal,
    handleStartBatchGeneration,
    handlePauseBatch,
    handleResumeBatch,
    handleCancelBatch,
    handleRetryFailedBatch,
    handleAutoLayoutNodes,
    handleGrid3x3Layout,
    handleSeamlessLayout,

    // C4-Edit Selection & Node Manipulation Hooks
    selectAllNodes,
    clearSelection,
    deleteSelectedNodes,
    undoCanvasDelete,
    redoCanvasDelete,
    undoToast,
    dismissUndoToast,
    groupNodesIntoFrame,
    duplicateSelectedNodes,
    addCustomNode,

    // C4A-1 Persistence & Versioning Hooks
    saveStatus,
    lastSavedAt,
    currentRevisionNumber,
    showSaveVersionModal,
    setShowSaveVersionModal,
    showHistoryModal,
    setShowHistoryModal,
    handleSaveDraftNow,
    handleSaveVersion,
    handleRestoreRevision,
    exportCanvasJson,
    importCanvasJson,
    restoreNodeWorkflow,
    clearCanvasWorkspace,
    canvasId,

    // C4B-1 DNA Version & Linkage Hooks
    dnaCode,
    productDnaVersionCode,
    productDnaVersionId,
    dnaVersions,
    onSelectDnaVersion,
    onSelectSceneIndex,

    // G0-1 Agent Conversation Hooks
    currentConversation,
    conversationsList,
    isStreaming,
    streamError,
    handleSendMessageStream,
    addAgentMessage,
    postVideoResultToChat,
    uploadChatImage,
    updateAgentMessage,
    markNextTaskRetry,
    isOpenInOtherTab,
    handleStopGenerating,
    handleRetryMessage,
    handleCreateNewConversation,
    handleSelectConversation,
    handleDeleteConversations,
    handleChangeConversationModel,
    activeProject,
    planTargetAudience,
    setPlanTargetAudience,
    planScreenCount,
    planProductLabel,
    planProductNodeId,
    setPlanProductNodeId,
    setPlanScreenCount,
    planAspectRatio,
    setPlanAspectRatio,
    styleRefImages,
    setStyleRefImages,
    refDocName,
    setRefDocName,
    refDocText,
    setRefDocText,
    planEnableSearch,
    setPlanEnableSearch,
    planSearchKeywords,
    setPlanSearchKeywords,
    marketSearchLoading,
    marketSearchResult,
    setMarketSearchResult,
    handleSearchMarketReference
  } = useCreativeCanvasWorkspace(workspaceId, {
    onOpenPosterStudio: (idx) => handleOpenPosterStudioRef.current(idx)
  });

  React.useEffect(() => {
    // /creative-canvas/new 这个路由没有 :workspaceId 参数（workspaceId 为 undefined），也要跳到项目地址；
    // 否则画布从 canvas_latest 加载、却按项目 id 保存，刷新后读到的是旧画布
    const onPlaceholderRoute = !workspaceId || workspaceId === 'new' || workspaceId === 'latest';
    const isRealProject = activeProject?.id && !['new', 'latest', 'default_project'].includes(activeProject.id);
    if (onPlaceholderRoute && isRealProject) {
      navigate(`/creative-canvas/${activeProject.id}`, { replace: true });
    }
  }, [workspaceId, activeProject?.id, navigate]);

  // GPT Image 2 Preview Modal state & handlers
  const [showGptPreviewModal, setShowGptPreviewModal] = React.useState(false);
  const [gptPreviewParams, setGptPreviewParams] = React.useState<{
    screenIndex: number;
    reviewFeedback?: string;
    overrideModel?: string;
    overrideResolution?: '1K' | '2K' | '4K';
    withText?: boolean;
    screenTitle?: string;
    promptSuggestion?: string;
  }>({
    screenIndex: 1
  });

  const effectiveUploadedImageUrl = React.useMemo(() => {
    if (uploadedBase64) return uploadedBase64;
    const imgNode = nodes.find(
      n => n.id === 'img-node-1' || n.type === 'productImageNode' || n.type === 'productImage'
    );
    return (imgNode?.data?.imageUrl as string) || null;
  }, [uploadedBase64, nodes]);

  const handleTriggerGenerateSceneImage = React.useCallback(
    (
      screenIndex: number,
      reviewFeedback?: string,
      overrideModel?: string,
      overrideResolution?: '1K' | '2K' | '4K',
      withText?: boolean
    ) => {
      const modelToUse = overrideModel || selectedModel || 'gemini-3.1-flash-image';
      if (modelToUse.includes('gpt-image')) {
        const screen = agentRun?.plan?.screens?.find(s => s.screenIndex === screenIndex);
        const sceneNode = nodes.find(
          n => n.id === `scene-plan-node-${screenIndex}` || n.data?.screenIndex === screenIndex
        );
        setGptPreviewParams({
          screenIndex,
          reviewFeedback,
          overrideModel,
          overrideResolution,
          withText,
          screenTitle: screen?.screenTitle || (sceneNode?.data?.screenTitle as string) || `第 ${screenIndex} 屏`,
          promptSuggestion:
            screen?.promptSuggestion ||
            (sceneNode?.data?.promptSuggestion as string) ||
            (sceneNode?.data?.prompt as string) ||
            ''
        });
        setShowGptPreviewModal(true);
      } else {
        handleGenerateSceneImage(screenIndex, reviewFeedback, overrideModel, overrideResolution, withText);
      }
    },
    [selectedModel, agentRun, nodes, handleGenerateSceneImage]
  );

  const handleOpenGptPreviewManual = React.useCallback(() => {
    const idx = selectedSceneIndex || 1;
    const screen = agentRun?.plan?.screens?.find(s => s.screenIndex === idx);
    const sceneNode = nodes.find(
      n => n.id === `scene-plan-node-${idx}` || n.data?.screenIndex === idx
    );
    setGptPreviewParams({
      screenIndex: idx,
      screenTitle: screen?.screenTitle || (sceneNode?.data?.screenTitle as string) || `第 ${idx} 屏`,
      promptSuggestion:
        screen?.promptSuggestion ||
        (sceneNode?.data?.promptSuggestion as string) ||
        (sceneNode?.data?.prompt as string) ||
        ''
    });
    setShowGptPreviewModal(true);
  }, [selectedSceneIndex, agentRun, nodes]);

  const handleConfirmGptPreview = React.useCallback(() => {
    setShowGptPreviewModal(false);
    if (gptPreviewParams.screenIndex) {
      handleGenerateSceneImage(
        gptPreviewParams.screenIndex,
        gptPreviewParams.reviewFeedback,
        gptPreviewParams.overrideModel,
        gptPreviewParams.overrideResolution,
        gptPreviewParams.withText
      );
    }
  }, [gptPreviewParams, handleGenerateSceneImage]);

  const handleCreateNewCanvas = () => {
    setShowNewCanvasModal(true);
  };

  const handleConfirmNewCanvas = async () => {
    const newId = await clearCanvasWorkspace();
    if (newId) {
      navigate(`/creative-canvas/${newId}`);
    }
  };

  // Video Generation Panel & Workflow Integration
  const [isVideoPanelOpen, setIsVideoPanelOpen] = React.useState(false);
  const [videoSelectedNode, setVideoSelectedNode] = React.useState<{
    id: string;
    type: string;
    title: string;
    imageUrl?: string;
    posterImageUrl?: string;
    posterDetails?: Array<{ title: string; desc?: string }>;
    assetVersionId?: string | null;
  } | null>(null);

  // Agent G 对话中商定的视频创意：确认 open_video 计划后带入视频面板（nonce 保证同样内容也能再次填入）
  const [videoBriefRequest, setVideoBriefRequest] = React.useState<{
    videoBrief?: string;
    focusPoints?: string[];
    videoMode?: 'product_showcase' | 'generate_video';
    videoStyle?: 'smart_mix' | 'single_take' | 'outline';
    videoShots?: { title: string; durationSeconds: number; camera?: string; content: string }[];
    videoRatio?: string;
    referenceImageUrl?: string;
    chat?: boolean;
    nonce: number;
  } | null>(null);
  // 在对话里完成视频分镜：视频面板挂在后台不展开，方案回传到对话确认
  const [chatVideoActive, setChatVideoActive] = React.useState(false);
  React.useEffect(() => {
    const open = () => setIsVideoPanelOpen(true);
    window.addEventListener('video:open-panel', open);
    return () => window.removeEventListener('video:open-panel', open);
  }, []);

  /**
   * 从画布节点提取视频创作所需的「场景主图 + 海报底栏细节信息」：
   * - imageUrl 优先取纯净无排版无细节栏的 heroImageUrl（作为视频生成首帧）
   * - posterImageUrl 保留合成海报原图、posterDetails 提取底栏结构化细节标题与工艺说明（供扩写与导演读取分析细节并转化为运镜）
   */
  const extractNodeVideoSource = React.useCallback((node: any) => {
    const d = (node?.data || {}) as any;
    const rawPosterUrl = d.imageUrl || d.originalImageUrl || d.previewUrl || d.rendered_image_url || '';
    const heroUrl =
      (d.heroImageUrl && !d.editedFrom ? String(d.heroImageUrl) : '') ||
      (d.templatePoster?.heroImageUrl && !d.editedFrom ? String(d.templatePoster.heroImageUrl) : '') ||
      rawPosterUrl;
    const isPoster = Boolean(d.templatePoster || d.heroImageUrl);
    const rawDetails: any[] = Array.isArray(d.templatePoster?.concept?.details) ? d.templatePoster.concept.details : [];
    const posterDetails = rawDetails
      .filter(item => item && typeof item.title === 'string' && item.title.trim())
      .map(item => ({
        title: String(item.title).trim(),
        ...(typeof item.desc === 'string' && item.desc.trim() ? { desc: String(item.desc).trim() } : {})
      }));
    return {
      id: node.id,
      type: node.type || 'productImageNode',
      title: d.title || d.label || d.screenTitle || node.id,
      imageUrl: heroUrl,
      posterImageUrl: isPoster && rawPosterUrl ? String(rawPosterUrl) : undefined,
      posterDetails: posterDetails.length > 0 ? posterDetails : undefined,
      assetVersionId: d.assetVersionId || d.asset_version_id || null
    };
  }, []);

  const handleOpenVideoPanel = React.useCallback((targetNode?: any, silent = false) => {
    let nodeToUse = targetNode;
    if (!nodeToUse && selectedNodeId) {
      nodeToUse = nodes.find(n => n.id === selectedNodeId);
    }
    if (!nodeToUse) {
      // Find the first available image node
      nodeToUse = nodes.find(n =>
        n.type === 'productImageNode' ||
        n.type === 'generatedImageNode' ||
        (n.data as any)?.imageUrl
      );
    }

    if (nodeToUse) {
      setVideoSelectedNode(extractNodeVideoSource(nodeToUse));
    } else {
      setVideoSelectedNode(null);
    }
    if (silent) setChatVideoActive(true);
    else setIsVideoPanelOpen(true);
  }, [selectedNodeId, nodes, extractNodeVideoSource]);

  // 视频面板打开期间，用户在画布上切换选中其他海报/图片节点时同步更新场景主图与底栏细节
  React.useEffect(() => {
    if (!isVideoPanelOpen || !selectedNodeId) return;
    const node = nodes.find(n => n.id === selectedNodeId);
    if (!node) return;
    const next = extractNodeVideoSource(node);
    if (!next.imageUrl) return;
    setVideoSelectedNode(prev =>
      prev?.id === next.id && prev?.imageUrl === next.imageUrl && prev?.posterImageUrl === next.posterImageUrl
        ? prev
        : next
    );
  }, [isVideoPanelOpen, selectedNodeId, nodes, extractNodeVideoSource]);

  const handlePlanCreated = React.useCallback((plan: any, sourceNodeId: string) => {
    const sourceNode = nodes.find(n => n.id === sourceNodeId);
    const posX = (sourceNode?.position?.x ?? 200) + 380;
    const posY = sourceNode?.position?.y ?? 200;

    const creationNodeId = `node-video-plan-${Date.now()}`;
    const newPlanNode: any = {
      id: creationNodeId,
      type: 'videoCreationNode',
      position: { x: posX, y: posY },
      data: {
        title: '产品展示分镜方案',
        plan,
        sourceNodeId,
        sourceImageUrl: (sourceNode?.data as any)?.imageUrl || ''
      }
    };

    const newEdge: any = {
      id: `edge-${sourceNodeId}-${creationNodeId}`,
      source: sourceNodeId,
      target: creationNodeId,
      animated: true,
      style: { stroke: '#10B981', strokeWidth: 2 }
    };

    onNodesChange([{ type: 'add', item: newPlanNode }]);
    onEdgesChange([{ type: 'add', item: newEdge }]);
  }, [nodes, onNodesChange, onEdgesChange]);

  const handleJobSubmitted = React.useCallback((job: any, sourceNodeId: string) => {
    const genNodeId = `node-video-gen-${job.id}`;
    // 同一任务（幂等复用）只落一个节点
    if (nodes.some(n => n.id === genNodeId)) return;

    const sourceNode = sourceNodeId ? nodes.find(n => n.id === sourceNodeId) : undefined;
    // 无源节点（仅上传参考图提交）时按已有视频任务节点数错开摆放，避免互相重叠
    const orphanOffset = sourceNode ? 0 : nodes.filter(n => n.type === 'videoGenerationNode').length * 260;
    const posX = (sourceNode?.position?.x ?? 200) + 420;
    const posY = (sourceNode?.position?.y ?? 200) + 120 + orphanOffset;

    const newGenNode: any = {
      id: genNodeId,
      type: 'videoGenerationNode',
      position: { x: posX, y: posY },
      data: {
        job
      }
    };

    const newEdge: any = {
      id: `edge-${sourceNodeId}-${genNodeId}`,
      source: sourceNodeId,
      target: genNodeId,
      animated: true,
      style: { stroke: '#6366F1', strokeWidth: 2 }
    };

    onNodesChange([{ type: 'add', item: newGenNode }]);
    if (sourceNode) {
      onEdgesChange([{ type: 'add', item: newEdge }]);
    }
  }, [nodes, onNodesChange, onEdgesChange]);

  const effectiveCanvasId = canvasId || workspaceId || 'canvas-default';


  const rawNodesRef = React.useRef<any[]>(rawNodes);
  rawNodesRef.current = rawNodes;

  const handleJobSubmittedRef = React.useRef(handleJobSubmitted);
  handleJobSubmittedRef.current = handleJobSubmitted;

  // 模板 A 海报 → 15 秒成片：主场景原图 + 细节格裁切作为多参考图，一次生成（sd-2.5）。
  // 进度与错误写在海报节点的 data.posterFilm 上；任务提交后在海报旁落视频任务节点，后续进度走视频任务同步。
  const handleGeneratePosterFilm = React.useCallback(async (nodeId: string) => {
    const node = rawNodesRef.current.find((n: any) => n.id === nodeId);
    const tp = node?.data?.templatePoster;
    const heroImageUrl = node?.data?.heroImageUrl as string | undefined;
    const setFilm = (posterFilm: any) =>
      setNodes(prev => prev.map(n => (n.id === nodeId ? { ...n, data: { ...n.data, posterFilm } } : n)));
    if (!tp || tp.template !== 'A' || !heroImageUrl) {
      setFilm({ status: 'error', message: '这张海报没有保存主场景原图，无法生成成片，请重新生成海报后再试' });
      return;
    }
    setFilm({ status: 'preparing', startedAt: Date.now() });
    try {
      const conceptDetails: any[] = Array.isArray(tp.concept?.details) ? tp.concept.details : [];
      const details = (Array.isArray(tp.details) ? tp.details : [])
        .map((d: any, i: number) => ({ box: d?.box, title: conceptDetails[i]?.title || '' }))
        .filter((d: any) => d.box);
      const prepRes = await fetch('/api/poster-templates/template-a/film-refs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // person 为空 = 海报没有模特，成片里不加人物镜头
        // 改过的海报（局部重绘 / 改画面 / 改字）：heroImageUrl 还是改之前的，带上当前图让服务端重建主场景
        body: JSON.stringify({
          heroImageUrl,
          details,
          productName: tp.concept?.name || '',
          person: tp.concept?.person || '',
          ...(node.data?.editedFrom || node.data?.textEditedFrom
            ? { editedPosterUrl: node.data?.imageUrl, titleSide: tp.layout?.titleSide, scrim: tp.layout?.scrim === true }
            : {})
        })
      });
      const prep = await prepRes.json().catch(() => ({}));
      if (!prepRes.ok || !prep?.success) throw new Error(prep?.error?.message || `参考图准备失败 (${prepRes.status})`);

      const { job } = await VideoGenerationService.submitGeneration({
        canvasId: effectiveCanvasId,
        sourceNodeId: nodeId,
        mode: 'product_showcase',
        modelKey: prep.modelKey,
        settings: prep.settings,
        prompt: prep.prompt,
        referenceImageUrls: prep.referenceImageUrls,
        referenceMode: 'multi_reference'
      });
      handleJobSubmittedRef.current(job, nodeId);
      setFilm({ status: 'submitted', jobId: job.id });
    } catch (err: any) {
      setFilm({ status: 'error', message: err?.message || '成片提交失败' });
    }
  }, [effectiveCanvasId, setNodes]);
  const generatePosterFilmRef = React.useRef(handleGeneratePosterFilm);
  generatePosterFilmRef.current = handleGeneratePosterFilm;
  // 对话里确认“海报生成成片”（poster_film）后由 AgentPanel 派发，和海报节点上的按钮走同一套提交
  React.useEffect(() => {
    const onPosterFilm = (e: Event) => {
      const nodeId = (e as CustomEvent).detail?.nodeId;
      if (typeof nodeId === 'string' && nodeId) void generatePosterFilmRef.current(nodeId);
    };
    window.addEventListener('canvas:poster-film', onPosterFilm);
    return () => window.removeEventListener('canvas:poster-film', onPosterFilm);
  }, []);
  const markCanvasDirtyRef = React.useRef(markCanvasDirty);
  markCanvasDirtyRef.current = markCanvasDirty;
  const postVideoResultToChatRef = React.useRef(postVideoResultToChat);
  postVideoResultToChatRef.current = postVideoResultToChat;
  // 本次会话里已回传到对话的视频任务（只回传在页面上从生成中变为完成的任务，刷新加载的历史成片不重复发）
  const announcedVideoJobsRef = React.useRef<Set<string>>(new Set());

  // Dual-track real-time synchronization of video generation jobs to canvas nodes (SSE + Active Polling)
  React.useEffect(() => {
    if (!effectiveCanvasId) return;

    // Helper: update or inject video job state into canvas nodes
    const applyJobUpdate = (updatedJob: any) => {
      setNodes((currentNodes: any[]) => {
        const targetIndex = currentNodes.findIndex(
          n => n.id === `node-video-gen-${updatedJob.id}` || n.data?.job?.id === updatedJob.id
        );
        if (targetIndex === -1) return currentNodes;

        const existingNode = currentNodes[targetIndex];
        const effectiveUrl = updatedJob.videoUrl || (updatedJob as any).supabaseVideoUrl || (updatedJob as any).playbackUrl || '';
        const prevJob = existingNode.data?.job || {};
        const needsResultNode = updatedJob.status === 'ready' || !!effectiveUrl;
        const hasResultNode = currentNodes.some(n => n.id === `node-video-res-${updatedJob.id}`);
        // 轮询拿到的任务与节点上已有状态一致时不产生新对象，避免无谓重渲染与自动保存比对
        const unchanged =
          prevJob.status === updatedJob.status &&
          prevJob.progressPercent === updatedJob.progressPercent &&
          prevJob.updatedAt === updatedJob.updatedAt &&
          prevJob.assetVersionId === updatedJob.assetVersionId &&
          (prevJob.videoUrl || '') === (effectiveUrl || prevJob.videoUrl || '') &&
          (!needsResultNode || hasResultNode);
        if (unchanged) return currentNodes;

        const next = [...currentNodes];

        next[targetIndex] = {
          ...existingNode,
          data: {
            ...existingNode.data,
            job: {
              ...(existingNode.data?.job || {}),
              ...updatedJob,
              videoUrl: effectiveUrl || existingNode.data?.job?.videoUrl
            }
          }
        };

        // When ready or when direct videoUrl exists, ensure videoResultNode is present and linked
        if (updatedJob.status === 'ready' || effectiveUrl) {
          const resultNodeId = `node-video-res-${updatedJob.id}`;
          const existingResIndex = next.findIndex(n => n.id === resultNodeId);
          if (existingResIndex >= 0) {
            // Update existing result node data with latest direct video URL
            next[existingResIndex] = {
              ...next[existingResIndex],
              data: {
                ...next[existingResIndex].data,
                videoUrl: effectiveUrl || next[existingResIndex].data?.videoUrl,
                assetVersionId: updatedJob.assetVersionId || updatedJob.id,
                posterUrl: updatedJob.posterUrl || next[existingResIndex].data?.posterUrl
              }
            };
          } else {
            const posX = (existingNode.position?.x ?? 400) + 360;
            const posY = existingNode.position?.y ?? 200;
            const resultNode: any = {
              id: resultNodeId,
              type: 'videoResultNode',
              position: { x: posX, y: posY },
              data: {
                title: `${updatedJob.shotId || '镜头'} 成果`,
                assetVersionId: updatedJob.assetVersionId || updatedJob.id,
                posterUrl: updatedJob.posterUrl,
                videoUrl: effectiveUrl,
                job: updatedJob,
                modelKey: updatedJob.modelKey
              }
            };
            next.push(resultNode);
          }
        }

        return next;
      });

      // 连线在 setNodes 的 updater 之外追加（updater 需保持纯函数），按 id 幂等
      const effectiveUrl = updatedJob.videoUrl || updatedJob.supabaseVideoUrl || updatedJob.playbackUrl || '';
      if (updatedJob.status !== 'ready' && !effectiveUrl) return;
      const genNode = rawNodesRef.current.find(
        (n: any) => n.id === `node-video-gen-${updatedJob.id}` || n.data?.job?.id === updatedJob.id
      );
      if (!genNode) return;
      // 成果节点是直接 setNodes 写入的，标记改动让自动保存把它存下来
      markCanvasDirtyRef.current();
      const prevStatus = genNode.data?.job?.status;
      if (
        updatedJob.status === 'ready' && effectiveUrl &&
        prevStatus && prevStatus !== 'ready' &&
        !announcedVideoJobsRef.current.has(updatedJob.id)
      ) {
        announcedVideoJobsRef.current.add(updatedJob.id);
        postVideoResultToChatRef.current({
          jobId: updatedJob.id,
          videoUrl: effectiveUrl,
          title: genNode.data?.title || updatedJob.shotId || '视频',
          posterUrl: updatedJob.posterUrl,
          modelKey: updatedJob.modelKey,
          durationSeconds: updatedJob.videoSettings?.durationSeconds,
          resolution: updatedJob.videoSettings?.resolution,
          nodeId: `node-video-res-${updatedJob.id}`
        });
      }
      const resultNodeId = `node-video-res-${updatedJob.id}`;
      const resultEdgeId = `edge-${genNode.id}-${resultNodeId}`;
      setEdges((currentEdges: any[]) =>
        currentEdges.some(e => e.id === resultEdgeId)
          ? currentEdges
          : [...currentEdges, {
              id: resultEdgeId,
              source: genNode.id,
              target: resultNodeId,
              style: { stroke: '#10B981', strokeWidth: 2 }
            }]
      );
    };

    // 首次同步 + 轮询（不挂 SSE 长连接，Cloud Run 按请求计费时长连接整段计费）：
    // 有进行中任务 3 秒，空闲 60 秒，页面在后台 / 用户闲置不拉；提交新任务时立即拉
    const stopPoll = startVisibilityPoll(async () => {
      let hasActiveJob = false;
      try {
        const jobs = await VideoGenerationService.fetchCanvasJobs(effectiveCanvasId);
        if (jobs && jobs.length > 0) {
          for (const j of jobs) {
            applyJobUpdate(j);
          }
          hasActiveJob = jobs.some(j => ACTIVE_VIDEO_JOB_STATUSES.has(j.status));
        }
      } catch (e) {
        // quiet fallback
      }
      // 有进行中任务时用户闲置也继续拉，等结果；空闲画布闲置 2 分钟后停
      return { delay: VideoGenerationService.nextJobsPollDelay(hasActiveJob), evenIfIdle: hasActiveJob };
    });

    const offJobsChanged = VideoGenerationService.onJobsChanged(() => stopPoll.poke());

    return () => {
      offJobsChanged();
      stopPoll();
    };
  }, [effectiveCanvasId, setNodes, setEdges]);

  // 回调通过 ref 读取最新的生成函数与模型设置，使增强后的节点只在节点本身变化时才重建
  const triggerGenerateRef = React.useRef(handleTriggerGenerateSceneImage);
  triggerGenerateRef.current = handleTriggerGenerateSceneImage;
  const generationSettingsRef = React.useRef({ selectedModel, selectedResolution });
  generationSettingsRef.current = { selectedModel, selectedResolution };

  const augmentNode = React.useCallback((node: any) => {
    if (node.type === 'videoGenerationNode') {
      return {
        ...node,
        data: {
          ...node.data,
          onCancel: async (jobId: string) => {
            try {
              await VideoGenerationService.cancelJob(jobId);
            } catch (e) {
              console.error('Cancel job failed:', e);
            }
          },
          onRetryTransfer: async (jobId: string) => {
            try {
              await VideoGenerationService.retryTransfer(jobId);
            } catch (e) {
              console.error('Retry transfer failed:', e);
            }
          }
        }
      };
    }
    if (node.type === 'generatedImageNode' || node.type === 'generatedImage' || node.id.startsWith('gen-img-node-')) {
      const sceneIdx = Number(node.data?.sceneIndex) || 1;
      const sceneKey = `scene-${String(sceneIdx).padStart(2, '0')}`;
      return {
        ...node,
        data: {
          canvasId: effectiveCanvasId,
          projectId: effectiveCanvasId,
          workspaceId: workspaceId || 'default_workspace',
          productDnaVersionId: productDnaVersionId || undefined,
          copySkuId: `copy_sku_${effectiveCanvasId}_${sceneKey}`,
          screenId: `screen-${String(sceneIdx).padStart(2, '0')}`,
          screenRole: sceneIdx === 1 ? 'PRODUCT_HERO' : 'LIFESTYLE_SCENE',
          ...node.data,
          onUpdate: (updated: any) => {
            setNodes(prev => prev.map(n => n.id === node.id ? { ...n, data: { ...n.data, ...updated } } : n));
          },
          // 模板海报（A/B/C）不是企划屏出图结果，不能挂“按屏出纯净底图/带字海报”的回调，否则点再次生成会变成出纯净底图
          ...(node.data?.templatePoster?.template === 'A' && node.data?.heroImageUrl
            ? { onGenerateFilm: () => generatePosterFilmRef.current(node.id) }
            : {}),
          ...(node.data?.templatePoster
            ? {}
            : {
                onGeneratePoster: () => triggerGenerateRef.current(sceneIdx, undefined, generationSettingsRef.current.selectedModel, generationSettingsRef.current.selectedResolution, true),
                onRegenerate: () => triggerGenerateRef.current(sceneIdx, undefined, generationSettingsRef.current.selectedModel, generationSettingsRef.current.selectedResolution, false)
              }),
          onOpenAssetVersions: () => {
            const idx = node.data?.sceneIndex || 1;
            const key = `scene-${String(idx).padStart(2, '0')}`;
            setAssetModalTarget({
              nodeId: node.id,
              sceneKey: key,
              imageUrl: (node.data?.imageUrl as string) || ''
            });
            setShowAssetModal(true);
          }
        }
      };
    }
    if (node.type === 'scenePlanNode' || node.id.startsWith('scene-plan-node-')) {
      const sceneIdx = Number(node.data?.screenIndex || node.data?.sceneIndex) || 1;
      return {
        ...node,
        data: {
          ...node.data,
          onUpdate: (updated: any) => {
            setNodes(prev => prev.map(n => n.id === node.id ? { ...n, data: { ...n.data, ...updated } } : n));
          },
          onGenerateImage: () => triggerGenerateRef.current(sceneIdx, undefined, generationSettingsRef.current.selectedModel, generationSettingsRef.current.selectedResolution, false),
          onGeneratePoster: () => triggerGenerateRef.current(sceneIdx, undefined, generationSettingsRef.current.selectedModel, generationSettingsRef.current.selectedResolution, true),
        }
      };
    }
    return node;
  }, [effectiveCanvasId, workspaceId, productDnaVersionId, setNodes]);

  // 按节点引用缓存：拖拽时未变化的节点保持同一对象，memo 化的节点组件不会重渲染
  const augmentedNodeCache = React.useMemo(() => new WeakMap<object, any>(), [augmentNode]);
  const augmentedNodes = React.useMemo(() => {
    return nodes.map(node => {
      let augmented = augmentedNodeCache.get(node);
      if (!augmented) {
        augmented = augmentNode(node);
        augmentedNodeCache.set(node, augmented);
      }
      return augmented;
    });
  }, [nodes, augmentNode, augmentedNodeCache]);

  const productionImagesMap = React.useMemo(() => {
    const map: Record<string, {
      imageUrl: string;
      width: number;
      height: number;
      aspectRatio?: string;
      assetVersionId?: string;
      subjectBounds?: any;
    }> = {};

    nodes.forEach(node => {
      if (node.type === 'generatedImage' || node.type === 'generatedImageNode' || node.id.startsWith('gen-img-node-')) {
        const d = node.data as any;
        if (d) {
          const sIdx = Number(d.sceneIndex) || 1;
          const sceneKey = `scene-${String(sIdx).padStart(2, '0')}`;
          const dims = typeof d.dimensions === 'string' ? d.dimensions.split('x') : [];
          const w = d.sourceWidth || (dims.length === 2 ? parseInt(dims[0], 10) : 1920);
          const h = d.sourceHeight || (dims.length === 2 ? parseInt(dims[1], 10) : 1080);
          map[sceneKey] = {
            imageUrl: d.imageUrl || '',
            width: w,
            height: h,
            aspectRatio: d.sourceAspectRatio || d.aspectRatio,
            assetVersionId: d.assetVersionId,
            subjectBounds: d.subjectBounds || null
          };
        }
      }
    });
    return map;
  }, [nodes]);

  const handleOpenPosterStudio = React.useCallback((targetScreenIndex?: number) => {
    const defaultScreens = createDefaultNinePlan({
      productName: activeDna?.subcategory || activeDna?.category || 'MANWAH 智能家居',
      category: activeDna?.category,
      materials: Array.isArray(activeDna?.materials) ? activeDna.materials : undefined
    });
    const plannedScreens = agentRun?.plan?.screens || [];
    
    // Use actual generated screens if available, otherwise fallback to default 9 screens
    const baseScreens = plannedScreens.length > 0 ? plannedScreens : defaultScreens;

    const screens = baseScreens.map((baseItem, i) => {
      const fallback = defaultScreens.find(d => d.screenIndex === baseItem.screenIndex) || defaultScreens[i % 9];
      const planned = plannedScreens.length > 0 ? (baseItem as any) : null;
      const sceneKey = `scene-${String(baseItem.screenIndex).padStart(2, '0')}`;
      const asset = productionImagesMap[sceneKey];
      return {
        ...fallback,
        screenIndex: baseItem.screenIndex,
        screenTitle: planned?.screenTitle || fallback.screenTitle,
        headline: planned?.coreSellingPoint || fallback.headline,
        prompt: planned?.promptSuggestion || fallback.prompt,
        sourceImageUrl: asset?.imageUrl || fallback.sourceImageUrl,
        sourceAssetVersionId: asset?.assetVersionId,
        sourceWidth: asset?.width || fallback.sourceWidth,
        sourceHeight: asset?.height || fallback.sourceHeight,
        sourceAspectRatio:
          asset?.width && asset?.height ? asset.width / asset.height : fallback.sourceAspectRatio,
        status: asset?.imageUrl ? ('review' as const) : fallback.status
      };
    });

    navigate(`/poster-studio/${effectiveCanvasId}`, {
      state: {
        posterStudioHandoff: {
          schemaVersion: 'poster-studio-handoff/v1',
          canvasId: effectiveCanvasId,
          initialScreenIndex: typeof targetScreenIndex === 'number' ? targetScreenIndex : 1,
          screens
        }
      }
    });
  }, [activeDna, agentRun, effectiveCanvasId, navigate, productionImagesMap]);

  React.useEffect(() => {
    handleOpenPosterStudioRef.current = handleOpenPosterStudio;
  }, [handleOpenPosterStudio]);

  React.useEffect(() => {
    const handleCustomRestore = (e: any) => {
      if (e.detail) {
        restoreNodeWorkflow(e.detail);
        alert(`已成功复现节点工作流参数！\n模型：${e.detail.model || 'Gemini 3 Pro'}\n分辨率：${e.detail.dimensions || '1024x1365'}\n画面比例：${e.detail.aspectRatio || '3:4'}`);
      }
    };
    window.addEventListener('restore_node_workflow', handleCustomRestore);
    return () => {
      window.removeEventListener('restore_node_workflow', handleCustomRestore);
    };
  }, [restoreNodeWorkflow]);

  // 手机端只显示全屏对话，画布数据和自动保存照常在后台运行
  const isMobileView = useIsMobileView();
  const mobileViewport = useVisualViewport(isMobileView);
  // 手机上看不到画布节点：把产品节点（含节点自带的回调）交给“当前产品”条
  const mobileProducts = React.useMemo<MobileProduct[]>(() => {
    if (!isMobileView) return [];
    return augmentedNodes
      .filter((n: any) => n.id === 'img-node-1' || n.type === 'productImageNode' || n.type === 'productImage')
      .map((n: any) => ({ id: n.id, isMain: isMainProductNodeId(n.id), data: n.data }))
      .sort((a, b) => Number(b.isMain) - Number(a.isMain));
  }, [isMobileView, augmentedNodes]);
  const handleMobileAddProduct = React.useCallback((file: File) => {
    const main = mobileProducts.find(p => p.isMain);
    // 还没有主产品图：这张做主产品（提取 DNA）；已有就加为新产品节点
    if (!main?.data?.imageUrl) handleUploadFile(file);
    else handleAddProductNode(file);
  }, [mobileProducts, handleUploadFile, handleAddProductNode]);

  const handleExportJson = React.useCallback(async () => {
    try {
      if (exportCanvasJson) {
        await exportCanvasJson();
        return;
      }
    } catch (e) {
      console.warn('Frontend exportCanvasJson failed, fallbacking to server API export...', e);
    }
    const cid = canvasId || workspaceId || 'default-canvas';
    const url = `/api/canvases/${cid}/export-json`;
    const fileName = `canvas_${cid}_backup.json`;
    await downloadFileWithFallback([url], fileName);
  }, [exportCanvasJson, canvasId, workspaceId]);

  const handleImportJson = React.useCallback(async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importCanvasJson(parsed);
      alert(`成功导入工作流 JSON，已载入 ${res.count} 个节点！`);
    } catch (e: any) {
      alert(`导入 JSON 失败: ${e?.message || '文件格式错误'}`);
    }
  }, [importCanvasJson]);

  return (
    <div
      className="w-screen h-screen h-[100dvh] flex flex-col bg-[#FAF8F5] overflow-hidden fixed inset-0 z-50"
      // 手机端按可见区域定高：键盘弹出、浏览器底部工具栏出现时，输入框和发送键跟着上移，不被盖住
      style={mobileViewport ? { top: mobileViewport.top, bottom: 'auto', height: mobileViewport.height } : undefined}
    >
      <ImageLightboxHost />
      {isMobileView ? (
        <MobileChatHeader
          workspaceName={workspaceId ? `企划空间 #${workspaceId}` : '新建立体视觉企划案'}
          saveStatus={saveStatus}
          isOpenInOtherTab={isOpenInOtherTab}
          onSaveDraftNow={handleSaveDraftNow}
        />
      ) : (
      <WorkflowHeader
        workspaceName={workspaceId ? `企划空间 #${workspaceId}` : '新建立体视觉企划案'}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        currentRevisionNumber={currentRevisionNumber}
        dnaCode={dnaCode}
        productDnaVersionCode={productDnaVersionCode}
        productDnaVersionId={productDnaVersionId}
        onSaveDraftNow={handleSaveDraftNow}
        onViewDnaVersion={() => setShowFullDnaDrawer(true)}
        onOpenSaveModal={() => setShowSaveVersionModal(true)}
        onOpenHistoryModal={() => setShowHistoryModal(true)}
        onOpenStorageManager={() => setShowStorageModal(true)}
        onOpenLayoutEditor={handleOpenPosterStudio}
        isVideoPanelOpen={isVideoPanelOpen}
        isOpenInOtherTab={isOpenInOtherTab}
        onOpenVideoPanel={() => (isVideoPanelOpen ? setIsVideoPanelOpen(false) : handleOpenVideoPanel())}
        onNewCanvas={handleCreateNewCanvas}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
      />
      )}
      {/* 键盘弹出时可见区域很矮，先收起产品条（弹层不关，正在填的文案不丢），把位置让给对话和输入框 */}
      {isMobileView && (
        <MobileProductBar
          products={mobileProducts}
          onAddProduct={handleMobileAddProduct}
          hideBar={Boolean(mobileViewport && mobileViewport.height < 520)}
        />
      )}
      <div className={`flex-1 flex w-full overflow-hidden relative ${isMobileView ? 'min-h-0' : 'h-[calc(100dvh-3.5rem)]'}`}>
        <ReactFlowProvider>
          {!isMobileView && (
          <div className="flex-1 relative h-full overflow-hidden">
            <CanvasWorkspace
              workspaceId={workspaceId}
              nodes={augmentedNodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={handleNodeClick}
              selectedNodeId={selectedNodeId}
              onSelectAll={selectAllNodes}
              onClearSelection={clearSelection}
              onDeleteSelected={deleteSelectedNodes}
              onUndo={undoCanvasDelete}
              onRedo={redoCanvasDelete}
              onGroupNodes={() => groupNodesIntoFrame({ lock: true })}
              onDuplicateSelected={duplicateSelectedNodes}
              onAddCustomNode={addCustomNode}
              onUploadFile={handleUploadFile}
              onAutoLayoutNodes={handleAutoLayoutNodes}
              onGrid3x3Layout={handleGrid3x3Layout}
              onSeamlessLayout={handleSeamlessLayout}
              onGenerateSceneImage={handleTriggerGenerateSceneImage}
              onOpenVideoPanel={handleOpenVideoPanel}
              selectedModel={selectedModel}
              setSelectedModel={setSelectedModel}
              selectedResolution={selectedResolution}
              setSelectedResolution={setSelectedResolution}
            />
            {undoToast && <CanvasUndoToast key={undoToast.at} toast={undoToast} onUndo={undoCanvasDelete} onRedo={redoCanvasDelete} onClose={dismissUndoToast} />}
          </div>
          )}
          <AgentPanel
            mobile={isMobileView}
            messages={messages}
            uploadState={uploadState}
            errorMessage={errorMessage}
            activeDna={activeDna}
            dnaCode={dnaCode}
            productDnaVersionCode={productDnaVersionCode}
            productDnaVersionId={productDnaVersionId}
            dnaVersions={dnaVersions}
            onSelectDnaVersion={onSelectDnaVersion}
            showFullDnaDrawer={showFullDnaDrawer}
            setShowFullDnaDrawer={setShowFullDnaDrawer}
            onUploadFile={handleUploadFile}
            onUploadChatImage={uploadChatImage}
            onSendMessage={handleSendMessageStream}
            onPostAgentMessage={addAgentMessage}
            onUpdateAgentMessage={updateAgentMessage}
            onMarkTaskRetry={markNextTaskRetry}
            onOpenVideoPanel={brief => {
              if (brief) setVideoBriefRequest({ ...brief, nonce: Date.now() });
              handleOpenVideoPanel(undefined, Boolean(brief?.chat));
            }}
            onEditImageText={handleEditImageText}
            onEditImage={handleEditImage}
            currentConversation={currentConversation}
            conversationsList={conversationsList}
            isStreaming={isStreaming}
            streamError={streamError}
            onStopGenerating={handleStopGenerating}
            onRetryMessage={handleRetryMessage}
            onCreateNewConversation={handleCreateNewConversation}
            onSelectConversation={handleSelectConversation}
            onDeleteConversations={handleDeleteConversations}
            onChangeConversationModel={handleChangeConversationModel}
            agentRun={agentRun}
            isPlanGenerating={isPlanGenerating}
            planError={planError}
            selectedNodeId={selectedNodeId}
            selectedSceneIndex={selectedSceneIndex}
            onSelectSceneIndex={onSelectSceneIndex}
            onGenerateNineGridPlan={handleGenerateNineGridPlan}
            onReplanSingleScene={handleReplanSingleScene}
            planAgentModel={planAgentModel}
            setPlanAgentModel={setPlanAgentModel}
            planReasoningEffort={planReasoningEffort}
            setPlanReasoningEffort={setPlanReasoningEffort}
            planTargetAudience={planTargetAudience}
            setPlanTargetAudience={setPlanTargetAudience}
            planScreenCount={planScreenCount}
            planProductLabel={planProductLabel}
            planProductNodeId={planProductNodeId}
            onResetPlanProduct={() => setPlanProductNodeId(null)}
            setPlanScreenCount={setPlanScreenCount}
            planAspectRatio={planAspectRatio}
            setPlanAspectRatio={setPlanAspectRatio}
            styleRefImages={styleRefImages}
            setStyleRefImages={setStyleRefImages}
            refDocName={refDocName}
            setRefDocName={setRefDocName}
            refDocText={refDocText}
            setRefDocText={setRefDocText}
            planEnableSearch={planEnableSearch}
            setPlanEnableSearch={setPlanEnableSearch}
            planSearchKeywords={planSearchKeywords}
            setPlanSearchKeywords={setPlanSearchKeywords}
            marketSearchLoading={marketSearchLoading}
            marketSearchResult={marketSearchResult}
            onSearchMarketReference={handleSearchMarketReference}
            onClearMarketSearchResult={() => setMarketSearchResult(null)}
            generatingScenes={generatingScenes}
            nodes={nodes}
            selectedModel={selectedModel}
            setSelectedModel={setSelectedModel}
            selectedResolution={selectedResolution}
            setSelectedResolution={setSelectedResolution}
            onGenerateSceneImage={handleTriggerGenerateSceneImage}
            onOpenPosterStudio={handleOpenPosterStudio}
            onGenerateTemplatePoster={handleGenerateTemplatePoster}
            onGenerateFabricPoster={handleGenerateFabricPoster}
            onEditFabricPoster={handleEditFabricPoster}
            onSwapTemplateDetails={handleSwapTemplateDetails}
            onGenerateTextilePoster={handleGenerateTextilePoster}
            onEditTextilePoster={handleEditTextilePoster}
            onPostVideoResult={postVideoResultToChat}
            templateA4K={templateA4K}
            setTemplateA4K={setTemplateA4K}
            onAddProductImage={handleAddProductNode}
            onPreviewGptImage={handleOpenGptPreviewManual}
            onApproveSceneImage={handleApproveSceneImage}
            onRejectSceneImage={handleRejectSceneImage}

            // C3B Batch Queue Props
            batchState={batchState}
            queueItems={queueItems}
            onTriggerBatchMissingModal={handleTriggerBatchMissingModal}
            onPauseBatch={handlePauseBatch}
            onResumeBatch={handleResumeBatch}
            onCancelBatch={handleCancelBatch}
            onRetryFailedBatch={handleRetryFailedBatch}

            // C4B Copy Workspace Props
            canvasId={canvasId || workspaceId || 'default-canvas'}
            projectId={workspaceId || 'default-project'}
          />
        </ReactFlowProvider>

        {/* C3B Batch Generation Confirmation Modal */}
        <BatchConfirmModal
          isOpen={showBatchConfirmModal}
          onClose={() => setShowBatchConfirmModal(false)}
          onConfirm={handleStartBatchGeneration}
          info={batchConfirmInfo}
          selectedModel={selectedModel}
          setSelectedModel={setSelectedModel}
          selectedResolution={selectedResolution}
          setSelectedResolution={setSelectedResolution}
          withText={batchWithText}
          setWithText={setBatchWithText}
        />

        {/* New Canvas Confirmation Modal */}
        <NewCanvasModal
          isOpen={showNewCanvasModal}
          onClose={() => setShowNewCanvasModal(false)}
          onConfirm={handleConfirmNewCanvas}
        />

        {/* C4A-1 Save Version Snapshot Modal */}
        <SaveVersionModal
          isOpen={showSaveVersionModal}
          onClose={() => setShowSaveVersionModal(false)}
          onSave={handleSaveVersion}
          currentRevisionNumber={currentRevisionNumber}
        />

        {/* C4A-1 Revision History Modal */}
        <VersionHistoryModal
          isOpen={showHistoryModal}
          onClose={() => setShowHistoryModal(false)}
          canvasId={canvasId}
          onRestoreRevision={handleRestoreRevision}
        />

        {/* C4A-2 Scene Asset SKU & Version Modal */}
        <AssetVersionModal
          isOpen={showAssetModal}
          onClose={() => setShowAssetModal(false)}
          canvasId={canvasId}
          projectId="proj_c4a2_default"
          sceneKey={assetModalTarget.sceneKey}
          nodeId={assetModalTarget.nodeId}
          currentImageUrl={assetModalTarget.imageUrl}
          onVersionSwitched={(skuId, versionId, previewUrl, versionCode) => {
            // Update local node state
            const targetIndex = nodes.findIndex(n => n.id === assetModalTarget.nodeId);
            if (targetIndex !== -1) {
              const updated = [...nodes];
              updated[targetIndex] = {
                ...updated[targetIndex],
                data: {
                  ...updated[targetIndex].data,
                  assetSkuId: skuId,
                  assetVersionId: versionId,
                  assetVersionCode: versionCode,
                  imageUrl: previewUrl
                }
              };
            }
          }}
        />

        {/* GPT-Image-2 Uploaded Reference Preview & Confirmation Modal */}
        <GptImagePreviewModal
          isOpen={showGptPreviewModal}
          onClose={() => setShowGptPreviewModal(false)}
          onConfirm={handleConfirmGptPreview}
          uploadedImageUrl={effectiveUploadedImageUrl}
          onUploadNewImage={(b64) => setUploadedBase64(b64)}
          screenIndex={gptPreviewParams.screenIndex}
          screenTitle={gptPreviewParams.screenTitle}
          promptSuggestion={gptPreviewParams.promptSuggestion}
          selectedModel={selectedModel}
          selectedResolution={selectedResolution}
        />

        {/* Video Generation Right Panel (Creative Canvas Video V1) */}
        <VideoCreationPanel
          canvasId={effectiveCanvasId}
          isOpen={isVideoPanelOpen || chatVideoActive}
          hidden={!isVideoPanelOpen}
          onPlanReadyInChat={(plan, error) => {
            if (!plan) {
              addAgentMessage(`导演分镜方案没能生成：${error || '未知错误'}。可以再说一次，或打开视频面板手动调整。`);
              return;
            }
            const shots = plan.shots || [];
            addAgentMessage(`导演分镜方案出来了：${shots.length} 个镜头，约 ${plan.estimatedDurationSeconds || 0} 秒。确认后每个镜头提交为一个视频任务（会消耗视频点数），结果会回到画布和这里。`, {
              planCard: {
                title: '生成全部镜头',
                actionId: 'video_submit_all',
                params: {},
                status: 'pending',
                items: [
                  ...shots.map((s: any, i: number) => ({
                    label: `镜头${i + 1} · ${s.durationSeconds}s`,
                    value: `${s.title || s.shotId}${s.cameraMotion ? `（${s.cameraMotion}）` : ''}：${String(s.composition || s.prompt || '').slice(0, 90)}`
                  })),
                  { label: '导演', value: String(plan.directorModel || '') }
                ].filter(it => it.value)
              }
            });
          }}
          onClose={() => {
            setIsVideoPanelOpen(false);
            setChatVideoActive(false);
          }}
          selectedNode={videoSelectedNode}
          allNodes={nodes}
          onPlanCreated={handlePlanCreated}
          onJobSubmitted={handleJobSubmitted}
          onStitched={film =>
            postVideoResultToChat({
              jobId: `stitch-${Date.now()}`,
              videoUrl: film.videoUrl,
              title: film.title,
              durationSeconds: film.durationSeconds
            })
          }
          incomingBrief={videoBriefRequest}
        />

        {/* Supabase Storage & History Manager Modal */}
        <StorageManagerModal
          isOpen={showStorageModal}
          onClose={() => setShowStorageModal(false)}
          currentCanvasId={canvasId}
          onCanvasDeleted={(deletedId) => {
            if (deletedId === canvasId) {
              handleCreateNewCanvas();
            }
          }}
        />

      </div>
    </div>
  );
}

/** 删除 / 撤销后的提示条：8 秒后自动消失 */
function CanvasUndoToast({ toast, onUndo, onRedo, onClose }: {
  toast: { count: number; kind: 'deleted' | 'restored' };
  onUndo: () => boolean;
  onRedo: () => boolean;
  onClose: () => void;
}) {
  React.useEffect(() => {
    const t = window.setTimeout(onClose, 8000);
    return () => window.clearTimeout(t);
  }, [onClose]);
  const deleted = toast.kind === 'deleted';
  return (
    <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-full bg-stone-900/90 px-4 py-2 text-[13px] text-white shadow-lg">
      <span>{deleted ? `已删除 ${toast.count} 个节点` : `已恢复 ${toast.count} 个节点`}</span>
      <button type="button" onClick={() => (deleted ? onUndo() : onRedo())} className="font-bold text-[#E8C99A] hover:text-white">
        {deleted ? '撤销 (Ctrl+Z)' : '重做'}
      </button>
      <button type="button" aria-label="关闭" onClick={onClose} className="text-stone-400 hover:text-white">×</button>
    </div>
  );
}
