import type { Plan, PlanStep } from '@day31/journey';

export type RoutinePeriodName = 'morning' | 'evening';

/** One tickable row on the left rail. `minutes` and `hint` only come from a plan. */
export interface RoutineRow {
  id: string;
  label: string;
  done: boolean;
  minutes?: number;
  /** Short "for <concern>" hint. */
  hint?: string;
}

export type RoutineLists = Record<RoutinePeriodName, RoutineRow[]>;

/** Mirrors the server: a routine holds at most this many steps a period. */
export const MAX_ROWS_PER_PERIOD = 20;
const MAX_ID_CHARS = 64;
const EVENING_WORD = /\b(night|evening|bedtime|sleep|pillowcase|renewal|retinoid)\b/i;

export const DEFAULT_ROUTINE: RoutineLists = {
  morning: [
    { id: 'am-cleanse', label: 'Gentle cleanse', done: false },
    { id: 'am-hydrate', label: 'Hydrating serum', done: false },
    { id: 'am-moisturise', label: 'Moisturiser', done: false },
    { id: 'am-spf', label: 'Broad-spectrum SPF', done: false },
  ],
  evening: [
    { id: 'pm-remove', label: 'Dissolve SPF & makeup', done: false },
    { id: 'pm-cleanse', label: 'Calm second cleanse', done: false },
    { id: 'pm-treat', label: 'Barrier or treatment step', done: false },
    { id: 'pm-seal', label: 'Night cream', done: false },
  ],
};

/** Tier 3 (see a professional) and tier 4 (education only) are never to-dos. A step that takes no time is not a tick either. */
export function isTodoStep(step: Pick<PlanStep, 'tier'>): boolean {
  return step.tier < 3;
}

/** Morning and evening stay as they are. "Any time" goes in the morning unless the name says evening or night. */
export function resolvePeriod(step: Pick<PlanStep, 'period' | 'name' | 'entryId'>): RoutinePeriodName {
  if (step.period === 'morning' || step.period === 'evening') return step.period;
  return EVENING_WORD.test(`${step.entryId} ${step.name}`.replace(/-/g, ' ')) ? 'evening' : 'morning';
}

function uniqueId(prefix: 'am' | 'pm', entryId: string, used: Set<string>): string {
  const base = `${prefix}-${entryId.trim()}`.slice(0, MAX_ID_CHARS);
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    const tag = `-${n++}`;
    candidate = `${base.slice(0, MAX_ID_CHARS - tag.length)}${tag}`;
  }
  used.add(candidate);
  return candidate;
}

/** The plan's to-do steps, each with the period it will live in and the id the server will give it (same rule as the Worker). */
export function planTodos(plan: Plan): Array<{ step: PlanStep; period: RoutinePeriodName; id: string }> {
  const used: Record<RoutinePeriodName, Set<string>> = { morning: new Set(), evening: new Set() };
  const counts: Record<RoutinePeriodName, number> = { morning: 0, evening: 0 };
  const out: Array<{ step: PlanStep; period: RoutinePeriodName; id: string }> = [];
  for (const step of plan.steps) {
    if (!isTodoStep(step) || !step.name.trim()) continue;
    const period = resolvePeriod(step);
    if (counts[period] >= MAX_ROWS_PER_PERIOD) continue;
    counts[period] += 1;
    out.push({ step, period, id: uniqueId(period === 'morning' ? 'am' : 'pm', step.entryId, used[period]) });
  }
  return out;
}

function hintFor(plan: Plan, step: PlanStep): string | undefined {
  const names = step.concerns
    .map((id) => plan.concerns.find((c) => c.id === id)?.label?.trim())
    .filter((n): n is string => Boolean(n));
  if (names.length === 0) return undefined;
  return `for ${names[0].toLowerCase()}${names.length > 1 ? ` +${names.length - 1}` : ''}`;
}

/**
 * The two routine lists for a plan. `done` is the set of step ids ticked today: a row is ticked
 * when its stable id (`am-<entryId>` / `pm-<entryId>`) is in it, so ticks follow a step across plan
 * changes and vanish with the step. A plan with no concerns and no steps (nothing picked yet)
 * gives the default routine, so the rail is never empty before the person has said anything.
 */
export function routineFromPlan(plan: Plan, done: ReadonlySet<string>): RoutineLists {
  if (plan.concerns.length === 0 && plan.steps.length === 0) return withDone(DEFAULT_ROUTINE, done);
  const lists: RoutineLists = { morning: [], evening: [] };
  for (const { step, period, id } of planTodos(plan)) {
    lists[period].push({
      id,
      label: step.name.trim(),
      done: done.has(id),
      minutes: step.minutesPerDay > 0 ? step.minutesPerDay : undefined,
      hint: hintFor(plan, step),
    });
  }
  return lists;
}

export function withDone(lists: RoutineLists, done: ReadonlySet<string>): RoutineLists {
  return {
    morning: lists.morning.map((r) => ({ ...r, done: done.has(r.id) })),
    evening: lists.evening.map((r) => ({ ...r, done: done.has(r.id) })),
  };
}

/** True when the plan has no concerns and no steps, so the rail shows the defaults. */
export function isEmptyPlan(plan: Plan): boolean {
  return plan.concerns.length === 0 && plan.steps.length === 0;
}
