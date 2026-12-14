import type { Plan } from '@day31/journey';
import type { Catalogue } from '@day31/catalogue';

export interface PlanDiff {
  added: string[];
  removed: string[];
}

/** Which steps came in and which went out between two plans, by catalogue entry id. */
export function diffPlans(previous: Plan | null, current: Plan): PlanDiff {
  if (!previous) return { added: [], removed: [] };
  const before = new Set(previous.steps.map((s) => s.entryId));
  const after = new Set(current.steps.map((s) => s.entryId));
  return {
    added: current.steps.filter((s) => !before.has(s.entryId)).map((s) => s.entryId),
    removed: previous.steps.filter((s) => !after.has(s.entryId)).map((s) => s.entryId),
  };
}

const steps = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;

/** One plain line about what the sliders just did, or null when the steps did not change. */
export function diffSummary(diff: PlanDiff, previous: Plan | null, current: Plan): string | null {
  const gained = diff.added.length;
  const lost = diff.removed.length;
  if (gained === 0 && lost === 0) return null;
  if (gained > 0 && lost > 0) return `${steps(gained)} added and ${steps(lost)} moved out to fit your sliders`;
  if (gained > 0) {
    const p = previous?.constraints;
    const c = current.constraints;
    const moreTime = !!p && c.minutesPerDay > p.minutesPerDay;
    const moreMoney = !!p && c.budgetGBP > p.budgetGBP;
    const why = moreTime && moreMoney ? ' with your extra time and budget' : moreTime ? ' with your extra time' : moreMoney ? ' with your extra budget' : '';
    return `${gained} more ${gained === 1 ? 'step' : 'steps'}${why}`;
  }
  return `${steps(lost)} ${lost === 1 ? 'waits' : 'wait'} until you have more time or budget`;
}

export interface LearnMoreItem {
  id: string;
  name: string;
  description: string;
}

/** Reading only: the education entries the plan points at, by name and description. Unknown ids are skipped. */
export function learnMoreItems(plan: Plan, catalogue: Catalogue): LearnMoreItem[] {
  const byId = new Map(catalogue.entries.map((e) => [e.id, e] as const));
  return plan.learnMore.flatMap((id) => {
    const e = byId.get(id);
    return e ? [{ id, name: e.name, description: e.description }] : [];
  });
}
