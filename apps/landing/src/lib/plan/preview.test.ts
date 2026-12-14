import { describe, expect, it } from 'vitest';
import { devCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';

import { EMPTY_PICKS, planFromPicks } from '../concerns/picker';
import { fitMessage, formatGBP, formatMinutes, groupByPeriod } from './preview';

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

  it('has no groups and no fit message for an empty plan', () => {
    const plan = planFromPicks(EMPTY_PICKS, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    expect(groupByPeriod(plan)).toEqual([]);
    expect(fitMessage(plan)).toBeNull();
  });

  it('only talks about fit when something was dropped', () => {
    const roomy = planFromPicks({ picked: ['dry-skin'], nothing: false }, { minutesPerDay: 60, budgetGBP: 500 }, devCatalogue, NOW);
    expect(fitMessage(roomy)).toBeNull();
    const tight = planFromPicks({ picked: ['dry-skin', 'dullness'], nothing: false }, { minutesPerDay: 1, budgetGBP: 0 }, devCatalogue, NOW);
    expect(fitMessage(tight)).toMatch(/did not fit/);
  });
});
