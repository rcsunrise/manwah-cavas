// src/features/space-studio/components/SpaceStudioRightPanel.tsx
import { SPACE_DEFAULT_IMAGE_MODEL } from '../../../config/imageModelRegistry';
import React, { useState, useEffect } from 'react';
import { getShotDisplayCode } from '../data/shotTemplates';
import { motion } from 'motion/react';
import {
  Sparkles,
  RefreshCw,
  Zap,
  CheckCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Sliders,
  Camera,
  Layers,
  Ratio,
  Cpu,
  Settings2,
  SlidersHorizontal,
  User,
  Users,
  Activity,
  SunMedium,
  Image as ImageIcon,
  ChevronRight,
  Plus,
  Trash2,
  CheckSquare,
  Square,
  Lock,
  Unlock,
  UserPlus,
  Sparkle,
  Link2,
  UserCheck,
  Check,
  AlertTriangle,
  RotateCcw,
  ArrowRight,
  XCircle,
  Package,
  Upload,
  Wand2
} from 'lucide-react';
import {
  ShotInstance,
  SceneMaster,
  ImageAspectRatio,
  IMAGE_ASPECT_SPECS,
  CameraDNA,
  RenderComputeConfig,
  RenderResolution,
  calculateRenderDimensions,
  StylePreset,
  SpacePreset,
  ProductAsset
} from '../../../types/spaceStudio';
import {
  ActivePhotographyAssets,
  SceneStyleAsset,
  ModelAsset,
  PoseAsset,
  HumanLayoutConfig,
  HumanSlotAssignment,
  DEFAULT_4_HUMAN_SLOTS,
  DEFAULT_6_HUMAN_SLOTS
} from '../../../types/spaceAssetLibrary';
import { describeFallbackChain } from '../../../config/imageModelRegistry';
import { SceneStyleGalleryModal } from './assets/SceneStyleGalleryModal';
import { ModelAssetModal } from './assets/ModelAssetModal';
import { AiHumanChoreographerModal } from './AiHumanChoreographerModal';
import { labelLayoutAction, templateActionLabel } from '../engine/choreographyMatching';
import { spaceAssetLibraryService } from '../../../services/spaceAssetLibraryService';
import {
  STUDIO_CHOREOGRAPHY_TEMPLATES,
  getRecommendedStudioTemplate,
  mapStudioSlotsToAssignments
} from '../data/choreographyPresets';

interface SpaceStudioRightPanelProps {
  activeShot: ShotInstance;
  activeShotIndex: number;
  totalShots: number;
  sceneMaster: SceneMaster | null;
  /** A00 带家具的画面（跳过清除家具得到的空场景），供人物编排识别座位 */
  a00FurnishedImageUrl?: string;
  aspectRatio: ImageAspectRatio;
  onChangeAspectRatio: (ratio: ImageAspectRatio) => void;

  computeConfig?: RenderComputeConfig;
  onChangeComputeConfig?: (updater: Partial<RenderComputeConfig>) => void;

  isGeneratingCurrent: boolean;
  isGeneratingAll: boolean;
  onGenerateCurrentShot: () => void;
  onGenerateAllShots: () => void;
  onGenerateSceneMaster?: () => void;
  onCancelRendering?: () => void;
  renderingShotCode?: string;
  backgroundRenderingShotCodes?: string[];

  // 人物添加重构专属参数
  isGeneratingHuman?: boolean;
  onRenderHumanPass?: () => void;
  humanLayout?: HumanLayoutConfig;
  onChangeHumanLayout?: (layout: HumanLayoutConfig) => void;
  availableModels?: ModelAsset[];

  onOptimizeLightingAndPrompt: () => void;
  onUpdateCamera: (shotId: string, updates: Partial<CameraDNA>) => void;
  onResetCamera?: (shotId: string) => void;

  // Asset Library integration props
  activeAssets?: ActivePhotographyAssets;
  onUpdateActiveAssets?: (updater: Partial<ActivePhotographyAssets>) => void;
  onApplyStyleAndGenerateMaster?: (style: SceneStyleAsset) => void;
  onApplyStyleAsMasterDirectly?: (style: SceneStyleAsset) => void;

  // Custom Prompt / Negative Prompt support
  customPrompt?: string;
  onChangeCustomPrompt?: (prompt: string) => void;
  negativePrompt?: string;
  onChangeNegativePrompt?: (neg: string) => void;

  theme?: 'dark' | 'light';

  // 风格与户型双向联动
  selectedStyle?: StylePreset;
  selectedSpace?: SpacePreset;

  // 自由拉伸宽度与折叠收起支持
  width?: number;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;

  // 分镜产品素材绑定与切换支持
  products?: ProductAsset[];
  onSelectProduct?: (productId: string) => void;
  onBindShotProduct?: (shotId: string, productId: string) => void;
  onUploadCustomShotRef?: (shotId: string, file: File) => void;
  onRemoveCustomShotRef?: (shotId: string) => void;
  onToggleDecoupleMaster?: (shotId: string, decouple: boolean) => void;
}

const DEFAULT_COMPUTE_CONFIG: RenderComputeConfig = {
  model: SPACE_DEFAULT_IMAGE_MODEL,
  resolution: '2K',
  aspectRatio: '4:3',
  customAspectRatio: '',
  seed: undefined,
  namingPreset: 'detailed',
  customPrefix: '',
  functionalPositionState: 'closed',
  renderMode: 'orchestration'
};

const LIGHTING_OPTIONS = [
  { id: 'natural_soft', label: '天然通透漫射光', desc: '大落地窗自然散射，阴影柔和' },
  { id: 'afternoon_warm', label: '午后斜阳暖光', desc: '3200K 金色光柱，温暖家居氛围' },
  { id: 'morning_clear', label: '清晨纯净冷白光', desc: '5600K 纯净晨曦，现代高知清爽' },
  { id: 'dramatic_side', label: '高端建筑侧逆光', desc: '强明暗层次，凸显皮质与面料纹理' },
  { id: 'luxury_night', label: '微醺暖夜射灯', desc: '2700K 局部重点照明，私享私邸质感' },
];

export const SpaceStudioRightPanel: React.FC<SpaceStudioRightPanelProps> = ({
  activeShot,
  activeShotIndex,
  totalShots,
  sceneMaster,
  a00FurnishedImageUrl,
  aspectRatio,
  onChangeAspectRatio,
  computeConfig = DEFAULT_COMPUTE_CONFIG,
  onChangeComputeConfig,
  isGeneratingCurrent,
  isGeneratingAll,
  onGenerateCurrentShot,
  onGenerateAllShots,
  onGenerateSceneMaster,
  onCancelRendering,
  renderingShotCode,
  backgroundRenderingShotCodes = [],
  isGeneratingHuman = false,
  onRenderHumanPass,
  humanLayout,
  onChangeHumanLayout,
  availableModels = [],
  onOptimizeLightingAndPrompt,
  onUpdateCamera,
  onResetCamera,
  activeAssets,
  onUpdateActiveAssets,
  onApplyStyleAndGenerateMaster,
  onApplyStyleAsMasterDirectly,
  customPrompt = '',
  onChangeCustomPrompt,
  negativePrompt = 'nsfw, low quality, deformed anatomy, blurry, distorted furniture, extra limbs, watermark',
  onChangeNegativePrompt,
  theme = 'dark',
  selectedStyle,
  selectedSpace,
  width = 368,
  isCollapsed = false,
  onToggleCollapse,
  products = [],
  onSelectProduct,
  onBindShotProduct,
  onUploadCustomShotRef,
  onRemoveCustomShotRef,
  onToggleDecoupleMaster
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isStyleModalOpen, setIsStyleModalOpen] = useState(false);
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);
  const [isHumanLayoutCollapsed, setIsHumanLayoutCollapsed] = useState(false);
  const [isAiChoreographerOpen, setIsAiChoreographerOpen] = useState(false);
  const [isLightingCollapsed, setIsLightingCollapsed] = useState(true);

  // Local state for Human Layout if not controlled from parent
  const [localLayout, setLocalLayout] = useState<HumanLayoutConfig>(() => ({
    mode: '4',
    characterCount: 4,
    disallowExtraCharacters: true,
    slots: DEFAULT_4_HUMAN_SLOTS
  }));

  const activeLayout = humanLayout || localLayout;
  const updateLayout = (updated: Partial<HumanLayoutConfig>) => {
    const next = { ...activeLayout, ...updated };
    if (onChangeHumanLayout) {
      onChangeHumanLayout(next);
    } else {
      setLocalLayout(next);
    }
  };

  const isLight = theme === 'light';
  const cfg = computeConfig || DEFAULT_COMPUTE_CONFIG;

  // 判断当前镜头是否为实拍图/已上传原图
  const isShotUserUploaded = Boolean(
    activeShot.isUserUploadedPhoto ||
    activeShot.customReferenceImage ||
    activeShot.revisions?.some((r: any) => r.isUserUploaded || r.metadata?.isUserUploaded)
  );

  // 当前镜头绑定的产品素材
  const boundProdId = activeShot.boundProductId;
  const boundProduct = (boundProdId ? products.find((p) => p.id === boundProdId) : null)
    || products.find((p) => p.priority === 'primary')
    || products[0];
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const shotCustomFileInputRef = React.useRef<HTMLInputElement>(null);

  // 正在生成状态多阶段演进提示
  const [generationPhase, setGenerationPhase] = useState<number>(1);
  const [generationProgress, setGenerationProgress] = useState<number>(15);
  // 真实已等待时间：以前进度条 20 秒就走到 95% 停住，看着像几十秒就该出图，实际常要几分钟
  const [generationElapsedSec, setGenerationElapsedSec] = useState(0);

  useEffect(() => {
    let interval: any = null;
    let step2Timer: any = null;
    let step3Timer: any = null;

    if (isGeneratingHuman) {
      setGenerationPhase(1);
      setGenerationProgress(5);
      setGenerationElapsedSec(0);
      const startedAt = Date.now();

      // 按真实时间走：约 60 秒到 63%、2 分钟到 86%，之后慢慢逼近 95%（GPT 一张约 1 分钟，失败轮换会更久）
      interval = setInterval(() => {
        const sec = (Date.now() - startedAt) / 1000;
        setGenerationElapsedSec(Math.floor(sec));
        setGenerationProgress(Math.min(95, Math.round(5 + 90 * (1 - Math.exp(-sec / 60)))));
      }, 1000);

      step2Timer = setTimeout(() => {
        setGenerationPhase(2);
      }, 3500);

      step3Timer = setTimeout(() => {
        setGenerationPhase(3);
      }, 9000);
    } else {
      setGenerationPhase(1);
      setGenerationProgress(15);
    }

    return () => {
      if (interval) clearInterval(interval);
      if (step2Timer) clearTimeout(step2Timer);
      if (step3Timer) clearTimeout(step3Timer);
    };
  }, [isGeneratingHuman]);

  // 计算某个角色当前在编排器中被关联到的槽位信息
  const getModelAssignedSlots = (modelId: string) => {
    return activeLayout.slots
      .map((s, idx) => ({ slot: s, index: idx + 1 }))
      .filter(item => item.slot.modelId === modelId);
  };

  // 一键将所有已导入角色资产与编排器槽位 1:1 精确关联
  const handleAlignAllImportedModels = () => {
    if (!availableModels || availableModels.length === 0) return;

    const defaultPositionPresets = [
      { position: '主沙发一号电动功能主座（舒适闭合）', action: '从容就座，左手搭扶手，右手握持画册与家人交谈' },
      { position: '单人真皮功能单椅', action: '端坐品茗，神态安详从容，展现长者风范' },
      { position: '沙发贵妃榻休闲位', action: '优雅侧倚，手捧暖白瓷杯，身体微倾倾听' },
      { position: '沙发前羊毛地毯，倚靠茶几边缘', action: '席地而坐，操作平板电脑，姿态轻松机敏' },
      { position: '主沙发二号位中央舒适座', action: '舒适依偎靠坐，笑容自然温暖，享受居家惬意' },
      { position: '沙发侧边休闲脚凳', action: '轻松侧坐，双腿自然交叠，身姿轻盈舒展' }
    ];

    const alignedSlots: HumanSlotAssignment[] = availableModels.map((m, idx) => {
      const preset = defaultPositionPresets[idx % defaultPositionPresets.length];
      const isElder = m.nameZh?.includes('老') || m.nameZh?.includes('爷') || m.ageGroup?.includes('60') || m.roleType === 'grandfather' || m.roleType === 'grandmother';
      const isChild = m.roleType === 'daughter' || m.roleType === 'son' || m.ageGroup?.includes('童') || m.ageGroup?.includes('岁 活');

      let positionDesc = preset.position;
      let actionDesc = preset.action;
      if (isElder) {
        positionDesc = '单人真皮功能单椅或尊享主位';
        actionDesc = '端坐品茗，神态安详从容，目光慈和沉稳';
      } else if (isChild) {
        positionDesc = '沙发前羊毛地毯休闲位，贴靠沙发边缘';
        actionDesc = '盘腿席地而坐，专注摆弄画册玩具，神情生动灵巧';
      }

      return {
        id: `slot-aligned-${m.id}-${Date.now().toString(36)}-${idx}`,
        modelId: m.id,
        modelName: m.nameZh || m.name,
        positionDesc,
        actionDesc
      };
    });

    updateLayout({
      mode: availableModels.length === 4 ? '4' : availableModels.length === 6 ? '6' : 'custom',
      characterCount: availableModels.length,
      slots: alignedSlots
    });
  };

  // 点击角色卡片快速加入/移出或指派到编排器
  const handleToggleModelInLayout = (model: ModelAsset) => {
    const assigned = getModelAssignedSlots(model.id);
    if (assigned.length > 0) {
      // 若已关联，且总槽位大于1，移出该槽位
      if (activeLayout.slots.length > 1) {
        const remainingSlots = activeLayout.slots.filter(s => s.modelId !== model.id);
        updateLayout({
          slots: remainingSlots,
          characterCount: remainingSlots.length
        });
      }
    } else {
      // 若未关联，优先填充第一个未绑定的空槽位
      const emptySlot = activeLayout.slots.find(s => !s.modelId);
      if (emptySlot) {
        handleUpdateSlot(emptySlot.id, {
          modelId: model.id,
          modelName: model.nameZh || model.name
        });
      } else {
        // 无空槽位时，追加新槽位绑定该角色
        const newSlot: HumanSlotAssignment = {
          id: `slot-user-${model.id}-${Date.now().toString(36)}`,
          modelId: model.id,
          modelName: model.nameZh || model.name,
          positionDesc: '客厅功能单椅或休闲软座',
          actionDesc: '自然落座，松弛与居室环境交互'
        };
        const nextSlots = [...activeLayout.slots, newSlot];
        updateLayout({
          slots: nextSlots,
          characterCount: nextSlots.length
        });
      }
    }
  };

  // 角色资产自动联动：当有导入的角色资产且槽位未绑定时，按顺序优先一一对应绑定
  useEffect(() => {
    if (availableModels && availableModels.length > 0) {
      const needsBinding = activeLayout.slots.some(
        (s) => !s.modelId || !availableModels.some(m => m.id === s.modelId)
      );
      if (needsBinding) {
        const nextSlots = activeLayout.slots.map((s, idx) => {
          const matched = s.modelId ? availableModels.find(m => m.id === s.modelId) : null;
          if (matched) return s;
          const assigned = availableModels[idx % availableModels.length];
          return {
            ...s,
            modelId: assigned.id,
            modelName: assigned.nameZh || assigned.name
          };
        });
        updateLayout({ slots: nextSlots });
      }
    }
  }, [availableModels]);

  const handleUpdateCompute = (updates: Partial<RenderComputeConfig>) => {
    if (onChangeComputeConfig) {
      onChangeComputeConfig(updates);
    }
    if (updates.aspectRatio) {
      onChangeAspectRatio(updates.aspectRatio);
    }
  };

  // 切换 4人 / 6人 / 自定义阵容模式（并自动精确绑定已有角色资产）
  const handleSwitchLayoutMode = (mode: '4' | '6' | 'custom' | 'imported') => {
    if (mode === 'imported') {
      handleAlignAllImportedModels();
      return;
    }

    const bindSlots = (baseSlots: HumanSlotAssignment[]) => {
      if (!availableModels || availableModels.length === 0) return baseSlots;
      return baseSlots.map((s, idx) => {
        const m = availableModels[idx] || availableModels[idx % availableModels.length];
        return {
          ...s,
          modelId: m ? m.id : undefined,
          modelName: m ? (m.nameZh || m.name) : undefined
        };
      });
    };

    if (mode === '4') {
      updateLayout({
        mode: '4',
        characterCount: 4,
        slots: bindSlots(DEFAULT_4_HUMAN_SLOTS)
      });
    } else if (mode === '6') {
      updateLayout({
        mode: '6',
        characterCount: 6,
        slots: bindSlots(DEFAULT_6_HUMAN_SLOTS)
      });
    } else {
      const curSlots = activeLayout.slots.length > 0 ? activeLayout.slots : DEFAULT_4_HUMAN_SLOTS;
      updateLayout({
        mode: 'custom',
        characterCount: curSlots.length,
        slots: bindSlots(curSlots)
      });
    }
  };

  // Update a single slot
  const handleUpdateSlot = (slotId: string, updates: Partial<HumanSlotAssignment>) => {
    const newSlots = activeLayout.slots.map(s => (s.id === slotId ? { ...s, ...updates } : s));
    updateLayout({ slots: newSlots });
  };

  // Add custom slot
  const handleAddSlot = () => {
    const newId = `slot-${Date.now().toString(36)}`;
    const newSlot: HumanSlotAssignment = {
      id: newId,
      positionDesc: '客厅功能单椅或地毯休闲位',
      actionDesc: '自然落座，松弛与居室交互'
    };
    const newSlots = [...activeLayout.slots, newSlot];
    updateLayout({
      slots: newSlots,
      characterCount: newSlots.length
    });
  };

  // Remove custom slot
  const handleRemoveSlot = (slotId: string) => {
    if (activeLayout.slots.length <= 1) return;
    const newSlots = activeLayout.slots.filter(s => s.id !== slotId);
    updateLayout({
      slots: newSlots,
      characterCount: newSlots.length
    });
  };

  // Check if current shot has an approved image (or is A00 with locked master)
  const hasBaseImage = Boolean(
    activeShot.revisions.length > 0 || (activeShot.templateCode === 'A00' && sceneMaster?.isLocked)
  );

  return (
    <div
      style={{
        width: isCollapsed ? 0 : width,
        minWidth: isCollapsed ? 0 : undefined
      }}
      className={`border-l flex flex-col h-full select-none z-30 shrink-0 transition-[width,background-color] duration-200 overflow-hidden ${
        isLight ? 'bg-[#FAF8F5] border-stone-200 text-stone-800' : 'bg-[#12141c] border-stone-800 text-stone-200'
      }`}
    >
      {/* 1. Header */}
      <div
        className={`px-4 py-3 border-b flex items-center justify-between shrink-0 ${
          isLight ? 'border-stone-200 bg-[#FAF8F5]' : 'border-white/10 bg-[#161822]'
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Sparkles className="w-3 h-3" />
          </div>
          <div className="whitespace-nowrap">
            <span className={`font-bold text-xs whitespace-nowrap ${isLight ? 'text-stone-900' : 'text-white'}`}>AI 摄影导演工作台</span>
            <span className="text-[9px] text-amber-500 ml-1.5 font-mono whitespace-nowrap">人居编排 v3.0</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border whitespace-nowrap ${
            isLight ? 'bg-amber-100/90 text-amber-900 border-amber-300' : 'bg-black/40 text-amber-400 border-amber-500/20'
          }`}>
            {String(activeShotIndex + 1).padStart(2, '0')} / {String(totalShots).padStart(2, '0')} 镜 ({getShotDisplayCode(activeShot)})
          </span>
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className={`p-1 rounded transition cursor-pointer ${
                isLight ? 'text-stone-400 hover:text-stone-800 hover:bg-stone-200' : 'text-neutral-400 hover:text-white hover:bg-white/10'
              }`}
              title="收起右侧导演工作台"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 极简影棚背景置换直通状态标识 (Sticky 顶置防遮挡，不论滚动到哪里均清晰提示) */}
      {(cfg.renderMode === 'studio_swap' || isShotUserUploaded) && (
        <div className={`px-3 py-2 border-b flex items-center justify-between text-[11px] shrink-0 transition-all ${
          isLight ? 'bg-emerald-50/90 text-emerald-900 border-emerald-200' : 'bg-emerald-950/40 text-emerald-300 border-emerald-800/50'
        }`}>
          <div className="flex items-center gap-1.5 font-medium min-w-0">
            <Zap className="w-3.5 h-3.5 text-emerald-500 shrink-0 animate-pulse" />
            <span className="truncate">当前镜头已激活<strong>极简换景直通</strong> (视角 100% 跟随实拍图)</span>
          </div>
          <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 shrink-0 ml-1">
            零视差
          </span>
        </div>
      )}

      {/* 2. Scrollable Body: Exactly Ordered as Requested:
          Scene Style → Model DNA → Human Layout → Lighting → 添加模特
      */}
      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3.5 space-y-3.5 text-xs">
        <motion.div
          key={activeShot.id}
          initial={{ opacity: 0.9, y: 2 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
          className="space-y-3.5"
        >

          {/* ═════════════════════════════════════════════════════════════
              生产生图模式 (全案机位编排 vs 极简影棚背景置换直通)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-2.5 rounded-xl border space-y-2 transition-all ${
            isLight ? 'bg-white border-stone-200/90 shadow-2xs' : 'bg-[#161822] border-white/10'
          }`}>
            <div className="flex items-center justify-between text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <Wand2 className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>生产直通模式</span>
              </span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono border ${
                cfg.renderMode === 'studio_swap'
                  ? (isLight ? 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20 font-bold')
                  : (isLight ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-amber-500/10 text-amber-300 border-amber-500/20')
              }`}>
                {cfg.renderMode === 'studio_swap' ? '⚡ 极简影棚直通 (零漂移)' : '🎬 全案机位编排 (深度)'}
              </span>
            </div>

            {/* 模式选择按钮组 */}
            <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-lg border ${
              isLight ? 'bg-stone-100 border-stone-200' : 'bg-black/40 border-white/5'
            }`}>
              <button
                type="button"
                onClick={() => onChangeComputeConfig?.({ renderMode: 'orchestration' })}
                className={`py-1.5 px-2 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  cfg.renderMode !== 'studio_swap'
                    ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
                    : isLight ? 'text-stone-600 hover:text-stone-900 hover:bg-white' : 'text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
                title="全案机位编排：A00~A09 多机位连续编排、空间母版锁定、模特人居编排与多模态解构"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>全案机位编排</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeComputeConfig?.({ renderMode: 'studio_swap' })}
                className={`py-1.5 px-2 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  cfg.renderMode === 'studio_swap'
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-500/20'
                    : isLight ? 'text-stone-600 hover:text-stone-900 hover:bg-white' : 'text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
                title="极简影棚背景置换：产品100%原样锁定零漂移，不拆解不丢单椅，一键更换户型与美学豪宅背景"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>极简影棚换景</span>
              </button>
            </div>

            {/* 模式专属说明 */}
            <div className={`text-[10px] leading-relaxed px-2 py-1.5 rounded-md border ${
              cfg.renderMode === 'studio_swap'
                ? (isLight ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800' : 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300')
                : (isLight ? 'bg-stone-50 border-stone-200 text-stone-500' : 'bg-white/5 border-white/5 text-neutral-400')
            }`}>
              {cfg.renderMode === 'studio_swap' ? (
                <span>
                  ⚡ <strong>极简模式生效中：</strong>已跳过繁琐特征识别与二次脑补。产品实拍照作为唯一绝对真值，家具结构、单椅与套组细节分毫不动，仅根据所选户型与美学模板智能置换背景墙、地面与窗外景！
                </span>
              ) : (
                <span>
                  🎬 <strong>全案编排模式：</strong>支持 A00~A09 多机位联动、空间母版继承、模特人居交互与分镜头特写。
                </span>
              )}
            </div>
          </div>

          {/* ═════════════════════════════════════════════════════════════
              生图计算模型选项 (支持 Gemini + GPT Image 2 快捷切换)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-2.5 rounded-xl border space-y-2 transition-all ${
            isLight ? 'bg-white border-stone-200/90 shadow-2xs' : 'bg-[#161822] border-white/10'
          }`}>
            <div className="flex items-center justify-between text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <Cpu className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>生图模型选项</span>
              </span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono border ${
                isLight ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-amber-500/10 text-amber-300 border-amber-500/20'
              }`}>
                {cfg.model.includes('gemini-3-pro')
                  ? 'Gemini 3 Pro (旗舰)'
                  : cfg.model.includes('gemini-3.1')
                  ? 'Gemini 3.1 Flash (高精)'
                  : cfg.model.includes('nano-banana-3-c')
                  ? 'Nano Banana 3-c (按次)'
                  : cfg.model.includes('nano-banana-3')
                  ? 'Nano Banana 3'
                  : cfg.model.includes('banana')
                  ? 'Nano Banana 2.1 (极速)'
                  : cfg.model.includes('gpt')
                  ? 'OpenAI GPT Image 2'
                  : 'Gemini 3 Pro (旗舰)'}
              </span>
            </div>

            {/* 模型快捷切换 Tabs: Gemini 3 Pro (商业旗舰) | Gemini 3.1 Flash (高精主力) | GPT Image 2 (写实微调) */}
            <div className={`grid grid-cols-3 gap-1 p-1 rounded-lg border ${
              isLight ? 'bg-stone-100 border-stone-200' : 'bg-black/40 border-white/5'
            }`}>
              <button
                type="button"
                onClick={() => onChangeComputeConfig?.({ model: 'gemini-3-pro-image-preview' })}
                className={`py-1 px-1 rounded-md text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 min-w-0 leading-tight transition-all cursor-pointer ${
                  cfg.model.includes('gemini-3-pro')
                    ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
                    : isLight ? 'text-stone-600 hover:text-stone-900 hover:bg-white' : 'text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
                title="Gemini 3 Pro (商业旗舰 · 3D空间透视与光影深度融合 · 推荐)"
              >
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Sparkles className="w-3 h-3 text-amber-950" />
                  <span>Gemini 3</span>
                </span>
                <span className="text-[8px] px-1 py-0.2 rounded bg-black/10 font-mono font-normal">Pro</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeComputeConfig?.({ model: 'gemini-3.1-flash-image-preview' })}
                className={`py-1 px-1 rounded-md text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 min-w-0 leading-tight transition-all cursor-pointer ${
                  cfg.model.includes('gemini-3.1')
                    ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
                    : isLight ? 'text-stone-600 hover:text-stone-900 hover:bg-white' : 'text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
                title="Gemini 3.1 Flash Image (高精主力 · 快速出图)"
              >
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Sparkles className="w-3 h-3" />
                  <span>Gemini</span>
                </span>
                <span className="text-[8px] px-1 py-0.2 rounded bg-black/10 font-mono font-normal">3.1</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeComputeConfig?.({ model: 'openai/gpt-image-2.6-flare-c' })}
                className={`py-1 px-1 rounded-md text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 min-w-0 leading-tight transition-all cursor-pointer ${
                  cfg.model.includes('gpt')
                    ? 'bg-amber-500 text-black shadow-md shadow-amber-500/20'
                    : isLight ? 'text-stone-600 hover:text-stone-900 hover:bg-white' : 'text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
                title="GPT Image 2.6 Flare（默认）· 下拉可切换 2.6 Sunburst 等"
              >
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Cpu className="w-3 h-3" />
                  <span>GPT 2.6</span>
                </span>
                <span className="text-[8px] px-1 py-0.2 rounded bg-black/10 font-mono font-normal">Flare</span>
              </button>
            </div>

            {/* 细分子模型与引擎参数下拉 */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className={`text-[10px] shrink-0 ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>模型微调核心:</span>
              <select
                value={cfg.model}
                onChange={(e) => onChangeComputeConfig?.({ model: e.target.value })}
                className={`flex-1 w-0 min-w-0 truncate border rounded px-2 py-1 text-[10px] focus:border-amber-400 outline-none font-mono ${
                  isLight ? 'bg-stone-50 border-stone-200 text-stone-900' : 'bg-black/50 border-white/10 text-amber-300'
                }`}
              >
                <optgroup label="Google Gemini 家族 (旗舰推荐)" className={isLight ? 'bg-white text-stone-800' : 'bg-[#161822] text-neutral-200'}>
                  <option value="gemini-3-pro-image-preview">Gemini 3 Pro Image (商业旗舰 · 3D空间透视与光影融合)</option>
                  <option value="gemini-3.1-flash-image-preview">Gemini 3.1 Flash Image (高精主力 · 快速响应)</option>
                  <option value="gemini-nano-banana-2.1-preview">Nano Banana 2.1 (极速草图 · 轻量多图融合)</option>
                  <option value="gemini-nano-banana-3">Nano Banana 3 (生图与编辑 · 最高 8K)</option>
                  <option value="gemini-nano-banana-3-c">Nano Banana 3-c (按次特价)</option>
                  <option value="gemini-2.5-flash-image">Gemini 2.5 Flash Image (超低延迟)</option>
                </optgroup>
                <optgroup label="OpenAI GPT Image 家族" className={isLight ? 'bg-white text-stone-800' : 'bg-[#161822] text-neutral-200'}>
                  <option value="openai/gpt-image-2.6-flare-c">GPT 2.6 Flare (默认 · 产品保真与中文排版准确)</option>
                  <option value="openai/gpt-image-2.6-sunburst-c">GPT 2.6 Sunburst (高质量终稿 · 光影质感更细腻)</option>
                  <option value="openai/gpt-image-2.5-flare-c">GPT 2.5 Flare (换景保透视)</option>
                  <option value="gpt-image-2">GPT Image 2 (电影级写实 · 材质保护)</option>
                  <option value="gpt-image-2-c">GPT Image 2-c (高一致性母版)</option>
                  <option value="gpt-image-2-all">GPT Image 2-all (全能写实增强)</option>
                  <option value="openai/gpt-image-2.5-sunburst-c">GPT 2.5 Sunburst (旗舰级高光细节 · 质感重绘)</option>
                </optgroup>
                <optgroup label="豆包 Seedream" className={isLight ? 'bg-white text-stone-800' : 'bg-[#161822] text-neutral-200'}>
                  <option value="doubao-seedream-5-5">Seedream 5.5 (多参考图生图 · 2K/4K，1K 按 2K 出)</option>
                </optgroup>
              </select>
            </div>

            {/* 多模型故障自动轮换开关 (Auto-Fallback) */}
            <div className={`p-2 rounded-lg border transition-all ${
              cfg.autoModelFallback === true
                ? isLight ? 'bg-amber-50/70 border-amber-300' : 'bg-amber-500/10 border-amber-500/25'
                : isLight ? 'bg-stone-50 border-stone-200' : 'bg-black/30 border-white/5'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${
                    cfg.autoModelFallback === true ? 'text-amber-500' : isLight ? 'text-stone-400' : 'text-neutral-500'
                  }`} />
                  <span className={`text-[11px] font-bold truncate ${isLight ? 'text-stone-800' : 'text-neutral-200'}`}>
                    多模型故障自动轮换
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeComputeConfig?.({ autoModelFallback: cfg.autoModelFallback !== true })}
                  className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    cfg.autoModelFallback === true ? 'bg-amber-500' : isLight ? 'bg-stone-300' : 'bg-neutral-700'
                  }`}
                  title={cfg.autoModelFallback === true ? '点击关闭自动轮换，严格直连当前选定模型' : '点击开启自动轮换，当前模型失败时自动重试备选模型'}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                      cfg.autoModelFallback === true ? 'translate-x-3.5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              <p className={`text-[9.5px] mt-1 leading-relaxed ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                {cfg.autoModelFallback === true
                  ? `✓ 开启中：若主模型超时或无图，自动按序轮试 ${describeFallbackChain(cfg.model)}，确保出图成功率。`
                  : '✕ 已关闭：仅严格直连当前模型，遇超时或接口异常直接报错，绝不降级为保底简图。'}
              </p>
            </div>

            {/* 极简换景两步出图：GPT 2.5 Flare 换景保构图 ➔ Nano Banana 2.1 精修（仅 A01~A09 生效） */}
            {cfg.renderMode === 'studio_swap' && (
              <div className={`p-2 rounded-lg border transition-all ${
                cfg.studioSwapRefinePass
                  ? isLight ? 'bg-emerald-50/70 border-emerald-300' : 'bg-emerald-500/10 border-emerald-500/25'
                  : isLight ? 'bg-stone-50 border-stone-200' : 'bg-black/30 border-white/5'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles className={`w-3.5 h-3.5 shrink-0 ${
                      cfg.studioSwapRefinePass ? 'text-emerald-500' : isLight ? 'text-stone-400' : 'text-neutral-500'
                    }`} />
                    <span className={`text-[11px] font-bold truncate ${isLight ? 'text-stone-800' : 'text-neutral-200'}`}>
                      两步出图 · 构图 + 精修
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeComputeConfig?.({ studioSwapRefinePass: !cfg.studioSwapRefinePass })}
                    className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      cfg.studioSwapRefinePass ? 'bg-emerald-500' : isLight ? 'bg-stone-300' : 'bg-neutral-700'
                    }`}
                    title={cfg.studioSwapRefinePass ? '点击关闭两步出图，按当前选定模型单次生成' : '点击开启两步出图'}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        cfg.studioSwapRefinePass ? 'translate-x-3.5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <p className={`text-[9.5px] mt-1 leading-relaxed ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                  {cfg.studioSwapRefinePass
                    ? '✓ 开启中：A01~A09 先用 GPT 2.5 Flare 换景保住实拍图角度，再用 Nano Banana 2.1 精修皮革纹理与清晰度（每镜多一次生成）。A00 母版不受影响。'
                    : '✕ 已关闭：A01~A09 按上方选定模型单次生成。'}
                </p>
              </div>
            )}

            {/* 产品功能位置设定 (每一组镜头默认保持关闭收起形态) */}
            <div className="space-y-1.5 pt-1.5 border-t border-white/5">
              <div className="flex items-center justify-between text-[10px]">
                <span className={`font-medium ${isLight ? 'text-stone-600' : 'text-neutral-300'}`}>产品功能位置设定:</span>
                <span className="font-mono text-[9px] text-amber-500 font-semibold">
                  {(cfg.functionalPositionState || 'closed') === 'closed' ? '保持关闭 (默认)' : '允许展开'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeComputeConfig?.({ functionalPositionState: 'closed' })}
                  className={`py-1.5 px-2 rounded-lg border text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    (cfg.functionalPositionState || 'closed') === 'closed'
                      ? 'bg-amber-500 text-black border-amber-400 font-bold shadow-xs'
                      : isLight
                      ? 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                      : 'bg-black/30 hover:bg-white/5 text-neutral-300 border-white/10'
                  }`}
                  title="全组镜头默认保持功能位关闭形态，电动脚踏收拢收起，标准直立座姿"
                >
                  <Lock className="w-3 h-3" />
                  <span className="text-[10px]">保持关闭 (默认)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeComputeConfig?.({ functionalPositionState: 'open' })}
                  className={`py-1.5 px-2 rounded-lg border text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    cfg.functionalPositionState === 'open'
                      ? 'bg-amber-500 text-black border-amber-400 font-bold shadow-xs'
                      : isLight
                      ? 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                      : 'bg-black/30 hover:bg-white/5 text-neutral-300 border-white/10'
                  }`}
                  title="允许展开功能位与电动脚踏"
                >
                  <Unlock className="w-3 h-3" />
                  <span className="text-[10px]">允许展开</span>
                </button>
              </div>
              <p className={`text-[9px] leading-tight ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                * 每一组镜头产品电动脚踏及展开机构默认保持严格收拢关闭形态
              </p>
            </div>

            {/* 出图精度 (Resolution) 选择控制 */}
            <div className="space-y-1.5 pt-1.5 border-t border-white/5">
              <div className="flex items-center justify-between text-[10px]">
                <span className={`font-medium ${isLight ? 'text-stone-600' : 'text-neutral-300'}`}>出图精度 (Resolution):</span>
                <span className="font-mono text-[9px] text-amber-500 font-semibold">
                  {calculateRenderDimensions(aspectRatio, (cfg.resolution as RenderResolution) || '2K').text}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['1K', '2K', '4K'] as const).map((res) => {
                  const isSelected = (cfg.resolution || '2K') === res;
                  const tag = res === '1K' ? '预览' : res === '2K' ? '旗舰' : '极清';
                  const subDesc = res === '1K' ? '极速试错' : res === '2K' ? '画册标准' : '巨幕印刷';
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() => onChangeComputeConfig?.({ resolution: res })}
                      className={`py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        isSelected
                          ? 'bg-amber-500 text-black border-amber-400 font-bold shadow-xs'
                          : isLight
                          ? 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                          : 'bg-black/30 hover:bg-white/5 text-neutral-300 border-white/10'
                      }`}
                      title={`${res} 出图精度 (${subDesc})`}
                    >
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-mono leading-tight">{res}</span>
                        <span className={`text-[8px] px-1 py-0.2 rounded font-normal leading-tight ${
                          isSelected ? 'bg-black/20 text-stone-900' : isLight ? 'bg-stone-200/60 text-stone-600' : 'bg-white/10 text-neutral-400'
                        }`}>
                          {tag}
                        </span>
                      </div>
                      <span className={`text-[8px] scale-90 -mt-0.5 ${isSelected ? 'text-stone-900/80 font-medium' : 'opacity-60'}`}>
                        {subDesc}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className={`text-[9px] flex items-center justify-between px-1.5 py-0.5 rounded font-mono ${
                isLight ? 'bg-stone-100 text-stone-500' : 'bg-black/30 text-neutral-400'
              }`}>
                <span>计算画幅: {aspectRatio}</span>
                <span>算法: Lanczos-3 锐化</span>
              </div>
            </div>

            {/* 生成候选数量控制 (默认 1 张模板，防止重复并发调用 API 与资源浪费) */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
              <span className={`text-[10px] shrink-0 font-medium ${isLight ? 'text-stone-600' : 'text-neutral-300'}`}>生成候选数量:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChangeComputeConfig?.({ candidateCount: 1 } as any)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-all cursor-pointer ${
                    ((cfg as any).candidateCount || 1) === 1
                      ? 'bg-amber-500 text-black border-amber-400 shadow-xs'
                      : isLight ? 'bg-stone-100 text-stone-600 border-stone-200 hover:text-stone-900' : 'bg-black/30 text-neutral-400 border-white/10 hover:text-white'
                  }`}
                >
                  1 张 (默认 · 推荐)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeComputeConfig?.({ candidateCount: 4 } as any)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-all cursor-pointer ${
                    ((cfg as any).candidateCount || 1) === 4
                      ? 'bg-amber-500 text-black border-amber-400 shadow-xs'
                      : isLight ? 'bg-stone-100 text-stone-600 border-stone-200 hover:text-stone-900' : 'bg-black/30 text-neutral-400 border-white/10 hover:text-white'
                  }`}
                >
                  4 张变体
                </button>
              </div>
            </div>
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION: Shot Material & Product Asset Switcher (分镜素材与产品绑定切换器)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border space-y-2.5 transition-all ${
            isLight
              ? 'bg-white border-stone-200/90 shadow-2xs'
              : 'bg-[#161822] border-white/10'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <Package className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>分镜参考素材与主品绑定</span>
              </span>

              {products && products.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsProductDropdownOpen(!isProductDropdownOpen)}
                    className="text-[10px] px-2 py-0.5 rounded-lg border font-bold flex items-center gap-1 transition cursor-pointer text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100"
                    title="在项目已录入的多款产品间切换"
                  >
                    <span>切换素材 ({products.length}款)</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>

                  {isProductDropdownOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-72 bg-white dark:bg-[#1a1c28] rounded-xl shadow-2xl border border-stone-200 dark:border-white/15 p-1.5 z-50 space-y-1">
                      <div className="px-2 py-1 text-[10px] text-stone-500 dark:text-neutral-400 font-bold border-b border-stone-100 dark:border-white/5">
                        选择当前镜头 ({getShotDisplayCode(activeShot)}) 绑定的产品素材
                      </div>
                      {products.map((p) => {
                        const isCurrent = (boundProduct?.id === p.id);
                        const pImg = p.cropImageUrl || p.referenceImages?.[0]?.publicUrl || p.sourceMasterImageUrl || '';
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              onBindShotProduct?.(activeShot.id, p.id);
                              onSelectProduct?.(p.id);
                              setIsProductDropdownOpen(false);
                            }}
                            className={`w-full text-left p-2 rounded-lg flex items-center gap-2 transition cursor-pointer text-xs ${
                              isCurrent
                                ? 'bg-amber-500/15 text-amber-900 dark:text-amber-300 font-bold border border-amber-400/40'
                                : 'hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-neutral-300'
                            }`}
                          >
                            {pImg ? (
                              <img src={pImg} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
                            ) : (
                              <div className="w-8 h-8 rounded bg-stone-200 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-bold text-[11px]">{p.name}</div>
                              <div className="text-[9px] opacity-60 font-mono truncate">{p.sku || p.id} · {p.colors?.[0] || '标准色'}</div>
                            </div>
                            {isCurrent && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 当前绑定素材展示 */}
            {activeShot.customReferenceImage ? (
              <div className="flex items-center gap-2.5 p-2 rounded-lg border bg-amber-50/50 dark:bg-amber-500/5 border-amber-300/80 dark:border-amber-500/30">
                <img
                  src={activeShot.customReferenceImage}
                  alt="Custom Shot Ref"
                  className="w-12 h-12 rounded object-cover shrink-0 border border-amber-300 shadow-2xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1">
                    <span>{['A00', 'A01'].includes(activeShot.templateCode) ? 'A00 / A01 共用镜头素材' : '本镜头素材'}</span>
                  </div>
                  <div className="text-[10px] text-stone-500 dark:text-neutral-400 mt-0.5">
                    已锁定当前上传图为最高真值
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveCustomShotRef?.(activeShot.id)}
                  className="p-1 rounded text-stone-400 hover:text-rose-500 text-[10px] cursor-pointer"
                  title="移除专属素材，恢复主品绑定"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </div>
            ) : boundProduct ? (
              <div className="flex items-center gap-2.5 p-2 rounded-lg border bg-stone-50 dark:bg-black/30 border-stone-200 dark:border-white/5">
                {(() => {
                  const pImg = boundProduct.cropImageUrl || boundProduct.referenceImages?.[0]?.publicUrl || boundProduct.sourceMasterImageUrl || '';
                  return pImg ? (
                    <img src={pImg} alt="" className="w-12 h-12 rounded object-cover shrink-0 border border-stone-300 dark:border-white/10 shadow-2xs" />
                  ) : (
                    <div className="w-12 h-12 rounded bg-stone-200 dark:bg-white/10 shrink-0" />
                  );
                })()}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate text-stone-900 dark:text-stone-100">{boundProduct.name}</div>
                  <div className="text-[10px] font-mono text-stone-500 dark:text-neutral-400 mt-0.5 truncate">
                    {boundProduct.sku} · {boundProduct.colors?.[0] || '标准色'} · {boundProduct.dimensions?.width}×{boundProduct.dimensions?.depth}mm
                  </div>
                </div>
              </div>
            ) : null}

            {/* 专属素材导入按钮与解绑选项 */}
            <div className="flex items-center gap-1.5 pt-0.5">
              <input
                ref={shotCustomFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onUploadCustomShotRef?.(activeShot.id, file);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => shotCustomFileInputRef.current?.click()}
                className="flex-1 py-1.5 px-2 rounded-lg border text-[10px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer bg-white dark:bg-white/5 hover:bg-stone-50 dark:hover:bg-white/10 border-stone-200 dark:border-white/10 text-stone-700 dark:text-neutral-300"
                title="直接导入针对本镜头的专属实拍或45°视角素材"
              >
                <Upload className="w-3 h-3 text-amber-500" />
                <span>导入本镜头专属素材 (如45°图)</span>
              </button>

              {activeShot.templateCode !== 'A00' && (
                <button
                  type="button"
                  onClick={() => onToggleDecoupleMaster?.(activeShot.id, !activeShot.decoupleOldMaster)}
                  className={`py-1.5 px-2 rounded-lg border text-[10px] font-bold transition flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                    computeConfig?.renderMode === 'studio_swap' || !activeShot.decoupleOldMaster
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 shadow-2xs'
                      : 'bg-amber-500 text-black border-amber-400 shadow-2xs'
                  }`}
                  title={
                    computeConfig?.renderMode === 'studio_swap'
                      ? '极简影棚换景模式下，前景家具100%锁定本镜素材，背景100%对齐 A00 空间母版'
                      : activeShot.decoupleOldMaster
                      ? '当前已解除 A00 母版锁定（独立生成新房间背景）；点击可恢复锁定 A00 空间母版'
                      : '当前已锁定 A00 空间母版背景（跨镜头保持同一房间硬装与窗景）；点击可切换为纯新素材独立重绘'
                  }
                >
                  {computeConfig?.renderMode === 'studio_swap' || !activeShot.decoupleOldMaster ? (
                    <>
                      <Lock className="w-3 h-3 text-emerald-500" />
                      <span>已锁 A00 母版背景</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>纯新素材重绘 (不锁母版)</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* A00 空间母版视觉参考状态条 */}
            {activeShot.templateCode !== 'A00' && sceneMaster?.imageUrl && (
              <div
                className={`flex items-center gap-2 p-2 rounded-lg border text-[10px] transition ${
                  computeConfig?.renderMode === 'studio_swap' || !activeShot.decoupleOldMaster
                    ? 'bg-emerald-50/60 dark:bg-emerald-500/10 border-emerald-300/70 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50/60 dark:bg-amber-500/10 border-amber-300/70 dark:border-amber-500/30 text-amber-900 dark:text-amber-200'
                }`}
              >
                <img
                  src={sceneMaster.imageUrl}
                  alt="A00 Scene Master"
                  className="w-9 h-7 rounded object-cover shrink-0 border border-emerald-400/50"
                />
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="font-bold truncate">
                    {computeConfig?.renderMode === 'studio_swap' || !activeShot.decoupleOldMaster
                      ? '已关联 A00 空间母版 (同房间背景锁定)'
                      : '已解除 A00 母版锁定 (将独立生成新房间背景)'}
                  </div>
                  <div className="opacity-75 truncate mt-0.5">
                    {computeConfig?.renderMode === 'studio_swap'
                      ? '前景家具锁死本镜素材 · 墙面/窗景/地板100%参考 A00 母版'
                      : !activeShot.decoupleOldMaster
                      ? '当前分镜将严格继承 A00 母版的房间硬装与光影'
                      : '如需保持与 A00 相同背景，请点击上方按钮恢复锁定'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Quick Render Base Shot Header Button */}
          <div className="space-y-1.5">
            {/* 空间母版未确立警示横幅：防止分镜在无母版约束下独立盲跑乱生成 */}
            {activeShot.templateCode !== 'A00' && !sceneMaster && (
              <div className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 transition-all ${
                isLight ? 'bg-amber-50/90 border-amber-300/80 text-amber-900 shadow-2xs' : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
              }`}>
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1">
                  <div className="flex items-center justify-between font-bold">
                    <span>空间母版未确立 (缺少硬装基准)</span>
                    {onGenerateSceneMaster && (
                      <button
                        type="button"
                        onClick={onGenerateSceneMaster}
                        disabled={isGeneratingCurrent || isGeneratingAll}
                        className="text-[11px] px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-stone-950 font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        先生成 A00 母版 →
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed opacity-85">
                    当前镜头尚未绑定全局空间母版。直接生成将独立想象空间硬装，导致各镜头风格不连贯。推荐先确立 A00 母版或直接点击下方「一键生成全部」自动完成母版约束。
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                onClick={onGenerateCurrentShot}
                disabled={isGeneratingCurrent || isGeneratingAll || isGeneratingHuman}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 border font-bold rounded-xl transition cursor-pointer disabled:opacity-60 ${
                  isLight
                    ? 'bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent hover:bg-amber-500/20 border-amber-400/50 text-amber-900 shadow-2xs'
                    : 'bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent hover:bg-amber-500/25 border-amber-500/30 text-amber-300'
                }`}
              >
                {isGeneratingCurrent ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-500" />
                ) : (
                  <Camera className="w-3.5 h-3.5 text-amber-500" />
                )}
                <span className="text-xs">
                  {isGeneratingCurrent
                    ? `正在渲染 ${getShotDisplayCode(activeShot)} 基础机位...`
                    : activeShot.templateCode === 'A00'
                    ? (sceneMaster?.isLocked ? '重新生成 A00 空间母版' : '生成并锁定 A00 空间母版')
                    : ((cfg as any).candidateCount > 1 ? `生成 ${getShotDisplayCode(activeShot)} 基础机位 (${(cfg as any).candidateCount} 候选)` : `生成 ${getShotDisplayCode(activeShot)} 基础机位 (单张精修)`)}
                </span>
              </button>

              {/* 当正在生成时，渲染醒目的打断按钮 */}
              {isGeneratingCurrent && onCancelRendering && (
                <button
                  type="button"
                  onClick={onCancelRendering}
                  className="px-3 py-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
                  title="立即打断当前渲染"
                >
                  <XCircle className="w-4 h-4 text-rose-500" />
                  <span>打断</span>
                </button>
              )}
            </div>

            {/* 若后台有其他机位正在并行渲染，展示并发进度提示（绝不阻塞当前机位生成） */}
            {((backgroundRenderingShotCodes && backgroundRenderingShotCodes.length > 0) || (renderingShotCode && renderingShotCode !== activeShot.templateCode)) && (
              <div className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] ${
                isLight ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-sky-950/30 border-sky-500/30 text-sky-300'
              }`}>
                <div className="flex items-center gap-1.5 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse shrink-0" />
                  <span className="truncate">
                    后台并行渲染中: {backgroundRenderingShotCodes && backgroundRenderingShotCodes.length > 0
                      ? backgroundRenderingShotCodes.join(', ')
                      : renderingShotCode} 机位
                  </span>
                </div>
                <span className="text-[10px] text-sky-600 dark:text-sky-400 font-mono font-bold shrink-0 ml-1.5">
                  {(backgroundRenderingShotCodes && backgroundRenderingShotCodes.length > 0 ? backgroundRenderingShotCodes.length : 1)}并发中
                </span>
              </div>
            )}
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION 1: Scene Style (空间风格)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border space-y-2 transition-all ${
            isLight
              ? 'bg-white border-stone-200/90 shadow-2xs hover:border-amber-400/60'
              : 'bg-[#161822] border-white/10 hover:border-amber-500/40'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <Layers className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>1. 空间风格 (Scene Style)</span>
              </span>
              <button
                onClick={() => setIsStyleModalOpen(true)}
                className={`text-[10px] flex items-center gap-0.5 cursor-pointer font-medium ${
                  isLight ? 'text-amber-700 hover:text-amber-900' : 'text-amber-400 hover:text-amber-300'
                }`}
              >
                <span>图库切换</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            {activeAssets?.style ? (
              <div
                className={`group flex flex-col p-2 rounded-lg border transition-all ${
                  isLight
                    ? 'bg-stone-50 border-stone-200/80 hover:border-amber-400'
                    : 'bg-black/40 border-white/5 hover:border-amber-500/30'
                }`}
              >
                <div
                  onClick={() => setIsStyleModalOpen(true)}
                  className="flex gap-2.5 cursor-pointer"
                >
                  <div className={`w-14 h-14 rounded-lg overflow-hidden shrink-0 relative ${isLight ? 'bg-stone-200' : 'bg-black/60'}`}>
                    <img
                      src={activeAssets.style.thumbnail}
                      alt={activeAssets.style.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    <div className={`text-xs font-bold transition-colors truncate ${
                      isLight ? 'text-stone-900 group-hover:text-amber-700' : 'text-white group-hover:text-amber-400'
                    }`}>
                      {activeAssets.style.name}
                    </div>
                    <div className={`text-[10px] flex items-center gap-1 mt-0.5 ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-medium ${
                        isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/10 text-amber-300'
                      }`}>
                        {activeAssets.style.category}
                      </span>
                      <span className="truncate">{activeAssets.style.lightingTone}</span>
                    </div>
                  </div>
                </div>

                {/* 关键功能：直接设为空间母版，避免二次生成 */}
                <button
                  type="button"
                  onClick={() => {
                    if (activeAssets.style) {
                      onApplyStyleAsMasterDirectly?.(activeAssets.style);
                    }
                  }}
                  className={`w-full mt-2 py-1.5 px-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-98 ${
                    sceneMaster?.imageUrl === (activeAssets.style.coverImage || activeAssets.style.thumbnail)
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : isLight
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-900 hover:text-black'
                      : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300 hover:text-white'
                  }`}
                  title="直接将此风格原图锁定为空间母版，避免二次生成，100%保持大平层开阔视野"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {sceneMaster?.imageUrl === (activeAssets.style.coverImage || activeAssets.style.thumbnail)
                      ? '✓ 已设为当前空间母版 (原图大视野)'
                      : '🎯 直接设为空间母版 (免二次生成)'}
                  </span>
                </button>
              </div>
            ) : selectedStyle ? (
              <div
                className={`group flex flex-col p-2.5 rounded-lg border transition-all ${
                  isLight
                    ? 'bg-amber-50/60 border-amber-200/80 hover:border-amber-400'
                    : 'bg-amber-950/20 border-amber-500/20 hover:border-amber-500/40'
                }`}
              >
                <div
                  onClick={() => setIsStyleModalOpen(true)}
                  className="flex gap-2.5 cursor-pointer items-center"
                >
                  <div className={`w-11 h-11 rounded-lg overflow-hidden shrink-0 flex items-center justify-center font-bold text-xs ${
                    isLight ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}>
                    {selectedStyle.code}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    <div className={`text-xs font-bold transition-colors truncate ${
                      isLight ? 'text-stone-900 group-hover:text-amber-800' : 'text-white group-hover:text-amber-300'
                    }`}>
                      {selectedStyle.name}
                    </div>
                    <div className={`text-[10px] flex items-center gap-1.5 mt-0.5 ${isLight ? 'text-stone-600' : 'text-neutral-400'}`}>
                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-medium ${
                        isLight ? 'bg-amber-200/70 text-amber-900' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        已选风格
                      </span>
                      <span className="truncate">{(selectedStyle as any).dominantTone || (selectedStyle as any).lightingTone || selectedStyle.colorPalette?.[0] || '预设风格'}</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setIsStyleModalOpen(true)}
                className={`w-full py-2.5 border border-dashed rounded-lg flex items-center justify-center gap-1.5 cursor-pointer text-xs ${
                  isLight
                    ? 'border-stone-300 text-stone-600 hover:text-stone-900 bg-stone-50 hover:bg-stone-100'
                    : 'border-white/15 text-neutral-400 hover:text-white bg-black/20'
                }`}
              >
                <Plus className="w-3.5 h-3.5 text-amber-500" />
                <span>选择空间风格资产</span>
              </button>
            )}
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION 2: Model DNA (角色资产 / AI 识别)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border space-y-2 transition-all ${
            isLight
              ? 'bg-white border-stone-200/90 shadow-2xs hover:border-purple-300'
              : 'bg-[#161822] border-white/10 hover:border-purple-500/40'
          }`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <User className={`w-3.5 h-3.5 ${isLight ? 'text-purple-600' : 'text-purple-400'}`} />
                <span>2. 角色资产 (Model DNA)</span>
              </span>
              <button
                onClick={() => setIsModelModalOpen(true)}
                className={`text-[10px] flex items-center gap-0.5 cursor-pointer font-medium ${
                  isLight ? 'text-purple-700 hover:text-purple-900' : 'text-purple-400 hover:text-purple-300'
                }`}
              >
                <span>导入角色 / AI识别</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            {availableModels.length > 0 ? (
              <div className="space-y-1.5">
                <div className={`flex items-center justify-between text-[10px] ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                  <div className="flex items-center gap-1.5">
                    <span>已导入 {availableModels.length} 个角色资产</span>
                    <button
                      onClick={handleAlignAllImportedModels}
                      className={`text-[9px] px-2 py-0.5 rounded font-semibold flex items-center gap-1 transition cursor-pointer ${
                        isLight
                          ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                          : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40'
                      }`}
                      title="一键将已导入的全部人物 1:1 关联到编排器各个槽位"
                    >
                      <Link2 className="w-2.5 h-2.5" />
                      <span>一键对齐编排</span>
                    </button>
                  </div>
                  <button
                    onClick={() => setIsModelModalOpen(true)}
                    className={`hover:underline text-[9px] ${isLight ? 'text-purple-700' : 'text-purple-400'}`}
                  >
                    管理角色
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {availableModels.map(m => {
                    const assignedSlots = getModelAssignedSlots(m.id);
                    const isAssigned = assignedSlots.length > 0;
                    return (
                      <div
                        key={m.id}
                        onClick={() => handleToggleModelInLayout(m)}
                        title={isAssigned ? `点击移出编排（当前位于槽位 ${assignedSlots.map(a => a.index).join(', ')}）` : '点击快速加入编排槽位'}
                        className={`group relative flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer transition-all ${
                          isAssigned
                            ? isLight
                              ? 'bg-amber-50/70 border-amber-400/90 shadow-2xs ring-1 ring-amber-400/30'
                              : 'bg-amber-500/10 border-amber-500/50 shadow-md ring-1 ring-amber-500/30'
                            : isLight
                              ? 'bg-stone-50 border-stone-200/80 hover:border-purple-300'
                              : 'bg-black/40 border-white/5 hover:border-purple-500/30'
                        }`}
                      >
                        <div className={`relative w-8 h-8 rounded-full overflow-hidden shrink-0 ${isLight ? 'bg-stone-200' : 'bg-black/60'}`}>
                          <img src={m.thumbnail || m.coverImage} alt={m.nameZh || m.name} className="w-full h-full object-cover" />
                          {isAssigned && (
                            <div className="absolute inset-0 bg-amber-500/20 flex items-center justify-center">
                              <span className="text-[8px] font-black font-mono text-amber-950 dark:text-amber-200 bg-amber-400 px-1 rounded-full leading-none py-0.5">
                                {assignedSlots.map(a => a.index).join(',')}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <div className={`text-[11px] font-bold truncate ${isLight ? 'text-stone-900' : 'text-white'}`}>{m.nameZh || m.name}</div>
                            {isAssigned ? (
                              <span className="text-[8px] font-mono px-1 py-0.2 rounded font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
                                槽位{assignedSlots.map(a => a.index).join(',')}
                              </span>
                            ) : (
                              <span className="text-[8px] px-1 py-0.2 rounded text-neutral-400 border border-white/5 shrink-0 opacity-60 group-hover:opacity-100">
                                未编排
                              </span>
                            )}
                          </div>
                          <div className={`text-[9px] truncate ${isLight ? 'text-purple-700' : 'text-purple-400'}`}>{m.ageGroup || '成熟知性'}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className={`text-[10px] leading-relaxed ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                  系统已清除默认固定家庭角色。请通过【导入角色资产 / AI识别】上传人物卡、多视角图或服装图，自动提取 Model DNA。
                </p>
                <button
                  onClick={() => setIsModelModalOpen(true)}
                  className={`w-full py-2.5 border border-dashed rounded-xl flex items-center justify-center gap-1.5 transition-all font-medium text-xs cursor-pointer ${
                    isLight
                      ? 'border-purple-300 hover:border-purple-500 bg-purple-50/70 hover:bg-purple-100/80 text-purple-900'
                      : 'border-purple-500/30 hover:border-purple-500/60 bg-purple-500/5 hover:bg-purple-500/10 text-purple-300/90 hover:text-purple-200'
                  }`}
                >
                  <UserPlus className={`w-3.5 h-3.5 ${isLight ? 'text-purple-700' : 'text-purple-400'}`} />
                  <span>上传人物资产卡 / AI 识别 Model DNA</span>
                </button>
              </div>
            )}
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION 3: Human Layout (人物编排器 - 允许折叠)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border space-y-2.5 transition-all ${
            isLight
              ? 'bg-gradient-to-br from-amber-50/70 via-stone-50/30 to-white border-amber-300/60 shadow-2xs'
              : 'bg-gradient-to-br from-[#1b1928] to-[#151722] border-amber-500/30 shadow-lg'
          }`}>
            <div
              onClick={() => setIsHumanLayoutCollapsed(!isHumanLayoutCollapsed)}
              className="flex items-center justify-between cursor-pointer select-none hover:opacity-90 transition-opacity"
            >
              <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isLight ? 'text-amber-900' : 'text-amber-300'}`}>
                <Users className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>3. 人物编排器 (Human Layout)</span>
              </span>
              <div className="flex items-center gap-1.5">
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold border ${
                  isLight ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}>
                  {activeLayout.characterCount} 人阵容
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isLight ? 'text-amber-700' : 'text-amber-400'
                  } ${isHumanLayoutCollapsed ? '-rotate-90' : ''}`}
                />
              </div>
            </div>

            {!isHumanLayoutCollapsed ? (
              <div className="space-y-2.5 animate-in fade-in duration-150">
                {/* AI 智能构思人物编排入口卡片 */}
                <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 shadow-xs transition-all ${
                  isLight
                    ? 'bg-gradient-to-r from-amber-100/80 via-amber-50 to-white border-amber-300'
                    : 'bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent border-amber-500/30'
                }`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                        <span className={isLight ? 'text-amber-950 font-bold' : 'text-white'}>AI 智能人物编排构思</span>
                        <span className="text-[9px] px-1 py-0.2 rounded font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          图像识别 + 意图
                        </span>
                      </div>
                      <p className={`text-[10px] truncate ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                        扫描沙发座次动线，构思动作并自动匹配角色库
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsAiChoreographerOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-bold transition shadow-xs cursor-pointer shrink-0 active:scale-95 flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3 text-black" />
                    <span>智能构思</span>
                  </button>
                </div>

                {/* Mode Switcher: 支持全员对齐 / 4人 / 6人 / 自定义 */}
                <div className={`grid grid-cols-4 gap-1 p-0.5 rounded-lg border text-[10px] ${
                  isLight ? 'bg-stone-100 border-stone-200' : 'bg-black/50 border-white/10'
                }`}>
                  <button
                    onClick={() => handleSwitchLayoutMode('imported')}
                    className={`py-1 rounded font-medium transition ${
                      activeLayout.slots.length === availableModels.length && availableModels.length > 0
                        ? 'bg-amber-500 text-black font-bold shadow'
                        : isLight ? 'text-stone-600 hover:text-stone-900' : 'text-neutral-400 hover:text-white'
                    }`}
                    title="槽位数与导入角色数完全 1:1 精确对应"
                  >
                    对齐({availableModels.length}人)
                  </button>
                  <button
                    onClick={() => handleSwitchLayoutMode('4')}
                    className={`py-1 rounded font-medium transition ${
                      activeLayout.mode === '4' && activeLayout.slots.length === 4
                        ? 'bg-amber-500 text-black font-bold shadow'
                        : isLight ? 'text-stone-600 hover:text-stone-900' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    4 人阵容
                  </button>
                  <button
                    onClick={() => handleSwitchLayoutMode('6')}
                    className={`py-1 rounded font-medium transition ${
                      activeLayout.mode === '6' && activeLayout.slots.length === 6
                        ? 'bg-amber-500 text-black font-bold shadow'
                        : isLight ? 'text-stone-600 hover:text-stone-900' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    6 人阵容
                  </button>
                  <button
                    onClick={() => handleSwitchLayoutMode('custom')}
                    className={`py-1 rounded font-medium transition ${
                      activeLayout.mode === 'custom'
                        ? 'bg-amber-500 text-black font-bold shadow'
                        : isLight ? 'text-stone-600 hover:text-stone-900' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    自定义
                  </button>
                </div>

                {/* 影棚动作模板快捷套用与当前镜头推荐 (商业对齐) */}
                {(() => {
                  const recommendedTpl = getRecommendedStudioTemplate(activeShot.templateCode);
                  return (
                    <div className={`p-2 rounded-xl border text-[10px] space-y-1.5 ${
                      isLight ? 'bg-amber-50/70 border-amber-200' : 'bg-amber-500/10 border-amber-500/25'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold flex items-center gap-1 text-amber-800 dark:text-amber-300">
                          <Users className="w-3 h-3 text-amber-500" />
                          <span>影棚动作模板 ({activeShot.templateCode} 镜头推荐)</span>
                        </span>
                        <span className="font-mono text-[9px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-800 dark:text-amber-200 font-semibold">
                          {recommendedTpl.badge.split('·')[0].trim()}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-stone-700 dark:text-neutral-200 font-medium text-[11px]">
                          {recommendedTpl.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const newSlots = mapStudioSlotsToAssignments(recommendedTpl, availableModels);
                            updateLayout({
                              characterCount: newSlots.length,
                              mode: recommendedTpl.mode,
                              slots: newSlots,
                              ...labelLayoutAction(newSlots, templateActionLabel(recommendedTpl))
                            });
                          }}
                          className="shrink-0 px-2 py-0.5 rounded font-bold bg-amber-500 hover:bg-amber-400 text-black transition active:scale-95 shadow-2xs cursor-pointer flex items-center gap-0.5 text-[10px]"
                          title="一键套用此影棚推荐动作与槽位"
                        >
                          <span>一键套用</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {/* 5套模板快捷切换下拉 */}
                      <select
                        onChange={(e) => {
                          const found = STUDIO_CHOREOGRAPHY_TEMPLATES.find(t => t.id === e.target.value);
                          if (found) {
                            const newSlots = mapStudioSlotsToAssignments(found, availableModels);
                            updateLayout({
                              characterCount: newSlots.length,
                              mode: found.mode,
                              slots: newSlots,
                              ...labelLayoutAction(newSlots, templateActionLabel(found))
                            });
                          }
                        }}
                        defaultValue=""
                        className={`w-full border rounded px-1.5 py-1 text-[10px] outline-none cursor-pointer ${
                          isLight ? 'bg-white border-amber-300 text-stone-800' : 'bg-black/50 border-white/10 text-neutral-200'
                        }`}
                      >
                        <option value="" disabled>-- 切换其他影棚动作模板 (A00~A09 共16套) --</option>
                        {STUDIO_CHOREOGRAPHY_TEMPLATES.map(t => (
                          <option key={t.id} value={t.id}>
                            {t.targetShotCode}: {t.name} ({t.count}人)
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })()}

                {/* 数量与对象对应状态栏 */}
                {(() => {
                  const uniqueAssignedCount = new Set(activeLayout.slots.map(s => s.modelId).filter(Boolean)).size;
                  const hasUnassigned = activeLayout.slots.some(s => !s.modelId);
                  const isCountMismatched = activeLayout.slots.length !== availableModels.length;

                  if (hasUnassigned) {
                    return (
                      <div className={`p-1.5 rounded-lg border text-[10px] flex items-center justify-between gap-1.5 ${
                        isLight ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      }`}>
                        <div className="flex items-center gap-1 min-w-0">
                          <AlertTriangle className="w-3 h-3 shrink-0 text-amber-500" />
                          <span className="truncate">存在未关联人物的槽位</span>
                        </div>
                        <button
                          onClick={handleAlignAllImportedModels}
                          className="shrink-0 underline hover:opacity-80 font-bold"
                        >
                          一键对齐导入角色
                        </button>
                      </div>
                    );
                  }

                  if (isCountMismatched) {
                    return (
                      <div className={`p-1.5 rounded-lg border text-[10px] flex items-center justify-between gap-1.5 ${
                        isLight ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                      }`}>
                        <span className="truncate">
                          编排 {activeLayout.slots.length} 人 · 导入资产 {availableModels.length} 人
                        </span>
                        <button
                          onClick={handleAlignAllImportedModels}
                          className="shrink-0 underline hover:opacity-80 font-bold"
                        >
                          同步为 {availableModels.length} 人
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div className={`p-1.5 rounded-lg border text-[10px] flex items-center gap-1.5 ${
                      isLight ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    }`}>
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span>编排人数 ({activeLayout.slots.length}人) 与已导入角色 100% 精确对应</span>
                    </div>
                  );
                })()}

                {/* Slots List */}
                <div className="space-y-2 max-h-64 overflow-y-auto pr-2 scrollbar-thin">
                  {activeLayout.slots.map((slot, idx) => {
                    const boundModel = availableModels.find(m => m.id === slot.modelId);
                    return (
                      <div
                        key={slot.id}
                        className={`p-2 rounded-lg border space-y-2 transition-all text-[11px] ${
                          !boundModel
                            ? isLight
                              ? 'bg-rose-50/30 border-rose-300/80'
                              : 'bg-rose-500/5 border-rose-500/30'
                            : isLight
                              ? 'bg-white border-stone-200/90 shadow-2xs hover:border-amber-300'
                              : 'bg-black/40 border-white/5 hover:border-amber-500/20'
                        }`}
                      >
                        {/* 1. 槽位卡片头部：序号、角色标签与右上角独立的删除按钮 (彻底消除遮挡与误触) */}
                        <div className={`flex items-center justify-between gap-1.5 pb-1.5 border-b ${
                          isLight ? 'border-stone-100' : 'border-white/5'
                        }`}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`w-4 h-4 rounded-full text-[9px] font-mono font-bold flex items-center justify-center shrink-0 ${
                              isLight ? 'bg-amber-100 text-amber-900' : 'bg-amber-500/20 text-amber-400'
                            }`}>
                              {idx + 1}
                            </span>
                            <span className={`text-[10px] font-semibold truncate ${
                              isLight ? 'text-stone-600' : 'text-neutral-400'
                            }`}>
                              角色位 {idx + 1}
                            </span>
                            {boundModel && (
                              <span className={`text-[9px] px-1.5 py-0.2 rounded font-medium border truncate max-w-[120px] ${
                                isLight
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                              }`}>
                                {boundModel.ageGroup || boundModel.roleType || '已绑定'}
                              </span>
                            )}
                          </div>

                          {activeLayout.slots.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSlot(slot.id)}
                              className={`px-1.5 py-0.5 rounded text-[9px] flex items-center gap-1 transition shrink-0 cursor-pointer border ${
                                isLight
                                  ? 'text-stone-400 hover:text-rose-600 hover:bg-rose-50 border-stone-200 hover:border-rose-200'
                                  : 'text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 border-white/10 hover:border-rose-500/20'
                              }`}
                              title="删除该角色位"
                            >
                              <Trash2 className="w-3 h-3 text-rose-400" />
                              <span>删除角色</span>
                            </button>
                          )}
                        </div>

                        {/* 2. 模特选择器 (独立一行，头像 + 全宽下拉框，空间充裕，绝不与任何操作按钮重叠) */}
                        <div className="flex items-center gap-1.5">
                          {/* 模特头像 */}
                          {boundModel ? (
                            <div className="w-5 h-5 rounded-full overflow-hidden shrink-0 border border-amber-500/50">
                              <img
                                src={boundModel.thumbnail || boundModel.coverImage}
                                alt={boundModel.nameZh || boundModel.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full border border-dashed border-rose-400/60 flex items-center justify-center shrink-0">
                              <User className="w-2.5 h-2.5 text-rose-400" />
                            </div>
                          )}

                          <select
                            value={slot.modelId || ''}
                            onChange={(e) => {
                              const mId = e.target.value;
                              const found = availableModels.find(m => m.id === mId);
                              handleUpdateSlot(slot.id, {
                                modelId: mId || undefined,
                                modelName: found ? (found.nameZh || found.name) : undefined
                              });
                            }}
                            className={`border rounded px-2 py-1 pr-6 text-[10px] focus:border-amber-400 outline-none flex-1 min-w-0 truncate font-medium cursor-pointer ${
                              !slot.modelId
                                ? isLight ? 'bg-rose-50 border-rose-300 text-rose-800 font-semibold' : 'bg-rose-500/10 border-rose-500/30 text-rose-300 font-semibold'
                                : isLight ? 'bg-stone-50 border-stone-200 text-stone-900' : 'bg-[#1e202e] border-white/15 text-white'
                            }`}
                          >
                            <option value="">-- 请选择关联人物 --</option>
                            {availableModels.map(m => (
                              <option key={m.id} value={m.id}>
                                {m.nameZh || m.name} ({m.ageGroup || m.roleType || '已导入角色'})
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Position Input */}
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] shrink-0 ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>位置:</span>
                          <input
                            type="text"
                            value={slot.positionDesc}
                            onChange={(e) => handleUpdateSlot(slot.id, { positionDesc: e.target.value })}
                            placeholder="例如：主沙发一号电动功能位"
                            className={`flex-1 border rounded px-1.5 py-0.5 text-[10px] focus:border-amber-400 outline-none truncate ${
                              isLight ? 'bg-stone-50 border-stone-200 text-stone-900' : 'bg-black/50 border-white/10 text-white'
                            }`}
                          />
                        </div>

                        {/* Action Input */}
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] shrink-0 ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>动作:</span>
                          <input
                            type="text"
                            value={slot.actionDesc}
                            onChange={(e) => handleUpdateSlot(slot.id, { actionDesc: e.target.value })}
                            placeholder="例如：展开脚托半躺，手持画册与家人交谈"
                            className={`flex-1 border rounded px-1.5 py-0.5 text-[10px] focus:border-amber-400 outline-none truncate ${
                              isLight ? 'bg-stone-50 border-stone-200 text-stone-900' : 'bg-black/50 border-white/10 text-white'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Custom Mode: Add Slot Button */}
                {activeLayout.mode === 'custom' && (
                  <button
                    onClick={handleAddSlot}
                    className={`w-full py-1.5 border border-dashed rounded-lg text-[10px] flex items-center justify-center gap-1 transition cursor-pointer ${
                      isLight
                        ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                        : 'border-amber-500/30 hover:border-amber-500/50 bg-amber-500/5 text-amber-300/80 hover:text-amber-200'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加角色位</span>
                  </button>
                )}

                {/* Disallow Extra Characters Checkbox */}
                <div
                  onClick={() => updateLayout({ disallowExtraCharacters: !activeLayout.disallowExtraCharacters })}
                  className={`flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer text-[10px] ${
                    isLight
                      ? 'bg-stone-50 border-stone-200 hover:border-stone-300 text-stone-700'
                      : 'bg-black/30 border-white/5 hover:border-white/15 text-neutral-300'
                  }`}
                >
                  {activeLayout.disallowExtraCharacters ? (
                    <CheckSquare className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  )}
                  <span className="select-none">禁止新增额外人物 (严格锁定人数，杜绝杂乱路人)</span>
                </div>
              </div>
            ) : (
              <div
                onClick={() => setIsHumanLayoutCollapsed(false)}
                className={`p-1.5 rounded-lg border text-[10px] font-mono text-center cursor-pointer transition ${
                  isLight
                    ? 'bg-white border-amber-200 text-stone-600 hover:border-amber-400'
                    : 'bg-black/40 border-white/5 text-neutral-400 hover:border-amber-500/30'
                }`}
              >
                当前模式: {activeLayout.mode === '4' ? '4人阵容' : activeLayout.mode === '6' ? '6人阵容' : '自定义阵容'} · 已配置 {activeLayout.slots.length} 个角色位 (已折叠，点击展开)
              </div>
            )}
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION 4: 添加模特 (基于当前镜头生成人物版)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border-2 space-y-2.5 transition-all ${
            isLight
              ? 'bg-gradient-to-br from-purple-50/80 via-white to-amber-50/40 border-purple-300/80 shadow-xs'
              : 'bg-gradient-to-br from-[#241b35] via-[#1a1c29] to-[#141620] border-purple-500/40 shadow-xl'
          }`}>
            <div className="flex items-center justify-between">
              <div className={`flex items-center gap-1.5 font-bold text-xs ${isLight ? 'text-purple-950' : 'text-purple-300'}`}>
                <Sparkle className={`w-3.5 h-3.5 ${isLight ? 'text-purple-700' : 'text-purple-400'}`} />
                <span>4. 基于当前镜头生成人物版</span>
              </div>
              <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                isLight ? 'bg-purple-100 text-purple-900 border-purple-200' : 'bg-purple-500/20 text-purple-300 border-purple-500/30'
              }`}>
                每次 1 张
              </span>
            </div>

            {/* 检查当前镜头是否为实拍图上传底图 */}
            {(() => {
              const curRev = activeShot.revisions?.find(r => r.id === activeShot.currentRevisionId) || activeShot.revisions?.[0];
              const isBaseUploaded = Boolean(
                curRev?.provenance === 'PROVIDED' ||
                curRev?.label?.includes('实拍') ||
                (curRev as any)?.isUserUploaded ||
                (activeShot as any)?.isUserUploadedPhoto
              );

              if (!isBaseUploaded) return null;

              return (
                <div className={`p-2.5 rounded-xl border text-[10px] leading-relaxed flex items-start gap-2 ${
                  isLight ? 'bg-emerald-50 border-emerald-300 text-emerald-950 shadow-2xs' : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                }`}>
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold flex items-center gap-1">
                      <span>实拍底图保真模式生效中</span>
                      <span className="px-1.5 py-0.2 rounded text-[9px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">已锁定</span>
                    </div>
                    <p className="mt-0.5 opacity-85">
                      当前镜头使用实拍素材：添加模特时将 100% 保留原有建筑、光影及家具，绝不受预设户型与色彩美学干扰。
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Lock Invariants Badges */}
            <div className="grid grid-cols-3 gap-1 text-[9px] font-mono text-center">
              <div className={`border p-1 rounded flex items-center justify-center gap-1 ${
                isLight ? 'bg-white border-emerald-300 text-emerald-800 shadow-2xs' : 'bg-black/40 border-emerald-500/30 text-emerald-300'
              }`}>
                <Lock className="w-2.5 h-2.5" /> 锁空间
              </div>
              <div className={`border p-1 rounded flex items-center justify-center gap-1 ${
                isLight ? 'bg-white border-emerald-300 text-emerald-800 shadow-2xs' : 'bg-black/40 border-emerald-500/30 text-emerald-300'
              }`}>
                <Lock className="w-2.5 h-2.5" /> 锁产品
              </div>
              <div className={`border p-1 rounded flex items-center justify-center gap-1 ${
                isLight ? 'bg-white border-emerald-300 text-emerald-800 shadow-2xs' : 'bg-black/40 border-emerald-500/30 text-emerald-300'
              }`}>
                <Lock className="w-2.5 h-2.5" /> 锁家具
              </div>
              <div className={`border p-1 rounded flex items-center justify-center gap-1 ${
                isLight ? 'bg-white border-emerald-300 text-emerald-800 shadow-2xs' : 'bg-black/40 border-emerald-500/30 text-emerald-300'
              }`}>
                <Lock className="w-2.5 h-2.5" /> 锁风格
              </div>
              <div className={`border p-1 rounded flex items-center justify-center gap-1 ${
                isLight ? 'bg-white border-emerald-300 text-emerald-800 shadow-2xs' : 'bg-black/40 border-emerald-500/30 text-emerald-300'
              }`}>
                <Lock className="w-2.5 h-2.5" /> 锁 Camera
              </div>
              <div className={`border p-1 rounded flex items-center justify-center gap-1 font-bold ${
                isLight ? 'bg-purple-100 border-purple-300 text-purple-900' : 'bg-purple-500/20 border-purple-500/40 text-purple-300'
              }`}>
                <Plus className="w-2.5 h-2.5" /> 只增人物
              </div>
            </div>

            {/* Core Action Button - 高对比度视觉设计，杜绝浅色模式白底白字隐形 */}
            <div className="flex items-center gap-2">
              <button
                onClick={onRenderHumanPass}
                disabled={isGeneratingHuman || isGeneratingCurrent || isGeneratingAll}
                className={`relative overflow-hidden flex-1 flex items-center justify-center gap-2 py-3 px-4 font-extrabold rounded-xl shadow-lg transition-all active:scale-98 cursor-pointer ${
                  isGeneratingHuman
                    ? isLight
                      ? 'bg-purple-900 hover:bg-purple-950 text-white shadow-purple-900/30 ring-2 ring-purple-400'
                      : 'bg-[#2b1842] border border-purple-400/50 text-amber-200 shadow-purple-900/50 ring-1 ring-purple-500/40'
                    : isLight
                    ? 'bg-gradient-to-r from-purple-800 via-indigo-700 to-amber-600 hover:from-purple-900 hover:to-amber-700 text-white shadow-purple-900/20'
                    : 'bg-gradient-to-r from-purple-600 via-purple-500 to-amber-500 hover:from-purple-500 hover:to-amber-400 text-white shadow-purple-600/30'
                } disabled:cursor-not-allowed`}
              >
                {isGeneratingHuman ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-300 shrink-0" />
                    <span className="text-xs tracking-wider text-white font-bold">
                      {/* 人物版固定每次 1 张（SpaceStudioShell 人物入座请求 candidateCount: 1），不跟“1 张 / 4 张变体”走 */}
                      {`正在为 ${getShotDisplayCode(activeShot)} 生成人物版... (${generationProgress}%)`}
                    </span>
                  </>
                ) : (
                  <>
                    <Users className="w-4 h-4 text-white stroke-[2.5] shrink-0" />
                    <span className="text-xs tracking-wider text-white font-bold">
                      基于当前镜头添加模特 ({activeShot.templateCode})
                    </span>
                  </>
                )}
              </button>

              {isGeneratingHuman && onCancelRendering && (
                <button
                  type="button"
                  onClick={onCancelRendering}
                  className="px-3 py-3 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
                  title="立即打断当前人物生成"
                >
                  <XCircle className="w-4 h-4 text-rose-500" />
                  <span>打断</span>
                </button>
              )}
            </div>

            {/* 正在生成时的动态多阶段状态提示指示器 */}
            {isGeneratingHuman && (
              <div className={`p-3 rounded-xl border text-xs space-y-2.5 animate-in fade-in zoom-in-95 duration-200 ${
                isLight 
                  ? 'bg-purple-100/90 border-purple-300 text-purple-950 shadow-sm' 
                  : 'bg-purple-950/60 border-purple-500/40 text-purple-200 shadow-lg'
              }`}>
                {/* 顶部标题与百分比 */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-purple-900 dark:text-purple-200">
                    <Sparkle className="w-3.5 h-3.5 text-amber-500 animate-spin" />
                    <span>AI 人物版方案生成中</span>
                  </div>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-purple-500/25 text-purple-900 dark:text-amber-300 font-extrabold border border-purple-500/30">
                    已等 {Math.floor(generationElapsedSec / 60)}:{String(generationElapsedSec % 60).padStart(2, '0')} · {generationProgress}%
                  </span>
                </div>

                {/* 动态流光平滑进度条 */}
                <div className="w-full bg-black/15 dark:bg-black/50 h-2 rounded-full overflow-hidden p-0.5 border border-purple-400/20">
                  <div 
                    className="bg-gradient-to-r from-purple-600 via-indigo-500 to-amber-500 h-full rounded-full transition-all duration-500 ease-out shadow-xs" 
                    style={{ width: `${generationProgress}%` }} 
                  />
                </div>

                {/* 阶段性步骤说明文案 */}
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-purple-950 dark:text-white">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                    <span>
                      {generationPhase === 1 && '第 1 阶段：严格锁死空间硬装与沙发骨架物理真值'}
                      {generationPhase === 2 && '第 2 阶段：编排模特五官 DNA 与人体工程座包接触面'}
                      {generationPhase === 3 && (((cfg as any).candidateCount || 1) > 1
                        ? `第 3 阶段：空间多通道渲染器并发输出 ${((cfg as any).candidateCount || 4)} 组人物方案`
                        : '第 3 阶段：空间多通道渲染器输出高精人物方案')}
                    </span>
                  </div>

                  <p className="text-[10px] leading-relaxed text-purple-900/80 dark:text-purple-300/80 pl-4">
                    {generationPhase === 1 && '保持户型建筑与已审定产品绝对零形变，仅保留模特图层留白...'}
                    {generationPhase === 2 && '锁定所选家庭角色面部特征与着装，精确适配沙发功能位就座姿态...'}
                    {generationPhase === 3 && (((cfg as any).candidateCount || 1) > 1
                      ? '生成天然通透漫射光、温暖侧光、柔焦生活意境及黄金金字塔等多组候选变体...'
                      : '精细渲染模特入座光影交互与真皮座包自然承重折痕，保障零形变商用交付...')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ═════════════════════════════════════════════════════════════
              SECTION 5: Lighting (光线氛围 - 默认折叠保持版面整洁)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`p-3 rounded-xl border space-y-2 transition-all ${
            isLight ? 'bg-white border-stone-200/90 shadow-2xs' : 'bg-[#161822] border-white/10'
          }`}>
            <div
              onClick={() => setIsLightingCollapsed(!isLightingCollapsed)}
              className="flex items-center justify-between cursor-pointer select-none hover:opacity-90 transition-opacity"
            >
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${isLight ? 'text-stone-800' : 'text-neutral-300'}`}>
                <SunMedium className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>5. 光线氛围 (Lighting)</span>
              </span>
              <div className="flex items-center gap-1.5">
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border truncate max-w-[120px] ${
                  isLight ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}>
                  {activeAssets?.lighting || '天然通透漫射光'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isLight ? 'text-stone-500' : 'text-neutral-400'
                  } ${isLightingCollapsed ? '-rotate-90' : ''}`}
                />
              </div>
            </div>

            {!isLightingCollapsed ? (
              <div className="grid grid-cols-1 gap-1.5 animate-in fade-in duration-150 pt-1">
                {LIGHTING_OPTIONS.map(opt => {
                  const isSelected = (activeAssets?.lighting || '天然通透漫射光') === opt.label;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => onUpdateActiveAssets?.({ lighting: opt.label })}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-left transition-all ${
                        isLight
                          ? isSelected
                            ? 'bg-amber-50 border-amber-400 text-stone-900 shadow-2xs font-semibold'
                            : 'bg-stone-50 border-stone-200/70 text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                          : isSelected
                          ? 'bg-amber-500/15 border-amber-500/50 text-white'
                          : 'bg-black/30 border-white/5 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <span className="text-xs font-medium">{opt.label}</span>
                      <span className={`text-[9px] scale-95 ${isLight ? 'text-stone-400' : 'text-neutral-500'}`}>{opt.desc.slice(0, 10)}...</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div
                onClick={() => setIsLightingCollapsed(false)}
                className={`p-1.5 rounded-lg border text-[10px] font-mono text-center cursor-pointer transition ${
                  isLight
                    ? 'bg-stone-50 border-stone-200 text-stone-600 hover:border-amber-400'
                    : 'bg-black/30 border-white/5 text-neutral-400 hover:border-amber-500/30'
                }`}
              >
                当前布光: {activeAssets?.lighting || '天然通透漫射光'} (已折叠，点击展开)
              </div>
            )}
          </div>

          {/* Current Shot Info & Collapsible Camera / Advanced Controls */}
          <div className={`pt-2 border-t space-y-2 ${isLight ? 'border-stone-200' : 'border-white/10'}`}>
            <button
              onClick={() => setShowAdvanced(!showAdvanced)}
              className={`flex items-center justify-between w-full py-1.5 transition-all cursor-pointer text-[11px] ${
                isLight ? 'text-stone-600 hover:text-stone-900' : 'text-neutral-400 hover:text-white'
              }`}
            >
              <span className="font-semibold flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" />
                <span>机位与画幅高级参数 ({activeShot.templateCode})</span>
              </span>
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showAdvanced && (
              <div className={`space-y-3.5 p-3 rounded-xl border animate-in fade-in duration-150 ${
                isLight ? 'bg-white border-stone-200 shadow-2xs text-stone-800' : 'bg-black/40 border-white/10 text-neutral-200'
              }`}>
                {/* 1. 焦距参数 (Lens Focal Length) */}
                <div className="space-y-1.5">
                  <div className={`flex items-center justify-between text-[10px] ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                    <span className="font-semibold flex items-center gap-1">
                      <Camera className="w-3 h-3 text-amber-500" /> 镜头焦距
                    </span>
                    <span className={`font-mono font-bold ${isLight ? 'text-amber-700' : 'text-amber-400'}`}>
                      {activeShot.camera.lensMm}mm · {
                        activeShot.camera.lensMm <= 24 ? '超广角 (建筑全景)' :
                        activeShot.camera.lensMm <= 35 ? '广角/人文 (大平层)' :
                        activeShot.camera.lensMm <= 55 ? '标准镜头 (人眼透视)' :
                        '长焦微距 (皮质特写)'
                      }
                    </span>
                  </div>
                  {/* 焦距快捷预设 */}
                  <div className="grid grid-cols-5 gap-1 text-[9px] font-mono">
                    {[
                      { mm: 24, label: '24mm' },
                      { mm: 28, label: '28mm' },
                      { mm: 35, label: '35mm' },
                      { mm: 50, label: '50mm' },
                      { mm: 85, label: '85mm' }
                    ].map(preset => (
                      <button
                        key={preset.mm}
                        onClick={() => onUpdateCamera(activeShot.id, { lensMm: preset.mm })}
                        className={`py-1 rounded text-center transition cursor-pointer ${
                          activeShot.camera.lensMm === preset.mm
                            ? 'bg-amber-500 text-black font-bold shadow-xs'
                            : isLight ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-white/5 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={100}
                    step={1}
                    value={activeShot.camera.lensMm}
                    onChange={e => onUpdateCamera(activeShot.id, { lensMm: parseInt(e.target.value, 10) })}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-neutral-700 rounded-lg"
                  />
                </div>

                {/* 2. 机位视高 (Camera Height) */}
                <div className="space-y-1.5">
                  <div className={`flex items-center justify-between text-[10px] ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
                    <span className="font-semibold flex items-center gap-1">
                      <Sliders className="w-3 h-3 text-amber-500" /> 机位高度
                    </span>
                    <span className={`font-mono font-bold ${isLight ? 'text-amber-700' : 'text-amber-400'}`}>
                      {activeShot.camera.heightCm}cm · {
                        activeShot.camera.heightCm <= 80 ? '低角度仰视' :
                        activeShot.camera.heightCm <= 120 ? '沙发就坐视高' :
                        activeShot.camera.heightCm <= 145 ? '站姿平视' :
                        '俯瞰大视野'
                      }
                    </span>
                  </div>
                  {/* 高度快捷预设 */}
                  <div className="grid grid-cols-4 gap-1 text-[9px] font-mono">
                    {[
                      { h: 60, label: '60cm 仰拍' },
                      { h: 110, label: '110cm 坐视' },
                      { h: 130, label: '130cm 平视' },
                      { h: 155, label: '155cm 俯视' }
                    ].map(preset => (
                      <button
                        key={preset.h}
                        onClick={() => onUpdateCamera(activeShot.id, { heightCm: preset.h })}
                        className={`py-1 rounded text-center transition cursor-pointer ${
                          Math.abs(activeShot.camera.heightCm - preset.h) < 5
                            ? 'bg-amber-500 text-black font-bold shadow-xs'
                            : isLight ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-white/5 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={180}
                    step={5}
                    value={activeShot.camera.heightCm}
                    onChange={e => onUpdateCamera(activeShot.id, { heightCm: parseInt(e.target.value, 10) })}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-neutral-700 rounded-lg"
                  />
                </div>

                {/* 3. 偏角与俯仰 (Yaw & Pitch) */}
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  {/* 水平偏角 (Yaw) */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className={isLight ? 'text-stone-500' : 'text-neutral-400'}>水平偏角 (Yaw)</span>
                      <span className="font-mono font-bold text-amber-500">{activeShot.camera.yawDeg}°</span>
                    </div>
                    <div className="grid grid-cols-3 gap-0.5 text-[9px] font-mono">
                      {[
                        { y: -42, label: '-42°' },
                        { y: 0, label: '0° 正' },
                        { y: 42, label: '+42°' }
                      ].map(p => (
                        <button
                          key={p.y}
                          onClick={() => onUpdateCamera(activeShot.id, { yawDeg: p.y })}
                          className={`py-0.5 rounded text-center transition cursor-pointer ${
                            Math.abs(activeShot.camera.yawDeg - p.y) < 3
                              ? 'bg-amber-500 text-black font-bold'
                              : isLight ? 'bg-stone-100 text-stone-600' : 'bg-white/5 text-neutral-400'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={1}
                      value={activeShot.camera.yawDeg}
                      onChange={e => onUpdateCamera(activeShot.id, { yawDeg: parseInt(e.target.value, 10) })}
                      className="w-full accent-amber-500 cursor-pointer h-1 bg-neutral-700 rounded-lg"
                    />
                  </div>

                  {/* 垂直俯仰 (Pitch) */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className={isLight ? 'text-stone-500' : 'text-neutral-400'}>俯仰倾角 (Pitch)</span>
                      <span className="font-mono font-bold text-amber-500">{activeShot.camera.pitchDeg}°</span>
                    </div>
                    <div className="grid grid-cols-3 gap-0.5 text-[9px] font-mono">
                      {[
                        { p: 6, label: '+6° 仰' },
                        { p: 0, label: '0° 平' },
                        { p: -10, label: '-10° 俯' }
                      ].map(p => (
                        <button
                          key={p.p}
                          onClick={() => onUpdateCamera(activeShot.id, { pitchDeg: p.p })}
                          className={`py-0.5 rounded text-center transition cursor-pointer ${
                            Math.abs(activeShot.camera.pitchDeg - p.p) < 2
                              ? 'bg-amber-500 text-black font-bold'
                              : isLight ? 'bg-stone-100 text-stone-600' : 'bg-white/5 text-neutral-400'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={12}
                      step={1}
                      value={activeShot.camera.pitchDeg}
                      onChange={e => onUpdateCamera(activeShot.id, { pitchDeg: parseInt(e.target.value, 10) })}
                      className="w-full accent-amber-500 cursor-pointer h-1 bg-neutral-700 rounded-lg"
                    />
                  </div>
                </div>

                {/* 4. 构图景别切换器 (Framing Composition) */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className={isLight ? 'text-stone-500' : 'text-neutral-400'}>构图景别 (Framing)</span>
                    <span className="font-bold text-amber-500 uppercase">{activeShot.camera.framing}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'wide', label: '全景 (Wide)', desc: '大平层全貌' },
                      { id: 'product', label: '主体 (Hero)', desc: '主沙发侧翼' },
                      { id: 'detail', label: '特写 (Macro)', desc: '微距皮革' }
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => onUpdateCamera(activeShot.id, { framing: f.id as any })}
                        className={`py-1 rounded text-[10px] font-medium transition cursor-pointer ${
                          activeShot.camera.framing === f.id
                            ? 'bg-amber-500 text-black font-bold shadow-xs'
                            : isLight ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-white/5 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 5. 渲染画幅规格 (Aspect Ratio) */}
                <div className="space-y-1 pt-1 border-t border-white/5">
                  <div className="flex justify-between text-[10px]">
                    <span className={isLight ? 'text-stone-500' : 'text-neutral-400'}>渲染画幅</span>
                    <span className="font-mono font-bold text-amber-500">{aspectRatio}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {['4:3', '16:9', '1:1', '3:4'].map(r => (
                      <button
                        key={r}
                        onClick={() => handleUpdateCompute({ aspectRatio: r as ImageAspectRatio })}
                        className={`py-1 rounded text-[10px] font-mono transition cursor-pointer ${
                          aspectRatio === r
                            ? 'bg-amber-500 text-black font-bold'
                            : isLight ? 'bg-stone-100 text-stone-700 hover:bg-stone-200' : 'bg-black/30 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 6. 重置为推荐工业机位按钮 */}
                {onResetCamera && (
                  <button
                    onClick={() => onResetCamera(activeShot.id)}
                    className={`w-full py-1.5 rounded-lg border text-[10px] font-medium transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      isLight
                        ? 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-600'
                        : 'border-white/10 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white'
                    }`}
                    title="恢复为该镜头的标准工业摄影设定"
                  >
                    <RotateCcw className="w-3 h-3 text-amber-400" />
                    <span>恢复 {activeShot.templateCode} 推荐工业机位设定</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Product Guarantee Footer */}
          <div className={`p-2.5 rounded-xl border space-y-1 transition-all ${
            isLight ? 'bg-emerald-50/80 border-emerald-200 text-stone-700' : 'bg-emerald-500/5 border-emerald-500/20 text-neutral-300'
          }`}>
            <div className={`flex items-center gap-1.5 font-bold text-[10px] ${isLight ? 'text-emerald-800' : 'text-emerald-400'}`}>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>敏华物理真值护航 · 零家具漂移</span>
            </div>
            <p className={`text-[9px] leading-tight ${isLight ? 'text-stone-500' : 'text-neutral-400'}`}>
              人体工程就座落点锁定、沙发轮廓与颜色严禁漂移、严禁额外无关人员。
            </p>
          </div>

        </motion.div>
      </div>

      {/* Asset Modals */}
      {isStyleModalOpen && (
        <SceneStyleGalleryModal
          isOpen={isStyleModalOpen}
          onClose={() => setIsStyleModalOpen(false)}
          selectedStyleId={activeAssets?.style?.id}
          onSelectStyle={(style) => onUpdateActiveAssets?.({ style })}
          onApplyAndLockMaster={(style) => {
            onUpdateActiveAssets?.({ style });
            setIsStyleModalOpen(false);
            onApplyStyleAndGenerateMaster?.(style);
          }}
        />
      )}

      {isModelModalOpen && (
        <ModelAssetModal
          isOpen={isModelModalOpen}
          onClose={() => setIsModelModalOpen(false)}
          selectedModelId={activeAssets?.model?.id}
          onSelectModel={(model) => {
            onUpdateActiveAssets?.({ model });
            if (model) {
              const nextSlots = activeLayout.slots.map((s, idx) =>
                idx === 0
                  ? { ...s, modelId: model.id, modelName: model.nameZh || model.name }
                  : s
              );
              updateLayout({ slots: nextSlots });
            }
          }}
        />
      )}

      {isAiChoreographerOpen && (
        <AiHumanChoreographerModal
          isOpen={isAiChoreographerOpen}
          onClose={() => setIsAiChoreographerOpen(false)}
          availableModels={availableModels}
          currentShotImageUrl={
            activeShot.revisions.find(r => r.id === activeShot.currentRevisionId)?.imageUrl ||
            activeShot.revisions[activeShot.revisions.length - 1]?.imageUrl ||
            activeShot.customReferenceImage
          }
          isCurrentShotUploadedPhoto={Boolean(
            (activeShot as any).isUserUploadedPhoto ||
            (activeShot.revisions.find(r => r.id === activeShot.currentRevisionId) as any)?.isUserUploaded
          )}
          sceneMasterImageUrl={a00FurnishedImageUrl}
          currentShotCode={activeShot.templateCode}
          furnitureInventory={Array.from(
            new Set(
              products.flatMap((p) =>
                p.detectedProducts && p.detectedProducts.length > 0
                  ? p.detectedProducts.map((d) => d.name)
                  : [p.name]
              ).filter(Boolean)
            )
          )}
          onApplyLayout={(newSlots, mode, actionLabel) => {
            updateLayout({
              characterCount: newSlots.length,
              mode,
              slots: newSlots,
              ...labelLayoutAction(newSlots, actionLabel)
            });
          }}
        />
      )}
    </div>
  );
};
