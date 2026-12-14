/**
 * Approach B, the Worker side: POST /day31/api/after-picture. SCAFFOLD ONLY.
 *
 * Off unless the AFTER_PICTURE_ENABLED var is "true" (it is not set anywhere,
 * so the route answers 404). Never tested against the real model in the
 * spike: the tests use a mock client. See docs/after-picture.md.
 *
 * Privacy: the photo is held in memory for one request. It is never written
 * to R2, D1 or the Durable Object, and nothing from the body (image, plan,
 * concerns) is ever logged. Responses are no-store.
 */
import { activeCatalogue } from '@day31/catalogue/active';
import type { Plan } from '@day31/journey';
import { buildEditPrompt, type RegionBoxes } from '../src/lib/afterPicture/generativePrompt';
import { refusalFor, strengthsFromPlan } from '../src/lib/afterPicture/strength';

export const AFTER_PICTURE_ROUTE = '/after-picture';
export const CONSENT_HEADER = 'x-after-picture-consent';
export const CONSENT_VALUE = 'v1';
export const MAX_IMAGE_BASE64_CHARS = 2_000_000;

/** From the current Gemini docs (aistudio.google.com/docs/image-generation), unverified against a live call. */
export const DEFAULT_MODEL = 'gemini-nano-banana-3';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export interface EditRequest {
  prompt: string;
  imageBase64: string;
  mimeType: string;
}
export interface EditResult {
  imageBase64: string;
  mimeType: string;
}
/** The one seam to the hosted model, so tests (and a different provider) can swap it. */
export type ImageEditClient = (req: EditRequest) => Promise<EditResult>;

interface AfterPictureEnv {
  AFTER_PICTURE_ENABLED?: string;
  GEMINI_API_KEY?: string;
  AFTER_PICTURE_MODEL?: string;
  /** Value for the Api-Revision header the docs ask for. Unknown to the spike, so it must be set. */
  AFTER_PICTURE_API_REVISION?: string;
}

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Gemini client following the shape in the current docs. UNTESTED against the real API. */
export function geminiClient(env: AfterPictureEnv, fetchImpl: typeof fetch = fetch): ImageEditClient {
  return async ({ prompt, imageBase64, mimeType }) => {
    const res = await fetchImpl(GEMINI_BASE, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY ?? '',
        ...(env.AFTER_PICTURE_API_REVISION ? { 'Api-Revision': env.AFTER_PICTURE_API_REVISION } : {}),
      },
      body: JSON.stringify({
        model: env.AFTER_PICTURE_MODEL || DEFAULT_MODEL,
        input: [
          { type: 'text', text: prompt },
          { type: 'image', mime_type: mimeType, data: imageBase64 },
        ],
      }),
    });
    if (!res.ok) throw new Error(`image model answered ${res.status}`);
    const body = (await res.json()) as { output_image?: { data?: string; mime_type?: string } };
    const data = body.output_image?.data;
    if (!data) throw new Error('image model returned no image');
    return { imageBase64: data, mimeType: body.output_image?.mime_type ?? 'image/png' };
  };
}

interface Body {
  imageBase64?: unknown;
  mimeType?: unknown;
  plan?: unknown;
  regionBoxes?: unknown;
}

const isPlan = (p: unknown): p is Plan =>
  !!p &&
  typeof p === 'object' &&
  Array.isArray((p as Plan).steps) &&
  Array.isArray((p as Plan).concerns) &&
  typeof (p as Plan).checkInAfterDays === 'number';

export async function handleAfterPicture(
  request: Request,
  env: AfterPictureEnv,
  client: ImageEditClient = geminiClient(env),
): Promise<Response> {
  if (env.AFTER_PICTURE_ENABLED !== 'true') return json({ error: 'Not found' }, 404);
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
  if (request.headers.get(CONSENT_HEADER) !== CONSENT_VALUE) {
    return json({ error: 'We need your say so before a photo leaves your device.' }, 400);
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return json({ error: 'That did not look right.' }, 400);
  }
  const { imageBase64, mimeType, plan } = body;
  if (typeof imageBase64 !== 'string' || imageBase64.length === 0 || imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return json({ error: 'The photo is missing or too big.' }, 413);
  }
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') return json({ error: 'Use a JPEG or PNG.' }, 415);
  if (!isPlan(plan)) return json({ error: 'That did not look right.' }, 400);

  // The same refusals as on the device, decided again here: never trust the client to have applied them
  const strengths = strengthsFromPlan(plan, activeCatalogue);
  const refusal = refusalFor(strengths);
  if (refusal) return json({ refused: refusal }, 422);
  const prompt = buildEditPrompt(strengths, (body.regionBoxes as RegionBoxes | undefined) ?? {});
  if (!prompt) return json({ refused: 'nothing-renderable' }, 422);

  try {
    const result = await client({ prompt, imageBase64, mimeType });
    return json({ imageBase64: result.imageBase64, mimeType: result.mimeType, model: env.AFTER_PICTURE_MODEL || DEFAULT_MODEL });
  } catch {
    // Deliberately no detail: the error text could echo the request
    return json({ error: 'The picture could not be made this time.' }, 502);
  }
}
