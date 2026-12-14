import { deltaE, maskedMedian, toLab } from './colour';
import type { Regions } from './regions';
import type { Pixels, Point } from './types';

/**
 * Approach B, the gate. A hosted model can drift, so nothing it returns is
 * shown until this says it is still the same person with the same skin tone.
 * Runs on the device, on pixels and (optionally) a second face map taken from
 * the returned image. If it fails, we show nothing and say so kindly.
 */
export const GENERATED_LIMITS = {
  maxMedianLRise: 0.75,
  maxMedianLFall: 3,
  maxMedianChroma: 2,
  /** ITA is the skin tone angle used for guide matching. More than this and the tone moved. */
  maxItaShift: 3,
  maxLandmarkShift: 0.015,
  /** Average colour change outside the face. A faithful edit leaves the background alone. */
  maxOutsideMeanDeltaE: 2.5,
  /** Average colour change inside the face. Subtle means small. */
  maxInsideMeanDeltaE: 5,
  maxInsideP99DeltaE: 14,
} as const;

export interface GeneratedReport {
  ok: boolean;
  failures: string[];
  medianLDelta: number;
  itaShift: number;
  outsideMeanDeltaE: number;
  insideMeanDeltaE: number;
  insideP99DeltaE: number;
  maxLandmarkShift: number | null;
}

/** Bilinear resize, so a model that returns a different size can still be compared. */
export function resizeBilinear(src: Pixels, width: number, height: number): Pixels {
  if (src.width === width && src.height === height) return src;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(src.height - 1, Math.max(0, ((y + 0.5) * src.height) / height - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(src.width - 1, Math.max(0, ((x + 0.5) * src.width) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = sx - x0;
      for (let c = 0; c < 4; c += 1) {
        const top = src.data[(y0 * src.width + x0) * 4 + c] * (1 - fx) + src.data[(y0 * src.width + x1) * 4 + c] * fx;
        const bot = src.data[(y1 * src.width + x0) * 4 + c] * (1 - fx) + src.data[(y1 * src.width + x1) * 4 + c] * fx;
        data[(y * width + x) * 4 + c] = top * (1 - fy) + bot * fy;
      }
    }
  }
  return { width, height, data };
}

export function checkGenerated(
  before: Pixels,
  generated: Pixels,
  regions: Regions,
  beforeLandmarks: Point[],
  afterLandmarks?: Point[],
): GeneratedReport {
  const L = GENERATED_LIMITS;
  const after = resizeBilinear(generated, before.width, before.height);
  const a = toLab(before.data, before.width, before.height);
  const b = toLab(after.data, before.width, before.height);
  const skin = regions.masks.skin;
  const failures: string[] = [];

  const medianLDelta = maskedMedian(b.L, skin) - maskedMedian(a.L, skin);
  const medianChroma = Math.hypot(maskedMedian(b.a, skin) - maskedMedian(a.a, skin), maskedMedian(b.b, skin) - maskedMedian(a.b, skin));
  // ITA of the median skin colour before and after
  const ita = (lab: typeof a) => {
    const Lm = maskedMedian(lab.L, skin);
    const bm = maskedMedian(lab.b, skin);
    return (Math.atan2(Lm - 50, bm) * 180) / Math.PI;
  };
  const itaShift = Math.abs(ita(b) - ita(a));

  const inside: number[] = [];
  let outsideSum = 0;
  let outsideN = 0;
  const { x0, y0, x1, y1 } = regions.faceBox;
  for (let y = 0; y < before.height; y += 1) {
    for (let x = 0; x < before.width; x += 1) {
      const i = y * before.width + x;
      const d = deltaE(a.L[i], a.a[i], a.b[i], b.L[i], b.a[i], b.b[i]);
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) inside.push(d);
      else {
        outsideSum += d;
        outsideN += 1;
      }
    }
  }
  inside.sort((p, q) => p - q);
  const insideMean = inside.reduce((s, v) => s + v, 0) / Math.max(1, inside.length);
  const p99 = inside[Math.floor(inside.length * 0.99)] ?? 0;
  const outsideMean = outsideSum / Math.max(1, outsideN);

  if (medianLDelta > L.maxMedianLRise) failures.push('skin tone got lighter');
  if (medianLDelta < -L.maxMedianLFall) failures.push('skin tone got darker');
  if (medianChroma > L.maxMedianChroma) failures.push('skin colour shifted');
  if (itaShift > L.maxItaShift) failures.push('skin tone angle moved');
  if (outsideMean > L.maxOutsideMeanDeltaE) failures.push('the background or hair changed');
  if (insideMean > L.maxInsideMeanDeltaE) failures.push('the face changed too much');
  if (p99 > L.maxInsideP99DeltaE) failures.push('part of the face changed too much');

  let maxLandmarkShift: number | null = null;
  if (afterLandmarks) {
    maxLandmarkShift = afterLandmarks.length < beforeLandmarks.length ? Infinity : 0;
    if (Number.isFinite(maxLandmarkShift)) {
      for (let i = 0; i < beforeLandmarks.length; i += 1) {
        const dx = (afterLandmarks[i].x - beforeLandmarks[i].x) * before.width;
        const dy = (afterLandmarks[i].y - beforeLandmarks[i].y) * before.height;
        maxLandmarkShift = Math.max(maxLandmarkShift, Math.hypot(dx, dy) / regions.faceWidth);
      }
    }
    if (maxLandmarkShift > L.maxLandmarkShift) failures.push('the face moved or changed shape');
  } else {
    failures.push('no face found in the result');
  }

  return {
    ok: failures.length === 0,
    failures,
    medianLDelta,
    itaShift,
    outsideMeanDeltaE: outsideMean,
    insideMeanDeltaE: insideMean,
    insideP99DeltaE: p99,
    maxLandmarkShift,
  };
}
