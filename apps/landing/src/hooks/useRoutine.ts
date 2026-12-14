import { useCallback, useEffect, useState } from 'react';
import { defaultMemoryClient, type MemoryClient, type RitualPeriod } from '../lib/memory/client';

export type { RitualPeriod };

export interface RoutineStep {
  id: string;
  label: string;
  done: boolean;
}

type RoutineMap = Record<RitualPeriod, RoutineStep[]>;

const STORAGE_KEY = 'day31.mirror.routine.v1';

const DEFAULT_ROUTINE: RoutineMap = {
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

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getInitialPeriod(): RitualPeriod {
  const hour = new Date().getHours();
  return hour >= 5 && hour < 17 ? 'morning' : 'evening';
}

function loadRoutine(): RoutineMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ROUTINE;
    const parsed = JSON.parse(raw) as Partial<RoutineMap>;
    return {
      morning: Array.isArray(parsed.morning)
        ? parsed.morning
        : DEFAULT_ROUTINE.morning,
      evening: Array.isArray(parsed.evening)
        ? parsed.evening
        : DEFAULT_ROUTINE.evening,
    };
  } catch {
    return DEFAULT_ROUTINE;
  }
}

export function useRoutine(memoryClient: MemoryClient = defaultMemoryClient) {
  const [period, setPeriod] = useState<RitualPeriod>(getInitialPeriod);
  const [routines, setRoutines] = useState<RoutineMap>(loadRoutine);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(routines));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }, [routines]);

  useEffect(() => {
    if (!memoryClient.isRemoteConfigured) return;
    let active = true;
    memoryClient.getRoutines(todayKey()).then((remote) => {
      if (!active || !remote) return;
      setRoutines({
        morning: remote.morning.map((s) => ({ id: s.id, label: s.label, done: s.done })),
        evening: remote.evening.map((s) => ({ id: s.id, label: s.label, done: s.done })),
      });
    });
    return () => {
      active = false;
    };
  }, [memoryClient]);

  const toggleStep = useCallback(
    (stepId: string) => {
      let nextDone = true;
      setRoutines((prev) => ({
        ...prev,
        [period]: prev[period].map((step) => {
          if (step.id !== stepId) return step;
          nextDone = !step.done;
          return { ...step, done: nextDone };
        }),
      }));

      void memoryClient.toggleRoutineCompletion(todayKey(), period, stepId, nextDone);
    },
    [memoryClient, period],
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
  };
}
