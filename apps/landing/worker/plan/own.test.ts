import { listConcerns } from '@day31/catalogue';
import { activeCatalogue } from '@day31/catalogue/active';
import type { Concern, PlanConstraints } from '@day31/journey';
import { NOT_MEDICAL_ADVICE_NOTE } from '@day31/voice';
import { describe, expect, it } from 'vitest';

import { allowedEntries, planSchema, planSystemPrompt } from './plan';
import { MAX_OWN_STEPS, mentionsBanned, readOwnSteps } from './own';
import { validatePlanAnswer, type PlanRequest } from './validate';
import { routineFromPlan } from '../../src/lib/routine/fromPlan';

const concern = (id: string, seeAProfessional = false): Concern => ({ id, label: id.replace(/-/g, ' '), confidence: 1, observation: '', source: 'user', seeAProfessional });
const request = (ids: string[], constraints: PlanConstraints = { minutesPerDay: 30, budgetGBP: 150 }, flagged: string[] = []): PlanRequest => ({
  concerns: ids.map((id) => concern(id, flagged.includes(id))),
  constraints,
});
const own = (over: Record<string, unknown> = {}) => ({
  name: 'Evening wind down',
  why: 'A few slow minutes before bed can feel lovely.',
  kind: 'habit',
  minutesPerDay: 5,
  costGBP: 0,
  period: 'evening',
  ...over,
});
const answer = (ownSteps: unknown[], steps: Array<[string, string?]> = [['dry-water-habit']]) => ({
  steps: steps.map(([entryId, why]) => ({ entryId, why: why ?? 'A kind little step for your routine.' })),
  ownSteps,
  checkInAfterDays: 14,
});
const run = (a: unknown, req: PlanRequest) => validatePlanAnswer(a, activeCatalogue, req, new Date('2026-12-14T09:00:00Z'));
const ownOf = (a: unknown, req: PlanRequest) => run(a, req)?.plan.steps.filter((s) => s.origin === 'mirror') ?? [];

describe('own steps: schema and prompt', () => {
  const schema = planSchema(['a'], []) as { properties: Record<string, any>; required: string[] };
  it('offers an optional ownSteps array with the limits and fields', () => {
    const o = schema.properties.ownSteps;
    expect(o.type).toBe('array');
    expect(schema.required).not.toContain('ownSteps');
    expect(o.description).toContain(`${MAX_OWN_STEPS}`);
    expect(Object.keys(o.items.properties).sort()).toEqual(['costGBP', 'kind', 'minutesPerDay', 'name', 'period', 'safetyNote', 'why']);
    expect(o.items.properties.kind.enum).toEqual(['habit', 'product', 'active']);
    expect(o.items.properties.minutesPerDay.description).toContain('0 to 30');
    expect(o.items.properties.costGBP.description).toContain('0 to 150');
    expect(o.items.required).not.toContain('safetyNote');
  });
  it('the prompt prefers the catalogue and lists the NEVER rules', () => {
    const entries = allowedEntries(activeCatalogue, [{ id: 'dry-skin' }]).entries;
    const prompt = planSystemPrompt(entries, { minutesPerDay: 10, budgetGBP: 20 });
    expect(prompt).toContain('Prefer Jade');
    for (const word of ['HARD NEVER', 'prescription only', 'tretinoin', 'botox', 'microneedling', 'named brand', 'diagnose', 'cure', 'fear or comparison', 'seeAProfessional', 'dermatologist', 'holistic']) {
      expect(prompt).toContain(word);
    }
  });
});

describe('own steps: validator', () => {
  const req = request(['dry-skin']);
  it('turns a good own step into a labelled PlanStep', () => {
    const [step] = ownOf(answer([own()]), req);
    expect(step).toMatchObject({ entryId: 'mirror-evening-wind-down', tier: 0, origin: 'mirror', period: 'evening', minutesPerDay: 5, costGBP: 0, concerns: ['dry-skin'] });
    const out = run(answer([own()]), req);
    expect(out?.plan.steps.find((s) => s.entryId === 'dry-water-habit')?.origin).toBeUndefined();
  });
  it('maps kinds to tiers 0, 1 and 2', () => {
    const steps = ownOf(
      answer([own({ name: 'Cooling jade roller' }), own({ name: 'Ceramide moisturiser', kind: 'product', costGBP: 12, minutesPerDay: 1 }), own({ name: 'Gentle bakuchiol serum', kind: 'active', safetyNote: 'Patch test first.', costGBP: 15, minutesPerDay: 1 })]),
      req,
    );
    expect(steps.map((s) => s.tier).sort()).toEqual([0, 1, 2]);
  });
  it('drops prescription medicines', () => {
    for (const name of ['Tretinoin cream', 'A course of antibiotics', 'Hydroquinone serum', 'Steroid cream', 'Isotretinoin']) {
      expect(mentionsBanned(name), name).toBe(true);
      expect(ownOf(answer([own({ name })]), req), name).toHaveLength(0);
    }
    expect(ownOf(answer([own({ why: 'Ask for a prescription retinoid, it is lovely.' })]), req)).toHaveLength(0);
  });
  it('drops procedures and injectables', () => {
    for (const name of ['Botox', 'Lip filler', 'Laser session', 'Peel at a clinic', 'Microneedling', 'Chemical peel']) {
      expect(ownOf(answer([own({ name })]), req), name).toHaveLength(0);
    }
  });
  it('drops named brands and claims of a cure', () => {
    for (const name of ['CeraVe moisturiser', 'The Ordinary niacinamide', 'La Roche-Posay SPF']) expect(ownOf(answer([own({ name, kind: 'product' })]), req), name).toHaveLength(0);
    expect(ownOf(answer([own({ why: 'This will cure your dry skin.' })]), req)).toHaveLength(0);
    expect(ownOf(answer([own({ why: 'You probably have rosacea, so try this.' })]), req)).toHaveLength(0);
  });
  it('drops a step whose why fails the guardrails', () => {
    expect(ownOf(answer([own({ why: 'Fix your ugly flaws urgently, unlike everyone else.' })]), req)).toHaveLength(0);
    expect(ownOf(answer([own({ name: 'Hide your flaws' })]), req)).toHaveLength(0);
  });
  it('caps lengths and clamps numbers', () => {
    const out = readOwnSteps([own({ name: 'A'.repeat(100), why: 'Kind words. '.repeat(40), minutesPerDay: 99, costGBP: 900 })], req.concerns, []);
    expect(out[0]!.name.length).toBeLessThanOrEqual(60);
    expect(out[0]!.why.length).toBeLessThanOrEqual(240);
    expect(out[0]!.minutesPerDay).toBe(30);
    expect(out[0]!.costGBP).toBe(150);
    const neg = readOwnSteps([own({ minutesPerDay: -4, costGBP: -9 })], req.concerns, []);
    expect(neg[0]).toMatchObject({ minutesPerDay: 0, costGBP: 0 });
    expect(readOwnSteps([own({ minutesPerDay: 'lots' })], req.concerns, [])).toHaveLength(0);
  });
  it('requires a safety note for actives and appends the not medical advice note', () => {
    expect(ownOf(answer([own({ name: 'Bakuchiol serum', kind: 'active' })]), req)).toHaveLength(0);
    const [step] = ownOf(answer([own({ name: 'Bakuchiol serum', kind: 'active', safetyNote: 'Patch test first and build up slowly.' })]), req);
    expect(step?.tier).toBe(2);
    expect(step?.safetyNotes).toContain('Patch test first');
    expect(step?.safetyNotes).toContain(NOT_MEDICAL_ADVICE_NOTE);
    expect(ownOf(answer([own({ name: 'Bakuchiol serum', kind: 'active', safetyNote: 'Botox is fine.' })]), req)).toHaveLength(0);
  });
  it('caps at four, and drops duplicates of catalogue or other own steps', () => {
    const many = Array.from({ length: 8 }, (_, i) => own({ name: `Slow breathing round ${'abcdefgh'[i]}` }));
    expect(ownOf(answer(many), request(['dry-skin'], { minutesPerDay: 30, budgetGBP: 150 }))).toHaveLength(4);
    const catalogueName = activeCatalogue.entries.find((e) => e.id === 'dry-water-habit')!.name;
    expect(ownOf(answer([own({ name: catalogueName }), own({ name: 'Calm check in' }), own({ name: 'calm  check-in' })]), req)).toHaveLength(1);
  });
  it('ignores a non array ownSteps and a missing one', () => {
    expect(run(answer([own()]), req)).not.toBeNull();
    expect(ownOf({ ...answer([]), ownSteps: 'nope' }, req)).toHaveLength(0);
    expect(run({ steps: [{ entryId: 'dry-water-habit', why: 'Lovely.' }], checkInAfterDays: 14 }, req)?.plan.steps).toHaveLength(1);
  });
  it('enforces time and budget on own steps with the catalogue ones', () => {
    const tight = request(['dry-skin'], { minutesPerDay: 6, budgetGBP: 10 });
    const out = run(answer([own({ minutesPerDay: 5, costGBP: 4 }), own({ name: 'Second idea', minutesPerDay: 5, costGBP: 4 }), own({ name: 'Pricey idea', minutesPerDay: 1, costGBP: 80 })]), tight)!;
    expect(out.plan.totalMinutesPerDay).toBeLessThanOrEqual(6);
    expect(out.plan.totalCostGBP).toBeLessThanOrEqual(10);
    expect(out.plan.fit.dropped.some((d) => d.entryId.startsWith('mirror-'))).toBe(true);
  });
  it('a catalogue step outranks an own step of the same tier when only one fits', () => {
    const catalogueMinutes = activeCatalogue.entries.find((e) => e.id === 'dry-water-habit')!.minutesPerDay;
    const out = run(answer([own({ name: 'Own water ritual', minutesPerDay: catalogueMinutes, costGBP: 0 })]), request(['dry-skin'], { minutesPerDay: catalogueMinutes, budgetGBP: 0 }))!;
    expect(out.plan.steps.map((s) => s.entryId)).toEqual(['dry-water-habit']);
  });
  it('own actives respect the clash rules and the cap of two actives with the catalogue', () => {
    const acid = own({ name: 'Glycolic acid toner', kind: 'product', safetyNote: 'Patch test first.', period: 'any', minutesPerDay: 1, costGBP: 10 });
    const out = run(answer([acid], [['dry-lactic-acid']]), request(['dry-skin']))!;
    const tier2 = out.plan.steps.filter((s) => s.tier === 2);
    expect(tier2).toHaveLength(1);
    expect(tier2[0]!.entryId).toBe('dry-lactic-acid');
    // A product named like an acid with no safety note is dropped, never slipped in as a tier 1 product.
    expect(ownOf(answer([{ ...acid, safetyNote: undefined }]), req)).toHaveLength(0);
    // A retinoid own step against a catalogue acid.
    const retinol = own({ name: 'Vitamin A night serum', kind: 'active', safetyNote: 'Introduce slowly.', minutesPerDay: 1, costGBP: 12 });
    const out2 = run(answer([retinol], [['dry-lactic-acid']]), request(['dry-skin']))!;
    expect(out2.plan.steps.filter((s) => s.tier === 2)).toHaveLength(1);
    expect(out2.plan.steps.find((s) => s.origin === 'mirror')).toBeUndefined();
    // Three actives across catalogue and own: at most two stay.
    const a1 = own({ name: 'Bakuchiol serum', kind: 'active', safetyNote: 'Patch test.', minutesPerDay: 1, costGBP: 5 });
    const a2 = own({ name: 'Peptide night cream', kind: 'active', safetyNote: 'Patch test.', minutesPerDay: 1, costGBP: 5 });
    const a3 = own({ name: 'Copper peptide serum', kind: 'active', safetyNote: 'Patch test.', minutesPerDay: 1, costGBP: 5 });
    expect(run(answer([a1, a2, a3], [['dry-lactic-acid']]), request(['dry-skin']))!.plan.steps.filter((s) => s.tier === 2).length).toBeLessThanOrEqual(2);
  });
  it('acids and retinoids go in the evening, and a flagged concern still leads with the catalogue pointer', () => {
    const retinol = own({ name: 'Retinol night serum', kind: 'active', safetyNote: 'Build up slowly.', period: 'morning', minutesPerDay: 1, costGBP: 12 });
    expect(ownOf(answer([retinol]), req)[0]?.period).toBe('evening');
    const flagged = request(['dry-skin', 'dark-circles'], undefined, ['dark-circles']);
    const out = run(answer([own()]), flagged)!;
    expect(out.plan.steps[0]!.tier).toBe(3);
    expect(out.plan.leadsWithProfessional).toBe(true);
  });
  it('own steps become tickable routine rows with a stable id and a concern hint', () => {
    const plan = run(answer([own({ name: 'Cooling jade roller', period: 'morning' })]), req)!.plan;
    const lists = routineFromPlan(plan, new Set());
    const row = lists.morning.find((r) => r.id === 'am-mirror-cooling-jade-roller');
    expect(row).toMatchObject({ label: 'Cooling jade roller', hint: 'for dry skin' });
    expect(routineFromPlan(plan, new Set(['am-mirror-cooling-jade-roller'])).morning.find((r) => r.id === 'am-mirror-cooling-jade-roller')?.done).toBe(true);
  });
  it('knows the concern list is real', () => expect(listConcerns(activeCatalogue)).toContain('dry-skin'));
});
