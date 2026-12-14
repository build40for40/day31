import { describe, expect, it } from 'vitest';
import { VOICES, checkGuardrails } from '@day31/voice';
import { SCAN_LINES, scanLines, type ScanLines } from './voiceLines';

const NOTE = 'This is a friendly observation, not medical advice.';

function allLines(l: ScanLines): string[] {
  return [
    ...Object.values(l.steps),
    l.praise.locked,
    l.praise.pose,
    ...Object.values(l.corrections).flatMap((c) => Object.values(c)),
    ...Object.values(l.retries),
    l.skipHint,
    l.done,
  ].filter((t): t is string => typeof t === 'string');
}

describe('scan voice lines', () => {
  it('has a full set for every voice', () => {
    for (const v of VOICES) {
      const l = scanLines(v.id);
      expect(Object.keys(l.steps).sort()).toEqual(Object.keys(SCAN_LINES['corporate-babe'].steps).sort());
      expect(allLines(l).every((t) => t.length > 0)).toBe(true);
    }
  });

  it('cheers you on when you turn your head in the flamboyant voice', () => {
    expect(scanLines('excited-and-flamboyant').praise.pose.toLowerCase()).toContain('yaaas');
    expect(scanLines('excited-and-flamboyant').done).toContain('if you must');
  });

  it('keeps every line inside the guardrails', () => {
    for (const v of VOICES) {
      for (const t of allLines(scanLines(v.id))) {
        const broken = checkGuardrails(`${t} ${NOTE}`).violations.map((x) => x.rule);
        expect(broken, t).toEqual([]);
      }
    }
  });
});
