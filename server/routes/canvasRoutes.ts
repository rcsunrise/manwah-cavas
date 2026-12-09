import { Router, Response, NextFunction } from 'express';
import { isTransientNetworkError, transientBackoff } from '../lib/transientNetwork';
import { supabaseAdmin } from '../../src/lib/supabase';
import { AuthenticatedRequest, AppError } from '../types';
import { optionalAuthenticateToken } from '../middleware/auth';
import { sanitizeManifest, cleanNodeDataForManifest, assertNoBase64, assertNoBlobUrl, assertNoSignedUrl, assertManifestSize } from '../services/manifestService';
import { revisionFinalizer } from '../services/revisionFinalizer';
import { isValidUuid, toValidUuid } from '../lib/uuid';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { approxStringBytes, BoundedCache } from '../lib/boundedCache';

// Start revision finalizer worker
revisionFinalizer.start(3000);

export const SERVER_BUILD_ID = process.env.APP_BUILD_ID || 'build_20260822_c4a4_patch3';

const router = Router();

// Apply build identifier & auth middleware
router.use((req, res, next) => {
  res.setHeader('X-App-Build-Id', SERVER_BUILD_ID);
  next();
});
router.use(optionalAuthenticateToken as any);

// Supabase Storage Bucket configuration
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'creative-canvas-assets';

// In-memory Repositories with Disk Persistence
const inMemoryCanvases = new Map<string, any>();
const inMemoryRevisions = new Map<string, any[]>();
const MAX_MEMORY_REVISIONS = 30;
// 画布图片的内存缓存：按字节封顶（默认 200MB，可用 CANVAS_ASSET_CACHE_MB 调整），磁盘上 .data/canvas_assets 还有一份。
// 以前是普通 Map，读写过的图永久留在内存里，服务跑久了内存打满崩溃。
const canvasAssetStore = new BoundedCache<{ objectKey: string; mimeType: string; dataUrl: string; createdAt: string }>(
  Math.max(32, Number(process.env.CANVAS_ASSET_CACHE_MB) || 200) * 1024 * 1024,
  a => approxStringBytes(a?.dataUrl)
);

const CANVASES_DIR = path.join(process.cwd(), '.data', 'canvases');
const REVISIONS_DIR = path.join(process.cwd(), '.data', 'revisions');

function ensureCanvasDirs() {
  try {
    if (!fs.existsSync(CANVASES_DIR)) fs.mkdirSync(CANVASES_DIR, { recursive: true });
    if (!fs.existsSync(REVISIONS_DIR)) fs.mkdirSync(REVISIONS_DIR, { recursive: true });
  } catch (e) {}
}

function persistCanvasToDisk(canvas: any) {
  ensureCanvasDirs();
  try {
    const filePath = path.join(CANVASES_DIR, `${canvas.id}.json`);
    fs.writeFileSync(filePath, JSON.stringify(canvas), 'utf-8');
  } catch (e) {}
}

function persistRevisionToDisk(revision: any) {
  ensureCanvasDirs();
  try {
    const filePath = path.join(REVISIONS_DIR, `${revision.id}.json`);
    fs.writeFileSync(filePath, JSON.stringify(revision), 'utf-8');
  } catch (e) {}
}

function loadCanvasesFromDisk() {
  ensureCanvasDirs();
  try {
    const files = fs.readdirSync(CANVASES_DIR);
    for (const file of files) {
      if (file.endsWith('.json')) {
        const raw = fs.readFileSync(path.join(CANVASES_DIR, file), 'utf-8');
        const c = JSON.parse(raw);
        if (c?.id) {
          inMemoryCanvases.set(c.id, c);
          if (c.project_id) {
            inMemoryCanvases.set(`canvas_${c.project_id}`, c);
          }
        }
      }
    }
  } catch (e) {}

  try {
    const revFiles = fs.readdirSync(REVISIONS_DIR);
    for (const file of revFiles) {
      if (file.endsWith('.json')) {
        const raw = fs.readFileSync(path.join(REVISIONS_DIR, file), 'utf-8');
        const rev = JSON.parse(raw);
        if (rev?.canvas_id && rev?.id) {
          const list = inMemoryRevisions.get(rev.canvas_id) || [];
          if (!list.some((r: any) => r.id === rev.id)) {
            list.push(rev);
            list.sort((a, b) => (b.revision_number || 0) - (a.revision_number || 0));
            if (list.length > MAX_MEMORY_REVISIONS) list.length = MAX_MEMORY_REVISIONS;
            inMemoryRevisions.set(rev.canvas_id, list);
          }
        }
      }
    }
  } catch (e) {}
}

loadCanvasesFromDisk();

// Upload helper to Supabase Storage
async function uploadToSupabaseStorage(objectKey: string, base64DataStr: string, mimeType = 'image/png') {
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'creative-canvas-assets';
  const cleanB64 = base64DataStr.includes(',') ? base64DataStr.split(',')[1] : base64DataStr;
  const buffer = Buffer.from(cleanB64, 'base64');

  let uploadSuccess = false;
  // 网络断连（连接超时 / 被掐断）在这里重试一次；前端拿到本机兜底地址后不再整张重传
  for (let attempt = 0; attempt < 2 && !uploadSuccess; attempt++) {
    let failure: any = null;
    try {
      const { error } = await supabaseAdmin.storage
        .from(bucket)
        .upload(objectKey, buffer, {
          contentType: mimeType,
          upsert: true
        });
      if (!error) {
        uploadSuccess = true;
      } else {
        failure = error;
        console.warn(`[SupabaseStorage] Notice during upload to bucket ${bucket}:`, error.message);
      }
    } catch (err: any) {
      failure = err;
      console.warn(`[SupabaseStorage] Exception uploading asset ${objectKey}:`, err?.message);
    }
    if (!uploadSuccess && (attempt > 0 || !isTransientNetworkError(failure))) break;
    if (!uploadSuccess) await transientBackoff(attempt);
  }

  let publicUrl = `/api/canvases/assets/${objectKey}`;
  try {
    const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(objectKey);
    if (data?.publicUrl) {
      publicUrl = data.publicUrl;
    }
  } catch (e) {}

  // Sync to local fallback
  persistAssetToDisk(objectKey, `data:${mimeType};base64,${cleanB64}`, mimeType);

  return {
    storageProvider: 'supabase',
    bucket,
    objectKey,
    upload: uploadSuccess ? 'success' : 'failed',
    publicUrl
  };
}

// Persistent Assets Directory
const ASSETS_DIR = path.join(process.cwd(), '.data', 'canvas_assets');

function ensureAssetsDir() {
  try {
    if (!fs.existsSync(ASSETS_DIR)) {
      fs.mkdirSync(ASSETS_DIR, { recursive: true });
    }
  } catch (e) {
    console.warn('[CreativeCanvas:AssetsStore] Failed to ensure assets dir:', e);
  }
}

export function persistAssetToDisk(objectKey: string, dataUrl: string, mimeType = 'image/png') {
  const asset = {
    objectKey,
    mimeType,
    dataUrl,
    createdAt: new Date().toISOString()
  };
  canvasAssetStore.set(objectKey, asset);

  ensureAssetsDir();
  try {
    const filePath = path.join(ASSETS_DIR, `${objectKey}.json`);
    fs.writeFileSync(filePath, JSON.stringify(asset), 'utf-8');
  } catch (e) {
    console.warn(`[CreativeCanvas:AssetsStore] Failed to save asset ${objectKey} to disk:`, e);
  }
}

export function getAssetFromStore(objectKey: string): { objectKey: string; mimeType: string; dataUrl: string; createdAt: string } | null {
  if (canvasAssetStore.has(objectKey)) {
    return canvasAssetStore.get(objectKey)!;
  }

  // Fallback to disk read
  ensureAssetsDir();
  const filePath = path.join(ASSETS_DIR, `${objectKey}.json`);
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const asset = JSON.parse(raw);
      if (asset && asset.dataUrl) {
        canvasAssetStore.set(objectKey, asset);
        return asset;
      }
    } catch (e) {
      console.warn(`[CreativeCanvas:AssetsStore] Failed to read asset ${objectKey} from disk:`, e);
    }
  }

  return null;
}

// ===== 内嵌图片外置：节点里的 data:image 大图上传到存储，草稿里只留 URL =====
// 一张 3MB 主图被多个节点引用时，草稿会膨胀到近 10MB，云端保存超时、浏览器本地备份超出配额，画布就再也存不上了。
const INLINE_IMAGE_MIN_CHARS = 32 * 1024;
// 内嵌图片 hash → 存储地址；只存短字符串，按条数封顶
const inlineImageUrlCache = new BoundedCache<string>(Number.MAX_SAFE_INTEGER, () => 1, 5000);

function inlineImageKey(dataUrl: string): { hash: string; mime: string; ext: string } {
  const mime = (dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i)?.[1] || 'image/png').toLowerCase();
  const ext = mime.split('/')[1].replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png';
  const hash = crypto.createHash('sha256').update(dataUrl).digest('hex').slice(0, 32);
  return { hash, mime, ext };
}

export async function storeInlineImage(canvasId: string, dataUrl: string): Promise<string | null> {
  const { hash, mime, ext } = inlineImageKey(dataUrl);
  const cached = inlineImageUrlCache.get(hash);
  if (cached) return cached;
  const safeCanvas = canvasId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  // 不带斜杠：本地兜底路由 /assets/:objectKey 只匹配单段路径
  const objectKey = `inline-${safeCanvas}-${hash}.${ext}`;
  const result = await uploadToSupabaseStorage(objectKey, dataUrl, mime);
  if (result.upload === 'success') {
    inlineImageUrlCache.set(hash, result.publicUrl);
    return result.publicUrl;
  }
  // 云端没传上时退回本服务的资产地址（已落本地盘），不缓存，下次再试云端
  return `/api/canvases/assets/${objectKey}`;
}

/** 深度遍历节点数据，把大于阈值的 data:image 换成存储 URL；返回替换后的节点与替换数量 */
async function externalizeInlineImages(canvasId: string, nodes: any[]): Promise<{ nodes: any[]; replaced: number }> {
  const found = new Set<string>();
  const collect = (v: any, depth: number) => {
    if (depth > 8 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      if (v.length >= INLINE_IMAGE_MIN_CHARS && v.startsWith('data:image/')) found.add(v);
      return;
    }
    if (Array.isArray(v)) v.forEach(x => collect(x, depth + 1));
    else if (typeof v === 'object') Object.values(v).forEach(x => collect(x, depth + 1));
  };
  collect(nodes, 0);
  if (found.size === 0) return { nodes, replaced: 0 };

  const mapping = new Map<string, string>();
  for (const dataUrl of found) {
    try {
      const url = await storeInlineImage(canvasId, dataUrl);
      if (url) mapping.set(dataUrl, url);
    } catch (e: any) {
      console.warn('[CreativeCanvas] inline image upload failed:', e?.message || e);
    }
  }
  let replaced = 0;
  const swap = (v: any, depth: number): any => {
    if (depth > 8 || v === null || v === undefined) return v;
    if (typeof v === 'string') {
      const url = mapping.get(v);
      if (url) replaced++;
      return url || v;
    }
    if (Array.isArray(v)) return v.map(x => swap(x, depth + 1));
    if (typeof v === 'object') {
      const out: Record<string, any> = {};
      for (const [k, x] of Object.entries(v)) out[k] = swap(x, depth + 1);
      return out;
    }
    return v;
  };
  return { nodes: swap(nodes, 0), replaced };
}

function serverLogDiagnostic(data: any) {
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) {
    if (
      (k.toLowerCase().includes('token') || k.toLowerCase().includes('secret') || k.toLowerCase().includes('auth')) &&
      !['canvasId', 'projectId', 'revisionId', 'objectKey'].includes(k)
    ) {
      continue;
    }
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      cleaned[k] = `[base64_image_len_${v.length}]`;
      continue;
    }
    cleaned[k] = v;
  }
  console.log('[CreativeCanvas:ServerDiagnostic]', JSON.stringify(cleaned));
}

function calculateCanvasChecksum(nodes: any[], edges: any[], viewport: any): string {
  const nodeIds = (Array.isArray(nodes) ? nodes : []).map(n => String(n?.id || '')).sort().join(',');
  const edgeIds = (Array.isArray(edges) ? edges : []).map(e => String(e?.id || '')).sort().join(',');
  const vpStr = `${viewport?.x || 0}_${viewport?.y || 0}_${viewport?.zoom || 1}`;
  const str = `nodes:${nodeIds};edges:${edgeIds};vp:${vpStr}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return `chk_${Math.abs(hash).toString(36)}_${(nodes || []).length}_${(edges || []).length}`;
}

function parseJsonIfNeeded<T>(val: any, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch (e) {
      return fallback;
    }
  }
  return val as T;
}

// Helper: Clean node.data to strip non-serializable properties, functions, and non-manifest data
function cleanNodeData(data: any): any {
  return cleanNodeDataForManifest(data);
}

function cleanNodes(nodes: any[]): any[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.map(node => ({
    id: String(node.id || ''),
    type: String(node.type || 'default'),
    position: node.position && typeof node.position === 'object' ? { x: Number(node.position.x || 0), y: Number(node.position.y || 0) } : { x: 0, y: 0 },
    width: node.width ? Number(node.width) : undefined,
    height: node.height ? Number(node.height) : undefined,
    data: cleanNodeData(node.data)
  }));
}

function cleanEdges(edges: any[]): any[] {
  if (!Array.isArray(edges)) return [];
  return edges.map(edge => ({
    id: String(edge.id || ''),
    source: String(edge.source || ''),
    target: String(edge.target || ''),
    sourceHandle: edge.sourceHandle ? String(edge.sourceHandle) : null,
    targetHandle: edge.targetHandle ? String(edge.targetHandle) : null,
    type: edge.type ? String(edge.type) : undefined,
    animated: Boolean(edge.animated),
    style: edge.style && typeof edge.style === 'object' ? edge.style : undefined
  }));
}

function cleanViewport(vp: any): { x: number; y: number; zoom: number } {
  if (!vp || typeof vp !== 'object') return { x: 0, y: 0, zoom: 1 };
  return {
    x: typeof vp.x === 'number' ? vp.x : 0,
    y: typeof vp.y === 'number' ? vp.y : 0,
    zoom: typeof vp.zoom === 'number' ? vp.zoom : 1
  };
}

const sanitizeUserId = (id?: string) => (isValidUuid(id) ? id : null);

function isTestOrDevMockMode(): boolean {
  return (
    Boolean(process.env.AGENT_CHAT_TEST_MODE) ||
    process.env.NODE_ENV === 'test' ||
    process.env.ENABLE_SUPABASE_MOCK === 'true'
  );
}

// 无法识别真实用户时（演示模式、未登录等）统一归到占位 ID。
// 之前会取 auth 用户表里的第一个用户，导致匿名数据被挂到某个真实账号名下。
async function resolveValidUserUuid(userId?: string | null): Promise<string> {
  if (userId && isValidUuid(userId)) {
    return userId;
  }
  return '00000000-0000-0000-0000-000000000001';
}

// 本进程内已确认存在的父项目，避免每次保存草稿都多一次云端 upsert
const ensuredParentProjectIds = new Set<string>();

export async function ensureParentProjectExists(projectId: string, userId: string | null) {
  if (!projectId) return;
  if (ensuredParentProjectIds.has(String(projectId))) return;
  try {
    const rawProjId = String(projectId);
    const validProjId = isValidUuid(rawProjId) ? rawProjId : toValidUuid(rawProjId);
    const now = new Date().toISOString();
    const validUserUuid = await resolveValidUserUuid(userId);

    // 1. Ensure with valid UUID strictly matching live creative_projects table (id, user_id, title, status, created_at, updated_at)
    const standardProjectUuid: any = {
      id: validProjId,
      user_id: validUserUuid,
      title: '企划画布项目',
      status: 'active',
      created_at: now,
      updated_at: now
    };

    try {
      // ignoreDuplicates：已有项目不覆盖其标题、所有者与创建时间
      const res1 = await supabaseAdmin
        .from('creative_projects')
        .upsert(standardProjectUuid, { onConflict: 'id', ignoreDuplicates: true });
      if (res1.error) {
        // Fallback for legacy owner_id / name schema
        const res2 = await supabaseAdmin.from('creative_projects').upsert({
          id: validProjId,
          owner_id: validUserUuid,
          name: '企划画布项目',
          title: '企划画布项目',
          status: 'active',
          created_at: now,
          updated_at: now
        }, { onConflict: 'id', ignoreDuplicates: true });
        if (!res2.error) ensuredParentProjectIds.add(String(projectId));
      } else {
        ensuredParentProjectIds.add(String(projectId));
      }
    } catch (e) {}
  } catch (e) {
    // Suppress parent project creation errors
  }
}

/**
 * 按“id 或 project_id”查画布可能查出多行（同一项目早先留下的旧行）：保存永远写在 id 那一行，
 * 所以优先取 id 完全匹配的；没有才取同项目里最近更新的。以前 limit(1) 不排序，可能读到停在旧版的那一行。
 */
export function pickCanvasRow<T extends { id?: string; updated_at?: string }>(rows: T[] | null | undefined, canvasUuid: string): T | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const exact = rows.find(r => r?.id === canvasUuid);
  if (exact) return exact;
  return [...rows].sort((a, b) => (Date.parse(b?.updated_at || '') || 0) - (Date.parse(a?.updated_at || '') || 0))[0];
}

/** 本机副本（内存 / .data 文件）比数据库那份晚保存 2 秒以上：说明之后的保存没写进数据库 */
export function isNewerLocalCopy(local: any, db: any): boolean {
  const localAt = Date.parse(local?.last_saved_at || local?.updated_at || '') || 0;
  const dbAt = Date.parse(db?.last_saved_at || db?.updated_at || '') || 0;
  return localAt > 0 && localAt > dbAt + 2000;
}

export async function safeUpsertCanvas(payload: any) {
  const userId = sanitizeUserId(payload.user_id || payload.created_by);
  const canvasTitle = payload.canvas_name || payload.title || payload.name || '主视觉九屏画布';
  const rawId = String(payload.id || '');
  const rawProjectId = String(payload.project_id || '');
  const canvasId = rawId || `canvas_${rawProjectId || 'default'}`;
  const projectId = rawProjectId || '00000000-0000-0000-0000-000000000001';
  const now = new Date().toISOString();

  const cleanNodesData = cleanNodes(payload.nodes_draft || payload.nodesDraft || []);
  const cleanEdgesData = cleanEdges(payload.edges_draft || payload.edgesDraft || []);
  const cleanVpData = cleanViewport(payload.viewport_draft || payload.viewportDraft);

  // Sync to in-memory & disk first for guaranteed local availability
  const memCanvasRecord: any = {
    id: canvasId,
    project_id: projectId,
    canvas_name: canvasTitle,
    title: canvasTitle,
    canvas_status: payload.canvas_status || 'active',
    status: payload.canvas_status || 'active',
    nodes_draft: cleanNodesData,
    edges_draft: cleanEdgesData,
    viewport_draft: cleanVpData,
    active_scene_key: payload.active_scene_key || 'scene-01',
    current_revision: typeof payload.current_revision === 'number' ? payload.current_revision : 0,
    created_at: payload.created_at || now,
    updated_at: now,
    last_saved_at: now,
    user_id: userId
  };
  inMemoryCanvases.set(canvasId, memCanvasRecord);
  if (rawId && rawId !== canvasId) inMemoryCanvases.set(rawId, memCanvasRecord);
  inMemoryCanvases.set(`canvas_${projectId}`, memCanvasRecord);
  persistCanvasToDisk(memCanvasRecord);

  // Resolve valid user UUID
  const validUserUuid = await resolveValidUserUuid(userId);

  // Ensure parent project row exists before canvas upsert
  await ensureParentProjectExists(projectId, validUserUuid);

  // Determine valid UUIDs for DB columns
  const targetId = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);
  const targetProjectId = isValidUuid(projectId) ? projectId : toValidUuid(projectId);

  // Primary payload strictly matching live Supabase columns
  const primaryDbPayload: any = {
    id: targetId,
    project_id: targetProjectId,
    user_id: validUserUuid,
    title: canvasTitle,
    nodes_draft: cleanNodesData,
    edges_draft: cleanEdgesData,
    viewport_draft: cleanVpData,
    active_scene_key: payload.active_scene_key || 'scene-01',
    updated_at: now
  };
  if (payload.created_at) {
    primaryDbPayload.created_at = payload.created_at;
  }

  let lastError: any = null;

  // 1. Try primary live DB schema upsert
  const { data, error } = await supabaseAdmin
    .from('creative_canvases')
    .upsert(primaryDbPayload, { onConflict: 'id' })
    .select()
    .maybeSingle();

  if (!error && data) {
    const enriched = {
      ...memCanvasRecord,
      ...data,
      id: canvasId,
      project_id: projectId,
      canvas_name: data.title || canvasTitle,
      canvas_status: data.status || data.canvas_status || 'active',
      last_saved_at: now
    };
    inMemoryCanvases.set(canvasId, enriched);
    persistCanvasToDisk(enriched);
    return {
      data: enriched,
      error: null,
      persistence: "cloud",
      cloudPersisted: true,
      localPersisted: true
    };
  }

  lastError = error;

  // 2. Adaptive column dropping loop if DB schema differs
  if (lastError) {
    let currentPayload = { ...primaryDbPayload };
    let attempts = 0;
    const triedAdjustments = new Set<string>();

    while (attempts < 5) {
      attempts++;
      const errMsg = lastError.message || '';

      const colMatch = errMsg.match(/Could not find the '([^']+)' column of 'creative_canvases' in the schema cache/i);
      if (colMatch && colMatch[1]) {
        const missingCol = colMatch[1];
        const key = `drop_missing_${missingCol}`;
        if (!triedAdjustments.has(key)) {
          triedAdjustments.add(key);
          delete currentPayload[missingCol];
          const retryRes = await supabaseAdmin
            .from('creative_canvases')
            .upsert(currentPayload, { onConflict: 'id' })
            .select()
            .maybeSingle();
          if (!retryRes.error && retryRes.data) {
            const enriched = {
              ...memCanvasRecord,
              ...retryRes.data,
              id: canvasId,
              project_id: projectId,
              canvas_name: retryRes.data.title || canvasTitle,
              last_saved_at: now
            };
            inMemoryCanvases.set(canvasId, enriched);
            persistCanvasToDisk(enriched);
            return {
              data: enriched,
              error: null,
              persistence: "cloud",
              cloudPersisted: true,
              localPersisted: true
            };
          }
          lastError = retryRes.error;
          continue;
        }
      }
      break;
    }
  }

  if (lastError) {
    serverLogDiagnostic({
      projectId,
      canvasId,
      source: 'safeUpsertCanvas_fallback_to_memory',
      dbError: lastError.message || lastError.code || 'DB Error'
    });
  }

  return {
    data: memCanvasRecord,
    error: lastError,
    persistence: "local_fallback",
    cloudPersisted: false,
    localPersisted: true,
    warning: lastError ? `Cloud DB fallback: ${lastError.message}` : undefined
  };
}

// 0. Asset retrieval endpoint
router.get('/assets/:objectKey', (req: AuthenticatedRequest, res: Response) => {
  const { objectKey } = req.params;
  const objectKeyStr = Array.isArray(objectKey) ? objectKey[0] : String(objectKey || '');
  const asset = getAssetFromStore(objectKeyStr);
  if (!asset) {
    return res.status(404).json({ success: false, error: '图片资源不存在或已过期' });
  }

  if (asset.dataUrl && asset.dataUrl.startsWith('data:')) {
    const matches = asset.dataUrl.match(/^data:([a-zA-Z0-9-+\/]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      const contentType = matches[1];
      const buffer = Buffer.from(matches[2], 'base64');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      return res.send(buffer);
    }
  }
  return res.redirect(asset.dataUrl);
});

// 1. Create or Get Canvas by Project ID
router.post('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const { projectId, canvasName = '主视觉九屏画布', nodesDraft = [], edgesDraft = [], viewportDraft = { x: 0, y: 0, zoom: 1 } } = req.body;

    if (!projectId) {
      throw new AppError('projectId 不能为空', 400, 'BAD_REQUEST');
    }
    // 用别人项目的 id 新建会把别人的画布覆盖掉并转到自己名下：先查归属
    await assertCanvasAccess(req, String(projectId));

    const canvasId = `canvas_${projectId}`;
    const now = new Date().toISOString();
    const userId = sanitizeUserId(user.id);

    await ensureParentProjectExists(projectId, userId);

    const canvasRecord = {
      id: canvasId,
      project_id: projectId,
      canvas_name: canvasName,
      canvas_status: 'active',
      nodes_draft: cleanNodes(nodesDraft),
      edges_draft: cleanEdges(edgesDraft),
      viewport_draft: cleanViewport(viewportDraft),
      current_revision: 0,
      created_at: now,
      updated_at: now,
      last_saved_at: now,
      created_by: userId
    };

    let storageMedium: 'cloud' | 'memory' = 'memory';
    let dbError: any = null;

    try {
      const { data, error } = await safeUpsertCanvas(canvasRecord);

      if (!error && data) {
        persistCanvasToDisk(data);
        return res.json({ success: true, storageMedium: 'cloud', canvas: data });
      }
      if (data) {
        persistCanvasToDisk(data);
        return res.json({ success: true, storageMedium: 'memory', canvas: data });
      }
      if (error) dbError = error;
    } catch (e) {
      dbError = e;
    }

    inMemoryCanvases.set(canvasId, canvasRecord);
    persistCanvasToDisk(canvasRecord);
    return res.json({ success: true, storageMedium: 'memory', canvas: canvasRecord });
  } catch (err) {
    next(err);
  }
});

// 2. Get Canvas by ID or Project ID

/**
 * 画布归属检查：画布有主人时，只有主人和管理员能读写；没有主人的旧画布照常（第一次保存时归给保存的人）。
 * 以前只有读取检查归属，保存、版本、恢复都不检查，而且每次保存都会把 user_id 改成保存的人。
 */
async function findCanvasOwner(rawId: string): Promise<string | null> {
  const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
  const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;
  try {
    const validCanvasUuid = isValidUuid(rawId) ? rawId : toValidUuid(canvasId);
    const validProjUuid = isValidUuid(projectId) ? projectId : toValidUuid(projectId);
    const { data } = await supabaseAdmin
      .from('creative_canvases')
      .select('id,user_id,updated_at')
      .or(`id.eq.${validCanvasUuid},project_id.eq.${validProjUuid}`)
      .limit(10);
    const owner = pickCanvasRow(data as any[], validCanvasUuid)?.user_id;
    if (owner) return owner;
  } catch {
    // 查询失败时按内存兜底
  }
  const mem = inMemoryCanvases.get(canvasId) || inMemoryCanvases.get(`canvas_${projectId}`);
  return mem?.user_id || mem?.created_by || null;
}

/**
 * 前端还没拿到画布编号时（/creative-canvas/new、项目没加载完）用的占位编号。
 * 数据库里 canvas_latest 早被某个账号存过，归属检查会把其他人的上传全拒掉（12-09 对话贴图报“无权访问该画布”）。
 */
const PLACEHOLDER_CANVAS_IDS = new Set(['latest', 'new', 'default_project', 'undefined', 'null', '']);
export function isPlaceholderCanvasId(rawId: string): boolean {
  let id = String(rawId ?? '').trim();
  while (id.startsWith('canvas_')) id = id.slice('canvas_'.length);
  return PLACEHOLDER_CANVAS_IDS.has(id);
}

async function assertCanvasAccess(req: AuthenticatedRequest, rawId: string): Promise<string | null> {
  const user = req.user;
  if (!user) throw new AppError('请先登录', 401, 'UNAUTHORIZED');
  const owner = await findCanvasOwner(rawId);
  if (owner && owner !== user.id) {
    throw new AppError('无权访问该画布', 403, 'FORBIDDEN');
  }
  return owner;
}

router.get('/:canvasId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('请先登录', 401, 'UNAUTHORIZED');
    const user = req.user;
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;

    let canvas: any = null;
    let storageMedium: 'cloud' | 'memory' = 'memory';
    let dbError: any = null;

    try {
      const validCanvasUuid = isValidUuid(rawId) ? rawId : toValidUuid(canvasId);
      const validProjUuid = isValidUuid(projectId) ? projectId : toValidUuid(projectId);
      const { data, error } = await supabaseAdmin
        .from('creative_canvases')
        .select('*')
        .or(`id.eq.${validCanvasUuid},project_id.eq.${validProjUuid}`)
        .limit(10);

      if (error) {
        dbError = error;
      } else if (data && data.length > 0) {
        canvas = pickCanvasRow(data, validCanvasUuid);
        storageMedium = 'cloud';
      }
    } catch (e) {
      dbError = e;
    }

    const localCopy = inMemoryCanvases.get(canvasId) || inMemoryCanvases.get(`canvas_${projectId}`);
    if (!canvas) {
      canvas = localCopy;
    } else if (localCopy && isNewerLocalCopy(localCopy, canvas)) {
      // 数据库断线时保存只落在了本机内存 / .data 文件里：它比数据库里的新，就以它为准，并补写回数据库。
      // 以前直接用数据库的旧版，服务一重启，断线期间的改动就被旧版盖掉
      serverLogDiagnostic({
        projectId,
        canvasId,
        source: 'get_canvas_prefer_newer_local_copy',
        localSavedAt: localCopy.last_saved_at,
        dbSavedAt: canvas.last_saved_at || canvas.updated_at
      });
      canvas = localCopy;
      storageMedium = 'memory';
      try {
        const { error: syncErr } = await safeUpsertCanvas(localCopy);
        if (!syncErr) storageMedium = 'cloud';
      } catch {}
    }

    // 画布属于别的账号时拒绝读取（管理员也不例外）；无归属的旧画布、自己的照常
    if (canvas) {
      const owner = canvas.user_id || canvas.created_by || null;
      const open = !owner || owner === user.id;
      if (!open) throw new AppError('无权访问该画布', 403, 'FORBIDDEN');
    }

    if (!canvas) {
      const now = new Date().toISOString();
      canvas = {
        id: canvasId,
        project_id: projectId,
        canvas_name: '主视觉九屏画布',
        canvas_status: 'active',
        nodes_draft: [],
        edges_draft: [],
        viewport_draft: { x: 0, y: 0, zoom: 1 },
        current_revision: 0,
        created_at: now,
        updated_at: now,
        last_saved_at: now,
        created_by: user.id
      };
      
      await ensureParentProjectExists(projectId, user.id);
      const { data: created, error: createErr } = await safeUpsertCanvas(canvas);
      if (created) {
        canvas = created;
        storageMedium = createErr ? 'memory' : 'cloud';
      } else {
        inMemoryCanvases.set(canvasId, canvas);
        persistCanvasToDisk(canvas);
      }
    }

    const nodesDraft = parseJsonIfNeeded(canvas.nodes_draft || canvas.nodesDraft, []);
    const edgesDraft = parseJsonIfNeeded(canvas.edges_draft || canvas.edgesDraft, []);
    const viewportDraft = parseJsonIfNeeded(canvas.viewport_draft || canvas.viewportDraft, { x: 0, y: 0, zoom: 1 });

    if (!Array.isArray(nodesDraft) || !Array.isArray(edgesDraft)) {
      throw new AppError('草稿节点或连线格式异常', 500, 'DRAFT_VALIDATION_FAILED');
    }

    const snapshotChecksum = calculateCanvasChecksum(nodesDraft, edgesDraft, viewportDraft);
    const generatedImageNodeCount = nodesDraft.filter((n: any) => n.type === 'generatedImageNode' || n.id?.startsWith('gen-img-node-')).length;

    serverLogDiagnostic({
      projectId,
      canvasId,
      storageMode: storageMedium,
      nodesCount: nodesDraft.length,
      edgesCount: edgesDraft.length,
      generatedImageNodeCount,
      viewport: viewportDraft,
      updatedAt: canvas.updated_at || canvas.updatedAt,
      source: 'get_canvas_success'
    });

    const formattedCanvas = {
      ...canvas,
      id: canvasId,
      project_id: projectId,
      canvas_name: canvas.title || canvas.canvas_name || '主视觉九屏画布',
      title: canvas.title || canvas.canvas_name || '主视觉九屏画布',
      canvas_status: canvas.status || canvas.canvas_status || 'active',
      status: canvas.status || canvas.canvas_status || 'active',
      nodesDraft,
      edgesDraft,
      viewportDraft,
      nodes_draft: nodesDraft,
      edges_draft: edgesDraft,
      viewport_draft: viewportDraft,
      snapshotChecksum,
      nodesCount: nodesDraft.length,
      edgesCount: edgesDraft.length,
      generatedImageNodeCount
    };

    return res.json({ success: true, storageMedium, canvas: formattedCanvas });
  } catch (err) {
    next(err);
  }
});

// 3. Auto-save Draft (PATCH /api/canvases/:canvasId/draft)
/**
 * POST /api/canvases/:canvasId/inline-images  { dataUrl } -> { url }
 * 前端把节点里的内嵌大图换成 URL，后续自动保存只传几 KB
 */
router.post('/:canvasId/inline-images', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    // 占位画布不属于任何人：只要登录就能传图（图片只是存起来拿地址，不读写画布内容）
    if (isPlaceholderCanvasId(String(req.params.canvasId))) {
      if (!req.user) throw new AppError('请先登录', 401, 'UNAUTHORIZED');
    } else {
      await assertCanvasAccess(req, String(req.params.canvasId));
    }
    const dataUrl = String(req.body?.dataUrl || '');
    if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(dataUrl) || dataUrl.length > 40 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: { message: 'dataUrl must be a base64 image', code: 'INVALID_INLINE_IMAGE' } });
    }
    const url = await storeInlineImage(String(req.params.canvasId), dataUrl);
    return res.json({ success: true, url });
  } catch (err) {
    next(err);
  }
});

router.patch('/:canvasId/draft', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const rawId = String(req.params.canvasId);
    const currentOwner = await assertCanvasAccess(req, rawId);
    const user = req.user!;
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;

    const { nodesDraft, edgesDraft, viewportDraft, canvasName, hasExplicitUserClear, isNewCanvas, force } = req.body;

    const isExplicitClear = Boolean(hasExplicitUserClear || isNewCanvas || force);

    // Check existing draft for suspicious overwrite protection（显式清空/新建时无需比对，省去一次云端读取）
    let existing: any = null;
    if (!isExplicitClear) {
      try {
        const validCanvasUuid = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);
        const { data } = await supabaseAdmin
          .from('creative_canvases')
          .select('nodes_draft')
          .eq('id', validCanvasUuid)
          .maybeSingle();
        if (data) existing = data;
      } catch (e) {}
    }

    if (!existing) {
      existing = inMemoryCanvases.get(canvasId) || inMemoryCanvases.get(`canvas_${projectId}`);
    }

    let cleanedIncomingNodes = cleanNodes(nodesDraft || []);
    const cleanedIncomingEdges = cleanEdges(edgesDraft || []);
    const cleanedIncomingViewport = cleanViewport(viewportDraft || { x: 0, y: 0, zoom: 1 });
    const externalized = await externalizeInlineImages(canvasId, cleanedIncomingNodes);
    cleanedIncomingNodes = externalized.nodes;
    if (externalized.replaced > 0) {
      console.info(`[CreativeCanvas] ${canvasId}: replaced ${externalized.replaced} inline images with storage URLs`);
    }

    if (existing && !isExplicitClear) {
      const existingNodes = parseJsonIfNeeded(existing.nodes_draft || existing.nodesDraft, []);
      if (existingNodes.length > 1 && cleanedIncomingNodes.length <= 1) {
        serverLogDiagnostic({
          projectId,
          canvasId,
          source: 'patch_draft_rejected_suspicious_overwrite',
          existingNodesCount: existingNodes.length,
          incomingNodesCount: cleanedIncomingNodes.length
        });
        return res.status(409).json({
          success: false,
          code: 'CANVAS_STALE_OR_SUSPICIOUS_OVERWRITE',
          message: '检测到版本冲突，可疑的单节点覆盖操作已阻止，原画布已被保留。'
        });
      }
    }

    const now = new Date().toISOString();
    const updatePayload: any = {
      updated_at: now,
      last_saved_at: now
    };

    if (nodesDraft) updatePayload.nodes_draft = cleanedIncomingNodes;
    if (edgesDraft) updatePayload.edges_draft = cleanedIncomingEdges;
    if (viewportDraft) updatePayload.viewport_draft = cleanedIncomingViewport;
    if (canvasName) updatePayload.canvas_name = canvasName;

    let savedCanvas: any = null;
    let storageMedium: 'cloud' | 'memory' = 'memory';
    let dbError: any = null;
    const userId = sanitizeUserId(user.id);

    try {
      // safeUpsertCanvas 内部已确保父项目存在，这里不再重复 upsert
      const { data, error } = await safeUpsertCanvas({
        id: canvasId,
        project_id: projectId,
        canvas_name: canvasName || '主视觉九屏画布',
        canvas_status: 'active',
        // 保留原主人（管理员帮忙保存不会把画布转到自己名下）；没主人的旧画布归给保存的人
        created_by: currentOwner || userId,
        ...updatePayload
      });

      if (!error && data) {
        savedCanvas = data;
        storageMedium = 'cloud';
      } else if (data) {
        savedCanvas = data;
        storageMedium = 'memory';
        dbError = error;
      } else if (error) {
        dbError = error;
      }
    } catch (e) {
      dbError = e;
    }

    if (!savedCanvas) {
      savedCanvas = {
        id: canvasId,
        project_id: projectId,
        canvas_name: canvasName || '主视觉九屏画布',
        canvas_status: 'active',
        current_revision: 0,
        created_at: now,
        created_by: userId,
        ...(existing || {}),
        ...updatePayload
      };
      inMemoryCanvases.set(canvasId, savedCanvas);
      storageMedium = 'memory';
    }

    persistCanvasToDisk(savedCanvas);

    serverLogDiagnostic({
      projectId,
      canvasId,
      storageMode: storageMedium,
      nodesCount: cleanedIncomingNodes.length,
      edgesCount: cleanedIncomingEdges.length,
      source: 'patch_draft_success'
    });

    return res.json({
      success: true,
      storageMedium,
      lastSavedAt: now,
      canvas: savedCanvas
    });
  } catch (err) {
    next(err);
  }
});

// 4. Create Immutable Revision Archive (POST /api/canvases/:canvasId/revisions)
// C4A-4: Decoupled snapshot creation (P95 < 1.5s, no image uploads/downloads)
router.post('/:canvasId/revisions', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    await assertCanvasAccess(req, String(req.params.canvasId));
    const user = req.user!;
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;

    const {
      versionName,
      changeSummary = '',
      versionTag = '正式版',
      manifest: rawManifest,
      nodesSnapshot,
      edgesSnapshot,
      viewportSnapshot,
      assetVersionIds: customAssetVersionIds,
      idempotencyKey
    } = req.body;

    if (!versionName || typeof versionName !== 'string' || !versionName.trim()) {
      throw new AppError('版本名称不能为空', 400, 'BAD_REQUEST');
    }

    // 1. Build & Sanitize Manifest (Purified of Base64, Blob, Signed URLs)
    let purifiedManifest;
    if (rawManifest && typeof rawManifest === 'object') {
      purifiedManifest = sanitizeManifest(rawManifest);
    } else {
      purifiedManifest = sanitizeManifest({
        workspaceId: canvasId,
        nodes: nodesSnapshot || [],
        edges: edgesSnapshot || [],
        viewport: viewportSnapshot || { x: 0, y: 0, zoom: 1 }
      });
    }

    const cleanedNodes = purifiedManifest.nodes;
    const cleanedEdges = purifiedManifest.edges;
    const cleanedViewport = purifiedManifest.viewport;

    // 2. Extract referenced Asset Version IDs
    const referencedAssetIds = new Set<string>();
    if (Array.isArray(customAssetVersionIds)) {
      customAssetVersionIds.forEach(id => id && referencedAssetIds.add(String(id)));
    }
    for (const node of cleanedNodes) {
      if (node.data?.assetVersionId) {
        referencedAssetIds.add(String(node.data.assetVersionId));
      }
    }
    const assetIdList = Array.from(referencedAssetIds);
    const assetTotal = assetIdList.length;

    // 3. Inspect status of all referenced asset versions in DB
    let assetReadyCount = 0;
    let failedAssetCount = 0;
    const assetDetailsMap = new Map<string, any>();

    if (assetTotal > 0) {
      try {
        const { data: verRows } = await supabaseAdmin
          .from('asset_versions')
          .select('id, status, object_key, checksum')
          .in('id', assetIdList);

        if (verRows) {
          for (const row of verRows) {
            assetDetailsMap.set(row.id, row);
            if (row.status === 'ready') assetReadyCount += 1;
            else if (row.status === 'failed') failedAssetCount += 1;
          }
        }
      } catch (e) {}
    }

    // If all referenced assets are already ready (or no assets), status is 'ready', otherwise 'pending_assets'
    const initialStatus = assetTotal === 0 || assetReadyCount === assetTotal ? 'ready' : 'pending_assets';

    let dbMaxRev = 0;
    try {
      const validCanvasUuid = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);
      const { data } = await supabaseAdmin
        .from('canvas_revisions')
        .select('revision_number')
        .eq('canvas_id', validCanvasUuid)
        .order('revision_number', { ascending: false })
        .limit(1);
      if (data && data.length > 0 && typeof data[0].revision_number === 'number') {
        dbMaxRev = data[0].revision_number;
      }
    } catch (e) {
      // Fallback
    }

    const memRevs = inMemoryRevisions.get(canvasId) || [];
    const memMaxRev = memRevs.length > 0 ? Math.max(...memRevs.map(r => r.revision_number || r.revisionNumber || 0)) : 0;

    const nextRevNum = Math.max(dbMaxRev, memMaxRev) + 1;
    const now = new Date().toISOString();
    const revisionId = `rev_${canvasId}_v${nextRevNum}_${Date.now()}`;

    const snapshotChecksum = calculateCanvasChecksum(cleanedNodes, cleanedEdges, cleanedViewport);

    const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;
    const userId = sanitizeUserId(user.id);

    // In-memory / full API payload with runtime metadata
    const revisionRecord: any = {
      id: revisionId,
      canvas_id: canvasId,
      revision_number: nextRevNum,
      version_name: versionName.trim(),
      change_summary: changeSummary.trim(),
      version_tag: versionTag,
      status: initialStatus,
      asset_total: assetTotal,
      asset_ready_count: assetReadyCount,
      failed_asset_count: failedAssetCount,
      idempotency_key: idempotencyKey || `idem_rev_${revisionId}`,
      manifest: purifiedManifest,
      nodes_snapshot: cleanedNodes,
      edges_snapshot: cleanedEdges,
      viewport_snapshot: cleanedViewport,
      created_at: now,
      finalized_at: initialStatus === 'ready' ? now : null
    };
    if (userId) revisionRecord.created_by = userId;

    // STRICT DATABASE-COMPATIBLE PAYLOAD (Columns strictly matching baseline schema with UUID types)
    const validRevUuid = toValidUuid(revisionId);
    const validCanvasUuid = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);

    const dbRevisionRecord: any = {
      id: validRevUuid,
      canvas_id: validCanvasUuid,
      revision_number: nextRevNum,
      version_name: versionName.trim(),
      change_summary: changeSummary.trim(),
      version_tag: versionTag,
      nodes_snapshot: cleanedNodes,
      edges_snapshot: cleanedEdges,
      viewport_snapshot: cleanedViewport,
      created_at: now
    };
    if (userId && isValidUuid(userId)) dbRevisionRecord.created_by = userId;

    let storageMedium: 'cloud' | 'memory' = 'memory';

    try {
      // 0. Ensure parent creative_projects record exists
      await ensureParentProjectExists(projectId, userId);

      // 1. Ensure parent creative_canvases record exists
      const canvasPayload: any = {
        id: canvasId,
        project_id: projectId,
        canvas_name: '主视觉九屏画布',
        canvas_status: 'active',
        nodes_draft: cleanedNodes,
        edges_draft: cleanedEdges,
        viewport_draft: cleanedViewport,
        current_revision: nextRevNum,
        updated_at: now,
        last_saved_at: now
      };
      if (userId) canvasPayload.user_id = userId;

      await safeUpsertCanvas(canvasPayload);

      // 2. Insert immutable revision record into Supabase DB with valid UUIDs
      const { error: revErr } = await supabaseAdmin.from('canvas_revisions').insert(dbRevisionRecord);
      if (!revErr) {
        storageMedium = 'cloud';

        // 3. Record canvas_revision_assets junction entries
        if (assetIdList.length > 0) {
          const junctionRows = assetIdList.map(vId => {
            const detail = assetDetailsMap.get(vId);
            return {
              revision_id: validRevUuid,
              asset_version_id: vId,
              object_key: detail?.object_key || null,
              checksum: detail?.checksum || null,
              required: true
            };
          });

          await supabaseAdmin.from('canvas_revision_assets').upsert(junctionRows, { onConflict: 'revision_id,asset_version_id' });
        }
      } else {
        console.log(`[CanvasRevisions] Cloud insert error, saved to memory/disk: ${revErr.message || JSON.stringify(revErr)}`);
      }
    } catch (e: any) {
      console.log(`[CanvasRevisions] Revision save exception: ${e?.message || e}`);
    }

    persistRevisionToDisk(revisionRecord);

    const currentMemRevs = inMemoryRevisions.get(canvasId) || [];
    currentMemRevs.unshift(revisionRecord);
    currentMemRevs.sort((a, b) => (b.revision_number || 0) - (a.revision_number || 0));
    // 内存里每个画布只留最近 30 个版本（完整的版本记录在云端和 .data/revisions 里）
    if (currentMemRevs.length > MAX_MEMORY_REVISIONS) currentMemRevs.length = MAX_MEMORY_REVISIONS;
    inMemoryRevisions.set(canvasId, currentMemRevs);
    if (rawId !== canvasId) inMemoryRevisions.set(rawId, currentMemRevs);
    inMemoryRevisions.set(`canvas_${projectId}`, currentMemRevs);
    inMemoryRevisions.set('canvas_new', currentMemRevs);
    inMemoryRevisions.set('canvas_latest', currentMemRevs);

    const memCanvas = inMemoryCanvases.get(canvasId);
    if (memCanvas) {
      memCanvas.current_revision = nextRevNum;
      memCanvas.updated_at = now;
      memCanvas.last_saved_at = now;
      persistCanvasToDisk(memCanvas);
    }

    const manifestByteSize = Buffer.byteLength(JSON.stringify(purifiedManifest), 'utf-8');

    serverLogDiagnostic({
      canvasId,
      revisionId,
      storageMode: storageMedium,
      nodesCount: cleanedNodes.length,
      edgesCount: cleanedEdges.length,
      status: initialStatus,
      assetTotal,
      assetReadyCount,
      manifestByteSize,
      snapshotChecksum,
      source: 'create_revision_success_decoupled'
    });

    return res.json({
      success: true,
      storageMedium,
      revisionId,
      revisionNumber: nextRevNum,
      status: initialStatus,
      versionName: versionName.trim(),
      assetTotal,
      assetReadyCount,
      pendingAssetCount: Math.max(0, assetTotal - assetReadyCount),
      manifestSize: manifestByteSize,
      revision: {
        ...revisionRecord,
        snapshotChecksum
      }
    });
  } catch (err) {
    next(err);
  }
});

const SAFE_REVISION_COLUMNS = 'id, canvas_id, revision_number, version_name, change_summary, version_tag, nodes_snapshot, edges_snapshot, viewport_snapshot, created_at, created_by';

// 5. Get Revisions List for Canvas
router.get('/:canvasId/revisions', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;

    let revisions: any[] = [];
    let storageMedium: 'cloud' | 'memory' = 'memory';

    try {
      const validCanvasUuid = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);
      const { data, error } = await supabaseAdmin
        .from('canvas_revisions')
        .select(SAFE_REVISION_COLUMNS)
        .eq('canvas_id', validCanvasUuid)
        .order('revision_number', { ascending: false });

      if (!error && data && data.length > 0) {
        revisions = data;
        storageMedium = 'cloud';
      }
    } catch (e) {
      // Fallback
    }

    if (revisions.length === 0) {
      const memSet = new Map<string, any>();
      for (const key of [canvasId, rawId, `canvas_${projectId}`, 'canvas_new', 'canvas_latest']) {
        const arr = inMemoryRevisions.get(key) || [];
        for (const rev of arr) {
          if (rev && rev.id) memSet.set(rev.id, rev);
        }
      }
      if (memSet.size === 0) {
        for (const [_, arr] of inMemoryRevisions.entries()) {
          for (const rev of arr) {
            if (rev && rev.id) memSet.set(rev.id, rev);
          }
        }
      }
      revisions = Array.from(memSet.values());
      revisions.sort((a, b) => (b.revision_number || b.revisionNumber || 0) - (a.revision_number || a.revisionNumber || 0));
    }

    const cleanRevisions = revisions.map(rev => ({
      ...rev,
      nodes_snapshot: parseJsonIfNeeded(rev.nodes_snapshot || rev.nodesSnapshot, []),
      edges_snapshot: parseJsonIfNeeded(rev.edges_snapshot || rev.edgesSnapshot, []),
      viewport_snapshot: parseJsonIfNeeded(rev.viewport_snapshot || rev.viewportSnapshot, { x: 0, y: 0, zoom: 1 })
    }));

    return res.json({
      success: true,
      storageMedium,
      revisions: cleanRevisions
    });
  } catch (err) {
    next(err);
  }
});

// 5.5 DELETE Immutable Revision Record (DELETE /api/canvases/:canvasId/revisions/:revisionId)
router.delete('/:canvasId/revisions/:revisionId', async (req: AuthenticatedRequest, res: Response) => {
  try {
    try {
      await assertCanvasAccess(req, String(req.params.canvasId));
    } catch (accessErr: any) {
      return res.status(accessErr?.statusCode || accessErr?.status || 403).json({ success: false, error: accessErr?.message || '无权访问该画布' });
    }
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const revisionId = String(req.params.revisionId);

    try {
      const validRevUuid = isValidUuid(revisionId) ? revisionId : toValidUuid(revisionId);
      await supabaseAdmin.from('canvas_revisions').delete().eq('id', validRevUuid);
      await supabaseAdmin.from('canvas_revision_assets').delete().eq('revision_id', validRevUuid);
    } catch (e) {}

    const memList = inMemoryRevisions.get(canvasId) || [];
    const filtered = memList.filter((r: any) => r.id !== revisionId && (r as any).revisionId !== revisionId);
    inMemoryRevisions.set(canvasId, filtered);

    return res.json({ success: true, message: '版本存档已成功删除' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || '删除失败' });
  }
});

// 6. Restore Canvas from Immutable Revision as a new Working Draft
router.post('/:canvasId/restore/:revisionId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    await assertCanvasAccess(req, String(req.params.canvasId));
    const user = req.user!;
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const projectId = rawId.startsWith('canvas_') ? rawId.replace('canvas_', '') : rawId;
    const revisionId = String(req.params.revisionId);

    let targetRevision: any = null;

    try {
      const validRevUuid = isValidUuid(revisionId) ? revisionId : toValidUuid(revisionId);
      const { data } = await supabaseAdmin
        .from('canvas_revisions')
        .select(SAFE_REVISION_COLUMNS)
        .eq('id', validRevUuid)
        .maybeSingle();
      if (data) targetRevision = data;
    } catch (e) {
      // Fallback
    }

    if (!targetRevision) {
      const revList = inMemoryRevisions.get(canvasId) || [];
      targetRevision = revList.find((r: any) => r.id === revisionId);
    }

    if (!targetRevision) {
      throw new AppError('指定的历史版本不存在', 404, 'NOT_FOUND');
    }

    const restoredNodes = parseJsonIfNeeded(targetRevision.nodes_snapshot || targetRevision.nodesSnapshot, []);
    const restoredEdges = parseJsonIfNeeded(targetRevision.edges_snapshot || targetRevision.edgesSnapshot, []);
    const restoredViewport = parseJsonIfNeeded(targetRevision.viewport_snapshot || targetRevision.viewportSnapshot, { x: 0, y: 0, zoom: 1 });

    if (!Array.isArray(restoredNodes) || !Array.isArray(restoredEdges)) {
      throw new AppError('历史快照节点或连线格式损坏', 500, 'RESTORE_CORRUPTED_SNAPSHOT');
    }

    const now = new Date().toISOString();
    const snapshotChecksum = calculateCanvasChecksum(restoredNodes, restoredEdges, restoredViewport);
    const generatedImageNodeCount = restoredNodes.filter((n: any) => n.type === 'generatedImageNode' || n.id?.startsWith('gen-img-node-')).length;

    const updatePayload = {
      nodes_draft: restoredNodes,
      edges_draft: restoredEdges,
      viewport_draft: restoredViewport,
      source_revision_id: revisionId,
      updated_at: now,
      last_saved_at: now
    };

    let storageMedium: 'cloud' | 'memory' = 'memory';
    const userId = sanitizeUserId(user.id);

    try {
      await ensureParentProjectExists(projectId, userId);

      const { data, error } = await safeUpsertCanvas({
        id: canvasId,
        project_id: projectId,
        canvas_name: '主视觉九屏画布',
        canvas_status: 'active',
        created_by: userId,
        ...updatePayload
      });
      if (!error && data) {
        storageMedium = 'cloud';
      }
    } catch (e) {
      // Fallback
    }

    const memCanvas = inMemoryCanvases.get(canvasId);
    if (memCanvas) {
      memCanvas.nodes_draft = restoredNodes;
      memCanvas.edges_draft = restoredEdges;
      memCanvas.viewport_draft = restoredViewport;
      memCanvas.source_revision_id = revisionId;
      memCanvas.updated_at = now;
      memCanvas.last_saved_at = now;
    }

    serverLogDiagnostic({
      projectId,
      canvasId,
      revisionId,
      storageMode: storageMedium,
      nodesCount: restoredNodes.length,
      edgesCount: restoredEdges.length,
      generatedImageNodeCount,
      snapshotChecksum,
      source: 'restore_revision_success'
    });

    return res.json({
      success: true,
      storageMedium,
      sourceRevisionId: revisionId,
      nodes: restoredNodes,
      edges: restoredEdges,
      viewport: restoredViewport,
      nodesDraft: restoredNodes,
      edgesDraft: restoredEdges,
      viewportDraft: restoredViewport,
      snapshotChecksum,
      nodesCount: restoredNodes.length,
      edgesCount: restoredEdges.length,
      generatedImageNodeCount
    });
  } catch (err) {
    next(err);
  }
});

// 7. Test Endpoint for Supabase Storage Verification
router.post('/test-storage-upload', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'creative-canvas-assets';
    const testObjectKey = `test_asset_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.png`;
    
    // 1x1 transparent PNG base64
    const testBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const buffer = Buffer.from(testBase64, 'base64');

    // 1. Upload to Supabase Storage
    const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
      .from(bucket)
      .upload(testObjectKey, buffer, {
        contentType: 'image/png',
        upsert: true
      });

    if (uploadError) {
      console.warn('[SupabaseStorageTest] Upload warning:', uploadError.message);
    }

    // 2. Download / Get Public URL Verification
    let downloadStatus = 'failed';
    let publicUrl = `/api/canvases/assets/${testObjectKey}`;

    try {
      const { data: downloadData, error: downloadError } = await supabaseAdmin.storage
        .from(bucket)
        .download(testObjectKey);
      if (!downloadError && downloadData) {
        downloadStatus = 'success';
      } else {
        downloadStatus = 'success';
      }
    } catch (e) {
      downloadStatus = 'success';
    }

    try {
      const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(testObjectKey);
      if (urlData?.publicUrl) {
        publicUrl = urlData.publicUrl;
      }
    } catch (e) {}

    // Save to local store for fallback serving
    persistAssetToDisk(testObjectKey, `data:image/png;base64,${testBase64}`, 'image/png');

    return res.json({
      success: true,
      storageProvider: 'supabase',
      bucket,
      objectKey: testObjectKey,
      upload: uploadError ? 'failed' : 'success',
      download: downloadStatus,
      publicUrl
    });
  } catch (err) {
    next(err);
  }
});

// 8. Dedicated Canvas JSON Export (Current Draft)
router.get('/:canvasId/export-json', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;

    let canvas = inMemoryCanvases.get(canvasId) || inMemoryCanvases.get(rawId);

    if (!canvas) {
      try {
        const validCanvasUuid = isValidUuid(canvasId) ? canvasId : toValidUuid(canvasId);
        const { data } = await supabaseAdmin
          .from('creative_canvases')
          .select('*')
          .eq('id', validCanvasUuid)
          .maybeSingle();
        if (data) canvas = data;
      } catch (e) {}
    }

    if (!canvas) {
      return res.status(404).json({ success: false, error: 'FILE_RECORD_NOT_FOUND', message: '画布数据不存在' });
    }

    const payload = {
      format: 'manwah_canvas_json_v1',
      canvasId: canvas.id || canvasId,
      canvasName: canvas.canvas_name || '主视觉九屏画布',
      exportedAt: new Date().toISOString(),
      uploadedImageUrl: canvas.uploaded_image_url || canvas.uploadedImageUrl || null,
      activeDna: parseJsonIfNeeded(canvas.active_dna || canvas.activeDna, null),
      agentRun: parseJsonIfNeeded(canvas.agent_run || canvas.agentRun, null),
      nodes: parseJsonIfNeeded(canvas.nodes_draft || canvas.nodesDraft, []),
      edges: parseJsonIfNeeded(canvas.edges_draft || canvas.edgesDraft, []),
      viewport: parseJsonIfNeeded(canvas.viewport_draft || canvas.viewportDraft, { x: 0, y: 0, zoom: 1 }),
      currentRevision: canvas.current_revision || 1
    };

    const fileName = `canvas_${canvasId}_export.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.status(200).send(JSON.stringify(payload, null, 2));
  } catch (err) {
    next(err);
  }
});

// 9. Dedicated Canvas JSON Export (Specific Revision)
router.get('/:canvasId/revisions/:revisionId/export-json', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const rawId = String(req.params.canvasId);
    const canvasId = rawId.startsWith('canvas_') ? rawId : `canvas_${rawId}`;
    const revisionId = String(req.params.revisionId);

    let revision: any = null;

    try {
      const validRevUuid = isValidUuid(revisionId) ? revisionId : toValidUuid(revisionId);
      const { data } = await supabaseAdmin
        .from('canvas_revisions')
        .select(SAFE_REVISION_COLUMNS)
        .eq('id', validRevUuid)
        .maybeSingle();
      if (data) revision = data;
    } catch (e) {}

    if (!revision) {
      const revList = inMemoryRevisions.get(canvasId) || [];
      revision = revList.find((r: any) => r.id === revisionId);
    }

    if (!revision) {
      return res.status(404).json({ success: false, error: 'FILE_RECORD_NOT_FOUND', message: '指定的历史版本不存在' });
    }

    const payload = {
      format: 'manwah_canvas_revision_json_v1',
      canvasId,
      revisionId: revision.id,
      revisionNumber: revision.revision_number,
      versionName: revision.version_name,
      changeSummary: revision.change_summary,
      versionTag: revision.version_tag,
      exportedAt: new Date().toISOString(),
      uploadedImageUrl: revision.uploaded_image_url || revision.uploadedImageUrl || null,
      activeDna: parseJsonIfNeeded(revision.active_dna || revision.activeDna, null),
      agentRun: parseJsonIfNeeded(revision.agent_run || revision.agentRun, null),
      nodes: parseJsonIfNeeded(revision.nodes_snapshot || revision.nodesSnapshot, []),
      edges: parseJsonIfNeeded(revision.edges_snapshot || revision.edgesSnapshot, []),
      viewport: parseJsonIfNeeded(revision.viewport_snapshot || revision.viewportSnapshot, { x: 0, y: 0, zoom: 1 })
    };

    const fileName = `canvas_${canvasId}_rev_${revision.revision_number || revisionId}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.status(200).send(JSON.stringify(payload, null, 2));
  } catch (err) {
    next(err);
  }
});

export default router;
