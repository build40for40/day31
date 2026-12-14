import { describe, expect, it } from 'vitest';
import { devCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';

import { EMPTY_PICKS, planFromPicks } from '../concerns/picker';
import { effortOf, formatGBP, formatMinutes, groupByPeriod, itemsToBuy } from './preview';

const NOW = new Date('2026-12-14T09:00:00.000Z');

describe('plan preview helpers', () => {
  it('formats money and minutes', () => {
    expect(formatGBP(0)).toBe('Free');
    expect(formatGBP(12)).toBe('£12');
    expect(formatGBP(12.5)).toBe('£12.50');
    expect(formatMinutes(1)).toBe('1 minute');
    expect(formatMinutes(8)).toBe('8 minutes');
  });

  it('groups steps by period without losing any', () => {
    const plan = planFromPicks({ picked: ['dry-skin', 'breakouts'], nothing: false }, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    const groups = groupByPeriod(plan);
    expect(groups.flatMap((g) => g.steps)).toHaveLength(plan.steps.length);
    expect(groups.every((g) => g.steps.length > 0)).toBe(true);
    expect(groups.reduce((n, g) => n + g.minutes, 0)).toBe(plan.totalMinutesPerDay);
  });

  it('has no groups for an empty plan', () => {
    const plan = planFromPicks(EMPTY_PICKS, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    expect(groupByPeriod(plan)).toEqual([]);
  });
});

describe('effort and items to buy', () => {
  const step = (minutesPerDay: number, costGBP: number) => ({ minutesPerDay, costGBP }) as never;
  const planOf = (...steps: unknown[]) => ({ steps }) as never;

  it('rates effort by the number of daily steps', () => {
    expect(effortOf(planOf())).toBe('Light');
    expect(effortOf(planOf(step(2, 0), step(2, 0), step(1, 0)))).toBe('Light');
    expect(effortOf(planOf(...Array.from({ length: 5 }, () => step(2, 0))))).toBe('Steady');
    expect(effortOf(planOf(...Array.from({ length: 8 }, () => step(2, 0))))).toBe('Full');
  });

  it('does not count steps that take no daily time', () => {
    expect(effortOf(planOf(...Array.from({ length: 8 }, () => step(0, 0))))).toBe('Light');
  });

  it('lists only steps that cost something', () => {
    const paid = step(2, 8);
    expect(itemsToBuy(planOf(step(1, 0), paid))).toEqual([paid]);
  });
});
