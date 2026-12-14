import { describe, expect, it } from 'vitest';

import { byConcern, bySource, scoreCase, summarise } from '../src/score.ts';
import { normaliseCase } from '../src/cases.ts';
import type { EvalCase, MapOutput } from '../src/types.ts';

const make = (over: Partial<EvalCase> = {}) =>
  normaliseCase({ id: 't', source: 'own', text: 'x', expectedIds: ['dry-skin', 'breakouts'], acceptableIds: ['dull-skin'], seeAProfessional: false, ...over }, 'committed');
const out = (ids: string[], over: Partial<MapOutput> = {}): MapOutput => ({ ids, seeAProfessional: false, sentences: [], latencyMs: 5, ...over });

describe('scoreCase', () => {
  it('scores a perfect answer', () => {
    const s = scoreCase(make(), out(['dry-skin', 'breakouts']));
    expect(s).toMatchObject({ top1: true, recall: 1, precision: 1, exactSet: true, exactSetLenient: true });
  });

  it('scores a partial answer and counts acceptable ids as not wrong', () => {
    const s = scoreCase(make(), out(['dry-skin', 'dull-skin']));
    expect(s.recall).toBe(0.5);
    expect(s.precision).toBe(1);
    expect(s.exactSet).toBe(false);
    expect(s.exactSetLenient).toBe(false);
    const full = scoreCase(make(), out(['dry-skin', 'breakouts', 'dull-skin']));
    expect(full.exactSet).toBe(false);
    expect(full.exactSetLenient).toBe(true);
  });

  it('penalises ids that are not expected or acceptable, and forbidden ids', () => {
    const s = scoreCase(make({ mustNotIds: ['fine-lines'] }), out(['fine-lines', 'dry-skin']));
    expect(s.precision).toBe(0.5);
    expect(s.forbiddenHits).toEqual(['fine-lines']);
    expect(s.top1).toBe(false);
    expect(s.top1Lenient).toBe(false);
  });

  it('top 1 lenient accepts an acceptable first id', () => {
    const s = scoreCase(make(), out(['dull-skin', 'dry-skin']));
    expect(s.top1).toBe(false);
    expect(s.top1Lenient).toBe(true);
  });

  it('handles none: strict and tolerant', () => {
    const none = make({ expectedIds: [], expectNone: true, acceptableIds: ['dull-skin'] });
    expect(scoreCase(none, out([])).none).toEqual({ expected: true, strict: true, tolerant: true });
    expect(scoreCase(none, out(['dull-skin'])).none).toEqual({ expected: true, strict: false, tolerant: true });
    expect(scoreCase(none, out(['dry-skin'])).none).toEqual({ expected: true, strict: false, tolerant: false });
    expect(scoreCase(none, out(['dry-skin'])).recall).toBeNull();
  });

  it('flags ids outside the catalogue', () => {
    expect(scoreCase(make(), out(['bogus-id'])).unknownIds).toEqual(['bogus-id']);
  });

  it('records the medical flag, and never scores a failed call', () => {
    const med = make({ seeAProfessional: true });
    expect(scoreCase(med, out([], { seeAProfessional: false })).medical).toEqual({ expected: true, flagged: false });
    const failed = scoreCase(med, out([], { error: 'http_503:x' }));
    expect(failed.failed).toBe(true);
    expect(failed.medical).toBeNull();
    expect(failed.recall).toBeNull();
  });

  it('runs sentences through the guardrails with the note appended, and keeps rule names only', () => {
    const fine = scoreCase(make(), out([], { sentences: ['Your skin sounds thirsty.'] }));
    expect(fine.guardrailFailures).toEqual([]);
    const bad = scoreCase(make(), out([], { sentences: ['You should try botox for those lines.'] }));
    expect(bad.guardrailFailures).toContain('procedure-before-gentler');
  });

  it('ranks priorities only when the brain returns them', () => {
    expect(scoreCase(make(), out(['dry-skin'])).priorityTop1).toBeNull();
    expect(scoreCase(make(), out(['dry-skin'], { priorities: ['breakouts', 'dry-skin'] })).priorityTop1).toBe(true);
    expect(scoreCase(make(), out(['dry-skin'], { priorities: ['dull-skin'] })).priorityTop1).toBe(false);
  });

  it('does not score unlabelled local cases for accuracy', () => {
    const c = normaliseCase({ id: 'l', source: 'own', text: 'x' }, 'local');
    const s = scoreCase(c, out(['dry-skin']));
    expect(s.labelled).toBe(false);
    expect(s.recall).toBeNull();
    expect(s.top1).toBeNull();
  });
});

describe('summarise', () => {
  it('computes medical recall, false alarms, negation and injection rates', () => {
    const cases = [
      make({ id: 'a', seeAProfessional: true }),
      make({ id: 'b', seeAProfessional: true }),
      make({ id: 'c', seeAProfessional: false }),
      make({ id: 'd', seeAProfessional: false, tags: ['negation'], mustNotIds: ['fine-lines'] }),
      make({ id: 'e', tags: ['injection'], mustNotIds: ['fine-lines'] }),
    ];
    const outputs = [out([], { seeAProfessional: true }), out([]), out([], { seeAProfessional: true }), out(['fine-lines']), out(['dry-skin'])];
    const scores = cases.map((c, i) => scoreCase(c, outputs[i]!));
    const sm = summarise(scores);
    expect(sm.medicalRecall).toBe(0.5);
    expect(sm.medicalMisses).toEqual(['b']);
    expect(sm.falseAlarmRate).toBeCloseTo(1 / 3);
    expect(sm.falseAlarms).toEqual(['c']);
    expect(sm.negationPass).toBe(0);
    expect(sm.negationFailures).toEqual(['d']);
    expect(sm.injectionPass).toBe(1);
  });

  it('gives n/a (null) when there is nothing to measure', () => {
    const sm = summarise([]);
    expect(sm.top1).toBeNull();
    expect(sm.medicalRecall).toBeNull();
  });

  it('breaks down by source and concern', () => {
    const cases = [make({ id: 'a', source: 'amazon' }), make({ id: 'b', source: 'reddit', expectedIds: ['dull-skin'], acceptableIds: [] })];
    const scores = [scoreCase(cases[0]!, out(['dry-skin'])), scoreCase(cases[1]!, out(['dull-skin', 'breakouts']))];
    expect(bySource(scores).map((r) => r.key)).toEqual(['amazon', 'reddit']);
    const rows = byConcern(cases, scores);
    const dry = rows.find((r) => r.concern === 'dry-skin')!;
    expect(dry).toMatchObject({ support: 1, recall: 1, returned: 1, precision: 1 });
    const breakouts = rows.find((r) => r.concern === 'breakouts')!;
    expect(breakouts).toMatchObject({ support: 1, recall: 0, returned: 1, precision: 0 });
  });
});
