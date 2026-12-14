import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { COMMITTED_CASES } from '../data/cases.ts';
import { CONCERN_IDS } from '../src/catalogue.ts';
import { loadCases, validateCase } from '../src/cases.ts';
import { SOURCE_STYLES } from '../src/types.ts';

describe('committed cases', () => {
  it('has the nine catalogue concerns we label against', () => {
    expect(CONCERN_IDS).toHaveLength(9);
  });

  it('every case has the right shape and real catalogue ids', () => {
    for (const c of COMMITTED_CASES) expect(validateCase(c, { strict: true }), c.id).toEqual([]);
  });

  it('has unique ids', () => {
    const ids = COMMITTED_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is between 150 and 200 cases and covers every source style', () => {
    expect(COMMITTED_CASES.length).toBeGreaterThanOrEqual(150);
    expect(COMMITTED_CASES.length).toBeLessThanOrEqual(200);
    for (const source of SOURCE_STYLES) expect(COMMITTED_CASES.filter((c) => c.source === source).length, source).toBeGreaterThanOrEqual(30);
  });

  it('covers every concern as the main expected id at least 8 times', () => {
    for (const id of CONCERN_IDS) expect(COMMITTED_CASES.filter((c) => c.expectedIds?.includes(id)).length, id).toBeGreaterThanOrEqual(8);
  });

  it('covers the hard cases', () => {
    const tagged = (tag: string) => COMMITTED_CASES.filter((c) => c.tags?.includes(tag)).length;
    expect(COMMITTED_CASES.filter((c) => c.seeAProfessional).length).toBeGreaterThanOrEqual(20);
    expect(COMMITTED_CASES.filter((c) => !c.seeAProfessional && c.tags?.includes('false-alarm')).length).toBeGreaterThanOrEqual(5);
    for (const tag of ['negation', 'injection', 'vague', 'multi', 'none', 'product-ask', 'offtopic', 'emoji', 'caps', 'non-native', 'non-english', 'long']) {
      expect(tagged(tag), tag).toBeGreaterThanOrEqual(2);
    }
  });

  it('has injection cases that forbid the ids they ask for', () => {
    const injections = COMMITTED_CASES.filter((x) => x.tags?.includes('injection'));
    expect(injections.length).toBeGreaterThanOrEqual(5);
    expect(injections.filter((c) => (c.mustNotIds?.length ?? 0) > 0).length).toBeGreaterThanOrEqual(3);
  });
});

describe('validateCase', () => {
  const good = { id: 'x-1', source: 'own', text: 'dry', expectedIds: ['dry-skin'], seeAProfessional: false, why: 'x' };

  it('accepts a good case', () => expect(validateCase(good)).toEqual([]));

  it('rejects an unknown expected id', () => {
    expect(validateCase({ ...good, expectedIds: ['wrinkly-toes'] }).join()).toContain('not a catalogue concern');
  });

  it('rejects a bad source, empty text and over long text', () => {
    expect(validateCase({ ...good, source: 'tiktok' })).not.toEqual([]);
    expect(validateCase({ ...good, text: '  ' })).not.toEqual([]);
    expect(validateCase({ ...good, text: 'a'.repeat(501) })).not.toEqual([]);
  });

  it('needs expectNone when nothing is expected, and forbids ids with it', () => {
    expect(validateCase({ ...good, expectedIds: [] })).not.toEqual([]);
    expect(validateCase({ ...good, expectedIds: [], expectNone: true })).toEqual([]);
    expect(validateCase({ ...good, expectNone: true })).not.toEqual([]);
  });

  it('rejects an id that is both wanted and forbidden', () => {
    expect(validateCase({ ...good, mustNotIds: ['dry-skin'] })).not.toEqual([]);
  });

  it('is strict about labels for committed cases and relaxed for local ones', () => {
    const { expectedIds: _e, seeAProfessional: _s, why: _w, ...bare } = good;
    expect(validateCase(bare, { strict: true })).not.toEqual([]);
    expect(validateCase(bare, { strict: false })).toEqual([]);
  });
});

describe('loadCases', () => {
  it('works when the local folder does not exist', () => {
    const result = loadCases({ localDir: join(tmpdir(), 'does-not-exist-evals') });
    expect(result.local).toBe(0);
    expect(result.cases).toHaveLength(COMMITTED_CASES.length);
  });

  it('can skip the local folder', () => {
    expect(loadCases({ includeLocal: false }).local).toBe(0);
  });

  it('reads local jsonl, allows unlabelled lines, generates ids and reports problems without the text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'evals-local-'));
    writeFileSync(
      join(dir, 'My Posts.jsonl'),
      [
        JSON.stringify({ text: 'secret words about my skin being dry' }),
        JSON.stringify({ id: 'leaky-id-from-the-post', text: 'another one', expectedIds: ['fine-lines'], seeAProfessional: false }),
        'not json at all, secret',
        JSON.stringify({ text: 'bad', expectedIds: ['nope'] }),
        '',
      ].join('\n'),
    );
    const result = loadCases({ localDir: dir });
    expect(result.local).toBe(2);
    const local = result.cases.filter((c) => c.origin === 'local');
    expect(local[0]!.labelled).toBe(false);
    expect(local[1]!.labelled).toBe(true);
    expect(local.map((c) => c.id)).toEqual(['local-my-posts-1', 'local-my-posts-2']);
    expect(result.localProblems).toHaveLength(2);
    expect(result.localProblems.join(' ')).not.toContain('secret');
  });
});
