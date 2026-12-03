// server/services/video/videoCapabilityRegistry.ts
import { VideoCapability, VideoSettings } from '../../../src/types/creativeCanvasVideo';

/**
 * 严格同步 api.tiantoken.com/pricing 与 tokenmarket.apifox.cn 实测有效上架的视频模型列表
 * 仅保留平台真实有效在售的 7 款模型：
 * 1. 豆包系列 (4个): sd-2.0-fast (默认推荐), sd-2.5, sd-2.0, sd-2.0-mini
 * 2. 万相系列 (1个): wan3.0-video (All-in-One 视频生成模型)
 * 3. xAI系列 (1个): grok-imagine-video-1.5-preview
 * 4. MiniMax海螺 (1个): MiniMax-H3 (Hailuo-03 全模态视频模型)
 */
export const MINIMAX_H3_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

function minimaxH3Variants(): VideoCapability['variants'] {
  const variants: VideoCapability['variants'] = [];
  // 6s 放在首位作为切换模型时的默认时长，下拉框仍按数值升序展示 4~15s
  const durations = [6, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  for (const resolution of ['2K', '768P']) {
    for (const durationSeconds of durations) {
      variants.push({
        mode: 'image_to_video',
        durationSeconds,
        resolution,
        ratios: [...MINIMAX_H3_RATIOS],
        maxImages: 1,
        audioModes: ['none']
      });
    }
  }
  for (const resolution of ['2K', '768P']) {
    variants.push({
      mode: 'multi_reference',
      durationSeconds: 8,
      resolution,
      ratios: [...MINIMAX_H3_RATIOS],
      maxImages: 9,
      audioModes: ['none']
    });
  }
  return variants;
}

function klingVariants(resolutions: string[], maxDuration: number): VideoCapability['variants'] {
  const variants: VideoCapability['variants'] = [];
  for (const resolution of resolutions) {
    for (const durationSeconds of [5, 10, maxDuration].filter((v, i, arr) => arr.indexOf(v) === i)) {
      variants.push({
        mode: 'image_to_video',
        durationSeconds,
        resolution,
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none', 'native']
      });
    }
  }
  return variants;
}

export const VIDEO_CAPABILITY_REGISTRY: Record<string, VideoCapability> = {
  'sd-2.0-fast': {
    key: 'sd-2.0-fast',
    displayName: '豆包 Seedance 2.0 Fast (稳定在线 · 推荐极速)',
    exactModelId: 'sd-2.0-fast',
    enabled: true,
    tested: true,
    modes: ['image_to_video'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '480p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'sd-2.0': {
    key: 'sd-2.0',
    displayName: '豆包 Seedance 2.0 (稳定在线 · 高画质旗舰)',
    exactModelId: 'sd-2.0',
    enabled: true,
    tested: true,
    modes: ['image_to_video'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'sd-2.0-mini': {
    key: 'sd-2.0-mini',
    displayName: '豆包 Seedance 2.0 Mini (稳定在线 · 高性价比轻量)',
    exactModelId: 'sd-2.0-mini',
    enabled: true,
    tested: true,
    modes: ['image_to_video'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '480p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'sd-2.5': {
    key: 'sd-2.5',
    displayName: '豆包 Seedance 2.5 (稳定在线 · 专业版)',
    exactModelId: 'sd-2.5',
    enabled: true,
    tested: true,
    // multi_reference 已实测（2026-11-25）：主场景 + 4 张细节一次出 15 秒 1080p 横屏
    modes: ['image_to_video', 'multi_reference'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'multi_reference',
        durationSeconds: 15,
        resolution: '1080p',
        ratios: ['16:9', '9:16'],
        maxImages: 9,
        audioModes: ['none', 'native']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'wan3.0-video': {
    key: 'wan3.0-video',
    displayName: '通义万相 3.0 (需开通国内模型分组)',
    exactModelId: 'wan3.0-video',
    enabled: true,
    tested: false,
    modes: ['image_to_video', 'first_last_frame'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      }
    ],
    supportsCancel: false,
    supportsIdempotency: false,
    supportsLookupByClientKey: false,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'grok-imagine-video-1.5-preview': {
    key: 'grok-imagine-video-1.5-preview',
    displayName: 'xAI Grok Imagine Video 1.5 (需开通优质grok分组)',
    exactModelId: 'grok-imagine-video-1.5-preview',
    enabled: true,
    tested: false,
    modes: ['image_to_video'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '1080p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '480p',
        ratios: ['16:9', '9:16', '1:1'],
        maxImages: 1,
        audioModes: ['none']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: false,
    evidenceUrl: 'https://api.tiantoken.com/pricing',
    verifiedAt: '2026-09-21'
  },
  'MiniMax-H3': {
    key: 'MiniMax-H3',
    displayName: 'MiniMax-H3 海螺03 (768P/2K · 比例随底图)',
    exactModelId: 'MiniMax-H3',
    enabled: true,
    tested: false,
    modes: ['image_to_video', 'first_last_frame', 'multi_reference'],
    variants: minimaxH3Variants(),
    supportsCancel: false,
    supportsIdempotency: true,
    supportsLookupByClientKey: false,
    evidenceUrl: 'https://tokenmarket.apifox.cn/510429607e0',
    verifiedAt: '2026-11-28'
  },
  'seedance-1-5-pro': {
    key: 'seedance-1-5-pro',
    displayName: '字节跳动 Seedance 1.5 Pro (向量引擎 · 支持首尾帧)',
    exactModelId: 'seedance-1-5-pro',
    enabled: true,
    tested: true,
    modes: ['image_to_video'],
    variants: [
      {
        mode: 'image_to_video',
        durationSeconds: 5,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 2,
        audioModes: ['none']
      },
      {
        mode: 'image_to_video',
        durationSeconds: 10,
        resolution: '720p',
        ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
        maxImages: 2,
        audioModes: ['none']
      }
    ],
    supportsCancel: true,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://vectorengine.apifox.cn/api-358028488',
    verifiedAt: '2026-09-28'
  },
  'kling-3.0': {
    key: 'kling-3.0',
    displayName: '可灵 Kling 3.0 (首帧 · 可选原生音效)',
    exactModelId: 'kling-3.0',
    enabled: true,
    tested: false,
    modes: ['image_to_video'],
    variants: klingVariants(['720p', '1080p'], 15),
    supportsCancel: false,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://tokenmarket.apifox.cn/526974337e0',
    verifiedAt: '2026-11-03'
  },
  'kling-3.0-turbo': {
    key: 'kling-3.0-turbo',
    displayName: '可灵 Kling 3.0 Turbo (首帧 · 默认有声)',
    exactModelId: 'kling-3.0-turbo',
    enabled: true,
    tested: false,
    modes: ['image_to_video'],
    variants: klingVariants(['720p', '1080p'], 15),
    supportsCancel: false,
    supportsIdempotency: true,
    supportsLookupByClientKey: true,
    evidenceUrl: 'https://tokenmarket.apifox.cn/526974338e0',
    verifiedAt: '2026-11-03'
  }
};

export type VideoProtocol = 'doubao' | 'minimax' | 'grok' | 'wan' | 'kling';

/** 按上游模型 ID 判定所属模型族，决定创建/查询任务使用的接口协议 */
export function resolveVideoProtocol(exactModelId: string): VideoProtocol {
  const id = exactModelId.toLowerCase();
  if (id.startsWith('kling')) return 'kling';
  if (id.startsWith('minimax') || id.startsWith('hailuo')) return 'minimax';
  if (id.includes('grok')) return 'grok';
  if (id.startsWith('wan')) return 'wan';
  return 'doubao';
}

/**
 * 历史模型别名自动映射表，确保老节点/旧参数能够平滑兼容升级到对应在售模型
 */
const MODEL_KEY_ALIASES: Record<string, string> = {
  // 万相系列
  'wan2.6-i2v': 'wan3.0-video',
  'wan2.6-i2v-flash': 'wan3.0-video',
  'wan3.0': 'wan3.0-video',
  // 豆包/Seedance 系列
  'doubao-seedance-1-0-pro-fast': 'sd-2.0-fast',
  'doubao-seedance-1-0-pro-fast-251015': 'sd-2.0-fast',
  'doubao-seedance-1-5-pro': 'sd-2.5',
  'doubao-seedance-1-5-pro-251215': 'sd-2.5',
  'seedance-2.0': 'sd-2.0',
  'seedance-2.0-fast': 'sd-2.0-fast',
  // MiniMax 系列
  'minimax-video-01': 'MiniMax-H3',
  'video-01': 'MiniMax-H3',
  'minimax-video-01-live': 'MiniMax-H3',
  'video-01-live': 'MiniMax-H3',
  'minimax-video-01-director': 'MiniMax-H3',
  'video-01-director': 'MiniMax-H3',
  'minimax-h3': 'MiniMax-H3',
  // 可灵及其他兼容映射
  'kling-v1': 'kling-3.0',
  'kling-v1-5': 'kling-3.0',
  'kling-v1-6': 'kling-3.0',
  'kling-v2-0': 'kling-3.0',
  'kling-3.0-omni': 'kling-3.0',
  'luma-dream-machine': 'sd-2.5',
  'dream-machine': 'sd-2.5',
  'sora-2': 'sd-2.5'
};

export function getAvailableVideoCapabilities(): VideoCapability[] {
  return Object.values(VIDEO_CAPABILITY_REGISTRY).filter(c => c.enabled);
}

export function resolveVideoCapability(modelKey?: string): VideoCapability {
  const defaultKey = process.env.VIDEO_DEFAULT_MODEL_KEY || 'sd-2.0-fast';
  
  if (modelKey) {
    if (VIDEO_CAPABILITY_REGISTRY[modelKey]) {
      return VIDEO_CAPABILITY_REGISTRY[modelKey];
    }
    const mappedKey = MODEL_KEY_ALIASES[modelKey];
    if (mappedKey && VIDEO_CAPABILITY_REGISTRY[mappedKey]) {
      return VIDEO_CAPABILITY_REGISTRY[mappedKey];
    }
  }

  return VIDEO_CAPABILITY_REGISTRY[defaultKey] || VIDEO_CAPABILITY_REGISTRY['sd-2.0-fast'];
}

/** 统一模型分辨率别名（如历史存档的 720p/1080p 映射到 MiniMax-H3 的 768P/2K） */
export function normalizeResolutionForCapability(capability: VideoCapability, resolution?: string): string {
  const raw = String(resolution || '').trim();
  if (resolveVideoProtocol(capability.exactModelId) === 'minimax') {
    const lower = raw.toLowerCase();
    if (lower === '2k' || lower === '1080p') return '2K';
    if (!lower || lower === '768p' || lower === '720p' || lower === '480p') return '768P';
    return raw;
  }
  return raw;
}

export function validateVideoSettings(
  capability: VideoCapability,
  settings: VideoSettings,
  imageCount: number
): { valid: boolean; error?: string } {
  const normalizedResolution = normalizeResolutionForCapability(capability, settings.resolution);
  const durations = capability.variants.map(v => v.durationSeconds);
  const minDuration = Math.min(...durations);
  const maxDuration = Math.max(...durations);

  if (!Number.isFinite(settings.durationSeconds) || settings.durationSeconds < minDuration) {
    return {
      valid: false,
      error: `时长不足: 模型 ${capability.displayName} 最少需要 ${minDuration} 秒视频生成。`
    };
  }
  if (settings.durationSeconds > maxDuration) {
    return {
      valid: false,
      error: `时长超限: 模型 ${capability.displayName} 最大支持 ${maxDuration} 秒视频生成。`
    };
  }

  if (resolveVideoProtocol(capability.exactModelId) === 'minimax') {
    if (!['768P', '2K'].includes(normalizedResolution)) {
      return {
        valid: false,
        error: `分辨率不支持: 模型 ${capability.displayName} 仅支持 768P 或 2K。`
      };
    }
    if (settings.ratio && !(MINIMAX_H3_RATIOS as readonly string[]).includes(settings.ratio)) {
      return {
        valid: false,
        error: `画幅比例不支持: 模型 ${capability.displayName} 支持 ${MINIMAX_H3_RATIOS.join(' / ')}。`
      };
    }
  }

  // 多参考图的张数上限单独在适配器里校验，不放宽首帧 / 首尾帧模式的张数
  const frameVariants = capability.variants.filter(v => v.mode !== 'multi_reference');
  const maxImages = Math.max(...(frameVariants.length ? frameVariants : capability.variants).map(v => v.maxImages));
  if (imageCount > maxImages) {
    return {
      valid: false,
      error: `参考图超限: 模型 ${capability.displayName} 最多支持 ${maxImages} 张参考图，当前提供了 ${imageCount} 张。`
    };
  }

  return { valid: true };
}
