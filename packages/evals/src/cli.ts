import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import { PACKAGE_ROOT, loadCases } from './cases.ts';
import { estimateRun, formatEstimate } from './estimate.ts';
import { readApiKey } from './mappers.ts';
import { FULL_GRID, planIdsFor } from './planners.ts';
import { toJson, toMarkdown } from './report.ts';
import { limitCases, runEvals, type Mode } from './run.ts';

const USAGE = `Mirror evals

  pnpm --filter @day31/evals eval -- --mode offline|claude|compare [options]

Options
  --mode <m>          offline (no key, runs anywhere), claude, or compare (both side by side). Default offline.
  --limit <n>         Only run n cases, spread across the source styles. Saves API credits.
  --yes               Skip the cost prompt (needed in CI). Claude modes only.
  --no-local          Ignore packages/evals/local/*.jsonl, so a report holds committed cases only.
  --full-claude-grid  Send every slider point (16 per case) to Claude plans, not one stable point per case.
  --concurrency <n>   Claude calls in flight at once. Default 4.
  --model <id>        Override the model (otherwise LIVE_MODEL, then the Worker default).
  --out <dir>         Report folder. Default packages/evals/reports.
  --name <name>       Report file name, without extension. Default <mode>-<timestamp>.
  --json              Print the headline numbers as JSON on stdout instead of the markdown summary.
  --ids a,b,c         Only these case ids.
  --help              This text.

Claude modes read ANTHROPIC_API_KEY from the environment and never print it.
Exit code is 1 when a hard threshold in src/config.ts fails.`;

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      mode: { type: 'string', default: 'offline' },
      limit: { type: 'string' },
      yes: { type: 'boolean', default: false },
      'no-local': { type: 'boolean', default: false },
      'full-claude-grid': { type: 'boolean', default: false },
      concurrency: { type: 'string', default: '4' },
      model: { type: 'string' },
      out: { type: 'string' },
      name: { type: 'string' },
      json: { type: 'boolean', default: false },
      ids: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const mode = values.mode as Mode;
  if (!['offline', 'claude', 'compare'].includes(mode)) {
    console.error(`Unknown mode "${values.mode}". Use offline, claude or compare.`);
    return 2;
  }
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    console.error('--limit must be a whole number of 1 or more.');
    return 2;
  }
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    console.error('--concurrency must be between 1 and 16.');
    return 2;
  }

  const loaded = loadCases({ includeLocal: !values['no-local'], onlyIds: values.ids?.split(',').map((s) => s.trim()) });
  for (const problem of loaded.localProblems) console.error(`local: ${problem}`);
  const cases = limitCases(loaded.cases, limit);
  console.error(`${cases.length} cases (${loaded.committed} committed, ${loaded.local} local).`);

  let apiKey: string | undefined;
  const model = values.model ?? process.env.LIVE_MODEL?.trim();
  if (mode !== 'offline') {
    const key = readApiKey();
    if (!key) {
      console.error('Claude mode needs ANTHROPIC_API_KEY in the environment. Nothing was sent. Use --mode offline to run without a key.');
      return 2;
    }
    apiKey = key;
    const total = estimateRun(cases, {
      map: true,
      plan: true,
      planIds: (c) => planIdsFor(c, []),
      gridPoints: values['full-claude-grid'] ? FULL_GRID.length : 1,
    });
    console.error(`\nThis run would make:\n  ${formatEstimate(total)}\n`);
    if (!values.yes && !(await confirm('Send these to Claude (this uses API credits)?'))) {
      console.error('Not sent. Pass --yes to skip this prompt, or --limit N to run fewer cases.');
      return 2;
    }
  }

  const result = await runEvals({
    mode,
    cases,
    apiKey,
    model,
    concurrency,
    fullClaudeGrid: values['full-claude-grid'],
    onProgress: (done, total, label) => {
      if (done === total || done % 10 === 0) console.error(`  ${label}: ${done}/${total}`);
    },
  });

  const dir = values.out ?? join(PACKAGE_ROOT, 'reports');
  mkdirSync(dir, { recursive: true });
  const name = values.name ?? `${mode}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  writeFileSync(join(dir, `${name}.md`), toMarkdown(result, cases));
  writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(toJson(result, cases), null, 2)}\n`);

  if (values.json) {
    console.log(JSON.stringify({ mode: result.mode, cases: result.cases, brains: result.brains.map((b) => ({ name: b.name, summary: b.summary, byConcern: b.byConcern, bySource: b.bySource })), plans: result.plans, failures: result.failures }, null, 2));
  } else {
    for (const b of result.brains) {
      const s = b.summary;
      const p = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
      console.log(`${b.name}: top1 ${p(s.top1)}, recall ${p(s.recall)}, precision ${p(s.precision)}, medical recall ${p(s.medicalRecall)}, false alarms ${p(s.falseAlarmRate)}`);
    }
    for (const p of result.plans) console.log(`${p.source} plans: ${p.plansChecked} checked, ${p.hardViolations} hard violations`);
    console.log(`Report: ${join(dir, `${name}.md`)}`);
  }
  if (result.failures.length > 0) {
    console.error('\nFAILED:');
    for (const f of result.failures) console.error(`  - ${f}`);
    return 1;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    // Never print more than the error's name and message: a key must not end up in a log.
    console.error(error instanceof Error ? `${error.name}: ${error.message.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]')}` : 'Unknown error');
    process.exit(2);
  },
);
