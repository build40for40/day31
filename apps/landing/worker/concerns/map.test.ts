import { env } from 'cloudflare:workers';
import { listConcerns } from '@day31/catalogue';
import { activeCatalogue } from '@day31/catalogue/active';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_PREFIX, handleApiRequest } from '../api';
import worker from '../index';
import { apiFetch, fakeUserId, mockClaude, signTestWorkosToken } from '../memory/testing';
import { MAX_IDS, MAX_INPUT_CHARS, mapperSchema, mapperSystemPrompt, validateModelAnswer } from './map';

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
    expect(await res.json()).toEqual({ ids: ['dry-skin', 'dark-circles'], seeAProfessional: false });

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
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['ids', 'seeAProfessional']);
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
    expect(validateModelAnswer('{"concernIds":["dry-skin"],"looksMedical":true}', ALLOWED)).toEqual({ ids: ['dry-skin'], seeAProfessional: true });
    expect(validateModelAnswer({ concernIds: ['dry-skin'] }, ALLOWED)).toEqual({ ids: ['dry-skin'], seeAProfessional: false });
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
