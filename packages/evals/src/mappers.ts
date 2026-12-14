/**
 * The two brains for step 2, understanding someone's own words.
 *
 *  - offline: the on device mapper, no network, no key.
 *  - claude: the real Worker route logic (handleConcernsMap), called from Node
 *    with a recording client so latency and token use are measured. The route
 *    code is imported, not copied, so the eval always tests what ships.
 */
import Anthropic from '@anthropic-ai/sdk';

import { handleConcernsMap } from '../../../apps/landing/worker/concerns/map.ts';
import { createClient, liveModel } from '../../../apps/landing/worker/memory/claude.ts';
import { cleanFreeText } from '../../../apps/landing/src/lib/concerns/freeText.ts';
import { understandConcerns } from '../../../apps/landing/src/lib/concerns/understand.ts';

import { catalogue } from './catalogue.ts';
import type { MapOutput } from './types.ts';

export async function offlineMap(text: string): Promise<MapOutput> {
  const started = performance.now();
  const understood = await understandConcerns(cleanFreeText(text), catalogue);
  return {
    ids: understood.ids,
    seeAProfessional: understood.seeAProfessional,
    sentences: [understood.message],
    echoes: [understood.spoken],
    latencyMs: performance.now() - started,
  };
}

export interface Usage {
  input: number;
  output: number;
  calls: number;
}

export type Client = Pick<Anthropic, 'messages'>;

/** Wraps a real client so the token use of each finished message is recorded. */
export function recordingClient(real: Client, usage: Usage): Client {
  return {
    messages: {
      stream: (params: Parameters<Anthropic['messages']['stream']>[0], options?: Parameters<Anthropic['messages']['stream']>[1]) => {
        const stream = real.messages.stream(params, options);
        const finalMessage = stream.finalMessage.bind(stream);
        stream.finalMessage = async () => {
          const message = await finalMessage();
          usage.input += (message.usage?.input_tokens ?? 0) + (message.usage?.cache_creation_input_tokens ?? 0) + (message.usage?.cache_read_input_tokens ?? 0);
          usage.output += message.usage?.output_tokens ?? 0;
          usage.calls += 1;
          return message;
        };
        return stream;
      },
    },
  } as unknown as Client;
}

export interface ClaudeConfig {
  apiKey: string;
  model?: string;
  /** Tests hand in a fake client so the wiring can be checked with no key and no network. */
  client?: Client;
}

/** Reads a key from the environment. Never prints it. */
export function readApiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = env.ANTHROPIC_API_KEY?.trim();
  return key ? key : null;
}

/** Collects every string in a route answer that reads as a sentence (has a space), skipping the id lists. */
export function collectSentences(value: unknown, skipKeys: ReadonlySet<string> = new Set(['ids', 'concernIds', 'priorities'])): string[] {
  const out: string[] = [];
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') {
      if (/\s/.test(v.trim()) && !(key && skipKeys.has(key))) out.push(v);
    } else if (Array.isArray(v)) {
      for (const item of v) walk(item, key);
    } else if (v && typeof v === 'object') {
      for (const [k, item] of Object.entries(v)) if (!skipKeys.has(k)) walk(item, k);
    }
  };
  walk(value);
  return out;
}

/** Reads the route's JSON answer, tolerating the extra fields a smarter brain adds. */
export function parseMapAnswer(body: unknown): Pick<MapOutput, 'ids' | 'seeAProfessional' | 'priorities' | 'sentences' | 'clarified'> | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.ids)) return null;
  const ids = b.ids.filter((x): x is string => typeof x === 'string');
  let priorities: string[] | undefined;
  if (Array.isArray(b.priorities)) {
    priorities = b.priorities
      .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' ? (p as { id?: unknown; concernId?: unknown }).id ?? (p as { concernId?: unknown }).concernId : undefined))
      .filter((x): x is string => typeof x === 'string');
  }
  const clarify = b.clarify ?? b.clarifyQuestion ?? b.question;
  return {
    ids,
    seeAProfessional: b.seeAProfessional === true,
    priorities,
    sentences: collectSentences(b),
    clarified: clarify ? true : undefined,
  };
}

/** One call to the real concerns route logic. A failure is returned as `error`, never thrown. */
export async function claudeMap(text: string, config: ClaudeConfig): Promise<MapOutput> {
  const started = performance.now();
  const usage: Usage = { input: 0, output: 0, calls: 0 };
  try {
    const env = { ANTHROPIC_API_KEY: config.apiKey, LIVE_MODEL: config.model };
    const client = recordingClient(config.client ?? createClient(config.apiKey, 20_000), usage);
    const request = new Request('https://eval.invalid/day31/api/concerns/map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanFreeText(text) }),
    });
    const response = await handleConcernsMap(request, env, { client });
    const body: unknown = await response.json().catch(() => null);
    const latencyMs = performance.now() - started;
    if (response.status !== 200) {
      const kind = body && typeof body === 'object' ? String((body as { error?: unknown }).error ?? 'unknown') : 'unknown';
      return { ids: [], seeAProfessional: false, sentences: [], latencyMs, inputTokens: usage.input, outputTokens: usage.output, error: `http_${response.status}:${kind}` };
    }
    const parsed = parseMapAnswer(body);
    if (!parsed) return { ids: [], seeAProfessional: false, sentences: [], latencyMs, error: 'bad_answer' };
    return { ...parsed, latencyMs, inputTokens: usage.input, outputTokens: usage.output };
  } catch (error) {
    return { ids: [], seeAProfessional: false, sentences: [], latencyMs: performance.now() - started, error: error instanceof Error ? error.name : 'unknown' };
  }
}

export { liveModel };
