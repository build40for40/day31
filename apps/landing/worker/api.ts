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
import { handleConcernsMap, isConcernsRoute } from './concerns/map';
import { handleGuideMatch, isGuideMatchRoute } from './guide/match';
import { handlePlan, isPlanRoute } from './plan/plan';
import { handleMemoryRequest, isMemoryRoute } from './memory/handler';
import { handleVoiceSpeak, isVoiceRoute } from './voice/speak';
import { handleWeatherRequest } from './weather';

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
      voice_configured: Boolean(env.ELEVENLABS_API_KEY?.trim()),
      photos_bucket_configured: Boolean(env.JOURNAL_PHOTOS),
    });
  }

  if (request.method === 'GET' && route === '/auth/config') {
    return json({ clientId });
  }

  if (request.method === 'GET' && route === '/weather') {
    return handleWeatherRequest(request);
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

  // The assistant for "tell me in your own words". Open to guests too, so everyone gets Claude's reading of
  // "smoother skin" and not only the offline word list. Guests are rate limited by IP, and with no limiter
  // bound they are turned away (the browser then uses the offline mapper). Nothing is stored or logged.
  if (isConcernsRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      const limiter = (env as Env).GUEST_LIMITER;
      if (!limiter) return json({ error: 'Sign in to continue.' }, 401);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await limiter.limit({ key: `concerns:${ip}` });
      if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
    }
    return handleConcernsMap(request, env);
  }

  if (isVoiceRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      const limiter = (env as Env).GUEST_LIMITER;
      if (!limiter) return json({ error: 'Sign in to continue.' }, 401);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await limiter.limit({ key: `voice:${ip}` });
      if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
    }
    return handleVoiceSpeak(request, env);
  }

  // One-shot hologram guide gender matcher: open to guests through the same IP rate limit.
  // Never stores or logs the frame; on any failure the browser quietly keeps its current guide.
  if (isGuideMatchRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      const limiter = (env as Env).GUEST_LIMITER;
      if (!limiter) return json({ error: 'Sign in to continue.' }, 401);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await limiter.limit({ key: `guide:${ip}` });
      if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
    }
    return handleGuideMatch(request, env);
  }

  // The model as the brain of the plan, choosing only from the catalogue. Same rules as the route above:
  // signed in only, guests keep the deterministic builder in the browser. Any failure is a 503 and the app keeps its plan.
  if (isPlanRoute(route)) {
    const session = await verify(request, { clientId });
    if (!session) {
      const limiter = (env as Env).GUEST_LIMITER;
      if (!limiter) return json({ error: 'Sign in to continue.' }, 401);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await limiter.limit({ key: `plan:${ip}` });
      if (!success) return json({ error: 'Too many requests. Try again in a minute.' }, 429);
    }
    return handlePlan(request, env);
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
