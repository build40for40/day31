import type { RemoteMapper, RemoteMapResult } from './understand';

export interface RemoteMapperConfig {
  /** Base URL of the day31 API. Defaults to the same origin. */
  baseUrl?: string;
  isAuthenticated: boolean;
  getAccessToken?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export const CONCERNS_MAP_PATH = '/concerns/map';

/** Validates the route's answer. Anything unexpected is null, so the caller falls back to the local mapper. */
export function parseRemoteResult(body: unknown): RemoteMapResult | null {
  if (!body || typeof body !== 'object') return null;
  const { ids, seeAProfessional } = body as { ids?: unknown; seeAProfessional?: unknown };
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return null;
  return { ids: ids as string[], seeAProfessional: seeAProfessional === true };
}

/**
 * The optional assistant. The route needs a signed in session (like the other
 * memory routes), so guests get undefined and use the local mapper without a
 * network call. Every failure, including a 503 when the assistant has no key,
 * resolves null: the person never sees an error for this.
 */
export function createRemoteMapper(config: RemoteMapperConfig): RemoteMapper | undefined {
  if (!config.isAuthenticated || !config.getAccessToken) return undefined;
  const base = (config.baseUrl ?? '/day31/api').replace(/\/+$/, '');
  const doFetch = config.fetchImpl ?? ((input, init) => fetch(input, init));
  const getToken = config.getAccessToken;

  return async (text) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 8000);
    try {
      const token = await getToken();
      if (!token) return null;
      const response = await doFetch(`${base}${CONCERNS_MAP_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return parseRemoteResult(await response.json());
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
