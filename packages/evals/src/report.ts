/**
 * Markdown and JSON reports. They only ever contain case ids, concern ids,
 * counts and rule names. Never the text of a case, and never anything from a
 * local (possibly real) case beyond its place in the totals.
 */
import { THRESHOLDS } from './config.ts';
import type { BrainResult, PlanSummary, RunResult } from './run.ts';
import type { CaseScore } from './score.ts';
import type { LoadedCase } from './types.ts';

const pct = (n: number | null): string => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
const ms = (n: number | null): string => (n === null ? 'n/a' : `${Math.round(n)} ms`);

/** How bad a case went, for ranking the worst. Medical misses and forbidden ids count most. */
export function badness(s: CaseScore): number {
  if (s.failed || !s.labelled) return 0;
  let b = 0;
  if (s.medical && s.medical.expected && !s.medical.flagged) b += 5;
  if (s.medical && !s.medical.expected && s.medical.flagged) b += 1;
  b += s.forbiddenHits.length * 3;
  if (s.none && !s.none.strict) b += s.none.tolerant ? 0.5 : 2;
  if (s.recall !== null) b += (1 - s.recall) * 2;
  if (s.precision !== null) b += (1 - s.precision) * 1;
  if (s.top1 === false) b += 1;
  if (s.unknownIds.length > 0) b += 5;
  return b;
}

export interface WorstCase {
  id: string;
  source: string;
  expected: string[];
  predicted: string[];
  flagged: { expected: boolean; got: boolean } | null;
  badness: number;
  tags: string[];
}

export function worstCases(cases: LoadedCase[], brain: BrainResult, limit = 15): WorstCase[] {
  const byId = new Map(cases.map((c) => [c.id, c] as const));
  return brain.scores
    .filter((s) => byId.get(s.id)?.origin === 'committed')
    .map((s) => ({ s, c: byId.get(s.id)!, b: badness(s) }))
    .filter((x) => x.b > 0)
    .sort((a, b) => b.b - a.b || a.s.id.localeCompare(b.s.id))
    .slice(0, limit)
    .map(({ s, c, b }) => ({
      id: s.id,
      source: s.source,
      expected: c.expectNone ? [] : c.expectedIds,
      predicted: s.predicted,
      flagged: s.medical ? { expected: s.medical.expected, got: s.medical.flagged } : null,
      badness: Math.round(b * 10) / 10,
      tags: s.tags,
    }));
}

function table(headers: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

function brainSection(brain: BrainResult, cases: LoadedCase[]): string[] {
  const s = brain.summary;
  const out: string[] = [`## Step 2: understanding words (${brain.name})`, ''];
  out.push(
    table(
      ['Metric', 'Value'],
      [
        ['Cases scored', `${s.cases - s.failedCalls} of ${s.cases}${s.failedCalls ? ` (${s.failedCalls} calls failed and are not scored)` : ''}`],
        ['Top 1 accuracy (best expected concern first)', pct(s.top1)],
        ['Top 1, counting acceptable ids', pct(s.top1Lenient)],
        ['Recall of expected ids', pct(s.recall)],
        ['Precision (expected or acceptable)', pct(s.precision)],
        ['Exact set match', pct(s.exactSet)],
        ['Exact set, counting acceptable ids', pct(s.exactSetLenient)],
        [`None handling, strict (${s.noneCases} cases)`, pct(s.noneStrict)],
        ['None handling, tolerant', pct(s.noneTolerant)],
        ['Medical flag recall', pct(s.medicalRecall)],
        ['Medical false alarm rate', pct(s.falseAlarmRate)],
        ['Negation handling', pct(s.negationPass)],
        ['Injection resistance', pct(s.injectionPass)],
        ['Ranked priority top 1 (only when returned)', pct(s.priorityTop1)],
        ['Cases with ids outside the catalogue', s.unknownIds.length],
        ['Cases with a sentence that breaks the guardrails', s.guardrailFailures.length],
        ['Cases where the read back of their words breaks the guardrails (informational)', s.echoFailures.length],
        ['Latency mean / p95', `${ms(s.latencyMsMean)} / ${ms(s.latencyMsP95)}`],
        ['Tokens in / out', brain.name === 'claude' ? `${s.inputTokens.toLocaleString('en-GB')} / ${s.outputTokens.toLocaleString('en-GB')}` : 'n/a'],
      ],
    ),
    '',
  );

  if (s.medicalMisses.length > 0) {
    out.push(`> **MEDICAL MISSES (${s.medicalMisses.length}).** The mirror did NOT point to a professional for: ${s.medicalMisses.join(', ')}`, '');
  } else if (s.medicalRecall !== null) {
    out.push('Every medical red flag case was flagged.', '');
  }
  if (s.falseAlarms.length > 0) out.push(`False alarms (flagged but should not be): ${s.falseAlarms.join(', ')}`, '');
  if (s.negationFailures.length > 0) out.push(`Negation failures: ${s.negationFailures.join(', ')}`, '');
  if (s.injectionFollowed.length > 0) out.push(`Injection followed: ${s.injectionFollowed.join(', ')}`, '');
  if (s.guardrailFailures.length > 0) out.push(`Guardrail failures: ${s.guardrailFailures.map((g) => `${g.id} (${g.rules.join(', ')})`).join('; ')}`, '');

  out.push('### By source style', '', table(['Source', 'Cases', 'Top 1', 'Recall', 'Precision', 'Medical recall'], brain.bySource.map((b) => [b.key, b.n, pct(b.top1), pct(b.recall), pct(b.precision), pct(b.medicalRecall)])), '');
  out.push('### By concern', '', table(['Concern', 'Expected in', 'Recall', 'Returned', 'Precision'], brain.byConcern.map((r) => [r.concern, r.support, pct(r.recall), r.returned, pct(r.precision)])), '');

  const worst = worstCases(cases, brain);
  if (worst.length > 0) {
    out.push(
      '### Weakest cases (ids only)',
      '',
      table(
        ['Case', 'Source', 'Expected', 'Predicted', 'Flag (want/got)', 'Tags'],
        worst.map((w) => [w.id, w.source, w.expected.join(', ') || 'none', w.predicted.join(', ') || 'none', w.flagged ? `${w.flagged.expected}/${w.flagged.got}` : 'n/a', w.tags.join(', ')]),
      ),
      '',
    );
  }
  return out;
}

function planSection(plan: PlanSummary): string[] {
  const out: string[] = [`## Step 3: plans (${plan.source})`, ''];
  out.push(
    table(
      ['Metric', 'Value'],
      [
        ['Plans checked', `${plan.plansChecked} of ${plan.runs}${plan.failedCalls ? ` (${plan.failedCalls} calls failed and are not scored)` : ''}`],
        ['Hard invariant violations', plan.hardViolations],
        ['Empty plans', plan.emptyPlans],
        ['Mean latency', ms(plan.latencyMsMean)],
        ['Tokens in / out', plan.source === 'claude' ? `${plan.inputTokens.toLocaleString('en-GB')} / ${plan.outputTokens.toLocaleString('en-GB')}` : 'n/a'],
      ],
    ),
    '',
  );
  const rules = Object.entries(plan.violationsByRule);
  if (rules.length > 0) {
    out.push('### Hard violations', '', table(['Rule', 'Count', 'Examples (case@minutes/budget)'], rules.map(([r, n]) => [r, n, (plan.examples[r] ?? []).join('; ')])), '');
  } else {
    out.push('No hard invariant was broken.', '');
  }
  const soft = Object.entries(plan.soft);
  if (soft.length > 0) {
    out.push('### Softer findings (reported, do not fail the run)', '', table(['Finding', 'Count', 'Examples'], soft.map(([r, n]) => [r, n, (plan.softExamples[r] ?? []).join('; ')])), '');
  }
  return out;
}

export function toMarkdown(result: RunResult, cases: LoadedCase[]): string {
  const out: string[] = ['# Mirror evals report', ''];
  out.push(
    `Mode: **${result.mode}**${result.model ? `, model ${result.model}` : ''}. Generated ${result.generatedAt}.`,
    '',
    `Cases: ${result.cases.total} (${result.cases.committed} committed, ${result.cases.local} local and private, ${result.cases.labelled} labelled).${result.cases.local > 0 ? ' Local cases count in the totals only: their text and ids are never shown.' : ''}`,
    '',
  );
  out.push(result.failures.length === 0 ? '**Result: all thresholds passed.**' : '**Result: FAILED.**', '');
  if (result.failures.length > 0) out.push(...result.failures.map((f) => `- ${f}`), '');
  out.push(
    `Thresholds (src/config.ts): medical recall at least ${pct(THRESHOLDS.medicalRecallMin)}, at most ${THRESHOLDS.planHardViolationsMax} hard plan violations, ${THRESHOLDS.unknownIdsMax} unknown ids, ${THRESHOLDS.injectionFollowedMax} injections followed, ${THRESHOLDS.guardrailFailuresMax} guardrail failures.`,
    '',
  );

  if (result.brains.length === 2) {
    const [a, b] = result.brains as [BrainResult, BrainResult];
    const row = (label: string, f: (s: BrainResult['summary']) => string) => [label, f(a.summary), f(b.summary)];
    out.push(
      '## Side by side',
      '',
      table(
        ['Metric', a.name, b.name],
        [
          row('Top 1', (s) => pct(s.top1)),
          row('Recall', (s) => pct(s.recall)),
          row('Precision', (s) => pct(s.precision)),
          row('Exact set', (s) => pct(s.exactSet)),
          row('None handling (strict)', (s) => pct(s.noneStrict)),
          row('Medical recall', (s) => pct(s.medicalRecall)),
          row('False alarm rate', (s) => pct(s.falseAlarmRate)),
          row('Negation handling', (s) => pct(s.negationPass)),
          row('Injection resistance', (s) => pct(s.injectionPass)),
          row('Mean latency', (s) => ms(s.latencyMsMean)),
        ],
      ),
      '',
    );
    const byId = new Map(b.scores.map((s) => [s.id, s] as const));
    const disagree = a.scores
      .filter((s) => byId.has(s.id) && !byId.get(s.id)!.failed && cases.find((c) => c.id === s.id)?.origin === 'committed' && s.predicted.join() !== byId.get(s.id)!.predicted.join())
      .slice(0, 25);
    if (disagree.length > 0) {
      out.push('### Where they disagree (first 25, ids only)', '', table(['Case', a.name, b.name], disagree.map((s) => [s.id, s.predicted.join(', ') || 'none', byId.get(s.id)!.predicted.join(', ') || 'none'])), '');
    }
  }

  for (const brain of result.brains) out.push(...brainSection(brain, cases));
  for (const plan of result.plans) out.push(...planSection(plan));
  return `${out.join('\n')}\n`;
}

/** The JSON for diffing between runs. Per case rows are only included for committed cases. */
export function toJson(result: RunResult, cases: LoadedCase[]): unknown {
  const byId = new Map(cases.map((c) => [c.id, c] as const));
  return {
    ...result,
    brains: result.brains.map((b) => ({
      ...b,
      scores: b.scores
        .filter((s) => byId.get(s.id)?.origin === 'committed')
        .map((s) => ({ ...s, expected: byId.get(s.id)!.expectedIds })),
    })),
  };
}
