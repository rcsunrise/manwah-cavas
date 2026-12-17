import { describe, it, expect } from 'vitest';
import { formatRenderTiming } from '../engine/renderTiming';
import { candidateGenerationMeta } from '../engine/revisionGraphEngine';

describe('renderTiming', () => {
  const timing = {
    prepMs: 1300,
    attempts: [
      { model: 'gemini-3-pro-image-preview', ok: false, responseMs: 2100 },
      {
        model: 'gemini-nano-banana-3-c',
        ok: true,
        responseMs: 130000,
        gateway: { upstreamHeadersMs: 40400, upstreamBodyMs: 94100, upstreamChars: 12_663_219 }
      }
    ],
    postMs: 3900,
    totalMs: 135200
  };

  it('一行列出准备、每次网关（模型出图 + 收图）、后处理', () => {
    expect(formatRenderTiming(timing)).toBe(
      '合计 135.2s · 准备 1.3s · gemini-3-pro-image-preview 失败 2.1s · gemini-nano-banana-3-c 130.0s（模型出图 40.4s + 收图 94.1s 12.7M字符） · 后处理 3.9s'
    );
  });

  it('没有计时就是空串；写进版本的 generationTiming', () => {
    expect(formatRenderTiming(undefined)).toBe('');
    expect(candidateGenerationMeta({ model: 'm', durationMs: 135200, timing }).generationTiming).toMatch(/^合计 135\.2s/);
    expect(candidateGenerationMeta({ model: 'm' })).not.toHaveProperty('generationTiming');
  });
});
