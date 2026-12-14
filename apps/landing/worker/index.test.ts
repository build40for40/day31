import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import { WORKOS_CLIENT_IDS } from '../src/lib/auth/workos';
import { verifyWorkosRequest, workosIssuer } from './auth';
import { handleApiRequest } from './api';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const testClientId = WORKOS_CLIENT_IDS.staging;
const testIssuer = workosIssuer(testClientId);
const testKeys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }],
});

async function makeToken(sub = 'user_mirror_1', sid = 'session_1') {
  return new SignJWT({ sid })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setSubject(sub)
    .setIssuer(testIssuer)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

describe('landing worker API', () => {
  it('returns 401 on GET /day31/api/me when unauthenticated', async () => {
    const res = await handleApiRequest(
      new Request('http://localhost:8787/day31/api/me'),
      {},
      (req, opts) => verifyWorkosRequest(req, { ...opts, keys: testKeys }),
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sign in to continue.' });
  });

  it('returns the authenticated user on GET /day31/api/me with a valid token', async () => {
    const token = await makeToken('user_mirror_1', 'session_abc');
    const res = await handleApiRequest(
      new Request('http://localhost:8787/day31/api/me', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      {},
      (req, opts) => verifyWorkosRequest(req, { ...opts, keys: testKeys }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      user: {
        id: 'user_mirror_1',
        sessionId: 'session_abc',
      },
    });
  });

  it('returns the active WorkOS clientId on GET /day31/api/auth/config', async () => {
    const prodRes = await handleApiRequest(
      new Request('https://build40for40.com/day31/api/auth/config'),
      {},
    );
    expect(prodRes.status).toBe(200);
    expect(await prodRes.json()).toEqual({
      clientId: WORKOS_CLIENT_IDS.production,
    });

    const overrideRes = await handleApiRequest(
      new Request('https://build40for40.com/day31/api/auth/config'),
      { WORKOS_CLIENT_ID: WORKOS_CLIENT_IDS.staging },
    );
    expect(await overrideRes.json()).toEqual({
      clientId: WORKOS_CLIENT_IDS.staging,
    });
  });

  it('returns health status on GET /day31/api/health', async () => {
    const res = await handleApiRequest(
      new Request('http://localhost:8787/day31/api/health'),
      {},
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      service: 'day31',
      ai_configured: false,
      voice_configured: false,
      photos_bucket_configured: false,
    });
  });

  it('returns 401 on unauthenticated memory, routine, journal, and chat routes', async () => {
    for (const [method, path] of [
      ['GET', '/day31/api/memory'],
      ['GET', '/day31/api/plan'],
      ['POST', '/day31/api/plan/accept'],
      ['GET', '/day31/api/routines'],
      ['GET', '/day31/api/journal'],
      ['GET', '/day31/api/journal/photo?date_key=2026-12-14&period=morning'],
      ['POST', '/day31/api/journal/photo'],
      ['POST', '/day31/api/chat'],
      ['POST', '/day31/api/analyze'],
      ['POST', '/day31/api/sessions/end'],
    ] as const) {
      const res = await handleApiRequest(
        new Request(`http://localhost:8787${path}`, {
          method,
          headers: { 'X-User-Id': 'untrusted_header_value' },
        }),
        {},
        (req, opts) => verifyWorkosRequest(req, { ...opts, keys: testKeys }),
      );
      expect(res.status).toBe(401);
    }
  });

  it('returns 503 voice_not_configured on POST /day31/api/voice/speak when key is missing', async () => {
    const res = await handleApiRequest(
      new Request('http://localhost:8787/day31/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Morning.', voiceId: 'corporate-babe' }),
      }),
      {
        GUEST_LIMITER: { limit: async () => ({ success: true }) } as unknown as RateLimit,
      },
      (req, opts) => verifyWorkosRequest(req, { ...opts, keys: testKeys }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'voice_not_configured' });
  });

  it('returns 404 for unknown API routes', async () => {
    const res = await handleApiRequest(
      new Request('http://localhost:8787/day31/api/unknown'),
      {},
    );
    expect(res.status).toBe(404);
  });
});
