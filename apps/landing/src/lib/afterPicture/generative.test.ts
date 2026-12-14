import { describe, expect, it } from 'vitest';
import { checkGuardrails } from '@day31/voice';
import { labToRgb, toLab } from './colour';
import { checkGenerated, resizeBilinear } from './generative';
import { IDENTITY_RULES, amountWord, buildEditPrompt, regionBoxes, weeksWords } from './generativePrompt';
import { buildRegions } from './regions';
import { strengthsFromPlan } from './strength';
import { addSyntheticConcerns } from './synthetic';
import { CATALOGUE, PORTRAIT_LANDMARKS, SKIN_TONES, TEST_H, TEST_W, planFor, syntheticPortrait } from './testing';
import type { Pixels } from './types';

const regions = buildRegions(PORTRAIT_LANDMARKS, TEST_W, TEST_H);
const before = addSyntheticConcerns(syntheticPortrait(SKIN_TONES.medium), regions);
const strengthsFor = (ids: string[], start: 0 | 1 | 2 | 3) => strengthsFromPlan(planFor(ids, start), CATALOGUE);

describe('prompt from the plan', () => {
  it('says the identity and skin tone rules every time, with no beauty standard wording', () => {
    const prompt = buildEditPrompt(strengthsFor(['dry-skin', 'dark-circles'], 1))!;
    for (const rule of IDENTITY_RULES) expect(prompt).toContain(rule);
    expect(prompt).toMatch(/Do not lighten, whiten/);
    expect(prompt).toMatch(/slimmer/);
    expect(prompt).toContain('weeks');
    // The prompt itself never asks for a beauty outcome
    expect(prompt).not.toMatch(/flawless|perfect|youthful|glowing skin|fairer|brighter skin tone/i);
  });

  it('only mentions concerns that earned a strength, and never a professional or procedure', () => {
    const prompt = buildEditPrompt(strengthsFor(['dry-skin', 'hollowness', 'sagging-skin', 'neck-and-chest'], 0))!;
    expect(prompt).toContain('dry');
    expect(prompt).not.toMatch(/hollow|sagging|neck|chest|filler|laser|inject|procedure/i);
  });

  it('is null for a plan with nothing to show, so nothing is ever sent', () => {
    expect(buildEditPrompt(strengthsFor(['dry-skin', 'dark-circles'], 3))).toBeNull();
  });

  it('turns strength into a ceiling in words and the timeframe into weeks', () => {
    expect(amountWord(0.2)).toBe('barely perceptibly');
    expect(amountWord(0.4)).toBe('slightly');
    expect(amountWord(0.8)).toContain('subtly');
    expect(weeksWords(42)).toBe('6 weeks');
    expect(weeksWords(3)).toBe('a week');
    const habit = planFor(['dark-circles'], 0);
    habit.steps = habit.steps.filter((s) => s.tier === 0);
    expect(buildEditPrompt(strengthsFromPlan(habit, CATALOGUE))).toContain('barely perceptibly');
  });

  it('adds region hints from the face map as shares of the image', () => {
    const boxes = regionBoxes(regions);
    expect(boxes.underEyes && boxes.underEyes.y1).toBeGreaterThan(boxes.underEyes!.y0);
    const prompt = buildEditPrompt(strengthsFor(['dark-circles'], 1), boxes)!;
    expect(prompt).toMatch(/Roughly from \d+% to \d+% across/);
  });

  it('passes the project voice guardrails where they apply (no dashes mid sentence)', () => {
    const prompt = buildEditPrompt(strengthsFor(['dry-skin', 'dull-skin', 'dark-circles', 'uneven-tone', 'breakouts', 'fine-lines'], 2))!;
    expect(checkGuardrails(prompt).violations.filter((v) => v.rule === 'mid-sentence-dash')).toEqual([]);
  });
});

describe('the gate on generated pictures', () => {
  const ok = (): Pixels => ({ ...before, data: new Uint8ClampedArray(before.data) });
  const pts = PORTRAIT_LANDMARKS;

  it('accepts a faithful, subtle edit', () => {
    const edited = ok();
    const lab = toLab(before.data, TEST_W, TEST_H);
    for (let i = 0; i < lab.L.length; i += 1) {
      if (regions.masks.underEyes[i] > 0.3) edited.data.set(labToRgb(lab.L[i] + 2, lab.a[i], lab.b[i]), i * 4);
    }
    const r = checkGenerated(before, edited, regions, pts, pts);
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('rejects a lightened or whitened skin tone', () => {
    const edited = ok();
    const lab = toLab(before.data, TEST_W, TEST_H);
    for (let i = 0; i < lab.L.length; i += 1) {
      if (regions.masks.skin[i] > 0.1) edited.data.set(labToRgb(lab.L[i] + 8, lab.a[i] * 0.7, lab.b[i] * 0.8), i * 4);
    }
    const r = checkGenerated(before, edited, regions, pts, pts);
    expect(r.ok).toBe(false);
    expect(r.failures).toContain('skin tone got lighter');
  });

  it('rejects a face that moved, and a result with no face in it', () => {
    const moved = pts.map((p, i) => (i % 5 === 0 ? { ...p, y: p.y + 0.03 } : p));
    expect(checkGenerated(before, ok(), regions, pts, moved).failures).toContain('the face moved or changed shape');
    expect(checkGenerated(before, ok(), regions, pts, undefined).failures).toContain('no face found in the result');
  });

  it('rejects a changed background', () => {
    const edited = ok();
    for (let i = 0; i < TEST_W * TEST_H; i += 1) {
      const x = i % TEST_W;
      if (x < 40) edited.data.set([30, 90, 160], i * 4);
    }
    expect(checkGenerated(before, edited, regions, pts, pts).failures).toContain('the background or hair changed');
  });

  it('compares a result the model returned at another size', () => {
    const big = resizeBilinear(before, TEST_W * 2, TEST_H * 2);
    expect(big.width).toBe(TEST_W * 2);
    const r = checkGenerated(before, big, regions, pts, pts);
    expect(r.ok).toBe(true);
  });
});
