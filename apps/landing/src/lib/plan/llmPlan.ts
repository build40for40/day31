import type { Concern, Plan, PlanConstraints } from '@day31/journey';

import { MAX_PLAN_CONCERNS } from './limits';

export const PLAN_PATH = '/plan/build';

export interface LlmPlanInput {
  concerns: Concern[];
  constraints: PlanConstraints;
}

export interface LlmPlanResult {
  plan: Plan;
  /** One optional kind line from the model, already through the guardrails on the server. */
  note?: string;
}

/** Asks the route for a plan. Resolves null on any problem: the caller keeps the catalogue plan. */
export type LlmPlanner = (input: LlmPlanInput, signal?: AbortSignal) => Promise<LlmPlanResult | null>;

export interface LlmPlannerConfig {
  /** Base URL of the day31 API. Defaults to the same origin. */
  baseUrl?: string;
  isAuthenticated: boolean;
  getAccessToken?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * Checks the route's answer has the shape the screens read, and puts the
 * person's own concerns back on it (the route only echoes a cleaned copy).
 * Anything unexpected is null.
 */
export function parseLlmPlan(body: unknown, input: LlmPlanInput): LlmPlanResult | null {
  if (!body || typeof body !== 'object') return null;
  const { plan, note } = body as { plan?: Partial<Plan>; note?: unknown };
  if (!plan || typeof plan !== 'object') return null;
  if (!Array.isArray(plan.steps) || plan.steps.length === 0 || !Array.isArray(plan.learnMore)) return null;
  if (!isNumber(plan.totalMinutesPerDay) || !isNumber(plan.totalCostGBP) || !isNumber(plan.checkInAfterDays)) return null;
  if (typeof plan.createdAt !== 'string' || typeof plan.leadsWithProfessional !== 'boolean') return null;
  const stepsOk = plan.steps.every(
    (s) =>
      s &&
      typeof s.entryId === 'string' &&
      typeof s.name === 'string' &&
      typeof s.why === 'string' &&
      Array.isArray(s.concerns) &&
      isNumber(s.minutesPerDay) &&
      isNumber(s.costGBP),
  );
  if (!stepsOk) return null;
  const full: Plan = { ...(plan as Plan), concerns: input.concerns, constraints: { ...input.constraints } };
  return typeof note === 'string' && note ? { plan: full, note } : { plan: full };
}

/**
 * The model plan client. The route needs a signed in session, so guests get
 * undefined and make no network call. Every failure, including a 401, a 503
 * (no key, Claude down, a bad answer) and a timeout, resolves null: the person
 * never sees an error for this.
 */
export function createLlmPlanner(config: LlmPlannerConfig): LlmPlanner | undefined {
  if (!config.isAuthenticated || !config.getAccessToken) return undefined;
  const base = (config.baseUrl ?? '/day31/api').replace(/\/+$/, '');
  const doFetch = config.fetchImpl ?? ((input, init) => fetch(input, init));
  const getToken = config.getAccessToken;

  return async (input, signal) => {
    if (input.concerns.length === 0 || input.concerns.length > MAX_PLAN_CONCERNS) return null;
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort);
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 30_000);
    try {
      const token = await getToken();
      if (!token) return null;
      const response = await doFetch(`${base}${PLAN_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          concerns: input.concerns.map((c) => ({ id: c.id, label: c.label, seeAProfessional: c.seeAProfessional, confidence: c.confidence })),
          constraints: input.constraints,
        }),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return parseLlmPlan(await response.json(), input);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
}
