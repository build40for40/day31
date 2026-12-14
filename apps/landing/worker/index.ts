import { API_PREFIX, handleApiRequest } from './api';
import { MirrorMemory } from './memory/brain';

// Only handlers and Durable Object classes may be exported from here (see api.ts)
export { MirrorMemory };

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
