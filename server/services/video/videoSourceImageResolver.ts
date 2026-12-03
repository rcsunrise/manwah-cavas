// server/services/video/videoSourceImageResolver.ts
// 视频底图标准化公网解析器：负责将相对路径、本地asset、base64转换为外部AI模型可秒级读取的公网HTTPS直链

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { GcsAssetStorage } from '../storage/gcsAssetStorage';
import { supabaseAdmin } from '../../../src/lib/supabase';

const SUPABASE_PUBLIC_BUCKET = 'creative-canvas-assets';

const LOCAL_ASSETS_DIR = path.join(process.cwd(), '.data', 'canvas_assets');

// 首帧长边上限：原图常见 4000px+ / 10MB，上游拉取慢且容易超时，2048px 已超过视频输出分辨率
const MAX_FRAME_EDGE = 2048;
// 画幅偏差在该比例内视为一致，不补边
const RATIO_TOLERANCE = 0.03;
const VISION_MAX_EDGE = 768;

function parseRatio(ratio?: string): number | null {
  const match = ratio?.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const value = Number(match[1]) / Number(match[2]);
  return value > 0 ? value : null;
}

export interface FrameBoundsOptions {
  /** 最短边像素下限（如 MiniMax-H3 要求 >= 256px） */
  minEdge?: number;
  /** 宽高比下限 width/height（如 MiniMax-H3 要求 >= 0.4） */
  minAspect?: number;
  /** 宽高比上限 width/height（如 MiniMax-H3 要求 <= 2.5） */
  maxAspect?: number;
  /** 多参考图局部特写不裁黑/白边 */
  skipLetterboxCrop?: boolean;
}

export interface PosterVisionBundle {
  /** 纯净场景主图（海报大图）内联 Data URL，作为视频唯一画面空间与起幅基准 */
  heroVisionDataUrl?: string;
  /** 海报底部细节要求栏（含细节小图与说明文字）高清内联 Data URL，仅供多模态模型分析细节质感与规划切换运镜 */
  detailStripVisionDataUrl?: string;
  /** 是否识别到了合成海报细节栏 */
  isCompositePoster: boolean;
}

export class VideoSourceImageResolver {
  /**
   * 将任何形式的底图（公网URL、相对路径、本地对象key、base64 Data URI）转换为公网可访问的合法HTTPS直链
   */
  public static async resolveToPublicUrl(rawUrlOrData: string): Promise<string> {
    if (!rawUrlOrData || typeof rawUrlOrData !== 'string') {
      throw new Error('INVALID_IMAGE_INPUT: 必须提供有效的图片地址或数据');
    }

    const trimmed = rawUrlOrData.trim();

    // 1. 如果已经是真正的公网 HTTPS/HTTP 链接（非 localhost、非私有 IP、非内部相对路径）
    if (
      (trimmed.startsWith('https://') || trimmed.startsWith('http://')) &&
      !trimmed.includes('localhost') &&
      !trimmed.includes('127.0.0.1') &&
      !trimmed.includes('0.0.0.0') &&
      !trimmed.includes('metadata.google.internal')
    ) {
      return trimmed;
    }

    // 2. 提取图片二进制 Buffer 与 MIME 类型
    const { buffer, mimeType } = await this.extractBufferAndMime(trimmed);
    return this.uploadToPublicUrl(buffer, mimeType, trimmed);
  }

  /**
   * 视频首/尾帧专用：缩到合理尺寸，并按目标画幅补边（原图居中）。
   * 白底棚拍图用边缘底色延展；场景图用边缘拉伸再虚化，不会像裁切那样切掉产品。
   * 任一处理步骤失败都退回原样解析，不阻断提交。
   */
  public static async resolveFrameForRatio(
    rawUrlOrData: string,
    ratio?: string,
    bounds?: FrameBoundsOptions
  ): Promise<string> {
    const explicitRatio = parseRatio(ratio);
    try {
      const { buffer: rawBuffer } = await this.extractBufferAndMime(rawUrlOrData.trim());
      // 若输入是 4/3 产品合成海报（上方 76.5% 场景主图 + 下方 23.5% 细节分栏），先提取上方场景主图大图区，避免整张排版海报进入视频首帧
      const heroExtracted = await this.extractPosterHeroScene(rawBuffer);
      // 原图自带的黑/白边（截图、已加过黑边的图）先裁掉，否则补边会把黑边一起延展出去
      const buffer = bounds?.skipLetterboxCrop ? heroExtracted : await this.cropLetterbox(heroExtracted);
      const image = sharp(buffer, { failOn: 'none' }).rotate();
      const meta = await image.metadata();
      const width = meta.autoOrient?.width || meta.width;
      const height = meta.autoOrient?.height || meta.height;
      if (!width || !height) throw new Error('无法读取图片尺寸');

      const sourceRatio = width / height;
      let targetRatio: number | null = explicitRatio;
      // 未指定固定比例（如 MiniMax-H3 adaptive 随底图）时保留原图比例，仅在超出上游宽高比边界 [minAspect, maxAspect] 时微调补边
      if (targetRatio === null && bounds) {
        if (bounds.minAspect && sourceRatio < bounds.minAspect) {
          targetRatio = Math.min(bounds.maxAspect || 2.5, bounds.minAspect + 0.02);
        } else if (bounds.maxAspect && sourceRatio > bounds.maxAspect) {
          targetRatio = Math.max(bounds.minAspect || 0.4, bounds.maxAspect - 0.05);
        }
      }

      const minEdge = bounds?.minEdge || 0;
      const needsPad = targetRatio !== null && Math.abs(sourceRatio / targetRatio - 1) > RATIO_TOLERANCE;
      const needsShrink = Math.max(width, height) > MAX_FRAME_EDGE;
      const needsUpscale = minEdge > 0 && Math.min(width, height) < minEdge;
      const isPublic = /^https?:\/\//.test(rawUrlOrData) && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(rawUrlOrData);
      const wasCropped = buffer !== rawBuffer;
      if (!needsPad && !needsShrink && !needsUpscale && isPublic && !wasCropped) return rawUrlOrData.trim();

      // 先把原图缩放到长边上限内；若最短边低于模型要求（如 <256px），等比放大至满足最短边
      let scale = Math.min(1, MAX_FRAME_EDGE / Math.max(width, height));
      if (minEdge > 0 && Math.min(width * scale, height * scale) < minEdge) {
        if (needsPad && targetRatio) {
          // 补边后画布短边达到 minEdge 即可，同时确保原图自身短边也不低于 minEdge（若在长边允许范围内）
          scale = Math.min(5760 / Math.max(width, height), Math.max(scale, minEdge / Math.min(width, height)));
        } else {
          scale = Math.min(5760 / Math.max(width, height), minEdge / Math.min(width, height));
        }
      }
      const fgWidth = Math.max(1, Math.round(width * scale));
      const fgHeight = Math.max(1, Math.round(height * scale));
      const foreground = await sharp(buffer, { failOn: 'none' }).rotate().resize(fgWidth, fgHeight).toBuffer();

      let output: Buffer;
      if (needsPad && targetRatio) {
        const canvasWidth = sourceRatio < targetRatio ? Math.round(fgHeight * targetRatio) : fgWidth;
        const canvasHeight = sourceRatio < targetRatio ? fgHeight : Math.round(fgWidth / targetRatio);
        const padX = canvasWidth - fgWidth;
        const padY = canvasHeight - fgHeight;
        const extend = {
          left: Math.floor(padX / 2),
          right: Math.ceil(padX / 2),
          top: Math.floor(padY / 2),
          bottom: Math.ceil(padY / 2)
        };
        // 先压平透明通道（透明处按白底），否则转 JPEG 时透明区域会变成黑色
        const flat = await sharp(foreground).flatten({ background: '#ffffff' }).toBuffer();
        const sideColors = await this.sideEdgeColors(flat, fgWidth, fgHeight, padX > 0);
        if (sideColors) {
          // 棚拍底：两侧各用自己那一边的底色延展（上下或左右底色可以不同），补出来与原图无缝
          const [first, second] = sideColors;
          const canvas = sharp({
            create: { width: canvasWidth, height: canvasHeight, channels: 3, background: first }
          });
          const secondBlock = padX > 0
            ? { input: { create: { width: extend.right, height: canvasHeight, channels: 3 as const, background: second } }, left: canvasWidth - extend.right, top: 0 }
            : { input: { create: { width: canvasWidth, height: extend.bottom, channels: 3 as const, background: second } }, left: 0, top: canvasHeight - extend.bottom };
          output = await canvas
            .composite([...((padX > 0 ? extend.right : extend.bottom) > 0 ? [secondBlock] : []), { input: flat, left: extend.left, top: extend.top }])
            .jpeg({ quality: 92 })
            .toBuffer();
        } else {
          // 场景图：原图放大铺满目标画幅并重度虚化作底，再把清晰原图盖回中间
          // （不用边缘拉伸：当前 sharp 版本不支持 extendWith，会退回黑色补边）
          const background = await sharp(flat)
            .resize(canvasWidth, canvasHeight, { fit: 'cover' })
            .blur(60)
            .modulate({ brightness: 1.05 })
            .toBuffer();
          output = await sharp(background)
            .composite([{ input: flat, left: extend.left, top: extend.top }])
            .jpeg({ quality: 92 })
            .toBuffer();
        }
        console.log(`[VideoSourceImageResolver] Padded frame ${width}x${height} -> ${canvasWidth}x${canvasHeight} for ratio ${ratio}`);
      } else {
        output = await sharp(foreground).jpeg({ quality: 92 }).toBuffer();
      }
      return await this.uploadToPublicUrl(output, 'image/jpeg', rawUrlOrData.trim());
    } catch (err: any) {
      console.warn('[VideoSourceImageResolver] Frame preprocessing failed, using original image:', err?.message || err);
      return this.resolveToPublicUrl(rawUrlOrData);
    }
  }

  /**
   * 给导演多模态模型看的小图：若输入是带底部细节分栏的合成海报，先裁出上方场景主图，再缩到 768px 内联为 data URL
   */
  public static async toVisionDataUrl(rawUrlOrData: string): Promise<string> {
    const { buffer: rawBuffer } = await this.extractBufferAndMime(rawUrlOrData.trim());
    const buffer = await this.extractPosterHeroScene(rawBuffer);
    const small = await sharp(buffer, { failOn: 'none' })
      .rotate()
      .resize(VISION_MAX_EDGE, VISION_MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${small.toString('base64')}`;
  }

  /**
   * 拆解输入的海报/产品图供多模态模型（AI扩写、AI导演）同时读取：
   * 1. heroVisionDataUrl：上方纯净「场景主图（海报大图）」
   * 2. detailStripVisionDataUrl：高清晰度「海报底部细节要求栏」（保留 1536px 宽度，使每格细节特写纹理与说明文字清晰可读）
   */
  public static async extractPosterVisionBundle(
    primaryImageUrl?: string,
    fullPosterImageUrl?: string
  ): Promise<PosterVisionBundle> {
    let heroVisionDataUrl: string | undefined;
    let detailStripVisionDataUrl: string | undefined;
    let isCompositePoster = false;

    const toJpegDataUrl = async (buf: Buffer, maxW: number, maxH: number, quality = 86) => {
      const resized = await sharp(buf, { failOn: 'none' })
        .rotate()
        .resize(maxW, maxH, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer();
      return `data:image/jpeg;base64,${resized.toString('base64')}`;
    };

    if (primaryImageUrl && primaryImageUrl.trim()) {
      try {
        const { buffer } = await this.extractBufferAndMime(primaryImageUrl.trim());
        const split = await this.splitPosterRegions(buffer);
        heroVisionDataUrl = await toJpegDataUrl(split.heroBuffer, 1024, 1024, 86);
        if (split.detailStripBuffer) {
          detailStripVisionDataUrl = await toJpegDataUrl(split.detailStripBuffer, 1536, 512, 88);
          isCompositePoster = true;
        }
      } catch (err: any) {
        console.warn('[VideoSourceImageResolver] Failed to prepare primary vision image:', err?.message || err);
      }
    }

    // 画布海报节点：primaryImageUrl 已经是无字纯净 heroImageUrl，此时从 fullPosterImageUrl 专门切出底栏细节图与说明文字
    if (!detailStripVisionDataUrl && fullPosterImageUrl && fullPosterImageUrl.trim() && fullPosterImageUrl.trim() !== primaryImageUrl?.trim()) {
      try {
        const { buffer: posterBuf } = await this.extractBufferAndMime(fullPosterImageUrl.trim());
        const split = await this.splitPosterRegions(posterBuf);
        if (split.detailStripBuffer) {
          detailStripVisionDataUrl = await toJpegDataUrl(split.detailStripBuffer, 1536, 512, 88);
          isCompositePoster = true;
          if (!heroVisionDataUrl) {
            heroVisionDataUrl = await toJpegDataUrl(split.heroBuffer, 1024, 1024, 86);
          }
        } else {
          // 其他合成版式（如氛围海报 B）：将完整海报作为辅助细节参考图供视觉模型读取细节特写格
          detailStripVisionDataUrl = await toJpegDataUrl(posterBuf, 1280, 1280, 85);
          isCompositePoster = true;
        }
      } catch (err: any) {
        console.warn('[VideoSourceImageResolver] Failed to prepare poster detail strip vision image:', err?.message || err);
      }
    }

    return { heroVisionDataUrl, detailStripVisionDataUrl, isCompositePoster };
  }

  /**
   * 检测并拆解 4/3 产品合成海报：返回上方 76.5% 场景主图（heroBuffer）与下方 23.5% 细节要求栏（detailStripBuffer）。
   * 仅当图片比例为 4:3、y=76.5% 处存在横贯全宽的纯色栏顶边与左右纯色外边距、且底部栏内部有细节小图内容时触发，普通实景图不会误裁。
   */
  public static async splitPosterRegions(
    buffer: Buffer
  ): Promise<{ heroBuffer: Buffer; detailStripBuffer?: Buffer; isCompositePoster: boolean }> {
    try {
      const meta = await sharp(buffer, { failOn: 'none' }).rotate().metadata();
      const W = meta.autoOrient?.width || meta.width || 0;
      const H = meta.autoOrient?.height || meta.height || 0;
      if (W < 600 || H < 450 || Math.abs(W / H - 4 / 3) > 0.03) {
        return { heroBuffer: buffer, isCompositePoster: false };
      }

      const heroH = Math.round(H * 0.765);
      const stripH = H - heroH;
      const topGapH = Math.max(4, Math.round(H * 0.011));
      const sidePadW = Math.max(4, Math.round(W * 0.015));

      const regionStats = async (left: number, top: number, width: number, height: number) => {
        const sub = await sharp(buffer, { failOn: 'none' }).rotate().extract({ left, top, width, height }).toBuffer();
        const { channels } = await sharp(sub).stats();
        return channels.slice(0, 3);
      };

      // 1. 底部细节栏顶部留白带（y: 76.5%H+2px 起）必须横贯全宽为同一纯色底
      const topGap = await regionStats(0, heroH + 2, W, topGapH);
      if (topGap.some(c => c.stdev > 4.5)) return { heroBuffer: buffer, isCompositePoster: false };
      const bgMean = topGap.map(c => c.mean);

      // 2. 底部细节栏左右外侧留白必须与顶部留白带同色且近乎纯色
      const [leftMargin, rightMargin] = await Promise.all([
        regionStats(0, heroH + 2, sidePadW, stripH - 4),
        regionStats(W - sidePadW, heroH + 2, sidePadW, stripH - 4)
      ]);
      if (
        leftMargin.some((c, i) => c.stdev > 4.5 || Math.abs(c.mean - bgMean[i]) > 6) ||
        rightMargin.some((c, i) => c.stdev > 4.5 || Math.abs(c.mean - bgMean[i]) > 6)
      ) {
        return { heroBuffer: buffer, isCompositePoster: false };
      }

      // 3. 底部栏内部必须存在细节图/文字内容，且分界线上方的场景主图与底栏存在明显差异
      const [stripInner, aboveSeam] = await Promise.all([
        regionStats(Math.round(W * 0.05), heroH + Math.round(stripH * 0.18), Math.round(W * 0.9), Math.round(stripH * 0.64)),
        regionStats(Math.round(W * 0.05), Math.max(0, heroH - Math.round(H * 0.04)), Math.round(W * 0.9), Math.round(H * 0.035))
      ]);
      const hasDetailCells = stripInner.some(c => c.stdev > 8);
      const hasSceneSeam = aboveSeam.some((c, i) => Math.abs(c.mean - bgMean[i]) > 6 || c.stdev > 6);
      if (!hasDetailCells || !hasSceneSeam) return { heroBuffer: buffer, isCompositePoster: false };

      console.log(`[VideoSourceImageResolver] Split 4:3 poster into hero (${W}x${heroH}) + detail strip (${W}x${stripH})`);
      const [heroBuffer, detailStripBuffer] = await Promise.all([
        sharp(buffer, { failOn: 'none' }).rotate().extract({ left: 0, top: 0, width: W, height: heroH }).jpeg({ quality: 94 }).toBuffer(),
        sharp(buffer, { failOn: 'none' }).rotate().extract({ left: 0, top: heroH, width: W, height: stripH }).jpeg({ quality: 92 }).toBuffer()
      ]);
      return { heroBuffer, detailStripBuffer, isCompositePoster: true };
    } catch {
      return { heroBuffer: buffer, isCompositePoster: false };
    }
  }

  public static async extractPosterHeroScene(buffer: Buffer): Promise<Buffer> {
    const { heroBuffer } = await this.splitPosterRegions(buffer);
    return heroBuffer;
  }

  /**
   * 检测并裁掉图片四周的纯色条（信箱黑边等）：逐行/逐列看中间 70% 区域是否近乎纯色且接近黑或白，
   * 角落里的水印不影响判断。条宽不足 2% 不处理；裁不出合理画面时返回原图。
   */
  private static async cropLetterbox(buffer: Buffer): Promise<Buffer> {
    try {
      const base = sharp(buffer, { failOn: 'none' }).rotate();
      const meta = await base.metadata();
      const W = meta.autoOrient?.width || meta.width || 0;
      const H = meta.autoOrient?.height || meta.height || 0;
      if (!W || !H) return buffer;
      const SW = 400;
      const SH = Math.max(1, Math.round((H * SW) / W));
      const gray = await sharp(buffer, { failOn: 'none' }).rotate().resize(SW, SH, { fit: 'fill' }).grayscale().raw().toBuffer();
      const isBarLine = (vals: number[]) => {
        const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
        const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length);
        return sd < 6 && (mean < 28 || mean > 245);
      };
      const row = (y: number) => {
        const out: number[] = [];
        for (let x = Math.round(SW * 0.15); x < Math.round(SW * 0.85); x++) out.push(gray[y * SW + x]);
        return out;
      };
      const col = (x: number) => {
        const out: number[] = [];
        for (let y = Math.round(SH * 0.15); y < Math.round(SH * 0.85); y++) out.push(gray[y * SW + x]);
        return out;
      };
      let top = 0;
      while (top < SH / 2 && isBarLine(row(top))) top++;
      let bottom = 0;
      while (bottom < SH / 2 && isBarLine(row(SH - 1 - bottom))) bottom++;
      let left = 0;
      while (left < SW / 2 && isBarLine(col(left))) left++;
      let right = 0;
      while (right < SW / 2 && isBarLine(col(SW - 1 - right))) right++;
      const minBarY = SH * 0.02;
      const minBarX = SW * 0.02;
      top = top >= minBarY ? top : 0;
      bottom = bottom >= minBarY ? bottom : 0;
      left = left >= minBarX ? left : 0;
      right = right >= minBarX ? right : 0;
      if (!top && !bottom && !left && !right) return buffer;
      // 换算回原尺寸，多裁 1% 去掉条带与画面交界的过渡像素
      const k = W / SW;
      const pad = (n: number, len: number) => (n ? Math.min(len, Math.round(n * k + len * 0.01)) : 0);
      const cropLeft = pad(left, W);
      const cropTop = pad(top, H);
      const cropWidth = W - cropLeft - pad(right, W);
      const cropHeight = H - cropTop - pad(bottom, H);
      if (cropWidth < W * 0.3 || cropHeight < H * 0.3) return buffer;
      console.log(`[VideoSourceImageResolver] Cropped letterbox bars ${W}x${H} -> ${cropWidth}x${cropHeight}`);
      return await sharp(buffer, { failOn: 'none' })
        .rotate()
        .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
        .png()
        .toBuffer();
    } catch {
      return buffer;
    }
  }

  /**
   * 要补边的两条边（上下或左右）各自是否近乎纯色（棚拍底）：是则分别返回两侧底色，否则返回 null。
   * 每条边去掉两端各 15% 再取样，避开角落里的水印、logo；容差放宽到渐变棚拍底也能通过。
   */
  private static async sideEdgeColors(
    image: Buffer,
    width: number,
    height: number,
    horizontal: boolean
  ): Promise<[{ r: number; g: number; b: number }, { r: number; g: number; b: number }] | null> {
    const strip = Math.max(4, Math.round((horizontal ? width : height) * 0.01));
    const inset = (len: number) => Math.round(len * 0.15);
    const regions = horizontal
      ? [
          { left: 0, top: inset(height), width: strip, height: height - 2 * inset(height) },
          { left: width - strip, top: inset(height), width: strip, height: height - 2 * inset(height) }
        ]
      : [
          { left: inset(width), top: 0, width: width - 2 * inset(width), height: strip },
          { left: inset(width), top: height - strip, width: width - 2 * inset(width), height: strip }
        ];
    const colors: { r: number; g: number; b: number }[] = [];
    for (const region of regions) {
      const stripBuffer = await sharp(image).extract(region).toBuffer();
      const { channels } = await sharp(stripBuffer).stats();
      if (channels.slice(0, 3).some(c => c.stdev > 24)) return null;
      const [r, g, b] = channels.slice(0, 3).map(c => Math.round(c.mean));
      colors.push({ r, g, b });
    }
    return [colors[0], colors[1]];
  }

  /**
   * 将要补边的两条边（左右或上下）若是近乎纯色（棚拍底），返回该底色；否则返回 null
   */
  private static async uniformEdgeColor(
    image: Buffer,
    width: number,
    height: number,
    horizontal: boolean
  ): Promise<{ r: number; g: number; b: number } | null> {
    const strip = 8;
    const regions = horizontal
      ? [{ left: 0, top: 0, width: strip, height }, { left: width - strip, top: 0, width: strip, height }]
      : [{ left: 0, top: 0, width, height: strip }, { left: 0, top: height - strip, width, height: strip }];
    const means: number[][] = [];
    for (const region of regions) {
      // stats() 统计的是输入图而非处理结果，需先把边缘条带裁出成独立图片
      const stripBuffer = await sharp(image).extract(region).toBuffer();
      const { channels } = await sharp(stripBuffer).stats();
      if (channels.slice(0, 3).some(c => c.stdev > 12)) return null;
      means.push(channels.slice(0, 3).map(c => c.mean));
    }
    const [r, g, b] = [0, 1, 2].map(i => Math.round((means[0][i] + means[1][i]) / 2));
    return { r, g, b };
  }

  private static async uploadToPublicUrl(buffer: Buffer, mimeType: string, original: string): Promise<string> {
    const trimmed = original;
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    const objectKey = `video-sources/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

    // 3. 优先上传 Supabase 公开桶：得到短而干净的公网直链。
    //    GCS V4 签名链接很长且带签名参数，网关兼容接口会以 Invalid URL 拒绝，国内上游也可能拉取不到
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (attempt > 1) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      try {
        const { error } = await supabaseAdmin.storage
          .from(SUPABASE_PUBLIC_BUCKET)
          .upload(objectKey, buffer, { contentType: mimeType, upsert: true });
        if (error) throw error;
        const { data } = supabaseAdmin.storage.from(SUPABASE_PUBLIC_BUCKET).getPublicUrl(objectKey);
        if (data?.publicUrl) {
          console.log(`[VideoSourceImageResolver] Resolved internal image to Supabase public URL: ${objectKey}`);
          return data.publicUrl;
        }
      } catch (err: any) {
        console.warn(`[VideoSourceImageResolver] Supabase upload failed (attempt ${attempt}):`, err?.message || err);
      }
    }

    // 4. 降级：上传 GCS 并生成临时公网只读签名链接 (有效期 4 小时)

    try {
      const gcs = GcsAssetStorage.getInstance();
      await gcs.put({
        objectKey,
        buffer,
        contentType: mimeType,
        bucketType: 'source'
      });

      const signed = await gcs.getSignedReadUrl(objectKey, 14400, 'source'); // 4 hours
      // GCS 写入失败时存储层会退化为本机相对地址，上游无法访问，不能当作公网直链返回
      if (signed?.url && /^https?:\/\//.test(signed.url) && !/localhost|127\.0\.0\.1/.test(signed.url)) {
        console.log(`[VideoSourceImageResolver] Successfully resolved internal image to GCS public URL: ${objectKey}`);
        return signed.url;
      }
    } catch (err: any) {
      console.warn(`[VideoSourceImageResolver] Failed to upload image to GCS:`, err?.message);
    }

    // 5. 降级备选：如果 GCS 暂时不可达，检查是否有已配置的外部域名 (如 Cloud Run APP_URL)
    const publicAppUrl = process.env.APP_URL || process.env.PUBLIC_URL || process.env.VITE_APP_URL;
    if (publicAppUrl && trimmed.startsWith('/')) {
      const fullUrl = `${publicAppUrl.replace(/\/+$/, '')}${trimmed}`;
      console.log(`[VideoSourceImageResolver] Fallback to configured APP_URL: ${fullUrl}`);
      return fullUrl;
    }

    throw new Error('RESOLVE_IMAGE_FAILED: 无法将底图解析为公网可下载的URL，请确认网络连接或重新上传图片');
  }

  /**
   * 内部方法：从相对路径、磁盘、Store 或 Base64 中解析 Buffer 与 Mime
   */
  /** 读取任意形式的图片（公网链接、站内相对路径、本地资源 key、base64）为二进制 */
  public static async loadImageBuffer(input: string): Promise<{ buffer: Buffer; mimeType: string }> {
    return this.extractBufferAndMime(input.trim());
  }

  private static async extractBufferAndMime(
    input: string
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    // 0. 公网图片：直接下载（代理抖动时重试）
    if (/^https?:\/\//.test(input) && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(input)) {
      let lastError: any;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const resp = await fetch(input, { signal: AbortSignal.timeout(30_000) });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return {
            buffer: Buffer.from(await resp.arrayBuffer()),
            mimeType: resp.headers.get('content-type') || 'image/jpeg'
          };
        } catch (err: any) {
          lastError = err;
          if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
      }
      throw new Error(`RESOLVE_IMAGE_FAILED: 公网图片下载失败: ${lastError?.message || lastError}`);
    }

    // A. Base64 Data URI (e.g. data:image/png;base64,xxxx)
    if (input.startsWith('data:image/')) {
      const matches = input.match(/^data:([a-zA-Z0-9-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const mimeType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        return { buffer, mimeType };
      }
    }

    // B. 相对路径 /api/canvases/assets/:objectKey 或纯 objectKey (e.g. asset_1789971200460_lol68m)
    let objectKey = '';
    if (input.includes('/api/canvases/assets/')) {
      const parts = input.split('/api/canvases/assets/');
      objectKey = parts[1]?.split('?')[0] || '';
    } else if (input.startsWith('asset_') || input.startsWith('obj_')) {
      objectKey = input.split('?')[0];
    }

    if (objectKey) {
      // 尝试从本地磁盘 .data/canvas_assets/${objectKey}.json 读取
      try {
        const filePath = path.join(LOCAL_ASSETS_DIR, `${objectKey}.json`);
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && parsed.dataUrl && parsed.dataUrl.startsWith('data:image/')) {
            const matches = parsed.dataUrl.match(/^data:([a-zA-Z0-9-+\/]+);base64,(.+)$/);
            if (matches && matches.length === 3) {
              return {
                buffer: Buffer.from(matches[2], 'base64'),
                mimeType: matches[1] || 'image/png'
              };
            }
          }
        }
      } catch (err: any) {
        console.warn(`[VideoSourceImageResolver] Failed to read asset JSON from disk: ${err.message}`);
      }
    }

    // C. 如果是以 '/' 开头的内部相对路径，向本地服务发起 fetch 读取
    if (input.startsWith('/')) {
      try {
        const localFetchUrl = `http://127.0.0.1:${process.env.PORT || 3000}${input}`;
        const resp = await fetch(localFetchUrl);
        if (resp.ok) {
          const arrayBuf = await resp.arrayBuffer();
          const buffer = Buffer.from(arrayBuf);
          const mimeType = resp.headers.get('content-type') || 'image/png';
          return { buffer, mimeType };
        }
      } catch (fetchErr: any) {
        console.warn(`[VideoSourceImageResolver] Local fetch failed for ${input}: ${fetchErr.message}`);
      }
    }

    throw new Error(`UNSUPPORTED_IMAGE_FORMAT: 不支持的图片输入格式或本地资源已过期: ${input.slice(0, 100)}`);
  }
}
