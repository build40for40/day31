import {
  resolveWorkosClientId,
  verifyWorkosRequest,
  type VerifyWorkosOptions,
  type WorkosSession,
} from './auth';

export interface Env {
  ASSETS?: Fetcher;
  /** Optional override in .dev.vars because `wrangler dev` sees the production hostname. */
  WORKOS_CLIENT_ID?: string;
}

const API_PREFIX = '/day31/api';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function handleApiRequest(
  request: Request,
  env: Env,
  verify: (
    req: Request,
    options?: VerifyWorkosOptions,
  ) => Promise<WorkosSession | null> = verifyWorkosRequest,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const clientId = resolveWorkosClientId(request, env.WORKOS_CLIENT_ID);

  if (request.method === 'GET' && pathname === `${API_PREFIX}/auth/config`) {
    return json({ clientId });
  }

  if (request.method === 'GET' && pathname === `${API_PREFIX}/me`) {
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

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env) {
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
