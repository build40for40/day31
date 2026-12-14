import {
  resolveWorkosClientId,
  verifyWorkosRequest,
  type VerifyWorkosOptions,
  type WorkosSession,
} from './auth';
import { MirrorMemory } from './memory/brain';
import { handleMemoryRequest, isMemoryRoute } from './memory/handler';

export { MirrorMemory };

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

  if (isMemoryRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      return json({ error: 'Sign in to continue.' }, 401);
    }
    return handleMemoryRequest(request, env as Env, route, session.userId);
  }

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
      return handleApiRequest(request, env);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
