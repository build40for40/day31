import { NOT_MEDICAL_ADVICE_NOTE } from '@day31/voice';
import { deltaE, labToRgb, maskedMedian, rgbToLab, toLab } from './colour';
import { EFFECTS, EFFECT_ORDER, medianLab, type EffectContext } from './effects';
import { checkInvariants, LIMITS } from './invariants';
import { buildRegions, hasFaceMap } from './regions';
import { refusalFor, strengthsFromPlan } from './strength';
import type { AfterResult, Pixels, RenderInput, StrengthPlan } from './types';

/** Per pixel cap, a bit under the invariant's limit so rounding to 8 bits never trips it. */
const PIXEL_CAP = LIMITS.maxPixelDeltaE - 1.5;

/** "about 6 weeks", from the plan's own check-in day. */
export function timeframeWords(days: number): string {
  const weeks = Math.round(days / 7);
  if (weeks <= 1) return 'about a week';
  return `about ${weeks} weeks`;
}

/** The label shown beside every after picture. Checked against the voice guardrails in the tests. */
export function illustrationLabel(days: number): string {
  return `An illustration of what steady use of this plan might look like after ${timeframeWords(days)}. It is not a promise, and everyone's skin is different. ${NOT_MEDICAL_ADVICE_NOTE}`;
}

const REFUSALS = {
  'no-home-steps':
    'We only show a picture for steps you can do at home. Your plan points to a professional for this, so there is no picture, just a good conversation to have.',
  medical:
    'This one is best looked at by a GP or dermatologist, so we do not show a picture for it.',
  'no-face': 'We could not find your face map, so there is no picture this time.',
  'invariant-failed': 'We could not make a picture that helps here, so we are not showing one. Your plan is exactly the same.',
  'nothing-renderable': 'Nothing in this plan is something a picture can show honestly, so there is no picture.',
} as const;

/**
 * The prototype: plan + face map + photo in, an after picture out, or a
 * refusal. Pure TypeScript, no DOM, nothing leaves the device.
 *
 * Refuses (returns no image) when: no concern has a tier 0 to 2 step, every
 * such concern looks medical, there is no face map, or the result breaks an
 * invariant (see invariants.ts).
 */
export function renderAfterPicture(input: RenderInput): AfterResult {
  const { image, landmarks, plan, catalogue } = input;
  const strengths: StrengthPlan = strengthsFromPlan(plan, catalogue, input.concerns ?? plan.concerns);

  const reason = refusalFor(strengths);
  if (reason) return { status: 'refused', reason, strengths, message: REFUSALS[reason] };
  if (!hasFaceMap(landmarks)) {
    return { status: 'refused', reason: 'no-face', strengths, message: REFUSALS['no-face'] };
  }

  const { width, height } = image;
  const regions = buildRegions(landmarks, width, height);
  const src = toLab(image.data, width, height);
  const skinMedian = medianLab(src, regions.masks.skin);
  const cheekMedian = medianLab(src, regions.masks.cheeks);

  const out = { L: Float32Array.from(src.L), a: Float32Array.from(src.a), b: Float32Array.from(src.b) };
  const ctx: EffectContext = { src, out, regions, skinMedian, cheekMedian };
  for (const concern of EFFECT_ORDER) {
    const hit = strengths.render.find((r) => r.concern === concern);
    if (hit) EFFECTS[concern](ctx, hit.strength);
  }

  // The under eyes only ever get lighter: whatever an effect did, never below the original
  const under = regions.masks.underEyes;
  for (let i = 0; i < under.length; i += 1) if (under[i] > 0 && out.L[i] < src.L[i]) out.L[i] = src.L[i];

  // Never lighter overall: take back any rise in the median skin brightness, but not from the under eyes
  const skin = regions.masks.skin;
  const rise = maskedMedian(out.L, skin) - skinMedian.L;
  if (rise > LIMITS.maxMedianLRise * 0.4) {
    const take = rise - LIMITS.maxMedianLRise * 0.4;
    for (let i = 0; i < skin.length; i += 1) out.L[i] -= skin[i] * (1 - under[i]) * take;
  }

  // Write back, touching only pixels inside the face box that actually changed
  const data = new Uint8ClampedArray(image.data);
  const { x0, y0, x1, y1 } = regions.faceBox;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      // However strong the plan, no pixel moves further than the per pixel cap: the change is scaled back, not refused
      const dL = out.L[i] - src.L[i];
      const dA = out.a[i] - src.a[i];
      const dB = out.b[i] - src.b[i];
      const size = Math.hypot(dL, dA, dB);
      if (size > PIXEL_CAP) {
        const k = PIXEL_CAP / size;
        out.L[i] = src.L[i] + dL * k;
        out.a[i] = src.a[i] + dA * k;
        out.b[i] = src.b[i] + dB * k;
      }
      const moved =
        Math.abs(out.L[i] - src.L[i]) + Math.abs(out.a[i] - src.a[i]) + Math.abs(out.b[i] - src.b[i]) > 0.02;
      if (!moved) continue;
      let [r, g, b] = labToRgb(out.L[i], out.a[i], out.b[i]);
      // Colours near the edge of what a screen can show get clipped by the conversion, which can overshoot the cap
      const o = i * 4;
      const real = rgbToLab(Math.round(r), Math.round(g), Math.round(b));
      const e = deltaE(src.L[i], src.a[i], src.b[i], real.L, real.a, real.b);
      if (e > PIXEL_CAP) {
        const k = PIXEL_CAP / e;
        r = image.data[o] + (r - image.data[o]) * k;
        g = image.data[o + 1] + (g - image.data[o + 1]) * k;
        b = image.data[o + 2] + (b - image.data[o + 2]) * k;
      }
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
    }
  }
  const result: Pixels = { width, height, data };
  const invariants = checkInvariants(image, result, regions, landmarks);
  if (!invariants.ok) {
    return { status: 'refused', reason: 'invariant-failed', strengths, message: REFUSALS['invariant-failed'], invariants };
  }
  return { status: 'rendered', image: result, strengths, invariants, label: illustrationLabel(strengths.timeframeDays) };
}
