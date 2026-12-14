import { DEFAULT_VOICE_ID, VOICES, type VoiceId } from '@day31/voice';

export const VOICE_ENABLED_STORAGE_KEY = 'day31.voice';
export const VOICE_ID_STORAGE_KEY = 'day31.voice.id';
export const VOICE_SPEAK_ENDPOINT = '/day31/api/voice/speak';

const VALID_VOICE_IDS = new Set<string>(VOICES.map((v) => v.id));

export function parseVoiceId(value: unknown): VoiceId {
  if (typeof value === 'string' && VALID_VOICE_IDS.has(value)) {
    return value as VoiceId;
  }
  return DEFAULT_VOICE_ID;
}

export function readStoredVoiceId(): VoiceId {
  if (typeof localStorage === 'undefined') return DEFAULT_VOICE_ID;
  return parseVoiceId(localStorage.getItem(VOICE_ID_STORAGE_KEY));
}

export interface BrowserVoiceProfile {
  preferredNames: readonly string[];
  rate: number;
  pitch: number;
}

export const BROWSER_VOICE_PROFILES: Record<VoiceId, BrowserVoiceProfile> = {
  'corporate-babe': {
    preferredNames: ['Serena', 'Kate', 'Martha', 'Stephanie', 'Google UK English Female', 'Microsoft Libby', 'Microsoft Sonia'],
    rate: 1.02,
    pitch: 1.05,
  },
  'excited-and-flamboyant': {
    preferredNames: ['Daniel', 'Oliver', 'Arthur', 'Google UK English Male', 'Microsoft Ryan', 'Aaron', 'Alex'],
    rate: 1.08,
    pitch: 1.15,
  },
  'big-sister': {
    preferredNames: ['Martha', 'Kate', 'Serena', 'Samantha', 'Google UK English Female', 'Microsoft Sonia', 'Microsoft Libby'],
    rate: 0.94,
    pitch: 1.0,
  },
};

export function pickBrowserVoice(
  voices: readonly SpeechSynthesisVoice[],
  voiceId: VoiceId,
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const { preferredNames } = BROWSER_VOICE_PROFILES[voiceId];
  for (const name of preferredNames) {
    const match = voices.find((voice) => voice.name.includes(name));
    if (match) return match;
  }
  return (
    voices.find((v) => v.lang === 'en-GB') ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null
  );
}

export type SpeakAudioResult =
  | { ok: true; blob: Blob }
  | { ok: false; reason: 'not_configured' | 'unavailable' | 'aborted' };

export interface RequestSpeakOptions {
  signal?: AbortSignal;
  getAccessToken?: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

/**
 * Calls POST /day31/api/voice/speak to synthesise audio via ElevenLabs.
 * Never throws: returns a discriminated result so the caller can seamlessly
 * fall back to browser speechSynthesis when the key is absent or ElevenLabs fails.
 */
export async function requestElevenLabsAudio(
  text: string,
  voiceId: VoiceId,
  options: RequestSpeakOptions = {},
): Promise<SpeakAudioResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'audio/mpeg',
  };

  if (options.getAccessToken) {
    try {
      const token = await options.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Guest fallback is allowed on the endpoint.
    }
  }

  try {
    const res = await fetchFn(VOICE_SPEAK_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, voiceId }),
      signal: options.signal,
    });

    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) return { ok: true, blob };
      return { ok: false, reason: 'unavailable' };
    }

    if (res.status === 503) {
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error === 'voice_not_configured') {
          return { ok: false, reason: 'not_configured' };
        }
      } catch {
        // Ignore malformed JSON and treat as transient unavailability.
      }
    }

    return { ok: false, reason: 'unavailable' };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, reason: 'aborted' };
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return { ok: false, reason: 'aborted' };
    }
    return { ok: false, reason: 'unavailable' };
  }
}
