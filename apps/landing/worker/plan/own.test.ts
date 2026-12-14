import { NOT_MEDICAL_ADVICE_NOTE } from '@day31/voice';
import { describe, expect, it } from 'vitest';

import { MAX_OWN_STEPS, mentionsBanned, readOwnSteps } from './own';
import type { Concern } from '@day31/journey';

const concern = (id: string): Concern => ({ id, label: id.replace(/-/g, ' '), confidence: 1, observation: '', source: 'user', seeAProfessional: false });
const own = (over: Record<string, unknown> = {}) => ({
  name: 'Evening wind down',
  why: 'A few slow minutes before bed can feel lovely.',
  kind: 'habit',
  minutesPerDay: 5,
  costGBP: 0,
  period: 'evening',
  ...over,
});
const read = (raw: unknown) => readOwnSteps(raw, [concern('dry-skin')], []);

describe('readOwnSteps: Claude authors every step', () => {
  it('turns a good step into a mirror step with a stable id', () => {
    const [step] = read([own()]);
    expect(step).toMatchObject({ id: 'mirror-evening-wind-down', kind: 'habit', minutesPerDay: 5, period: 'evening' });
  });

  it('caps the steps at eight and ignores a non array', () => {
    expect(MAX_OWN_STEPS).toBe(8);
    expect(read(Array.from({ length: 12 }, (_, i) => own({ name: `Habit number ${String.fromCharCode(97 + i)}` })))).toHaveLength(8);
    expect(read('nope')).toEqual([]);
  });

  it('drops banned wording: medicines, procedures, brands and claims', () => {
    for (const name of ['Tretinoin cream', 'Botox top up', 'CeraVe moisturiser', 'Laser session']) expect(read([own({ name })])).toEqual([]);
    expect(read([own({ why: 'This cures your dry skin for good.' })])).toEqual([]);
    expect(mentionsBanned('a prescription cream')).toBe(true);
  });

  it('requires a safety note for actives and appends the not medical advice note', () => {
    expect(read([own({ name: 'Lactic acid serum', kind: 'product' })])).toEqual([]);
    const [step] = read([own({ name: 'Lactic acid serum', kind: 'product', safetyNote: 'Patch test first and build up slowly.' })]);
    expect(step.kind).toBe('active');
    expect(step.safetyNote).toContain(NOT_MEDICAL_ADVICE_NOTE);
  });

  it('clamps numbers and drops steps that fail the voice rules', () => {
    const [step] = read([own({ minutesPerDay: 999, costGBP: 99999 })]);
    expect(step.minutesPerDay).toBe(30);
    expect(step.costGBP).toBe(150);
    expect(read([own({ why: 'Fix your ugly flaws now.' })])).toEqual([]);
  });
});
