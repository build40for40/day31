import type { Plan } from '@day31/journey';

export type PlanStatus = 'idle' | 'loading' | 'model' | 'fallback';

export interface ChooseInput {
  hasConcerns: boolean;
  /** Claude's plan is for exactly the current inputs. */
  exact: boolean;
  /** The last Claude plan was made for these same concerns (only the sliders or words moved). */
  sameConcerns: boolean;
  /** The last request failed (for this input, or the last outcome was a failure). */
  failedHere: boolean;
  lastOutcomeFailed: boolean;
  model: Plan | null;
  /** The standard plan, the hidden fallback. */
  catalogue: Plan;
  /** The concerns with no steps yet: the loading state. */
  pending: Plan;
}

export interface Chosen {
  status: PlanStatus;
  plan: Plan;
  /** The plan on screen was written by Claude (including a dimmed previous one while a new one loads). */
  fromModel: boolean;
}

/**
 * Which plan the person sees. Claude's plan is the only preferred path: while it loads the previous Claude plan stays
 * (the screen dims it), or a calm empty loading plan on the first ask. The catalogue plan shows only after a failure,
 * and keeps showing while the next try loads, so it never flashes in between Claude plans.
 */
export function choosePlan(i: ChooseInput): Chosen {
  if (!i.hasConcerns) return { status: 'idle', plan: i.catalogue, fromModel: false };
  if (i.exact && i.model) return { status: 'model', plan: i.model, fromModel: true };
  if (i.failedHere) return { status: 'fallback', plan: i.catalogue, fromModel: false };
  if (i.lastOutcomeFailed) return { status: 'loading', plan: i.catalogue, fromModel: false };
  if (i.sameConcerns && i.model) return { status: 'loading', plan: i.model, fromModel: true };
  return { status: 'loading', plan: i.pending, fromModel: false };
}
