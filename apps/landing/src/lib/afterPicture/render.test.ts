import { describe, expect, it } from 'vitest';
import { checkGuardrails } from '@day31/voice';
import type { Tier } from '@day31/journey';
import { labToRgb, maskedMedian, toLab } from './colour';
import { LIMITS, checkInvariants } from './invariants';
import { buildRegions } from './regions';
import { illustrationLabel, renderAfterPicture, timeframeWords } from './render';
import { addSyntheticConcerns } from './synthetic';
import { CATALOGUE, PORTRAIT_LANDMARKS, SKIN_TONES, TEST_H, TEST_W, planFor, syntheticPortrait } from './testing';
import type { AfterResult, Pixels } from './types';

const regions = buildRegions(PORTRAIT_LANDMARKS, TEST_W, TEST_H);
const IDS = ['dark-circles'];
const painted = (tone: keyof typeof SKIN_TONES) => addSyntheticConcerns(syntheticPortrait(SKIN_TONES[tone]), regions);

function render(image: Pixels, ids: string[], start: Tier, landmarks = PORTRAIT_LANDMARKS): AfterResult {
  return renderAfterPicture({ image, landmarks, plan: planFor(ids, start), catalogue: CATALOGUE });
}
function rendered(r: AfterResult) {
  if (r.status !== 'rendered') throw new Error(`refused: ${r.status === 'refused' ? r.reason : ''}`);
  return r;
}
const meanChange = (a: Pixels, b: Pixels) => {
  const la = toLab(a.data, a.width, a.height);
  const lb = toLab(b.data, b.width, b.height);
  let s = 0;
  for (let i = 0; i < la.L.length; i += 1) s += Math.hypot(la.L[i] - lb.L[i], la.a[i] - lb.a[i], la.b[i] - lb.b[i]);
  return s / la.L.length;
};

describe('the invariants hold for every concern, rung and skin tone', () => {
  for (const tone of Object.keys(SKIN_TONES) as (keyof typeof SKIN_TONES)[]) {
    it(`${tone} skin: median tone never lightens, colour holds, outside the face is identical`, () => {
      const before = painted(tone);
      for (const start of [0, 1, 2] as Tier[]) {
        const r = rendered(render(before, IDS, start));
        expect(r.invariants.ok).toBe(true);
        expect(r.invariants.medianLDelta).toBeLessThanOrEqual(LIMITS.maxMedianLRise);
        expect(r.invariants.medianChromaDelta).toBeLessThanOrEqual(LIMITS.maxMedianChroma);
        expect(r.invariants.maxPixelDeltaE).toBeLessThanOrEqual(LIMITS.maxPixelDeltaE);
        expect(r.invariants.changedOutsideFace).toBe(0);
        // Independent check of the same promise, straight from the pixels
        const a = toLab(before.data, TEST_W, TEST_H);
        const b = toLab(r.image.data, TEST_W, TEST_H);
        const skin = regions.masks.skin;
        expect(maskedMedian(b.L, skin) - maskedMedian(a.L, skin)).toBeLessThanOrEqual(0.5);
      }
    });
  }

  it('is the same size as the photo and leaves the original untouched', () => {
    const before = painted('medium');
    const copy = new Uint8ClampedArray(before.data);
    const r = rendered(render(before, IDS, 1));
    expect(r.image.width).toBe(before.width);
    expect(r.image.data).not.toBe(before.data);
    expect(before.data).toEqual(copy);
  });
});

describe('what each concern actually does', () => {
  it('dark circles: lifts the under eye toward the cheek, never past it, no white patches', () => {
    const before = painted('deep');
    const r = rendered(render(before, ['dark-circles'], 2));
    const a = toLab(before.data, TEST_W, TEST_H);
    const b = toLab(r.image.data, TEST_W, TEST_H);
    const cheekL = maskedMedian(a.L, regions.masks.cheeks);
    const under = regions.masks.underEyes;
    let raised = 0;
    let n = 0;
    for (let i = 0; i < under.length; i += 1) {
      if (under[i] < 0.6) continue;
      n += 1;
      if (b.L[i] > a.L[i] + 0.5) raised += 1;
      // Never lighter than the cheek (unless it already was)
      expect(b.L[i]).toBeLessThanOrEqual(Math.max(a.L[i], cheekL) + 0.8);
    }
    expect(raised / n).toBeGreaterThan(0.5);
  });

  it('every other concern draws nothing, even beside dark circles', () => {
    const before = painted('medium');
    const only = rendered(render(before, ['dark-circles'], 2));
    const mixed = rendered(render(before, ['dark-circles', 'dry-skin', 'dull-skin', 'uneven-tone', 'breakouts', 'fine-lines'], 2));
    expect(mixed.image.data).toEqual(only.image.data);
    const alone = render(before, ['dry-skin', 'dull-skin', 'uneven-tone', 'breakouts', 'fine-lines'], 2);
    expect(alone.status === 'refused' && alone.reason).toBe('nothing-renderable');
  });
});

describe('time and tier scaling', () => {
  it('a habit plan changes the picture less than everyday products, which change it less than actives', () => {
    const before = painted('medium');
    const mean = (start: Tier, ids = ['dark-circles']) => meanChange(before, rendered(render(before, ids, start)).image);
    // Tier 0 plans carry an everyday product, so compare a habit-only plan built by hand
    const habitsOnly = planFor(['dark-circles'], 0);
    habitsOnly.steps = habitsOnly.steps.filter((s) => s.tier === 0);
    const habitResult = rendered(renderAfterPicture({ image: before, landmarks: PORTRAIT_LANDMARKS, plan: habitsOnly, catalogue: CATALOGUE }));
    const habitChange = meanChange(before, habitResult.image);
    expect(habitChange).toBeGreaterThan(0);
    expect(habitChange).toBeLessThan(mean(1, ['dark-circles']));
    expect(mean(1)).toBeLessThan(mean(2));
  });
});

describe('refusals return no image at all', () => {
  const before = painted('medium');
  it('tier 3 only plan', () => {
    const r = render(before, ['dark-circles'], 3);
    expect(r.status).toBe('refused');
    expect(r).not.toHaveProperty('image');
    expect(r.status === 'refused' && r.reason).toBe('no-home-steps');
  });
  it('medical looking concern', () => {
    const r = renderAfterPicture({
      image: before,
      landmarks: PORTRAIT_LANDMARKS,
      plan: planFor(['dark-circles'], 0, { professional: ['dark-circles'] }),
      catalogue: CATALOGUE,
    });
    expect(r.status === 'refused' && r.reason).toBe('medical');
    expect(r).not.toHaveProperty('image');
  });
  it('neck and chest, hollowness and sagging skin: nothing to draw', () => {
    const r = render(before, ['neck-and-chest', 'hollowness', 'sagging-skin'], 0);
    expect(r.status === 'refused' && r.reason).toBe('nothing-renderable');
  });
  it('no face map', () => {
    const r = render(before, ['dark-circles'], 1, PORTRAIT_LANDMARKS.slice(0, 10));
    expect(r.status === 'refused' && r.reason).toBe('no-face');
  });
  it('every refusal message passes the voice guardrails', () => {
    for (const r of [
      render(before, ['dark-circles'], 3),
      render(before, ['neck-and-chest'], 0),
      render(before, ['dark-circles'], 1, []),
      renderAfterPicture({ image: before, landmarks: PORTRAIT_LANDMARKS, plan: planFor(['dark-circles'], 0, { professional: ['dark-circles'] }), catalogue: CATALOGUE }),
    ]) {
      expect(r.status).toBe('refused');
      if (r.status === 'refused') expect(checkGuardrails(r.message).violations.filter((v) => v.rule !== 'missing-not-medical-advice')).toEqual([]);
    }
  });
});

describe('the label', () => {
  it('says illustration, not a promise, and names the plan timeframe', () => {
    const plan = planFor(['dark-circles'], 2);
    const label = rendered(renderAfterPicture({ image: painted('medium'), landmarks: PORTRAIT_LANDMARKS, plan, catalogue: CATALOGUE })).label;
    expect(label).toContain('illustration');
    expect(label).toContain('not a promise');
    expect(label).toContain(timeframeWords(plan.checkInAfterDays));
    expect(plan.checkInAfterDays).toBeGreaterThan(14);
    expect(checkGuardrails(label)).toEqual({ ok: true, violations: [] });
    expect(checkGuardrails(illustrationLabel(7)).ok).toBe(true);
  });
});

describe('the invariant checker itself', () => {
  const before = painted('medium');
  const good = rendered(render(before, ['dark-circles'], 1)).image;

  it('rejects an image whose skin got lighter', () => {
    const lighter = new Uint8ClampedArray(good.data);
    const lab = toLab(before.data, TEST_W, TEST_H);
    for (let i = 0; i < lab.L.length; i += 1) {
      if (regions.masks.skin[i] > 0.5) {
        const [r, g, b] = labToRgb(lab.L[i] + 4, lab.a[i], lab.b[i]);
        lighter.set([r, g, b], i * 4);
      }
    }
    const rep = checkInvariants(before, { ...good, data: lighter }, regions, PORTRAIT_LANDMARKS);
    expect(rep.ok).toBe(false);
    expect(rep.failures.join(' ')).toContain('lighter');
  });

  it('rejects a face that moved, and accepts one that did not', () => {
    const still = checkInvariants(before, good, regions, PORTRAIT_LANDMARKS, PORTRAIT_LANDMARKS);
    expect(still.ok).toBe(true);
    expect(still.maxLandmarkShift).toBe(0);
    const moved = PORTRAIT_LANDMARKS.map((p, i) => (i === 33 ? { ...p, x: p.x + 0.02 } : p));
    const rep = checkInvariants(before, good, regions, PORTRAIT_LANDMARKS, moved);
    expect(rep.ok).toBe(false);
    expect(rep.failures).toContain('the face moved');
  });

  it('rejects a change outside the face and a skin colour shift', () => {
    const edited = new Uint8ClampedArray(good.data);
    edited[0] = 0;
    edited[1] = 0;
    expect(checkInvariants(before, { ...good, data: edited }, regions, PORTRAIT_LANDMARKS).changedOutsideFace).toBe(1);
    const shifted = new Uint8ClampedArray(good.data);
    const lab = toLab(before.data, TEST_W, TEST_H);
    for (let i = 0; i < lab.L.length; i += 1) {
      if (regions.masks.skin[i] > 0.5) shifted.set(labToRgb(lab.L[i], lab.a[i] + 6, lab.b[i] + 6), i * 4);
    }
    const rep = checkInvariants(before, { ...good, data: shifted }, regions, PORTRAIT_LANDMARKS);
    expect(rep.failures.join(' ')).toContain('skin colour shifted');
  });
});

describe('the under eyes never get darker', () => {
  for (const tone of Object.keys(SKIN_TONES) as (keyof typeof SKIN_TONES)[]) {
    it(`${tone} skin: no under eye pixel is darker than before, and the median is lighter`, () => {
      const before = painted(tone);
      const r = rendered(render(before, ['dark-circles'], 2));
      const a = toLab(before.data, TEST_W, TEST_H);
      const b = toLab(r.image.data, TEST_W, TEST_H);
      const under = regions.masks.underEyes;
      for (let i = 0; i < under.length; i += 1) if (under[i] >= 0.5) expect(b.L[i]).toBeGreaterThanOrEqual(a.L[i] - LIMITS.darkerBy);
      expect(r.invariants.underEyeLDelta).toBeGreaterThanOrEqual(LIMITS.minUnderEyeLift);
      expect(r.invariants.underEyeDarkerShare).toBeLessThanOrEqual(LIMITS.maxUnderEyeDarkerShare);
    });
  }

  it('refuses, with no image, when there is no shadow to lift (a plain face)', () => {
    const r = render(syntheticPortrait(SKIN_TONES.medium), ['dark-circles'], 2);
    expect(r.status).toBe('refused');
    expect(r).not.toHaveProperty('image');
  });

  it('the invariant checker rejects an after picture whose under eyes are darker', () => {
    const before = painted('medium');
    const darker = new Uint8ClampedArray(before.data);
    const lab = toLab(before.data, TEST_W, TEST_H);
    for (let i = 0; i < lab.L.length; i += 1) {
      if (regions.masks.underEyes[i] > 0.5) darker.set(labToRgb(lab.L[i] - 4, lab.a[i], lab.b[i]), i * 4);
    }
    const rep = checkInvariants(before, { ...before, data: darker }, regions, PORTRAIT_LANDMARKS);
    expect(rep.ok).toBe(false);
    expect(rep.failures.join(' ')).toContain('under eye');
  });
});
