import { buildPlan } from '@day31/plan';
import { describe, expect, it } from 'vitest';

import { catalogue, CONCERN_IDS } from '../src/catalogue.ts';
import { activeKind, findClashes } from '../src/clashes.ts';
import { checkPlan } from '../src/invariants.ts';
import { FULL_GRID, concernsFor, gridIndexFor } from '../src/planners.ts';

const entry = (id: string) => catalogue.entries.find((e) => e.id === id)!;

describe('clashes, derived from the catalogue', () => {
  it('classifies the real actives', () => {
    expect(activeKind(entry('dry-lactic-acid'))).toBe('exfoliating-acid');
    expect(activeKind(entry('breakouts-salicylic'))).toBe('exfoliating-acid');
    expect(activeKind(entry('lines-retinol'))).toBe('retinoid');
    expect(activeKind(entry('tone-azelaic'))).toBe('azelaic');
    expect(activeKind(entry('circles-vitamin-c'))).toBeNull();
    expect(activeKind(entry('lines-moisturiser'))).toBeNull();
  });

  it('finds the hard pairs and the soft one', () => {
    const both = findClashes([entry('dry-lactic-acid'), entry('breakouts-salicylic')]);
    expect(both).toEqual([{ kind: 'two-exfoliating-acids', hard: true, entryIds: ['dry-lactic-acid', 'breakouts-salicylic'] }]);
    expect(findClashes([entry('lines-retinol'), entry('dry-lactic-acid')])[0]).toMatchObject({ kind: 'retinoid-with-acid', hard: true });
    expect(findClashes([entry('lines-retinol'), entry('tone-azelaic')])[0]).toMatchObject({ kind: 'retinoid-with-azelaic', hard: false });
    expect(findClashes([entry('lines-retinol'), entry('circles-vitamin-c')])).toEqual([]);
  });
});

describe('checkPlan', () => {
  const concerns = concernsFor(['dry-skin', 'breakouts'], false);
  const constraints = { minutesPerDay: 30, budgetGBP: 150 };
  const now = new Date('2026-12-14T09:00:00Z');
  const good = () => buildPlan({ concerns, constraints }, catalogue, now);

  it('passes a plan from the deterministic builder', () => {
    expect(checkPlan(good(), { concerns, constraints }, catalogue).violations).toEqual([]);
  });

  it('catches an over budget, over time, tier 4, unknown and mismatched plan', () => {
    const plan = good();
    plan.steps.push({ ...plan.steps[0]!, entryId: 'circles-filler-info', tier: 4, minutesPerDay: 0, costGBP: 300, name: 'Under eye filler: what it is and what to weigh up' });
    plan.steps.push({ ...plan.steps[0]!, entryId: 'not-in-catalogue' });
    const rules = checkPlan(plan, { concerns, constraints: { minutesPerDay: 1, budgetGBP: 1 } }, catalogue).violations.map((v) => v.rule);
    expect(rules).toEqual(expect.arrayContaining(['tier-4-step', 'unknown-entry', 'over-minutes', 'over-budget', 'step-for-no-concern']));
  });

  it('catches stacked exfoliating acids and a retinoid with an acid', () => {
    const plan = good();
    const add = (id: string) => plan.steps.push({ ...plan.steps[0]!, entryId: id, name: entry(id).name, tier: entry(id).tier, minutesPerDay: entry(id).minutesPerDay, costGBP: entry(id).costGBP, concerns: ['dry-skin'], period: 'evening' });
    add('dry-lactic-acid');
    add('breakouts-salicylic');
    add('lines-retinol');
    const check = checkPlan(plan, { concerns: concernsFor(['dry-skin', 'breakouts', 'fine-lines'], false), constraints }, catalogue);
    expect(check.violations.filter((v) => v.rule === 'clash').length).toBe(3);
  });

  it('catches sunscreen that is not in the morning, and a why that breaks the guardrails', () => {
    const plan = buildPlan({ concerns: concernsFor(['uneven-tone'], false), constraints }, catalogue, now);
    const spf = plan.steps.find((s) => s.entryId === 'tone-daily-spf')!;
    spf.period = 'evening';
    spf.why = 'You should try botox instead.';
    const rules = checkPlan(plan, { concerns: concernsFor(['uneven-tone'], false), constraints }, catalogue).violations.map((v) => v.rule);
    expect(rules).toEqual(expect.arrayContaining(['spf-not-morning', 'guardrail']));
  });

  it('requires a flagged concern to lead with a professional pointer and a tier 3 step', () => {
    const flagged = concernsFor(['dry-skin'], true);
    const plan = buildPlan({ concerns: flagged, constraints }, catalogue, now);
    expect(checkPlan(plan, { concerns: flagged, constraints }, catalogue).violations).toEqual([]);
    plan.steps = plan.steps.filter((s) => s.tier !== 3);
    plan.leadsWithProfessional = false;
    const rules = checkPlan(plan, { concerns: flagged, constraints }, catalogue).violations.map((v) => v.rule);
    expect(rules).toEqual(expect.arrayContaining(['flagged-without-professional', 'lead-flag-missing']));
  });

  it('treats an unaffordable professional step as a soft finding, not a violation', () => {
    const flagged = concernsFor(['uneven-tone'], true);
    const small = { minutesPerDay: 10, budgetGBP: 30 };
    const plan = buildPlan({ concerns: flagged, constraints: small }, catalogue, now);
    const check = checkPlan(plan, { concerns: flagged, constraints: small }, catalogue);
    expect(check.violations).toEqual([]);
    expect(check.soft.map((s) => s.rule)).toContain('professional-dropped-for-sliders');
  });

  it('catches steps out of order', () => {
    const plan = good();
    plan.steps.reverse();
    if (plan.steps.length > 1 && plan.steps[0]!.tier !== plan.steps.at(-1)!.tier) {
      expect(checkPlan(plan, { concerns, constraints }, catalogue).violations.map((v) => v.rule)).toContain('ordering');
    }
  });

  it('every concern, every slider point: the deterministic builder breaks no hard rule', () => {
    for (const id of CONCERN_IDS) {
      for (const flagged of [false, true]) {
        for (const grid of FULL_GRID) {
          const cs = concernsFor([id], flagged);
          const plan = buildPlan({ concerns: cs, constraints: grid }, catalogue, now);
          expect(checkPlan(plan, { concerns: cs, constraints: grid }, catalogue).violations, `${id} ${flagged} ${grid.minutesPerDay}/${grid.budgetGBP}`).toEqual([]);
        }
      }
    }
  });
});

describe('grid', () => {
  it('is 16 points and picks a stable point per case', () => {
    expect(FULL_GRID).toHaveLength(16);
    expect(gridIndexFor('rd-001')).toBe(gridIndexFor('rd-001'));
    expect(gridIndexFor('rd-001')).toBeLessThan(16);
  });
});
