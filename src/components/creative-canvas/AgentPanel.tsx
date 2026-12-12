import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { openImageLightbox } from './ImageLightbox';
import {
  Sparkles,
  Send,
  Upload,
  Bot,
  User,
  CheckCircle,
  Info,
  Loader2,
  AlertCircle,
  X,
  Dna,
  LayoutGrid,
  Film,
  RefreshCw,
  Sliders,
  ChevronRight,
  Image as ImageIcon,
  ThumbsUp,
  ThumbsDown,
  CheckCircle2,
  XCircle,
  Clock,
  Play,
  Pause,
  ImagePlus,
  RotateCcw,
  Layers,
  Eye,
  Type,
  FileText,
  Save,
  Bookmark,
  Trash,
  Globe,
  Search,
  Download,
  ChevronDown,
  ShieldCheck
} from 'lucide-react';
import { PosterTypographyOverlay } from './PosterTypographyOverlay';
import { AgentMessage, GenerationBatch, SceneQueueItem, AgentConversationRecord, AgentActionId, AgentActionOption, AgentActionParams, AgentPlanCard, AgentTaskCard, AgentVideoCard, AgentStitchClip, AgentStitchPicker, LocalAssetItem } from '../../types/creativeCanvas';
import { VideoGenerationService } from '../../services/videoGenerationService';
import { describePlanParams, canvasNodeTitle } from '../../utils/agentActionProtocol';
import { TEXTILE_SECONDARY_EVENT, getPanelSecondaries, withSecondaries } from '../../utils/textilePalette';
import { AGENT_COMPOSE_EVENT, AGENT_RUN_ACTION_EVENT, POSTER_KIND_NAME, posterPromptTags, posterRegenOptions } from '../../utils/posterRegen';
import { AgentMessageCards } from './agent-chat/AgentMessageCards';
import { AgentMessageActions } from './agent-chat/AgentMessageActions';
import { ConversationSwitcher } from './agent-chat/ConversationSwitcher';
import { AgentComposer, MentionableNode } from './agent-chat/AgentComposer';
import { AgentTaskStrip } from './agent-chat/AgentTaskStrip';
import { AgentMarkdown, AgentModelTag } from './agent-chat/AgentMessageContent';
import { ProductVisualDNA, AgentRun } from '../../types';
import { TypographyWorkspacePanel } from './TypographyWorkspacePanel';
import { LocalAssetBridgePanel } from './LocalAssetBridgePanel';
import { localAssetService } from '../../services/localAssetService';
import { canvasImageFileBase, downloadHighResImage } from '../../utils/downloadUtils';
import { downloadPosterImage } from '../../utils/posterExportHelper';

interface AgentPanelProps {
  messages: AgentMessage[];
  uploadState: 'idle' | 'uploading' | 'analyzing' | 'completed' | 'error';
  errorMessage: string | null;
  activeDna: ProductVisualDNA | null;
  showFullDnaDrawer: boolean;
  setShowFullDnaDrawer: (show: boolean) => void;
  onUploadFile: (file: File) => void;
  /** 对话里的图片附件上传，返回存储地址 */
  onUploadChatImage?: (file: File) => Promise<string>;
  onSendMessage: (text: string, options?: { mentionedNodeIds?: string[]; imageUrls?: string[] }) => void;
  /** 由面板插入一条智能体消息（可带卡片），返回消息 id */
  onPostAgentMessage?: (text: string, extras?: Partial<AgentMessage>) => string;
  /** 原地更新消息（卡片状态：已回答 / 已确认 / 已取消） */
  onUpdateAgentMessage?: (id: string, patch: Partial<AgentMessage>) => void;
  /** 接下来创建的任务卡记下这个动作，失败时可一键重试 */
  onMarkTaskRetry?: (retry: { actionId: AgentActionId; params?: AgentActionParams }) => void;
  /** 拼接成片完成后把成片卡片发到对话 */
  onPostVideoResult?: (card: AgentVideoCard) => void;
  /** 打开视频创作面板；带 brief 时把对话中的视频创意填入面板 */
  onOpenVideoPanel?: (brief?: Pick<AgentActionParams, 'videoBrief' | 'focusPoints' | 'videoMode' | 'videoStyle' | 'videoShots' | 'videoRatio' | 'referenceImageUrl'> & { chat?: boolean }) => void;
  /** 修改画布图片中的文字（局部重绘） */
  onEditImageText?: (params: {
    newText?: string;
    oldText?: string;
    nodeId?: string;
    textEdits?: Array<{ oldText?: string; newText: string }>;
  }) => void;
  /** 按对话要求修改画面（换背景、调光线等） */
  onEditImage?: (params: { instruction?: string; nodeId?: string }) => void;

  // C2 Props
  agentRun: AgentRun | null;
  isPlanGenerating: boolean;
  planError: string | null;
  selectedNodeId: string | null;
  selectedSceneIndex: number | null;
  onGenerateNineGridPlan: (promptHint?: string, overrides?: { screenCount?: number; aspectRatio?: string }) => void;
  onReplanSingleScene: (screenIndex: number, promptHint?: string) => void;
  planAgentModel?: string;
  setPlanAgentModel?: (model: string) => void;
  planReasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
  setPlanReasoningEffort?: (effort: 'minimal' | 'low' | 'medium' | 'high') => void;
  planTargetAudience?: string;
  setPlanTargetAudience?: (audience: string) => void;
  planScreenCount?: number;
  /** 企划对象（画布上有多张产品图时）：主产品图 / 所选产品图文件名 */
  planProductLabel?: string | null;
  /** 企划对象是非主产品图时它的节点 id（null = 主产品图） */
  planProductNodeId?: string | null;
  onResetPlanProduct?: () => void;
  setPlanScreenCount?: (count: number) => void;
  planAspectRatio?: string;
  setPlanAspectRatio?: (ratio: string) => void;
  styleRefImages?: string[];
  setStyleRefImages?: React.Dispatch<React.SetStateAction<string[]>>;
  refDocName?: string | null;
  setRefDocName?: React.Dispatch<React.SetStateAction<string | null>>;
  refDocText?: string | null;
  setRefDocText?: React.Dispatch<React.SetStateAction<string | null>>;
  planEnableSearch?: boolean;
  setPlanEnableSearch?: (val: boolean) => void;
  planSearchKeywords?: string;
  setPlanSearchKeywords?: (val: string) => void;
  marketSearchLoading?: boolean;
  marketSearchResult?: string | null;
  onSearchMarketReference?: (keywords?: string) => Promise<void>;
  onClearMarketSearchResult?: () => void;

  // C3A Props
  generatingScenes?: Set<number>;
  nodes?: any[];
  selectedModel?: string;
  setSelectedModel?: (m: string) => void;
  selectedResolution?: '1K' | '2K' | '4K';
  setSelectedResolution?: (r: '1K' | '2K' | '4K') => void;
  onGenerateSceneImage?: (screenIndex: number, reviewFeedback?: string, overrideModel?: string, overrideResolution?: '1K' | '2K' | '4K', withText?: boolean) => void;
  onOpenPosterStudio?: (screenIndex: number) => void;
  /** 模板海报（原型）：命名构思 → 主场景 → 细节裁切 + 真实字体排版 */
  onGenerateTemplatePoster?: (params?: AgentActionParams) => void;
  /** 沙发面料海报（模板 B） */
  onGenerateFabricPoster?: (params?: AgentActionParams) => void;
  /** 修改已生成的面料海报 */
  onEditFabricPoster?: (params?: AgentActionParams) => void;
  /** 4/3 产品海报只换底部细节格（不生图） */
  onSwapTemplateDetails?: (params?: AgentActionParams) => void;
  /** 面料色卡海报（模板 C）：本地面料素材做主色 + 自动配色，三种版式；opts.mainAsset 是素材列表里点选的那一张 */
  onGenerateTextilePoster?: (params?: AgentActionParams, opts?: { mainAsset?: LocalAssetItem }) => void;
  /** 修改已生成的面料色卡海报（换版式、改名称/说明/型号/底色、换主面料、增减色卡） */
  onEditTextilePoster?: (params?: AgentActionParams) => void;
  /** 模板 A 成品 4K（4096×3072，默认关） */
  templateA4K?: boolean;
  setTemplateA4K?: (on: boolean) => void;
  /** 把对话框里的图加为画布上的新产品图节点（不替换主产品图） */
  onAddProductImage?: (file: File) => void;
  onPreviewGptImage?: () => void;
  onApproveSceneImage?: (screenIndex: number) => void;
  onRejectSceneImage?: (screenIndex: number, feedback: string) => void;

  // C3B Props
  batchState?: GenerationBatch | null;
  queueItems?: SceneQueueItem[];
  onTriggerBatchMissingModal?: () => void;
  onPauseBatch?: () => void;
  onResumeBatch?: () => void;
  onCancelBatch?: () => void;
  onRetryFailedBatch?: () => void;

  // C4B-1 & C4B-2 Props
  onSelectSceneIndex?: (sceneIndex: number) => void;
  onOpenAssetVersionsModal?: (sceneKey: string) => void;
  dnaCode?: string;
  productDnaVersionCode?: string;
  productDnaVersionId?: string;
  dnaVersions?: any[];
  onSelectDnaVersion?: (versionId: string) => void;
  projectId?: string;
  canvasId?: string;
  assetVersionId?: string;
  /** 手机端全屏对话：不折叠、不悬浮，隐藏依赖画布的按钮 */
  mobile?: boolean;

  // G0-1 Agent Chat & Conversation Persistence Props
  currentConversation?: AgentConversationRecord | null;
  conversationsList?: AgentConversationRecord[];
  isStreaming?: boolean;
  streamError?: { code: string; message: string } | null;
  onStopGenerating?: () => void;
  onRetryMessage?: () => void;
  onCreateNewConversation?: () => void;
  onSelectConversation?: (convId: string) => void;
  /** 删除会话（含全部消息） */
  onDeleteConversations?: (convIds: string[]) => void | Promise<void>;
  onChangeConversationModel?: (model: string) => void;
}

export interface EngineConfigSelectorProps {
  selectedModel: string;
  setSelectedModel: (m: string) => void;
  selectedResolution: '1K' | '2K' | '4K';
  setSelectedResolution: (r: '1K' | '2K' | '4K') => void;
  onPreviewGptImage?: () => void;
  /** 只在渲染引擎面板传入：模板 A 成品 4K 开关 */
  templateA4K?: boolean;
  setTemplateA4K?: (on: boolean) => void;
}

export const EngineConfigSelector: React.FC<EngineConfigSelectorProps> = ({
  selectedModel,
  setSelectedModel,
  selectedResolution,
  setSelectedResolution,
  onPreviewGptImage,
  templateA4K,
  setTemplateA4K
}) => {
  const models = [
    {
      id: 'openai/gpt-image-2.6-flare-c',
      icon: '⚡',
      title: 'GPT 2.6 Flare',
      subtitle: '默认出图 · 产品保真与中文排版准确，约 40 秒',
      badge: '默认',
      badgeColor: 'bg-orange-100 text-orange-800 border-orange-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2.6-sunburst-c',
      icon: '🌟',
      title: 'GPT 2.6 Sunburst',
      subtitle: '高质量终稿 · 光影质感更细腻，约 80 秒',
      badge: '高质量',
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'gemini-nano-banana-2.1-preview',
      icon: '🍌',
      title: 'Nano Banana 2.1',
      subtitle: '极速响应 · 轻量多图融合',
      badge: '备用',
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
      activeColor: 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-md ring-2 ring-[#B28C5A]/30'
    },
    {
      id: 'gemini-nano-banana-3',
      icon: '🍌',
      title: 'Nano Banana 3',
      subtitle: '生图与编辑 · 透明背景 · 最高 8K',
      badge: 'Banana 3',
      badgeColor: 'bg-yellow-100 text-yellow-800 border-yellow-300',
      activeColor: 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-md ring-2 ring-[#B28C5A]/30'
    },
    {
      id: 'gemini-nano-banana-3-c',
      icon: '🍌',
      title: 'Nano Banana 3-c',
      subtitle: '按次特价 · 生图与编辑',
      badge: '按次',
      badgeColor: 'bg-lime-100 text-lime-800 border-lime-300',
      activeColor: 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-md ring-2 ring-[#B28C5A]/30'
    },
    {
      id: 'gemini-3.1-flash-image',
      icon: '⚡',
      title: 'Gemini 3.1 Flash',
      subtitle: '极速高精 · 新闪电多模态',
      badge: '电商主推',
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      activeColor: 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-md ring-2 ring-[#B28C5A]/30'
    },
    {
      id: 'google/gemini-3-pro-image',
      icon: '💎',
      title: 'Gemini 3 Pro',
      subtitle: '商业级光影旗舰 · 4K画质',
      badge: '极致画质',
      badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2.5-sunburst-c',
      icon: '☀️',
      title: 'GPT 2.5 Sunburst',
      subtitle: '高光细节旗舰 · 1K/2K/4K生成',
      badge: '2.5 高光',
      badgeColor: 'bg-yellow-100 text-yellow-800 border-yellow-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2.5-flare-c',
      icon: '🔥',
      title: 'GPT 2.5 Flare',
      subtitle: '高保真原画 · 1K/2K/4K生成与编辑',
      badge: '2.5 原画',
      badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2-c',
      icon: '🪐',
      title: 'GPT Image 2-c',
      subtitle: '母版高一致性 · 五金缝线增强',
      badge: '母版一致',
      badgeColor: 'bg-sky-100 text-sky-800 border-sky-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2-all',
      icon: '🧩',
      title: 'GPT Image 2-all',
      subtitle: '多图严格参考 · 公网URL融合',
      badge: '多图融合',
      badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'doubao-seedream-5-5',
      icon: '🫘',
      title: 'Seedream 5.5',
      subtitle: '豆包生图 · 多参考图 · 2K/4K',
      badge: '豆包',
      badgeColor: 'bg-teal-100 text-teal-800 border-teal-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    },
    {
      id: 'openai/gpt-image-2',
      icon: '🌌',
      title: 'GPT Image 2',
      subtitle: '电影级写实 · 高保真备用',
      badge: '高保真渠道',
      badgeColor: 'bg-stone-100 text-stone-700 border-stone-300',
      activeColor: 'bg-[#2C2622] text-white border-[#2C2622] shadow-md ring-2 ring-stone-900/30'
    }
  ];

  return (
    <div className="space-y-2.5 p-3 bg-[#FAF8F5] rounded-xl border border-[#E5E0D8]">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[#2C2A29] flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-[#B28C5A]" />
          渲染引擎与精度档位
        </span>
        {selectedModel.includes('gpt-image') && onPreviewGptImage && (
          <button
            type="button"
            onClick={onPreviewGptImage}
            className="text-[10px] font-bold text-[#8C6F43] bg-[#B28C5A]/15 hover:bg-[#B28C5A]/25 px-2 py-0.5 rounded-lg border border-[#B28C5A]/40 flex items-center gap-1 transition-colors shadow-xs"
            title="预检并确认 gpt-image-2 参考原图与参数"
          >
            <Eye className="w-3 h-3 text-[#B28C5A]" />
            <span>原图预检</span>
          </button>
        )}
      </div>

      {/* Models Grid (2 Columns, Non-truncated, Clean Industrial Layout) */}
      <div className="grid grid-cols-2 gap-2">
        {models.map(m => {
          const isSelected =
            selectedModel === m.id ||
            (m.id === 'gemini-3.1-flash-image' &&
              (selectedModel === 'gemini-3.1-flash-image' || selectedModel === 'gemini-3.1-flash-image-preview')) ||
            (m.id === 'gemini-nano-banana-2.1-preview' &&
              (selectedModel === 'gemini-nano-banana-2.1-preview' || selectedModel === 'nano-banana-2.1')) ||
            (m.id === 'google/gemini-3-pro-image' &&
              (selectedModel === 'gemini-3-pro-image' || selectedModel === 'google/gemini-3-pro-image' || selectedModel === 'gemini-3-pro-image-preview')) ||
            (m.id.startsWith('openai/') && selectedModel.replace(/^openai\//, '') === m.id.replace(/^openai\//, ''));

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedModel(m.id)}
              className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer relative flex flex-col justify-between ${
                isSelected
                  ? m.activeColor
                  : 'bg-white border-[#E5E0D8] text-stone-700 hover:border-[#B28C5A] hover:shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-base shrink-0">{m.icon}</span>
                  <span className="text-[11px] font-bold leading-tight truncate">{m.title}</span>
                </div>
                <span
                  className={`text-[8px] px-1.5 py-0.2 rounded-full font-bold border shrink-0 ${
                    isSelected ? 'bg-white/20 text-white border-white/30' : m.badgeColor
                  }`}
                >
                  {m.badge}
                </span>
              </div>
              <div
                className={`text-[9px] mt-1.5 leading-snug line-clamp-1 ${
                  isSelected ? 'text-white/85' : 'text-stone-400'
                }`}
              >
                {m.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Resolution */}
      <div className="space-y-1 pt-1 border-t border-[#E5E0D8]/60">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-stone-400 font-bold">渲染精度 (Resolution)</span>
          <span className="text-[9px] font-mono text-stone-400">
            {selectedResolution === '1K' && '1024×1024 (快速)'}
            {selectedResolution === '2K' && '2048×2048 (高精推荐)'}
            {selectedResolution === '4K' && '4096×4096 (旗舰超清)'}
          </span>
        </div>
        <div className="flex gap-1.5">
          {(['1K', '2K', '4K'] as const).map(r => {
            const isOldGemini25 = selectedModel === 'gemini-2.5-flash-image' || selectedModel === 'google/gemini-2.5-flash-image';
            // Seedream 5.5 没有 1K 档（总像素下限 2560×1440）
            const isDisabled = (isOldGemini25 && (r === '2K' || r === '4K')) || (selectedModel === 'doubao-seedream-5-5' && r === '1K');
            const isSelected = selectedResolution === r;

            return (
              <button
                key={r}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  setSelectedResolution(r);
                  if ((r === '2K' || r === '4K') && isOldGemini25) {
                    setSelectedModel('gemini-3.1-flash-image');
                  }
                }}
                className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                  isDisabled
                    ? 'bg-stone-50 border-stone-200 text-stone-300 cursor-not-allowed'
                    : isSelected
                    ? 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-xs'
                    : 'bg-white border-[#E5E0D8] text-stone-600 hover:border-[#B28C5A]'
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>
      </div>

      {setTemplateA4K && (
        <label className="flex items-start gap-2 pt-2 border-t border-[#E5E0D8]/60 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(templateA4K)}
            onChange={e => setTemplateA4K(e.target.checked)}
            className="mt-0.5 accent-[#B28C5A]"
          />
          <span className="text-[10px] leading-snug">
            <span className="font-bold text-stone-600">4/3 产品海报成品 4K（4096×3072）</span>
            <span className="block text-stone-400">默认关（成品 2048×1536）。开启后主场景按 4K 生成，更慢、可能更耗点。</span>
          </span>
        </label>
      )}
    </div>
  );
};

const getCssAspectRatio = (ratioStr?: string): string => {
  if (!ratioStr || ratioStr === 'Auto' || ratioStr === 'Custom') return '3/4';
  const parts = String(ratioStr).split(':');
  if (parts.length === 2) {
    const w = parseFloat(parts[0]);
    const h = parseFloat(parts[1]);
    if (!isNaN(w) && !isNaN(h) && h > 0) {
      return `${w}/${h}`;
    }
  }
  return '3/4';
};

type AgentPanelTab = 'chat' | 'setup' | 'render' | 'typography';

/** 侧栏分页：按使用频率排序，对话是主入口；渲染与排版依赖已有的详情页企划 */
const AGENT_PANEL_TABS: { id: AgentPanelTab; label: string; hint: string; icon: typeof Bot; needsPlan?: boolean }[] = [
  { id: 'chat', label: '智能对话', hint: '和 Agent G 对话：提需求、出方案、点评画面与视频', icon: Bot },
  { id: 'setup', label: '企划配置', hint: '产品主图、详情页企划参数与企划生成', icon: Sliders },
  { id: 'render', label: '渲染引擎', hint: '逐屏查看提示词、渲染、审核与批量生成', icon: Sparkles, needsPlan: true }
  // 文案排版暂时隐藏：依赖详情页企划的逐屏文案版本，当前的模板海报流程用不到（面板代码保留）
  // { id: 'typography', label: '文案排版', hint: '逐屏润色文案与海报文字排版', icon: Layers, needsPlan: true }
];

export const AgentPanel: React.FC<AgentPanelProps> = ({
  messages,
  uploadState,
  errorMessage,
  activeDna,
  showFullDnaDrawer,
  setShowFullDnaDrawer,
  onUploadFile,
  onUploadChatImage,
  onSendMessage,
  agentRun,
  isPlanGenerating,
  planError,
  selectedNodeId,
  selectedSceneIndex,
  onGenerateNineGridPlan,
  onReplanSingleScene,
  planAgentModel = 'gpt-6',
  setPlanAgentModel,
  planReasoningEffort = 'medium',
  setPlanReasoningEffort,
  planTargetAudience,
  setPlanTargetAudience,
  planScreenCount,
  planProductLabel,
  planProductNodeId,
  onResetPlanProduct,
  setPlanScreenCount,
  planAspectRatio,
  setPlanAspectRatio,
  styleRefImages: propsStyleRefImages,
  setStyleRefImages: propsSetStyleRefImages,
  refDocName: propsRefDocName,
  setRefDocName: propsSetRefDocName,
  refDocText: propsRefDocText,
  setRefDocText: propsSetRefDocText,
  planEnableSearch = false,
  setPlanEnableSearch,
  planSearchKeywords = '',
  setPlanSearchKeywords,
  marketSearchLoading = false,
  marketSearchResult = null,
  onSearchMarketReference,
  onClearMarketSearchResult,
  generatingScenes,
  nodes = [],
  selectedModel,
  setSelectedModel,
  selectedResolution,
  setSelectedResolution,
  onGenerateSceneImage,
  onOpenPosterStudio,
  onGenerateTemplatePoster,
  onGenerateFabricPoster,
  onEditFabricPoster,
  onSwapTemplateDetails,
  onGenerateTextilePoster,
  onEditTextilePoster,
  templateA4K,
  setTemplateA4K,
  onAddProductImage,
  onPreviewGptImage,
  onApproveSceneImage,
  onRejectSceneImage,
  batchState,
  queueItems = [],
  onTriggerBatchMissingModal,
  onPauseBatch,
  onResumeBatch,
  onCancelBatch,
  onRetryFailedBatch,
  onSelectSceneIndex,
  productDnaVersionCode,
  productDnaVersionId,
  projectId,
  canvasId,
  mobile = false,
  assetVersionId,
  currentConversation,
  conversationsList = [],
  isStreaming = false,
  onStopGenerating,
  onRetryMessage,
  onCreateNewConversation,
  onSelectConversation,
  onDeleteConversations,
  onChangeConversationModel,
  onPostAgentMessage,
  onUpdateAgentMessage,
  onMarkTaskRetry,
  onPostVideoResult,
  onOpenVideoPanel,
  onEditImageText,
  onEditImage
}) => {
  // 智能对话是最常用入口，默认打开；记住用户上次停留的分页
  // 切回对话页 / 新消息到达时停在最底部（切页会重建内容，滚动位置回到顶部）
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const scrollChatToBottom = useCallback(() => {
    const el = bodyScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }, []);
  const [activeTab, setActiveTabState] = useState<AgentPanelTab>(() => {
    try {
      const saved = localStorage.getItem('creative-canvas:agent-panel-tab');
      if (saved === 'setup' || saved === 'render' || saved === 'chat') return saved;
    } catch {}
    return 'chat';
  });
  const setActiveTab = (tab: AgentPanelTab) => {
    setActiveTabState(tab);
    try { localStorage.setItem('creative-canvas:agent-panel-tab', tab); } catch {}
  };
  const [isPanelCollapsed, setIsPanelCollapsed] = useState<boolean>(false);
  const [feedbackInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [internalModel, setInternalModel] = useState<string>('gemini-3.1-flash-image');
  const [internalRes, setInternalRes] = useState<'1K' | '2K' | '4K'>('2K');

  const model = selectedModel || internalModel;
  const setModel = setSelectedModel || setInternalModel;
  const resolution = selectedResolution || internalRes;
  const setResolution = setSelectedResolution || setInternalRes;

  // Prompt Presets State & Handlers
  const DEFAULT_PRESETS = [
    {
      id: 'p0',
      name: '4:3 结构真值海报（3大细节解析·隐藏矮脚锁定）',
      text: '根据该沙发组合，生成一张 4:3 高端家居创意海报。整体版式为 主图场景 + 底部3个细节解析模块，主图与细节解析占比约 5:1。主图中以该沙发组合作为唯一产品主体，必须严格保持原产品的 组合关系、外轮廓、扶手造型、靠背结构、脚型结构、材质纹理、配色关系、比例尺度 完全一致，不得擅自改款、改脚型、改结构、改工艺表达。空间氛围要求高级、温暖、有生活方式感，具有电影感和层次感；沙发前方必须有茶几，位置正确、比例自然，可搭配地毯、背景墙、窗景、绿植等，但不可喧宾夺主。主沙发上放置 两个相同图案的抱枕。海报需有一个 四字以内中文标题，以及一行简洁的设计灵感文案，排版高级、克制、清晰。底部细节解析区仅保留 3个模块，且所有局部特写都必须 直接对应主图中的真实产品结构进行放大特写与结构工艺解析：1. 宽厚舒适扶手造型解析；2. 人体工学分段拉皱靠背解析；3. 低位隐藏式支撑脚/矮脚结构解析（严格锁定原品隐形矮脚，严禁虚构外露细腿或金属高脚）。负面约束：严禁改款、严禁随意替换脚型、严禁虚构不存在的五金构件、严禁沙发形变、严禁多于或少于3个解析模块、严禁无茶几或茶几悬浮。'
    },
    {
      id: 'p1',
      name: '电影级高级空间与细节解析',
      text: '根据这款沙发制作创意海报，主图要有中文标题，设计灵感来源，色调，场景，排版。远景，场景高级，电影级，内容丰富有层次，空间感十足，中景或者远景，要求具备艺术感。颜色和谐，沙发上有两个款式相同带图案的抱枕，海报上需出现扶手设计，拉皱背靠，方形沙发脚的设计解析。'
    },
    {
      id: 'p2',
      name: '莫兰迪温润轻奢/适老化配饰',
      text: '莫兰迪低饱和温润光影，质感皮艺肌理，搭配柔和壁灯与低明度木饰面。突出适老化扶手支撑与拉皱靠背舒适包覆感。'
    },
    {
      id: 'p3',
      name: '极简悬浮解构/内部结构拆解',
      text: '现代极简展厅氛围，展示沙发脚与内部高回弹海绵，主图带科技感文字打标解析，电影级中景空间。'
    }
  ];

  const [savedPresets, setSavedPresets] = useState<Array<{ id: string; name: string; text: string }>>(() => {
    try {
      const raw = localStorage.getItem('mw_planner_presets');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const existingIds = new Set(parsed.map((p: any) => p.id));
          const missingDefaults = DEFAULT_PRESETS.filter(d => !existingIds.has(d.id));
          return [...missingDefaults, ...parsed];
        }
      }
    } catch {}
    return DEFAULT_PRESETS;
  });

  const [presetNameInput, setPresetNameInput] = useState('');
  const [showSavePresetModal, setShowSavePresetModal] = useState(false);
  const [isPresetDropdownOpen, setIsPresetDropdownOpen] = useState(false);
  const presetDropdownRef = useRef<HTMLDivElement>(null);

  // Close preset dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (presetDropdownRef.current && !presetDropdownRef.current.contains(e.target as Node)) {
        setIsPresetDropdownOpen(false);
      }
    };
    if (isPresetDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isPresetDropdownOpen]);

  // Prompt Textarea Direct Control, Auto-Focus & Visual Feedback State
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 面板宽度可拖动左边缘调节（桌面端），记住上次宽度；双击边缘恢复默认
  const PANEL_DEFAULT_WIDTH = 440;
  const PANEL_MIN_WIDTH = 360;
  const clampPanelWidth = (w: number) =>
    Math.round(Math.min(Math.max(w, PANEL_MIN_WIDTH), Math.max(PANEL_MIN_WIDTH, Math.min(960, window.innerWidth * 0.7))));
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('creative-canvas:agent-panel-width'));
      if (saved > 0) return clampPanelWidth(saved);
    } catch {}
    return PANEL_DEFAULT_WIDTH;
  });
  const [isResizingPanel, setIsResizingPanel] = useState(false);
  const savePanelWidth = (w: number) => {
    try { localStorage.setItem('creative-canvas:agent-panel-width', String(w)); } catch {}
  };
  const handlePanelResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;
    let latest = startWidth;
    setIsResizingPanel(true);
    const onMove = (ev: PointerEvent) => {
      latest = clampPanelWidth(startWidth + (startX - ev.clientX));
      setPanelWidth(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      setIsResizingPanel(false);
      savePanelWidth(latest);
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  // 整个对话面板可以拖成悬浮窗（拖标题栏），悬浮后可拖右下角缩放；点“停靠”或双击标题栏回到右侧
  const FLOAT_KEY = 'creative-canvas:agent-panel-float';
  type FloatRect = { x: number; y: number; w: number; h: number };
  const clampFloat = (r: FloatRect): FloatRect => {
    const w = Math.round(Math.min(Math.max(r.w, 360), Math.max(360, window.innerWidth - 16)));
    const h = Math.round(Math.min(Math.max(r.h, 420), Math.max(420, window.innerHeight - 16)));
    return {
      w,
      h,
      x: Math.round(Math.min(Math.max(r.x, 8 - w + 120), window.innerWidth - 120)),
      y: Math.round(Math.min(Math.max(r.y, 0), window.innerHeight - 48))
    };
  };
  const [savedFloatRect, setFloatRect] = useState<FloatRect | null>(() => {
    try {
      const raw = localStorage.getItem(FLOAT_KEY);
      if (raw) return clampFloat(JSON.parse(raw));
    } catch {}
    return null;
  });
  // 手机端始终铺满，不用桌面上记住的悬浮窗位置
  const floatRect = mobile ? null : savedFloatRect;
  const saveFloat = (r: FloatRect | null) => {
    try {
      if (r) localStorage.setItem(FLOAT_KEY, JSON.stringify(r));
      else localStorage.removeItem(FLOAT_KEY);
    } catch {}
  };
  const asideRef = useRef<HTMLElement | null>(null);
  const handleHeaderDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || window.innerWidth < 768) return;
    if ((e.target as HTMLElement).closest('button, select, input, textarea, a, [role="listbox"], [role="menu"]')) return;
    const box = asideRef.current?.getBoundingClientRect();
    if (!box) return;
    const start = floatRect || { x: box.left, y: box.top, w: box.width, h: box.height };
    const sx = e.clientX;
    const sy = e.clientY;
    let latest: FloatRect | null = floatRect;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return;
      moved = true;
      latest = clampFloat({ ...start, x: start.x + ev.clientX - sx, y: start.y + ev.clientY - sy });
      setFloatRect(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (moved && latest) saveFloat(latest);
    };
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const handleFloatResizeStart = (e: React.PointerEvent<HTMLDivElement>, axis: 'x' | 'y' | 'xy') => {
    if (!floatRect) return;
    e.preventDefault();
    e.stopPropagation();
    const start = floatRect;
    const sx = e.clientX;
    const sy = e.clientY;
    let latest = start;
    const onMove = (ev: PointerEvent) => {
      latest = clampFloat({
        ...start,
        w: axis === 'y' ? start.w : start.w + ev.clientX - sx,
        h: axis === 'x' ? start.h : start.h + ev.clientY - sy
      });
      setFloatRect(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveFloat(latest);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const dockAgentPanel = () => {
    setFloatRect(null);
    saveFloat(null);
  };
  const [composerFill, setComposerFill] = useState<{ text: string; mode: 'replace' | 'append'; nonce: number } | null>(null);
  const [regenMenuFor, setRegenMenuFor] = useState<string | null>(null);
  const [promptValue, setPromptValue] = useState<string>(planTargetAudience || '');
  const [isPromptHighlighted, setIsPromptHighlighted] = useState(false);
  const [promptToast, setPromptToast] = useState<string | null>(null);

  // Synchronize when prop changes from outside (e.g. workspace load or reset)
  useEffect(() => {
    if (planTargetAudience !== undefined) {
      setPromptValue(planTargetAudience);
    }
  }, [planTargetAudience]);

  // First-principles universal prompt updater: guaranteed immediate UI update, parent notification & visual confirmation
  const handleUpdatePrompt = useCallback((
    textToInsert: string,
    options?: {
      mode?: 'append' | 'replace';
      scrollIntoView?: boolean;
      feedback?: string;
    }
  ) => {
    if (textToInsert === undefined || textToInsert === null) return;
    const mode = options?.mode || 'append';
    const cleanInsert = textToInsert.trim();

    const prev = promptValue;
    let finalVal = '';
    if (mode === 'replace' || !prev.trim()) {
      finalVal = cleanInsert;
    } else {
      const needsNewline = prev.includes('\n') || cleanInsert.includes('\n') || cleanInsert.length > 25;
      finalVal = needsNewline ? `${prev.trim()}\n\n${cleanInsert}` : `${prev.trim()} ${cleanInsert}`;
    }
    setPromptValue(finalVal);
    setPlanTargetAudience?.(finalVal);

    const msg = options?.feedback || '已填入需求提示词！';
    setPromptToast(msg);
    setTimeout(() => setPromptToast(null), 2500);

    if (options?.scrollIntoView && textareaRef.current) {
      textareaRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      textareaRef.current.focus();
      setIsPromptHighlighted(true);
      setTimeout(() => setIsPromptHighlighted(false), 2000);
    }
  }, [setPlanTargetAudience]);

  // Extract high-value actionable prompt directions directly from market search results
  const extractActionableMarketInspiration = useCallback((raw: string): string => {
    if (!raw || !raw.trim()) return '';
    const cleanLines = raw
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 0);

    const points: string[] = [];
    cleanLines.forEach(line => {
      if (line.startsWith('#') || line.startsWith('---') || line.startsWith('===')) return;
      const cleaned = line.replace(/^[\*\-\•\d\.\、\s]+/, '').trim();
      if (cleaned.length >= 8 && !points.includes(cleaned)) {
        points.push(cleaned);
      }
    });

    if (points.length > 0) {
      const topPoints = points.slice(0, 5).join('；\n· ');
      return `【参考行业竞品与爆款灵感】：\n· ${topPoints}。\n（融合中文大标题与设计灵感来源打标，呈现电影级大片景深布局与空间高级感）`;
    }

    return `【参考行业竞品与爆款灵感】：\n${raw.trim()}`;
  }, []);

  // Style reference images & reference doc files (linked to workspace canvas)
  const [localStyleRefImages, setLocalStyleRefImages] = useState<string[]>([]);
  const styleRefImages = propsStyleRefImages ?? localStyleRefImages;
  const setStyleRefImages = propsSetStyleRefImages ?? setLocalStyleRefImages;

  const [localRefDocName, setLocalRefDocName] = useState<string | null>(null);
  const refDocName = propsRefDocName !== undefined ? propsRefDocName : localRefDocName;
  const setRefDocName = propsSetRefDocName ?? setLocalRefDocName;

  const [localRefDocText, setLocalRefDocText] = useState<string | null>(null);
  const refDocText = propsRefDocText !== undefined ? propsRefDocText : localRefDocText;
  const setRefDocText = propsSetRefDocText ?? setLocalRefDocText;

  const styleImageInputRef = useRef<HTMLInputElement>(null);
  const docFileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveCurrentPreset = () => {
    const currentText = promptValue || planTargetAudience;
    if (!currentText || !currentText.trim()) return;
    const name = presetNameInput.trim() || `企划方向预设 #${savedPresets.length + 1}`;
    const newPreset = {
      id: `preset_${Date.now()}`,
      name,
      text: currentText.trim()
    };
    const updated = [newPreset, ...savedPresets];
    setSavedPresets(updated);
    try {
      localStorage.setItem('mw_planner_presets', JSON.stringify(updated));
    } catch {}
    setPresetNameInput('');
    setShowSavePresetModal(false);
  };

  const handleDeletePreset = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = savedPresets.filter(p => p.id !== id);
    setSavedPresets(updated);
    try {
      localStorage.setItem('mw_planner_presets', JSON.stringify(updated));
    } catch {}
  };

  const handleUploadStyleImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (evt) => {
        if (evt.target?.result) {
          setStyleRefImages(prev => [...prev, evt.target!.result as string]);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleUploadRefDoc = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRefDocName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = evt.target?.result as string;
      setRefDocText(content);
    };
    reader.readAsText(file);
  };

  // ===== 对话动作分派（第一期：前端按动作调用现有能力；第二期改由后端工具调用产生） =====
  const chatUploadInputRef = useRef<HTMLInputElement | null>(null);
  // 与配置页的 hasDna 判定一致（该变量在下方声明，这里需在渲染早期使用）
  const chatHasDna = uploadState === 'completed' || !!activeDna || !!agentRun?.dna || nodes.some(n => n.id === 'dna-node-1' || n.type === 'productDnaNode' || n.type === 'productDna');
  const hasPlan = Boolean(agentRun?.plan);

  const postAgent = (text: string, extras?: Partial<AgentMessage>) => onPostAgentMessage?.(text, extras);

  // 能生成成片的海报：4/3 产品海报（模板 A）且存了主场景原图（成片要用不带字的原图做参考）
  const filmPosters = nodes.filter((n: any) => n?.data?.templatePoster?.template === 'A' && Boolean(n?.data?.heroImageUrl));

  const screenExists = (screenIndex?: number) =>
    Boolean(screenIndex && agentRun?.plan?.screens?.some((sc: any) => sc.screenIndex === screenIndex));

  const askToGeneratePlanFirst = () =>
    postAgent('还没有企划方案，没有可操作的分镜。', {
      clarifyCard: {
        question: '要先生成企划方案吗？',
        options: [{ label: '生成详情页企划', actionId: 'generate_plan' }]
      }
    });

  // 拼接成片：每个镜头序号取最新一条已完成的视频，按序号排列
  const collectStitchClips = async () => {
    const jobs = (await VideoGenerationService.fetchCanvasJobs(canvasId || '')) as any[];
    const urlOf = (j: any): string => j.videoUrl || j.supabaseVideoUrl || j.playbackUrl || '';
    const num = (j: any) => Number(String(j.shotId || '').match(/^shot-(\d+)/)?.[1] || 0);
    const latest = new Map<number, any>();
    jobs
      .filter(j => j.status === 'ready' && urlOf(j) && num(j) > 0)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .forEach(j => {
        if (!latest.has(num(j))) latest.set(num(j), j);
      });
    return [...latest.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([n, j]) => ({ n, url: urlOf(j), assetVersionId: j.assetVersionId as string | undefined, prompt: String(j.prompt || '') }));
  };

  // 所有已生成完成的视频（同一镜头重复生成的多个版本都列出来，让用户挑）
  const collectAllClips = async (): Promise<AgentStitchClip[]> => {
    const jobs = (await VideoGenerationService.fetchCanvasJobs(canvasId || '')) as any[];
    const urlOf = (j: any): string => j.videoUrl || j.supabaseVideoUrl || j.playbackUrl || '';
    const num = (j: any) => Number(String(j.shotId || '').match(/^shot-(\d+)/)?.[1] || 0);
    return jobs
      .filter(j => j.status === 'ready' && urlOf(j))
      .sort((a, b) => num(a) - num(b) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(j => ({
        id: String(j.id),
        n: num(j),
        url: urlOf(j),
        assetVersionId: (j.assetVersionId as string | undefined) || undefined,
        prompt: String(j.prompt || ''),
        createdAt: j.createdAt as string | undefined
      }));
  };

  const downloadVideoFile = async (url: string, name: string) => {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch {
      window.open(url, '_blank');
    }
  };

  // 选片卡的勾选与顺序：按消息 id 记录；没动过时默认“每个镜头取最新一条，按镜头序号排”
  const [stitchPick, setStitchPick] = useState<Record<string, { order: string[]; transition: 'cut' | 'fade'; busy?: boolean; error?: string }>>({});
  const defaultStitchOrder = (picker: AgentStitchPicker): string[] => {
    const seen = new Set<number>();
    const out: string[] = [];
    picker.clips.forEach(c => {
      const key = c.n > 0 ? c.n : -1 - out.length;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(c.id);
      }
    });
    return out;
  };
  const stitchStateOf = (msgId: string, picker: AgentStitchPicker) =>
    stitchPick[msgId] || { order: defaultStitchOrder(picker), transition: picker.transition || 'fade' };
  const patchStitch = (msgId: string, picker: AgentStitchPicker, patch: Partial<{ order: string[]; transition: 'cut' | 'fade'; busy: boolean; error?: string }>) =>
    setStitchPick(prev => ({ ...prev, [msgId]: { ...(prev[msgId] || stitchStateOf(msgId, picker)), ...patch } }));
  const runPickedStitch = async (msgId: string, picker: AgentStitchPicker) => {
    const st = stitchStateOf(msgId, picker);
    const chosen = st.order.map(id => picker.clips.find(c => c.id === id)).filter(Boolean) as AgentStitchClip[];
    if (chosen.length < 2) {
      patchStitch(msgId, picker, { error: '至少勾选 2 段才能拼接' });
      return;
    }
    patchStitch(msgId, picker, { busy: true, error: undefined });
    try {
      const film = await VideoGenerationService.stitchVideos({
        canvasId: canvasId || '',
        clips: chosen.map(c => ({ videoUrl: c.url, assetVersionId: c.assetVersionId })),
        transition: st.transition
      });
      onPostVideoResult?.({
        jobId: `stitch-${Date.now()}`,
        videoUrl: film.videoUrl,
        title: `成片 · ${film.clipCount} 个镜头`,
        durationSeconds: film.durationSeconds
      });
      void downloadVideoFile(film.videoUrl, `MW_成片_${Date.now()}.mp4`);
      patchStitch(msgId, picker, { busy: false });
    } catch (err: any) {
      patchStitch(msgId, picker, { busy: false, error: `拼接失败：${err?.message || '请稍后重试'}` });
    }
  };

  const prepareStitchCard = async (params?: AgentActionParams) => {
    if (!canvasId) {
      postAgent('当前画布还没有保存，暂时无法拼接成片。');
      return;
    }
    postAgent('正在检查画布上已生成的镜头…');
    try {
      const clips = await collectAllClips();
      if (clips.length < 2) {
        postAgent(
          clips.length === 1
            ? '目前只有 1 个镜头生成完成，至少需要 2 个才能拼接。把其余镜头生成完再来。'
            : '画布上还没有生成完成的分镜视频。先用「做视频分镜」生成各镜头，再来拼接。',
          { clarifyCard: { question: '要先去做视频分镜吗？', options: [{ label: '做视频分镜', actionId: 'open_video' }] } }
        );
        return;
      }
      postAgent(`已生成 ${clips.length} 段视频。勾选要用的几段、用 ↑↓ 调整先后顺序，再点“拼接并下载”（本地合成，不消耗点数）：`, {
        stitchPicker: { clips, transition: params?.stitchTransition === 'cut' ? 'cut' : 'fade' }
      });
    } catch (err: any) {
      postAgent(`读取镜头失败：${err?.message || '网络错误'}，请稍后重试。`);
    }
  };

  const runStitch = async (params?: AgentActionParams) => {
    try {
      const clips = await collectStitchClips();
      if (clips.length < 2) {
        postAgent('可拼接的镜头不足 2 个，已取消。');
        return;
      }
      postAgent(`正在拼接 ${clips.length} 个镜头…`);
      const film = await VideoGenerationService.stitchVideos({
        canvasId: canvasId || '',
        clips: clips.map(c => ({ videoUrl: c.url, assetVersionId: c.assetVersionId })),
        transition: params?.stitchTransition === 'cut' ? 'cut' : 'fade'
      });
      onPostVideoResult?.({
        jobId: `stitch-${Date.now()}`,
        videoUrl: film.videoUrl,
        title: `成片 · ${film.clipCount} 个镜头`,
        durationSeconds: film.durationSeconds
      });
    } catch (err: any) {
      postAgent(`拼接失败：${err?.message || '请稍后重试'}`, {
        clarifyCard: { question: '要重试吗？', options: [{ label: '重新拼接', actionId: 'stitch_video' }] }
      });
    }
  };

  const runAgentAction = (actionId: AgentActionId, params?: AgentActionParams) => {
    switch (actionId) {
      case 'stitch_video':
        void prepareStitchCard(params);
        return;
      case 'group_lock':
        // 把当前画布上的结果框成一组并锁定：之后的新项目 / 新会话排在旁边，互不读取
        window.dispatchEvent(new CustomEvent('canvas:group-lock'));
        return;
      case 'upload_product':
        chatUploadInputRef.current?.click();
        return;
      case 'generate_plan':
        if (!chatHasDna) {
          postAgent('生成企划前需要先有产品主图和 DNA。', {
            clarifyCard: {
              question: '要先上传产品主图吗？上传后会自动提取造型、材质与色彩 DNA。',
              options: [
                { label: '上传产品主图', actionId: 'upload_product' },
                { label: '去企划配置', actionId: 'goto_setup' }
              ]
            }
          });
          return;
        }
        if (isPlanGenerating) {
          postAgent('企划方案正在生成中，完成后会在这里通知你。');
          return;
        }
        postAgent(hasPlan ? '重新生成会替换画布上现有的分镜方案节点，确认参数后开始：' : '确认以下参数后开始生成企划方案：', {
          planCard: {
            title: hasPlan ? '重新生成详情页企划（海报分镜）' : '生成详情页企划（海报分镜）',
            actionId: 'generate_plan',
            params,
            status: 'pending',
            items: [
              { label: '屏数', value: `${params?.screenCount ?? planScreenCount ?? '默认'} 屏` },
              { label: '画面比例', value: params?.aspectRatio || planAspectRatio || '默认' },
              { label: '策划模型', value: planAgentModel },
              { label: '联网检索', value: planEnableSearch ? `开启${planSearchKeywords ? `（${planSearchKeywords}）` : ''}` : '关闭' },
              { label: '产品 DNA', value: productDnaVersionCode || activeDna?.category || '已提取' },
              ...(params?.hint ? [{ label: '要求', value: params.hint }] : [])
            ]
          }
        });
        return;
      case 'replan_screen':
      case 'render_screen':
        if (!hasPlan) {
          askToGeneratePlanFirst();
          return;
        }
        if (!screenExists(params?.screenIndex)) {
          postAgent(`画布上没有第 ${params?.screenIndex ?? '?'} 屏分镜，请确认屏号。`);
          return;
        }
        postAgent('确认后开始执行：', {
          planCard: {
            title: actionId === 'replan_screen' ? `重新策划第 ${params!.screenIndex} 屏` : `渲染第 ${params!.screenIndex} 屏`,
            actionId,
            params,
            status: 'pending',
            items: [
              ...describePlanParams(actionId, params),
              ...(actionId === 'render_screen' ? [{ label: '渲染引擎', value: `${selectedModel || '默认'} · ${selectedResolution || '默认'}` }] : [])
            ]
          }
        });
        return;
      case 'edit_image': {
        if (!params?.instruction) {
          postAgent('请告诉我这张画面要怎么改，例如“背景换成暖色客厅”“光线再亮一些”。');
          return;
        }
        postAgent('确认后开始修改：', {
          planCard: {
            title: '修改海报画面',
            actionId: 'edit_image',
            params,
            status: 'pending',
            items: describePlanParams('edit_image', params)
          }
        });
        return;
      }
      case 'edit_image_text': {
        if (!params?.newText && !params?.textEdits?.length) {
          postAgent('请告诉我要把文字改成什么。');
          return;
        }
        const imageNodes = nodes.filter((n: any) => typeof n?.data?.imageUrl === 'string' && n.data.imageUrl);
        const target =
          imageNodes.find((n: any) => n.id === params.nodeId) ||
          imageNodes.find((n: any) => n.id === selectedNodeId) ||
          [...imageNodes].reverse().find((n: any) => n.type === 'generatedImageNode' && n.data?.withText) ||
          [...imageNodes].reverse().find((n: any) => n.type === 'generatedImageNode') ||
          imageNodes[imageNodes.length - 1];
        if (!target) {
          postAgent('画布上没有找到可以改字的图片。请先选中或 @ 引用一张带文字的海报。');
          return;
        }
        postAgent('确认后开始修改：', {
          planCard: {
            title: '修改图中文字',
            actionId: 'edit_image_text',
            params: { ...params, nodeId: target.id },
            status: 'pending',
            items: [
              { label: '目标图', value: target.data?.title || target.data?.screenTitle || target.id },
              ...describePlanParams('edit_image_text', params),
              { label: '方式', value: '只重绘文字区域，其余画面保持原图（GPT 2.5 Sunburst，Nano Banana 2.1 备用）' }
            ]
          }
        });
        return;
      }
      case 'render_all':
        if (!hasPlan) {
          askToGeneratePlanFirst();
          return;
        }
        // 批量渲染自带确认弹窗（选择分镜、显示消耗），这里直接打开
        onTriggerBatchMissingModal?.();
        return;
      case 'search_market':
        onSearchMarketReference?.(params?.keywords || planSearchKeywords || undefined);
        return;
      case 'open_video': {
        // 带着创意/分镜来的：不展开面板，AI 导演在后台出方案，回到对话里确认；没带创意（点快捷标签）才打开面板自己填
        const hasBrief = Boolean(params?.videoBrief || params?.focusPoints?.length || params?.videoShots?.length);
        if (hasBrief && params?.videoMode !== 'generate_video') {
          postAgent('AI 导演正在构思分镜方案，出来后会回到这里让你确认…');
        }
        onOpenVideoPanel?.(
          hasBrief
            ? {
                chat: params?.videoMode !== 'generate_video',
                videoBrief: params.videoBrief,
                focusPoints: params.focusPoints,
                videoMode: params.videoMode,
                videoStyle: params.videoStyle,
                videoShots: params.videoShots,
                videoRatio: params.videoRatio,
                referenceImageUrl: params.referenceImageUrl
              }
            : undefined
        );
        return;
      }
      case 'set_product_image': {
        const url = params?.imageUrl;
        if (!url) return;
        postAgent('正在把这张图设为产品主图…');
        fetch(url)
          .then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.blob();
          })
          .then(blob => {
            const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
            onUploadFile(new File([blob], `chat-image.${ext}`, { type: blob.type || 'image/png' }));
          })
          .catch(err => postAgent(`设为产品主图失败：${err?.message || '图片读取失败'}，可以点输入框左下角 + 重新上传。`));
        return;
      }
      case 'open_poster':
        onOpenPosterStudio?.(params?.screenIndex || selectedSceneIndex || 1);
        return;
      case 'template_poster':
        onMarkTaskRetry?.({ actionId: 'template_poster', params });
        onGenerateTemplatePoster?.(params);
        return;
      case 'fabric_edit':
        // 重出图要扣点，先出确认卡片；只改文字/大小的也走卡片，让用户看到改了什么
        postAgent('确认后开始修改氛围海报：', {
          planCard: {
            title: '修改氛围海报',
            actionId: 'fabric_edit',
            params: params || {},
            status: 'pending',
            items: describePlanParams('fabric_edit', params)
          }
        });
        return;
      case 'template_details':
        postAgent('确认后开始更换底部细节格：', {
          planCard: { title: '更换 4/3 海报底部细节格', actionId: 'template_details', params: params || {}, status: 'pending', items: describePlanParams('template_details', params) }
        });
        return;
      case 'fabric_poster':
        // 一次要出 5~6 张图、每张扣点，先出确认卡片再开始
        postAgent('确认后开始生成氛围海报：', {
          planCard: {
            title: '生成氛围海报',
            actionId: 'fabric_poster',
            params: params || {},
            status: 'pending',
            items: describePlanParams('fabric_poster', params)
          }
        });
        return;
      case 'poster_film': {
        // 目标海报：智能体给的 nodeId > 当前选中的海报 > 画布上只有一张时用它；多张就让用户点选
        const byId = (id?: string | null) => (id ? filmPosters.find((n: any) => n.id === id) : undefined);
        const target = byId(params?.nodeId) || byId(selectedNodeId) || (filmPosters.length === 1 ? filmPosters[0] : undefined);
        if (target) {
          postAgent(`确认后用「${canvasNodeTitle(target)}」生成 15 秒成片：`, {
            planCard: {
              title: `海报生成成片 · ${canvasNodeTitle(target)}`,
              actionId: 'poster_film',
              params: { nodeId: target.id },
              status: 'pending',
              items: describePlanParams('poster_film', { nodeId: target.id })
            }
          });
          return;
        }
        if (filmPosters.length === 0) {
          postAgent('画布上还没有能生成成片的 4/3 产品海报。先用“4/3 产品海报”出一张，再 @ 它说“生成成片”。');
          return;
        }
        postAgent('要用哪张海报生成成片？也可以在输入框里 @ 海报再说“生成成片”。', {
          clarifyCard: {
            question: '选择一张 4/3 产品海报',
            options: filmPosters.slice(-6).reverse().map((n: any) => ({
              label: canvasNodeTitle(n),
              actionId: 'poster_film' as AgentActionId,
              params: { nodeId: n.id },
              imageUrl: typeof n.data?.imageUrl === 'string' ? n.data.imageUrl : undefined
            }))
          }
        });
        return;
      }
      case 'textile_poster':
      case 'textile_edit': {
        // 不出图也不扣点（除非要 AI 氛围图），但会读本地文件夹、生成新节点，先出确认卡片让用户看清用哪块面料、什么版式
        const edit = actionId === 'textile_edit';
        // 对话里让“再做一张”时，智能体看不到素材面板的勾选：面板勾了副面料、智能体又没指定，就按面板的来（2026-12-07 云端 6 块→3 块实测）
        const panel = getPanelSecondaries();
        const cardParams = !edit && panel.length && !params?.textileSwatches?.length ? withSecondaries({ ...(params || {}), textileFromPanel: true }, panel) : params || {};
        postAgent(edit ? '确认后开始修改面料色卡海报：' : '确认后开始生成面料色卡海报：', {
          planCard: {
            title: edit ? '修改面料色卡海报' : '生成面料色卡海报',
            actionId,
            params: cardParams,
            status: 'pending',
            items: describePlanParams(actionId, cardParams)
          }
        });
        return;
      }
      case 'goto_setup':
        setActiveTab('setup');
        return;
      case 'goto_render':
        setActiveTab('render');
        return;
    }
  };

  const handleChooseOption = (option: AgentActionOption, messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (msg?.clarifyCard && !msg.clarifyCard.answered) {
      onUpdateAgentMessage?.(messageId, { clarifyCard: { ...msg.clarifyCard, answered: option.label } });
    }
    if (option.actionId && option.confirmed) {
      // 已确认过的执行（例如确认后才选产品图）：直接执行，不再出确认卡
      if (option.actionId === 'template_poster') runAgentAction('template_poster', option.params);
      else handleConfirmPlan('', { title: '', actionId: option.actionId, params: option.params, status: 'pending', items: [] } as AgentPlanCard);
    } else if (option.actionId) runAgentAction(option.actionId, option.params);
    else if (option.prompt) onSendMessage(option.prompt);
  };

  // 计划卡确认后才真正调用画布能力（含智能体在对话中提出的计划）
  // 失败任务卡的“重试”：同样的动作、同样的参数直接再跑一次（已确认过，不再出确认卡）
  const handleRetryTask = (retry: NonNullable<AgentTaskCard['retry']>) => {
    if (retry.actionId === 'template_poster') {
      runAgentAction('template_poster', retry.params);
      return;
    }
    handleConfirmPlan('', { title: '', actionId: retry.actionId, params: retry.params, status: 'pending', items: [] } as AgentPlanCard);
  };

  const handleConfirmPlan = (messageId: string, card: AgentPlanCard) => {
    const params = card.params;
    if (card.actionId === 'generate_plan' && (!chatHasDna || isPlanGenerating)) {
      runAgentAction('generate_plan', params);
      return;
    }
    // 智能体提议的成片卡片可能没给 nodeId（或给错）：回到选海报流程，不能确认了却什么都不发生
    if (card.actionId === 'poster_film' && !filmPosters.some((n: any) => n.id === params?.nodeId)) {
      runAgentAction('poster_film', params);
      return;
    }
    if ((card.actionId === 'replan_screen' || card.actionId === 'render_screen') && !screenExists(params?.screenIndex)) {
      runAgentAction(card.actionId, params);
      return;
    }
    if (messageId) onUpdateAgentMessage?.(messageId, { planCard: { ...card, status: 'confirmed' } });
    onMarkTaskRetry?.({ actionId: card.actionId, params });
    switch (card.actionId) {
      case 'generate_plan':
        onGenerateNineGridPlan(params?.hint, { screenCount: params?.screenCount, aspectRatio: params?.aspectRatio });
        return;
      case 'replan_screen':
        onReplanSingleScene(params!.screenIndex!, params?.hint);
        return;
      case 'render_screen':
        onGenerateSceneImage?.(params!.screenIndex!);
        return;
      case 'edit_image_text':
        onEditImageText?.(params || {});
        return;
      case 'edit_image':
        onEditImage?.(params || {});
        return;
      case 'stitch_video':
        void runStitch(params);
        return;
      case 'fabric_poster':
        onGenerateFabricPoster?.(params);
        return;
      case 'video_submit_all':
        // 视频面板在后台挂着，由它按导演方案逐镜提交
        window.dispatchEvent(new CustomEvent('video:submit-all'));
        postAgent('已开始逐镜提交视频任务，生成需要几分钟，完成后会出现在画布和这里。镜头生成好了就可以挑选拼接：', {
          clarifyCard: { question: '镜头生成完成后要拼接成片吗？', options: [{ label: '选镜头拼接下载', actionId: 'stitch_video' }] }
        });
        return;
      case 'fabric_edit':
        onEditFabricPoster?.(params);
        return;
      case 'template_details':
        onSwapTemplateDetails?.(params);
        return;
      case 'textile_poster':
        onGenerateTextilePoster?.(params);
        return;
      case 'textile_edit':
        onEditTextilePoster?.(params);
        return;
      case 'poster_film':
        // 画布页持有提交逻辑（准备参考图 → 提交视频任务 → 落视频节点），进度回到海报节点和视频节点上
        if (params?.nodeId) {
          window.dispatchEvent(new CustomEvent('canvas:poster-film', { detail: { nodeId: params.nodeId } }));
          window.dispatchEvent(new CustomEvent('canvas:select-node', { detail: { nodeId: params.nodeId } }));
          postAgent('成片任务提交中：参考图准备好后会在海报右侧出现视频节点，约 3 分钟出片，完成后结果会回到对话里。');
        }
        return;
      default:
        runAgentAction(card.actionId, params);
    }
  };

  const handleCancelPlan = (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (msg?.planCard) onUpdateAgentMessage?.(messageId, { planCard: { ...msg.planCard, status: 'cancelled' } });
  };

  const handleAdjustPlan = (card: AgentPlanCard) => {
    if (card.actionId === 'video_submit_all') {
      window.dispatchEvent(new CustomEvent('video:open-panel'));
      return;
    }
    setActiveTab(card.actionId === 'render_all' ? 'render' : 'setup');
  };

  // 选中画布上的某张图并把“关于这张图：”填进输入框，方便引用它在对话里提修改
  const composeAboutNode = (nodeId: string, text: string) => {
    // 从画布节点上点的引导标签：面板可能停在别的页，先切回对话页，填进去的要求才看得到
    if (activeTab !== 'chat') setActiveTab('chat');
    window.dispatchEvent(new CustomEvent('canvas:select-node', { detail: { nodeId } }));
    setComposerFill({ text, mode: 'replace', nonce: Date.now() });
  };
  // 画布节点上的“再次生成 / 引用修改”通过事件通知到这里：重出走确认卡片（扣点前先看清楚）
  // 素材面板里先点了“设为主色”、再勾副面料（先定主面料再配副面料是最自然的顺序）：把勾选同步进还没确认的那张卡，
  // 否则确认的是只有主面料的旧参数，又走自动配色（2026-12-07 云端 DSC_8858 实测）
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  useEffect(() => {
    const onSecondary = (e: Event) => {
      const paths: string[] = ((e as CustomEvent).detail?.paths || []).filter((p: any) => typeof p === 'string');
      const msg = [...messagesRef.current].reverse().find(m => m.planCard?.actionId === 'textile_poster' && m.planCard.status === 'pending');
      if (!msg?.planCard) return;
      const params = withSecondaries({ ...(msg.planCard.params || {}), textileFromPanel: true }, paths);
      onUpdateAgentMessage?.(msg.id, { planCard: { ...msg.planCard, params, items: describePlanParams('textile_poster', params) } });
    };
    window.addEventListener(TEXTILE_SECONDARY_EVENT, onSecondary);
    return () => window.removeEventListener(TEXTILE_SECONDARY_EVENT, onSecondary);
  }, [onUpdateAgentMessage]);

  const runAgentActionRef = useRef(runAgentAction);
  runAgentActionRef.current = runAgentAction;
  const composeAboutNodeRef = useRef(composeAboutNode);
  composeAboutNodeRef.current = composeAboutNode;
  useEffect(() => {
    const onRun = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.actionId) runAgentActionRef.current(d.actionId, d.params);
    };
    const onCompose = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.nodeId && d.text) composeAboutNodeRef.current(d.nodeId, d.text);
    };
    window.addEventListener(AGENT_RUN_ACTION_EVENT, onRun);
    window.addEventListener(AGENT_COMPOSE_EVENT, onCompose);
    return () => {
      window.removeEventListener(AGENT_RUN_ACTION_EVENT, onRun);
      window.removeEventListener(AGENT_COMPOSE_EVENT, onCompose);
    };
  }, []);

  // 输入框上方的快捷任务：有产品图就显示（海报和视频分镜只需要产品图，不用等 DNA 分析完；
  // 以前要等 DNA 节点出来，上传后要过好一会儿才出现）
  const hasProductImage =
    chatHasDna ||
    uploadState === 'analyzing' ||
    nodes.some(n => (n.type === 'productImageNode' || n.type === 'productImage') && Boolean((n.data as any)?.imageUrl));
  const quickActions: AgentActionOption[] = !hasProductImage
    ? [{ label: '上传产品主图', actionId: 'upload_product' }]
    : [
        { label: '4/3 产品海报', actionId: 'template_poster' },
        // 单椅 + 同款另一种状态的整图：固定走双场景功能海报（第二张整图在产品节点上传，或随消息附上）
        { label: '单椅功能海报', actionId: 'template_poster', params: { singleChair: true } },
        { label: '氛围海报', actionId: 'fabric_poster' },
        { label: '做视频分镜', actionId: 'open_video' },
        // 画布上有能出成片的 4/3 海报时才显示
        ...(filmPosters.length > 0 ? [{ label: '海报生成成片', actionId: 'poster_film' as AgentActionId }] : [])
      ];

  // @ 可引用的画布素材：有标题的节点，带缩略图（欢迎引导节点不是素材）
  const mentionableNodes = useMemo<MentionableNode[]>(
    () =>
      nodes.flatMap((n: any) => {
        if (n?.type === 'welcomeNode') return [];
        const d = n?.data || {};
        // 产品图只有文件名、模板海报原版只有构思里的名字：统一用 canvasNodeTitle，否则 @ 里找不到
        const title = canvasNodeTitle(n);
        if (!title || typeof title !== 'string') return [];
        const image = d.imageUrl || d.originalImageUrl || d.previewUrl || d.rendered_image_url;
        return [{ id: n.id, title, imageUrl: typeof image === 'string' ? image : undefined }];
      }),
    [nodes]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const selectedScreen = React.useMemo(() => {
    if (selectedSceneIndex && agentRun?.plan?.screens) {
      const found = agentRun.plan.screens.find(s => s.screenIndex === selectedSceneIndex);
      if (found) return found;
    }

    const sceneNode = nodes.find(n => {
      if (selectedNodeId && n.id === selectedNodeId && (n.type === 'scenePlanNode' || n.type === 'scenePlan' || n.data?.screenTitle)) {
        return true;
      }
      if (selectedSceneIndex && (n.id === `scene-plan-node-${selectedSceneIndex}` || n.data?.screenIndex === selectedSceneIndex)) {
        return true;
      }
      return false;
    });

    if (sceneNode?.data) {
      const d = sceneNode.data as any;
      return {
        screenIndex: Number(d.screenIndex) || selectedSceneIndex || 1,
        screenTitle: (d.screenTitle as string) || (d.title as string) || '分镜画面',
        coreSellingPoint: (d.coreSellingPoint as string) || (d.sellingPoint as string) || '',
        visualComposition: (d.visualComposition as string) || '',
        lightingAndAtmosphere: (d.lightingAndAtmosphere as string) || '',
        promptSuggestion: (d.promptSuggestion as string) || (d.prompt as string) || '',
        aspectRatio: (d.aspectRatio as string) || '3:4'
      };
    }

    return null;
  }, [selectedSceneIndex, selectedNodeId, agentRun, nodes]);

  const hasDna = !!activeDna || !!agentRun?.dna || nodes.some(n => n.id === 'dna-node-1' || n.type === 'productDnaNode' || n.type === 'productDna');

  const selectedGenImgNode = nodes.find(
    n => n.id === selectedNodeId && (n.type === 'generatedImage' || n.type === 'generatedImageNode' || n.id.startsWith('gen-img-node-'))
  );
  const genImgData = selectedGenImgNode?.data;

  useEffect(() => {
    if (activeTab === 'chat' && !isPanelCollapsed) scrollChatToBottom();
  }, [activeTab, isPanelCollapsed, scrollChatToBottom]);
  const chatCount = messages.length;
  useEffect(() => {
    const el = bodyScrollRef.current;
    if (activeTab !== 'chat' || !el) return;
    // 用户往上翻看时不打断；接近底部才跟随
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 400) scrollChatToBottom();
  }, [chatCount]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isPanelCollapsed && !mobile) {
    return (
      <aside className="relative w-14 h-full flex flex-col items-center py-4 bg-[#FDFBF7] border-l border-[#E5E0D8] shrink-0 z-10 shadow-sm select-none transition-all duration-300">
        <button
          type="button"
          onClick={() => setIsPanelCollapsed(false)}
          className="p-2.5 rounded-xl bg-[#B28C5A] text-white hover:bg-[#8C6F43] active:scale-95 transition-all shadow-md mb-6"
          title="展开视觉企划智能体面板"
        >
          <Sparkles className="w-5 h-5" />
        </button>

        <div className="flex-1 flex flex-col items-center gap-4">
          {AGENT_PANEL_TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setIsPanelCollapsed(false);
              }}
              className={`p-2.5 rounded-xl transition-all ${
                activeTab === tab.id
                  ? 'bg-[#F9F5EF] text-[#B28C5A] border border-[#B28C5A]/40'
                  : 'text-stone-500 hover:bg-[#F4EFE6] hover:text-stone-800'
              }`}
              title={tab.label}
            >
              <tab.icon className="w-4 h-4" />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setIsPanelCollapsed(false)}
          className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-[#F4EFE6] transition-colors"
          title="展开侧边栏"
        >
          <ChevronRight className="w-5 h-5 rotate-180" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      ref={asideRef}
      className={
        floatRect
          ? 'hidden md:flex fixed z-40 flex-col bg-[#FDFBF7] border border-[#E5E0D8] rounded-2xl shadow-2xl overflow-hidden select-none'
          : mobile
          ? 'mobile-chat relative w-full h-full flex flex-col bg-[#FDFBF7] pb-[env(safe-area-inset-bottom)]'
          : `relative w-full md:w-[var(--agent-panel-w)] h-full flex flex-col bg-[#FDFBF7] border-l border-[#E5E0D8] shrink-0 z-10 shadow-[-4px_0_24px_rgba(0,0,0,0.02)] select-none ${
              isResizingPanel ? '' : 'transition-[width] duration-300'
            }`
      }
      style={
        floatRect
          ? ({ left: floatRect.x, top: floatRect.y, width: floatRect.w, height: floatRect.h } as React.CSSProperties)
          : ({ '--agent-panel-w': `${panelWidth}px` } as React.CSSProperties)
      }
    >
      {floatRect && (
        <>
          <div onPointerDown={e => handleFloatResizeStart(e, 'x')} className="absolute top-0 right-0 bottom-5 w-2 z-50 cursor-ew-resize" title="拖动调整宽度" />
          <div onPointerDown={e => handleFloatResizeStart(e, 'y')} className="absolute left-0 right-5 bottom-0 h-2 z-50 cursor-ns-resize" title="拖动调整高度" />
          <div onPointerDown={e => handleFloatResizeStart(e, 'xy')} className="absolute right-0 bottom-0 w-6 h-6 z-50 cursor-nwse-resize flex items-end justify-end p-0.5" title="拖动调整窗口大小">
            <svg viewBox="0 0 16 16" className="w-4 h-4 text-stone-400"><path d="M14 6 L6 14 M14 10 L10 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </div>
        </>
      )}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调节面板宽度"
        title="拖动调节宽度，双击恢复默认"
        onPointerDown={handlePanelResizeStart}
        onDoubleClick={() => {
          setPanelWidth(PANEL_DEFAULT_WIDTH);
          savePanelWidth(PANEL_DEFAULT_WIDTH);
        }}
        className={`${floatRect ? 'hidden' : 'hidden md:block'} absolute -left-1 top-0 h-full w-2 z-30 cursor-col-resize group/resize`}
      >
        <div className={`mx-auto h-full w-0.5 transition-colors ${isResizingPanel ? 'bg-[#B28C5A]' : 'bg-transparent group-hover/resize:bg-[#B28C5A]/60'}`} />
      </div>
      {/* Panel Header */}
      <div
        onPointerDown={handleHeaderDragStart}
        onDoubleClick={e => {
          if (floatRect && !(e.target as HTMLElement).closest('button, select, input, textarea')) dockAgentPanel();
        }}
        title={floatRect ? '拖动可移动对话窗口，双击标题栏停靠回右侧' : '拖动标题栏可把对话窗口拖成悬浮窗'}
        className={`${mobile ? 'px-3 py-2' : 'p-4 md:p-5 md:cursor-grab active:cursor-grabbing'} border-b border-[#E5E0D8] bg-white/80 backdrop-blur-md flex flex-wrap items-center justify-between gap-x-3 gap-y-2 shrink-0`}
      >
        <div className={`${mobile ? 'hidden' : 'flex'} items-center gap-3 shrink-0`}>
          <div className="w-9 h-9 rounded-2xl bg-[#F9F5EF] text-[#B28C5A] flex items-center justify-center border border-[#E5E0D8] shadow-sm shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif font-bold text-base text-[#2C2A29] whitespace-nowrap">
              视觉企划智能体
            </h2>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="text-[11px] font-medium text-stone-500 whitespace-nowrap">
                {agentRun?.plan ? '全案企划已就绪' : activeDna ? 'DNA 已接入' : '工作区已就绪'}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 min-w-0 ml-auto">
          {floatRect && (
            <button
              type="button"
              onClick={dockAgentPanel}
              className="text-[10px] font-bold px-2 py-1 rounded-lg border border-[#E5E0D8] bg-white text-stone-600 hover:text-[#8C6F43] hover:border-[#B28C5A]/50 transition-colors cursor-pointer whitespace-nowrap"
              title="停靠回右侧"
            >
              停靠
            </button>
          )}
          {/* Agent G Model Selector */}
          <select
            value={currentConversation?.model || 'gpt-6'}
            onChange={(e) => onChangeConversationModel?.(e.target.value)}
            className="text-[10px] font-bold bg-[#FAF8F5] text-[#8C6F43] hover:text-[#B28C5A] px-2 py-1 rounded-lg border border-[#B28C5A]/40 outline-none max-w-[150px] truncate cursor-pointer transition-colors"
            title="选择 Agent G 思考与推理模型"
          >
            <option value="gpt-6">👑 GPT-6 Astra</option>
            <option value="gpt-6.1-sol">🧠 GPT-6.1 Sol</option>
            <option value="gemini-3.6-flash">⚡ Gemini 3 Flash</option>
          </select>

          {conversationsList.length > 0 && onSelectConversation && (
            <ConversationSwitcher
              conversations={conversationsList}
              currentId={currentConversation?.id}
              onSelect={onSelectConversation}
              onDelete={ids => onDeleteConversations?.(ids)}
            />
          )}
          {onCreateNewConversation && (
            <button
              onClick={onCreateNewConversation}
              className="text-[10px] bg-[#F9F5EF] text-[#B28C5A] hover:bg-[#B28C5A] hover:text-white px-2.5 py-1 rounded-full font-bold border border-[#E5E0D8]/60 transition-colors whitespace-nowrap shrink-0"
              title="开启全新对话"
            >
              + 新建会话
            </button>
          )}
          {!mobile && <button
            type="button"
            onClick={() => setIsPanelCollapsed(true)}
            className="p-1.5 text-stone-500 hover:text-stone-800 hover:bg-[#F4EFE6] rounded-xl transition-colors"
            title="折叠面板，收起留出画布空间"
          >
            <ChevronRight className="w-4 h-4" />
          </button>}
        </div>
      </div>

      {/* Fixed Functional Lanes Tab Bar */}
      <div className="grid grid-cols-4 bg-[#F4EFE6] p-1 border-b border-[#E5E0D8] shrink-0 text-xs font-bold">
        {AGENT_PANEL_TABS.map(tab => {
          const waitingForPlan = tab.needsPlan && !hasPlan;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-2 text-center rounded-lg transition-all flex items-center justify-center gap-1 ${
                activeTab === tab.id
                  ? 'bg-white text-[#2C2A29] shadow-xs border border-[#E5E0D8]'
                  : waitingForPlan
                  ? 'text-stone-400 hover:text-stone-600'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
              title={waitingForPlan ? `${tab.hint}（需先生成详情页企划）` : tab.hint}
            >
              <tab.icon className={`w-3.5 h-3.5 ${waitingForPlan && activeTab !== tab.id ? 'text-stone-400' : 'text-[#B28C5A]'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Unified Scrollable Main Content Area */}
      <div ref={bodyScrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4 custom-scrollbar">
        {/* Hidden File Input for Image Upload */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="image/png, image/jpeg, image/jpg, image/webp"
          className="hidden"
        />

        {/* Lane 1: Setup & Planning Configuration (企划配置) */}
        {activeTab === 'setup' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#2C2A29] flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-[#B28C5A]" />
                产品主图与全案企划调参
              </span>
              <span className="text-[10px] text-stone-500 font-mono">Lane 1 · Setup</span>
            </div>

            {/* Product Photo Upload & DNA Card */}
            {(() => {
              // 企划对象是画布上的非主产品图时，卡片显示那张图和它自己的 DNA，避免看着主产品图做别的产品的企划
              const targetNode = planProductNodeId ? nodes?.find(n => n.id === planProductNodeId && n.data?.imageUrl) : undefined;
              if (targetNode) {
                const tData: any = targetNode.data || {};
                const tDna: any = tData.dna;
                const dnaBadge = tData.dnaStatus === 'analyzing'
                  ? { text: 'DNA 提取中', cls: 'text-amber-700 bg-amber-50 border-amber-200' }
                  : tData.dnaStatus === 'error'
                    ? { text: 'DNA 提取失败', cls: 'text-rose-600 bg-rose-50 border-rose-200' }
                    : tDna
                      ? { text: '独立 DNA', cls: 'text-emerald-600 bg-emerald-50 border-emerald-200' }
                      : { text: '生成时自动提取 DNA', cls: 'text-stone-500 bg-stone-50 border-stone-200' };
                return (
                  <div className="p-3 bg-white rounded-2xl border-2 border-[#B28C5A]/60 shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-[#2C2A29]">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#B28C5A]" />
                        企划产品：画布上选中的产品图
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-md border font-mono ${dnaBadge.cls}`}>{dnaBadge.text}</span>
                    </div>
                    <div className="relative w-full h-32 bg-stone-100 rounded-xl overflow-hidden border border-[#E5E0D8] flex items-center justify-center">
                      <img src={tData.imageUrl as string} alt={tData.fileName || '产品图'} className="w-full h-full object-contain p-2" />
                    </div>
                    {tDna && (
                      <div className="text-[10px] text-stone-600 leading-relaxed line-clamp-2">
                        <span className="font-bold text-[#8C6F43]">DNA</span>{' '}
                        {[tDna.primaryColor, tDna.subcategory || tDna.category, Array.isArray(tDna.materials) ? tDna.materials.slice(0, 2).join('、') : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[10px] text-stone-500 pt-1">
                      <span className="truncate font-mono">{tData.fileName || '产品图'}</span>
                      {onResetPlanProduct && (
                        <button type="button" onClick={onResetPlanProduct} className="shrink-0 text-[#B28C5A] hover:underline font-bold">
                          改用主产品图
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const imgNode =
                nodes?.find(n => n.id === 'img-node-1' || n.id === 'product-image-node-1') ||
                nodes?.find(n => n.type === 'productImageNode' || n.type === 'productImage');
              const hasImage = !!imgNode?.data?.imageUrl;
              const imageUrl = imgNode?.data?.imageUrl as string;
              const fileName = (imgNode?.data?.fileName as string) || 'product_photo.jpg';

              if (hasImage && uploadState === 'completed') {
                return (
                  <div className="p-3 bg-white rounded-2xl border border-[#E5E0D8] shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-[#2C2A29]">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        {planProductLabel ? '企划产品：主产品图' : '产品主角图已接入'}
                      </span>
                      <span className="text-[10px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 font-mono">
                        DNA 已同步
                      </span>
                    </div>

                    <div className="relative w-full h-32 bg-stone-100 rounded-xl overflow-hidden border border-[#E5E0D8] flex items-center justify-center group">
                      <img src={imageUrl} alt={fileName} className="w-full h-full object-contain p-2" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-3 py-1.5 bg-[#B28C5A] hover:bg-[#9E7A4A] text-white rounded-lg text-xs font-bold shadow-md flex items-center gap-1"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>更换主角图</span>
                        </button>
                      </div>
                    </div>

                    {activeDna && (
                      <div className="text-[10px] text-stone-600 leading-relaxed line-clamp-2">
                        <span className="font-bold text-[#8C6F43]">DNA</span>{' '}
                        {[activeDna.primaryColor, activeDna.subcategory || activeDna.category, Array.isArray(activeDna.materials) ? activeDna.materials.slice(0, 2).join('、') : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[10px] text-stone-500 pt-1">
                      <span className="truncate max-w-[180px] font-mono">{fileName}</span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[#B28C5A] hover:underline font-bold flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" />
                        <span>重新上传</span>
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  onClick={() => {
                    if (uploadState !== 'uploading' && uploadState !== 'analyzing') {
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file && onUploadFile) {
                      onUploadFile(file);
                    }
                  }}
                  className={`p-4 rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center cursor-pointer group ${
                    uploadState === 'uploading' || uploadState === 'analyzing'
                      ? 'border-amber-300 bg-amber-50/40 cursor-wait'
                      : 'border-[#E5E0D8] bg-white/70 hover:bg-white hover:border-[#B28C5A]'
                  }`}
                >
                  {uploadState === 'uploading' && (
                    <div className="flex flex-col items-center py-2">
                      <Loader2 className="w-8 h-8 text-[#B28C5A] animate-spin mb-2" />
                      <p className="text-xs font-bold text-[#2C2A29]">正在上传产品主图...</p>
                    </div>
                  )}

                  {uploadState === 'analyzing' && (
                    <div className="flex flex-col items-center py-2">
                      <Sparkles className="w-8 h-8 text-[#B28C5A] animate-pulse mb-2" />
                      <p className="text-xs font-bold text-[#2C2A29]">正在解析 DNA 视觉特征...</p>
                      <p className="text-[10px] text-stone-400 mt-0.5">提取造型、色彩与材质纹理</p>
                    </div>
                  )}

                  {uploadState !== 'uploading' && uploadState !== 'analyzing' && (
                    <>
                      <div className="w-10 h-10 rounded-2xl bg-[#F9F5EF] text-[#B28C5A] flex items-center justify-center mb-2 group-hover:scale-105 transition-transform border border-[#E5E0D8]/60">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-[#2C2A29] mb-0.5">
                        {uploadState === 'completed' ? '重新上传产品主角图' : '点击/拖拽上传产品主角图'}
                      </p>
                      <p className="text-[10px] text-stone-400">支持 PNG, JPG, WEBP · 支持 Ctrl+V 粘贴</p>
                    </>
                  )}
                </div>
              );
            })()}

            {/* Plan Settings Card */}
            <div className="p-4 bg-[#F9F5EF] rounded-2xl border border-[#B28C5A]/40 shadow-sm space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-5 h-5 text-[#B28C5A]" />
                  <div>
                    <h4 className="font-bold text-xs text-[#2C2A29]">{planScreenCount || 1} 屏{planScreenCount === 1 ? '单图' : '全案'}爆款详情页策划</h4>
                    <p className="text-[10px] text-stone-500">基于产品 DNA 与行业大模型策划视角分布</p>
                  </div>
                </div>
                {savedPresets.length > 0 && (
                  <div className="relative" ref={presetDropdownRef}>
                    <button
                      type="button"
                      onPointerDown={e => e.stopPropagation()}
                      onMouseDown={e => e.stopPropagation()}
                      onClick={() => setIsPresetDropdownOpen(prev => !prev)}
                      className="flex items-center gap-1.5 text-[10px] font-bold text-[#8C6F43] bg-white px-2.5 py-1.5 rounded-lg border border-[#B28C5A]/40 hover:border-[#B28C5A] hover:bg-[#FAF8F5] shadow-2xs transition-all active:scale-95 cursor-pointer"
                      title="展开选择企划预设库"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#B28C5A]" />
                      <span>企划预设库</span>
                      <ChevronDown className={`w-3 h-3 text-[#B28C5A] transition-transform duration-200 ${isPresetDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isPresetDropdownOpen && (
                      <div
                        onPointerDown={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1.5 w-84 bg-white border border-[#B28C5A]/40 rounded-xl shadow-2xl p-2.5 z-50 space-y-1.5 animate-fadeIn"
                      >
                        <div className="text-[10px] font-bold text-stone-500 px-1 pb-1.5 border-b border-stone-100 flex items-center justify-between">
                          <span className="flex items-center gap-1 text-[#8C6F43]">
                            <Bookmark className="w-3 h-3 text-[#B28C5A]" />
                            已保存企划预设 ({savedPresets.length})
                          </span>
                          <span className="text-[9px] text-stone-400">点击立即套用</span>
                        </div>
                        <div className="max-h-60 overflow-y-auto space-y-1 pr-0.5">
                          {savedPresets.map(preset => (
                            <div
                              key={preset.id}
                              onPointerDown={e => e.stopPropagation()}
                              onMouseDown={e => e.stopPropagation()}
                              onClick={() => {
                                handleUpdatePrompt(preset.text, {
                                  mode: 'replace',
                                  scrollIntoView: true,
                                  feedback: `✓ 已应用预设「${preset.name}」`
                                });
                                if (preset.text.includes('4:3')) {
                                  setPlanAspectRatio?.('4:3');
                                  setPlanScreenCount?.(1);
                                }
                                setIsPresetDropdownOpen(false);
                              }}
                              className="p-2 rounded-lg hover:bg-[#F9F5EF] border border-transparent hover:border-[#B28C5A]/20 cursor-pointer text-[10px] flex items-start justify-between group/item transition-colors"
                            >
                              <div className="truncate flex-1 min-w-0 pr-1.5">
                                <div className="flex items-center gap-1">
                                  <span className="font-bold text-[#2C2A29] block truncate">{preset.name}</span>
                                  {preset.id === 'p0' && (
                                    <span className="text-[8px] bg-[#B28C5A]/15 text-[#8C6F43] font-bold px-1 rounded shrink-0">4:3推荐</span>
                                  )}
                                </div>
                                <span className="text-stone-400 block truncate text-[9px] mt-0.5">{preset.text}</span>
                              </div>
                              <button
                                type="button"
                                onPointerDown={e => e.stopPropagation()}
                                onMouseDown={e => e.stopPropagation()}
                                onClick={(e) => handleDeletePreset(preset.id, e)}
                                className="text-stone-300 hover:text-rose-500 p-1 opacity-0 group-hover/item:opacity-100 transition-opacity shrink-0"
                                title="删除此预设"
                              >
                                <Trash className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {/* Large Textarea Prompt Input */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-stone-600">全案爆款企划方向 & 需求提示词</span>
                      {promptToast && (
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full animate-fadeIn flex items-center gap-0.5">
                          <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                          {promptToast}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onPointerDown={e => e.stopPropagation()}
                      onMouseDown={e => e.stopPropagation()}
                      onClick={() => setShowSavePresetModal(!showSavePresetModal)}
                      disabled={!(promptValue || planTargetAudience)?.trim()}
                      className="text-[10px] font-bold text-[#B28C5A] hover:text-[#8C6F43] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <Save className="w-3 h-3" />
                      <span>保存为预设</span>
                    </button>
                  </div>

                  {showSavePresetModal && (
                    <div className="flex items-center gap-1.5 bg-white p-2 rounded-lg border border-[#B28C5A]/40 shadow-sm animate-fadeIn">
                      <input
                        type="text"
                        placeholder="给此企划预设起个名字..."
                        value={presetNameInput}
                        onChange={e => setPresetNameInput(e.target.value)}
                        className="flex-1 text-[11px] px-2 py-1 border border-stone-200 rounded outline-none focus:border-[#B28C5A]"
                      />
                      <button
                        type="button"
                        onPointerDown={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                        onClick={handleSaveCurrentPreset}
                        className="px-2.5 py-1 bg-[#B28C5A] text-white text-[10px] font-bold rounded hover:bg-[#8C6F43] cursor-pointer"
                      >
                        确认保存
                      </button>
                    </div>
                  )}

                  <div className="relative">
                    <textarea
                      ref={textareaRef}
                      rows={4}
                      onPointerDown={e => e.stopPropagation()}
                      onMouseDown={e => e.stopPropagation()}
                      placeholder="请输入你的全案企划想法（例如：根据这款沙发，做创意海报。中文标题，设计灵感来源，色调，场景，排版。电影级远景/中景层次感，颜色和谐，带两只同款图案靠枕。需出现扶手设计、拉皱背靠、方形沙发脚的设计解析...）"
                      value={promptValue}
                      onChange={e => {
                        const val = e.target.value;
                        setPromptValue(val);
                        setPlanTargetAudience?.(val);
                      }}
                      className={`nodrag nopan w-full rounded-xl border bg-white p-3 text-xs text-[#2C2A29] outline-none placeholder-stone-400 leading-relaxed resize-y min-h-[96px] transition-all duration-300 ${
                        isPromptHighlighted
                          ? 'border-[#B28C5A] ring-2 ring-[#B28C5A]/40 bg-[#FFFDF9] shadow-md'
                          : 'border-[#E5E0D8] focus:border-[#B28C5A]'
                      }`}
                    />
                    {Boolean(promptValue) && (
                      <button
                        type="button"
                        onPointerDown={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                        onClick={() => handleUpdatePrompt('', { mode: 'replace', feedback: '已清空提示词' })}
                        className="absolute right-2 bottom-2 text-[9px] text-stone-400 hover:text-rose-500 bg-white/80 hover:bg-white border border-stone-200 px-1.5 py-0.5 rounded shadow-2xs transition-colors cursor-pointer"
                        title="清空输入框"
                      >
                        清空
                      </button>
                    )}
                  </div>

                  {/* Intelligent Physical Constraint & Layout Grounding Badges */}
                  {Boolean(promptValue) && (
                    <div className="flex flex-wrap items-center gap-1.5 p-2 bg-stone-50/90 rounded-xl border border-stone-200/70 text-[9px] animate-fadeIn">
                      <div className="flex items-center gap-1 font-bold text-[#8C6F43] mr-0.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#B28C5A]" />
                        <span>AI 视觉约束门禁：</span>
                      </div>
                      {promptValue.includes('4:3') && (
                        <span className="bg-[#B28C5A]/10 text-[#8C6F43] border border-[#B28C5A]/30 px-1.5 py-0.5 rounded-full font-medium">
                          📐 4:3 比例锁定
                        </span>
                      )}
                      {(promptValue.includes('隐藏') || promptValue.includes('矮脚') || promptValue.includes('低位')) && (
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-full font-medium">
                          🔒 隐形矮脚真值锁定（严禁高脚）
                        </span>
                      )}
                      {(promptValue.includes('3个') || promptValue.includes('3大') || promptValue.includes('3 个') || promptValue.includes('三个')) && (
                        <span className="bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 rounded-full font-medium">
                          🔍 3大工艺细节解析
                        </span>
                      )}
                      {promptValue.includes('茶几') && (
                        <span className="bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded-full font-medium">
                          ☕ 前方茶几呼应
                        </span>
                      )}
                      {(promptValue.includes('抱枕') || promptValue.includes('靠枕')) && (
                        <span className="bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.5 rounded-full font-medium">
                          🛋️ 双同款抱枕
                        </span>
                      )}
                      {(promptValue.includes('四字') || promptValue.includes('标题')) && (
                        <span className="bg-stone-200/80 text-stone-700 px-1.5 py-0.5 rounded-full font-medium">
                          🏷️ 四字标题与灵感排版
                        </span>
                      )}
                      {(promptValue.includes('严禁') || promptValue.includes('负面')) && (
                        <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded-full font-medium">
                          🛡️ 结构防篡改门禁生效
                        </span>
                      )}
                    </div>
                  )}

                  {/* Preset Tags Click to Insert */}
                  <div className="flex flex-wrap gap-1 pt-1">
                    <span className="text-[9px] font-bold text-stone-400 self-center mr-0.5">快捷添加：</span>
                    {[
                      { label: '📐 4:3结构真值', text: '4:3画幅，主图原品外轮廓/扶手/靠背/隐形矮脚严格一致，严禁改款改脚，底部3个细节解析模块（扶手、分段靠背、低位隐藏脚）。' },
                      { label: '🎬 电影级视效', text: '电影级空间场景，远景与中景有丰富空间纵深与层次感，具备高雅艺术感。' },
                      { label: '🛋️ 扶手/背靠/隐藏脚解析', text: '海报底部出现扶手线条设计、拉皱靠背背搭、低位隐藏脚的真实工艺结构解构。' },
                      { label: '🎨 双同款图案抱枕', text: '沙发上摆放两个款式相同带有精致图案的靠枕，调性和谐。' },
                      { label: '🏷️ 中文标题与灵感', text: '主图需包含四字中文主标题、设计灵感来源、美学调性色盘与高级排版。' },
                      { label: '🌾 莫兰迪低饱和色调', text: '莫兰迪低饱和温润光影，质感皮艺与自然温润氛围。' }
                    ].map((tag, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onPointerDown={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                        onClick={() => handleUpdatePrompt(tag.text, { mode: 'append', scrollIntoView: false, feedback: `✓ 已添加「${tag.label}」` })}
                        className="text-[9px] bg-white hover:bg-[#FAF8F5] text-stone-600 border border-[#E5E0D8] hover:border-[#B28C5A]/50 px-1.5 py-0.5 rounded-full transition-all active:scale-95 cursor-pointer shadow-2xs"
                      >
                        {tag.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* VectorEngine Market & Competitor Reference Search Grounding */}
                <div className="pt-2.5 pb-1 border-t border-[#E5E0D8]/60 space-y-2">
                  <div className="flex items-center justify-between bg-stone-50/80 p-2.5 rounded-xl border border-stone-200/80">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={planEnableSearch}
                        onChange={e => setPlanEnableSearch?.(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-[#B28C5A] border-stone-300 focus:ring-[#B28C5A] accent-[#B28C5A] cursor-pointer"
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-[#B28C5A]" />
                          <span className="text-[11px] font-bold text-stone-800">
                            联网检索行业竞品参考 (VectorEngine 实时搜索)
                          </span>
                        </div>
                        <p className="text-[9px] text-stone-500 mt-0.5">
                          追溯顾家、乐至宝等行业品牌最新爆款命名（如赫兹、云舒等）、色调、场景与排版构思
                        </p>
                      </div>
                    </label>
                    <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full ${planEnableSearch ? 'bg-[#B28C5A]/10 text-[#8C6F43] border border-[#B28C5A]/30' : 'bg-stone-200/60 text-stone-400'}`}>
                      {planEnableSearch ? '已启用' : '未开启'}
                    </span>
                  </div>

                  {planEnableSearch && (
                    <div className="p-3 bg-white rounded-xl border border-[#B28C5A]/30 shadow-xs space-y-2.5 animate-fadeIn">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-stone-700">检索关键词 / 调研焦点：</span>
                          <span className="text-stone-400 text-[9px]">基于 Google Search 实时知识检索</span>
                        </div>
                        <input
                          type="text"
                          value={planSearchKeywords}
                          onChange={e => setPlanSearchKeywords?.(e.target.value)}
                          placeholder="例如：顾家家居、乐至宝最新爆款沙发命名(如赫兹、云舒)、流行色调、场景布景与排版"
                          className="w-full text-[11px] px-2.5 py-1.5 bg-[#FAF8F5] border border-stone-200 rounded-lg outline-none focus:border-[#B28C5A] text-stone-700 placeholder-stone-400"
                        />
                      </div>

                      {/* Quick Search Chips */}
                      <div className="flex flex-wrap gap-1">
                        <span className="text-[9px] text-stone-400 self-center">焦点推荐：</span>
                        {[
                          { label: '🏷️ 顾家 (赫兹/云舒/大黑牛)', text: '顾家家居最新爆款沙发命名(赫兹/云舒/大黑牛)与设计灵感来源、材质搭配' },
                          { label: '🛋️ 乐至宝 (功能科技/极致舒适)', text: '乐至宝 La-Z-Boy 最新功能沙发产品命名、零重力人体工学与布景美学' },
                          { label: '🎨 2025-2026 流行色调与皮质', text: '高端家具2025-2026流行色调方案(莫兰迪灰调/复古暖棕/奶油白)与材质表达' },
                          { label: '📐 电影级大片景深与详情排版', text: '现代家具详情页视觉排版特色、中文大标题、灵感来源解析标签与特写构图' }
                        ].map((chip, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setPlanSearchKeywords?.(chip.text)}
                            className="text-[9px] bg-stone-50 hover:bg-[#FAF8F5] text-stone-600 border border-stone-200 hover:border-[#B28C5A]/50 px-1.5 py-0.5 rounded transition-colors text-left"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>

                      {/* Search Trigger Button */}
                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => onSearchMarketReference?.(planSearchKeywords)}
                          disabled={marketSearchLoading}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-900 hover:bg-black text-white text-[10px] font-bold rounded-lg shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                        >
                          {marketSearchLoading ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin text-[#B28C5A]" />
                              <span>正在联网检索行业最新趋势...</span>
                            </>
                          ) : (
                            <>
                              <Search className="w-3 h-3 text-[#B28C5A]" />
                              <span>立即联网检索参考构思</span>
                            </>
                          )}
                        </button>
                        <span className="text-[9px] text-stone-400">
                          生成全案时亦将自动融合
                        </span>
                      </div>

                      {/* Search Result Display */}
                      {marketSearchResult && (
                        <div className="mt-2 p-2.5 bg-[#FAF8F5] border border-[#B28C5A]/30 rounded-lg space-y-2 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-[#8C6F43] flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-[#B28C5A]" />
                              最新检索到的市场与竞品参考构思：
                            </span>
                            <button
                              type="button"
                              onClick={onClearMarketSearchResult}
                              className="text-[9px] text-stone-400 hover:text-stone-600"
                            >
                              清空
                            </button>
                          </div>
                          <div className="max-h-36 overflow-y-auto text-[10px] text-stone-700 leading-relaxed space-y-1.5 pr-1 select-text">
                            {marketSearchResult.split('\n').map((line, lIdx) => (
                              <p key={lIdx} className={line.startsWith('#') ? 'font-bold text-stone-900 mt-1' : ''}>
                                {line}
                              </p>
                            ))}
                          </div>
                          <div className="pt-1.5 border-t border-stone-200/60 flex items-center justify-between flex-wrap gap-1.5">
                            <span className="text-[9px] text-emerald-700 font-medium flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              已获取市场灵感，可一键填入上方需求提示词
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onPointerDown={e => e.stopPropagation()}
                                onMouseDown={e => e.stopPropagation()}
                                onClick={() => {
                                  const inspirationText = extractActionableMarketInspiration(marketSearchResult);
                                  handleUpdatePrompt(inspirationText, {
                                    mode: 'append',
                                    scrollIntoView: true,
                                    feedback: '✓ 已成功填入提炼灵感！'
                                  });
                                }}
                                className="text-[9px] font-bold text-[#8C6F43] hover:text-[#B28C5A] flex items-center gap-1 px-2.5 py-1 bg-white border border-[#B28C5A]/50 rounded-md hover:shadow-xs transition-all cursor-pointer active:scale-95 shadow-2xs"
                                title="智能提炼核心爆款灵感并填入上方需求提示词框"
                              >
                                <Sparkles className="w-2.5 h-2.5 text-[#B28C5A]" />
                                <span>✨ 填入提示词</span>
                              </button>
                              <button
                                type="button"
                                onPointerDown={e => e.stopPropagation()}
                                onMouseDown={e => e.stopPropagation()}
                                onClick={() => {
                                  handleUpdatePrompt(`【市场与竞品参考调研情报】：\n${marketSearchResult.trim()}`, {
                                    mode: 'append',
                                    scrollIntoView: true,
                                    feedback: '✓ 已完整填入市场调研情报！'
                                  });
                                }}
                                className="text-[9px] font-medium text-stone-600 hover:text-stone-900 flex items-center gap-1 px-2 py-1 bg-white border border-stone-200 rounded-md hover:bg-stone-50 transition-all cursor-pointer shadow-2xs"
                                title="将完整调研内容追加到需求提示词框末尾"
                              >
                                <FileText className="w-2.5 h-2.5 text-stone-400" />
                                <span>完整填入</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Upload Style Reference Poster & Reference Document Section */}
                <div className="pt-2 border-t border-[#E5E0D8]/60 space-y-2">
                  <span className="text-[10px] font-bold text-stone-600 block">企划参考资料 (风格调性图 / 企划文档)</span>
                  <div className="grid grid-cols-2 gap-2">
                    {/* Style Reference Image Button */}
                    <div>
                      <input
                        type="file"
                        ref={styleImageInputRef}
                        onChange={handleUploadStyleImage}
                        accept="image/*"
                        multiple
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => styleImageInputRef.current?.click()}
                        className="w-full py-2 px-2 bg-white hover:bg-[#FAF8F5] border border-dashed border-[#B28C5A]/40 rounded-xl text-[10px] font-bold text-stone-600 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#B28C5A]" />
                        <span>上传风格参考海报图 ({styleRefImages.length})</span>
                      </button>
                    </div>

                    {/* Reference Document Button */}
                    <div>
                      <input
                        type="file"
                        ref={docFileInputRef}
                        onChange={handleUploadRefDoc}
                        accept=".txt,.md,.json,.doc,.docx,.pdf"
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => docFileInputRef.current?.click()}
                        className="w-full py-2 px-2 bg-white hover:bg-[#FAF8F5] border border-dashed border-[#B28C5A]/40 rounded-xl text-[10px] font-bold text-stone-600 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#B28C5A]" />
                        <span>{refDocName ? '已载入企划文档' : '上传企划参考文档'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Previews for Uploaded Reference Images */}
                  {styleRefImages.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                      {styleRefImages.map((img, i) => (
                        <div key={i} className="relative w-12 h-12 rounded-lg border border-stone-200 overflow-hidden shrink-0 group">
                          <img src={img} alt="风格参考" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setStyleRefImages(prev => prev.filter((_, idx) => idx !== i))}
                            className="absolute inset-0 bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Preview for Reference Document */}
                  {refDocName && (
                    <div className="flex items-center justify-between p-2 bg-emerald-50/80 border border-emerald-200/80 rounded-lg text-[10px] text-emerald-800">
                      <div className="flex items-center gap-1.5 truncate">
                        <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="font-bold truncate">{refDocName}</span>
                        <span className="text-[9px] text-emerald-600 font-mono">({refDocText?.length || 0} 字)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRefDocName(null);
                          setRefDocText(null);
                        }}
                        className="text-emerald-600 hover:text-emerald-900 ml-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-bold text-stone-600">企划屏数 (对齐生成)</span>
                    <select
                      value={planScreenCount || 1}
                      onChange={e => setPlanScreenCount?.(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-2 py-2 text-[10px] font-bold text-[#2C2A29] outline-none focus:border-[#B28C5A]"
                    >
                      <option value={1}>1 屏 (单图传播)</option>
                      <option value={3}>3 屏 (轻量种草)</option>
                      <option value={4}>4 屏 (核心卖点)</option>
                      <option value={6}>6 屏 (精简详情)</option>
                      <option value={9}>9 屏 (完整全案)</option>
                      <option value={12}>12 屏 (深度全案)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-bold text-stone-600">目标画面比例</span>
                    <select
                      value={planAspectRatio || '4:3'}
                      onChange={e => setPlanAspectRatio?.(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-2 py-2 text-[10px] font-bold text-[#2C2A29] outline-none focus:border-[#B28C5A]"
                    >
                      <option value="1:1">1:1 (电商主图/方图)</option>
                      <option value="3:4">3:4 (小红书/海报竖版)</option>
                      <option value="4:3">4:3 (横版短图/横屏展厅)</option>
                      <option value="9:16">9:16 (手机全屏竖版)</option>
                      <option value="16:9">16:9 (PC横版/宽屏)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-bold text-stone-600">策划 AI 模型</span>
                    <select
                      value={planAgentModel}
                      onChange={event => setPlanAgentModel?.(event.target.value)}
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-2 py-2 text-[10px] text-[#2C2A29] outline-none focus:border-[#B28C5A]"
                    >
                      <option value="gpt-6">GPT-6（旗舰全模态 Astra·最强全案企划）</option>
                      <option value="gpt-6.1-sol">GPT-6.1 Sol（推理强·速度快）</option>
                      <option value="gemini-3.6-flash">Gemini 3 Flash（最快·看图准）</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-bold text-stone-600">思考深度等级</span>
                    <select
                      value={planReasoningEffort}
                      onChange={event => setPlanReasoningEffort?.(event.target.value as 'minimal' | 'low' | 'medium' | 'high')}
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-2 py-2 text-[10px] text-[#2C2A29] outline-none focus:border-[#B28C5A]"
                    >
                      <option value="minimal">极简 (最快)</option>
                      <option value="low">低 (推荐)</option>
                      <option value="medium">中 (标准深度)</option>
                      <option value="high">高 (极深思维链)</option>
                    </select>
                  </label>
                </div>

                {setTemplateA4K && (
                  <label className="flex items-start gap-2 pt-2 border-t border-[#E5E0D8]/60 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(templateA4K)}
                      onChange={event => setTemplateA4K(event.target.checked)}
                      className="mt-0.5 accent-[#B28C5A]"
                    />
                    <span className="text-[10px] leading-snug">
                      <span className="font-bold text-stone-600">4/3 产品海报成品 4K（4096×3072）</span>
                      <span className="block text-stone-400">默认关（成品 2048×1536）。开启后「4/3 产品海报」的主场景按 4K 生成，更慢、可能更耗点。</span>
                    </span>
                  </label>
                )}
              </div>

              {planProductLabel && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F9F5EF] border border-[#E5E0D8] text-[11px]">
                  <span className="min-w-0 truncate text-stone-600">
                    企划产品：<span className="font-bold text-[#8C6F43]">{planProductLabel}</span>
                  </span>
                  <span className="shrink-0 text-stone-400">在画布上点选产品图切换</span>
                </div>
              )}
              <button
                onClick={() => onGenerateNineGridPlan()}
                disabled={isPlanGenerating}
                className="w-full py-3 bg-[#B28C5A] hover:bg-[#9E7A4A] disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
              >
                {isPlanGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>正在生成 {planScreenCount || 1} 屏企划方案...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{agentRun?.plan ? `重新策划 ${planScreenCount || 1} 屏企划` : `生成 ${planScreenCount || 1} 屏企划方案`}</span>
                  </>
                )}
              </button>
            </div>

            {/* Existing Nine Grid Plan Overview if Available */}
            {agentRun?.plan && (
              <div className="p-4 bg-white rounded-2xl border border-[#B28C5A] shadow-sm space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-2">
                  <div className="flex items-center gap-2 text-[#2C2A29]">
                    <LayoutGrid className="w-4 h-4 text-[#B28C5A]" />
                    <span className="font-bold text-xs">当前企划方案总览</span>
                  </div>
                  <span className="text-[10px] font-bold bg-[#10B981]/10 text-[#10B981] px-2 py-0.5 rounded-full font-mono">
                    {agentRun.plan.screens.length} 屏就绪
                  </span>
                </div>
                <div className="space-y-1 text-xs text-stone-700">
                  <p><span className="text-stone-400 font-bold">企划主题：</span>{agentRun.plan.themeTitle}</p>
                  <p><span className="text-stone-400 font-bold">目标受众：</span>{agentRun.plan.targetAudience}</p>
                  <p><span className="text-stone-400 font-bold">视觉调性：</span>{agentRun.plan.overallStyle}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('render')}
                  className="w-full mt-2 py-2 px-3 bg-[#FAF8F5] hover:bg-[#F4EFE6] text-[#8C6F43] border border-[#B28C5A]/40 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#B28C5A]" />
                  <span>前往渲染引擎出图</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Lane 2: Render Engine & Scene Generation (渲染引擎) */}
        {activeTab === 'render' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#2C2A29] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#B28C5A]" />
                渲染引擎与出图控制
              </span>
              <span className="text-[10px] text-stone-500 font-mono">Lane 2 · Render</span>
            </div>

            {!agentRun?.plan ? (
              <>
              {/* 没有企划也能选出图模型：4/3 产品海报、氛围海报都用这里选的模型 */}
              <div className="p-4 bg-white rounded-2xl border border-[#E5E0D8] space-y-2">
                <p className="text-[11px] text-stone-500">「4/3 产品海报」「氛围海报」用这里选的出图模型；GPT 2.6 超时会自动改用 GPT 2.5 重试一次。</p>
                <EngineConfigSelector
                  selectedModel={model}
                  setSelectedModel={setModel}
                  selectedResolution={resolution}
                  setSelectedResolution={setResolution}
                  onPreviewGptImage={onPreviewGptImage}
                  templateA4K={templateA4K}
                  setTemplateA4K={setTemplateA4K}
                />
              </div>
              <div className="p-6 bg-white rounded-2xl border border-[#E5E0D8] text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#F9F5EF] text-[#B28C5A] flex items-center justify-center mx-auto border border-[#E5E0D8]">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-[#2C2A29]">尚未生成视觉企划方案</h3>
                  <p className="text-xs text-stone-500 leading-relaxed max-w-[280px] mx-auto">
                    请先在【企划配置】中上传产品主角图并生成企划，即可在此调度 4 款核心工业模型批量生成画面。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('setup')}
                  className="py-2 px-4 bg-[#B28C5A] hover:bg-[#9E7A4A] text-white rounded-xl text-xs font-bold transition-all shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>前往企划配置</span>
                </button>
              </div>
              </>
            ) : (
              <>
                {/* Scene Selector Pills (分镜快速切换导航条) */}
                {agentRun.plan.screens && agentRun.plan.screens.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-stone-500 font-bold">
                      <span>切换聚焦分镜</span>
                      <span className="font-mono text-[10px] text-[#B28C5A]">
                        当前: 第 {selectedScreen?.screenIndex || selectedSceneIndex || 1} 屏
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
                      {agentRun.plan.screens.map(s => {
                        const isCurrent = (selectedScreen?.screenIndex || selectedSceneIndex || 1) === s.screenIndex;
                        return (
                          <button
                            key={s.screenIndex}
                            type="button"
                            onClick={() => onSelectSceneIndex?.(s.screenIndex)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border shrink-0 flex items-center gap-1 cursor-pointer ${
                              isCurrent
                                ? 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-xs'
                                : 'bg-white text-stone-600 border-[#E5E0D8] hover:border-[#B28C5A]'
                            }`}
                          >
                            <span>第 {s.screenIndex} 屏</span>
                            {generatingScenes?.has(s.screenIndex) && <Loader2 className="w-3 h-3 animate-spin text-amber-300" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Selected Screen Control & Image Generation Card */}
                {selectedScreen && (
                  <div className="p-4 bg-white rounded-2xl border border-[#B28C5A] shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-2">
                      <div className="flex items-center gap-2 text-[#2C2A29]">
                        <Film className="w-4 h-4 text-[#B28C5A]" />
                        <span className="font-bold text-sm">
                          第 {selectedScreen.screenIndex} 屏分镜: {selectedScreen.screenTitle}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold bg-[#10B981]/10 text-[#10B981] px-2 py-0.5 rounded-full">
                        策划就绪
                      </span>
                    </div>

                    <div className="space-y-2 text-xs text-stone-700">
                      <div>
                        <span className="text-[10px] text-stone-400 font-bold block">核心卖点 / 画面目的</span>
                        <p className="font-medium text-[#2C2A29] mt-0.5">{selectedScreen.coreSellingPoint}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 bg-[#FAF8F5] p-2.5 rounded-xl border border-[#E5E0D8]/60">
                        <div>
                          <span className="text-[10px] text-stone-400 block">构图视角</span>
                          <span className="font-bold text-[#2C2A29] block mt-0.5">{selectedScreen.visualComposition}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-stone-400 block">光影氛围</span>
                          <span className="font-bold text-[#2C2A29] block mt-0.5">{selectedScreen.lightingAndAtmosphere}</span>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] text-stone-400 font-bold block">图片生成提示词 (Prompt)</span>
                        <p className="font-mono text-[11px] text-[#2C2A29] bg-[#F9F5EF] p-2 rounded-xl border border-[#E5E0D8] mt-0.5 leading-relaxed">
                          {selectedScreen.promptSuggestion}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E5E0D8]/60 flex items-center justify-between">
                      <span className="text-[11px] text-stone-400">画幅比例: {selectedScreen.aspectRatio || '3:4'}</span>
                      <button
                        onClick={() => onReplanSingleScene(selectedScreen.screenIndex)}
                        disabled={isPlanGenerating}
                        className="flex items-center gap-1 text-xs font-bold text-[#B28C5A] hover:text-[#8C6F43] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>重新策划本屏</span>
                      </button>
                    </div>

                    {/* Image Generation & Review Action Section */}
                    {(() => {
                      const screenIndex = selectedScreen.screenIndex;
                      const isGenerating = generatingScenes?.has(screenIndex);
                      const genImgNode = nodes.find(n => n.id === `gen-img-node-${screenIndex}`);

                      return (
                        <div className="pt-3 border-t border-[#E5E0D8] space-y-3">
                          {/* 4 Models Selector */}
                          <EngineConfigSelector
                            selectedModel={model}
                            setSelectedModel={setModel}
                            selectedResolution={resolution}
                            setSelectedResolution={setResolution}
                            onPreviewGptImage={onPreviewGptImage}
                            templateA4K={templateA4K}
                            setTemplateA4K={setTemplateA4K}
                          />

                          {/* Image Generation Trigger Buttons */}
                          <div className="flex gap-2 w-full mt-4">
                            <button
                              onClick={() => {
                                if (onGenerateSceneImage) {
                                  onGenerateSceneImage(screenIndex);
                                }
                              }}
                              disabled={isGenerating || isPlanGenerating || !hasDna}
                              className="flex-1 py-2 px-3 bg-[#B28C5A] hover:bg-[#8C6F43] active:bg-[#6E5533] text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              {isGenerating ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>生成中...</span>
                                </>
                              ) : (
                                <>
                                  <ImageIcon className="w-3.5 h-3.5" />
                                  <span>生成纯净底图</span>
                                </>
                              )}
                            </button>

                            <button
                              onClick={() => {
                                if (onGenerateSceneImage) {
                                  onGenerateSceneImage(screenIndex, undefined, undefined, undefined, true);
                                }
                              }}
                              disabled={isGenerating || isPlanGenerating}
                              className="flex-1 py-2 px-3 bg-[#2C2A29] hover:bg-[#1A1818] text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              {isGenerating ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>生成中...</span>
                                </>
                              ) : (
                                <>
                                  <Type className="w-3.5 h-3.5 text-[#B28C5A]" />
                                  <span>直接生成带字海报</span>
                                </>
                              )}
                            </button>
                          </div>

                          {onOpenPosterStudio && (
                            <button
                              type="button"
                              onClick={() => onOpenPosterStudio(screenIndex)}
                              className="w-full text-[11px] text-[#8C6F43] hover:text-[#B28C5A] hover:underline text-center pt-1 font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <span>需要全案图层精调？进入海报工坊编辑器</span>
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          )}

                          {!hasDna && (
                            <div className="flex items-start gap-1.5 p-2 bg-amber-50 text-amber-800 rounded-lg text-[11px] border border-amber-200">
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>提示：尚未提取产品 DNA，请前往【企划配置】上传主角图以激活海报生成。</span>
                            </div>
                          )}

                          {/* Show Result & Review controls if generated */}
                          {genImgNode?.data && (
                            <div className="p-3 bg-[#FAF8F5] rounded-xl border border-[#E5E0D8] space-y-2.5 text-xs">
                              <div className="flex items-center justify-between font-bold text-[#2C2A29]">
                                <span className="flex items-center gap-1.5 text-xs">
                                  <Sparkles className="w-3.5 h-3.5 text-[#B28C5A]" />
                                  <span>渲染图 review (v{genImgNode.data.version || 1})</span>
                                </span>
                                {genImgNode.data.reviewStatus === 'approved' && (
                                  <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> 已通过
                                  </span>
                                )}
                                {genImgNode.data.reviewStatus === 'rejected' && (
                                  <span className="text-[10px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <XCircle className="w-3 h-3" /> 未通过
                                  </span>
                                )}
                                {genImgNode.data.reviewStatus === 'pendingReview' && (
                                  <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                                    <Clock className="w-3 h-3" /> 待审核
                                  </span>
                                )}
                              </div>

                              <div
                                className="relative rounded-lg overflow-hidden border border-[#E5E0D8] max-h-[220px] bg-stone-200 flex items-center justify-center"
                                style={{ aspectRatio: getCssAspectRatio(genImgNode.data.aspectRatio as string) }}
                              >
                                <img
                                  src={genImgNode.data.imageUrl as string}
                                  alt={`分镜 #${screenIndex} 渲染结果`}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                                <PosterTypographyOverlay
                                  screenTitle={(genImgNode.data.screenTitle as string) || `第 ${screenIndex} 屏`}
                                  coreSellingPoint={(genImgNode.data.coreSellingPoint as string) || (genImgNode.data.screenTitle as string)}
                                  themeTitle={(genImgNode.data.themeTitle as string) || '敏华全案企划'}
                                  sceneIndex={screenIndex}
                                  imageUrl={genImgNode.data.imageUrl as string}
                                  defaultVisible={false}
                                />
                              </div>

                              {/* Review Action Buttons */}
                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  onClick={() => onApproveSceneImage?.(screenIndex)}
                                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                                    genImgNode.data.reviewStatus === 'approved'
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  <ThumbsUp className="w-3.5 h-3.5" />
                                  <span>通过标绿</span>
                                </button>

                                <button
                                  onClick={() => {
                                    const reason = prompt('请输入该屏画面需要修改或优化的反馈意见：', feedbackInput);
                                    if (reason && reason.trim()) {
                                      onRejectSceneImage?.(screenIndex, reason.trim());
                                    }
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                                    genImgNode.data.reviewStatus === 'rejected'
                                      ? 'bg-rose-600 text-white border-rose-600'
                                      : 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  <ThumbsDown className="w-3.5 h-3.5" />
                                  <span>标记问题</span>
                                </button>
                              </div>

                              {/* Feedback Re-generate Trigger */}
                              {genImgNode.data.reviewStatus === 'rejected' && (
                                <div className="space-y-1.5 pt-1 border-t border-[#E5E0D8]">
                                  <span className="text-[10px] text-rose-700 font-bold block">
                                    修改意见: {genImgNode.data.reviewFeedback || '细节需调整'}
                                  </span>
                                  <button
                                    onClick={() => {
                                      if (onGenerateSceneImage) {
                                        onGenerateSceneImage(screenIndex, genImgNode.data.reviewFeedback as string);
                                      }
                                    }}
                                    disabled={isGenerating}
                                    className="w-full py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>根据反馈重新生成本屏</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* C3B Primary Entry Button & Batch Task Queue Control Panel */}
                <div className="p-4 bg-white rounded-2xl border border-[#E5E0D8] shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-[#B28C5A]" />
                      <span className="font-bold text-xs text-[#2C2A29]">全案受控批量并发任务队列 (Max=2)</span>
                    </div>
                    {batchState?.status && (
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#FAF8F5] border border-[#E5E0D8] text-stone-700">
                        {batchState.status === 'running' && '运行中'}
                        {batchState.status === 'paused' && '已暂停'}
                        {batchState.status === 'completed' && '全部完成'}
                        {batchState.status === 'partial_failed' && '有失败项'}
                        {batchState.status === 'cancelled' && '已取消'}
                      </span>
                    )}
                  </div>

                  <button
                    onClick={() => onTriggerBatchMissingModal?.()}
                    disabled={batchState?.status === 'running'}
                    className="w-full py-2.5 px-4 bg-[#B28C5A] hover:bg-[#8C6F43] active:bg-[#6E5532] text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {batchState?.status === 'running' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>全案批量生成进行中...</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-4 h-4" />
                        <span>生成缺失画面 (全案受控队列)</span>
                      </>
                    )}
                  </button>

                  {/* Batch Queue Details if Running or Has Items */}
                  {(batchState || queueItems.length > 0) && (
                    <div className="pt-2 border-t border-[#E5E0D8] space-y-2">
                      <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                        <div className="bg-[#FAF8F5] p-1.5 rounded-lg border border-[#E5E0D8]">
                          <span className="text-stone-400 block">排队中</span>
                          <span className="font-bold text-stone-700 font-mono">
                            {queueItems.filter(i => i.status === 'queued' || i.status === 'pending').length}
                          </span>
                        </div>
                        <div className="bg-[#FAF8F5] p-1.5 rounded-lg border border-amber-200">
                          <span className="text-amber-600 block">生成中</span>
                          <span className="font-bold text-amber-700 font-mono">
                            {queueItems.filter(i => i.status === 'generating').length}
                          </span>
                        </div>
                        <div className="bg-[#FAF8F5] p-1.5 rounded-lg border border-emerald-200">
                          <span className="text-emerald-600 block">已完成</span>
                          <span className="font-bold text-emerald-700 font-mono">
                            {queueItems.filter(i => i.status === 'success').length}
                          </span>
                        </div>
                        <div className="bg-[#FAF8F5] p-1.5 rounded-lg border border-rose-200">
                          <span className="text-rose-600 block">失败</span>
                          <span className="font-bold text-rose-700 font-mono">
                            {queueItems.filter(i => i.status === 'failed').length}
                          </span>
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex items-center gap-1.5 pt-1">
                        {batchState?.status === 'running' ? (
                          <button
                            onClick={() => onPauseBatch?.()}
                            className="flex-1 py-1.5 px-2 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border border-amber-300 transition-colors cursor-pointer"
                          >
                            <Pause className="w-3 h-3" />
                            <span>暂停队列</span>
                          </button>
                        ) : batchState?.status === 'paused' ? (
                          <button
                            onClick={() => onResumeBatch?.()}
                            className="flex-1 py-1.5 px-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border border-emerald-300 transition-colors cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>继续队列</span>
                          </button>
                        ) : null}

                        {queueItems.some(i => i.status === 'queued' || i.status === 'pending' || i.status === 'generating') && (
                          <button
                            onClick={() => onCancelBatch?.()}
                            className="flex-1 py-1.5 px-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border border-stone-300 transition-colors cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>取消排队</span>
                          </button>
                        )}

                        {queueItems.some(i => i.status === 'failed') && (
                          <button
                            onClick={() => onRetryFailedBatch?.()}
                            className="flex-1 py-1.5 px-2 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border border-rose-300 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>重试失败项</span>
                          </button>
                        )}
                      </div>

                      {/* Scene Queue Grid Detail */}
                      <div className="space-y-1 text-[10px] max-h-36 overflow-y-auto pt-1 border-t border-[#E5E0D8]/60">
                        {queueItems.map(item => (
                          <div
                            key={item.sceneNumber}
                            className="flex items-center justify-between p-1.5 bg-[#FAF8F5] rounded-lg border border-[#E5E0D8]"
                          >
                            <span className="font-bold text-[#2C2A29]">第 {item.sceneNumber} 屏分镜</span>
                            <div className="flex items-center gap-1">
                              {item.status === 'generating' && (
                                <span className="text-amber-700 font-medium flex items-center gap-1">
                                  <Loader2 className="w-3 h-3 animate-spin" /> 生成中...
                                </span>
                              )}
                              {item.status === 'queued' && <span className="text-stone-400">排队中</span>}
                              {item.status === 'pending' && <span className="text-stone-400 font-mono">待处理</span>}
                              {item.status === 'success' && (
                                <span className="text-emerald-600 font-bold flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> 已完成
                                </span>
                              )}
                              {item.status === 'failed' && (
                                <span className="text-rose-600 font-bold flex items-center gap-1" title={item.error?.message}>
                                  <XCircle className="w-3 h-3" /> 失败
                                </span>
                              )}
                              {item.status === 'cancelled' && <span className="text-stone-400">已取消</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Selected GeneratedImageNode Detailed Inspector */}
                {genImgData && selectedNodeId?.startsWith('gen-img-node-') && (
                  <div className="p-4 bg-white rounded-2xl border border-[#B28C5A] shadow-md space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-2">
                      <div className="flex items-center gap-2 text-[#2C2A29]">
                        <ImageIcon className="w-4 h-4 text-[#B28C5A]" />
                        <span className="font-bold text-sm">
                          第 {genImgData.sceneIndex} 屏渲染结果 (v{genImgData.version || 1})
                        </span>
                      </div>
                      {genImgData.reviewStatus === 'approved' && (
                        <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> 已通过
                        </span>
                      )}
                      {genImgData.reviewStatus === 'rejected' && (
                        <span className="text-[10px] font-bold bg-rose-100 text-rose-800 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                          <XCircle className="w-3 h-3" /> 未通过
                        </span>
                      )}
                      {genImgData.reviewStatus === 'pendingReview' && (
                        <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                          <Clock className="w-3 h-3" /> 待人审
                        </span>
                      )}
                    </div>

                    <div
                      className="relative w-full rounded-xl overflow-hidden border border-[#E5E0D8] bg-stone-100 shadow-inner group flex items-center justify-center"
                      style={{ aspectRatio: getCssAspectRatio(genImgData.aspectRatio as string) }}
                    >
                      <img
                        src={genImgData.imageUrl as string}
                        alt={genImgData.screenTitle as string}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur-md text-white text-[10px] px-2.5 py-1 rounded-full font-mono">
                        {genImgData.aspectRatio || '3:4'} · {genImgData.dimensions || '1024x1365'}
                      </div>
                    </div>

                    <div className="space-y-2 text-xs text-stone-700 bg-[#FAF8F5] p-3 rounded-xl border border-[#E5E0D8]/80">
                      <div>
                        <span className="text-[10px] text-stone-400 font-bold block">分镜主题</span>
                        <p className="font-bold text-[#2C2A29]">{genImgData.screenTitle as string}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-[#E5E0D8]/60">
                        <div>
                          <span className="text-[10px] text-stone-400 block">生成模型</span>
                          <span className="font-semibold text-[#2C2A29] truncate block">
                            {(genImgData.model as string) || 'openai/gpt-image-2'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-stone-400 block">服务通道</span>
                          <span className="font-semibold text-[#2C2A29] truncate block">
                            {(genImgData.provider as string) || 'OpenAI Direct API'}
                          </span>
                        </div>
                      </div>

                      <div className="pt-1 border-t border-[#E5E0D8]/60">
                        <span className="text-[10px] text-stone-400 font-bold block">完整图片生成 Prompt</span>
                        <p className="font-mono text-[10px] leading-relaxed text-[#2C2A29] bg-white p-2 rounded-lg border border-[#E5E0D8] max-h-24 overflow-y-auto mt-0.5">
                          {genImgData.prompt as string}
                        </p>
                      </div>

                      {genImgData.negativePrompt && (
                        <div className="pt-1 border-t border-[#E5E0D8]/60">
                          <span className="text-[10px] text-stone-400 font-bold block">负面约束 (Negative Prompt)</span>
                          <p className="font-mono text-[10px] text-stone-600 bg-white p-1.5 rounded-lg border border-[#E5E0D8] mt-0.5">
                            {genImgData.negativePrompt as string}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#E5E0D8]">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onApproveSceneImage?.(genImgData.sceneIndex as number)}
                          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                            genImgData.reviewStatus === 'approved'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          <ThumbsUp className="w-4 h-4" />
                          <span>标记通过</span>
                        </button>

                        <button
                          onClick={() => {
                            const reason = prompt('请输入该屏画面需要修改或优化的反馈意见：', (genImgData.reviewFeedback as string) || '');
                            if (reason && reason.trim()) {
                              onRejectSceneImage?.(genImgData.sceneIndex as number, reason.trim());
                            }
                          }}
                          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                            genImgData.reviewStatus === 'rejected'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          <ThumbsDown className="w-4 h-4" />
                          <span>标记问题</span>
                        </button>
                      </div>

                      <button
                        onClick={() => {
                          if (onGenerateSceneImage) {
                            onGenerateSceneImage(genImgData.sceneIndex as number, genImgData.reviewFeedback as string);
                          }
                        }}
                        disabled={generatingScenes?.has(genImgData.sceneIndex as number)}
                        className="w-full py-2.5 px-4 bg-[#B28C5A] hover:bg-[#8C6F43] text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
                      >
                        {generatingScenes?.has(genImgData.sceneIndex as number) ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>正在重新生成...</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-4 h-4" />
                            <span>重新生成第 {genImgData.sceneIndex} 屏图片</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Lane 3: Intelligent Agent Chat & Thought Flow (智能对话) */}
        {activeTab === 'chat' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#2C2A29] flex items-center gap-1.5">
                <Bot className="w-4 h-4 text-[#B28C5A]" />
                智能体对话思考流
              </span>
              <span className="text-[10px] text-stone-500 font-mono">Lane 3 · Chat</span>
            </div>

            {/* Local Asset Bridge Connector Panel（手机上读不了本地文件夹，不显示） */}
            {!mobile && <LocalAssetBridgePanel
              onImportAsMainImage={onUploadFile}
              onAddAsStyleRef={(url) => setStyleRefImages?.(prev => [...prev, url])}
              onImportAsRefDoc={(name, text) => {
                setRefDocName?.(name);
                setRefDocText?.(text);
              }}
              onMakeTextilePoster={(asset, secondaries) => {
                window.dispatchEvent(new CustomEvent('canvas:fabric-main', { detail: { id: asset.id, name: asset.name, previewUrl: asset.previewUrl } }));
                // 勾了副面料：色卡就是主面料 + 这几块，按选的数量排；没勾就自动配色
                runAgentAction('textile_poster', withSecondaries({ textileMain: asset.path, textileFromPanel: true }, secondaries.map(a => a.path)));
              }}
            />}

            {/* Conversation Guidelines：对话刚开始时展示 */}
            {messages.length <= 2 && (
            <div className="p-3 bg-white rounded-2xl border border-[#E5E0D8] shadow-sm flex items-start gap-3">
              <Info className="w-4 h-4 text-[#B28C5A] shrink-0 mt-0.5" />
              <div className="text-xs text-stone-600 leading-relaxed">
                <span className="font-bold text-[#2C2A29]">企划对话指南：</span>
                {uploadState !== 'completed' && '在【企划配置】中选择产品图完成 DNA 提取，也可在此输入文字直接向 Agent G 咨询。'}
                {uploadState === 'completed' && !agentRun?.plan && '可随时在此交流策划意图，或让 Agent G 为您建议爆款场景。'}
                {agentRun?.plan && '输入对话指令可让 Agent G 实时微调全案或单屏构图逻辑。'}
              </div>
            </div>
            )}

            {/* Context Snapshot Chips Indicator */}
            {(selectedSceneIndex || productDnaVersionCode || assetVersionId) && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] rounded-xl border border-[#E5E0D8]/60 text-[10px] text-stone-600">
                <span className="font-bold text-[#B28C5A]">Context:</span>
                {selectedSceneIndex && (
                  <span className="bg-white px-1.5 py-0.5 rounded border border-[#E5E0D8] font-mono">
                    屏-{selectedSceneIndex}
                  </span>
                )}
                {productDnaVersionCode && (
                  <span className="bg-white px-1.5 py-0.5 rounded border border-[#E5E0D8] font-mono">
                    {productDnaVersionCode}
                  </span>
                )}
                {assetVersionId && (
                  <span className="bg-white px-1.5 py-0.5 rounded border border-[#E5E0D8] font-mono">
                    SKU-V
                  </span>
                )}
              </div>
            )}

            {/* Messages Area */}
            <div className="space-y-4 py-1">
              {messages.map((msg, index) => (
                <div
                  key={msg.id ? `${msg.id}-${index}` : `msg-${index}`}
                  className={`group flex items-start gap-3 ${
                    msg.sender === 'user' ? 'flex-row-reverse' : ''
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold ${
                      msg.sender === 'user'
                        ? 'bg-stone-800 text-white shadow-sm'
                        : 'bg-[#F9F5EF] text-[#B28C5A] border border-[#E5E0D8]'
                    }`}
                  >
                    {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                  </div>

                  <div className={`max-w-[84%] min-w-0 flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-full rounded-2xl p-3.5 text-xs leading-relaxed shadow-sm ${
                      msg.sender === 'user'
                        ? 'bg-stone-800 text-white rounded-tr-none'
                        : 'bg-white text-[#2C2A29] border border-[#E5E0D8] rounded-tl-none'
                    }`}
                  >
                    {msg.images && msg.images.length > 0 && (
                      <div className={`flex flex-wrap gap-1.5 ${msg.text ? 'mb-2' : ''}`}>
                        {msg.images.map(url => (
                          <button key={url} type="button" onClick={() => openImageLightbox(url, '图片')} title="查看大图" className="block cursor-zoom-in">
                            <img src={url} alt="" className="w-24 h-24 object-cover rounded-lg border border-white/20" />
                          </button>
                        ))}
                      </div>
                    )}
                    {(msg.text || msg.status === 'streaming') &&
                      (msg.sender === 'agent' && msg.text ? (
                        <AgentMarkdown text={msg.text} />
                      ) : (
                        <p className="whitespace-pre-wrap">
                          {msg.text || '思考回复中...'}
                        </p>
                      ))}

                    {/* Local Asset Search Results Card embedded in Message */}
                    {msg.localAssetCard && (
                      <div className="mt-2.5 p-2 bg-[#FAF8F5] rounded-xl border border-[#E5E0D8] space-y-2 text-[#2C2A29]">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="flex items-center gap-1 text-[#B28C5A]">
                            <Search className="w-3.5 h-3.5" />
                            本地素材检索: "{msg.localAssetCard.query}"
                          </span>
                          <span className="text-[10px] text-stone-500 font-normal">
                            命中 {msg.localAssetCard.matchedCount} 项
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                          {msg.localAssetCard.assets.map(asset => (
                            <div key={asset.id} className="p-1.5 bg-white rounded-lg border border-[#E5E0D8] space-y-1">
                              {asset.previewUrl ? (
                                <div className="w-full h-14 bg-stone-100 rounded overflow-hidden flex items-center justify-center">
                                  <img src={asset.previewUrl} alt={asset.name} className="w-full h-full object-contain" />
                                </div>
                              ) : (
                                <div className="w-full h-14 bg-stone-100 rounded flex items-center justify-center text-stone-400">
                                  <FileText className="w-5 h-5 text-[#B28C5A]" />
                                </div>
                              )}
                              <p className="text-[10px] font-bold truncate text-[#2C2A29] leading-tight" title={asset.name}>
                                {asset.name}
                              </p>
                              <div className="flex items-center justify-between text-[9px] text-stone-400">
                                <span>{asset.formattedSize}</span>
                                {asset.type === 'image' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const file = await localAssetService.getFileForAsset(asset);
                                      if (file) onUploadFile(file);
                                    }}
                                    className="text-[#B28C5A] hover:underline font-bold cursor-pointer"
                                  >
                                    导入主图
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4:3 Poster Draft Card */}
                    {msg.posterDraftCard && (
                      <div className="mt-3 p-3 bg-gradient-to-br from-[#1E1C1A] to-[#2B2724] text-white rounded-xl border border-[#B28C5A]/50 space-y-2.5 shadow-md">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-[#E5C9A6] flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-[#B28C5A]" />
                            4:3 意式轻奢海报 · 可编辑草稿
                          </span>
                          <span className="text-[9px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            🟡 待审核草稿
                          </span>
                        </div>

                        <div className="flex gap-2.5 items-center bg-black/40 p-2 rounded-lg border border-white/10">
                          {msg.posterDraftCard.imageUrl && (
                            <div className="w-20 h-15 rounded overflow-hidden bg-stone-900 shrink-0 border border-white/20">
                              <img
                                src={msg.posterDraftCard.imageUrl}
                                alt="海报草稿预览"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <div className="flex-1 min-w-0 space-y-0.5">
                            <p className="text-[11px] font-bold truncate text-white">
                              {msg.posterDraftCard.screenTitle}
                            </p>
                            <div className="flex items-center gap-2 text-[9px] text-stone-300 font-mono">
                              <span>规格: 2400 × 1800 (4:3)</span>
                              <span>·</span>
                              <span>{msg.posterDraftCard.layersCount} 个独立图层</span>
                            </div>
                            <p className="text-[9px] text-[#C4BDB5] truncate">
                              品牌标 · 中文大标 · 卖点标签 · 参数栏
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              window.dispatchEvent(
                                new CustomEvent('canvas:select-node', {
                                  detail: { nodeId: msg.posterDraftCard!.nodeId }
                                })
                              );
                            }}
                            className="flex-1 py-1.5 bg-stone-700 hover:bg-stone-600 text-white rounded-lg text-[10px] font-bold transition-colors flex items-center justify-center gap-1 border border-white/15 cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-[#E5C9A6]" />
                            <span>画布定位编辑</span>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await downloadPosterImage({
                                  imageUrl: msg.posterDraftCard!.imageUrl,
                                  textLayers: msg.posterDraftCard!.textLayers,
                                  screenTitle: msg.posterDraftCard!.screenTitle,
                                  resolution: 'ecommerce_4_3',
                                  format: 'png',
                                  includeText: true
                                });
                              } catch (e: any) {
                                alert('导出海报失败: ' + (e?.message || '网络异常'));
                              }
                            }}
                            className="flex-1 py-1.5 bg-[#B28C5A] hover:bg-[#9E7A4A] text-white rounded-lg text-[10px] font-bold transition-colors flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>导出 4:3 无损海报</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.imageCard && (
                      <div className="mt-2.5 rounded-xl overflow-hidden border border-[#E5E0D8] bg-[#FAF8F5]">
                        <button
                          type="button"
                          onClick={() => openImageLightbox(msg.imageCard!.imageUrl, msg.imageCard!.title || '成图')}
                          title="查看大图"
                          className="block w-full bg-white cursor-zoom-in"
                        >
                          <img src={msg.imageCard.imageUrl} alt={msg.imageCard.title || '成图'} className="w-full max-h-80 object-contain" />
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2">
                          <button
                            type="button"
                            disabled={isStreaming}
                            onClick={() => {
                              if (msg.imageCard!.nodeId) window.dispatchEvent(new CustomEvent('canvas:select-node', { detail: { nodeId: msg.imageCard!.nodeId } }));
                              setComposerFill({ text: '调整这张画面：', mode: 'replace', nonce: Date.now() });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#B28C5A] hover:bg-[#9C7A4D] disabled:opacity-50 text-white text-[10px] font-bold transition-colors cursor-pointer"
                            title="选中这张图，在输入框说出要怎么改（换背景、调光线、改氛围等）"
                          >
                            调整画面
                          </button>
                          {msg.imageCard.withText && (
                            <button
                              type="button"
                              disabled={isStreaming}
                              onClick={() => {
                                if (msg.imageCard!.nodeId) window.dispatchEvent(new CustomEvent('canvas:select-node', { detail: { nodeId: msg.imageCard!.nodeId } }));
                                setComposerFill({ text: '把这张海报的标题改成：', mode: 'replace', nonce: Date.now() });
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[#B28C5A]/50 hover:bg-white text-[#8C6F43] text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              改文字
                            </button>
                          )}
                          {(() => {
                            const posterNode: any = msg.imageCard!.nodeId ? nodes.find((n: any) => n.id === msg.imageCard!.nodeId) : null;
                            const tp = posterNode?.data?.templatePoster;
                            if (!tp) return null;
                            return (
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => setRegenMenuFor(prev => (prev === msg.id ? null : msg.id))}
                                className="px-2.5 py-1 rounded-lg border border-[#B28C5A]/50 hover:bg-white text-[#8C6F43] text-[10px] font-bold transition-colors cursor-pointer"
                                title="整套重出，或换一种版式；也可以引用这张图在对话里改局部"
                              >
                                再次生成 ▾
                              </button>
                            );
                          })()}
                          {msg.imageCard.nodeId && (
                            <button
                              type="button"
                              onClick={() => window.dispatchEvent(new CustomEvent('canvas:select-node', { detail: { nodeId: msg.imageCard!.nodeId } }))}
                              className="desktop-only px-2.5 py-1 rounded-lg border border-[#E5E0D8] hover:bg-white text-stone-600 text-[10px] font-bold transition-colors cursor-pointer"
                              title="在画布的流程链路里定位这张图"
                            >
                              在画布定位
                            </button>
                          )}
                          {/* 用 fetch→blob 下载：跨域图片的 <a download> 会被浏览器忽略，直接把整个窗口导航到图片地址 */}
                          <button
                            type="button"
                            onClick={() => {
                              const card = msg.imageCard!;
                              const ext = /\.png(\?|$)/i.test(card.imageUrl) || card.imageUrl.startsWith('data:image/png') ? 'png' : /\.webp(\?|$)/i.test(card.imageUrl) ? 'webp' : 'jpg';
                              // 和画布节点下载同一套命名（类型 + 名称含版本后缀 + 生成时间），同一海报的各版本不重名
                              const node: any = card.nodeId ? nodes.find((n: any) => n.id === card.nodeId) : null;
                              const base = canvasImageFileBase(card.nodeId, node?.data || { title: card.title, sceneIndex: card.sceneIndex });
                              downloadHighResImage(card.imageUrl, `${base}.${ext}`).catch(err => {
                                alert('下载失败：' + (err?.message || '网络连接异常') + '。可以点击图片查看大图后另存。');
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#E5E0D8] hover:bg-white text-stone-600 text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            下载
                          </button>
                        </div>
                        {(() => {
                          // 提示词标签：点一下把写好的修改要求填进输入框（可接着改再发送）
                          const posterNode: any = msg.imageCard!.nodeId ? nodes.find((n: any) => n.id === msg.imageCard!.nodeId) : null;
                          const tags = posterPromptTags(posterNode?.data?.templatePoster);
                          if (!tags.length || !msg.imageCard!.nodeId) return null;
                          return (
                            <div className="px-2.5 pb-2 flex flex-wrap items-center gap-1">
                              <span className="text-[9px] text-stone-400 mr-0.5">试试这样调整：</span>
                              {tags.map(tag => (
                                <button
                                  key={tag.label}
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => composeAboutNode(msg.imageCard!.nodeId!, tag.text)}
                                  title={tag.text}
                                  className="px-2 py-0.5 rounded-full border border-[#E5E0D8] bg-white hover:bg-[#F2EDE4] disabled:opacity-50 text-[10px] text-[#8C6F43] whitespace-nowrap cursor-pointer"
                                >
                                  {tag.label}
                                </button>
                              ))}
                            </div>
                          );
                        })()}
                        {regenMenuFor === msg.id && (() => {
                          const posterNode: any = msg.imageCard!.nodeId ? nodes.find((n: any) => n.id === msg.imageCard!.nodeId) : null;
                          const tp = posterNode?.data?.templatePoster;
                          if (!tp) return null;
                          const kind = POSTER_KIND_NAME[tp.template] || '海报';
                          return (
                            <div className="px-2.5 pb-2 space-y-1">
                              {posterRegenOptions(tp).map(opt => (
                                <button
                                  key={opt.label}
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => {
                                    setRegenMenuFor(null);
                                    runAgentAction(opt.actionId, opt.params);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg border border-[#E5E0D8] bg-white hover:bg-[#F2EDE4] disabled:opacity-50 text-[10px] cursor-pointer"
                                >
                                  <span className="font-bold text-[#8C6F43]">{opt.label}</span>
                                  <span className="block text-[9px] text-stone-400">{opt.hint}</span>
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  setRegenMenuFor(null);
                                  composeAboutNode(msg.imageCard!.nodeId!, `修改这张${kind}（${(msg.imageCard!.title || '').replace(/^面料海报 · |^氛围海报 · |^模板 A · |^4\/3 产品海报 · /, '')}）：`);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg border border-[#E5E0D8] bg-white hover:bg-[#F2EDE4] text-[10px] cursor-pointer"
                              >
                                <span className="font-bold text-[#8C6F43]">引用这张修改</span>
                                <span className="block text-[9px] text-stone-400">选中这张，在对话里说要改哪里（换氛围图、抱枕、型号、版式…）</span>
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {msg.stitchPicker && (() => {
                      const picker = msg.stitchPicker!;
                      const st = stitchStateOf(msg.id, picker);
                      const chosenSet = new Set(st.order);
                      const toggle = (id: string) =>
                        patchStitch(msg.id, picker, { error: undefined, order: chosenSet.has(id) ? st.order.filter(x => x !== id) : [...st.order, id] });
                      const move = (id: string, dir: -1 | 1) => {
                        const i = st.order.indexOf(id);
                        const j = i + dir;
                        if (i < 0 || j < 0 || j >= st.order.length) return;
                        const next = [...st.order];
                        [next[i], next[j]] = [next[j], next[i]];
                        patchStitch(msg.id, picker, { order: next });
                      };
                      // 先列已勾选的（按拼接顺序），再列没选的
                      const selected = st.order.map(id => picker.clips.find(c => c.id === id)).filter(Boolean) as AgentStitchClip[];
                      const rest = picker.clips.filter(c => !chosenSet.has(c.id));
                      const row = (c: AgentStitchClip, idx: number) => (
                        <div key={c.id} className={`flex items-center gap-2 p-1.5 rounded-lg border ${idx >= 0 ? 'border-[#B28C5A]/50 bg-white' : 'border-[#E5E0D8] bg-[#FAF8F5]'}`}>
                          <input type="checkbox" checked={idx >= 0} onChange={() => toggle(c.id)} className="accent-[#B28C5A] cursor-pointer" disabled={st.busy} />
                          <span className={`w-5 h-5 shrink-0 rounded-full text-[10px] font-bold flex items-center justify-center ${idx >= 0 ? 'bg-[#B28C5A] text-white' : 'bg-stone-200 text-stone-400'}`}>{idx >= 0 ? idx + 1 : '–'}</span>
                          <video src={`${c.url}#t=0.1`} preload="metadata" muted playsInline className="w-16 h-10 rounded object-cover bg-black shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-bold text-stone-700">{c.n > 0 ? `镜头 ${c.n}` : '单条视频'}{c.createdAt ? <span className="ml-1 font-normal text-stone-400">{new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span> : null}</div>
                            <div className="text-[9px] text-stone-400 truncate">{c.prompt.replace(/\s+/g, ' ').slice(0, 48) || '（无提示词）'}</div>
                          </div>
                          {idx >= 0 && (
                            <div className="flex flex-col shrink-0">
                              <button type="button" disabled={st.busy || idx === 0} onClick={() => move(c.id, -1)} className="text-[10px] leading-none px-1 text-stone-500 hover:text-[#8C6F43] disabled:opacity-30 cursor-pointer" title="提前">▲</button>
                              <button type="button" disabled={st.busy || idx === selected.length - 1} onClick={() => move(c.id, 1)} className="text-[10px] leading-none px-1 text-stone-500 hover:text-[#8C6F43] disabled:opacity-30 cursor-pointer" title="靠后">▼</button>
                            </div>
                          )}
                          <a href={c.url} target="_blank" rel="noreferrer" className="text-[9px] text-[#8C6F43] shrink-0 hover:underline">预览</a>
                        </div>
                      );
                      return (
                        <div className="mt-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] p-2 space-y-1.5">
                          {selected.map((c, i) => row(c, i))}
                          {rest.length > 0 && <div className="text-[9px] text-stone-400 pt-1">未选用（同一镜头的其他版本或备选）</div>}
                          {rest.map(c => row(c, -1))}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <select
                              value={st.transition}
                              disabled={st.busy}
                              onChange={e => patchStitch(msg.id, picker, { transition: e.target.value === 'cut' ? 'cut' : 'fade' })}
                              className="text-[10px] bg-white border border-[#E5E0D8] rounded-lg px-2 py-1 outline-none cursor-pointer"
                            >
                              <option value="fade">淡入淡出转场</option>
                              <option value="cut">硬切</option>
                            </select>
                            <button
                              type="button"
                              disabled={st.busy || selected.length < 2}
                              onClick={() => void runPickedStitch(msg.id, picker)}
                              className="px-3 py-1 rounded-lg bg-[#B28C5A] hover:bg-[#9C7A4D] disabled:opacity-50 text-white text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              {st.busy ? '拼接中…' : `拼接并下载（${selected.length} 段）`}
                            </button>
                            {st.error && <span className="text-[10px] text-rose-600">{st.error}</span>}
                          </div>
                        </div>
                      );
                    })()}

                    {msg.videoCard && (
                      <div className="mt-2.5 rounded-xl overflow-hidden border border-[#E5E0D8] bg-[#FAF8F5]">
                        <video
                          src={msg.videoCard.videoUrl}
                          poster={msg.videoCard.posterUrl}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-64 bg-black"
                        />
                        <div className="flex items-center gap-2 px-2.5 py-2">
                          <button
                            type="button"
                            disabled={isStreaming}
                            onClick={() =>
                              onSendMessage(
                                `点评这条视频「${msg.videoCard!.title || '成片'}」：对比之前定的视频创意，看是否达到预期，哪里需要改`,
                                msg.videoCard!.nodeId ? { mentionedNodeIds: [msg.videoCard!.nodeId] } : undefined
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#B28C5A] hover:bg-[#9C7A4D] disabled:opacity-50 text-white text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            点评这条视频
                          </button>
                          {!String(msg.videoCard.jobId).startsWith('stitch-') && (
                            <button
                              type="button"
                              onClick={() => runAgentAction('stitch_video')}
                              className="px-2.5 py-1 rounded-lg border border-[#E5E0D8] hover:bg-white text-[#8C6F43] text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              选镜头拼接
                            </button>
                          )}
                          <a
                            href={msg.videoCard.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            download
                            className="px-2.5 py-1 rounded-lg border border-[#E5E0D8] hover:bg-white text-[#8C6F43] text-[10px] font-bold transition-colors"
                          >
                            下载
                          </a>
                        </div>
                      </div>
                    )}

                    {msg.sender === 'agent' && (
                      <AgentMessageCards
                        message={msg}
                        onChooseOption={handleChooseOption}
                        onConfirmPlan={handleConfirmPlan}
                        onCancelPlan={handleCancelPlan}
                        onAdjustPlan={handleAdjustPlan}
                        onRetryTask={handleRetryTask}
                      />
                    )}

                    {msg.status === 'streaming' && (
                      <div className="flex items-center gap-1.5 mt-2 text-[#B28C5A] font-bold text-[10px]">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Agent G 正在流式生成...</span>
                      </div>
                    )}
                    {msg.status === 'failed' && (
                      <div className="mt-2 pt-1.5 border-t border-rose-200/60 flex items-center justify-between">
                        <span className="text-rose-600 font-bold text-[10px]">发送中断 ({msg.error_code || 'ERROR'})</span>
                        {/* 重试的是对话里最近一条失败回复：只在最后一张失败卡片上给按钮，旧卡片点了只会报错并多出一张失败卡片 */}
                        {onRetryMessage && index === messages.map(m => m.status).lastIndexOf('failed') && !messages.slice(index + 1).some(m => m.sender === 'user') && (
                          <button
                            type="button"
                            onClick={onRetryMessage}
                            className="px-2 py-0.5 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            重试
                          </button>
                        )}
                      </div>
                    )}
                    <span
                      className={`block text-[9px] mt-1.5 ${
                        msg.sender === 'user' ? 'text-stone-400 text-right' : 'text-stone-400'
                      }`}
                    >
                      {msg.timestamp}
                      {msg.sender === 'agent' && msg.model && (
                        <>
                          <span className="mx-1">·</span>
                          <AgentModelTag model={msg.model} requestedModel={msg.requestedModel} />
                        </>
                      )}
                    </span>
                  </div>
                  {msg.status !== 'streaming' && msg.text && (
                    <AgentMessageActions
                      text={msg.text}
                      isUser={msg.sender === 'user'}
                      disabled={isStreaming}
                      alwaysVisible={index === messages.length - 1}
                      canRegenerate={msg.sender === 'agent' && index === messages.length - 1 && index > 0 && messages[index - 1].sender === 'user'}
                      onEdit={text => setComposerFill({ text, mode: 'replace', nonce: Date.now() })}
                      onQuote={text => {
                        const firstLines = text.split(/\n/).map(l => l.trim()).filter(Boolean).slice(0, 3).join(' ');
                        const quoted = firstLines.length > 120 ? `${firstLines.slice(0, 120)}…` : firstLines;
                        setComposerFill({ text: `关于「${quoted}」：`, mode: 'append', nonce: Date.now() });
                      }}
                      onRegenerate={() => {
                        const prevUser = messages[index - 1];
                        if (prevUser?.text) onSendMessage(prevUser.text);
                      }}
                    />
                  )}
                  </div>
                </div>
              ))}
            </div>

            {/* Error Alert if Any */}
            {(errorMessage || planError) && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold">操作异常</p>
                  <p className="text-[11px] text-rose-700 mt-0.5">{errorMessage || planError}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Lane 4: Typography & Copywriting Workspace (文案排版) */}
        {activeTab === 'typography' && (
          <div className="space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#2C2A29] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#B28C5A]" />
                海报文字排版与文案润色工坊
              </span>
              <span className="text-[10px] text-stone-500 font-mono">Lane 4 · Typography</span>
            </div>

            {/* Screen Selector Pills for Typography */}
            {agentRun?.plan?.screens && agentRun.plan.screens.length > 1 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-stone-500 font-bold">
                  <span>选择需要排版的分镜</span>
                  <span className="font-mono text-[10px] text-[#B28C5A]">
                    当前: 第 {selectedSceneIndex || 1} 屏
                  </span>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
                  {agentRun.plan.screens.map(screen => {
                    const isCurrent = (selectedSceneIndex || 1) === screen.screenIndex;
                    return (
                      <button
                        key={screen.screenIndex}
                        type="button"
                        onClick={() => onSelectSceneIndex?.(screen.screenIndex)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all border shrink-0 cursor-pointer ${
                          isCurrent
                            ? 'bg-[#B28C5A] text-white border-[#B28C5A] shadow-xs'
                            : 'bg-white text-stone-600 border-[#E5E0D8] hover:border-[#B28C5A]'
                        }`}
                      >
                        第 {screen.screenIndex} 屏: {screen.screenTitle}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mount Full Typography Workspace Panel */}
            <TypographyWorkspacePanel
              projectId={projectId || '00000000-0000-0000-0000-000000000001'}
              canvasId={canvasId || '00000000-0000-0000-0000-000000000001'}
              sceneIndex={selectedSceneIndex || 1}
              productDnaVersionId={productDnaVersionId}
              assetVersionId={assetVersionId}
            />
          </div>
        )}
      </div>

      {/* Fixed Composer Input at Bottom ONLY when activeTab === 'chat' */}
      {activeTab === 'chat' && (
        <>
          <AgentTaskStrip
            isPlanGenerating={isPlanGenerating}
            generatingScenes={generatingScenes}
            batchState={batchState}
            onPauseBatch={onPauseBatch}
            onResumeBatch={onResumeBatch}
            onCancelBatch={onCancelBatch}
          />
          <AgentComposer
            isStreaming={isStreaming}
            onSend={(text, mentionedNodeIds, imageUrls) => onSendMessage(text, { mentionedNodeIds, imageUrls })}
            onStop={onStopGenerating}
            onUploadFile={onUploadFile}
            onUploadAttachment={onUploadChatImage}
            onAddProductImage={onAddProductImage}
            hasProductImage={Boolean(nodes?.some(n => n.id === 'img-node-1' && n.data?.imageUrl))}
            quickActions={quickActions}
            onQuickAction={option => option.actionId && runAgentAction(option.actionId, option.params)}
            mentionableNodes={mentionableNodes}
            fillRequest={composerFill}
          />
          <input
            ref={chatUploadInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />
        </>
      )}

      {/* Full DNA Drawer Overlay inside Agent Panel */}
      {showFullDnaDrawer && activeDna && (
        <div className="absolute inset-0 bg-white z-40 flex flex-col animate-in slide-in-from-right duration-200">
          <div className="p-4 border-b border-[#E5E0D8] flex items-center justify-between bg-[#FDFBF7]">
            <div className="flex items-center gap-2">
              <Dna className="w-5 h-5 text-[#B28C5A]" />
              <h3 className="font-serif font-bold text-sm text-[#2C2A29]">完整 DNA 特征分析</h3>
            </div>
            <button
              onClick={() => setShowFullDnaDrawer(false)}
              className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs text-stone-700 custom-scrollbar">
            <div className="bg-[#F9F5EF] p-3 rounded-2xl border border-[#E5E0D8]/60">
              <span className="text-[10px] text-stone-400 font-bold block mb-1">识别品类</span>
              <p className="font-bold text-sm text-[#2C2A29]">{activeDna.category}</p>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-[#E5E0D8]">
              <span className="text-[10px] text-stone-400 font-bold block mb-1">主色与色彩搭配</span>
              <p className="font-medium mb-1">主色: <span className="font-bold text-[#2C2A29]">{activeDna.primaryColor}</span></p>
              {activeDna.secondaryColors?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {activeDna.secondaryColors.map((c, idx) => (
                    <span key={idx} className="bg-stone-100 text-stone-600 text-[10px] px-2 py-0.5 rounded-md border border-[#E5E0D8]">
                      {c}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white p-3 rounded-2xl border border-[#E5E0D8]">
              <span className="text-[10px] text-stone-400 font-bold block mb-1">材质解析</span>
              <div className="flex flex-wrap gap-1">
                {activeDna.materials?.map((mat, idx) => (
                  <span key={idx} className="bg-[#F9F5EF] text-[#B28C5A] text-[10px] px-2 py-0.5 rounded-md font-bold border border-[#E5E0D8]">
                    {mat}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
