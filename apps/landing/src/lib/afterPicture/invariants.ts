import { deltaE, maskedMedian, toLab } from './colour';
import type { Regions } from './regions';
import type { InvariantReport, Pixels, Point } from './types';

/**
 * Hard limits an after picture must stay inside. If any is broken the
 * picture is thrown away (see renderAfterPicture), because the whole
 * promise is "still you, same skin tone, nothing lighter or smoother than a
 * habit could do".
 */
export const LIMITS = {
  /** Median skin L may not rise by more than this (Lab L units). It may fall a little. */
  maxMedianLRise: 0.5,
  maxMedianLFall: 3,
  /** The median skin colour's a and b may not move more than this combined. */
  maxMedianChroma: 1.5,
  /** Biggest landmark shift as a share of face width (re-detecting on a near identical image already wobbles about 0.4%). Pixels never move here, so this guards a generative path too. */
  maxLandmarkShift: 0.01,
  /** No single pixel in the face may change more than this (Lab distance). */
  maxPixelDeltaE: 9,
  /** The median under eye pixel must get at least this much lighter, or there is nothing honest to show. */
  minUnderEyeLift: 0.4,
  /** A pixel under the eye that loses more than this much L counts as darker. */
  darkerBy: 1,
  /** At most this share of under eye pixels may be darker. */
  maxUnderEyeDarkerShare: 0.01,
} as const;

/**
 * Compare before and after. `afterLandmarks` is optional: the local renderer
 * never moves a pixel, but the dev page (and any generative path) can re-run
 * the face map on the result and pass it in.
 */
export function checkInvariants(
  before: Pixels,
  after: Pixels,
  regions: Regions,
  beforeLandmarks: Point[],
  afterLandmarks?: Point[],
): InvariantReport {
  const failures: string[] = [];
  const { width: w, height: h } = before;
  const a = toLab(before.data, w, h);
  const b = toLab(after.data, w, h);
  const skin = regions.masks.skin;

  const medianLDelta = maskedMedian(b.L, skin) - maskedMedian(a.L, skin);
  const medianChromaDelta = Math.hypot(
    maskedMedian(b.a, skin) - maskedMedian(a.a, skin),
    maskedMedian(b.b, skin) - maskedMedian(a.b, skin),
  );
  if (medianLDelta > LIMITS.maxMedianLRise) failures.push(`skin tone got lighter (L +${medianLDelta.toFixed(2)})`);
  if (medianLDelta < -LIMITS.maxMedianLFall) failures.push(`skin tone got darker (L ${medianLDelta.toFixed(2)})`);
  if (medianChromaDelta > LIMITS.maxMedianChroma) failures.push(`skin colour shifted (${medianChromaDelta.toFixed(2)})`);

  // The one thing this picture is for: the under eyes must get lighter, never darker
  const under = regions.masks.underEyes;
  const underL = (plane: Float32Array) => maskedMedian(plane, under);
  const underEyeLDelta = underL(b.L) - underL(a.L);
  let underN = 0;
  let underDarker = 0;
  for (let i = 0; i < under.length; i += 1) {
    if (under[i] < 0.5) continue;
    underN += 1;
    if (b.L[i] < a.L[i] - LIMITS.darkerBy) underDarker += 1;
  }
  const underEyeDarkerShare = underN > 0 ? underDarker / underN : 0;
  if (underEyeLDelta < LIMITS.minUnderEyeLift) failures.push(`the under eyes did not get lighter (L ${underEyeLDelta.toFixed(2)})`);
  if (underEyeDarkerShare > LIMITS.maxUnderEyeDarkerShare) failures.push('some of the under eye got darker');

  let maxPixelDeltaE = 0;
  let changedOutsideFace = 0;
  const { x0, y0, x1, y1 } = regions.faceBox;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
      if (inside) {
        const d = deltaE(a.L[i], a.a[i], a.b[i], b.L[i], b.a[i], b.b[i]);
        if (d > maxPixelDeltaE) maxPixelDeltaE = d;
      } else if (
        before.data[i * 4] !== after.data[i * 4] ||
        before.data[i * 4 + 1] !== after.data[i * 4 + 1] ||
        before.data[i * 4 + 2] !== after.data[i * 4 + 2]
      ) {
        changedOutsideFace += 1;
      }
    }
  }
  if (maxPixelDeltaE > LIMITS.maxPixelDeltaE) failures.push(`a pixel changed too much (${maxPixelDeltaE.toFixed(1)})`);
  if (changedOutsideFace > 0) failures.push(`${changedOutsideFace} pixels changed outside the face`);

  let maxLandmarkShift: number | null = null;
  if (afterLandmarks) {
    if (afterLandmarks.length < beforeLandmarks.length) {
      maxLandmarkShift = Infinity;
    } else {
      maxLandmarkShift = 0;
      for (let i = 0; i < beforeLandmarks.length; i += 1) {
        const dx = (afterLandmarks[i].x - beforeLandmarks[i].x) * w;
        const dy = (afterLandmarks[i].y - beforeLandmarks[i].y) * h;
        maxLandmarkShift = Math.max(maxLandmarkShift, Math.hypot(dx, dy) / regions.faceWidth);
      }
    }
    if (maxLandmarkShift > LIMITS.maxLandmarkShift) failures.push('the face moved');
  }

  return {
    ok: failures.length === 0,
    medianLDelta,
    medianChromaDelta,
    maxLandmarkShift,
    underEyeLDelta,
    underEyeDarkerShare,
    maxPixelDeltaE,
    changedOutsideFace,
    failures,
  };
}
