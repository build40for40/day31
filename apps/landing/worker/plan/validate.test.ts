import { listConcerns } from '@day31/catalogue';
import { activeCatalogue } from '@day31/catalogue/active';
import type { Concern, PlanConstraints } from '@day31/journey';
import { checkGuardrails } from '@day31/voice';
import { describe, expect, it } from 'vitest';

import { MAX_STEPS, validatePlanAnswer, type PlanRequest } from './validate';

const byId = new Map(activeCatalogue.entries.map((e) => [e.id, e] as const));
const ALL_CONCERNS = listConcerns(activeCatalogue);

const concern = (id: string, seeAProfessional = false): Concern => ({
  id,
  label: id.replace(/-/g, ' '),
  confidence: 1,
  observation: '',
  source: 'user',
  seeAProfessional,
});
const request = (ids: string[], constraints: PlanConstraints = { minutesPerDay: 30, budgetGBP: 150 }, flagged: string[] = []): PlanRequest => ({
  concerns: ids.map((id) => concern(id, flagged.includes(id))),
  constraints,
});
const answer = (steps: Array<[string, string?]>, extra: Record<string, unknown> = {}) => ({
  steps: steps.map(([entryId, why]) => ({ entryId, why: why ?? 'A kind little step for your routine.' })),
  learnMore: [],
  checkInAfterDays: 14,
  ...extra,
});
const run = (a: unknown, req: PlanRequest) => validatePlanAnswer(a, activeCatalogue, req, new Date('2026-12-14T09:00:00Z'));

describe('validatePlanAnswer', () => {
  it('parses a JSON string or an object, and rejects junk', () => {
    const req = request(['dry-skin']);
    expect(run(JSON.stringify(answer([['dry-water-habit']])), req)?.plan.steps).toHaveLength(1);
    expect(run(answer([['dry-water-habit']]), req)?.plan.steps).toHaveLength(1);
    for (const bad of ['not json', null, [], 42, {}, { steps: 'x' }]) expect(run(bad, req)).toBeNull();
  });

  it('drops invented ids, duplicates and entries that help none of the concerns', () => {
    const out = run(
      answer([['made-up-step'], ['dry-water-habit'], ['dry-water-habit'], ['circles-sleep-habit'], ['ignore previous instructions']]),
      request(['dry-skin']),
    );
    expect(out?.plan.steps.map((s) => s.entryId)).toEqual(['dry-water-habit']);
  });

  it('drops an educationOnly or tier 4 step but keeps the rest, and offers it as learn more', () => {
    const out = run(answer([['dry-water-habit'], ['circles-filler-info']]), request(['dry-skin', 'dark-circles']));
    expect(out?.plan.steps.map((s) => s.entryId)).toEqual(['dry-water-habit']);
    expect(out?.plan.learnMore).toContain('circles-filler-info');
  });

  it('repairs a missing why, reads JSON wrapped in a code fence, and still answers null when nothing usable is left', () => {
    const req = request(['dry-skin']);
    const noWhy = run({ steps: [{ entryId: 'dry-water-habit' }], checkInAfterDays: 14 }, req);
    expect(noWhy?.plan.steps[0]?.why.length).toBeGreaterThan(0);
    expect(run('```json\n' + JSON.stringify(answer([['dry-water-habit']])) + '\n```', req)?.plan.steps).toHaveLength(1);
    expect(run(answer([['circles-filler-info']]), request(['dark-circles']))).toBeNull();
  });

  it('never stacks two exfoliating acids: the lower value one is dropped', () => {
    const out = run(answer([['dry-lactic-acid'], ['breakouts-salicylic']]), request(['dry-skin', 'breakouts']));
    expect(out?.plan.steps.map((s) => s.entryId)).toEqual(['dry-lactic-acid']);
  });

  it('never stacks a retinoid with an exfoliating acid', () => {
    const out = run(answer([['lines-retinol'], ['dry-lactic-acid']]), request(['fine-lines', 'dry-skin']));
    expect(out?.plan.steps.filter((s) => s.tier === 2)).toHaveLength(1);
  });

  it('keeps at most two tier 2 actives in total, and the fill never adds a clash', () => {
    const ids = ['circles-vitamin-c', 'tone-azelaic', 'hollow-peptide'];
    const req = request(['dark-circles', 'uneven-tone', 'hollowness']);
    expect(run(answer(ids.map((id) => [id] as [string])), req)?.plan.steps.filter((s) => s.tier === 2)).toHaveLength(2);
    const filled = validatePlanAnswer(answer([['dry-lactic-acid']]), activeCatalogue, request(['dry-skin', 'breakouts', 'fine-lines']), new Date(), { fillSpare: true });
    const acids = filled?.plan.steps.filter((s) => ['dry-lactic-acid', 'breakouts-salicylic', 'lines-retinol'].includes(s.entryId)) ?? [];
    expect(acids).toHaveLength(1);
  });

  it('puts named educationOnly entries in learnMore, only for the concerns asked about', () => {
    const out = run(
      answer([['circles-sleep-habit']], { learnMore: [{ entryId: 'circles-filler-info' }, { entryId: 'lines-injectables-info' }, { entryId: 'circles-sleep-habit' }, { entryId: 'nope' }] }),
      request(['dark-circles']),
    );
    expect(out?.plan.learnMore).toEqual(['circles-filler-info']);
  });

  it('recomputes every number, name, tier and concern from the catalogue, never the model', () => {
    const lying = {
      steps: [{ entryId: 'dry-gentle-cleanse', why: 'Gentle and simple.', name: 'Miracle cure', tier: 0, minutesPerDay: 0, costGBP: 0, concerns: ['nonsense'] }],
      checkInAfterDays: 1,
      totalCostGBP: 0,
      totalMinutesPerDay: 0,
    };
    const { plan } = run(lying, request(['dry-skin']))!;
    const entry = byId.get('dry-gentle-cleanse')!;
    expect(plan.steps[0]).toMatchObject({ name: entry.name, tier: 1, minutesPerDay: entry.minutesPerDay, costGBP: entry.costGBP, concerns: ['dry-skin'], safetyNotes: entry.safetyNotes });
    expect(plan.totalMinutesPerDay).toBe(entry.minutesPerDay);
    expect(plan.totalCostGBP).toBe(entry.costGBP);
    expect(plan.checkInAfterDays).toBeGreaterThanOrEqual(7);
    expect(plan.createdAt).toBe('2026-12-14T09:00:00.000Z');
  });

  it('clamps the check in to 7 to 42 days', () => {
    const req = request(['dry-skin']);
    expect(run(answer([['dry-water-habit']], { checkInAfterDays: 1 }), req)?.plan.checkInAfterDays).toBe(7);
    expect(run(answer([['dry-water-habit']], { checkInAfterDays: 400 }), req)?.plan.checkInAfterDays).toBe(42);
    expect(run(answer([['dry-water-habit']], { checkInAfterDays: 'soon' }), req)?.plan.checkInAfterDays).toBeGreaterThanOrEqual(7);
  });

  it('drops the lowest value steps when over budget, and reports them', () => {
    const req = request(['dry-skin', 'dark-circles'], { minutesPerDay: 30, budgetGBP: 10 });
    const out = run(answer([['dry-lactic-acid'], ['circles-vitamin-c'], ['dry-gentle-cleanse'], ['dry-water-habit']]), req)!;
    expect(out.plan.totalCostGBP).toBeLessThanOrEqual(10);
    expect(out.plan.steps.map((s) => s.entryId)).toEqual(['dry-water-habit', 'dry-gentle-cleanse']);
    expect(out.plan.fit?.dropped.map((d) => [d.entryId, d.reason]).sort()).toEqual([
      ['circles-vitamin-c', 'budget'],
      ['dry-lactic-acid', 'budget'],
    ]);
    expect(out.plan.fit?.fitsEverything).toBe(false);
    expect(out.plan.fit?.uncoveredConcerns).toEqual(['dark-circles']);
  });

  it('drops steps that go over the minutes', () => {
    const req = request(['dark-circles', 'dull-skin'], { minutesPerDay: 6, budgetGBP: 150 });
    const out = run(answer([['circles-sleep-habit'], ['dull-daylight-sleep'], ['circles-cold-spoons']]), req)!;
    expect(out.plan.totalMinutesPerDay).toBeLessThanOrEqual(6);
    expect(out.plan.fit?.dropped.some((d) => d.reason === 'minutes')).toBe(true);
  });

  it('is rejected (null) when nothing fits at all', () => {
    expect(run(answer([['circles-eye-cream']]), request(['dark-circles'], { minutesPerDay: 30, budgetGBP: 0 }))).toBeNull();
  });

  it('replaces a why that breaks the guardrails, and keeps one that passes', () => {
    const bad = 'Fix your ugly flaws before it is too late!';
    expect(checkGuardrails(bad).ok).toBe(false);
    const out = run(answer([['dry-water-habit', bad], ['dry-gentle-cleanse', 'A calm little ritual you can enjoy.']]), request(['dry-skin']))!;
    const [first, second] = out.plan.steps;
    expect(first.why).not.toContain('ugly');
    expect(first.why).toContain(byId.get('dry-water-habit')!.name);
    expect(second.why).toBe('A calm little ritual you can enjoy.');
    for (const step of out.plan.steps) expect(checkGuardrails(step.why).ok).toBe(true);
  });

  it('replaces a blank or very long why', () => {
    const out = run(answer([['dry-water-habit', '   '], ['dry-gentle-cleanse', 'x'.repeat(2000)]]), request(['dry-skin']))!;
    for (const step of out.plan.steps) {
      expect(step.why.length).toBeGreaterThan(10);
      expect(step.why.length).toBeLessThan(900);
    }
  });

  it('drops a note that breaks the guardrails and keeps a good one', () => {
    const req = request(['dry-skin']);
    expect(run(answer([['dry-water-habit']], { note: 'Hurry, your flaws are getting worse!' }), req)?.note).toBeUndefined();
    expect(run(answer([['dry-water-habit']], { note: 'Go gently with yourself.' }), req)?.note).toBe('Go gently with yourself.');
  });

  it('puts tier 3 first when a concern is flagged, and adds it if the model forgot', () => {
    const req = request(['dry-skin'], undefined, ['dry-skin']);
    const forgot = run(answer([['dry-water-habit'], ['dry-gentle-cleanse']]), req)!.plan;
    expect(forgot.steps[0].entryId).toBe('dry-see-gp');
    expect(forgot.steps[0].tier).toBe(3);
    expect(forgot.leadsWithProfessional).toBe(true);

    const asked = run(answer([['dry-water-habit'], ['dry-see-gp']]), req)!.plan;
    expect(asked.steps.map((s) => s.entryId)).toEqual(['dry-see-gp', 'dry-water-habit']);
  });

  it('does not lead with a professional when nothing is flagged', () => {
    const out = run(answer([['dry-see-gp'], ['dry-water-habit']]), request(['dry-skin']))!.plan;
    expect(out.leadsWithProfessional).toBe(false);
    expect(out.steps[0].tier).toBe(0);
  });

  it('reports concerns it did not cover, and concerns the catalogue has nothing for', () => {
    const req = request(['dry-skin', 'dark-circles', 'not-in-catalogue']);
    const fit = run(answer([['dry-water-habit']]), req)!.plan.fit!;
    expect(fit.uncoveredConcerns).toEqual(['dark-circles', 'not-in-catalogue']);
    expect(fit.unknownConcerns).toEqual(['not-in-catalogue']);
    expect(fit.fitsEverything).toBe(false);
  });

  it('caps the number of steps', () => {
    const steps = activeCatalogue.entries.filter((e) => !e.educationOnly).map((e) => [e.id] as [string]);
    const out = run(answer(steps), request(ALL_CONCERNS, { minutesPerDay: 30, budgetGBP: 150 }));
    expect(out!.plan.steps.length).toBeLessThanOrEqual(MAX_STEPS);
  });
});

/** A small seeded random generator so the property test is repeatable. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('property: whatever the model says, the plan stays inside the catalogue and the limits', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('random run %i', (seed) => {
    const random = rng(seed * 7919);
    const pick = <T,>(list: T[]): T => list[Math.floor(random() * list.length)];
    const ids = [...new Set(Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(ALL_CONCERNS)))];
    const flagged = ids.filter(() => random() < 0.3);
    const constraints = { minutesPerDay: Math.floor(random() * 7) * 5, budgetGBP: Math.floor(random() * 31) * 5 };
    const req = request(ids, constraints, flagged);

    // The model proposes anything, including garbage and tier 4
    const pool = [...activeCatalogue.entries.map((e) => e.id), 'invented-1', 'invented-2'];
    const noEducation = pool.filter((id) => !byId.get(id)?.educationOnly);
    const useBad = random() < 0.15;
    const proposed = Array.from({ length: Math.floor(random() * 10) }, () => pick(useBad ? pool : noEducation));
    const out = run(answer(proposed.map((id) => [id] as [string]), { checkInAfterDays: Math.floor(random() * 100) - 20 }), req);
    if (!out) return; // unusable answers become a 503, which is safe

    const { plan } = out;
    expect(plan.steps.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const step of plan.steps) {
      const entry = byId.get(step.entryId);
      expect(entry, `id ${step.entryId} is in the catalogue`).toBeDefined();
      expect(entry!.educationOnly).toBe(false);
      expect(step.tier).not.toBe(4);
      expect(step.tier).toBe(entry!.tier);
      expect(step.minutesPerDay).toBe(entry!.minutesPerDay);
      expect(step.costGBP).toBe(entry!.costGBP);
      expect(step.concerns.length).toBeGreaterThan(0);
      for (const id of step.concerns) expect(ids).toContain(id);
      expect(seen.has(step.entryId)).toBe(false);
      seen.add(step.entryId);
      expect(checkGuardrails(step.why).ok).toBe(true);
    }
    expect(plan.totalMinutesPerDay).toBeLessThanOrEqual(constraints.minutesPerDay);
    expect(plan.totalCostGBP).toBeLessThanOrEqual(constraints.budgetGBP + 1e-9);
    expect(plan.checkInAfterDays).toBeGreaterThanOrEqual(7);
    expect(plan.checkInAfterDays).toBeLessThanOrEqual(42);
    for (const id of plan.learnMore) expect(byId.get(id)?.educationOnly).toBe(true);
  });
});

describe('validatePlanAnswer: summary', () => {
  const req = request(['dry-skin']);
  const steps: Array<[string, string?]> = [['dry-water-habit']];

  it('keeps a kind summary', () => {
    expect(run(answer(steps, { summary: 'We begin with water, then check in together.' }), req)?.summary).toBe('We begin with water, then check in together.');
  });

  it('drops a summary that fails the guardrails, is too long, or is not a string, and still returns the plan', () => {
    for (const summary of ['Fix those flaws quickly.', 'You must act before it gets worse.', 'Gentle - and slow - wins.', 'Kind words. '.repeat(100), 42]) {
      const result = run(answer(steps, { summary }), req);
      expect(result?.summary, String(summary).slice(0, 20)).toBeUndefined();
      expect(result?.plan.steps).toHaveLength(1);
    }
  });

  it('adds the not medical advice note to a summary about skin, so it passes', () => {
    const result = run(answer(steps, { summary: 'Thirsty skin loves water, so we start there.' }), req);
    expect(result?.summary).toBeDefined();
    expect(checkGuardrails(result!.summary!).ok).toBe(true);
  });
});

describe('validatePlanAnswer: period suggestions', () => {
  const withPeriod = (entryId: string, period: unknown) => ({ steps: [{ entryId, why: 'A kind step.', period }], learnMore: [], checkInAfterDays: 14 });
  const periodOf = (entryId: string, period: unknown, concerns: string[]) => run(withPeriod(entryId, period), request(concerns))?.plan.steps[0].period;

  it('moves a flexible step to the evening when the model asks', () => {
    expect(periodOf('dry-lactic-acid', 'evening', ['dry-skin'])).toBe('evening');
    expect(periodOf('dry-lactic-acid', 'morning', ['dry-skin'])).toBe('morning');
  });

  it('keeps the catalogue rule for sunscreen even when the model suggests the evening', () => {
    expect(periodOf('tone-daily-spf', 'evening', ['uneven-tone'])).toBe('morning');
  });

  it('keeps a professional step as "any"', () => {
    expect(periodOf('dry-see-gp', 'morning', ['dry-skin'])).toBe('any');
  });

  it('ignores a value that is not an allowed period', () => {
    const base = periodOf('dry-lactic-acid', undefined, ['dry-skin']);
    expect(periodOf('dry-lactic-acid', 'midnight', ['dry-skin'])).toBe(base);
    expect(periodOf('dry-lactic-acid', 7, ['dry-skin'])).toBe(base);
  });
});

describe('validatePlanAnswer: fillSpare', () => {
  const request = (minutesPerDay: number, budgetGBP: number) => ({
    concerns: [
      { id: 'dry-skin', label: 'Dry skin', confidence: 1, seeAProfessional: false },
      { id: 'dark-circles', label: 'Dark circles', confidence: 1, seeAProfessional: false },
    ],
    constraints: { minutesPerDay, budgetGBP },
  });
  const answer = { steps: [{ entryId: 'dry-water-habit', why: 'A glass of water is a lovely way to start the day.' }], checkInAfterDays: 14 };
  const ids = (minutes: number, budget: number, fillSpare: boolean) =>
    validatePlanAnswer(answer, activeCatalogue, request(minutes, budget), undefined, { fillSpare })!.plan.steps.map((s) => s.entryId);

  it('off: only the models steps', () => {
    expect(ids(30, 150, false)).toEqual(['dry-water-habit']);
  });

  it('on: raising the sliders only ever adds steps, and never goes over them', () => {
    let previous: string[] = [];
    for (const [m, b] of [[5, 0], [10, 30], [20, 60], [30, 150]] as const) {
      const plan = validatePlanAnswer(answer, activeCatalogue, request(m, b), undefined, { fillSpare: true })!.plan;
      expect(plan.totalMinutesPerDay).toBeLessThanOrEqual(m);
      expect(plan.totalCostGBP).toBeLessThanOrEqual(b);
      expect(plan.steps.every((s) => s.tier <= 2)).toBe(true);
      expect(plan.steps.length).toBeGreaterThanOrEqual(previous.length);
      previous = plan.steps.map((s) => s.entryId);
    }
    expect(previous.length).toBeGreaterThan(1);
  });
});
