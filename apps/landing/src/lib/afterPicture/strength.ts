import type { Concern, Plan } from '@day31/journey';
import type { ConcernStrength, RefusalReason, RenderInput, RenderableConcern, SkippedConcern, StrengthPlan } from './types';

/**
 * How hard each rung of the ladder is allowed to push. Habits barely move
 * anything on a photo, everyday products a little more, targeted actives the
 * most. Tiers 3 and 4 have no weight at all: they never draw anything.
 */
export const TIER_WEIGHT = { 0: 0.3, 1: 0.55, 2: 0.85 } as const;

/** Never above this, whatever the plan says. Subtle is the whole point. */
export const MAX_STRENGTH = 0.85;

/** Even a step that takes far longer than the check-in shows a hint at the check-in, never nothing. */
export const MIN_TIME_FACTOR = 0.15;

/** Concern ids the local renderer can show honestly. Anything else is skipped, with a reason. */
export const RENDERABLE: readonly RenderableConcern[] = [
  'dry-skin',
  'dull-skin',
  'dark-circles',
  'uneven-tone',
  'breakouts',
  'fine-lines',
];

export const isRenderable = (id: string): id is RenderableConcern => (RENDERABLE as readonly string[]).includes(id);

/** Share of a step's change that has happened by the plan's own check-in day. */
export function timeFactor(timeframeDays: number, daysToChange: number): number {
  if (!Number.isFinite(timeframeDays) || timeframeDays <= 0) return MIN_TIME_FACTOR;
  if (daysToChange <= 0) return 1;
  return Math.min(1, Math.max(MIN_TIME_FACTOR, timeframeDays / daysToChange));
}

/**
 * Plan to per concern strengths. Pure. Only tier 0 to 2 steps count, only
 * for concerns that are not medical looking and that a picture can honestly
 * show. Strength = tier weight x time factor, the strongest step wins (steps
 * never add up), capped at MAX_STRENGTH.
 */
export function strengthsFromPlan(
  plan: Plan,
  catalogue: RenderInput['catalogue'],
  concerns: Concern[] = plan.concerns,
): StrengthPlan {
  const timeframeDays = plan.checkInAfterDays;
  const byId = new Map(catalogue.entries.map((e) => [e.id, e] as const));
  const render: ConcernStrength[] = [];
  const skipped: SkippedConcern[] = [];

  const seen = new Set<string>();
  for (const concern of concerns) {
    if (seen.has(concern.id)) continue;
    seen.add(concern.id);

    if (concern.seeAProfessional) {
      skipped.push({ concern: concern.id, why: 'medical' });
      continue;
    }
    const steps = plan.steps.filter((s) => s.concerns.includes(concern.id));
    if (steps.length === 0) {
      skipped.push({ concern: concern.id, why: 'no-steps' });
      continue;
    }
    const home = steps.filter((s) => s.tier <= 2 && byId.get(s.entryId) && !byId.get(s.entryId)!.educationOnly);
    if (home.length === 0) {
      skipped.push({ concern: concern.id, why: 'tier-3-or-4-only' });
      continue;
    }
    if (!isRenderable(concern.id)) {
      skipped.push({ concern: concern.id, why: 'not-shown-honestly' });
      continue;
    }

    let best: ConcernStrength | null = null;
    for (const step of home) {
      const entry = byId.get(step.entryId)!;
      const tier = step.tier as 0 | 1 | 2;
      const strength = Math.min(MAX_STRENGTH, TIER_WEIGHT[tier] * timeFactor(timeframeDays, entry.daysToChange));
      if (!best || strength > best.strength) {
        best = { concern: concern.id, strength, tier, daysToChange: entry.daysToChange };
      }
    }
    if (best) render.push(best);
  }

  return { timeframeDays, render, skipped };
}

/** Why a plan gets no picture at all, or null when something can be drawn. */
export function refusalFor(strengths: StrengthPlan): RefusalReason | null {
  if (strengths.render.length > 0) return null;
  const why = new Set(strengths.skipped.map((s) => s.why));
  if (why.has('medical') && !why.has('tier-3-or-4-only') && !why.has('no-steps') && !why.has('not-shown-honestly')) {
    return 'medical';
  }
  if (why.has('tier-3-or-4-only') || why.has('no-steps') || why.has('medical')) return 'no-home-steps';
  return 'nothing-renderable';
}
