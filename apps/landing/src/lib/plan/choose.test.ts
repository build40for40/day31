import type { Plan } from '@day31/journey';
import { describe, expect, it } from 'vitest';

import { choosePlan, type ChooseInput } from './choose';

const plan = (tag: string) => ({ tag, steps: [] }) as unknown as Plan;
const base: ChooseInput = {
  hasConcerns: true,
  exact: false,
  sameConcerns: false,
  failedHere: false,
  lastOutcomeFailed: false,
  model: null,
  catalogue: plan('catalogue'),
  pending: plan('pending'),
};

describe('choosePlan', () => {
  it('shows the loading state first, never the catalogue plan', () => {
    const c = choosePlan(base);
    expect(c).toMatchObject({ status: 'loading', fromModel: false });
    expect(c.plan).toBe(base.pending);
  });

  it('shows Claude plan when it is for exactly these inputs', () => {
    const model = plan('claude');
    expect(choosePlan({ ...base, exact: true, sameConcerns: true, model })).toMatchObject({ status: 'model', plan: model, fromModel: true });
  });

  it('keeps the previous Claude plan while a slider move loads, with no catalogue flash', () => {
    const model = plan('claude');
    const c = choosePlan({ ...base, sameConcerns: true, model });
    expect(c.status).toBe('loading');
    expect(c.plan).toBe(model);
    expect(c.plan).not.toBe(base.catalogue);
  });

  it('shows the loading state, not an old plan, when the concerns changed', () => {
    expect(choosePlan({ ...base, model: plan('claude') }).plan).toBe(base.pending);
  });

  it('falls back to the standard plan only when Claude fails, and keeps it while retrying', () => {
    expect(choosePlan({ ...base, failedHere: true, lastOutcomeFailed: true })).toMatchObject({ status: 'fallback', plan: base.catalogue, fromModel: false });
    const retry = choosePlan({ ...base, lastOutcomeFailed: true, sameConcerns: true, model: plan('old') });
    expect(retry).toMatchObject({ status: 'loading', fromModel: false });
    expect(retry.plan).toBe(base.catalogue);
  });

  it('is idle with no concerns', () => {
    expect(choosePlan({ ...base, hasConcerns: false }).status).toBe('idle');
  });
});
