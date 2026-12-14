/**
 * Step 3: the plan. The deterministic builder (@day31/plan) always runs. In
 * claude mode the real Worker route logic (handlePlan) runs too, imported rather
 * than copied, so the eval tests what ships.
 */
import type { Concern, Plan, PlanConstraints } from '@day31/journey';
import { buildPlan } from '@day31/plan';

import { handlePlan } from '../../../apps/landing/worker/plan/plan.ts';
import { createClient } from '../../../apps/landing/worker/memory/claude.ts';
import { concernsFromPicks, withProfessionalPointer } from '../../../apps/landing/src/lib/concerns/picker.ts';

import { catalogue } from './catalogue.ts';
import { BUDGET_GRID, MINUTES_GRID } from './config.ts';
import { checkPlan, type PlanCheck } from './invariants.ts';
import { recordingClient, type ClaudeConfig, type Usage } from './mappers.ts';
import type { LoadedCase } from './types.ts';

export interface GridPoint {
  minutesPerDay: number;
  budgetGBP: number;
}

export const FULL_GRID: GridPoint[] = MINUTES_GRID.flatMap((minutesPerDay) => BUDGET_GRID.map((budgetGBP) => ({ minutesPerDay, budgetGBP })));

/** A small, stable hash so a case always gets the same grid point in claude mode. */
export function gridIndexFor(id: string, size = FULL_GRID.length): number {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % size;
}

/** The Concern[] the app would hand to the planner for these ids. */
export function concernsFor(ids: readonly string[], flagged: boolean): Concern[] {
  return concernsFromPicks(ids).map((c) => (flagged ? withProfessionalPointer(c) : c));
}

export interface PlanRun {
  caseId: string;
  source: 'catalogue' | 'claude';
  grid: GridPoint;
  concerns: string[];
  flagged: boolean;
  check: PlanCheck | null;
  steps: number;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}

const FIXED_NOW = new Date('2026-12-14T09:00:00.000Z');

/** The ids a plan is built for: what the case expects, else (local, unlabelled) what the mapper returned. */
export function planIdsFor(c: LoadedCase, fallbackIds: readonly string[]): string[] {
  return c.labelled ? c.expectedIds : [...fallbackIds];
}

export function runCataloguePlan(c: LoadedCase, ids: string[], flagged: boolean, grid: GridPoint): PlanRun | null {
  if (ids.length === 0) return null;
  const started = performance.now();
  const concerns = concernsFor(ids, flagged);
  const constraints: PlanConstraints = { ...grid };
  const plan = buildPlan({ concerns, constraints }, catalogue, FIXED_NOW);
  return {
    caseId: c.id,
    source: 'catalogue',
    grid,
    concerns: ids,
    flagged,
    check: checkPlan(plan, { concerns, constraints }, catalogue),
    steps: plan.steps.length,
    latencyMs: performance.now() - started,
  };
}

export async function runClaudePlan(c: LoadedCase, ids: string[], flagged: boolean, grid: GridPoint, config: ClaudeConfig): Promise<PlanRun | null> {
  if (ids.length === 0) return null;
  const started = performance.now();
  const usage: Usage = { input: 0, output: 0, calls: 0 };
  const concerns = concernsFor(ids, flagged);
  const constraints: PlanConstraints = { ...grid };
  const base = { caseId: c.id, source: 'claude' as const, grid, concerns: ids, flagged };
  try {
    const request = new Request('https://eval.invalid/day31/api/plan/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        concerns: concerns.map((x) => ({ id: x.id, label: x.label, seeAProfessional: x.seeAProfessional })),
        constraints,
      }),
    });
    const client = recordingClient(config.client ?? createClient(config.apiKey, 30_000), usage);
    const response = await handlePlan(request, { ANTHROPIC_API_KEY: config.apiKey, LIVE_MODEL: config.model }, { client, now: FIXED_NOW });
    const body = (await response.json().catch(() => null)) as { plan?: Plan; note?: string; error?: string } | null;
    const latencyMs = performance.now() - started;
    const tokens = { inputTokens: usage.input, outputTokens: usage.output };
    if (response.status !== 200 || !body?.plan) return { ...base, check: null, steps: 0, latencyMs, ...tokens, error: `http_${response.status}:${body?.error ?? 'unknown'}` };
    // The route echoes concerns back with its own wording, so check against the request the route actually saw.
    const checked = checkPlan(body.plan, { concerns, constraints }, catalogue, body.note);
    return { ...base, check: checked, steps: body.plan.steps.length, latencyMs, ...tokens };
  } catch (error) {
    return { ...base, check: null, steps: 0, latencyMs: performance.now() - started, error: error instanceof Error ? error.name : 'unknown' };
  }
}
