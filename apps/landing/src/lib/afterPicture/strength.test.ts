import { describe, expect, it } from 'vitest';
import type { Plan } from '@day31/journey';
import { MAX_STRENGTH, TIER_WEIGHT, refusalFor, strengthsFromPlan, timeFactor } from './strength';
import { CATALOGUE, concern, planFor } from './testing';

const strengthOf = (plan: Plan, id: string) => strengthsFromPlan(plan, CATALOGUE).render.find((r) => r.concern === id)?.strength;

describe('time factor', () => {
  it('is the share of the change that has happened by the check-in, never nothing, never more than all', () => {
    expect(timeFactor(42, 84)).toBeCloseTo(0.5);
    expect(timeFactor(42, 14)).toBe(1);
    expect(timeFactor(42, 0)).toBe(1);
    expect(timeFactor(7, 365)).toBeGreaterThan(0);
    expect(timeFactor(0, 30)).toBeGreaterThan(0);
  });
});

describe('strength from the plan', () => {
  it('shows less for a habit plan than for everyday products than for targeted actives', () => {
    // A habits only plan: the builder also offers one cheap everyday product at tier 0, so strip it for this comparison
    const habitsOnly = planFor(['dark-circles'], 0);
    habitsOnly.steps = habitsOnly.steps.filter((s) => s.tier === 0);
    const habit = strengthOf(habitsOnly, 'dark-circles')!;
    const everyday = strengthOf(planFor(['dark-circles'], 1), 'dark-circles')!;
    const actives = strengthOf(planFor(['dark-circles'], 2), 'dark-circles')!;
    expect(habit).toBeGreaterThan(0);
    expect(habit).toBeLessThan(everyday);
    expect(everyday).toBeLessThan(actives);
  });

  it('is tier weight times the share of days the step needs, and never above the cap', () => {
    const plan = planFor(['dark-circles'], 2);
    const s = strengthsFromPlan(plan, CATALOGUE).render[0];
    const entry = CATALOGUE.entries.find((e) => e.daysToChange === s.daysToChange && e.concerns.includes('dark-circles'))!;
    expect(entry.tier).toBe(2);
    expect(s.strength).toBeCloseTo(TIER_WEIGHT[2] * timeFactor(plan.checkInAfterDays, s.daysToChange));
    expect(s.strength).toBeLessThanOrEqual(MAX_STRENGTH);
  });

  it('a slower step shows less at the same check-in day', () => {
    const quick = timeFactor(42, 14);
    const slow = timeFactor(42, 90);
    expect(slow).toBeLessThan(quick);
  });

  it('uses the strongest step and does not add steps up', () => {
    const plan = planFor(['dark-circles'], 0);
    const one = strengthOf(plan, 'dark-circles')!;
    const doubled: Plan = { ...plan, steps: [...plan.steps, ...plan.steps] };
    expect(strengthOf(doubled, 'dark-circles')).toBe(one);
  });
});

it('notes that a plan starting at tier 0 already carries one everyday product, so its picture is the tier 1 one', () => {
  const plan = planFor(['dark-circles'], 0);
  expect(plan.steps.some((s) => s.tier === 1)).toBe(true);
  expect(strengthOf(plan, 'dark-circles')).toBe(strengthOf(planFor(['dark-circles'], 1), 'dark-circles'));
});

describe('what is never drawn', () => {
  it('refuses a plan that only points to a professional (tier 3)', () => {
    const plan = planFor(['dark-circles'], 3);
    expect(plan.steps.every((s) => s.tier === 3)).toBe(true);
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render).toEqual([]);
    expect(refusalFor(s)).toBe('no-home-steps');
  });

  it('refuses tier 4 steps even if one is forced into a plan', () => {
    const base = planFor(['dark-circles'], 0);
    const procedure = CATALOGUE.entries.find((e) => e.tier === 4 && e.concerns.includes('dark-circles'))!;
    const plan: Plan = {
      ...base,
      steps: [{ ...base.steps[0], entryId: procedure.id, tier: 4, concerns: ['dark-circles'] }],
    };
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render).toEqual([]);
    expect(refusalFor(s)).toBe('no-home-steps');
  });

  it('ignores a tier 3 step beside home steps: only the home steps decide the picture', () => {
    const home = planFor(['dark-circles'], 0);
    const withPro: Plan = { ...home, steps: [...home.steps, ...planFor(['dark-circles'], 3).steps] };
    expect(strengthOf(withPro, 'dark-circles')).toBe(strengthOf(home, 'dark-circles'));
  });

  it('refuses a concern that looks medical, however gentle the plan', () => {
    const plan = planFor(['dark-circles'], 0, { professional: ['dark-circles'] });
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render).toEqual([]);
    expect(s.skipped[0]).toEqual({ concern: 'dark-circles', why: 'medical' });
    expect(refusalFor(s)).toBe('medical');
  });

  it('draws only dark circles: every other concern is skipped as not shown honestly, even with gentle steps', () => {
    const plan = planFor(['dark-circles', 'dry-skin', 'dull-skin', 'uneven-tone', 'breakouts', 'fine-lines'], 1);
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render.map((r) => r.concern)).toEqual(['dark-circles']);
    expect(s.skipped.map((x) => x.concern).sort()).toEqual(['breakouts', 'dry-skin', 'dull-skin', 'fine-lines', 'uneven-tone']);
    expect(s.skipped.every((x) => x.why === 'not-shown-honestly')).toBe(true);
  });

  it('skips a medical dark circles concern and draws nothing', () => {
    const plan = planFor(['dark-circles', 'dry-skin'], 0, { professional: ['dark-circles'] });
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render).toEqual([]);
    expect(s.skipped).toContainEqual({ concern: 'dark-circles', why: 'medical' });
  });

  it('never draws the concerns that would change shape or sit outside the face map', () => {
    const plan = planFor(['hollowness', 'sagging-skin', 'neck-and-chest'], 0);
    const s = strengthsFromPlan(plan, CATALOGUE);
    expect(s.render).toEqual([]);
    expect(s.skipped.every((x) => x.why === 'not-shown-honestly')).toBe(true);
    expect(refusalFor(s)).toBe('nothing-renderable');
  });

  it('refuses an empty plan', () => {
    const empty = planFor([], 0);
    expect(refusalFor(strengthsFromPlan(empty, CATALOGUE))).toBe('nothing-renderable');
  });

  it('uses the concerns it is given over the plan copy', () => {
    const plan = planFor(['dark-circles'], 0);
    const s = strengthsFromPlan(plan, CATALOGUE, [concern('dark-circles', true)]);
    expect(s.render).toEqual([]);
  });
});
