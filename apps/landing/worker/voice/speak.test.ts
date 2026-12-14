import { DEFAULT_VOICE_ID, VOICES } from '@day31/voice';
import { describe, expect, it, vi } from 'vitest';

import {
  ELEVENLABS_MODEL_ID,
  ELEVENLABS_VOICES,
  MAX_TEXT_CHARS,
  handleVoiceSpeak,
} from './speak';

function makeRequest(body: unknown, method = 'POST'): Request {
  return new Request('https://build40for40.com/day31/api/voice/speak', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /day31/api/voice/speak', () => {
  it('maps every card 588 voice to an ElevenLabs voice profile', () => {
    for (const voice of VOICES) {
      const profile = ELEVENLABS_VOICES[voice.id];
      expect(profile).toBeDefined();
      expect(profile.elevenLabsVoiceId.length).toBeGreaterThan(5);
    }
    const ids = new Set(VOICES.map((v) => ELEVENLABS_VOICES[v.id].elevenLabsVoiceId));
    expect(ids.size).toBe(VOICES.length);
  });

  it('returns 503 voice_not_configured when ELEVENLABS_API_KEY is missing', async () => {
    const fetchImpl = vi.fn();
    const res = await handleVoiceSpeak(
      makeRequest({ text: 'Morning. Three steps today.' }),
      {},
      { fetchImpl },
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'voice_not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects non-POST methods, bad JSON, empty text, overly long text, and unknown voices', async () => {
    const getRes = await handleVoiceSpeak(
      new Request('https://build40for40.com/day31/api/voice/speak', { method: 'GET' }),
      { ELEVENLABS_API_KEY: 'test-key' },
    );
    expect(getRes.status).toBe(405);

    const badJson = await handleVoiceSpeak(
      makeRequest('{not-json'),
      { ELEVENLABS_API_KEY: 'test-key' },
    );
    expect(badJson.status).toBe(400);

    const empty = await handleVoiceSpeak(
      makeRequest({ text: '   ' }),
      { ELEVENLABS_API_KEY: 'test-key' },
    );
    expect(empty.status).toBe(400);

    const tooLong = await handleVoiceSpeak(
      makeRequest({ text: 'a'.repeat(MAX_TEXT_CHARS + 1) }),
      { ELEVENLABS_API_KEY: 'test-key' },
    );
    expect(tooLong.status).toBe(413);

    const badVoice = await handleVoiceSpeak(
      makeRequest({ text: 'Hello', voiceId: 'robot-overlord' }),
      { ELEVENLABS_API_KEY: 'test-key' },
    );
    expect(badVoice.status).toBe(400);
    expect(await badVoice.json()).toEqual({ error: 'invalid_voice' });
  });

  it('calls ElevenLabs with the selected voice profile and streams audio/mpeg back', async () => {
    for (const voice of VOICES) {
      const audioBytes = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
      const fetchImpl = vi.fn<typeof fetch>(async () =>
        new Response(audioBytes, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
      );

      const res = await handleVoiceSpeak(
        makeRequest({ text: voice.exampleLine, voiceId: voice.id }),
        { ELEVENLABS_API_KEY: 'xi-secret-key' },
        { fetchImpl },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('audio/mpeg');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(audioBytes);

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, init] = fetchImpl.mock.calls[0];
      expect(url).toContain(`/v1/text-to-speech/${ELEVENLABS_VOICES[voice.id].elevenLabsVoiceId}`);
      expect((init?.headers as Record<string, string>)['xi-api-key']).toBe('xi-secret-key');
      const sent = JSON.parse(init?.body as string);
      expect(sent.model_id).toBe(ELEVENLABS_MODEL_ID);
      expect(sent.text).toBe(voice.exampleLine);
      expect(sent.voice_settings.stability).toBe(ELEVENLABS_VOICES[voice.id].stability);
    }
  });

  it('defaults to corporate-babe when voiceId is omitted', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
    );

    const res = await handleVoiceSpeak(
      makeRequest({ text: 'Hold still.' }),
      { ELEVENLABS_API_KEY: 'xi-secret-key' },
      { fetchImpl },
    );

    expect(res.status).toBe(200);
    const [url] = fetchImpl.mock.calls[0];
    expect(url).toContain(ELEVENLABS_VOICES[DEFAULT_VOICE_ID].elevenLabsVoiceId);
  });

  it('returns 503 voice_unavailable when ElevenLabs fails or throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const upstreamError = await handleVoiceSpeak(
        makeRequest({ text: 'Hello' }),
        { ELEVENLABS_API_KEY: 'xi-secret-key' },
        { fetchImpl: vi.fn(async () => new Response('quota exceeded', { status: 429 })) as unknown as typeof fetch },
      );
      expect(upstreamError.status).toBe(503);
      expect(await upstreamError.json()).toEqual({ error: 'voice_unavailable' });

      const networkError = await handleVoiceSpeak(
        makeRequest({ text: 'Hello' }),
        { ELEVENLABS_API_KEY: 'xi-secret-key' },
        { fetchImpl: vi.fn(async () => { throw new Error('network down'); }) as unknown as typeof fetch },
      );
      expect(networkError.status).toBe(503);
      expect(await networkError.json()).toEqual({ error: 'voice_unavailable' });
    } finally {
      warn.mockRestore();
    }
  });
});
