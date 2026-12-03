import { describe, expect, it, vi, afterEach } from 'vitest';
import sharp from 'sharp';
import {
  resolveVideoCapability,
  validateVideoSettings,
  MINIMAX_H3_RATIOS
} from '../services/video/videoCapabilityRegistry';
import {
  buildMultiReferenceRequest,
  VectorEngineVideoAdapter
} from '../services/video/providers/vectorEngineAdapter';
import { VideoSourceImageResolver } from '../services/video/videoSourceImageResolver';
import { stripPosterTextPreservation, VideoDirectorService } from '../services/video/videoDirectorService';
import { expandVideoPrompt } from '../services/video/videoPromptExpandService';
import { extractAgentActions } from '../../src/utils/agentActionProtocol';
import * as providerConfig from '../ai/providerConfig';

describe('MiniMax-H3 · TokenMarket Apifox Spec Alignment', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers 4~15s durations, 768P/2K resolutions, full ratios, multi_reference, and supportsCancel=false', () => {
    const cap = resolveVideoCapability('MiniMax-H3');
    expect(cap.exactModelId).toBe('MiniMax-H3');
    expect(cap.supportsCancel).toBe(false);
    expect(cap.modes).toEqual(['image_to_video', 'first_last_frame', 'multi_reference']);

    const resolutions = Array.from(new Set(cap.variants.map(v => v.resolution))).sort();
    expect(resolutions).toEqual(['2K', '768P']);

    const i2vDurations = Array.from(
      new Set(cap.variants.filter(v => v.mode === 'image_to_video').map(v => v.durationSeconds))
    ).sort((a, b) => a - b);
    expect(i2vDurations).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

    const ratios = cap.variants[0].ratios;
    expect(ratios).toEqual([...MINIMAX_H3_RATIOS]);
  });

  it('validates 4~15s bounds, 768P/2K + legacy 720p/1080p aliases, ratios, and first+last frame counts', () => {
    const cap = resolveVideoCapability('MiniMax-H3');
    expect(validateVideoSettings(cap, { durationSeconds: 4, resolution: '768P', ratio: 'adaptive', audioMode: 'none' }, 1).valid).toBe(true);
    expect(validateVideoSettings(cap, { durationSeconds: 15, resolution: '2K', ratio: '4:3', audioMode: 'none' }, 1).valid).toBe(true);
    expect(validateVideoSettings(cap, { durationSeconds: 8, resolution: '1080p', ratio: '21:9', audioMode: 'none' }, 1).valid).toBe(true);

    // Out-of-bounds durations
    expect(validateVideoSettings(cap, { durationSeconds: 3, resolution: '2K', ratio: '16:9', audioMode: 'none' }, 1).valid).toBe(false);
    expect(validateVideoSettings(cap, { durationSeconds: 16, resolution: '2K', ratio: '16:9', audioMode: 'none' }, 1).valid).toBe(false);

    // Invalid resolution / ratio
    expect(validateVideoSettings(cap, { durationSeconds: 6, resolution: '8K', ratio: '16:9', audioMode: 'none' }, 1).valid).toBe(false);
    expect(validateVideoSettings(cap, { durationSeconds: 6, resolution: '2K', ratio: '5:4', audioMode: 'none' }, 1).valid).toBe(false);

    // First + last frame validation via 2 images vs 3 images
    expect(
      VectorEngineVideoAdapter.validate({
        modelKey: 'MiniMax-H3',
        prompt: 'transition shot',
        referenceImageUrls: ['https://a/first.jpg', 'https://a/last.jpg'],
        settings: { durationSeconds: 10, resolution: '2K', ratio: 'adaptive', audioMode: 'none' }
      }).valid
    ).toBe(true);

    expect(
      VectorEngineVideoAdapter.validate({
        modelKey: 'MiniMax-H3',
        prompt: 'too many single-frame images',
        referenceImageUrls: ['https://a/1.jpg', 'https://a/2.jpg', 'https://a/3.jpg'],
        settings: { durationSeconds: 10, resolution: '2K', ratio: 'adaptive', audioMode: 'none' }
      }).valid
    ).toBe(false);
  });

  it('builds MiniMax-H3 multi_reference payload with top-level images[] and nested metadata', () => {
    const req = buildMultiReferenceRequest(
      'MiniMax-H3',
      {
        modelKey: 'MiniMax-H3',
        prompt: '参考人物与沙发在客厅中展示',
        referenceMode: 'multi_reference',
        settings: { durationSeconds: 12, resolution: '2K', ratio: '4:3', audioMode: 'none' }
      },
      ['https://example.com/1.jpg', 'https://example.com/2.jpg']
    );

    expect(req.path).toBe('/v1/video/generations');
    expect(req.body).toEqual({
      model: 'MiniMax-H3',
      prompt: '参考人物与沙发在客厅中展示',
      duration: 12,
      images: ['https://example.com/1.jpg', 'https://example.com/2.jpg'],
      metadata: {
        resolution: '2K',
        ratio: '4:3',
        aigc_watermark: false
      }
    });
    expect('references' in req.body).toBe(false);
  });

  it('preserves 3:4 image without padding to 16:9 in adaptive mode, while enforcing >=256px and [0.4, 2.5] bounds', async () => {
    let uploadedBuffers: Buffer[] = [];
    vi.spyOn(VideoSourceImageResolver as any, 'uploadToPublicUrl').mockImplementation(async (buf: Buffer) => {
      uploadedBuffers.push(buf);
      return `https://cdn.example.com/mock-${uploadedBuffers.length}.jpg`;
    });

    // 1. 3:4 portrait product image in adaptive mode -> stays 3:4 (not padded to 16:9)
    const portrait3x4 = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#887766' } }).jpeg().toBuffer();
    const portraitDataUrl = `data:image/jpeg;base64,${portrait3x4.toString('base64')}`;
    await VideoSourceImageResolver.resolveFrameForRatio(portraitDataUrl, undefined, { minEdge: 256, minAspect: 0.4, maxAspect: 2.5 });
    const m1 = await sharp(uploadedBuffers[0]).metadata();
    expect([m1.width, m1.height]).toEqual([900, 1200]);

    // 2. Tiny 120x160 crop -> upscaled so short side >= 256px
    const tiny = await sharp({ create: { width: 120, height: 160, channels: 3, background: '#445566' } }).jpeg().toBuffer();
    const tinyDataUrl = `data:image/jpeg;base64,${tiny.toString('base64')}`;
    await VideoSourceImageResolver.resolveFrameForRatio(tinyDataUrl, undefined, { minEdge: 256, minAspect: 0.4, maxAspect: 2.5 });
    const m2 = await sharp(uploadedBuffers[1]).metadata();
    expect(Math.min(m2.width!, m2.height!)).toBeGreaterThanOrEqual(256);

    // 3. Extreme 5:1 banner (1500x300) -> padded into <= 2.5 aspect ratio
    const wideBanner = await sharp({ create: { width: 1500, height: 300, channels: 3, background: '#f5f5f5' } }).jpeg().toBuffer();
    const bannerDataUrl = `data:image/jpeg;base64,${wideBanner.toString('base64')}`;
    await VideoSourceImageResolver.resolveFrameForRatio(bannerDataUrl, undefined, { minEdge: 256, minAspect: 0.4, maxAspect: 2.5 });
    const m3 = await sharp(uploadedBuffers[2]).metadata();
    const ratio3 = m3.width! / m3.height!;
    expect(ratio3).toBeGreaterThanOrEqual(0.4);
    expect(ratio3).toBeLessThanOrEqual(2.5);
  });

  it('prioritizes task_id over internal id and guards completed status until metadata.url is populated', () => {
    const normalizeRecord = (VectorEngineVideoAdapter as any).normalizeRecord.bind(VectorEngineVideoAdapter);

    // Completed without metadata.url stays running at 95% instead of prematurely finishing without videoUrl
    const pendingUrlStatus = normalizeRecord('mmx-task-1', {
      id: '1001',
      task_id: 'mmx-task-1',
      status: 'completed',
      progress: 100,
      metadata: {}
    });
    expect(pendingUrlStatus.status).toBe('running');
    expect(pendingUrlStatus.progressPercent).toBe(95);

    // Completed with metadata.url resolves to succeeded
    const readyStatus = normalizeRecord('mmx-task-1', {
      id: '1001',
      task_id: 'mmx-task-1',
      status: 'completed',
      progress: 100,
      metadata: { url: 'https://cdn.example.com/out.mp4' }
    });
    expect(readyStatus.status).toBe('succeeded');
    expect(readyStatus.videoUrl).toBe('https://cdn.example.com/out.mp4');
  });

  it('submits first+last frame to /v1/video/generations, extracts task_id over id, and queries /v1/videos/{task_id}', async () => {
    vi.spyOn(providerConfig, 'resolveApiConfig').mockResolvedValue({
      apiKey: 'sk-test-tokenmarket',
      baseUrl: 'https://api.tiantoken.com/v1',
      provider: 'tiantoken',
      source: 'env'
    } as any);
    vi.spyOn(VideoSourceImageResolver, 'resolveFrameForRatio').mockImplementation(async (url: string) => url);

    const calls: Array<{ url: string; method: string; body?: any }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });

      if (method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'db-row-42', task_id: 'mmx-h3-task-999', object: 'video', model: 'MiniMax-H3', status: 'queued', progress: 0 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          id: 'db-row-42',
          task_id: 'mmx-h3-task-999',
          object: 'video',
          model: 'MiniMax-H3',
          status: 'completed',
          progress: 100,
          metadata: { url: 'https://cdn.tiantoken.com/videos/mmx-h3-999.mp4' }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const submitRes = await VectorEngineVideoAdapter.submit(
      {
        modelKey: 'MiniMax-H3',
        prompt: '从清晨过渡到日落',
        sourceImageUrl: 'https://example.com/first.jpg',
        lastFrameImageUrl: 'https://example.com/last.jpg',
        settings: { durationSeconds: 10, resolution: '2K', ratio: 'adaptive', audioMode: 'none' }
      },
      'idem-mmx-1'
    );

    expect(submitRes.providerTaskId).toBe('mmx-h3-task-999');
    expect(calls[0]).toEqual({
      url: 'https://api.tiantoken.com/v1/video/generations',
      method: 'POST',
      body: {
        model: 'MiniMax-H3',
        prompt: '从清晨过渡到日落',
        duration: 10,
        metadata: {
          resolution: '2K',
          aigc_watermark: false,
          first_frame: 'https://example.com/first.jpg',
          last_frame: 'https://example.com/last.jpg'
        }
      }
    });

    const queryRes = await VectorEngineVideoAdapter.query('mmx-h3-task-999', 'system', 'MiniMax-H3');
    expect(calls[1].url).toBe('https://api.tiantoken.com/v1/videos/mmx-h3-task-999');
    expect(queryRes.status).toBe('succeeded');
    expect(queryRes.videoUrl).toBe('https://cdn.tiantoken.com/videos/mmx-h3-999.mp4');
  });

  it('strips poster text preservation instructions and extracts only the main hero scene from 4:3 posters', async () => {
    const poisoned =
      'Preserve the original proportions, upholstery seams, background, lighting, shadows, color balance, and any existing text throughout the shot.';
    const cleaned = stripPosterTextPreservation(poisoned);
    expect(cleaned.toLowerCase()).not.toContain('existing text');
    expect(cleaned).toContain('Preserve the original proportions');

    // Synthetic 2048x1536 Template-A poster: top 76.5% dark scene + bottom 23.5% #F7F3EE strip with detail cells
    const heroH = Math.round(1536 * 0.765);
    const stripH = 1536 - heroH;
    const poster = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: '#F7F3EE' } })
      .composite([
        { input: { create: { width: 2048, height: heroH, channels: 3, background: '#3a4f5c' } }, left: 0, top: 0 },
        { input: { create: { width: 400, height: 220, channels: 3, background: '#556644' } }, left: 64, top: heroH + 56 },
        { input: { create: { width: 400, height: 220, channels: 3, background: '#665544' } }, left: 600, top: heroH + 56 }
      ])
      .jpeg({ quality: 95 })
      .toBuffer();

    const extracted = await VideoSourceImageResolver.extractPosterHeroScene(poster);
    const exMeta = await sharp(extracted).metadata();
    expect([exMeta.width, exMeta.height]).toEqual([2048, heroH]);

    // Normal 4:3 photograph without a bottom detail strip stays untouched
    const normal4x3 = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#445566' } }).jpeg().toBuffer();
    const untouched = await VideoSourceImageResolver.extractPosterHeroScene(normal4x3);
    const unMeta = await sharp(untouched).metadata();
    expect([unMeta.width, unMeta.height]).toEqual([1200, 900]);
  });

  it('splits poster into hero + detail-strip vision bundle and feeds both + posterDetails into expandVideoPrompt & Director', async () => {
    const heroH = Math.round(1536 * 0.765);
    const poster = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: '#F7F3EE' } })
      .composite([
        { input: { create: { width: 2048, height: heroH, channels: 3, background: '#3a4f5c' } }, left: 0, top: 0 },
        { input: { create: { width: 380, height: 220, channels: 3, background: '#5b6c52' } }, left: 64, top: heroH + 56 },
        { input: { create: { width: 380, height: 220, channels: 3, background: '#7c6a58' } }, left: 560, top: heroH + 56 }
      ])
      .jpeg({ quality: 95 })
      .toBuffer();
    const posterDataUrl = `data:image/jpeg;base64,${poster.toString('base64')}`;

    const bundle = await VideoSourceImageResolver.extractPosterVisionBundle(posterDataUrl);
    expect(bundle.isCompositePoster).toBe(true);
    expect(bundle.heroVisionDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(bundle.detailStripVisionDataUrl).toMatch(/^data:image\/jpeg;base64,/);

    vi.spyOn(providerConfig, 'resolveApiConfig').mockResolvedValue({
      apiKey: 'sk-test-tokenmarket',
      baseUrl: 'https://api.tiantoken.com/v1',
      provider: 'tiantoken',
      source: 'env'
    } as any);

    let capturedContent: any = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url: any, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      capturedContent = body.messages?.[1]?.content;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  prompt: '从露台全景缓慢推近橄榄绿织纹沙发，切入细密交织杂色坐面近景掠光，再顺势横移扫过圆弧扶手与银色短柱金属脚，最后拉回湖山全景定格。',
                  suggestedFocusPoints: ['细密交织杂色坐面', '圆润包覆弧面扶手', '银色光泽短柱金属脚', '上下分段饱满靠背']
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const expandRes = await expandVideoPrompt({
      mode: 'generate_video',
      imageUrl: posterDataUrl,
      posterDetails: [
        { title: '织纹坐面', desc: '细密交织 · 杂色肌理' },
        { title: '圆弧扶手', desc: '弧面包覆 · 轮廓圆润' }
      ],
      durationSeconds: 10,
      videoModelName: 'MiniMax-H3'
    });

    expect(expandRes.usedImage).toBe(true);
    expect(expandRes.usedPosterDetails).toBe(true);
    // Vision payload contains 1 text prompt + 2 image_url blocks (hero scene + detail strip)
    expect(Array.isArray(capturedContent)).toBe(true);
    expect(capturedContent).toHaveLength(3);
    expect(capturedContent[0].text).toContain('织纹坐面（细密交织 · 杂色肌理）');
    expect(capturedContent[0].text).toContain('附图2是【海报底部细节要求栏】');

    // Deterministic fallback in VideoDirectorService creates dedicated detail shots for posterDetails
    vi.spyOn(providerConfig, 'resolveApiConfig').mockResolvedValue({ apiKey: '', baseUrl: '', provider: 'tiantoken', source: 'none' } as any);
    const fallbackPlan = await VideoDirectorService.generateDirectorBrief({
      canvasId: 'c1',
      mode: 'product_showcase',
      style: 'smart_mix',
      userPrompt: '展示沙发细节',
      posterDetails: [
        { title: '织纹坐面', desc: '细密交织 · 杂色肌理' },
        { title: '圆弧扶手', desc: '弧面包覆 · 轮廓圆润' }
      ],
      targetDurationSeconds: 6
    });
    expect(fallbackPlan.shots.map(s => s.title)).toContain('细节特写：织纹坐面');
    expect(fallbackPlan.shots.map(s => s.title)).toContain('细节特写：圆弧扶手');
  });

  it('allows adaptive and 21:9 in agentActionProtocol open_video params', () => {
    const parsedAdaptive = extractAgentActions(
      '好的<agent_actions>{"plan":{"actionId":"open_video","params":{"videoBrief":"展示沙发","videoRatio":"adaptive"}}}</agent_actions>'
    );
    expect(parsedAdaptive.planCard?.params?.videoRatio).toBe('adaptive');

    const parsedWide = extractAgentActions(
      '好的<agent_actions>{"plan":{"actionId":"open_video","params":{"videoBrief":"展示沙发","videoRatio":"21:9"}}}</agent_actions>'
    );
    expect(parsedWide.planCard?.params?.videoRatio).toBe('21:9');
  });
});
