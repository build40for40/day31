import { describe, expect, it, vi } from 'vitest';
import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Concern } from '@day31/journey';
import { buildPlan } from '@day31/plan';
import { CONSENT_HEADER, CONSENT_VALUE, DEFAULT_MODEL, geminiClient, handleAfterPicture, type ImageEditClient } from './afterPicture';

const concern = (id: string, seeAProfessional = false): Concern => ({ id, label: id, confidence: 1, observation: 'You chose this.', source: 'user', seeAProfessional });
const planAt = (ids: string[], tier: 0 | 1 | 2 | 3, pro: string[] = []) =>
  buildPlan(
    {
      concerns: ids.map((id) => concern(id, pro.includes(id))),
      constraints: { ...DEFAULT_CONSTRAINTS, minutesPerDay: 60, budgetGBP: 500 },
      startTiers: Object.fromEntries(ids.map((id) => [id, tier])),
    },
    activeCatalogue,
  );

const ENV = { AFTER_PICTURE_ENABLED: 'true', GEMINI_API_KEY: 'test-key-not-real' };
const request = (body: unknown, headers: Record<string, string> = { [CONSENT_HEADER]: CONSENT_VALUE }) =>
  new Request('https://example.test/day31/api/after-picture', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const okClient = (): ImageEditClient => vi.fn(async () => ({ imageBase64: 'RESULT', mimeType: 'image/png' }));
const goodBody = (plan = planAt(['dry-skin'], 1)) => ({ imageBase64: 'AAAA', mimeType: 'image/jpeg', plan });

describe('after picture route (mock model, disabled by default)', () => {
  it('is a 404 unless the flag is on', async () => {
    const client = okClient();
    for (const env of [{}, { AFTER_PICTURE_ENABLED: 'false' }, { GEMINI_API_KEY: 'x' }]) {
      const res = await handleAfterPicture(request(goodBody()), env, client);
      expect(res.status).toBe(404);
    }
    expect(client).not.toHaveBeenCalled();
  });

  it('needs the explicit consent header', async () => {
    const client = okClient();
    const res = await handleAfterPicture(request(goodBody(), {}), ENV, client);
    expect(res.status).toBe(400);
    expect(client).not.toHaveBeenCalled();
  });

  it('sends the prompt and photo to the model and returns the result with no-store', async () => {
    const client = okClient();
    const res = await handleAfterPicture(request(goodBody()), ENV, client);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ imageBase64: 'RESULT', mimeType: 'image/png', model: DEFAULT_MODEL });
    const call = (client as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.prompt).toContain('Do not lighten, whiten');
    expect(call.imageBase64).toBe('AAAA');
  });

  it('refuses tier 3 only plans and medical concerns on the server too, and never calls the model', async () => {
    const client = okClient();
    const tier3 = await handleAfterPicture(request(goodBody(planAt(['dry-skin'], 3))), ENV, client);
    expect(tier3.status).toBe(422);
    expect(await tier3.json()).toEqual({ refused: 'no-home-steps' });
    const medical = await handleAfterPicture(request(goodBody(planAt(['dark-circles'], 0, ['dark-circles']))), ENV, client);
    expect(await medical.json()).toEqual({ refused: 'medical' });
    const shape = await handleAfterPicture(request(goodBody(planAt(['hollowness', 'neck-and-chest'], 0))), ENV, client);
    expect(shape.status).toBe(422);
    expect(client).not.toHaveBeenCalled();
  });

  it('validates the body: size, type, plan', async () => {
    const client = okClient();
    expect((await handleAfterPicture(request({ ...goodBody(), imageBase64: 'A'.repeat(2_000_001) }), ENV, client)).status).toBe(413);
    expect((await handleAfterPicture(request({ ...goodBody(), mimeType: 'image/gif' }), ENV, client)).status).toBe(415);
    expect((await handleAfterPicture(request({ ...goodBody(), plan: { nope: true } }), ENV, client)).status).toBe(400);
    expect(client).not.toHaveBeenCalled();
  });

  it('answers a generic 502 and logs nothing when the model fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const failing: ImageEditClient = async () => {
      throw new Error('secret prompt echoed: AAAA');
    };
    const res = await handleAfterPicture(request(goodBody()), ENV, failing);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('AAAA');
    expect(spy).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    spy.mockRestore();
    log.mockRestore();
  });
});

describe('gemini client (mock fetch, shape from the current docs, never run for real)', () => {
  it('posts the text and image and reads output_image', async () => {
    const fetchMock = vi.fn(async () => Response.json({ output_image: { data: 'OUT', mime_type: 'image/png' } }));
    const client = geminiClient({ GEMINI_API_KEY: 'k', AFTER_PICTURE_API_REVISION: 'r1' }, fetchMock as unknown as typeof fetch);
    const out = await client({ prompt: 'p', imageBase64: 'IMG', mimeType: 'image/jpeg' });
    expect(out).toEqual({ imageBase64: 'OUT', mimeType: 'image/png' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/v1beta/interactions');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    const body = JSON.parse(init.body as string);
    expect(body.input).toEqual([
      { type: 'text', text: 'p' },
      { type: 'image', mime_type: 'image/jpeg', data: 'IMG' },
    ]);
  });
  it('throws without echoing the body when the model errors or returns no image', async () => {
    await expect(geminiClient({}, (async () => new Response('x', { status: 500 })) as typeof fetch)({ prompt: 'p', imageBase64: 'I', mimeType: 'image/png' })).rejects.toThrow('500');
    await expect(geminiClient({}, (async () => Response.json({})) as typeof fetch)({ prompt: 'p', imageBase64: 'I', mimeType: 'image/png' })).rejects.toThrow('no image');
  });
});
