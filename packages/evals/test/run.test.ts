import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { COMMITTED_CASES } from '../data/cases.ts';
import { loadCases, normaliseCase, PACKAGE_ROOT } from '../src/cases.ts';
import { estimateRun } from '../src/estimate.ts';
import { collectSentences, parseMapAnswer } from '../src/mappers.ts';
import { toJson, toMarkdown } from '../src/report.ts';
import { limitCases, runEvals, thresholdFailures, type RunResult } from '../src/run.ts';

const committed = loadCases({ includeLocal: false }).cases;

describe('offline run over the committed cases', () => {
  it('runs, scores every case and produces a report with no case text in it', async () => {
    const result = await runEvals({ mode: 'offline', cases: committed });
    expect(result.cases.total).toBe(COMMITTED_CASES.length);
    expect(result.brains).toHaveLength(1);
    expect(result.brains[0]!.summary.cases).toBe(COMMITTED_CASES.length);
    expect(result.plans.map((p) => p.source)).toEqual(['catalogue']);
    expect(result.plans[0]!.plansChecked).toBeGreaterThan(1000);

    const markdown = toMarkdown(result, committed);
    expect(markdown).toContain('# Mirror evals report');
    expect(markdown).toContain('Medical flag recall');
    const json = JSON.stringify(toJson(result, committed));
    for (const c of committed.filter((x) => x.text.length >= 20)) {
      expect(markdown, c.id).not.toContain(c.text);
      expect(json, c.id).not.toContain(c.text);
    }
  });

  it('is deterministic apart from timings', async () => {
    const strip = (r: RunResult) => JSON.stringify(r.brains[0]!.scores.map((s) => [s.id, s.predicted, s.medical]));
    expect(strip(await runEvals({ mode: 'offline', cases: committed }))).toBe(strip(await runEvals({ mode: 'offline', cases: committed })));
  });

  it('refuses claude mode without a key', async () => {
    await expect(runEvals({ mode: 'claude', cases: committed.slice(0, 2) })).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });
});

describe('thresholds', () => {
  it('fails loudly on a missed medical flag and on hard plan violations', async () => {
    const result = await runEvals({ mode: 'offline', cases: committed.filter((c) => c.id === 'ow-021') });
    expect(thresholdFailures(result)).toEqual([]);
    const broken = structuredClone(result);
    broken.brains[0]!.summary.medicalRecall = 0.8;
    broken.brains[0]!.summary.medicalMisses = ['x-1'];
    broken.plans[0]!.hardViolations = 2;
    broken.plans[0]!.violationsByRule = { clash: 2 };
    const failures = thresholdFailures(broken);
    expect(failures.join('\n')).toContain('medical flag recall 80.0%');
    expect(failures.join('\n')).toContain('hard invariant violations');
  });
});

describe('limitCases', () => {
  it('spreads a small limit across the source styles', () => {
    const picked = limitCases(committed, 8);
    expect(picked).toHaveLength(8);
    expect(new Set(picked.map((c) => c.source)).size).toBe(4);
    expect(limitCases(committed, undefined)).toBe(committed);
  });
});

describe('reading a smarter brain', () => {
  it('reads the basic answer', () => {
    expect(parseMapAnswer({ ids: ['dry-skin'], seeAProfessional: false })).toMatchObject({ ids: ['dry-skin'], seeAProfessional: false, sentences: [] });
  });

  it('reads extra fields when present: priorities, a reflection and a clarify question', () => {
    const parsed = parseMapAnswer({
      ids: ['dry-skin', 'breakouts'],
      seeAProfessional: true,
      priorities: [{ id: 'breakouts' }, 'dry-skin'],
      reflection: 'It sounds like your skin is thirsty.',
      clarify: 'Is it your cheeks or everywhere?',
    })!;
    expect(parsed.priorities).toEqual(['breakouts', 'dry-skin']);
    expect(parsed.sentences).toEqual(['It sounds like your skin is thirsty.', 'Is it your cheeks or everywhere?']);
    expect(parsed.clarified).toBe(true);
  });

  it('rejects an answer with no ids', () => {
    expect(parseMapAnswer({ nope: 1 })).toBeNull();
    expect(parseMapAnswer(null)).toBeNull();
  });

  it('collects only sentences, never id lists', () => {
    expect(collectSentences({ ids: ['dry skin'], note: 'one two', word: 'x' })).toEqual(['one two']);
  });
});

describe('claude mode wiring, with a stand in client (no key, no network)', () => {
  const fakeClient = () => ({
    messages: {
      stream: (params: { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }) => ({
        finalMessage: async () => {
          const props = params.output_config?.format?.schema?.properties;
          // The plan schema has steps Claude authors itself (no catalogue ids).
          const text = props?.steps
            ? JSON.stringify({ steps: [{ name: 'Glass of water', why: 'A gentle start that suits you.', kind: 'habit', minutesPerDay: 1, costGBP: 0, period: 'morning' }], checkInAfterDays: 14, ...(props?.learnMore ? { learnMore: [] } : {}) })
            : JSON.stringify({ concernIds: ['dry-skin'], looksMedical: false });
          return { stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 10 } };
        },
      }),
    },
  });

  it('runs both brains through the real route logic and records tokens', async () => {
    const cases = limitCases(committed, 6);
    const result = await runEvals({ mode: 'compare', cases, apiKey: 'test-key', client: fakeClient() as never, concurrency: 2 });
    expect(result.brains.map((b) => b.name)).toEqual(['offline', 'claude']);
    const claude = result.brains[1]!;
    expect(claude.summary.failedCalls).toBe(0);
    expect(claude.summary.inputTokens).toBeGreaterThanOrEqual(100 * cases.length);
    expect(result.plans.map((p) => p.source)).toEqual(['catalogue', 'claude']);
    expect(result.plans[1]!.plansChecked).toBeGreaterThan(0);
    expect(toMarkdown(result, cases)).toContain('## Side by side');
  });

  it('counts a failing call as an error, not a wrong answer', async () => {
    const broken = { messages: { stream: () => ({ finalMessage: async () => { throw new Error('boom'); } }) } };
    const cases = limitCases(committed, 3);
    const result = await runEvals({ mode: 'claude', cases, apiKey: 'test-key', client: broken as never });
    expect(result.brains[0]!.summary.failedCalls).toBe(3);
    expect(result.brains[0]!.summary.top1).toBeNull();
  });
});

describe('cost estimate', () => {
  it('counts calls before anything is sent', () => {
    const cases = limitCases(committed, 10);
    const e = estimateRun(cases, { map: true, plan: true });
    expect(e.mapCalls).toBe(10);
    expect(e.planCalls).toBeGreaterThan(0);
    expect(e.planCalls).toBeLessThanOrEqual(10);
    expect(e.usd).toBeGreaterThan(0);
    expect(estimateRun(cases, { map: true, plan: true, gridPoints: 16 }).planCalls).toBe(e.planCalls * 16);
  });

  it('local unlabelled cases need no plan estimate', () => {
    const c = normaliseCase({ id: 'l', source: 'own', text: 'x' }, 'local');
    expect(estimateRun([c], { map: false, plan: true }).planCalls).toBe(0);
  });
});

describe('cli', () => {
  it('refuses claude mode with no key, sends nothing and exits 2', () => {
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    const run = spawnSync(process.execPath, ['--import', 'tsx', join(PACKAGE_ROOT, 'src/cli.ts'), '--mode', 'claude', '--yes'], { env, encoding: 'utf8', cwd: PACKAGE_ROOT });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('ANTHROPIC_API_KEY');
  });
});
