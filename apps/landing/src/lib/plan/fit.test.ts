import { describe, expect, it } from 'vitest';
import { devCatalogue } from '@day31/catalogue/active';
import type { Plan, PlanConstraints } from '@day31/journey';
import { checkGuardrails } from '@day31/voice';

import { planFromPicks } from '../concerns/picker';
import { BUDGET_RANGE, MINUTES_RANGE, fitMessage, roundedShare } from './fit';

const NOW = new Date('2026-12-14T09:00:00.000Z');
const PICKS = { picked: ['dry-skin', 'dullness', 'breakouts'], nothing: false };
const plan = (constraints: PlanConstraints, picked = PICKS.picked): Plan =>
  planFromPicks({ picked, nothing: false }, constraints, devCatalogue, NOW);

describe('fitMessage', () => {
  it('says nothing before there is a plan', () => {
    expect(fitMessage(planFromPicks({ picked: [], nothing: false }, { minutesPerDay: 10, budgetGBP: 30 }, devCatalogue, NOW))).toBeNull();
  });

  it('says so warmly when everything fits', () => {
    const p = plan({ minutesPerDay: 60, budgetGBP: 500 });
    expect(p.fit?.fitsEverything).toBe(true);
    expect(fitMessage(p)).toMatch(/^All of this fits in 60 minutes a day and £500\. Nothing to give up\.$/);
  });

  it('says what you keep and what waits when time is tight', () => {
    const p = plan({ minutesPerDay: 5, budgetGBP: 500 });
    expect(p.fit?.dropped.some((d) => d.reason === 'minutes')).toBe(true);
    const msg = fitMessage(p) as string;
    expect(msg).toMatch(/^With 5 minutes a day you will keep about \d+% of this\./);
    expect(msg).toMatch(/another day/);
    expect(msg).not.toMatch(/£/);
  });

  it('talks about money when budget is what runs out', () => {
    const p = plan({ minutesPerDay: 60, budgetGBP: 1 });
    expect(p.fit?.dropped.length).toBeGreaterThan(0);
    expect(p.fit?.dropped.every((d) => d.reason === 'budget')).toBe(true);
    expect(fitMessage(p)).toMatch(/^With £1 you will keep about \d+% of this\./);
  });

  it('treats zero budget as habits only, never as a shortfall of the person', () => {
    const p = plan({ minutesPerDay: 60, budgetGBP: 0 });
    expect(p.steps.every((s) => s.costGBP === 0)).toBe(true);
    expect(fitMessage(p)).toMatch(/^With a habits only budget you will keep about/);
  });

  it('is gentle when zero minutes means nothing daily', () => {
    const p = plan({ minutesPerDay: 0, budgetGBP: 30 });
    expect(p.totalMinutesPerDay).toBe(0);
    const msg = fitMessage(p) as string;
    expect(msg).toMatch(/nothing daily to do, and that is fine/);
    expect(msg).not.toMatch(/%/);
  });

  it('only mentions unknown picks when nothing was dropped', () => {
    const p = plan({ minutesPerDay: 60, budgetGBP: 500 }, ['dry-skin', 'not-in-the-catalogue']);
    expect(p.fit?.dropped).toHaveLength(0);
    expect(p.fit?.unknownConcerns).toEqual(['not-in-the-catalogue']);
    expect(fitMessage(p)).toMatch(/Nothing to give up\. We have no steps for one of your picks yet\.$/);
  });

  it('never rounds a partial plan to 0% or 100%', () => {
    expect(roundedShare(0.99)).toBe(95);
    expect(roundedShare(0.01)).toBe(5);
    expect(roundedShare(0.8)).toBe(80);
    expect(roundedShare(0.83)).toBe(85);
  });

  it('falls back to counting steps when a dropped name would need a medical note', () => {
    const base = plan({ minutesPerDay: 5, budgetGBP: 500 });
    const fit = base.fit as NonNullable<Plan['fit']>;
    const edited: Plan = { ...base, fit: { ...fit, dropped: [{ ...fit.dropped[0], name: 'Dry skin night repair' }] } };
    const msg = fitMessage(edited) as string;
    expect(msg).toMatch(/one step to leave for another day/);
    expect(checkGuardrails(msg).ok).toBe(true);
  });

  it('passes the voice guardrails for every slider position', () => {
    for (let m = MINUTES_RANGE.min; m <= MINUTES_RANGE.max; m += MINUTES_RANGE.step) {
      for (let b = BUDGET_RANGE.min; b <= BUDGET_RANGE.max; b += BUDGET_RANGE.step) {
        for (const picked of [PICKS.picked, ['dry-skin'], ['breakouts', 'nope']]) {
          const msg = fitMessage(plan({ minutesPerDay: m, budgetGBP: b }, picked));
          if (msg === null) continue;
          const result = checkGuardrails(msg);
          expect(result.violations, `${m} min, £${b}: ${msg}`).toEqual([]);
        }
      }
    }
  });
});

describe('moving the sliders changes the plan', () => {
  it('more minutes never keep less, and fewer minutes drop steps', () => {
    const tight = plan({ minutesPerDay: 5, budgetGBP: 500 });
    const roomy = plan({ minutesPerDay: 30, budgetGBP: 500 });
    expect(roomy.steps.length).toBeGreaterThanOrEqual(tight.steps.length);
    expect(roomy.totalMinutesPerDay).toBeGreaterThanOrEqual(tight.totalMinutesPerDay);
    expect(tight.totalMinutesPerDay).toBeLessThanOrEqual(5);
    expect(roomy.fit?.keptShare ?? 0).toBeGreaterThanOrEqual(tight.fit?.keptShare ?? 0);
  });

  it('a bigger budget buys more, and zero is habits only', () => {
    const free = plan({ minutesPerDay: 30, budgetGBP: 0 });
    const spend = plan({ minutesPerDay: 30, budgetGBP: 150 });
    expect(free.totalCostGBP).toBe(0);
    expect(spend.totalCostGBP).toBeGreaterThan(0);
    expect(spend.totalCostGBP).toBeLessThanOrEqual(150);
    expect(spend.steps.length).toBeGreaterThan(free.steps.length);
  });

  it('zero minutes leaves no daily time', () => {
    expect(plan({ minutesPerDay: 0, budgetGBP: 150 }).totalMinutesPerDay).toBe(0);
  });
});
