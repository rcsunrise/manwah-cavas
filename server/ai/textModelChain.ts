/**
 * 文本 / 识图模型统一兜底链（所有服务共用，改这里即可）。
 *
 * 路由平台（TianToken）实测 2026-12-03：gemini-3.6 / 3.5 / 2.5-flash 和 gemini-4-argon 都已是 model_not_found，
 * 只剩 gemini-3-flash-preview 可用（约 3 秒，支持 JSON schema）。代码里写死的旧 flash 名字统一映射到可用模型，按顺序兜底：
 *   gemini-3-flash-preview → gpt-6.1-sol → gpt-6-sol（GPT 不遵守 responseSchema，只作兜底）
 */
export const TEXT_MODEL_CHAIN = ['gemini-3-flash-preview', 'gpt-6.1-sol', 'gpt-6-sol'] as const;

/** 单个模型最长等待，超时就换下一个，避免一个模型卡住拖垮整条请求（Cloud Run 300 秒上限） */
export const TEXT_MODEL_TIMEOUT_MS = 75_000;

/** 会被改写成兜底链的模型名（文本 / 识图类；生图模型不在此列） */
const CHAIN_MODEL_RE = /^(google\/)?gemini-(2\.5|3|3\.5|3\.6|3\.7|3\.8)-flash(-thinking|-preview)?$/i;

export function isChainModel(model: unknown): boolean {
  return typeof model === 'string' && CHAIN_MODEL_RE.test(model.trim());
}

/** 前端传来的模型名：空或属于 gemini flash 系列 → 兜底链首位；其他原样 */
export function normalizeTextModel(model: unknown): string {
  const m = typeof model === 'string' ? model.trim() : '';
  return !m || isChainModel(m) ? TEXT_MODEL_CHAIN[0] : m;
}

/** 请求的模型若属于文本/识图类，返回兜底链；否则原样只试这一个 */
export function modelsToTry(model: string): string[] {
  return isChainModel(model) ? [...TEXT_MODEL_CHAIN] : [model];
}
