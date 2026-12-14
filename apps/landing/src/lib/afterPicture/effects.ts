import { blur, maskedMedian, type LabImage } from './colour';
import type { Regions } from './regions';
import type { RenderableConcern } from './types';

/**
 * One gentle adjustment per concern. Every effect works in CIELAB, writes
 * into the "out" planes, and follows the same rules:
 *
 *  - It only ever moves a pixel TOWARDS the person's own skin (their cheek
 *    or median colour), never towards a lighter or paler shade, and never
 *    past it. No effect brightens the overall skin tone.
 *  - Texture is left alone wherever we can: pores and the finest detail stay.
 *  - Strength `s` is 0 to 0.85 and comes from the plan, see strength.ts.
 */
export interface EffectContext {
  src: LabImage;
  out: { L: Float32Array; a: Float32Array; b: Float32Array };
  regions: Regions;
  /** Median Lab of the skin mask in the original photo. */
  skinMedian: { L: number; a: number; b: number };
  /** Median Lab of the cheeks in the original photo (the reference for the under eyes). */
  cheekMedian: { L: number; a: number; b: number };
}

export function medianLab(src: LabImage, mask: Float32Array) {
  return { L: maskedMedian(src.L, mask), a: maskedMedian(src.a, mask), b: maskedMedian(src.b, mask) };
}

/** Most the under eye can brighten, in Lab L units, at full strength. */
const MAX_LIFT = 7;

/** dark-circles: lift only pixels darker than the cheek just below, towards the cheek, never past it. */
function darkCircles({ src, out, regions, cheekMedian }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = regions.masks.underEyes;
  const k = Math.min(0.65, 0.75 * s);
  const smooth = blur(src.L, w, h, fw * 0.02);
  const smoothA = blur(src.a, w, h, fw * 0.02);
  const smoothB = blur(src.b, w, h, fw * 0.02);
  for (let i = 0; i < m.length; i += 1) {
    if (m[i] <= 0) continue;
    const gap = cheekMedian.L - smooth[i];
    if (gap <= 0) continue; // already as light as the cheek: leave it
    // Pixels far darker than their neighbours are detail (lashes, liner, a mole), not shadow: leave them be
    const detail = Math.max(0, smooth[i] - src.L[i]);
    const keep = 1 - Math.min(1, Math.max(0, (detail - 3) / 6));
    // Never more than a few L units, so a habit can not pretend to be a procedure
    const lift = Math.min(k * gap, MAX_LIFT * s, Math.max(0, cheekMedian.L - src.L[i])) * keep;
    out.L[i] += m[i] * lift;
    // Blue or purple cast moves toward the cheek's own colour, in proportion to how dark it is
    const share = Math.min(1, gap / 12) * keep;
    out.a[i] += m[i] * k * share * (cheekMedian.a - smoothA[i]);
    out.b[i] += m[i] * k * share * (cheekMedian.b - smoothB[i]);
  }
}

export const EFFECTS: Record<RenderableConcern, (ctx: EffectContext, strength: number) => void> = {
  'dark-circles': darkCircles,
};

export const EFFECT_ORDER: readonly RenderableConcern[] = ['dark-circles'];
