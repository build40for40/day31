import { activeCatalogue } from '@day31/catalogue/active';
import type { Concern, PlanConstraints } from '@day31/journey';
import { describe, expect, it } from 'vitest';

import { MAX_STEPS, validatePlanAnswer, type PlanRequest } from './validate';
import { routineFromPlan } from '../../src/lib/routine/fromPlan';

const concern = (id: string, seeAProfessional = false): Concern => ({ id, label: id.replace(/-/g, ' '), confidence: 1, observation: '', source: 'user', seeAProfessional });
const request = (ids: string[], constraints: PlanConstraints = { minutesPerDay: 30, budgetGBP: 150 }, flagged: string[] = []): PlanRequest => ({
  concerns: ids.map((id) => concern(id, flagged.includes(id))),
  constraints,
});
const s = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  why: 'A kind little step for your routine.',
  kind: 'habit',
  minutesPerDay: 2,
  costGBP: 0,
  period: 'any',
  ...over,
});
const active = (name: string, over: Record<string, unknown> = {}) =>
  s(name, { kind: 'active', period: 'evening', costGBP: 12, safetyNote: 'Patch test first and build up slowly.', ...over });
const answer = (steps: unknown[], extra: Record<string, unknown> = {}) => ({ steps, learnMore: [], checkInAfterDays: 14, ...extra });
const run = (a: unknown, req: PlanRequest) => validatePlanAnswer(a, activeCatalogue, req, new Date('2026-12-14T09:00:00Z'));

describe('validatePlanAnswer: every step is Claude authored', () => {
  it('reads a JSON string or an object and rejects junk', () => {
    const req = request(['dry-skin']);
    expect(run(JSON.stringify(answer([s('Water')])), req)?.plan.steps).toHaveLength(1);
    for (const bad of ['not json', null, [], 42, {}, { steps: 'x' }, answer([])]) expect(run(bad, req)).toBeNull();
  });

  it('labels every step as the mirror and recomputes the totals', () => {
    const plan = run(answer([s('Water', { minutesPerDay: 1 }), s('Moisturiser', { kind: 'product', costGBP: 9.5, minutesPerDay: 2 })]), request(['dry-skin']))!.plan;
    expect(plan.steps.every((x) => x.origin === 'mirror' && x.entryId.startsWith('mirror-'))).toBe(true);
    expect(plan.totalMinutesPerDay).toBe(3);
    expect(plan.totalCostGBP).toBe(9.5);
  });

  it('drops banned wording and invented catalogue ids', () => {
    const plan = run(answer([s('Water'), s('Botox'), s('Tretinoin serum', { kind: 'active' }), s('CeraVe cream', { kind: 'product' }), { entryId: 'dry-water-habit', why: 'x' }]), request(['dry-skin']))!.plan;
    expect(plan.steps.map((x) => x.name)).toEqual(['Water']);
  });

  it('trims the lowest value steps when over time or budget', () => {
    const steps = [s('Cheap habit', { minutesPerDay: 2 }), s('Pricey cream', { kind: 'product', costGBP: 40, minutesPerDay: 2 }), s('Long routine', { minutesPerDay: 20 })];
    const plan = run(answer(steps), request(['dry-skin'], { minutesPerDay: 10, budgetGBP: 20 }))!;
    expect(plan.plan.totalMinutesPerDay).toBeLessThanOrEqual(10);
    expect(plan.plan.totalCostGBP).toBeLessThanOrEqual(20);
    expect(plan.plan.steps.map((x) => x.name)).toEqual(['Cheap habit']);
    expect(plan.plan.fit.dropped).toHaveLength(2);
  });

  it('never stacks two acids, or a retinoid with an acid, and caps actives at two', () => {
    const acids = run(answer([active('Lactic acid serum'), active('Salicylic acid toner')]), request(['dry-skin']))!.plan;
    expect(acids.steps).toHaveLength(1);
    const mixed = run(answer([active('Retinol serum'), active('Glycolic acid toner')]), request(['dry-skin']))!.plan;
    expect(mixed.steps).toHaveLength(1);
    const many = run(answer([active('Retinol serum'), active('Azelaic serum'), active('Vitamin C serum'), s('Water')]), request(['dry-skin']))!.plan;
    expect(many.steps.filter((x) => x.tier === 2)).toHaveLength(2);
  });

  it('drops an active with no safety note', () => {
    const plan = run(answer([active('Retinol serum', { safetyNote: '' }), s('Water')]), request(['dry-skin']))!.plan;
    expect(plan.steps.map((x) => x.name)).toEqual(['Water']);
  });

  it('caps the plan at eight steps', () => {
    expect(MAX_STEPS).toBe(8);
    const plan = run(answer(Array.from({ length: 14 }, (_, i) => s(`Habit ${String.fromCharCode(97 + i)} step`, { minutesPerDay: 1 }))), request(['dry-skin']))!.plan;
    expect(plan.steps).toHaveLength(8);
  });

  it('leads with the vetted see a professional pointer for a flagged concern, even if Claude forgot it', () => {
    const plan = run(answer([s('Water'), s('Gentle cleanse', { kind: 'product', period: 'morning' })]), request(['dry-skin'], { minutesPerDay: 30, budgetGBP: 150 }, ['dry-skin']))!.plan;
    expect(plan.steps[0].tier).toBe(3);
    expect(plan.steps[0].origin).toBeUndefined();
    expect(plan.leadsWithProfessional).toBe(true);
    const none = run(answer([s('Water')]), request(['dry-skin']))!.plan;
    expect(none.leadsWithProfessional).toBe(false);
    expect(none.steps.some((x) => x.tier === 3)).toBe(false);
  });

  it('keeps sunscreen in the morning and acids in the evening whatever Claude says', () => {
    const plan = run(answer([s('Broad spectrum sunscreen', { kind: 'product', period: 'evening' }), active('Lactic acid serum', { period: 'morning' })]), request(['dry-skin']))!.plan;
    expect(plan.steps.find((x) => x.name.includes('sunscreen'))!.period).toBe('morning');
    expect(plan.steps.find((x) => x.name.includes('Lactic'))!.period).toBe('evening');
  });

  it('puts the vetted learnMore ids there and drops a guardrail failing summary', () => {
    const ok = run(answer([s('Water')], { learnMore: [{ entryId: 'circles-filler-info' }], summary: 'We start gently and check in together.' }), request(['dark-circles']))!;
    expect(ok.plan.learnMore).toEqual(['circles-filler-info']);
    expect(ok.summary).toBe('We start gently and check in together.');
    expect(run(answer([s('Water')], { summary: 'Fix your ugly flaws now.' }), request(['dark-circles']))!.summary).toBeUndefined();
  });

  it('the routine rail reads Claude steps: ids mirror-slug, period from the step, any resolves as before', () => {
    const plan = run(answer([s('Morning light walk', { period: 'morning' }), s('Evening wind down', { period: 'any' }), s('Drink water', { period: 'any' })]), request(['dry-skin']))!.plan;
    const rows = routineFromPlan(plan, new Set());
    expect(rows.morning.map((r) => r.id)).toEqual(['am-mirror-morning-light-walk', 'am-mirror-drink-water']);
    expect(rows.evening.map((r) => r.id)).toEqual(['pm-mirror-evening-wind-down']);
    expect(rows.morning[0].minutes).toBe(2);
  });
});
