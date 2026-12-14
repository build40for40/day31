import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

import { workosClientId } from '../src/lib/auth/workos';

export interface WorkosSession {
  userId: string;
  sessionId?: string;
  clientId: string;
}

export interface VerifyWorkosOptions {
  clientId?: string;
  keys?: JWTVerifyGetKey;
  issuer?: string;
}

const keySets = new Map<string, JWTVerifyGetKey>();

export function workosKeys(clientId: string): JWTVerifyGetKey {
  let keys = keySets.get(clientId);
  if (!keys) {
    keys = createRemoteJWKSet(
      new URL(`https://api.workos.com/sso/jwks/${clientId}`),
    );
    keySets.set(clientId, keys);
  }
  return keys;
}

export const workosIssuer = (clientId: string): string =>
  `https://api.workos.com/user_management/${clientId}`;

/**
 * Picks the WorkOS client ID for an incoming request.
 * Allows an explicit override (via WORKOS_CLIENT_ID in .dev.vars) because
 * `wrangler dev` sees the production route hostname locally.
 */
export function resolveWorkosClientId(
  request: Request,
  overrideClientId?: string,
): string {
  const trimmed = overrideClientId?.trim();
  if (trimmed) return trimmed;
  return workosClientId(new URL(request.url).hostname);
}

/**
 * Extracts a Bearer token from the Authorization header, or returns null.
 */
export function extractBearerToken(request: Request): string | null {
  return request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1] ?? null;
}

/**
 * Verifies a WorkOS AuthKit access token and returns the authenticated session,
 * or null when the request has no valid Bearer token.
 *
 * Reusable across Day 31 Workers (landing API, assistant memory Worker, etc.).
 */
export async function verifyWorkosRequest(
  request: Request,
  options: VerifyWorkosOptions = {},
): Promise<WorkosSession | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const clientId = resolveWorkosClientId(request, options.clientId);
  const keys = options.keys ?? workosKeys(clientId);
  const issuer = options.issuer ?? workosIssuer(clientId);

  try {
    const { payload } = await jwtVerify(token, keys, { issuer });
    if (!payload.sub) return null;
    return {
      userId: payload.sub,
      sessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
      clientId,
    };
  } catch {
    return null;
  }
}

/**
 * Convenience helper matching the 40 for 40 joyo signature:
 * returns the signed-in user's WorkOS id, or null when unauthenticated.
 */
export async function authenticate(
  request: Request,
  keys: JWTVerifyGetKey,
  issuer: string,
): Promise<string | null> {
  const session = await verifyWorkosRequest(request, { keys, issuer });
  return session?.userId ?? null;
}
