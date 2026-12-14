/**
 * POST /day31/api/guide/match: picks which hologram pose-guide model set
 * ('woman' or 'man') best resembles the person in front of the mirror so the
 * scan guide feels familiar.
 *
 * Privacy: the small downscaled JPEG frame is sent only to Claude for this
 * one-shot classification and nowhere else. It is never stored, never logged,
 * and never returned. Any failure (no key, timeout, invalid reply) answers 503
 * and the app quietly keeps its default guide.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { createClient, liveModel, thinkingFor } from '../memory/claude';

export const GUIDE_MATCH_ROUTE = '/guide/match';
export const MAX_BODY_BYTES = 260_000;
const TIMEOUT_MS = 10_000;
const MAX_OUTPUT_TOKENS = 128;

export type DetectedGuideGender = 'woman' | 'man';

export const isGuideMatchRoute = (route: string): boolean => route === GUIDE_MATCH_ROUTE;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

export function parseImageDataUrl(
  input: unknown,
): { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = DATA_URL_RE.exec(trimmed);
  if (!match) return null;
  const mediaType = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  const data = match[2].replace(/\s+/g, '');
  if (data.length < 32) return null;
  return { mediaType, data };
}

const MATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['gender'],
  properties: {
    gender: {
      type: 'string',
      enum: ['woman', 'man'],
    },
  },
} as const;

const MATCH_SYSTEM =
  'You are selecting a visual pose-alignment silhouette model for a skincare mirror app. ' +
  'Look at the person in the webcam frame and choose whether the "woman" or "man" pose-guide model set is the closer visual match. ' +
  'Reply only with the JSON object matching the schema.';

export function validateGenderAnswer(raw: string): DetectedGuideGender | null {
  try {
    const parsed = JSON.parse(raw) as { gender?: unknown };
    if (parsed.gender === 'woman' || parsed.gender === 'man') {
      return parsed.gender;
    }
    return null;
  } catch {
    return null;
  }
}

export interface GuideMatchDeps {
  client?: Anthropic;
}

export async function handleGuideMatch(
  request: Request,
  env: Partial<Env>,
  deps: GuideMatchDeps = {},
): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ error: 'Invalid request body' }, 400);
  }

  if (rawBody.length > MAX_BODY_BYTES) {
    return json({ error: 'Image too large' }, 413);
  }

  let parsedBody: { image?: unknown };
  try {
    parsedBody = JSON.parse(rawBody) as { image?: unknown };
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const image = parseImageDataUrl(parsedBody.image);
  if (!image) {
    return json({ error: 'Provide a valid base64 JPEG, PNG, or WebP data URL.' }, 400);
  }

  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey && !deps.client) {
    return json({ error: 'ai_not_configured' }, 503);
  }

  try {
    const client = deps.client ?? createClient(apiKey!, TIMEOUT_MS);
    const model = liveModel({ LIVE_MODEL: env.LIVE_MODEL });
    const thinking = thinkingFor(model);

    const message = await client.messages
      .stream({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: MATCH_SYSTEM,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: image.mediaType,
                  data: image.data,
                },
              },
              {
                type: 'text',
                text: 'Choose the closer visual pose-guide model set: "woman" or "man".',
              },
            ],
          },
        ],
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: MATCH_SCHEMA },
        },
        ...(thinking ? { thinking } : {}),
      })
      .finalMessage();

    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      return json({ error: 'guide_match_unavailable' }, 503);
    }

    const block = message.content.find((b): b is Anthropic.TextBlock => b.type === 'text');
    const gender = block ? validateGenderAnswer(block.text) : null;
    if (!gender) {
      return json({ error: 'guide_match_unavailable' }, 503);
    }

    return json({ gender });
  } catch (err) {
    const kind = err instanceof Error ? err.name : 'UnknownError';
    console.error(JSON.stringify({ event: 'guide_match_failed', kind }));
    return json({ error: 'guide_match_unavailable' }, 503);
  }
}
