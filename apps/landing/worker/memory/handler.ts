import { AnalysisError, analyzePhoto, parsePhotoFromMultipart } from './analyze';
import { createClient, liveModel } from './claude';
import { journalPhotoKey, parseJournalInput } from './journal';
import { parseAcceptedPlan } from './plan';
import { assertDateKey, assertPeriod, parseRoutineSteps } from './routines';
import { ToolError } from './types';
import { londonDate } from './vault';

const MAX_JSON_BODY_BYTES = 1_500_000; // Allows an optional base64 JPEG snapshot alongside a journal note
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MiB cap for multipart scan uploads
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const len = Number(request.headers.get('Content-Length') ?? '0');
  if (len > MAX_JSON_BODY_BYTES) {
    throw new ToolError('Request body is too large.');
  }
  const raw = await request.text();
  if (raw.length > MAX_JSON_BODY_BYTES) {
    throw new ToolError('Request body is too large.');
  }
  if (!raw.trim()) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ToolError('Expected a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; contentType: string } | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, contentType: match[1] };
}

function optionalFormString(formData: FormData, field: string): string | undefined {
  const value = formData.get(field);
  if (value === null) return undefined;
  if (typeof value !== 'string') {
    throw new ToolError(`${field} must be a text field.`);
  }
  return value;
}

/**
 * Returns true if `route` (relative to `/day31/api`) belongs to the
 * authenticated MirrorMemory surface (routines, journal, chat, sessions, memory).
 */
export function isMemoryRoute(route: string): boolean {
  return (
    route === '/analyze' ||
    route === '/plan' ||
    route === '/plan/accept' ||
    route === '/routines' ||
    route.startsWith('/routines/') ||
    route === '/journal' ||
    route === '/journal/photo' ||
    route === '/chat' ||
    route === '/turn' ||
    route === '/sessions/end' ||
    route === '/memory' ||
    route.startsWith('/memory/')
  );
}

/**
 * Handles all authenticated memory/routine/journal/chat/sessions/analyze routes for a
 * verified WorkOS `userId`. The Durable Object key is always the verified userId.
 */
export async function handleMemoryRequest(
  request: Request,
  env: Env,
  route: string,
  userId: string,
): Promise<Response> {
  // Stateless Claude vision analysis (decoupled from MirrorMemory and photo storage)
  if (route === '/analyze' && request.method === 'POST') {
    const apiKey = env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      return json(
        {
          error: 'ai_not_configured',
          message: 'Photo analysis is unavailable until ANTHROPIC_API_KEY is configured.',
        },
        503,
      );
    }
    try {
      const photo = await parsePhotoFromMultipart(request);
      const analysis = await analyzePhoto({
        client: createClient(apiKey),
        model: liveModel(env),
        bytes: photo.bytes,
        mediaType: photo.mediaType,
        angles: photo.angles,
        freeText: photo.freeText,
      });
      return json(analysis);
    } catch (e) {
      if (e instanceof ToolError) {
        return json({ error: 'bad_request', message: e.message }, 400);
      }
      if (e instanceof AnalysisError) {
        return json({ error: 'analysis_failed', message: e.message }, 502);
      }
      console.error(JSON.stringify({ event: 'mirror_analyze_error', error: String(e) }));
      return json({ error: 'internal_error' }, 500);
    }
  }

  if (!env.MIRROR_MEMORY) {
    return json({ error: 'memory_unavailable', message: 'Memory binding is not configured.' }, 503);
  }

  const url = new URL(request.url);
  const stub = env.MIRROR_MEMORY.getByName(userId);

  try {
    // Accepted plan -> morning & evening routines
    if (route === '/plan' && request.method === 'GET') {
      const record = await stub.getAcceptedPlan();
      return json(record);
    }

    if (route === '/plan/accept' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const rawPlan =
        body.plan && typeof body.plan === 'object' && !Array.isArray(body.plan) && !('steps' in body)
          ? body.plan
          : body;
      const plan = parseAcceptedPlan(rawPlan);
      const dateParam = url.searchParams.get('date');
      const dateKey = dateParam ? assertDateKey(dateParam) : londonDate(new Date().toISOString());
      const result = await stub.acceptPlan(plan, dateKey);
      return json(result);
    }

    // Routines
    if (route === '/routines' && request.method === 'GET') {
      const dateParam = url.searchParams.get('date');
      const dateKey = dateParam ? assertDateKey(dateParam) : londonDate(new Date().toISOString());
      const data = await stub.getRoutines(dateKey);
      return json(data);
    }

    const routinePeriodMatch = /^\/routines\/(morning|evening)$/.exec(route);
    if (routinePeriodMatch && request.method === 'PUT') {
      const period = assertPeriod(routinePeriodMatch[1]);
      const body = await readJsonBody(request);
      const steps = parseRoutineSteps(body.steps);
      const saved = await stub.updateRoutine(period, steps);
      return json({ period, steps: saved });
    }

    const completionMatch = /^\/routines\/(morning|evening)\/completions$/.exec(route);
    if (completionMatch && request.method === 'POST') {
      const period = assertPeriod(completionMatch[1]);
      const body = await readJsonBody(request);
      const dateKey = body.date_key ? assertDateKey(body.date_key) : londonDate(new Date().toISOString());
      const stepId = typeof body.step_id === 'string' ? body.step_id.trim() : '';
      if (!stepId) throw new ToolError('step_id is required.');
      const completed = typeof body.completed === 'boolean' ? body.completed : true;
      const result = await stub.toggleRoutineCompletion(dateKey, period, stepId, completed);
      return json(result);
    }

    // Daily journal (morning & evening, note + optional photo)
    if (route === '/journal' && request.method === 'GET') {
      const limitParam = Number(url.searchParams.get('limit') ?? '14');
      const limit = Number.isFinite(limitParam) ? limitParam : 14;
      const summary = await stub.getJournal(limit);
      return json(summary);
    }

    if (route === '/journal' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const dateKey = assertDateKey(body.date_key);
      const period = assertPeriod(body.period);
      const photoDataUrl = typeof body.photo_data_url === 'string' ? body.photo_data_url : null;
      let photoKey: string | null | undefined = typeof body.photo_key === 'string' ? body.photo_key : undefined;
      let hasPhoto = Boolean(body.has_photo || photoDataUrl || photoKey);
      let decodedPhoto: { bytes: Uint8Array; contentType: string } | null = null;

      if (photoDataUrl && env.JOURNAL_PHOTOS) {
        decodedPhoto = decodeDataUrl(photoDataUrl);
        if (!decodedPhoto) throw new ToolError('photo_data_url must be a base64 jpeg, png, or webp image.');
        photoKey = journalPhotoKey(userId, dateKey, period);
        hasPhoto = true;
      }

      const parsed = parseJournalInput({
        date_key: dateKey,
        period,
        note: body.note,
        mood: body.mood,
        makeup_state: body.makeup_state,
        has_photo: hasPhoto,
        photo_key: photoKey,
      });

      if (decodedPhoto && photoKey && env.JOURNAL_PHOTOS) {
        await env.JOURNAL_PHOTOS.put(photoKey, decodedPhoto.bytes, {
          httpMetadata: { contentType: decodedPhoto.contentType },
        });
      }

      const saved = await stub.saveJournalEntry(parsed);
      return json({ entry: saved }, 201);
    }

    if (route === '/journal/photo' && request.method === 'POST') {
      if (!env.JOURNAL_PHOTOS) {
        return json(
          { error: 'photos_bucket_not_configured', message: 'Photo storage is not configured.' },
          503,
        );
      }

      const contentTypeHeader = request.headers.get('Content-Type') ?? '';
      if (!contentTypeHeader.toLowerCase().includes('multipart/form-data')) {
        throw new ToolError('Expected a multipart/form-data request.');
      }

      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        throw new ToolError('Malformed multipart/form-data body.');
      }

      const photo = formData.get('photo');
      if (!photo || typeof photo === 'string') {
        throw new ToolError('photo file is required.');
      }

      const photoContentType = photo.type.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_PHOTO_TYPES.has(photoContentType)) {
        throw new ToolError('photo must be a JPEG, PNG, or WebP image.');
      }
      if (photo.size === 0) {
        throw new ToolError('photo file cannot be empty.');
      }
      if (photo.size > MAX_PHOTO_BYTES) {
        throw new ToolError(`photo must be at most ${MAX_PHOTO_BYTES} bytes.`);
      }

      const dateKey = assertDateKey(optionalFormString(formData, 'date_key'));
      const period = assertPeriod(optionalFormString(formData, 'period'));
      const makeupState = optionalFormString(formData, 'makeup_state');
      const note = optionalFormString(formData, 'note') ?? '';
      const mood = optionalFormString(formData, 'mood');
      const photoKey = journalPhotoKey(userId, dateKey, period);

      const parsed = parseJournalInput({
        date_key: dateKey,
        period,
        makeup_state: makeupState,
        note,
        mood,
        has_photo: true,
        photo_key: photoKey,
      });

      const bytes = await photo.arrayBuffer();
      if (bytes.byteLength === 0) {
        throw new ToolError('photo file cannot be empty.');
      }
      if (bytes.byteLength > MAX_PHOTO_BYTES) {
        throw new ToolError(`photo must be at most ${MAX_PHOTO_BYTES} bytes.`);
      }

      await env.JOURNAL_PHOTOS.put(photoKey, bytes, {
        httpMetadata: { contentType: photoContentType },
      });

      const entry = await stub.saveJournalEntry(parsed);
      return json({ entry, photo_key: photoKey }, 201);
    }

    if (route === '/journal/photo' && request.method === 'GET') {
      if (!env.JOURNAL_PHOTOS) {
        return json(
          { error: 'photos_bucket_not_configured', message: 'Photo storage is not configured.' },
          503,
        );
      }

      const dateKey = assertDateKey(url.searchParams.get('date_key'));
      const period = assertPeriod(url.searchParams.get('period'));
      const photoKey = journalPhotoKey(userId, dateKey, period);

      const object = await env.JOURNAL_PHOTOS.get(photoKey);
      if (!object) {
        return json({ error: 'not_found', message: 'Photo not found.' }, 404);
      }

      const headers = new Headers();
      headers.set('Content-Type', object.httpMetadata?.contentType || 'image/jpeg');
      headers.set('Cache-Control', 'private, no-store');
      if (object.httpEtag) {
        headers.set('ETag', object.httpEtag);
      }
      return new Response(object.body, { status: 200, headers });
    }

    // Assistant chat / turn
    if ((route === '/chat' || route === '/turn') && request.method === 'POST') {
      if (!env.ANTHROPIC_API_KEY?.trim()) {
        return json(
          {
            error: 'ai_not_configured',
            message: 'Assistant replies are unavailable until ANTHROPIC_API_KEY is configured.',
          },
          503,
        );
      }
      const body = await readJsonBody(request);
      const message = typeof body.message === 'string' ? body.message : typeof body.text === 'string' ? body.text : '';
      const result = await stub.chat(message);
      if (!result.ok) {
        const status =
          result.code === 'ai_not_configured'
            ? 503
            : result.code === 'daily_cap'
              ? 429
              : result.code === 'bad_request'
                ? 400
                : 502;
        return json({ error: result.code, message: result.message }, status);
      }
      return json(result);
    }

    if (route === '/sessions/end' && request.method === 'POST') {
      const result = await stub.endCurrentSession();
      return json(result);
    }

    // Memory transparency, user editing, undo, and full wipe
    if (route === '/memory' && request.method === 'GET') {
      const overview = await stub.getMemory();
      return json(overview);
    }

    if (route === '/memory/pages' && request.method === 'PUT') {
      const body = await readJsonBody(request);
      const path = typeof body.path === 'string' ? body.path : '';
      const content = typeof body.body === 'string' ? body.body : '';
      const summary = typeof body.summary === 'string' ? body.summary : undefined;
      const result = await stub.editPageByPerson(path, content, summary);
      if (!result.ok) return json({ error: 'invalid_page', message: result.error }, 400);
      return json(result);
    }

    if (route === '/memory/revert' && request.method === 'POST') {
      const body = await readJsonBody(request);
      if (typeof body.version_id === 'number') {
        const restored = await stub.restoreVersion(body.version_id);
        if (!restored) return json({ error: 'not_found', message: 'Version not found.' }, 404);
        return json({ restored_path: restored });
      }
      if (typeof body.actor === 'string' && body.actor.trim()) {
        const paths = await stub.revert(body.actor.trim());
        return json({ reverted_paths: paths });
      }
      throw new ToolError('Provide either version_id or actor to revert.');
    }

    if (route === '/memory' && request.method === 'DELETE') {
      const photoKeys = await stub.wipe();
      if (env.JOURNAL_PHOTOS && photoKeys.length) {
        for (let i = 0; i < photoKeys.length; i += 1000) {
          await env.JOURNAL_PHOTOS.delete(photoKeys.slice(i, i + 1000));
        }
      }
      console.log(JSON.stringify({ event: 'mirror_memory_wiped', photos_deleted: photoKeys.length }));
      return json({ ok: true, wiped: true });
    }

    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof ToolError || e instanceof SyntaxError) {
      return json({ error: 'bad_request', message: e.message }, 400);
    }
    console.error(JSON.stringify({ event: 'mirror_http_error', route, method: request.method, error: String(e) }));
    return json({ error: 'internal_error' }, 500);
  }
}
