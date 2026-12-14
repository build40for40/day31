import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Plan } from '@day31/journey';
import { defaultMemoryClient, type MemoryClient, type RitualPeriod } from '../lib/memory/client';
import { createPlanAccepter } from '../lib/routine/acceptPlan';
import {
  DEFAULT_ROUTINE,
  isEmptyPlan,
  routineFromPlan,
  withDone,
  type RoutineLists,
  type RoutineRow,
} from '../lib/routine/fromPlan';

export type { RitualPeriod };
export type RoutineStep = RoutineRow;

const STORAGE_KEY = 'day31.mirror.routine.v2';

export interface RoutinePlanInput {
  /** The live plan. The routine on the rail follows it. */
  plan: Plan;
  /** Claude's plan is on its way: nothing is sent to the server until it settles. */
  loading?: boolean;
  /** False for the standard fallback plan: it shows on the rail but is never stored on the server as the person's routine. Defaults to true. */
  storable?: boolean;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getInitialPeriod(): RitualPeriod {
  const hour = new Date().getHours();
  // Same split as the mirror's main button: morning until 2pm
  return hour >= 4 && hour < 14 ? 'morning' : 'evening';
}

/** Ticks are for today only: a stored set from another day is dropped. */
function loadDone(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date?: string; done?: unknown };
    if (parsed.date !== todayKey() || !Array.isArray(parsed.done)) return new Set();
    return new Set(parsed.done.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function useRoutine(memoryClient: MemoryClient = defaultMemoryClient, planInput?: RoutinePlanInput) {
  const [period, setPeriod] = useState<RitualPeriod>(getInitialPeriod);
  const [done, setDone] = useState<Set<string>>(loadDone);
  // The server copy: only a starting point, used until there is a live plan to show.
  const [remote, setRemote] = useState<RoutineLists | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ date: todayKey(), done: [...done] }));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }, [done]);

  useEffect(() => {
    if (!memoryClient.isRemoteConfigured) return;
    let active = true;
    memoryClient.getRoutines(todayKey()).then((day) => {
      if (!active || !day) return;
      const toRows = (steps: typeof day.morning): RoutineRow[] =>
        steps.map((s) => ({ id: s.id, label: s.label, done: s.done }));
      setRemote({ morning: toRows(day.morning), evening: toRows(day.evening) });
      const serverDone = [...day.morning, ...day.evening].filter((s) => s.done).map((s) => s.id);
      if (serverDone.length > 0) setDone((prev) => new Set([...prev, ...serverDone]));
    });
    return () => {
      active = false;
    };
  }, [memoryClient]);

  const plan = planInput?.plan;
  const planLoading = planInput?.loading ?? false;
  const storable = planInput?.storable ?? true;
  const livePlan = plan && !isEmptyPlan(plan) ? plan : null;

  // While Claude is building the first plan, `plan` has concerns but no steps yet: hold the rows already on the rail.
  const building = planLoading && livePlan !== null && livePlan.steps.length === 0;
  const lastRows = useRef<RoutineLists | null>(null);
  const routines = useMemo<RoutineLists>(() => {
    if (building && lastRows.current) return withDone(lastRows.current, done);
    if (plan && livePlan && !building) return routineFromPlan(plan, done);
    return withDone(remote ?? DEFAULT_ROUTINE, done);
  }, [plan, livePlan, building, remote, done]);
  lastRows.current = routines;

  // Signed in: keep the server routines matching the live plan.
  const accepter = useMemo(
    () =>
      memoryClient.isRemoteConfigured
        ? createPlanAccepter(
            (body) => memoryClient.acceptPlan(body, todayKey()),
            (result) => {
              const serverDone = [...result.routines.morning, ...result.routines.evening]
                .filter((s) => s.done)
                .map((s) => s.id);
              if (serverDone.length > 0) setDone((prev) => new Set([...prev, ...serverDone]));
            },
          )
        : null,
    [memoryClient],
  );
  useEffect(() => {
    if (!accepter) return;
    if (livePlan && storable) accepter.submit(livePlan, planLoading || building);
    return () => accepter.cancel();
  }, [accepter, livePlan, planLoading, storable]);

  const toggleStep = useCallback(
    (stepId: string) => {
      const nextDone = !done.has(stepId);
      setDone((prev) => {
        const next = new Set(prev);
        if (nextDone) next.add(stepId);
        else next.delete(stepId);
        return next;
      });
      void memoryClient.toggleRoutineCompletion(todayKey(), period, stepId, nextDone);
    },
    [memoryClient, period, done],
  );

  const steps = routines[period];
  const completedCount = steps.filter((s) => s.done).length;

  return {
    period,
    setPeriod,
    steps,
    completedCount,
    totalCount: steps.length,
    toggleStep,
    /** True when the rows come from the person's plan rather than the starter routine. */
    followsPlan: livePlan !== null,
  };
}
