/**
 * POST /day31/api/voice/speak: synthesises speech for the mirror's three voices
 * (Superthread card 588) using ElevenLabs.
 *
 * Privacy: the text is sent to ElevenLabs to produce audio and nowhere else.
 * It is never logged or stored.
 *
 * Fallback: when ELEVENLABS_API_KEY is missing, returns 503 with
 * `error: 'voice_not_configured'`. When ElevenLabs fails or times out, returns
 * 503 with `error: 'voice_unavailable'`. In both cases the browser quietly
 * falls back to window.speechSynthesis.
 */
import { DEFAULT_VOICE_ID, VOICES, type VoiceId } from '@day31/voice';

export const VOICE_SPEAK_ROUTE = '/voice/speak';
export const MAX_TEXT_CHARS = 500;
const MAX_BODY_BYTES = 4_096;
const TIMEOUT_MS = 10_000;

export const ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5';
export const ELEVENLABS_OUTPUT_FORMAT = 'mp3_44100_128';

export interface ElevenLabsVoiceProfile {
  elevenLabsVoiceId: string;
  stability: number;
  similarityBoost: number;
  style: number;
}

/**
 * Premade ElevenLabs voice profiles mapped to the three card 588 voices:
 * - corporate-babe: Alice (clear, polished, warm British female)
 * - excited-and-flamboyant: Charlie (energetic, playful, expressive male)
 * - big-sister: Lily (British female, pushed more expressive for the bubbly Essex big sister)
 */
export const ELEVENLABS_VOICES: Record<VoiceId, ElevenLabsVoiceProfile> = {
  'corporate-babe': {
    elevenLabsVoiceId: 'Xb7hH8MSUJpSbSDYk0k2',
    stability: 0.55,
    similarityBoost: 0.78,
    style: 0.15,
  },
  'excited-and-flamboyant': {
    elevenLabsVoiceId: 'IKne3meq5aSn9XLyUdCD',
    stability: 0.25,
    similarityBoost: 0.75,
    style: 0.85,
  },
  'big-sister': {
    elevenLabsVoiceId: 'pFZP5JQG7iQjIQuC4Bku',
    stability: 0.4,
    similarityBoost: 0.75,
    style: 0.55,
  },
};

const VALID_VOICE_IDS = new Set<string>(VOICES.map((v) => v.id));

export const isVoiceRoute = (route: string): boolean => route === VOICE_SPEAK_ROUTE;

export function isVoiceId(value: unknown): value is VoiceId {
  return typeof value === 'string' && VALID_VOICE_IDS.has(value);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

interface ParsedSpeakBody {
  text: string;
  voiceId: VoiceId;
}

async function readSpeakBody(request: Request): Promise<ParsedSpeakBody | Response> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) return json({ error: 'text_too_long' }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: 'text_too_long' }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'invalid_json' }, 400);
  }

  const { text, voiceId } = body as { text?: unknown; voiceId?: unknown };
  if (typeof text !== 'string') return json({ error: 'text_required' }, 400);
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return json({ error: 'text_required' }, 400);
  if (trimmed.length > MAX_TEXT_CHARS) return json({ error: 'text_too_long' }, 413);

  if (voiceId !== undefined && !isVoiceId(voiceId)) {
    return json({ error: 'invalid_voice' }, 400);
  }

  return {
    text: trimmed,
    voiceId: voiceId ?? DEFAULT_VOICE_ID,
  };
}

export interface VoiceSpeakDeps {
  /** Tests can supply a fake fetch implementation. */
  fetchImpl?: typeof fetch;
}

export async function handleVoiceSpeak(
  request: Request,
  env: Partial<Pick<Env, 'ELEVENLABS_API_KEY'>>,
  deps: VoiceSpeakDeps = {},
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const parsed = await readSpeakBody(request);
  if (parsed instanceof Response) return parsed;

  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return json(
      {
        error: 'voice_not_configured',
        message: 'ElevenLabs voice synthesis is not configured, so the browser voice is used instead.',
      },
      503,
    );
  }

  const profile = ELEVENLABS_VOICES[parsed.voiceId];
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${profile.elevenLabsVoiceId}?output_format=${ELEVENLABS_OUTPUT_FORMAT}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const fetchFn = deps.fetchImpl ?? fetch;

  try {
    const upstream = await fetchFn(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: parsed.text,
        model_id: ELEVENLABS_MODEL_ID,
        language_code: 'en',
        voice_settings: {
          stability: profile.stability,
          similarity_boost: profile.similarityBoost,
          style: profile.style,
          use_speaker_boost: true,
        },
      }),
      signal: controller.signal,
    });

    if (!upstream.ok || !upstream.body) {
      console.warn(JSON.stringify({ event: 'elevenlabs_tts_failed', status: upstream.status, voiceId: parsed.voiceId }));
      return json({ error: 'voice_unavailable' }, 503);
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') ?? 'audio/mpeg',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: 'elevenlabs_tts_failed',
        kind: error instanceof Error ? error.name : 'unknown',
        voiceId: parsed.voiceId,
      }),
    );
    return json({ error: 'voice_unavailable' }, 503);
  } finally {
    clearTimeout(timer);
  }
}
