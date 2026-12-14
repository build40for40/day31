import type { Plan } from '@day31/journey';

import type { LlmPlanInput, LlmPlanner } from './llmPlan';

export const REFINE_DEBOUNCE_MS = 600;

export interface RefinerState {
  /** True from the moment a request is queued until it settles or is cancelled. */
  loading: boolean;
  /** The key the plan was made for, or null when there is no model plan. */
  key: string | null;
  /** The key of a request that failed, so the caller can fall back for exactly that input. */
  failedKey?: string;
  plan: Plan | null;
  /** True when the request settled with no usable plan (the model failed), as opposed to being cancelled. */
  failed?: boolean;
  /** The plan's short summary from the model, when it wrote one. */
  summary?: string;
}

export interface PlanRefiner {
  /** Queue a request for this input. Replaces any queued or in flight one. */
  request: (key: string, input: LlmPlanInput, immediate?: boolean) => void;
  /** Drop anything queued or in flight. Never touches a plan already delivered. */
  cancel: () => void;
}

/**
 * Debounces and sequences calls to the model planner so an old answer never
 * overwrites a newer one: every request bumps a counter and an answer is only
 * delivered if it is still the latest. Failures settle with no plan and `failed` set, so the
 * caller can fall back to the standard plan. Plain functions, so it tests without React.
 */
export function createPlanRefiner(
  planner: LlmPlanner,
  onState: (state: RefinerState) => void,
  debounceMs: number = REFINE_DEBOUNCE_MS,
): PlanRefiner {
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;

  const stop = () => {
    latest += 1;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    controller?.abort();
    controller = undefined;
  };

  const run = async (id: number, key: string, input: LlmPlanInput, ctl: AbortController) => {
    let plan: Plan | null = null;
    let summary: string | undefined;
    try {
      const result = await planner(input, ctl.signal);
      plan = result?.plan ?? null;
      summary = result?.summary;
    } catch {
      plan = null;
    }
    if (id !== latest) return;
    controller = undefined;
    onState({ loading: false, key: plan ? key : null, plan, failed: plan === null, ...(plan === null ? { failedKey: key } : {}), ...(summary ? { summary } : {}) });
  };

  return {
    request(key, input, immediate = false) {
      stop();
      const id = latest;
      onState({ loading: true, key: null, plan: null });
      const start = () => {
        timer = undefined;
        const ctl = new AbortController();
        controller = ctl;
        void run(id, key, input, ctl);
      };
      if (immediate) start();
      else timer = setTimeout(start, debounceMs);
    },
    cancel() {
      stop();
      onState({ loading: false, key: null, plan: null });
    },
  };
}
