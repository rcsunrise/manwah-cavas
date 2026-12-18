// server/services/spaceProductColorLock.ts
// 换景后产品色彩锁定：换景模型会把家具按新背景“调色”（皮色变暖/变艳/变暗），以实拍原图为准拉回来。
// 做法：换景结果与原图逐像素对齐（同画幅），用局部归一化互相关找出结构没变的区域（家具、地毯、摆件；
// 换过材质的墙面、地面、窗景结构不同会被排除），在这片区域里统计 Lab 均值 / 标准差，
// 求出“结果 → 原图”的逐通道线性变换，只在这片区域（羽化）里套用，背景保持换景结果不动。
import sharp from 'sharp';

export interface ColorStats {
  /** 亮度 L*（0–100） */
  L: number;
  /** 冷暖：b* 越大越黄越暖 */
  b: number;
  /** 红绿：a* 越大越红 */
  a: number;
  /** 饱和度：色度 C* = √(a²+b²) */
  C: number;
}

export interface ColorLockResult {
  buffer: Buffer;
  applied: boolean;
  /** 被认作产品（结构未变）的像素占比 */
  coverage: number;
  original: ColorStats;
  before: ColorStats;
  after: ColorStats;
  /** 校色前后与原图的平均色差 ΔE76（只算产品区） */
  deltaEBefore: number;
  deltaEAfter: number;
  reason?: string;
}

const ANALYSIS_EDGE = 640;
const WINDOW_RADIUS = 6;
const NCC_MIN = 0.6;
/** 模糊后色差上限：产品被调色一般 ΔE 5–10，换过材质的背景通常 > 20 */
const COLOR_DIFF_MAX = 16;
const SIGMA_MIN = 2.5;
const MIN_COVERAGE = 0.04;

// ---------- sRGB <-> Lab（D65） ----------
const srgbToLinear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
const linearToSrgb = (c: number) => {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
};
const LIN = new Float64Array(256).map((_, i) => srgbToLinear(i));
const fLab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));
const XN = 0.95047, ZN = 1.08883;

function rgbToLab(r: number, g: number, b: number, out: Float64Array, o: number) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN;
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN;
  const fx = fLab(x), fy = fLab(y), fz = fLab(z);
  out[o] = 116 * fy - 16;
  out[o + 1] = 500 * (fx - fy);
  out[o + 2] = 200 * (fy - fz);
}

function labToRgb(L: number, a: number, bb: number, out: Buffer, o: number) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
  const x = fInv(fx) * XN, y = fInv(fy), z = fInv(fz) * ZN;
  out[o] = linearToSrgb(3.2404542 * x - 1.5371385 * y - 0.4985314 * z);
  out[o + 1] = linearToSrgb(-0.969266 * x + 1.8760108 * y + 0.041556 * z);
  out[o + 2] = linearToSrgb(0.0556434 * x - 0.2040259 * y + 1.0572252 * z);
}

async function rawRgb(input: Buffer, width: number, height: number) {
  const { data } = await sharp(input).removeAlpha().resize(width, height, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return data;
}

function toLab(rgb: Buffer, n: number) {
  const lab = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) rgbToLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], lab, i * 3);
  return lab;
}

/** 积分图盒式均值，半径 r */
function boxMean(src: Float64Array, w: number, h: number, r: number) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      out[y * w + x] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

function morph(mask: Uint8Array, w: number, h: number, r: number, dilate: boolean) {
  const f = new Float64Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = mask[i];
  const m = boxMean(f, w, h, r);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = dilate ? (m[i] > 0 ? 1 : 0) : (m[i] >= 0.999 ? 1 : 0);
  return out;
}

function statsOf(lab: Float64Array, mask: Uint8Array): ColorStats & { sL: number; sa: number; sb: number; n: number } {
  let n = 0, L = 0, a = 0, b = 0, C = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    n++; L += lab[i * 3]; a += lab[i * 3 + 1]; b += lab[i * 3 + 2];
    C += Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]);
  }
  L /= n; a /= n; b /= n; C /= n;
  let sL = 0, sa = 0, sb = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    sL += (lab[i * 3] - L) ** 2; sa += (lab[i * 3 + 1] - a) ** 2; sb += (lab[i * 3 + 2] - b) ** 2;
  }
  return { L, a, b, C, sL: Math.sqrt(sL / n), sa: Math.sqrt(sa / n), sb: Math.sqrt(sb / n), n };
}

const round = (s: ColorStats): ColorStats => ({
  L: +s.L.toFixed(1), a: +s.a.toFixed(1), b: +s.b.toFixed(1), C: +s.C.toFixed(1)
});

/**
 * 找出原图和结果里结构一致的区域（产品区），0/1 掩码，分析分辨率 w×h。
 * 两边局部都有纹理且归一化互相关高 → 结构没变；再闭运算把皮面平坦处补满。
 */
function blurLab(lab: Float64Array, w: number, h: number, r: number) {
  const n = w * h, out = new Float64Array(n * 3), ch = new Float64Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) ch[i] = lab[i * 3 + c];
    const m = boxMean(boxMean(ch, w, h, r), w, h, r);
    for (let i = 0; i < n; i++) out[i * 3 + c] = m[i];
  }
  return out;
}

function structureMask(labO: Float64Array, labR: Float64Array, w: number, h: number) {
  const n = w * h;
  const bO = blurLab(labO, w, h, 2), bR = blurLab(labR, w, h, 2);
  const o = new Float64Array(n), r = new Float64Array(n);
  for (let i = 0; i < n; i++) { o[i] = labO[i * 3]; r[i] = labR[i * 3]; }
  const oo = new Float64Array(n), rr = new Float64Array(n), or = new Float64Array(n);
  for (let i = 0; i < n; i++) { oo[i] = o[i] * o[i]; rr[i] = r[i] * r[i]; or[i] = o[i] * r[i]; }
  const R = WINDOW_RADIUS;
  const mo = boxMean(o, w, h, R), mr = boxMean(r, w, h, R);
  const moo = boxMean(oo, w, h, R), mrr = boxMean(rr, w, h, R), mor = boxMean(or, w, h, R);
  let mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const vo = Math.max(0, moo[i] - mo[i] * mo[i]), vr = Math.max(0, mrr[i] - mr[i] * mr[i]);
    const so = Math.sqrt(vo), sr = Math.sqrt(vr);
    if (so < SIGMA_MIN || sr < SIGMA_MIN) continue;
    const ncc = (mor[i] - mo[i] * mr[i]) / (so * sr);
    const de = Math.hypot(bO[i * 3] - bR[i * 3], bO[i * 3 + 1] - bR[i * 3 + 1], bO[i * 3 + 2] - bR[i * 3 + 2]);
    if (ncc >= NCC_MIN && de <= COLOR_DIFF_MAX) mask[i] = 1;
  }
  // 去零星噪点，再闭运算补满皮面、坐垫这类平坦处
  mask = morph(morph(mask, w, h, 1, false), w, h, 1, true);
  mask = morph(morph(mask, w, h, 4, true), w, h, 4, false);
  return mask;
}

function meanDeltaE(labA: Float64Array, labB: Float64Array, mask: Uint8Array) {
  let s = 0, n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    s += Math.hypot(labA[i * 3] - labB[i * 3], labA[i * 3 + 1] - labB[i * 3 + 1], labA[i * 3 + 2] - labB[i * 3 + 2]);
    n++;
  }
  return n ? s / n : 0;
}

/** 校色后的掩码图（白 = 认作产品），便于排查 */
export async function debugMask(original: Buffer, result: Buffer): Promise<Buffer> {
  const meta = await sharp(result).metadata();
  const scale = ANALYSIS_EDGE / Math.max(meta.width!, meta.height!);
  const w = Math.round(meta.width! * scale), h = Math.round(meta.height! * scale);
  const labO = toLab(await rawRgb(original, w, h), w * h);
  const labR = toLab(await rawRgb(result, w, h), w * h);
  const mask = structureMask(labO, labR, w, h);
  const out = Buffer.alloc(w * h);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] * 255;
  return sharp(out, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
}

export async function lockProductColor(original: Buffer, result: Buffer): Promise<ColorLockResult> {
  const meta = await sharp(result).metadata();
  const om = await sharp(original).metadata();
  const W = meta.width!, H = meta.height!;
  const empty: ColorStats = { L: 0, a: 0, b: 0, C: 0 };
  const ratioDiff = Math.abs(W / H - om.width! / om.height!);
  if (ratioDiff > 0.03) {
    return { buffer: result, applied: false, coverage: 0, original: empty, before: empty, after: empty, deltaEBefore: 0, deltaEAfter: 0, reason: '画幅与原图不同，无法逐像素对齐' };
  }

  const scale = ANALYSIS_EDGE / Math.max(W, H);
  const w = Math.round(W * scale), h = Math.round(H * scale);
  const labO = toLab(await rawRgb(original, w, h), w * h);
  const labR = toLab(await rawRgb(result, w, h), w * h);
  const mask = structureMask(labO, labR, w, h);
  const so = statsOf(labO, mask), sr = statsOf(labR, mask);
  const coverage = so.n / (w * h);
  if (coverage < MIN_COVERAGE) {
    return { buffer: result, applied: false, coverage, original: round(so), before: round(sr), after: round(sr), deltaEBefore: 0, deltaEAfter: 0, reason: '认出的产品区太小' };
  }

  // 逐通道线性变换：结果 → 原图。缩放限制在 0.8–1.25，避免掩码误差把对比拉崩
  const clampK = (k: number) => Math.min(1.25, Math.max(0.8, k));
  const kL = clampK(so.sL / Math.max(1e-3, sr.sL));
  const ka = clampK(so.sa / Math.max(1e-3, sr.sa));
  const kb = clampK(so.sb / Math.max(1e-3, sr.sb));
  const map = (L: number, a: number, b: number): [number, number, number] => [
    so.L + (L - sr.L) * kL,
    so.a + (a - sr.a) * ka,
    so.b + (b - sr.b) * kb
  ];

  // 分析分辨率下估算校色后的效果
  const labAfter = new Float64Array(labR.length);
  for (let i = 0; i < mask.length; i++) {
    const [L, a, b] = mask[i] ? map(labR[i * 3], labR[i * 3 + 1], labR[i * 3 + 2]) : [labR[i * 3], labR[i * 3 + 1], labR[i * 3 + 2]];
    labAfter[i * 3] = L; labAfter[i * 3 + 1] = a; labAfter[i * 3 + 2] = b;
  }
  // 色差按模糊后的颜色算：只比颜色，不受几像素错位和纹理影响
  const bO = blurLab(labO, w, h, 3);
  const deltaEBefore = meanDeltaE(bO, blurLab(labR, w, h, 3), mask);
  const deltaEAfter = meanDeltaE(bO, blurLab(labAfter, w, h, 3), mask);
  const sa = statsOf(labAfter, mask);

  // 全分辨率套用：掩码放大并羽化
  const maskImg = Buffer.alloc(w * h);
  for (let i = 0; i < maskImg.length; i++) maskImg[i] = mask[i] * 255;
  const alpha = await sharp(maskImg, { raw: { width: w, height: h, channels: 1 } })
    .resize(W, H, { fit: 'fill' })
    .blur(Math.max(2, W / 400))
    .raw()
    .toBuffer();
  const rgb = await sharp(result).removeAlpha().raw().toBuffer();
  const out = Buffer.alloc(W * H * 3);
  const lab = new Float64Array(3);
  const fixed = Buffer.alloc(3);
  for (let i = 0; i < W * H; i++) {
    const t = alpha[i] / 255;
    const o = i * 3;
    if (t < 0.01) { out[o] = rgb[o]; out[o + 1] = rgb[o + 1]; out[o + 2] = rgb[o + 2]; continue; }
    rgbToLab(rgb[o], rgb[o + 1], rgb[o + 2], lab, 0);
    const [L, a, b] = map(lab[0], lab[1], lab[2]);
    labToRgb(Math.max(0, Math.min(100, L)), a, b, fixed, 0);
    out[o] = Math.round(rgb[o] + (fixed[0] - rgb[o]) * t);
    out[o + 1] = Math.round(rgb[o + 1] + (fixed[1] - rgb[o + 1]) * t);
    out[o + 2] = Math.round(rgb[o + 2] + (fixed[2] - rgb[o + 2]) * t);
  }
  const buffer = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  return {
    buffer, applied: true, coverage: +coverage.toFixed(3),
    original: round(so), before: round(sr), after: round(sa),
    deltaEBefore: +deltaEBefore.toFixed(2), deltaEAfter: +deltaEAfter.toFixed(2)
  };
}
