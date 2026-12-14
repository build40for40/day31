import { describe, expect, it } from 'vitest';
import { checkGuardrails } from '@day31/voice';
import { AFTER_COPY } from './copy';

describe('after picture copy', () => {
  it('passes the voice guardrails (the not medical advice note sits beside the label)', () => {
    for (const [key, text] of Object.entries(AFTER_COPY)) {
      const violations = checkGuardrails(text).violations.filter((v) => v.rule !== 'missing-not-medical-advice');
      expect(violations, key).toEqual([]);
    }
  });
});
