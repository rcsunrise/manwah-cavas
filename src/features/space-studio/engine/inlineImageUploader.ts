// 工程里的 base64 大图只上传一次，之后保存工程 / 出图请求都只传地址。
// 以前每次自动保存都把所有镜头的 base64 原图整份发给服务端，工程一大就被云端入口 413 拒收，
// 每次失败前还要先上传几十 MB，拖慢同时在跑的出图请求（12-16 A06）。

import { getAuthHeaders } from '../../../utils/apiUtils';

/** 和服务端 externalizeSnapshotImages 的阈值一致：小图标不值得单独上传 */
export const INLINE_IMAGE_MIN_CHARS = 20_000;
const INLINE_DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/;

/** 同一张 base64 只传一次：键是 data URL 本身，值是上传结果（地址；失败为 null，下次再试） */
const uploaded = new Map<string, Promise<string | null>>();

function safeProjectSegment(projectId: string): string {
  return String(projectId || 'unknown').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'unknown';
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isInlineImage(value: unknown): value is string {
  return typeof value === 'string' && value.length >= INLINE_IMAGE_MIN_CHARS && value.startsWith('data:image/');
}

async function doUpload(projectId: string, dataUrl: string): Promise<string | null> {
  const m = dataUrl.match(INLINE_DATA_URL_RE);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const bytes = base64ToBytes(m[2]);
  if (bytes.length === 0) return null;
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
  // 键名和服务端 externalizeSnapshotImages 相同（内容 sha1），同一张图两边只存一份
  const hash = (await sha1Hex(bytes)).slice(0, 24);
  const objectKey = `projects/${safeProjectSegment(projectId)}/inline/${hash}.${ext}`;
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/space/storage/local-upload?key=${encodeURIComponent(objectKey)}`, {
    method: 'PUT',
    headers: { 'Content-Type': mime, ...authHeaders },
    body: new Blob([bytes], { type: mime })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`;
}

/** 上传一张 base64 图，返回地址；失败返回 null（调用方保留原图） */
export function uploadInlineImage(projectId: string, dataUrl: string): Promise<string | null> {
  const hit = uploaded.get(dataUrl);
  if (hit) return hit;
  const p = doUpload(projectId, dataUrl).catch((err) => {
    console.warn('[inlineImageUploader] 大图上传失败，本次保留 base64：', err?.message || err);
    uploaded.delete(dataUrl);
    return null;
  });
  uploaded.set(dataUrl, p);
  return p;
}

/**
 * 深拷贝 value，把其中的 base64 大图换成已上传的地址（没传过的先传，最多 3 张并发）。
 * 原对象不改；上传失败的图原样保留。
 */
export async function externalizeInlineImages<T>(projectId: string, value: T): Promise<T> {
  const pending = new Set<string>();
  const collect = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 40) return;
    for (const v of Array.isArray(node) ? node : Object.values(node as Record<string, unknown>)) {
      if (isInlineImage(v)) pending.add(v);
      else if (v && typeof v === 'object') collect(v, depth + 1);
    }
  };
  collect(value, 0);
  if (pending.size === 0) return value;

  const urls = new Map<string, string>();
  const queue = [...pending];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const url = await uploadInlineImage(projectId, next);
      if (url) urls.set(next, url);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (urls.size === 0) return value;

  const replace = (node: unknown, depth: number): unknown => {
    if (typeof node === 'string') return urls.get(node) ?? node;
    if (!node || typeof node !== 'object' || depth > 40) return node;
    if (Array.isArray(node)) return node.map((v) => replace(v, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) out[k] = replace(v, depth + 1);
    return out;
  };
  return replace(value, 0) as T;
}

/** 测试用 */
export function __resetInlineImageUploadCache() {
  uploaded.clear();
}
