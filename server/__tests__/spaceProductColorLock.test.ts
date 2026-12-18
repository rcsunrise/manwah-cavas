import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { lockProductColor } from '../services/spaceProductColorLock';

const W = 480, H = 320;
// 伪随机纹理，保证可复现
const noise = (seed: number) => {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
};

/** 中间一块“皮沙发”（纹理 + 底色），四周是背景墙；sofaShift 给沙发加偏色，wallSeed 换背景纹理 */
async function scene(opts: { sofaShift: [number, number, number]; wallSeed: number; wallBase: [number, number, number] }) {
  const buf = Buffer.alloc(W * H * 3);
  const sofaTex = noise(7), wallTex = noise(opts.wallSeed);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const inSofa = x > 120 && x < 360 && y > 110 && y < 270;
      const t = inSofa ? sofaTex() : wallTex();
      const base: [number, number, number] = inSofa ? [110, 62, 48] : opts.wallBase;
      const shift = inSofa ? opts.sofaShift : [0, 0, 0];
      for (let c = 0; c < 3; c++) buf[i + c] = Math.max(0, Math.min(255, Math.round(base[c] + shift[c] + (t - 0.5) * 40)));
    }
  }
  return sharp(buf, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

const pixel = async (img: Buffer, x: number, y: number) => {
  const { data } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * W + x) * 3;
  return [data[i], data[i + 1], data[i + 2]];
};

describe('lockProductColor 换景后产品校色', () => {
  it('把被调黄、去红的产品拉回原图颜色，换过的背景不动', async () => {
    const original = await scene({ sofaShift: [0, 0, 0], wallSeed: 11, wallBase: [90, 90, 95] });
    // 换景结果：沙发结构相同但偏黄去红，背景换成另一种浅色纹理
    const result = await scene({ sofaShift: [-8, 4, -6], wallSeed: 99, wallBase: [205, 190, 165] });
    const lock = await lockProductColor(original, result);
    expect(lock.applied).toBe(true);
    expect(lock.deltaEAfter).toBeLessThan(lock.deltaEBefore * 0.6);
    expect(Math.abs(lock.after.a - lock.original.a)).toBeLessThan(0.5);
    expect(Math.abs(lock.after.b - lock.original.b)).toBeLessThan(0.5);
    // 背景角落保持换景结果
    expect(await pixel(lock.buffer, 10, 10)).toEqual(await pixel(result, 10, 10));
  });

  it('画幅和原图不同（对不齐）时跳过', async () => {
    const original = await scene({ sofaShift: [0, 0, 0], wallSeed: 11, wallBase: [90, 90, 95] });
    const result = await sharp(original).resize(480, 360, { fit: 'fill' }).png().toBuffer();
    const lock = await lockProductColor(original, result);
    expect(lock.applied).toBe(false);
    expect(lock.buffer).toBe(result);
  });
});
