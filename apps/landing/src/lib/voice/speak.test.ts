import { DEFAULT_VOICE_ID } from '@day31/voice';
import { describe, expect, it, vi } from 'vitest';

import {
  VOICE_SPEAK_ENDPOINT,
  parseVoiceId,
  pickBrowserVoice,
  requestElevenLabsAudio,
} from './speak';

function fakeVoice(name: string, lang = 'en-GB'): SpeechSynthesisVoice {
  return {
    default: false,
    lang,
    localService: true,
    name,
    voiceURI: name,
  };
}

describe('client voice synthesis and fallback helpers', () => {
  it('validates stored voice ids and defaults to corporate-babe', () => {
    expect(parseVoiceId('corporate-babe')).toBe('corporate-babe');
    expect(parseVoiceId('excited-and-flamboyant')).toBe('excited-and-flamboyant');
    expect(parseVoiceId('big-sister')).toBe('big-sister');
    expect(parseVoiceId('unknown')).toBe(DEFAULT_VOICE_ID);
    expect(parseVoiceId(null)).toBe(DEFAULT_VOICE_ID);
  });

  it('picks fitting browser fallback voices for each card 588 persona', () => {
    const voices = [
      fakeVoice('Serena', 'en-GB'),
      fakeVoice('Daniel', 'en-GB'),
      fakeVoice('Martha', 'en-GB'),
    ];
    expect(pickBrowserVoice(voices, 'corporate-babe')?.name).toBe('Serena');
    expect(pickBrowserVoice(voices, 'excited-and-flamboyant')?.name).toBe('Daniel');
    expect(pickBrowserVoice(voices, 'big-sister')?.name).toBe('Martha');
  });

  it('returns an audio blob and sends auth header on 200 OK', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
    );

    const result = await requestElevenLabsAudio('Hello', 'big-sister', {
      getAccessToken: async () => 'token-123',
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.blob.size).toBe(4);
    }
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(VOICE_SPEAK_ENDPOINT);
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token-123');
    expect(JSON.parse(init?.body as string)).toEqual({ text: 'Hello', voiceId: 'big-sister' });
  });

  it('reports not_configured when the worker returns 503 voice_not_configured', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ error: 'voice_not_configured' }, { status: 503 }),
    );
    const result = await requestElevenLabsAudio('Hello', 'corporate-babe', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, reason: 'not_configured' });
  });

  it('reports unavailable on rate limit or network failure and aborted on AbortError', async () => {
    const rateLimited = await requestElevenLabsAudio('Hello', 'corporate-babe', {
      fetchImpl: vi.fn(async () => new Response('slow down', { status: 429 })) as unknown as typeof fetch,
    });
    expect(rateLimited).toEqual({ ok: false, reason: 'unavailable' });

    const offline = await requestElevenLabsAudio('Hello', 'corporate-babe', {
      fetchImpl: vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch,
    });
    expect(offline).toEqual({ ok: false, reason: 'unavailable' });

    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    const aborted = await requestElevenLabsAudio('Hello', 'corporate-babe', {
      fetchImpl: vi.fn(async () => { throw abortErr; }) as unknown as typeof fetch,
    });
    expect(aborted).toEqual({ ok: false, reason: 'aborted' });
  });
});
