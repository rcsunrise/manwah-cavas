import { describe, expect, it } from 'vitest';
import { getDetailPlanSchema, parseStructuredDetailPlan } from '../ai/detailPlanSchema';
import { createAgentResponse } from '../ai/agentResponses';
import type { ApiProviderConfig } from '../ai/providerConfig';

describe('detailPlanSchema & parseStructuredDetailPlan', () => {
  it('rejects degenerate "OK" single-screen output when 9 screens are requested', () => {
    const okPayload = JSON.stringify({
      themeTitle: 'OK',
      targetAudience: 'OK',
      overallStyle: 'OK',
      screens: [
        {
          screenIndex: 9,
          screenTitle: 'OK',
          coreSellingPoint: 'OK',
          visualComposition: 'OK',
          lightingAndAtmosphere: 'OK',
          promptSuggestion: 'OK',
          aspectRatio: 'OK'
        }
      ]
    });

    expect(() => parseStructuredDetailPlan(okPayload, 9)).toThrow(/9 个分屏/);
  });

  it('rejects "OK" placeholder even for single-screen plans', () => {
    const okPayload = JSON.stringify({
      themeTitle: 'OK',
      targetAudience: '都市家庭',
      overallStyle: '极简卧室',
      screens: [
        {
          screenIndex: 1,
          screenTitle: 'OK',
          coreSellingPoint: '护脊承托',
          visualComposition: '三分法',
          lightingAndAtmosphere: '柔光',
          promptSuggestion: 'Modern bedroom mattress',
          aspectRatio: '4:3',
          lockedRules: []
        }
      ]
    });

    expect(() => parseStructuredDetailPlan(okPayload, 1)).toThrow(/占位符/);
  });

  it('rejects repeated identical sentence across all fields in a screen', () => {
    const repeated = '已为您完成该款独立袋装弹簧复合豪华床垫的 9 屏电商详情页全案视觉逻辑图谱策划。';
    const payload = JSON.stringify({
      themeTitle: '豪华床垫全案',
      targetAudience: '都市中产',
      overallStyle: '极简卧室',
      screens: Array.from({ length: 9 }, (_, i) => ({
        screenIndex: i + 1,
        screenTitle: repeated,
        coreSellingPoint: repeated,
        visualComposition: '侧视全景',
        lightingAndAtmosphere: '晨光',
        promptSuggestion: repeated,
        aspectRatio: '3:4',
        lockedRules: []
      }))
    });

    expect(() => parseStructuredDetailPlan(payload, 9)).toThrow(/高度重复/);
  });

  it('accepts and sorts valid 9-screen structured plan', () => {
    const valid = JSON.stringify({
      themeTitle: '云境护脊床垫全案',
      targetAudience: '注重深度睡眠的新中产家庭',
      overallStyle: '现代极简主卧自然柔光',
      screens: Array.from({ length: 9 }, (_, i) => ({
        screenIndex: 9 - i,
        screenTitle: `第 ${9 - i} 屏标题`,
        coreSellingPoint: `卖点 ${9 - i}`,
        visualComposition: `构图视角 ${9 - i}`,
        lightingAndAtmosphere: `光影氛围 ${9 - i}`,
        promptSuggestion: `Bedroom mattress shot ${9 - i}`,
        aspectRatio: '3:4',
        lockedRules: ['保留四周加固围边']
      }))
    });

    const parsed = parseStructuredDetailPlan(valid, 9);
    expect(parsed.screens).toHaveLength(9);
    expect(parsed.screens[0].screenIndex).toBe(1);
    expect(parsed.screens[8].screenIndex).toBe(9);
  });
});

describe('createAgentResponse /v1/chat/completions fallback', () => {
  const baseConfig: ApiProviderConfig = {
    apiKey: 'sk-test-key',
    baseUrl: 'https://api.tiantoken.com/v1',
    deptId: 'dept-1',
    provider: 'tiantoken',
    source: 'department',
    routingMode: 1,
    method1Key: null
  };

  it('falls back to /v1/chat/completions preserving model, input, and JSON schema when /v1/responses throws network error', async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body });
      if (url.endsWith('/responses')) {
        throw new Error('fetch failed');
      }
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-123',
          model: 'gpt-6.1-sol',
          choices: [{ message: { content: '{"ok":true}' } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await createAgentResponse(
      baseConfig,
      {
        model: 'gpt-6.1-sol',
        input: '床垫 9 屏企划',
        instructions: '你是家具策划总监',
        reasoningEffort: 'low',
        schema: {
          name: 'detail_page_nine_screen_plan',
          schema: getDetailPlanSchema(9) as unknown as Record<string, unknown>
        }
      },
      mockFetch
    );

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.tiantoken.com/v1/responses');
    expect(calls[1].url).toBe('https://api.tiantoken.com/v1/chat/completions');
    expect(calls[1].body.model).toBe('gpt-6.1-sol');
    expect(calls[1].body.messages[0].content).toContain('"minItems":9');
    expect(calls[1].body.messages[1].content).toBe('床垫 9 屏企划');
    expect(res.outputText).toBe('{"ok":true}');
  });
});
