import { useCallback, useMemo, useReducer, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Concern, type ConcernId, type Plan, type PlanConstraints } from '@day31/journey';
import { isPlaceholderCatalogue } from '@day31/plan';

import {
  EMPTY_PICKS,
  concernsFromPicks,
  hasAnswered,
  pickerOptions,
  pickerReducer,
  planFromConcerns,
  withProfessionalPointer,
  type PickerOption,
} from '../lib/concerns/picker';

export interface UsePlanResult {
  /** The tappable concerns, from the active catalogue. */
  options: PickerOption[];
  picked: ConcernId[];
  /** "Nothing to work on" was chosen. */
  nothing: boolean;
  /** At least one concern or "nothing": enough to build a plan. */
  answered: boolean;
  /** The picks as the shared Concern shape (source "user"). Card 4's analysis will fill the same shape. */
  concerns: Concern[];
  /**
   * Card 4's hook: pass the analysis' Concern[] to plan from those instead
   * of the picks. Pass null to go back to the picks.
   */
  setConcerns: (concerns: Concern[] | null) => void;
  togglePick: (id: ConcernId) => void;
  /**
   * "Tell me in your own words": pre-select these ids, keeping what is already picked. With
   * seeAProfessional, the concerns the person's words led to lead with the pointer to a GP.
   */
  addPicks: (ids: readonly ConcernId[], seeAProfessional?: boolean) => void;
  toggleNothing: () => void;
  clearPicks: () => void;
  /**
   * The time and budget sliders (card 7). Defaults until they plug in:
   * call setConstraints from the slider and the plan rebuilds by itself.
   */
  constraints: PlanConstraints;
  setConstraints: (constraints: PlanConstraints) => void;
  /** The plan for the current picks and constraints, memoised. */
  plan: Plan;
  /** True when the catalogue is dummy content, so the UI shows a "Demo data" badge. */
  placeholder: boolean;
}

/**
 * Holds the concerns the person picked and the plan constraints, and builds
 * the plan with the active catalogue. Card 4's analysis can later feed the
 * same Concern[] in place of the picks; card 7 plugs sliders into
 * setConstraints; card 9 reads `plan`.
 */
export function usePlan(): UsePlanResult {
  const [picks, dispatch] = useReducer(pickerReducer, EMPTY_PICKS);
  const [constraints, setConstraints] = useState<PlanConstraints>(DEFAULT_CONSTRAINTS);

  const [supplied, setConcerns] = useState<Concern[] | null>(null);
  // Concern ids whose wording (in the free text box) sounded medical.
  const [flagged, setFlagged] = useState<ConcernId[]>([]);

  const options = useMemo(() => pickerOptions(activeCatalogue), []);
  const concerns = useMemo(
    () =>
      supplied ??
      concernsFromPicks(picks.picked).map((c) => (flagged.includes(c.id) ? withProfessionalPointer(c) : c)),
    [supplied, picks.picked, flagged],
  );
  // createdAt is stamped when the inputs change, not on every render.
  const plan = useMemo(() => planFromConcerns(concerns, constraints, activeCatalogue), [concerns, constraints]);

  const togglePick = useCallback((id: ConcernId) => dispatch({ type: 'toggle', id }), []);
  const addPicks = useCallback((ids: readonly ConcernId[], seeAProfessional = false) => {
    dispatch({ type: 'add', ids });
    if (seeAProfessional) setFlagged((current) => [...new Set([...current, ...ids])]);
  }, []);
  const toggleNothing = useCallback(() => dispatch({ type: 'nothing' }), []);
  const clearPicks = useCallback(() => {
    dispatch({ type: 'clear' });
    setFlagged([]);
  }, []);

  return {
    options,
    picked: picks.picked,
    nothing: picks.nothing,
    answered: supplied !== null || hasAnswered(picks),
    concerns,
    setConcerns,
    togglePick,
    addPicks,
    toggleNothing,
    clearPicks,
    constraints,
    setConstraints,
    plan,
    placeholder: isPlaceholderCatalogue(activeCatalogue),
  };
}
