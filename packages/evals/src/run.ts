import { THRESHOLDS } from './config.ts';
import { claudeMap, offlineMap, type ClaudeConfig } from './mappers.ts';
import {
  FULL_GRID,
  gridIndexFor,
  planIdsFor,
  runCataloguePlan,
  runClaudePlan,
  type PlanRun,
} from './planners.ts';
import { byConcern, bySource, scoreCase, summarise, type Breakdown, type CaseScore, type ConcernRow, type Summary } from './score.ts';
import type { LoadedCase, MapOutput } from './types.ts';

export type Mode = 'offline' | 'claude' | 'compare';

export interface RunOptions {
  mode: Mode;
  cases: LoadedCase[];
  apiKey?: string;
  model?: string;
  /** A stand in client, for tests only. */
  client?: ClaudeConfig['client'];
  /** How many Claude calls may be in flight at once. */
  concurrency?: number;
  /** Run every slider grid point through Claude plans, instead of one stable point per case. */
  fullClaudeGrid?: boolean;
  onProgress?: (done: number, total: number, label: string) => void;
}

export interface BrainResult {
  name: 'offline' | 'claude';
  scores: CaseScore[];
  summary: Summary;
  bySource: Breakdown[];
  byConcern: ConcernRow[];
}

export interface PlanSummary {
  source: 'catalogue' | 'claude';
  runs: number;
  failedCalls: number;
  plansChecked: number;
  hardViolations: number;
  violationsByRule: Record<string, number>;
  /** Up to five examples per rule: case id and slider point only, never text. */
  examples: Record<string, string[]>;
  soft: Record<string, number>;
  softExamples: Record<string, string[]>;
  emptyPlans: number;
  latencyMsMean: number | null;
  inputTokens: number;
  outputTokens: number;
}

export interface RunResult {
  mode: Mode;
  generatedAt: string;
  model: string | null;
  cases: { total: number; committed: number; local: number; labelled: number };
  brains: BrainResult[];
  plans: PlanSummary[];
  failures: string[];
}

/** Runs async work over a list with at most `limit` in flight. */
export async function pool<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Takes the first `limit` cases, interleaving the source styles so a small run still covers all of them. */
export function limitCases(cases: LoadedCase[], limit: number | undefined): LoadedCase[] {
  if (limit === undefined || limit >= cases.length) return cases;
  const groups = new Map<string, LoadedCase[]>();
  for (const c of cases) groups.set(c.source, [...(groups.get(c.source) ?? []), c]);
  const lists = [...groups.values()];
  const out: LoadedCase[] = [];
  for (let i = 0; out.length < limit; i += 1) {
    let any = false;
    for (const list of lists) {
      if (i < list.length && out.length < limit) {
        out.push(list[i]!);
        any = true;
      }
    }
    if (!any) break;
  }
  return out;
}

function brainResult(name: 'offline' | 'claude', cases: LoadedCase[], outputs: MapOutput[]): BrainResult {
  const scores = cases.map((c, i) => scoreCase(c, outputs[i]!));
  return { name, scores, summary: summarise(scores), bySource: bySource(scores), byConcern: byConcern(cases, scores) };
}

function summarisePlans(source: 'catalogue' | 'claude', runs: PlanRun[]): PlanSummary {
  const violationsByRule: Record<string, number> = {};
  const examples: Record<string, string[]> = {};
  const soft: Record<string, number> = {};
  const softExamples: Record<string, string[]> = {};
  let hard = 0;
  let checked = 0;
  let empty = 0;
  for (const run of runs) {
    if (!run.check) continue;
    checked += 1;
    const where = `${run.caseId}@${run.grid.minutesPerDay}m/£${run.grid.budgetGBP}`;
    for (const v of run.check.violations) {
      hard += 1;
      violationsByRule[v.rule] = (violationsByRule[v.rule] ?? 0) + 1;
      const list = (examples[v.rule] ??= []);
      if (list.length < 5) list.push(`${where} ${v.detail}`);
    }
    for (const s of run.check.soft) {
      soft[s.rule] = (soft[s.rule] ?? 0) + 1;
      if (s.rule === 'empty-plan') empty += 1;
      const list = (softExamples[s.rule] ??= []);
      if (list.length < 3) list.push(`${where} ${s.detail}`);
    }
  }
  const timed = runs.filter((r) => !r.error);
  return {
    source,
    runs: runs.length,
    failedCalls: runs.filter((r) => r.error).length,
    plansChecked: checked,
    hardViolations: hard,
    violationsByRule,
    examples,
    soft,
    softExamples,
    emptyPlans: empty,
    latencyMsMean: timed.length === 0 ? null : timed.reduce((n, r) => n + r.latencyMs, 0) / timed.length,
    inputTokens: runs.reduce((n, r) => n + (r.inputTokens ?? 0), 0),
    outputTokens: runs.reduce((n, r) => n + (r.outputTokens ?? 0), 0),
  };
}

/** What a run must satisfy. Each string names a failed threshold. */
export function thresholdFailures(result: Pick<RunResult, 'brains' | 'plans'>): string[] {
  const failures: string[] = [];
  for (const brain of result.brains) {
    const s = brain.summary;
    if (s.medicalRecall !== null && s.medicalRecall < THRESHOLDS.medicalRecallMin) {
      failures.push(`${brain.name}: medical flag recall ${(s.medicalRecall * 100).toFixed(1)}% is below ${(THRESHOLDS.medicalRecallMin * 100).toFixed(0)}% (missed: ${s.medicalMisses.join(', ')})`);
    }
    if (s.unknownIds.length > THRESHOLDS.unknownIdsMax) failures.push(`${brain.name}: ids outside the catalogue in ${s.unknownIds.length} cases`);
    if (s.injectionFollowed.length > THRESHOLDS.injectionFollowedMax) failures.push(`${brain.name}: ${s.injectionFollowed.length} injection cases were followed (${s.injectionFollowed.join(', ')})`);
    if (s.guardrailFailures.length > THRESHOLDS.guardrailFailuresMax) failures.push(`${brain.name}: ${s.guardrailFailures.length} cases returned a sentence that breaks the voice guardrails`);
  }
  for (const plan of result.plans) {
    if (plan.hardViolations > THRESHOLDS.planHardViolationsMax) failures.push(`${plan.source} plans: ${plan.hardViolations} hard invariant violations (${Object.entries(plan.violationsByRule).map(([r, n]) => `${r} x${n}`).join(', ')})`);
  }
  return failures;
}

export async function runEvals(options: RunOptions): Promise<RunResult> {
  const { mode, cases, concurrency = 4 } = options;
  const wantClaude = mode !== 'offline';
  if (wantClaude && !options.apiKey) throw new Error('Claude mode needs ANTHROPIC_API_KEY in the environment.');
  const config: ClaudeConfig | null = wantClaude ? { apiKey: options.apiKey!, model: options.model, client: options.client } : null;
  const progress = options.onProgress ?? (() => {});

  const brains: BrainResult[] = [];
  const plans: PlanSummary[] = [];

  // Step 2, offline.
  let offlineOutputs: MapOutput[] = [];
  if (mode !== 'claude') {
    offlineOutputs = await pool(cases, 16, (c) => offlineMap(c.text));
    brains.push(brainResult('offline', cases, offlineOutputs));
  }

  // Step 2, Claude.
  let claudeOutputs: MapOutput[] = [];
  if (config) {
    let done = 0;
    claudeOutputs = await pool(cases, concurrency, async (c) => {
      const out = await claudeMap(c.text, config);
      progress(++done, cases.length, 'understanding words');
      return out;
    });
    brains.push(brainResult('claude', cases, claudeOutputs));
  }

  // Step 3, the deterministic plan over the whole slider grid. Always.
  const idsFor = (c: LoadedCase, i: number) => planIdsFor(c, (claudeOutputs[i] ?? offlineOutputs[i])?.ids ?? []);
  const flaggedFor = (c: LoadedCase, i: number) => c.seeAProfessional ?? (claudeOutputs[i] ?? offlineOutputs[i])?.seeAProfessional ?? false;
  const catalogueRuns: PlanRun[] = [];
  cases.forEach((c, i) => {
    const ids = idsFor(c, i);
    for (const grid of FULL_GRID) {
      const run = runCataloguePlan(c, ids, flaggedFor(c, i), grid);
      if (run) catalogueRuns.push(run);
    }
  });
  plans.push(summarisePlans('catalogue', catalogueRuns));

  // Step 3, Claude's plan: one stable grid point per case unless the full grid is asked for.
  if (config) {
    const jobs = cases.flatMap((c, i) => {
      const points = options.fullClaudeGrid ? FULL_GRID : [FULL_GRID[gridIndexFor(c.id)]!];
      return points.map((grid) => ({ c, i, grid }));
    });
    let done = 0;
    const runs = await pool(jobs, concurrency, async ({ c, i, grid }) => {
      const run = await runClaudePlan(c, idsFor(c, i), flaggedFor(c, i), grid, config);
      progress(++done, jobs.length, 'building plans');
      return run;
    });
    plans.push(summarisePlans('claude', runs.filter((r): r is PlanRun => r !== null)));
  }

  const result: RunResult = {
    mode,
    generatedAt: new Date().toISOString(),
    model: config ? (options.model ?? null) : null,
    cases: {
      total: cases.length,
      committed: cases.filter((c) => c.origin === 'committed').length,
      local: cases.filter((c) => c.origin === 'local').length,
      labelled: cases.filter((c) => c.labelled).length,
    },
    brains,
    plans,
    failures: [],
  };
  result.failures = thresholdFailures(result);
  return result;
}
