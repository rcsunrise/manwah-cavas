import sharp, { type Sharp } from 'sharp';

/**
 * “软蒙版”局部重绘：上游没有蒙版通道（TianToken 返回 mask_unsupported）时，
 * 改成普通图像编辑（不带 mask），提示词里写明只改哪块区域，出图后再按蒙版把结果贴回原图——
 * 蒙版以外的像素直接取原图，保证不被改动。
 *
 * 蒙版约定与 OpenAI /v1/images/edits 一致：alpha = 0（透明）是要修改的区域，不透明是保留区域。
 */

export function isMaskUnsupportedError(error: any): boolean {
  const text = `${error?.code || ''} ${error?.message || ''} ${error?.upstreamBody || ''}`;
  if (/mask_unsupported/i.test(text)) return true;
  return /蒙版|mask/i.test(text) && /没有可用|不支持|unsupported|not supported/i.test(text);
}

/** 读出蒙版里“要修改”的像素组成的 0-255 灰度图（白 = 修改），尺寸为 width × height */
async function editMatte(maskBuffer: Buffer, width: number, height: number): Promise<Buffer> {
  const alpha = await sharp(maskBuffer)
    .ensureAlpha()
    .resize(width, height, { fit: 'fill' })
    .extractChannel('alpha')
    .raw()
    .toBuffer();
  const matte = Buffer.alloc(alpha.length);
  for (let i = 0; i < alpha.length; i++) matte[i] = alpha[i] < 128 ? 255 : 0;
  return matte;
}

/** 要修改区域的外接框（占画面的百分比），没有可修改像素时返回 null */
export async function maskEditBounds(maskBuffer: Buffer): Promise<{ left: number; top: number; right: number; bottom: number } | null> {
  const meta = await sharp(maskBuffer).metadata();
  const w = Math.min(meta.width || 0, 512);
  const h = meta.width && meta.height ? Math.max(1, Math.round((meta.height / meta.width) * w)) : 0;
  if (!w || !h) return null;
  const matte = await editMatte(maskBuffer, w, h);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (matte[y * w + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pct = (v: number, total: number) => Math.round((v / total) * 100);
  return { left: pct(minX, w), top: pct(minY, h), right: pct(maxX + 1, w), bottom: pct(maxY + 1, h) };
}

export function softMaskPromptHint(bounds: { left: number; top: number; right: number; bottom: number } | null): string {
  const area = bounds
    ? `画面中从左往右 ${bounds.left}%–${bounds.right}%、从上往下 ${bounds.top}%–${bounds.bottom}% 的区域`
    : '标记区域';
  return `\n\n[局部修改范围（必须遵守）] 只修改${area}，按上面的要求重绘这一块；该区域以外的所有内容（产品、文字、背景、构图、色调、光影）必须与输入原图逐像素保持一致，不要移动、缩放或重新构图。`;
}

/**
 * 把模型输出贴回原图：蒙版内取模型结果，蒙版外取原图，边缘羽化过渡。输出尺寸 = 模型结果尺寸（PNG）。
 */
export async function compositeInsideMask(originalBuffer: Buffer, resultBuffer: Buffer, maskBuffer: Buffer): Promise<Buffer> {
  const meta = await sharp(resultBuffer).metadata();
  const width = meta.width || 0;
  const height = meta.height || 0;
  if (!width || !height) throw new Error('无法读取重绘结果尺寸');

  const toRgb = (buf: Buffer, fit: 'cover' | 'fill') =>
    sharp(buf).removeAlpha().toColourspace('srgb').resize(width, height, { fit, position: 'center' }).raw().toBuffer({ resolveWithObject: true });
  const base = await toRgb(originalBuffer, 'cover');
  const edit = await toRgb(resultBuffer, 'fill');
  const hard = await editMatte(maskBuffer, width, height);
  const sigma = Math.max(2, Math.round(Math.min(width, height) * 0.006));
  // 先外扩一点再羽化：保证蒙版内的新内容完整，过渡落在蒙版边缘外侧
  const singleChannel = (buf: Buffer, op: (s: Sharp) => Sharp) =>
    op(sharp(buf, { raw: { width, height, channels: 1 } })).toColourspace('b-w').extractChannel(0).raw().toBuffer();
  const grown = await singleChannel(hard, s => s.blur(sigma).linear(3, 0));
  const feathered = await singleChannel(grown, s => s.blur(sigma));

  const bc = base.info.channels;
  const ec = edit.info.channels;
  const out = Buffer.alloc(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    const a = feathered[p] / 255;
    for (let c = 0; c < 3; c++) {
      out[p * 3 + c] = Math.round(base.data[p * bc + c] * (1 - a) + edit.data[p * ec + c] * a);
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 1, force: true }).toBuffer();
}
