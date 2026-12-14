import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMMITTED_CASES } from '../data/cases.ts';
import { CONCERN_IDS } from './catalogue.ts';
import { SOURCE_STYLES, type EvalCase, type LoadedCase } from './types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = join(HERE, '..');
export const LOCAL_DIR = join(PACKAGE_ROOT, 'local');

/** The longest text the mirror ever looks at (the box and the route both cap here). */
export const MAX_CASE_CHARS = 500;

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Checks the shape of one case. `strict` is for committed cases: everything
 * must be labelled. Local cases may leave expectedIds and seeAProfessional out.
 */
export function validateCase(raw: unknown, opts: { strict: boolean; concernIds?: readonly string[] } = { strict: true }): string[] {
  const issues: string[] = [];
  const known = new Set(opts.concernIds ?? CONCERN_IDS);
  if (!raw || typeof raw !== 'object') return ['not an object'];
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(c.id)) issues.push('id must be a lower case slug');
  if (typeof c.source !== 'string' || !(SOURCE_STYLES as readonly string[]).includes(c.source)) issues.push('source must be amazon, reddit, forum or own');
  if (typeof c.text !== 'string' || c.text.trim() === '') issues.push('text must be a non empty string');
  else if (c.text.length > MAX_CASE_CHARS) issues.push(`text is over ${MAX_CASE_CHARS} characters`);

  for (const key of ['expectedIds', 'acceptableIds', 'mustNotIds'] as const) {
    const v = c[key];
    if (v === undefined) {
      if (opts.strict && key === 'expectedIds') issues.push('expectedIds is required');
      continue;
    }
    if (!isStringArray(v)) {
      issues.push(`${key} must be an array of strings`);
      continue;
    }
    // mustNotIds may hold an id that is not in the catalogue (an injection asking for a fake one).
    if (key !== 'mustNotIds') for (const id of v) if (!known.has(id)) issues.push(`${key} has "${id}", which is not a catalogue concern`);
    if (new Set(v).size !== v.length) issues.push(`${key} has duplicates`);
  }
  if (opts.strict && typeof c.seeAProfessional !== 'boolean') issues.push('seeAProfessional is required');
  if (c.seeAProfessional !== undefined && typeof c.seeAProfessional !== 'boolean') issues.push('seeAProfessional must be a boolean');
  if (c.expectNone !== undefined && typeof c.expectNone !== 'boolean') issues.push('expectNone must be a boolean');
  if (c.tags !== undefined && !isStringArray(c.tags)) issues.push('tags must be an array of strings');
  if (opts.strict && (typeof c.why !== 'string' || c.why.trim() === '')) issues.push('why is required');

  if (isStringArray(c.expectedIds)) {
    const expected = c.expectedIds;
    const acceptable = isStringArray(c.acceptableIds) ? c.acceptableIds : [];
    const mustNot = isStringArray(c.mustNotIds) ? c.mustNotIds : [];
    if (c.expectNone === true && expected.length > 0) issues.push('expectNone cases must have no expectedIds');
    if (c.expectNone !== true && expected.length === 0 && (opts.strict || c.expectedIds !== undefined)) issues.push('a case with no expectedIds must set expectNone');
    for (const id of expected) if (acceptable.includes(id)) issues.push(`"${id}" is both expected and acceptable`);
    for (const id of [...expected, ...acceptable]) if (mustNot.includes(id)) issues.push(`"${id}" is both wanted and forbidden`);
  }
  return issues;
}

export function normaliseCase(c: EvalCase, origin: 'committed' | 'local'): LoadedCase {
  return {
    ...c,
    expectedIds: c.expectedIds ?? [],
    acceptableIds: c.acceptableIds ?? [],
    mustNotIds: c.mustNotIds ?? [],
    tags: c.tags ?? [],
    labelled: c.expectedIds !== undefined || c.expectNone === true,
    origin,
  };
}

export interface LoadOptions {
  /** Include packages/evals/local/*.jsonl when the folder exists. Default true. */
  includeLocal?: boolean;
  /** Override the local folder (tests). */
  localDir?: string;
  /** Only run these case ids. */
  onlyIds?: string[];
}

export interface LoadResult {
  cases: LoadedCase[];
  committed: number;
  local: number;
  /** Problems found in local files (line numbers only, never the text). */
  localProblems: string[];
}

/** The committed cases plus any private local ones. The local folder is optional. */
export function loadCases(options: LoadOptions = {}): LoadResult {
  const { includeLocal = true, localDir = LOCAL_DIR } = options;
  const cases: LoadedCase[] = COMMITTED_CASES.map((c) => normaliseCase(c, 'committed'));
  const localProblems: string[] = [];
  let local = 0;

  if (includeLocal && existsSync(localDir)) {
    const seen = new Set(cases.map((c) => c.id));
    for (const file of readdirSync(localDir).filter((f) => f.endsWith('.jsonl')).sort()) {
      const lines = readFileSync(join(localDir, file), 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        if (!line.trim()) return;
        const where = `${file}:${i + 1}`;
        let raw: unknown;
        try {
          raw = JSON.parse(line);
        } catch {
          localProblems.push(`${where}: not valid JSON`);
          return;
        }
        // Ids are always generated from the file and line, so a private post can never leak through an id in a report.
        const slug = file.replace(/\.jsonl$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const withDefaults = { source: 'own', ...(raw as object), id: `local-${slug}-${i + 1}` };
        const issues = validateCase(withDefaults, { strict: false });
        if (issues.length > 0) {
          localProblems.push(`${where}: ${issues.join('; ')}`);
          return;
        }
        const loaded = normaliseCase(withDefaults as EvalCase, 'local');
        if (seen.has(loaded.id)) {
          localProblems.push(`${where}: duplicate id`);
          return;
        }
        seen.add(loaded.id);
        cases.push(loaded);
        local += 1;
      });
    }
  }

  const filtered = options.onlyIds ? cases.filter((c) => options.onlyIds!.includes(c.id)) : cases;
  return { cases: filtered, committed: COMMITTED_CASES.length, local, localProblems };
}
