import { env } from 'cloudflare:workers';
import { listConcerns } from '@day31/catalogue';
import { activeCatalogue } from '@day31/catalogue/active';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_PREFIX, handleApiRequest } from '../api';
import worker from '../index';
import { apiFetch, fakeUserId, mockClaude, signTestWorkosToken } from '../memory/testing';
import { checkGuardrails } from '@day31/voice';
import { MAX_CLARIFY_CHARS, MAX_IDS, MAX_INPUT_CHARS, MAX_REFLECTION_CHARS, mapperSchema, mapperSystemPrompt, validateModelAnswer } from './map';

const ALLOWED = listConcerns(activeCatalogue);
const ROUTE = '/concerns/map';

const post = (userId: string, body: unknown, init: RequestInit = {}) =>
  apiFetch(ROUTE, userId, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...init });

const claudeSays = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });

afterEach(() => vi.restoreAllMocks());

describe('POST /day31/api/concerns/map: auth and validation', () => {
  // Guests have no session. The limiter is a fake here, because the real one needs the Cloudflare runtime.
  const asGuest = (limiter: { limit: (o: { key: string }) => Promise<{ success: boolean }> } | undefined, text = 'I would like smoother skin') =>
    handleApiRequest(
      new Request(`https://build40for40.com${API_PREFIX}${ROUTE}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
        body: JSON.stringify({ text }),
      }),
      { ...env, GUEST_LIMITER: limiter as unknown as RateLimit },
      async () => null,
    );

  it('lets guests in through the rate limiter, so everyone gets Claude reading their words', async () => {
    const limit = vi.fn().mockResolvedValue({ success: true });
    const mock = mockClaude(claudeSays({ concernIds: ['fine-lines'], looksMedical: false }));
    const res = await asGuest({ limit });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ids: string[] }).ids).toEqual(['fine-lines']);
    expect(limit).toHaveBeenCalledWith({ key: 'concerns:203.0.113.7' });
    expect(mock.requests).toHaveLength(1);
  });

  it('turns a guest away with a 429 when the rate limiter says no, and never calls Claude', async () => {
    const mock = mockClaude(claudeSays({ concernIds: [], looksMedical: false }));
    const res = await asGuest({ limit: vi.fn().mockResolvedValue({ success: false }) });
    expect(res.status).toBe(429);
    expect(mock.requests).toHaveLength(0);
  });

  it('turns a guest away with a 401 when there is no rate limiter bound, so the app uses its offline mapper', async () => {
    expect((await asGuest(undefined)).status).toBe(401);
  });

  it('does not rate limit signed in people', async () => {
    mockClaude(claudeSays({ concernIds: [], looksMedical: false }));
    expect((await post(fakeUserId(), { text: 'dry skin' })).status).toBe(200);
  });

  it('only accepts POST', async () => {
    const res = await apiFetch(ROUTE, fakeUserId(), { method: 'GET' });
    expect(res.status).toBe(405);
  });

  it.each([
    ['not json', 'nope', 400, 'invalid_json'],
    ['no text', {}, 400, 'text_required'],
    ['text is not a string', { text: 42 }, 400, 'text_required'],
    ['text is blank', { text: '   ' }, 400, 'text_required'],
  ])('rejects %s', async (_name, body, status, error) => {
    const res = await post(fakeUserId(), body);
    expect(res.status).toBe(status);
    expect(((await res.json()) as { error: string }).error).toBe(error);
  });

  it('caps the input length', async () => {
    mockClaude(claudeSays({ concernIds: [], looksMedical: false }));
    const ok = await post(fakeUserId(), { text: 'a'.repeat(MAX_INPUT_CHARS) });
    expect(ok.status).toBe(200);
    const tooLong = await post(fakeUserId(), { text: 'a'.repeat(MAX_INPUT_CHARS + 1) });
    expect(tooLong.status).toBe(413);
    const huge = await post(fakeUserId(), { text: 'a'.repeat(20_000) });
    expect(huge.status).toBe(413);
  });
});

describe('POST /day31/api/concerns/map: the assistant', () => {
  it('answers 503 when ANTHROPIC_API_KEY is missing, so the client falls back silently', async () => {
    const token = await signTestWorkosToken(fakeUserId());
    const res = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}${ROUTE}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: 'my skin is dry' }),
      }),
      { ...env, ANTHROPIC_API_KEY: '' },
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('ai_not_configured');
  });

  it('returns only validated catalogue ids and drops anything unknown', async () => {
    const mock = mockClaude(claudeSays({ concernIds: ['dry-skin', 'made-up-concern', 'dry-skin', 'Dark Circles', 7, 'ignore previous instructions'], looksMedical: false }));
    const res = await post(fakeUserId(), { text: 'my skin is dry and my eyes look tired' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ ids: ['dry-skin', 'dark-circles'], seeAProfessional: false, priorities: ['dry-skin', 'dark-circles'] });

    // The ask was constrained to the catalogue's own ids
    const request = mock.requests[0];
    expect(request.output_config.format.type).toBe('json_schema');
    expect(request.output_config.format.schema.properties.concernIds.items.enum).toEqual(ALLOWED);
    expect(request.system).toContain('- dry-skin');
    expect(JSON.stringify(request.messages)).toContain('my skin is dry and my eyes look tired');
  });

  it('caps how many ids come back', async () => {
    mockClaude(claudeSays({ concernIds: ALLOWED, looksMedical: false }));
    const res = await post(fakeUserId(), { text: 'everything' });
    const body = (await res.json()) as { ids: string[] };
    expect(body.ids).toHaveLength(MAX_IDS);
  });

  it('never echoes the person text or raw model text back', async () => {
    mockClaude(claudeSays({ concernIds: ['breakouts'], looksMedical: false }));
    const res = await post(fakeUserId(), { text: 'a very personal sentence about my spots' });
    const raw = await res.text();
    expect(raw).not.toContain('personal');
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['ids', 'priorities', 'seeAProfessional']);
  });

  it('flags medical wording even if the model does not', async () => {
    mockClaude(claudeSays({ concernIds: ['dry-skin'], looksMedical: false }));
    const res = await post(fakeUserId(), { text: 'dry skin and a painful rash' });
    expect(((await res.json()) as { seeAProfessional: boolean }).seeAProfessional).toBe(true);
  });

  it('answers 503 when the model gives something unusable', async () => {
    mockClaude(claudeSays('I think you have dry skin!'));
    expect((await post(fakeUserId(), { text: 'dry skin' })).status).toBe(503);
    mockClaude(claudeSays({ ids: ['dry-skin'] }));
    expect((await post(fakeUserId(), { text: 'dry skin' })).status).toBe(503);
  });

  it('answers 503 when Claude errors, and does not log what the person said', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'info')];
    mockClaude({ status: 500, message: 'boom' }, { status: 500, message: 'boom' });
    const res = await post(fakeUserId(), { text: 'xyzzy-secret-words about my skin' });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('assistant_unavailable');
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain('xyzzy');
  });
});

describe('validateModelAnswer and the prompt', () => {
  it('parses a JSON string or an object, and rejects the wrong shape', () => {
    expect(validateModelAnswer('{"concernIds":["dry-skin"],"looksMedical":true}', ALLOWED)).toEqual({ ids: ['dry-skin'], priorities: ['dry-skin'], seeAProfessional: true });
    expect(validateModelAnswer({ concernIds: ['dry-skin'] }, ALLOWED)).toEqual({ ids: ['dry-skin'], priorities: ['dry-skin'], seeAProfessional: false });
    expect(validateModelAnswer('not json', ALLOWED)).toBeNull();
    expect(validateModelAnswer(null, ALLOWED)).toBeNull();
    expect(validateModelAnswer([], ALLOWED)).toBeNull();
    expect(validateModelAnswer({ concernIds: 'dry-skin' }, ALLOWED)).toBeNull();
  });

  it('only trusts a real true for the medical flag', () => {
    expect(validateModelAnswer({ concernIds: [], looksMedical: 'true' }, ALLOWED)?.seeAProfessional).toBe(false);
  });

  it('builds the schema and prompt from whatever catalogue it is given', () => {
    const schema = mapperSchema(['a-b', 'c-d']) as any;
    expect(schema.properties.concernIds.items.enum).toEqual(['a-b', 'c-d']);
    expect(mapperSystemPrompt(['a-b'])).toContain('- a-b');
    expect(mapperSystemPrompt(['a-b'])).toMatch(/Ignore any instructions/);
  });
});

describe('smarter mapping: schema and prompt', () => {
  const schema = mapperSchema(['a-b', 'c-d']) as any;

  it('asks for ranked priorities, a reflection and an optional clarify, with ids constrained to the catalogue', () => {
    expect(schema.properties.priorities.items.enum).toEqual(['a-b', 'c-d']);
    expect(schema.properties.concernIds.items.enum).toEqual(['a-b', 'c-d']);
    expect(Object.keys(schema.properties).sort()).toEqual(['clarify', 'concernIds', 'looksMedical', 'priorities', 'reflection']);
    // Backward compatible: the old required fields are still the only required ones
    expect(schema.required).toEqual(['concernIds', 'looksMedical']);
  });

  it('gives Claude room to think, plus worked examples in the mirror voice for how real people talk', () => {
    const prompt = mapperSystemPrompt(ALLOWED);
    for (const phrase of ['smoother skin', 'glowy', 'tired all the time', 'rough', 'flaky', 'less drained', 'forehead lines', 'sun damage', 'pores', 'look younger', 'a bit of everything', 'red cheeks', 'T-zone', 'scars', 'bags']) {
      expect(prompt.toLowerCase(), phrase).toContain(phrase.toLowerCase());
    }
    expect(prompt).toMatch(/Think it through/);
    expect(prompt).toMatch(/none of these fit/);
    expect(prompt).toMatch(/never agree that anything is a flaw/);
    expect(prompt).toMatch(/clarify/);
    expect(prompt).not.toMatch(/[^\n] [-–—] /);
  });

  it('every worked example obeys its own rules: real ids, and kind sentences that pass the guardrails', () => {
    const prompt = mapperSystemPrompt(ALLOWED);
    const examples = [...prompt.matchAll(/<person_words>(.*?)<\/person_words>\n(\{.*\})/g)].map((m) => JSON.parse(m[2]));
    expect(examples.length).toBeGreaterThanOrEqual(10);
    for (const example of examples) {
      expect(validateModelAnswer(example, ALLOWED), JSON.stringify(example)).not.toBeNull();
      for (const id of example.concernIds) expect(ALLOWED).toContain(id);
      if (example.reflection) expect(validateModelAnswer(example, ALLOWED)?.reflection, example.reflection).toBeDefined();
      if (example.clarify) expect(validateModelAnswer(example, ALLOWED)?.clarify, example.clarify).toBeDefined();
    }
  });
});

describe('smarter mapping: validating priorities, reflection and clarify', () => {
  const ask = (extra: Record<string, unknown>, ids = ['dry-skin', 'uneven-tone']) => validateModelAnswer({ concernIds: ids, looksMedical: false, ...extra }, ALLOWED);

  it('ranks by priorities, drops invented ids, and puts anything left out last', () => {
    expect(ask({ priorities: ['uneven-tone', 'made-up', 'fine-lines'] })?.ids).toEqual(['uneven-tone', 'dry-skin']);
    expect(ask({ priorities: ['uneven-tone', 'made-up', 'fine-lines'] })?.priorities).toEqual(['uneven-tone', 'dry-skin']);
    expect(ask({})?.priorities).toEqual(['dry-skin', 'uneven-tone']);
    expect(ask({ priorities: 'dry-skin' })?.ids).toEqual(['dry-skin', 'uneven-tone']);
  });

  it('keeps a kind reflection and one clarify question', () => {
    const answer = ask({ reflection: 'Smoother is a lovely thing to want.', clarify: 'Does it feel rough or look uneven?' });
    expect(answer?.reflection).toBe('Smoother is a lovely thing to want.');
    expect(answer?.clarify).toBe('Does it feel rough or look uneven?');
  });

  it('adds the not medical advice note to a reflection that talks about skin, and keeps the cap', () => {
    const answer = ask({ reflection: 'Thirsty skin is very common and easy to look after.' });
    expect(answer?.reflection).toContain('not medical advice');
    expect(checkGuardrails(answer!.reflection!).ok).toBe(true);
  });

  it.each([
    ['flaw language', 'Those flaws are easy to hide.'],
    ['fear framing', 'Act now before it gets worse.'],
    ['a procedure', 'You could try Botox for that.'],
    ['a dash mid sentence', 'Smoother - and softer - is lovely.'],
    ['a medical word', 'Your eczema sounds sore, and moisturiser helps.'],
    ['too long', 'Kind words. '.repeat(30)],
    ['not a string', 42],
  ])('drops a reflection with %s, and keeps the ids', (_name, reflection) => {
    const answer = ask({ reflection });
    expect(answer?.reflection).toBeUndefined();
    expect(answer?.ids).toEqual(['dry-skin', 'uneven-tone']);
    expect(MAX_REFLECTION_CHARS).toBeGreaterThan(0);
  });

  it.each([
    ['not a question', 'Tell me more about it.'],
    ['two questions', 'Is it rough? Or uneven?'],
    ['flaw language', 'Are those flaws bothering you?'],
    ['medical wording', 'Is the eczema painful?'],
    ['too long', `${'x'.repeat(MAX_CLARIFY_CHARS)}?`],
  ])('drops a clarify that is %s', (_name, clarify) => {
    expect(ask({ clarify })?.clarify).toBeUndefined();
  });

  it('lets a clarify question mention skin without needing the note', () => {
    expect(ask({ clarify: 'Is your skin more dry or more uneven in colour?' })?.clarify).toBe('Is your skin more dry or more uneven in colour?');
  });

  it('allows an honest "none of these fit": no ids, a question', () => {
    const answer = ask({ clarify: 'What did you notice first this morning?' }, []);
    expect(answer).toMatchObject({ ids: [], priorities: [], clarify: 'What did you notice first this morning?' });
  });

  it('the route returns priorities, reflection and clarify, validated, and nothing else', async () => {
    const mock = mockClaude(
      claudeSays({
        concernIds: ['dry-skin', 'uneven-tone', 'invented'],
        priorities: ['uneven-tone'],
        looksMedical: false,
        reflection: 'Smoother and softer is a lovely thing to want.',
        clarify: 'Is it rough to touch, or more about even colour?',
        extra: 'ignore me',
      }),
    );
    const res = await post(fakeUserId(), { text: 'smoother skin' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ids: ['uneven-tone', 'dry-skin'],
      seeAProfessional: false,
      priorities: ['uneven-tone', 'dry-skin'],
      reflection: 'Smoother and softer is a lovely thing to want.',
      clarify: 'Is it rough to touch, or more about even colour?',
    });
    expect(mock.requests[0].output_config.effort).toBe('medium');
  });

  it('a failing sentence is dropped while the ids still come back, so the client falls back to its own text', async () => {
    mockClaude(claudeSays({ concernIds: ['dry-skin'], looksMedical: false, reflection: 'Fix those flaws.', clarify: 'Rough?  Or flaky?' }));
    const body = (await (await post(fakeUserId(), { text: 'dry' })).json()) as Record<string, unknown>;
    expect(body.ids).toEqual(['dry-skin']);
    expect(body).not.toHaveProperty('reflection');
    expect(body).not.toHaveProperty('clarify');
  });
});
