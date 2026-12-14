import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Plan, type PlanStep } from '@day31/journey';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { concernsFromPicks, planFromConcerns } from '../concerns/picker';
import { MemoryClient } from '../memory/client';
import { acceptSignature, createPlanAccepter, planForAccept } from './acceptPlan';
import { DEFAULT_ROUTINE, routineFromPlan } from './fromPlan';

const step = (over: Partial<PlanStep>): PlanStep => ({
  entryId: 'x',
  name: 'Step',
  tier: 0,
  concerns: ['dry-skin'],
  period: 'morning',
  minutesPerDay: 2,
  costGBP: 5,
  why: 'because',
  safetyNotes: '',
  ...over,
});
const base = planFromConcerns(concernsFromPicks(['dry-skin']), DEFAULT_CONSTRAINTS, activeCatalogue);
const planWith = (steps: PlanStep[]): Plan => ({ ...base, steps });
const none = new Set<string>();

describe('routineFromPlan', () => {
  it('splits by period and puts any time in the morning unless it says night', () => {
    const lists = routineFromPlan(
      planWith([
        step({ entryId: 'a', name: 'Cleanse', period: 'morning' }),
        step({ entryId: 'b', name: 'Cream', period: 'evening' }),
        step({ entryId: 'c', name: 'Drink water', period: 'any' }),
        step({ entryId: 'd', name: 'Night mask', period: 'any' }),
      ]),
      none,
    );
    expect(lists.morning.map((r) => r.id)).toEqual(['am-a', 'am-c']);
    expect(lists.evening.map((r) => r.id)).toEqual(['pm-b', 'pm-d']);
    expect(lists.morning[0]).toMatchObject({ minutes: 2, hint: 'for ' + base.concerns[0].label.toLowerCase() });
  });

  it('never makes tier 3 or 4 steps a row', () => {
    const lists = routineFromPlan(planWith([step({ entryId: 'p', tier: 3, period: 'any' }), step({ entryId: 'e', tier: 4 }), step({ entryId: 'k' })]), none);
    expect([...lists.morning, ...lists.evening].map((r) => r.id)).toEqual(['am-k']);
  });

  it('keeps ticks by stable id and drops them for steps that left', () => {
    const plan = planWith([step({ entryId: 'a' }), step({ entryId: 'b', period: 'evening' })]);
    const lists = routineFromPlan(plan, new Set(['am-a', 'am-gone']));
    expect(lists.morning[0].done).toBe(true);
    expect(lists.evening[0].done).toBe(false);
    expect(lists.morning.some((r) => r.id === 'am-gone')).toBe(false);
  });

  it('keeps the defaults when nothing is picked, with ticks', () => {
    const empty: Plan = { ...base, concerns: [], steps: [] };
    const lists = routineFromPlan(empty, new Set(['am-spf']));
    expect(lists.morning.map((r) => r.id)).toEqual(DEFAULT_ROUTINE.morning.map((r) => r.id));
    expect(lists.morning.find((r) => r.id === 'am-spf')?.done).toBe(true);
  });

  it('shows an empty routine when concerns exist but the sliders dropped every step', () => {
    expect(routineFromPlan(planWith([]), none)).toEqual({ morning: [], evening: [] });
  });
});

describe('planForAccept', () => {
  it('resolves every period, drops non to-dos and recomputes totals', () => {
    const body = planForAccept(planWith([step({ entryId: 'a', period: 'any' }), step({ entryId: 'p', tier: 3, period: 'any' })]));
    expect(body.steps.map((s) => [s.entryId, s.period])).toEqual([['a', 'morning']]);
    expect(body.totalMinutesPerDay).toBe(2);
    expect(body.totalCostGBP).toBe(5);
  });
  it('signature ignores createdAt', () => {
    expect(acceptSignature({ ...base, createdAt: 'a' })).toBe(acceptSignature({ ...base, createdAt: 'b' }));
  });
});

describe('createPlanAccepter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const planA = planWith([step({ entryId: 'a' })]);
  const planB = planWith([step({ entryId: 'b' })]);

  it('debounces, sends the last plan only, and skips unchanged plans', async () => {
    const send = vi.fn(async () => ({ ok: 1 }));
    const onResult = vi.fn();
    const acc = createPlanAccepter(send, onResult, 800);
    acc.submit(planA, false);
    await vi.advanceTimersByTimeAsync(400);
    acc.submit(planB, false);
    await vi.advanceTimersByTimeAsync(800);
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0] as unknown[])[0]).toMatchObject({ steps: [{ entryId: 'b' }] });
    acc.submit(planB, false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it('sends nothing while loading', async () => {
    const send = vi.fn(async () => ({}));
    const acc = createPlanAccepter(send, () => {});
    acc.submit(planA, true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).not.toHaveBeenCalled();
  });

  it('ignores a stale response and retries after a failure', async () => {
    let release!: (v: string) => void;
    const send = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((r) => (release = r)))
      .mockResolvedValueOnce('second');
    const onResult = vi.fn();
    const acc = createPlanAccepter<string>(send, onResult, 100);
    acc.submit(planA, false);
    await vi.advanceTimersByTimeAsync(100);
    acc.submit(planB, false);
    await vi.advanceTimersByTimeAsync(100);
    release('first');
    await vi.advanceTimersByTimeAsync(0);
    expect(onResult.mock.calls).toEqual([['second']]);

    const failing = vi.fn(async () => null);
    const acc2 = createPlanAccepter(failing, () => {}, 100);
    acc2.submit(planA, false);
    await vi.advanceTimersByTimeAsync(100);
    acc2.submit(planA, false);
    await vi.advanceTimersByTimeAsync(100);
    expect(failing).toHaveBeenCalledTimes(2);
  });
});

describe('MemoryClient.acceptPlan', () => {
  afterEach(() => vi.unstubAllGlobals());
  const client = () => new MemoryClient({ isAuthenticated: true, getAccessToken: async () => 'tok' });

  it('posts the plan with the bearer token', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ accepted_at: 'now', routines: { date_key: 'd', morning: [], evening: [] } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const body = planForAccept(planWith([step({})]));
    const res = await client().acceptPlan(body, '2026-12-14');
    expect(res?.accepted_at).toBe('now');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/day31/api/plan/accept?date=2026-12-14');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string).steps[0].period).toBe('morning');
  });

  it('is silent on failure and without sign in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    expect(await client().acceptPlan({})).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await client().acceptPlan({})).toBeNull();
    const guestFetch = vi.fn();
    vi.stubGlobal('fetch', guestFetch);
    expect(await new MemoryClient().acceptPlan({})).toBeNull();
    expect(guestFetch).not.toHaveBeenCalled();
  });
});
