import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Concern, type Plan } from '@day31/journey';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { concernsFromPicks, planFromConcerns } from '../concerns/picker';
import { createLlmPlanner, parseLlmPlan, type LlmPlanInput } from './llmPlan';
import { createPlanRefiner, type RefinerState } from './refine';

const concerns: Concern[] = concernsFromPicks(['dry-skin']);
const input: LlmPlanInput = { concerns, constraints: DEFAULT_CONSTRAINTS };
const catalogue = planFromConcerns(concerns, DEFAULT_CONSTRAINTS, activeCatalogue);
const modelPlan = (marker: string): Plan => ({ ...catalogue, steps: catalogue.steps.map((s) => ({ ...s, why: marker })) });
const ok = (plan: Plan, note?: string) => new Response(JSON.stringify({ plan, ...(note ? { note } : {}) }), { status: 200 });

describe('createLlmPlanner', () => {
  it('lets guests ask too, with no token, and the route decides', async () => {
    const fetchImpl = vi.fn(async () => ok(modelPlan('hello'), 'Be kind to yourself.'));
    const planner = createLlmPlanner({ isAuthenticated: false, fetchImpl })!;
    expect(await planner(input)).not.toBeNull();
    const headers = (fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
    expect(headers.Authorization).toBeUndefined();
  });

  it('posts concerns and constraints with the access token, and puts the persons own concerns back', async () => {
    const fetchImpl = vi.fn(async () => ok(modelPlan('hello'), 'Be kind to yourself.'));
    const planner = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => 'tok', fetchImpl })!;
    const result = await planner(input);
    expect(result?.plan.steps[0].why).toBe('hello');
    expect(result?.plan.concerns).toBe(concerns);
    expect(result?.note).toBe('Be kind to yourself.');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/day31/api/plan/build');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const sent = JSON.parse(init.body as string);
    expect(sent.constraints).toEqual(DEFAULT_CONSTRAINTS);
    expect(sent.concerns[0]).toMatchObject({ id: 'dry-skin', seeAProfessional: false });
  });

  it.each([
    ['a 401', async () => new Response('{}', { status: 401 })],
    ['a 503', async () => new Response('{}', { status: 503 })],
    ['a network error', async () => Promise.reject(new Error('offline'))],
    ['not json', async () => new Response('nope', { status: 200 })],
    ['the wrong shape', async () => new Response(JSON.stringify({ plan: { steps: [] } }), { status: 200 })],
  ])('resolves null on %s, so the catalogue plan stays', async (_name, fetchImpl) => {
    const planner = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => 'tok', fetchImpl: fetchImpl as unknown as typeof fetch })!;
    expect(await planner(input)).toBeNull();
  });

  it('resolves null without a token and when it times out', async () => {
    const noToken = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => null, fetchImpl: vi.fn() as never })!;
    expect(await noToken(input)).toBeNull();
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    const slow = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => 'tok', fetchImpl: hang, timeoutMs: 10 })!;
    expect(await slow(input)).toBeNull();
  });

  it('does not call the route for too many concerns', async () => {
    const fetchImpl = vi.fn();
    const planner = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => 'tok', fetchImpl: fetchImpl as never })!;
    expect(await planner({ ...input, concerns: Array.from({ length: 13 }, () => concerns[0]) })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('parseLlmPlan rejects anything that is not the shape the screens read', () => {
    expect(parseLlmPlan(null, input)).toBeNull();
    expect(parseLlmPlan({ plan: { ...catalogue, steps: [{ entryId: 1 }] } }, input)).toBeNull();
    expect(parseLlmPlan({ plan: catalogue }, input)?.plan.steps).toHaveLength(catalogue.steps.length);
  });
});

describe('createPlanRefiner: the catalogue plan is the fallback, and stale answers are ignored', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (planner: Parameters<typeof createPlanRefiner>[0]) => {
    const states: RefinerState[] = [];
    return { states, refiner: createPlanRefiner(planner, (s) => states.push(s), 600) };
  };

  it('debounces: only the last of several quick requests is sent', async () => {
    const planner = vi.fn(async () => ({ plan: modelPlan('x') }));
    const { refiner, states } = setup(planner);
    refiner.request('a', input);
    refiner.request('b', input);
    refiner.request('c', input);
    await vi.advanceTimersByTimeAsync(599);
    expect(planner).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(planner).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toMatchObject({ loading: false, key: 'c' });
  });

  it('asks straight away when immediate', async () => {
    const planner = vi.fn(async () => ({ plan: modelPlan('x') }));
    const { refiner } = setup(planner);
    refiner.request('a', input, true);
    expect(planner).toHaveBeenCalledTimes(1);
  });

  it('ignores an old response that arrives after a newer request', async () => {
    const resolvers: Array<(value: { plan: Plan } | null) => void> = [];
    const planner = vi.fn(() => new Promise<{ plan: Plan } | null>((resolve) => resolvers.push(resolve)));
    const { refiner, states } = setup(planner);
    refiner.request('old', input, true);
    refiner.request('new', input, true);
    resolvers[1]({ plan: modelPlan('new answer') });
    await vi.advanceTimersByTimeAsync(0);
    resolvers[0]({ plan: modelPlan('old answer') });
    await vi.advanceTimersByTimeAsync(0);
    const delivered = states.filter((s) => s.plan);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ key: 'new', loading: false });
    expect(delivered[0].plan?.steps[0].why).toBe('new answer');
  });

  it('aborts the request in flight when a newer one replaces it', async () => {
    const signals: AbortSignal[] = [];
    const planner = vi.fn((_input: LlmPlanInput, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise<null>(() => {});
    });
    const { refiner } = setup(planner);
    refiner.request('a', input, true);
    refiner.request('b', input, true);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it('a failure settles with no plan and failed set, so the caller falls back to the standard plan', async () => {
    const { refiner, states } = setup(async () => null);
    refiner.request('a', input, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toEqual({ loading: false, key: null, plan: null, failed: true, failedKey: 'a' });
    const throwing = setup(async () => {
      throw new Error('boom');
    });
    throwing.refiner.request('a', input, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(throwing.states.at(-1)).toEqual({ loading: false, key: null, plan: null, failed: true, failedKey: 'a' });
  });

  it('cancel drops a queued request and a late answer', async () => {
    let resolve!: (value: { plan: Plan }) => void;
    const planner = vi.fn(() => new Promise<{ plan: Plan }>((r) => (resolve = r)));
    const { refiner, states } = setup(planner);
    refiner.request('a', input);
    refiner.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(planner).not.toHaveBeenCalled();
    refiner.request('b', input, true);
    refiner.cancel();
    resolve({ plan: modelPlan('late') });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.some((s) => s.plan)).toBe(false);
    expect(states.at(-1)?.loading).toBe(false);
  });
});

describe('the person words, priorities and summary', () => {
  it('sends them when given, and leaves them out otherwise', async () => {
    const fetchImpl = vi.fn(async () => ok(modelPlan('x')));
    const planner = createLlmPlanner({ isAuthenticated: true, getAccessToken: async () => 'tok', fetchImpl })!;
    await planner({ ...input, words: 'smoother skin', priorities: ['dry-skin'], reflection: 'Lovely.' });
    await planner(input);
    const [, first] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const [, second] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(first.body as string)).toMatchObject({ words: 'smoother skin', priorities: ['dry-skin'], reflection: 'Lovely.' });
    const bare = JSON.parse(second.body as string);
    expect(bare).not.toHaveProperty('words');
    expect(bare).not.toHaveProperty('priorities');
    expect(bare).not.toHaveProperty('reflection');
  });

  it('returns the summary when it is a sensible string, and ignores it otherwise', () => {
    const plan = modelPlan('x');
    expect(parseLlmPlan({ plan, summary: ' We start gently. ' }, input)?.summary).toBe('We start gently.');
    expect(parseLlmPlan({ plan, summary: 5 }, input)?.summary).toBeUndefined();
    expect(parseLlmPlan({ plan, summary: 'x'.repeat(800) }, input)?.summary).toBeUndefined();
    expect(parseLlmPlan({ plan }, input)).toEqual({ plan: expect.anything() });
  });

  it('the refiner hands the summary on with the plan', async () => {
    const states: RefinerState[] = [];
    const refiner = createPlanRefiner(async () => ({ plan: modelPlan('x'), summary: 'We start gently.' }), (s) => states.push(s), 0);
    refiner.request('k', input, true);
    await vi.waitFor(() => expect(states.at(-1)?.summary).toBe('We start gently.'));
    expect(states.at(-1)).toMatchObject({ loading: false, key: 'k' });
  });
});
