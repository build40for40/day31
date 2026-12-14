import type { Plan, PlanStep, RoutinePeriod } from '@day31/journey';

/**
 * Pure helpers behind PlanPreview. STAND-IN: goes when Lawrence's results
 * screen (card 8) replaces PlanPreview.
 */

export { formatGBP, formatMinutes } from './format';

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

export type Effort = 'Light' | 'Steady' | 'Full';

/** How much there is to do each day, in a word: Light, Steady or Full. Conversations with a professional take no daily time and do not count. */
export function effortOf(plan: Plan): Effort {
  const daily = plan.steps.filter((s) => s.minutesPerDay > 0).length;
  if (daily <= 3) return 'Light';
  return daily <= 6 ? 'Steady' : 'Full';
}

/** The things to buy, cheapest habits excluded (free steps), in plan order. */
export function itemsToBuy(plan: Plan): PlanStep[] {
  return plan.steps.filter((s) => s.costGBP > 0);
}
