// @vitest-environment node
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import { WORKOS_CLIENT_IDS } from '../src/lib/auth/workos';
import {
  authenticate,
  resolveWorkosClientId,
  verifyWorkosRequest,
  workosIssuer,
} from './auth';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const clientId = 'client_test';
const issuer = workosIssuer(clientId);
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }],
});

function sign(claims: { iss?: string; exp?: string; sub?: string; sid?: string } = {}) {
  const builder = new SignJWT(claims.sid ? { sid: claims.sid } : {})
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(claims.iss ?? issuer)
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '5m');

  if (claims.sub !== '') {
    builder.setSubject(claims.sub ?? 'user_test');
  }

  return builder.sign(privateKey);
}

const withToken = (token?: string, url = 'https://example.test/day31/api/me') =>
  new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

describe('resolveWorkosClientId', () => {
  it('uses override when provided, otherwise selects by hostname', () => {
    const prodReq = new Request('https://build40for40.com/day31/api/me');
    const localReq = new Request('http://localhost:8787/day31/api/me');

    expect(resolveWorkosClientId(prodReq)).toBe(WORKOS_CLIENT_IDS.production);
    expect(resolveWorkosClientId(localReq)).toBe(WORKOS_CLIENT_IDS.staging);
    expect(resolveWorkosClientId(prodReq, WORKOS_CLIENT_IDS.staging)).toBe(
      WORKOS_CLIENT_IDS.staging,
    );
    expect(resolveWorkosClientId(prodReq, '   ')).toBe(WORKOS_CLIENT_IDS.production);
  });
});

describe('authenticate', () => {
  it('returns the user id from a valid WorkOS access token', async () => {
    expect(await authenticate(withToken(await sign()), keys, issuer)).toBe(
      'user_test',
    );
  });

  it('rejects missing, non-Bearer, foreign, and expired tokens', async () => {
    expect(await authenticate(withToken(), keys, issuer)).toBeNull();
    expect(
      await authenticate(
        new Request('https://example.test/day31/api/me', {
          headers: { Authorization: 'Basic abc123' },
        }),
        keys,
        issuer,
      ),
    ).toBeNull();
    expect(
      await authenticate(
        withToken(await sign({ iss: workosIssuer('client_other') })),
        keys,
        issuer,
      ),
    ).toBeNull();
    expect(
      await authenticate(withToken(await sign({ exp: '1 minute ago' })), keys, issuer),
    ).toBeNull();
  });
});

describe('verifyWorkosRequest', () => {
  it('returns userId, sessionId, and clientId for a valid token', async () => {
    const token = await sign({ sub: 'user_42', sid: 'session_99' });
    const session = await verifyWorkosRequest(withToken(token), {
      clientId,
      keys,
      issuer,
    });

    expect(session).toEqual({
      userId: 'user_42',
      sessionId: 'session_99',
      clientId,
    });
  });

  it('returns null when subject claim is missing', async () => {
    const token = await sign({ sub: '' });
    const session = await verifyWorkosRequest(withToken(token), {
      clientId,
      keys,
      issuer,
    });

    expect(session).toBeNull();
  });
});
