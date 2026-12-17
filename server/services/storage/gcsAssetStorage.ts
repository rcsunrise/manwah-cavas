// server/services/storage/gcsAssetStorage.ts
// MANWAH Space Studio｜统一 Google Cloud Storage 资产存储服务实现 V3.0
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Storage } from '@google-cloud/storage';
import { supabaseAdmin } from '../../../src/lib/supabase';
import {
  AssetObjectStorage,
  AssetStorageStatus,
  ObjectMetadata,
  PutObjectInput,
  SignedReadUrlResult,
  SignedUploadInput,
  SignedUploadUrlResult,
  StorageProviderType,
  StoredObject
} from './assetObjectStorage';

const LOCAL_STORAGE_DIR = path.join(process.cwd(), '.data', 'space-storage');
const SEED_STORAGE_DIR = path.join(process.cwd(), 'server', 'data', 'seeds', 'storage');
const SUPABASE_FALLBACK_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'creative-canvas-assets';

/**
 * 识别被旧版 /local-file 兜底逻辑误写入位图后缀（.webp/.png/.jpg）的内部 SVG 占位图（约 7055 字节）
 */
export function isCorruptedFallbackSvgBuffer(buf: Buffer | null | undefined, objectKey: string): boolean {
  if (!buf || buf.length === 0) return false;
  if (objectKey.toLowerCase().endsWith('.svg')) return false;
  if (buf.length > 32768) return false;
  const head = buf.subarray(0, 160).toString('utf-8').trimStart();
  if (head.startsWith('<svg') || head.startsWith('<?xml')) {
    const sample = buf.subarray(0, 4096).toString('utf-8');
    if (
      sample.includes('质检彩棚与实景底图口径') ||
      sample.includes('manwah-spatial-renderer') ||
      sample.includes('高保真自愈守护')
    ) {
      return true;
    }
  }
  return false;
}

export class GcsAssetStorage implements AssetObjectStorage {
  private static instance: GcsAssetStorage;
  private gcsStorage: Storage | null = null;
  private isGcsAvailable: boolean = false;
  /**
   * 本机开发：Supabase 备份网络不通时每次要等十几秒才失败（12-17 local-upload 实测 14.3 秒），
   * 失败后 5 分钟内直接跳过、存本地。生产环境不跳过（云端靠它保证重启不丢图）。
   */
  private supabaseBackupSkipUntil = 0;
  private strictGcsMode: boolean = false;

  private defaultBucket: string = 'manwah-space-generated-prod';
  private sourceBucket: string = 'manwah-space-source-prod';
  private generatedBucket: string = 'manwah-space-generated-prod';
  private exportBucket: string = 'manwah-space-export-prod';

  private authMethod: string = 'none';
  private effectiveStorageIdentity: string | null = null;
  private runtimeMetadataIdentity: string | null = null;
  private initError: string | null = null;

  constructor() {
    this.initConfiguration();
    this.detectRuntimeMetadataIdentity();
  }

  public static getInstance(): GcsAssetStorage {
    if (!GcsAssetStorage.instance) {
      GcsAssetStorage.instance = new GcsAssetStorage();
    }
    return GcsAssetStorage.instance;
  }

  private initConfiguration(): void {
    this.strictGcsMode = process.env.STORAGE_STRICT_GCS === 'true';

    // Bucket 配置解析
    const baseBucket =
      process.env.GCS_GENERATED_BUCKET ||
      process.env.GCS_ASSET_BUCKET ||
      process.env.GCS_VIDEO_BUCKET ||
      'manwah-space-generated-prod';

    this.defaultBucket = baseBucket;
    this.sourceBucket = process.env.GCS_ASSET_BUCKET || baseBucket;
    this.generatedBucket = process.env.GCS_GENERATED_BUCKET || baseBucket;
    this.exportBucket = process.env.GCS_EXPORT_BUCKET || baseBucket;

    const projectId = process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'gen-lang-client-0557963301';

    let storageOptions: any = { projectId };
    let detectedAuth = 'ADC (Application Default Credentials)';

    if (process.env.GCS_CREDENTIALS_JSON) {
      detectedAuth = 'GCS_CREDENTIALS_JSON';
      try {
        const raw = process.env.GCS_CREDENTIALS_JSON.trim();
        const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf-8');
        const parsed = JSON.parse(jsonStr);

        if (!parsed.client_email || !parsed.private_key) {
          throw new Error('GCS_CREDENTIALS_JSON is missing client_email or private_key fields.');
        }

        storageOptions.credentials = {
          client_email: parsed.client_email,
          private_key: parsed.private_key,
          project_id: parsed.project_id || projectId
        };
        this.effectiveStorageIdentity = parsed.client_email;
        this.authMethod = detectedAuth;
      } catch (err: any) {
        console.error('[GcsAssetStorage] Fatal error parsing GCS_CREDENTIALS_JSON:', err.message);
        this.isGcsAvailable = false;
        this.authMethod = 'GCS_CREDENTIALS_JSON (INVALID)';
        this.initError = `Failed to parse GCS_CREDENTIALS_JSON: ${err.message}`;
        return;
      }
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      detectedAuth = `GOOGLE_APPLICATION_CREDENTIALS (${process.env.GOOGLE_APPLICATION_CREDENTIALS})`;
      try {
        const parsed = JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf-8'));
        this.effectiveStorageIdentity = parsed.client_email || 'from-key-file';
      } catch {
        this.effectiveStorageIdentity = 'key-file-unreadable';
      }
      this.authMethod = detectedAuth;
    } else if (process.env.GCS_KEY_FILE) {
      storageOptions.keyFilename = process.env.GCS_KEY_FILE;
      detectedAuth = `GCS_KEY_FILE (${process.env.GCS_KEY_FILE})`;
      try {
        const parsed = JSON.parse(fs.readFileSync(process.env.GCS_KEY_FILE, 'utf-8'));
        this.effectiveStorageIdentity = parsed.client_email || 'from-key-file';
      } catch {
        this.effectiveStorageIdentity = 'key-file-unreadable';
      }
      this.authMethod = detectedAuth;
    } else {
      this.authMethod = detectedAuth;
    }

    try {
      this.gcsStorage = new Storage(storageOptions);
      this.isGcsAvailable = true;
      console.log(`[GcsAssetStorage] Initialized with bucket '${this.defaultBucket}', auth: ${detectedAuth}, strictMode: ${this.strictGcsMode}`);
    } catch (err: any) {
      this.isGcsAvailable = false;
      this.initError = err.message;
      console.warn('[GcsAssetStorage] GCS initialization failed:', err.message);
    }

    if (!fs.existsSync(LOCAL_STORAGE_DIR)) {
      fs.mkdirSync(LOCAL_STORAGE_DIR, { recursive: true });
    }
  }

  private async detectRuntimeMetadataIdentity(): Promise<void> {
    try {
      const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email', {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(1500)
      });
      if (res.ok) {
        this.runtimeMetadataIdentity = (await res.text()).trim();
      }
    } catch {
      // metadata server only exists inside GCP runtime
    }
  }

  private resolveBucketName(bucketType?: 'source' | 'generated' | 'export', customBucketName?: string): string {
    if (customBucketName && customBucketName.trim()) {
      return customBucketName.trim();
    }
    switch (bucketType) {
      case 'source':
        return this.sourceBucket;
      case 'export':
        return this.exportBucket;
      case 'generated':
      default:
        return this.generatedBucket;
    }
  }

  public getStatus(): AssetStorageStatus {
    const effectiveProvider: StorageProviderType = this.isGcsAvailable ? 'gcs' : 'local_fallback';
    return {
      isGcsAvailable: this.isGcsAvailable,
      strictGcsMode: this.strictGcsMode,
      effectiveProvider,
      authMethod: this.authMethod,
      effectiveStorageIdentity: this.effectiveStorageIdentity || this.runtimeMetadataIdentity,
      buckets: {
        source: this.sourceBucket,
        generated: this.generatedBucket,
        export: this.exportBucket
      },
      initError: this.initError
    };
  }

  /**
   * 写入不可变二进制对象到存储
   */
  public async put(input: PutObjectInput): Promise<StoredObject> {
    const {
      bucketType = 'generated',
      customBucketName,
      objectKey,
      buffer,
      contentType = 'image/webp',
      cacheControl = 'public, max-age=31536000, immutable',
      metadata = {}
    } = input;

    if (!objectKey || objectKey.trim() === '') {
      throw new Error('[GcsAssetStorage.put] Invalid objectKey provided');
    }

    const bucketName = this.resolveBucketName(bucketType, customBucketName);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    // 0. 始终同步写入本地热缓存 (保证零延迟直读、规避跨域与 signedUrl 404)
    const sanitizedKey = objectKey.replace(/\\/g, '/');
    const localFilePath = path.join(LOCAL_STORAGE_DIR, sanitizedKey);
    try {
      const parentDir = path.dirname(localFilePath);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
      fs.writeFileSync(localFilePath, buffer);
    } catch (cacheErr: any) {
      console.warn(`[GcsAssetStorage.put] Local cache write warning for ${objectKey}:`, cacheErr.message);
    }

    // 1. 如果可用，优先写入真正的 GCS
    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);

        await file.save(buffer, {
          resumable: false,
          validation: 'crc32c',
          contentType,
          metadata: {
            cacheControl,
            metadata: {
              ...metadata,
              sha256
            }
          }
        });

        const [gcsMeta] = await file.getMetadata();

        return {
          storageProvider: 'gcs',
          bucket: bucketName,
          objectKey,
          bytes: buffer.length,
          sha256,
          crc32c: gcsMeta.crc32c,
          contentType,
          generation: gcsMeta.generation ? String(gcsMeta.generation) : undefined
        };
      } catch (err: any) {
        console.error(`[GcsAssetStorage.put] GCS write error for ${objectKey}:`, err.message);
        if (this.strictGcsMode) {
          throw new Error(`[GcsAssetStorage STRICT] Failed to write asset to GCS: ${err.message}`);
        }
        if (/does not exist|NoSuchBucket|Could not load the default credentials|socket disconnected|ECONNRESET|ETIMEDOUT/i.test(err?.message || '')) {
          this.isGcsAvailable = false;
          this.initError = err.message;
        }
      }
    } else if (this.strictGcsMode) {
      throw new Error(`[GcsAssetStorage STRICT] GCS is not available (${this.initError || 'uninitialized'}), local fallback is strictly prohibited.`);
    }

    // 2. Supabase Storage 云端持久层自动容灾 (当 GCS 写入受阻/无桶权限时，确保 Cloud Run 容器重启后原图绝不丢失)
    const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
    const isProduction = process.env.NODE_ENV === 'production';
    const skipSupabaseBackup = !isProduction && Date.now() < this.supabaseBackupSkipUntil;
    if (!isTestEnv && !skipSupabaseBackup && !isCorruptedFallbackSvgBuffer(buffer, objectKey)) {
      const sbKey = `space-storage/${sanitizedKey.replace(/^\/+/, '')}`;
      const backup = async (): Promise<boolean> => {
        try {
          const { error: sbErr } = await supabaseAdmin.storage
            .from(SUPABASE_FALLBACK_BUCKET)
            .upload(sbKey, buffer, { contentType, cacheControl: '31536000', upsert: true });
          if (!sbErr) return true;
          console.warn(`[GcsAssetStorage.put] Supabase Storage backup warning for ${objectKey}:`, sbErr.message);
          if (/fetch failed|ECONNRESET|ETIMEDOUT|socket|network/i.test(sbErr.message || '')) this.supabaseBackupSkipUntil = Date.now() + 5 * 60_000;
        } catch (sbCatchErr: any) {
          console.warn(`[GcsAssetStorage.put] Supabase Storage backup exception for ${objectKey}:`, sbCatchErr?.message);
          this.supabaseBackupSkipUntil = Date.now() + 5 * 60_000;
        }
        return false;
      };
      if (isProduction) {
        // 云端：等备份写完再返回（多实例 / 容器重启时只能从 Supabase 取回）
        if (await backup()) {
          return {
            storageProvider: 'local_fallback',
            bucket: SUPABASE_FALLBACK_BUCKET,
            objectKey,
            bytes: buffer.length,
            sha256,
            contentType
          };
        }
      } else {
        // 本机：图已写进本地磁盘，先返回给前端，备份在后台慢慢传（12-17 以前每张图要多等十几秒）
        void backup();
      }
    }

    // 3. 受控 Local Fallback (仅当未开启 strict 模式且处于开发环境)
    return {
      storageProvider: 'local_fallback',
      bucket: 'local-disk',
      objectKey,
      bytes: buffer.length,
      sha256,
      contentType
    };
  }

  /**
   * 统一获取对象文件的 Buffer (优先本地热缓存 -> GCS -> Supabase Storage 云端容灾 -> 静态种子)
   */
  public async getBuffer(
    objectKey: string,
    bucketType: 'source' | 'generated' | 'export' = 'generated'
  ): Promise<Buffer | null> {
    const bucketName = this.resolveBucketName(bucketType);
    const sanitizedKey = objectKey.replace(/\\/g, '/');
    const localFilePath = path.join(LOCAL_STORAGE_DIR, sanitizedKey);

    // 1. 本地热缓存直读（自动剔除被旧版兜底逻辑污染的 7055 字节 SVG 占位图）
    if (fs.existsSync(localFilePath)) {
      try {
        const localBuf = fs.readFileSync(localFilePath);
        if (isCorruptedFallbackSvgBuffer(localBuf, objectKey)) {
          try {
            fs.unlinkSync(localFilePath);
          } catch {}
        } else if (localBuf.length > 0) {
          return localBuf;
        }
      } catch (err: any) {
        console.warn(`[GcsAssetStorage.getBuffer] Local read failed for ${localFilePath}:`, err.message);
      }
    }

    // 2. 尝试从 GCS 下载
    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);
        const [exists] = await file.exists();
        if (exists) {
          const [buf] = await file.download();
          if (buf && buf.length > 0 && !isCorruptedFallbackSvgBuffer(buf, objectKey)) {
            try {
              const parentDir = path.dirname(localFilePath);
              if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
              fs.writeFileSync(localFilePath, buf);
            } catch {}
            return buf;
          }
        }
      } catch (err: any) {
        console.warn(`[GcsAssetStorage.getBuffer] GCS download failed for ${objectKey}:`, err.message);
        if (!this.strictGcsMode && /does not exist|NoSuchBucket|Could not load the default credentials|socket disconnected|ECONNRESET|ETIMEDOUT/i.test(err?.message || '')) {
          this.isGcsAvailable = false;
          this.initError = err.message;
        }
      }
    }

    // 3. 尝试从 Supabase Storage 持久层恢复（跨 Cloud Run 容器重启持久化）
    const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
    if (!isTestEnv) {
      try {
        const sbKey = `space-storage/${sanitizedKey.replace(/^\/+/, '')}`;
        const { data: blobData, error: sbErr } = await supabaseAdmin.storage
          .from(SUPABASE_FALLBACK_BUCKET)
          .download(sbKey);
        if (!sbErr && blobData) {
          const buf = Buffer.from(await blobData.arrayBuffer());
          if (buf.length > 0 && !isCorruptedFallbackSvgBuffer(buf, objectKey)) {
            try {
              const parentDir = path.dirname(localFilePath);
              if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
              fs.writeFileSync(localFilePath, buf);
            } catch {}
            return buf;
          }
        }
      } catch (sbCatchErr: any) {
        console.warn(`[GcsAssetStorage.getBuffer] Supabase Storage download failed for ${objectKey}:`, sbCatchErr?.message);
      }
    }

    // 4. 静态内置种子资产
    const seedFilePath = path.join(SEED_STORAGE_DIR, sanitizedKey);
    if (fs.existsSync(seedFilePath)) {
      try {
        return fs.readFileSync(seedFilePath);
      } catch (err: any) {
        console.warn(`[GcsAssetStorage.getBuffer] Seed read failed for ${seedFilePath}:`, err.message);
      }
    }

    return null;
  }

  /**
   * 检查对象元数据
   */
  public async getMetadata(
    objectKey: string,
    bucketType: 'source' | 'generated' | 'export' = 'generated'
  ): Promise<ObjectMetadata> {
    const bucketName = this.resolveBucketName(bucketType);

    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);
        const [exists] = await file.exists();

        if (exists) {
          const [meta] = await file.getMetadata();
          return {
            exists: true,
            size: Number(meta.size) || 0,
            contentType: meta.contentType || 'application/octet-stream',
            updated: meta.updated,
            md5Hash: meta.md5Hash,
            crc32c: meta.crc32c,
            generation: meta.generation ? String(meta.generation) : undefined,
            customMetadata: (meta.metadata as Record<string, string>) || {}
          };
        }
      } catch (err: any) {
        if (this.strictGcsMode) {
          throw err;
        }
      }
    }

    const localFilePath = path.join(LOCAL_STORAGE_DIR, objectKey.replace(/\\/g, '/'));
    if (!fs.existsSync(localFilePath)) {
      return { exists: false, size: 0, contentType: 'application/octet-stream' };
    }

    const stat = fs.statSync(localFilePath);
    return {
      exists: true,
      size: stat.size,
      contentType: 'application/octet-stream',
      updated: stat.mtime.toISOString()
    };
  }

  /**
   * 获取只读签名 URL
   */
  public async getSignedReadUrl(
    objectKey: string,
    ttlSeconds: number = 900,
    bucketType: 'source' | 'generated' | 'export' = 'generated'
  ): Promise<SignedReadUrlResult> {
    const bucketName = this.resolveBucketName(bucketType);

    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);

        const [signedUrl] = await file.getSignedUrl({
          version: 'v4',
          action: 'read',
          expires: Date.now() + ttlSeconds * 1000
        });

        return {
          url: signedUrl,
          expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
          provider: 'gcs'
        };
      } catch (err: any) {
        if (this.strictGcsMode) {
          throw err;
        }
      }
    }

    const fallbackUrl = `/api/space/storage/local-file?key=${encodeURIComponent(objectKey)}`;
    return {
      url: fallbackUrl,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      provider: 'local_fallback'
    };
  }

  /**
   * 获取预签名上传 URL
   */
  public async getSignedUploadUrl(input: SignedUploadInput): Promise<SignedUploadUrlResult> {
    const {
      bucketType = 'generated',
      customBucketName,
      objectKey,
      contentType = 'image/webp',
      ttlSeconds = 900
    } = input;

    const bucketName = this.resolveBucketName(bucketType, customBucketName);

    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);

        const [signedUrl] = await file.getSignedUrl({
          version: 'v4',
          action: 'write',
          contentType,
          expires: Date.now() + ttlSeconds * 1000
        });

        return {
          url: signedUrl,
          objectKey,
          bucket: bucketName,
          expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
          provider: 'gcs'
        };
      } catch (err: any) {
        if (this.strictGcsMode) {
          throw err;
        }
      }
    }

    // Local direct endpoint
    const fallbackUrl = `/api/space/storage/local-upload?key=${encodeURIComponent(objectKey)}`;
    return {
      url: fallbackUrl,
      objectKey,
      bucket: 'local-disk',
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      provider: 'local_fallback'
    };
  }

  /**
   * 检查对象是否存在
   */
  public async exists(
    objectKey: string,
    bucketType: 'source' | 'generated' | 'export' = 'generated'
  ): Promise<boolean> {
    const meta = await this.getMetadata(objectKey, bucketType);
    return meta.exists;
  }

  /**
   * 删除对象
   */
  public async delete(
    objectKey: string,
    bucketType: 'source' | 'generated' | 'export' = 'generated'
  ): Promise<void> {
    const bucketName = this.resolveBucketName(bucketType);
    const sanitizedKey = objectKey.replace(/\\/g, '/');
    const localFilePath = path.join(LOCAL_STORAGE_DIR, sanitizedKey);
    if (fs.existsSync(localFilePath)) {
      try {
        fs.unlinkSync(localFilePath);
      } catch (e) {}
    }

    if (this.isGcsAvailable && this.gcsStorage) {
      try {
        const bucket = this.gcsStorage.bucket(bucketName);
        const file = bucket.file(objectKey);
        await file.delete({ ignoreNotFound: true });
      } catch (err: any) {
        if (this.strictGcsMode) {
          throw err;
        }
      }
    }

    const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
    if (!isTestEnv) {
      try {
        const sbKey = `space-storage/${sanitizedKey.replace(/^\/+/, '')}`;
        await supabaseAdmin.storage.from(SUPABASE_FALLBACK_BUCKET).remove([sbKey]);
      } catch {}
    }
  }

  /**
   * 本地开发文件直通 (供 Express 静态或安全流式中继)
   */
  public getLocalFilePath(objectKey: string): string | null {
    const sanitizedKey = objectKey.replace(/\\/g, '/');
    const localFilePath = path.join(LOCAL_STORAGE_DIR, sanitizedKey);
    if (fs.existsSync(localFilePath)) {
      try {
        const stat = fs.statSync(localFilePath);
        if (stat.size > 0 && stat.size < 32768) {
          const buf = fs.readFileSync(localFilePath);
          if (isCorruptedFallbackSvgBuffer(buf, objectKey)) {
            fs.unlinkSync(localFilePath);
            return null;
          }
        }
        return localFilePath;
      } catch {
        return localFilePath;
      }
    }

    const seedFilePath = path.join(SEED_STORAGE_DIR, sanitizedKey);
    if (fs.existsSync(seedFilePath)) {
      // 顺便回写一份到本地热缓存，加速下次读取
      try {
        const parent = path.dirname(localFilePath);
        if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
        fs.copyFileSync(seedFilePath, localFilePath);
      } catch {}
      return seedFilePath;
    }

    return null;
  }
}
