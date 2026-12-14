import type { RemoteMapper, RemoteMapResult } from './understand';

export interface RemoteMapperConfig {
  /** Base URL of the day31 API. Defaults to the same origin. */
  baseUrl?: string;
  isAuthenticated: boolean;
  getAccessToken?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** The client's own caps on what the Worker may send back, a little above the Worker's. */
const MAX_REMOTE_REFLECTION = 400;
const MAX_REMOTE_CLARIFY = 200;

export const CONCERNS_MAP_PATH = '/concerns/map';

/** Validates the route's answer. Anything unexpected is null, so the caller falls back to the local mapper. */
export function parseRemoteResult(body: unknown): RemoteMapResult | null {
  if (!body || typeof body !== 'object') return null;
  const { ids, seeAProfessional, priorities, reflection, clarify } = body as Record<string, unknown>;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return null;
  const result: RemoteMapResult = { ids: ids as string[], seeAProfessional: seeAProfessional === true };
  // The newer fields are optional: an older Worker leaves them out, and a malformed one is simply ignored.
  if (Array.isArray(priorities) && priorities.every((id) => typeof id === 'string')) result.priorities = priorities as string[];
  const sentence = (value: unknown, max: number): string | undefined =>
    typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
  const kind = sentence(reflection, MAX_REMOTE_REFLECTION);
  if (kind) result.reflection = kind;
  const question = sentence(clarify, MAX_REMOTE_CLARIFY);
  if (question) result.clarify = question;
  return result;
}

/**
 * The assistant, for everyone. Signed in people send their token, guests send
 * none and the Worker rate limits them by IP. Every failure, including a 401 or
 * 429 for a guest or a 503 when the assistant has no key, resolves null and the
 * local mapper answers instead: the person never sees an error for this.
 */
export function createRemoteMapper(config: RemoteMapperConfig): RemoteMapper | undefined {
  const base = (config.baseUrl ?? '/day31/api').replace(/\/+$/, '');
  const doFetch = config.fetchImpl ?? ((input, init) => fetch(input, init));
  const getToken = config.getAccessToken;

  return async (text) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 8000);
    try {
      // Signed in people send their token. Guests send none and are rate limited by the Worker instead.
      const token = config.isAuthenticated && getToken ? await getToken() : null;
      const response = await doFetch(`${base}${CONCERNS_MAP_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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
