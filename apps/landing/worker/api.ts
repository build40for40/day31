/**
 * The /day31/api routes. Kept out of index.ts on purpose: the Worker entry
 * module may only export handlers and Durable Object classes, or local
 * workerd refuses to start ("Incorrect type for map entry 'API_PREFIX'").
 */
import {
  resolveWorkosClientId,
  verifyWorkosRequest,
  type VerifyWorkosOptions,
  type WorkosSession,
} from './auth';
import { AFTER_PICTURE_ROUTE, handleAfterPicture } from './afterPicture';
import { handleMemoryRequest, isMemoryRoute } from './memory/handler';

export const API_PREFIX = '/day31/api';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function stripApiPrefix(pathname: string): string {
  if (pathname === API_PREFIX || pathname === `${API_PREFIX}/`) return '/';
  if (pathname.startsWith(`${API_PREFIX}/`)) return pathname.slice(API_PREFIX.length);
  return pathname;
}

export async function handleApiRequest(
  request: Request,
  env: Partial<Env>,
  verify: (
    req: Request,
    options?: VerifyWorkosOptions,
  ) => Promise<WorkosSession | null> = verifyWorkosRequest,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const route = stripApiPrefix(pathname);
  const clientId = resolveWorkosClientId(request, env.WORKOS_CLIENT_ID);

  if (request.method === 'GET' && route === '/health') {
    return json({
      ok: true,
      service: 'day31',
      ai_configured: Boolean(env.ANTHROPIC_API_KEY?.trim()),
      photos_bucket_configured: Boolean(env.JOURNAL_PHOTOS),
    });
  }

  if (request.method === 'GET' && route === '/auth/config') {
    return json({ clientId });
  }

  if (request.method === 'GET' && route === '/me') {
    const session = await verify(request, { clientId });
    if (!session) {
      return json({ error: 'Sign in to continue.' }, 401);
    }
    return json({
      user: {
        id: session.userId,
        sessionId: session.sessionId ?? null,
      },
    });
  }

  // Spike, off unless AFTER_PICTURE_ENABLED is "true" (see docs/after-picture.md)
  if (route === AFTER_PICTURE_ROUTE) {
    if (env.AFTER_PICTURE_ENABLED !== 'true') return json({ error: 'Not found' }, 404);
    const session = await verify(request, { clientId });
    if (!session) return json({ error: 'Sign in to continue.' }, 401);
    if (!env.GEMINI_API_KEY?.trim()) return json({ error: 'Not available right now.' }, 503);
    return handleAfterPicture(request, env);
  }

  if (isMemoryRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      return json({ error: 'Sign in to continue.' }, 401);
    }
    return handleMemoryRequest(request, env as Env, route, session.userId);
  }

  return json({ error: 'Not found' }, 404);
}
