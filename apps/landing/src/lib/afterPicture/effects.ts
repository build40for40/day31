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

const max2 = (a: Float32Array, b: Float32Array) => {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 1) o[i] = Math.max(a[i], b[i]);
  return o;
};

export function medianLab(src: LabImage, mask: Float32Array) {
  return { L: maskedMedian(src.L, mask), a: maskedMedian(src.a, mask), b: maskedMedian(src.b, mask) };
}

/** fine-lines: soften the mid frequency band (where lines live) on forehead, under eyes and smile lines. Capped low. */
function fineLines({ src, out, regions }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = max2(regions.masks.underEyes, max2(regions.masks.nasolabial, regions.masks.forehead));
  const amount = Math.min(0.35, 0.4 * s);
  const fine = blur(src.L, w, h, fw * 0.004);
  const coarse = blur(src.L, w, h, fw * 0.02);
  for (let i = 0; i < m.length; i += 1) out.L[i] -= m[i] * amount * (fine[i] - coarse[i]);
}

/** uneven-tone: pull blotches (not lighting) back toward the surrounding skin. Dark patches rise, they never overshoot. */
function unevenTone({ src, out, regions }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = regions.masks.skin;
  const k = Math.min(0.6, 0.7 * s);
  const bandOf = (plane: Float32Array) => {
    const mid = blur(plane, w, h, fw * 0.025);
    const wide = blur(plane, w, h, fw * 0.15);
    return mid.map((v, i) => v - wide[i]);
  };
  const bL = bandOf(src.L);
  const bA = bandOf(src.a);
  const bB = bandOf(src.b);
  for (let i = 0; i < m.length; i += 1) {
    out.a[i] -= m[i] * k * bA[i];
    out.b[i] -= m[i] * k * bB[i];
    // Only dark patches move, and by at most the size of the patch
    if (bL[i] < 0) out.L[i] += m[i] * k * -bL[i];
  }
}

/** breakouts: calm redness (the a channel) where it sticks out of the surrounding skin. Texture and bumps stay. */
function breakouts({ src, out, regions }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = regions.masks.skin;
  const k = Math.min(0.7, 0.8 * s);
  const near = blur(src.a, w, h, fw * 0.012);
  const wide = blur(src.a, w, h, fw * 0.12);
  for (let i = 0; i < m.length; i += 1) {
    const excess = Math.max(0, near[i] - wide[i] - 1);
    out.a[i] -= m[i] * k * excess;
  }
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

/** dry-skin: a touch less fine flaking texture, a soft sheen on what is already the brightest. Median brightness untouched. */
function drySkin({ src, out, regions, skinMedian }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = max2(regions.masks.cheeks, regions.masks.forehead);
  const soften = Math.min(0.2, 0.22 * s);
  const fine = blur(src.L, w, h, fw * 0.004);
  const raised = src.L.map((v) => Math.max(0, v - skinMedian.L - 1));
  const sheen = blur(raised, w, h, fw * 0.01);
  for (let i = 0; i < m.length; i += 1) {
    out.L[i] -= m[i] * soften * (src.L[i] - fine[i]);
    out.L[i] += m[i] * 0.12 * s * sheen[i];
  }
}

/** dull-skin: more life without more light. Chroma opens up around the person's own colour, with a little local contrast. */
function dullSkin({ src, out, regions, skinMedian }: EffectContext, s: number) {
  const { width: w, height: h, faceWidth: fw } = regions;
  const m = regions.masks.skin;
  const chroma = 0.08 * s;
  const clarity = 0.2 * s;
  const wide = blur(src.L, w, h, fw * 0.08);
  for (let i = 0; i < m.length; i += 1) {
    out.a[i] += m[i] * chroma * (src.a[i] - 0.5 * skinMedian.a);
    out.b[i] += m[i] * chroma * (src.b[i] - 0.5 * skinMedian.b);
    out.L[i] += m[i] * clarity * (src.L[i] - wide[i]);
  }
}

export const EFFECTS: Record<RenderableConcern, (ctx: EffectContext, strength: number) => void> = {
  'fine-lines': fineLines,
  'uneven-tone': unevenTone,
  breakouts,
  'dark-circles': darkCircles,
  'dry-skin': drySkin,
  'dull-skin': dullSkin,
};

/** Order matters a little: structure first, colour next, glow last. */
export const EFFECT_ORDER: readonly RenderableConcern[] = [
  'fine-lines',
  'uneven-tone',
  'breakouts',
  'dark-circles',
  'dry-skin',
  'dull-skin',
];
