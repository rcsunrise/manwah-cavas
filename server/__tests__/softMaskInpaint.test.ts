import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { compositeInsideMask, isMaskUnsupportedError, maskEditBounds } from '../ai/softMaskInpaint';

const solid = (w: number, h: number, rgb: [number, number, number]) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();

// 蒙版：不透明黑底，(x0,y0)-(x1,y1) 透明 = 要修改
async function mask(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    px[i + 3] = x >= x0 && x < x1 && y >= y0 && y < y1 ? 0 : 255;
  }
  return sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

describe('softMaskInpaint', () => {
  it('识别上游蒙版通道不可用的报错', () => {
    expect(isMaskUnsupportedError({ message: '当前没有可用的局部重绘（蒙版）通道，请去掉蒙版后重试或联系管理员' })).toBe(true);
    expect(isMaskUnsupportedError({ message: 'x', code: 'mask_unsupported' })).toBe(true);
    expect(isMaskUnsupportedError({ message: '上游超时' })).toBe(false);
  });

  it('算出要修改区域的百分比范围', async () => {
    expect(await maskEditBounds(await mask(200, 100, 50, 25, 100, 75))).toEqual({ left: 25, top: 25, right: 50, bottom: 75 });
  });

  it('蒙版外保持原图，蒙版内取模型结果（结果尺寸不同也按比例对齐）', async () => {
    const original = await solid(400, 300, [200, 0, 0]);
    const result = await solid(800, 600, [0, 0, 200]);
    const m = await mask(400, 300, 150, 100, 250, 200);
    const out = await compositeInsideMask(original, result, m);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([800, 600]);
    const at = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3));
    expect(at(20, 20)).toEqual([200, 0, 0]);      // 蒙版外：原图
    expect(at(780, 580)).toEqual([200, 0, 0]);
    expect(at(400, 300)).toEqual([0, 0, 200]);    // 蒙版中心：重绘结果
  });
});
