import { listConcerns, normaliseConcern, type Catalogue } from '@day31/catalogue';
import type { Concern, ConcernId, Plan, PlanConstraints } from '@day31/journey';
import { buildPlan } from '@day31/plan';
import { NOT_MEDICAL_ADVICE_NOTE, SEE_A_PROFESSIONAL_NOTE, checkGuardrails } from '@day31/voice';

/**
 * The "pick your own concerns" fallback (card 4's analysis isn't needed for
 * the demo to run end to end). Everything here produces the SAME Concern
 * shape card 4's /analyze will return, so the plan builder, the results
 * screen and the routine never know which way a concern arrived. The only
 * difference is `source: 'user'` and `confidence: 1`.
 */

interface ConcernCopy {
  /** Mark true only when the concern is clearly medical: the plan then leads with a pointer to a GP. */
  medical?: boolean;
}

/**
 * Concerns the picker lists first, in this order, and any flagged as medical.
 * The wording is NOT here: a concern is shown by its own name from the
 * catalogue ("Dark circles", "Dry skin"), the same words on every screen.
 */
export const CONCERN_COPY: Readonly<Record<ConcernId, ConcernCopy>> = {
  'dry-skin': {},
  dullness: {},
  'dark-circles': {},
  'uneven-tone': {},
  'fine-lines': {},
  breakouts: {},
  redness: {},
  'dull-skin': {},
  hollowness: {},
  'sagging-skin': {},
  'neck-and-chest': {},
};

/** Shown when an id has no mapping and its humanised form would not pass the guardrails. */
export const GENERIC_LABEL = 'Something I would like to look after';

/** The answer for "nothing to work on". */
export const NOTHING_LABEL = 'Nothing to work on, I just like my routine';

const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "sun-spots" to "Sun spots". */
const humanise = (id: ConcernId): string => sentenceCase(id.replace(/-/g, ' ').trim());

/** A concern's label: its own name from the catalogue, "dark-circles" to "Dark circles". Same words everywhere. */
export function labelFor(id: ConcernId): string {
  const label = humanise(id);
  if (CONCERN_COPY[id]) return label;
  // An id nobody has looked at yet could say anything. Never show wording that breaks our own rules.
  const broken = checkGuardrails(`${label}. ${NOT_MEDICAL_ADVICE_NOTE}`).violations.filter(
    (v) => v.rule !== 'medical-without-professional',
  );
  return label && broken.length === 0 ? label : GENERIC_LABEL;
}

/** A kind sentence for a concern the person picked, always carrying the "not medical advice" note. */
function observationFor(label: string, withProfessional: boolean): string {
  const lead = `You chose "${label}" yourself, so that is where we will start. ${NOT_MEDICAL_ADVICE_NOTE}`;
  return withProfessional ? `${lead} ${SEE_A_PROFESSIONAL_NOTE}` : lead;
}

/** One picked concern as the shared Concern shape. */
export function concernFromPick(rawId: ConcernId): Concern {
  const id = normaliseConcern(rawId);
  const label = labelFor(id);
  const flagged = CONCERN_COPY[id]?.medical === true;
  let observation = observationFor(label, flagged);
  let seeAProfessional = flagged;
  // An unmapped id that reads as medical (say "eczema") needs the GP pointer too.
  if (!flagged && checkGuardrails(observation).violations.some((v) => v.rule === 'medical-without-professional')) {
    observation = observationFor(label, true);
    seeAProfessional = true;
  }
  return { id, label, confidence: 1, observation, source: 'user', seeAProfessional };
}

/**
 * The same concern, with the pointer to a GP or dermatologist added. Used when
 * the person's own words sounded medical ("tell me in your own words"): the
 * plan builder then leads with the professional rung and never promises a product fixes it.
 */
export function withProfessionalPointer(concern: Concern): Concern {
  if (concern.seeAProfessional) return concern;
  return { ...concern, seeAProfessional: true, observation: observationFor(concern.label, true) };
}

/** Normalised, de-duplicated Concern[] for the picked ids, in pick order. Blank ids are dropped. */
export function concernsFromPicks(pickedIds: readonly ConcernId[]): Concern[] {
  const seen = new Set<ConcernId>();
  const concerns: Concern[] = [];
  for (const raw of pickedIds) {
    const id = normaliseConcern(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    concerns.push(concernFromPick(id));
  }
  return concerns;
}

export interface PickerOption {
  id: ConcernId;
  label: string;
}

/** The tappable list: every concern in the catalogue, mapped ones first in the order above, the rest sorted. */
export function pickerOptions(catalogue: Catalogue): PickerOption[] {
  const ids = listConcerns(catalogue);
  const mappedOrder = Object.keys(CONCERN_COPY);
  const rank = (id: ConcernId) => {
    const i = mappedOrder.indexOf(id);
    return i === -1 ? mappedOrder.length : i;
  };
  return [...ids]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((id) => ({ id, label: labelFor(id) }));
}

/* ------------------------------------------------------------------ */
/* Picker state: a tiny pure reducer so the hook is easy to test       */
/* ------------------------------------------------------------------ */

export interface PickerState {
  picked: ConcernId[];
  /** "Nothing to work on" is a valid answer, and excludes every concern. */
  nothing: boolean;
}

export const EMPTY_PICKS: PickerState = { picked: [], nothing: false };

export type PickerAction =
  | { type: 'toggle'; id: ConcernId }
  /** Adds ids that are not picked yet, keeping everything already picked. Used by "in your own words". */
  | { type: 'add'; ids: readonly ConcernId[] }
  | { type: 'nothing' }
  | { type: 'clear' };

export function pickerReducer(state: PickerState, action: PickerAction): PickerState {
  switch (action.type) {
    case 'toggle': {
      const picked = state.picked.includes(action.id)
        ? state.picked.filter((id) => id !== action.id)
        : [...state.picked, action.id];
      return { picked, nothing: false };
    }
    case 'add': {
      const fresh = action.ids.filter((id, i) => id && !state.picked.includes(id) && action.ids.indexOf(id) === i);
      return fresh.length === 0 ? state : { picked: [...state.picked, ...fresh], nothing: false };
    }
    case 'nothing':
      return state.nothing ? EMPTY_PICKS : { picked: [], nothing: true };
    case 'clear':
      return EMPTY_PICKS;
  }
}

/** True once the person has said something: at least one concern, or "nothing to work on". */
export const hasAnswered = (state: PickerState): boolean => state.nothing || state.picked.length > 0;

/**
 * Picks plus sliders to a Plan, through the real plan builder. An empty pick
 * gives the builder's empty plan (no steps, a check-in in a couple of weeks).
 */
export function planFromPicks(
  state: PickerState,
  constraints: PlanConstraints,
  catalogue: Catalogue,
  now?: Date,
): Plan {
  return planFromConcerns(concernsFromPicks(state.picked), constraints, catalogue, now);
}

/** Any Concern[] (picked, or from card 4's analysis) to a Plan. */
export function planFromConcerns(
  concerns: Concern[],
  constraints: PlanConstraints,
  catalogue: Catalogue,
  now?: Date,
): Plan {
  return buildPlan({ concerns, constraints, useSpare: true }, catalogue, now);
}
