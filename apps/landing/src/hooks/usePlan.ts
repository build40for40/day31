import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Concern, type ConcernId, type Plan, type PlanConstraints } from '@day31/journey';
import { isPlaceholderCatalogue } from '@day31/plan';

import type { PlanIntent } from './useFreeText';
import { createLlmPlanner, type LlmPlanInput } from '../lib/plan/llmPlan';
import { choosePlan, type PlanStatus } from '../lib/plan/choose';
import { createPlanRefiner } from '../lib/plan/refine';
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

export interface UsePlanOptions {
  /** Guests and signed in people both ask Claude (guests through a rate limit). */
  isAuthenticated?: boolean;
  getAccessToken?: () => Promise<string | null>;
  /** Ask Claude for the plan. Pass true once the person has asked for it (the plan screen is open). */
  refine?: boolean;
}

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
  addPicks: (ids: readonly ConcernId[], seeAProfessional?: boolean, intent?: PlanIntent) => void;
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
  /** 'model' when the plan was written by Claude (also while a newer one is loading), else 'catalogue', the hidden fallback builder. */
  source: 'model' | 'catalogue';
  /**
   * 'idle': nothing picked yet. 'loading': Claude is building the plan (the previous Claude plan, if there is one
   * for these concerns, stays in `plan`, otherwise `plan` has no steps yet). 'model': Claude's plan for exactly
   * these inputs. 'fallback': Claude failed, so `plan` is the standard catalogue plan.
   */
  status: PlanStatus;
  /** True while Claude's plan is being fetched. */
  loading: boolean;
  /** The model's short summary of the approach, when the plan came from the model and it wrote one. */
  summary?: string;
  /** True when the catalogue is dummy content, so the UI shows a "Demo data" badge. */
  placeholder: boolean;
}

/** The concerns key a Claude plan was made for, read back from the plan's own concerns. */
function modelResultConcerns(plan: Plan): string {
  return JSON.stringify(plan.concerns.map((c) => [c.id, c.seeAProfessional]));
}

/**
 * Holds the concerns the person picked and the plan constraints, and builds
 * the plan with the active catalogue. Card 4's analysis can later feed the
 * same Concern[] in place of the picks; card 7 plugs sliders into
 * setConstraints; card 9 reads `plan`.
 */
export function usePlan(planOptions: UsePlanOptions = {}): UsePlanResult {
  const { isAuthenticated = false, getAccessToken, refine = false } = planOptions;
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
  const catalogueRoute = useMemo(() => planFromConcerns(concerns, constraints, activeCatalogue), [concerns, constraints]);

  // Claude writes the plan. The catalogue plan above is only the hidden fallback for when Claude fails. The last
  // Claude plan is kept while a new one loads (shown dimmed), so the catalogue plan never flashes in between.
  const [modelResult, setModelResult] = useState<{ key: string; plan: Plan; summary?: string } | null>(null);
  // The input key of a request that failed. The standard plan is shown for exactly that input.
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // What the person said in their own words, kept for the planner.
  const [intent, setIntent] = useState<PlanIntent | null>(null);
  const [loading, setLoading] = useState(false);
  const concernsKey = useMemo(() => JSON.stringify(concerns.map((c) => [c.id, c.seeAProfessional])), [concerns]);
  const inputKey = useMemo(
    () =>
      JSON.stringify([
        concerns.map((c) => [c.id, c.label, c.seeAProfessional, c.confidence]),
        constraints.minutesPerDay,
        constraints.budgetGBP,
        intent?.words ?? '',
        intent?.priorities ?? [],
        intent?.reflection ?? '',
      ]),
    [concerns, constraints, intent],
  );
  const planner = useMemo(() => createLlmPlanner({ isAuthenticated, getAccessToken }), [isAuthenticated, getAccessToken]);
  const refiner = useMemo(
    () =>
      planner
        ? createPlanRefiner(planner, (state) => {
            setLoading(state.loading);
            if (state.plan && state.key) {
              setModelResult({ key: state.key, plan: state.plan, summary: state.summary });
              setFailedKey(null);
            } else if (state.failed && state.failedKey) setFailedKey(state.failedKey);
          })
        : null,
    [planner],
  );
  const latest = useRef<LlmPlanInput>({ concerns, constraints });
  latest.current = {
    concerns,
    constraints,
    ...(intent ? { words: intent.words, priorities: intent.priorities, ...(intent.reflection ? { reflection: intent.reflection } : {}) } : {}),
  };
  const requestedWhileOpen = useRef(false);
  const modelKey = modelResult?.key;

  useEffect(() => {
    if (!refine || !refiner || concerns.length === 0) {
      refiner?.cancel();
      if (!refine) {
        requestedWhileOpen.current = false;
        // Reopening the plan screen is a fresh chance: a plan that failed earlier is asked for again.
        setFailedKey(null);
      }
      return;
    }
    if (modelKey === inputKey || failedKey === inputKey) return;
    // The first ask goes straight away. After that it waits for the sliders to settle.
    refiner.request(inputKey, latest.current, !requestedWhileOpen.current);
    requestedWhileOpen.current = true;
    return () => refiner.cancel();
  }, [refine, refiner, inputKey, modelKey, failedKey, concerns.length]);

  const exact = modelResult !== null && modelResult.key === inputKey;
  const pending = useMemo<Plan>(
    () => ({ ...catalogueRoute, steps: [], learnMore: [], totalMinutesPerDay: 0, totalCostGBP: 0 }),
    [catalogueRoute],
  );
  const { status, plan, fromModel } = choosePlan({
    hasConcerns: concerns.length > 0,
    exact,
    // A previous Claude plan for the same concerns stays on screen while the new one loads.
    sameConcerns: modelResult !== null && modelResultConcerns(modelResult.plan) === concernsKey,
    failedHere: !exact && failedKey === inputKey,
    lastOutcomeFailed: failedKey !== null,
    model: modelResult?.plan ?? null,
    catalogue: catalogueRoute,
    pending,
  });

  const togglePick = useCallback((id: ConcernId) => dispatch({ type: 'toggle', id }), []);
  const addPicks = useCallback((ids: readonly ConcernId[], seeAProfessional = false, withIntent?: PlanIntent) => {
    dispatch({ type: 'add', ids });
    if (withIntent) setIntent(withIntent);
    if (seeAProfessional) setFlagged((current) => [...new Set([...current, ...ids])]);
  }, []);
  const toggleNothing = useCallback(() => dispatch({ type: 'nothing' }), []);
  const clearPicks = useCallback(() => {
    dispatch({ type: 'clear' });
    setFlagged([]);
    setIntent(null);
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
    source: fromModel ? 'model' : 'catalogue',
    status,
    summary: fromModel && modelResult ? modelResult.summary : undefined,
    // Building the plan, including the moment before a request starts (the plan screen is not open yet).
    loading: status === 'loading' || loading,
    placeholder: isPlaceholderCatalogue(activeCatalogue),
  };
}
