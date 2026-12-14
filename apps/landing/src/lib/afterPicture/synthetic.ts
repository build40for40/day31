import { labToRgb, toLab } from './colour';
import { blur } from './colour';
import type { Regions } from './regions';
import type { Pixels } from './types';

/**
 * Dev and test only. Paints a clearly artificial version of the things the
 * effects look for (shadowed under eyes, red blotches on the cheeks, darker
 * patches) onto a COPY of a generated or stock image, so we can see whether
 * an effect does anything visible. Never used on a real person's photo.
 */
export function addSyntheticConcerns(image: Pixels, regions: Regions): Pixels {
  const { width: w, height: h, faceWidth: fw } = regions;
  const lab = toLab(image.data, w, h);
  const under = regions.masks.underEyes;
  const cheeks = regions.masks.cheeks;
  // A few soft blobs on the cheeks and forehead from a fixed pattern, so tests are repeatable
  const blobs = new Float32Array(w * h);
  const spots: [number, number][] = [
    [0.3, 0.55],
    [0.7, 0.5],
    [0.42, 0.62],
    [0.6, 0.66],
    [0.5, 0.3],
  ];
  const { x0, y0, x1, y1 } = regions.faceBox;
  for (const [fx, fy] of spots) {
    const cx = x0 + fx * (x1 - x0);
    const cy = y0 + fy * (y1 - y0);
    const r = fw * 0.04;
    for (let y = Math.max(0, Math.floor(cy - r * 2)); y < Math.min(h, cy + r * 2); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - r * 2)); x < Math.min(w, cx + r * 2); x += 1) {
        const d = Math.hypot(x - cx, y - cy) / r;
        blobs[y * w + x] = Math.max(blobs[y * w + x], Math.exp(-d * d));
      }
    }
  }
  const soft = blur(blobs, w, h, fw * 0.004);
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < w * h; i += 1) {
    const u = under[i];
    const bl = soft[i] * Math.max(cheeks[i], regions.masks.forehead[i]);
    if (u <= 0.01 && bl <= 0.01) continue;
    const L = lab.L[i] - 11 * u - 5 * bl;
    const a = lab.a[i] + 3 * u + 9 * bl;
    const b = lab.b[i] - 3 * u;
    const [r, g, bb] = labToRgb(L, a, b);
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = bb;
  }
  return { width: w, height: h, data };
}
