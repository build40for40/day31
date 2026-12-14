import type { Plan } from '@day31/journey';

import { planTodos, type RoutinePeriodName } from './fromPlan';

export const ACCEPT_DEBOUNCE_MS = 800;

/** What POST /plan/accept expects: a Plan where every step has period morning or evening and is a real to-do. */
export type AcceptBody = Omit<Plan, 'steps'> & { steps: Array<Omit<Plan['steps'][number], 'period'> & { period: RoutinePeriodName }> };

/** The plan as the Worker will take it: only to-do steps, each in morning or evening, totals to match. */
export function planForAccept(plan: Plan): AcceptBody {
  const steps = planTodos(plan).map(({ step, period }) => ({ ...step, period }));
  return {
    ...plan,
    steps,
    totalMinutesPerDay: steps.reduce((n, s) => n + s.minutesPerDay, 0),
    totalCostGBP: steps.reduce((n, s) => n + s.costGBP, 0),
  };
}

/** Identity of what the server would store, ignoring createdAt, so a rebuild that changes nothing is not re-sent. */
export function acceptSignature(plan: Plan): string {
  const body = planForAccept(plan);
  return JSON.stringify([
    body.constraints,
    body.concerns.map((c) => c.id),
    body.steps.map((s) => [s.entryId, s.period, s.name, s.why]),
  ]);
}

export interface PlanAccepter {
  /** Offer the current plan. `loading` true means a better plan is on its way: nothing is sent until it settles. */
  submit: (plan: Plan, loading: boolean) => void;
  cancel: () => void;
}

/**
 * Debounces sending the plan to the server. Sends only when what the server would store changed
 * since the last send, never while the model plan is loading (so the intermediate catalogue plan
 * does not overwrite a better one), and hands back only the newest response. A failed send is
 * forgotten, so the next change tries again; it is never an error to the person.
 */
export function createPlanAccepter<R>(
  send: (body: AcceptBody) => Promise<R | null>,
  onResult: (result: R) => void,
  debounceMs: number = ACCEPT_DEBOUNCE_MS,
): PlanAccepter {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  let lastSent: string | null = null;

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  return {
    submit(plan, loading) {
      clear();
      if (loading) return;
      const signature = acceptSignature(plan);
      if (signature === lastSent) return;
      timer = setTimeout(() => {
        timer = undefined;
        const id = ++seq;
        lastSent = signature;
        void send(planForAccept(plan))
          .then((result) => {
            if (result === null) {
              if (id === seq && lastSent === signature) lastSent = null;
              return;
            }
            if (id === seq) onResult(result);
          })
          .catch(() => {
            if (id === seq && lastSent === signature) lastSent = null;
          });
      }, debounceMs);
    },
    cancel() {
      clear();
    },
  };
}
