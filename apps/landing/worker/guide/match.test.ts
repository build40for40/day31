import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';

import {
  handleGuideMatch,
  parseImageDataUrl,
  validateGenderAnswer,
} from './match';

const FAKE_JPEG_DATA_URL = `data:image/jpeg;base64,${'A'.repeat(64)}`;

function fakeClient(responseText: string | Error): Anthropic {
  return {
    messages: {
      stream: () => ({
        finalMessage: async () => {
          if (responseText instanceof Error) throw responseText;
          return {
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: responseText }],
          };
        },
      }),
    },
  } as unknown as Anthropic;
}

describe('guide/match helpers', () => {
  it('accepts valid image data URLs and rejects invalid ones', () => {
    expect(parseImageDataUrl(FAKE_JPEG_DATA_URL)).toEqual({
      mediaType: 'image/jpeg',
      data: 'A'.repeat(64),
    });
    expect(parseImageDataUrl('data:text/plain;base64,AAAA')).toBeNull();
    expect(parseImageDataUrl('not-a-data-url')).toBeNull();
  });

  it('validates strict gender enum responses', () => {
    expect(validateGenderAnswer('{"gender":"man"}')).toBe('man');
    expect(validateGenderAnswer('{"gender":"woman"}')).toBe('woman');
    expect(validateGenderAnswer('{"gender":"other"}')).toBeNull();
    expect(validateGenderAnswer('not-json')).toBeNull();
  });
});

describe('POST /day31/api/guide/match', () => {
  it('returns the detected gender when Claude responds cleanly', async () => {
    const req = new Request('https://build40for40.com/day31/api/guide/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: FAKE_JPEG_DATA_URL }),
    });
    const res = await handleGuideMatch(req, {}, { client: fakeClient('{"gender":"man"}') });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ gender: 'man' });
  });

  it('returns 503 without an API key', async () => {
    const req = new Request('https://build40for40.com/day31/api/guide/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: FAKE_JPEG_DATA_URL }),
    });
    const res = await handleGuideMatch(req, {});
    expect(res.status).toBe(503);
  });

  it('returns 400 for invalid image payloads and 413 for oversized payloads', async () => {
    const badReq = new Request('https://build40for40.com/day31/api/guide/match', {
      method: 'POST',
      body: JSON.stringify({ image: 'invalid' }),
    });
    expect((await handleGuideMatch(badReq, {}, { client: fakeClient('{"gender":"woman"}') })).status).toBe(400);

    const bigReq = new Request('https://build40for40.com/day31/api/guide/match', {
      method: 'POST',
      body: JSON.stringify({ image: `data:image/jpeg;base64,${'A'.repeat(270_000)}` }),
    });
    expect((await handleGuideMatch(bigReq, {}, { client: fakeClient('{"gender":"woman"}') })).status).toBe(413);
  });

  it('returns 503 on Claude errors without logging the image data', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = new Request('https://build40for40.com/day31/api/guide/match', {
      method: 'POST',
      body: JSON.stringify({ image: FAKE_JPEG_DATA_URL }),
    });
    const res = await handleGuideMatch(req, {}, { client: fakeClient(new Error('upstream down')) });
    expect(res.status).toBe(503);
    const logged = errorSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('AAAA');
    errorSpy.mockRestore();
  });
});
