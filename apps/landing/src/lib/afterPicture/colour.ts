import { rgbToLab } from '../vision/skinTone';

export { rgbToLab };

/** CIELAB (D65) to sRGB 0 to 255, clamped. */
export function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * 0.95047;
  const Y = inv(fy);
  const Z = inv(fz) * 1.08883;
  const R = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const G = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const B = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  const gam = (c: number) => {
    const v = Math.min(1, Math.max(0, c));
    return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  };
  return [gam(R), gam(G), gam(B)];
}

export interface LabImage {
  width: number;
  height: number;
  L: Float32Array;
  a: Float32Array;
  b: Float32Array;
}

export function toLab(data: Uint8ClampedArray, width: number, height: number): LabImage {
  const n = width * height;
  const L = new Float32Array(n);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  // Lookup for the sRGB curve keeps this quick on big photos
  for (let i = 0; i < n; i += 1) {
    const lab = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    L[i] = lab.L;
    a[i] = lab.a;
    b[i] = lab.b;
  }
  return { width, height, L, a, b };
}

export function deltaE(L1: number, a1: number, b1: number, L2: number, a2: number, b2: number): number {
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2);
}

/** Median of the values where mask is above the threshold. */
export function maskedMedian(values: Float32Array, mask: Float32Array, threshold = 0.5): number {
  const picked: number[] = [];
  for (let i = 0; i < values.length; i += 1) if (mask[i] >= threshold) picked.push(values[i]);
  if (!picked.length) return 0;
  picked.sort((x, y) => x - y);
  const mid = picked.length >> 1;
  return picked.length % 2 ? picked[mid] : (picked[mid - 1] + picked[mid]) / 2;
}

/** Separable box blur, three passes, which is close to a gaussian. Edges clamp. */
export function blur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius / 1.7));
  let a: Float32Array = src;
  for (let pass = 0; pass < 3; pass += 1) {
    a = boxBlurPass(a, width, height, r, true);
    a = boxBlurPass(a, width, height, r, false);
  }
  return a === src ? Float32Array.from(src) : a;
}

function boxBlurPass(src: Float32Array, w: number, h: number, r: number, horizontal: boolean): Float32Array {
  const out = new Float32Array(src.length);
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const stride = horizontal ? 1 : w;
  const lineStride = horizontal ? w : 1;
  const norm = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line += 1) {
    const base = line * lineStride;
    let sum = 0;
    for (let k = -r; k <= r; k += 1) sum += src[base + Math.min(len - 1, Math.max(0, k)) * stride];
    for (let i = 0; i < len; i += 1) {
      out[base + i * stride] = sum * norm;
      const add = Math.min(len - 1, i + r + 1);
      const sub = Math.max(0, i - r);
      sum += src[base + add * stride] - src[base + sub * stride];
    }
  }
  return out;
}
