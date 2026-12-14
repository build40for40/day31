import type { Plan, PlanStep, RoutinePeriod } from '@day31/journey';

/**
 * Pure helpers behind PlanPreview. STAND-IN: goes when Lawrence's results
 * screen (card 8) replaces PlanPreview.
 */

export const formatGBP = (n: number): string => (n === 0 ? 'Free' : `£${n.toFixed(2).replace(/\.00$/, '')}`);

export const formatMinutes = (n: number): string => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

const PERIOD_ORDER: readonly RoutinePeriod[] = ['morning', 'any', 'evening'];

export const PERIOD_LABELS: Readonly<Record<RoutinePeriod, string>> = {
  morning: 'Morning',
  any: 'Any time',
  evening: 'Evening',
};

export interface StepGroup {
  period: RoutinePeriod;
  label: string;
  steps: PlanStep[];
  minutes: number;
}

/** Steps grouped by morning, any time, evening. Empty groups are left out. */
export function groupByPeriod(plan: Plan): StepGroup[] {
  return PERIOD_ORDER.map((period) => {
    const steps = plan.steps.filter((s) => s.period === period);
    return { period, label: PERIOD_LABELS[period], steps, minutes: steps.reduce((n, s) => n + s.minutesPerDay, 0) };
  }).filter((g) => g.steps.length > 0);
}

/**
 * A kind line about what did not fit the sliders, or null when everything did.
 * Never says anything is wrong with the person: it is about the time and money.
 */
export function fitMessage(plan: Plan): string | null {
  const fit = plan.fit;
  if (!fit || fit.fitsEverything) return null;
  const parts: string[] = [];
  if (fit.dropped.length > 0) {
    const n = fit.dropped.length;
    parts.push(
      `${n} ${n === 1 ? 'step' : 'steps'} did not fit in ${formatMinutes(plan.constraints.minutesPerDay)} and ${formatGBP(plan.constraints.budgetGBP)}, so you will get about ${Math.round(fit.keptShare * 100)}% of the plan to start with.`,
    );
  }
  if (fit.unknownConcerns.length > 0) {
    parts.push('We have no steps for one of your picks yet.');
  }
  return parts.join(' ');
}
