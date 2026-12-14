import { env } from 'cloudflare:workers';
import { runDurableObjectAlarm } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { API_PREFIX } from '../api';
import worker from '../index';
import { apiFetch, fakeUserId, mockClaude, signTestWorkosToken } from './testing';

describe('MirrorMemory HTTP API (WorkOS-authenticated), Claude turn/ingest loop, and deleteAll wipe', () => {
  it('rejects requests without a valid WorkOS Bearer token (and ignores X-User-Id)', async () => {
    const noAuth = await apiFetch('/memory', '');
    expect(noAuth.status).toBe(401);

    const forgedHeader = await apiFetch('/memory', '', {
      headers: { 'X-User-Id': 'user_forged_123' },
    });
    expect(forgedHeader.status).toBe(401);
  });

  it('answers 503 gracefully on /chat when ANTHROPIC_API_KEY is unset', async () => {
    const userId = fakeUserId();
    const token = await signTestWorkosToken(userId);
    const res = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: 'Good morning' }),
      }),
      { ...env, ANTHROPIC_API_KEY: '' },
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('ai_not_configured');
  });

  it('handles routine CRUD, morning/evening journal notes with optional photos, and user memory edits', async () => {
    const userId = fakeUserId();

    const routineRes = await apiFetch('/routines?date=2026-12-14', userId);
    expect(routineRes.status).toBe(200);
    const routineBody = (await routineRes.json()) as { morning: { id: string }[]; evening: { id: string }[] };
    expect(routineBody.morning.length).toBeGreaterThan(0);

    // Toggle a morning completion
    const compRes = await apiFetch('/routines/morning/completions', userId, {
      method: 'POST',
      body: JSON.stringify({ date_key: '2026-12-14', step_id: routineBody.morning[0].id, completed: true }),
    });
    expect(compRes.status).toBe(200);

    // Log a morning journal entry without a photo
    const journalRes = await apiFetch('/journal', userId, {
      method: 'POST',
      body: JSON.stringify({
        date_key: '2026-12-14',
        period: 'morning',
        note: 'Slept well, skin looks rested.',
        has_photo: false,
      }),
    });
    expect(journalRes.status).toBe(201);

    // User edits their own memory page directly
    const editRes = await apiFetch('/memory/pages', userId, {
      method: 'PUT',
      body: JSON.stringify({
        path: 'wiki/profile.md',
        body: '# Profile\n\nDeep olive undertone, prefers mineral SPF without cast.\n',
      }),
    });
    expect(editRes.status).toBe(200);

    const memRes = await apiFetch('/memory', userId);
    const mem = (await memRes.json()) as { pages: { path: string; body: string }[] };
    expect(mem.pages.find((p) => p.path === 'wiki/profile.md')?.body).toContain('Deep olive undertone');
  });

  it('runs a live chat turn with tools, ingests into the wiki on alarm, and wipes everything on DELETE /memory', async () => {
    const userId = fakeUserId();
    const claude = mockClaude(
      // Live turn round 1: calls note + log_journal_entry
      {
        content: [
          { type: 'tool_use', name: 'note', input: { fact: 'Sensitive to essential oils; prefers unscented barrier creams.' } },
          {
            type: 'tool_use',
            name: 'log_journal_entry',
            input: {
              date_key: '2026-12-14',
              period: 'evening',
              note: 'Skipped actives tonight to let skin barrier recover.',
              mood: 'calm',
              has_photo: false,
            },
          },
        ],
      },
      // Live turn round 2: final reply
      {
        content: [{ type: 'text', text: "Resting your barrier tonight sounds wise. I've noted your evening check-in." }],
      },
      // Background ingest pass round 1: writes wiki/profile.md and updates wiki/index.md
      {
        content: [
          {
            type: 'tool_use',
            name: 'wiki_write',
            input: {
              path: 'wiki/profile.md',
              body: '# Profile\n\n- Sensitive to essential oils; prefers unscented barrier creams (December 2026).\n- See [[wiki/SCHEMA]].\n',
            },
          },
          {
            type: 'tool_use',
            name: 'wiki_write',
            input: {
              path: 'wiki/index.md',
              body: "# Index\n\n- [[wiki/SCHEMA]]: how Still's memory wiki is laid out\n- [[wiki/profile]]: skin sensitivities and barrier care preferences\n",
            },
          },
        ],
      },
      // Background ingest pass round 2: one-line summary for log.md
      {
        content: [{ type: 'text', text: 'Recorded essential-oil sensitivity and unscented barrier cream preference.' }],
      },
    );

    const chatRes = await apiFetch('/chat', userId, {
      method: 'POST',
      body: JSON.stringify({ message: 'My skin hates essential oils. Skipping actives tonight to rest my barrier.' }),
    });
    expect(chatRes.status).toBe(200);
    const chatBody = (await chatRes.json()) as { reply: string; noted_facts: number; journal_logged: boolean };
    expect(chatBody.reply).toContain('Resting your barrier');
    expect(chatBody.noted_facts).toBe(1);
    expect(chatBody.journal_logged).toBe(true);

    // Sonnet 5.5 must use thinking.type = "between_tools" (never "disabled")
    expect(claude.requests[0].thinking).toEqual({ type: 'between_tools' });

    // End the session and trigger the DO alarm to run the Opus ingest pass
    const endRes = await apiFetch('/sessions/end', userId, { method: 'POST' });
    expect(endRes.status).toBe(200);

    const stub = env.MIRROR_MEMORY.getByName(userId);
    await runDurableObjectAlarm(stub);

    const memRes = await apiFetch('/memory', userId);
    const mem = (await memRes.json()) as { pages: { path: string; body: string }[] };
    expect(mem.pages.find((p) => p.path === 'wiki/profile.md')?.body).toContain('essential oils');
    expect(mem.pages.find((p) => p.path === 'wiki/log.md')?.body).toContain('Recorded essential-oil sensitivity');

    // Full deleteAll() wipe removes wiki profile and journal entries
    const wipeRes = await apiFetch('/memory', userId, { method: 'DELETE' });
    expect(wipeRes.status).toBe(200);

    const afterWipeMem = (await (await apiFetch('/memory', userId)).json()) as { pages: { path: string }[] };
    expect(afterWipeMem.pages.find((p) => p.path === 'wiki/profile.md')).toBeUndefined();

    const afterWipeJournal = (await (await apiFetch('/journal', userId)).json()) as { entries: unknown[] };
    expect(afterWipeJournal.entries).toHaveLength(0);
  });

  it('uploads, retrieves, isolates, validates, and wipes journal scan photos in R2', async () => {
    const userA = fakeUserId();
    const userB = fakeUserId();
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

    // Upload morning bare scan photo via multipart/form-data
    const form = new FormData();
    form.append('photo', new File([jpegBytes], 'scan.jpg', { type: 'image/jpeg' }));
    form.append('date_key', '2026-12-14');
    form.append('period', 'morning');
    form.append('makeup_state', 'bare');
    form.append('note', 'Morning window light');
    form.append('mood', 'rested');

    const uploadRes = await apiFetch('/journal/photo', userA, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploadBody = (await uploadRes.json()) as {
      photo_key: string;
      entry: {
        date_key: string;
        period: string;
        makeup_state: string | null;
        has_photo: boolean;
        photo_key: string | null;
        note: string;
        mood: string | null;
      };
    };

    const expectedKey = `users/${userA}/photos/14-12-2026-morning.jpg`;
    expect(uploadBody.photo_key).toBe(expectedKey);
    expect(uploadBody.entry.photo_key).toBe(expectedKey);
    expect(uploadBody.entry.has_photo).toBe(true);
    expect(uploadBody.entry.makeup_state).toBe('bare');
    expect(uploadBody.entry.note).toBe('Morning window light');
    expect(uploadBody.entry.mood).toBe('rested');

    // Journal listing includes makeup_state and photo_key
    const journalRes = await apiFetch('/journal', userA);
    expect(journalRes.status).toBe(200);
    const journalBody = (await journalRes.json()) as {
      entries: { date_key: string; period: string; makeup_state: string | null; photo_key: string | null }[];
    };
    expect(journalBody.entries).toHaveLength(1);
    expect(journalBody.entries[0].makeup_state).toBe('bare');
    expect(journalBody.entries[0].photo_key).toBe(expectedKey);

    // Retrieve photo via GET /journal/photo
    const getRes = await apiFetch('/journal/photo?date_key=2026-12-14&period=morning', userA);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('Content-Type')).toBe('image/jpeg');
    expect(getRes.headers.get('Cache-Control')).toBe('private, no-store');
    const fetchedBytes = new Uint8Array(await getRes.arrayBuffer());
    expect(Array.from(fetchedBytes)).toEqual(Array.from(jpegBytes));

    // Another user cannot access userA's photo (scoped by verified userId)
    const crossUserRes = await apiFetch('/journal/photo?date_key=2026-12-14&period=morning', userB);
    expect(crossUserRes.status).toBe(404);

    // Missing period returns 404 when not uploaded
    const missingRes = await apiFetch('/journal/photo?date_key=2026-12-14&period=evening', userA);
    expect(missingRes.status).toBe(404);

    // Validation errors on POST /journal/photo
    const badMimeForm = new FormData();
    badMimeForm.append('photo', new File(['hello'], 'note.txt', { type: 'text/plain' }));
    badMimeForm.append('date_key', '2026-12-14');
    badMimeForm.append('period', 'morning');
    expect((await apiFetch('/journal/photo', userA, { method: 'POST', body: badMimeForm })).status).toBe(400);

    const badDateForm = new FormData();
    badDateForm.append('photo', new File([jpegBytes], 'scan.jpg', { type: 'image/jpeg' }));
    badDateForm.append('date_key', '14-12-2026');
    badDateForm.append('period', 'morning');
    expect((await apiFetch('/journal/photo', userA, { method: 'POST', body: badDateForm })).status).toBe(400);

    const badMakeupForm = new FormData();
    badMakeupForm.append('photo', new File([jpegBytes], 'scan.jpg', { type: 'image/jpeg' }));
    badMakeupForm.append('date_key', '2026-12-14');
    badMakeupForm.append('period', 'morning');
    badMakeupForm.append('makeup_state', 'glam');
    expect((await apiFetch('/journal/photo', userA, { method: 'POST', body: badMakeupForm })).status).toBe(400);

    // Validation errors on GET /journal/photo
    expect((await apiFetch('/journal/photo?period=morning', userA)).status).toBe(400);
    expect((await apiFetch('/journal/photo?date_key=2026-12-14&period=noon', userA)).status).toBe(400);

    // Strict validation on POST /journal (missing date_key rejected with 400)
    const missingDateJournal = await apiFetch('/journal', userA, {
      method: 'POST',
      body: JSON.stringify({ period: 'evening', note: 'Missing date_key' }),
    });
    expect(missingDateJournal.status).toBe(400);

    // POST /journal supports makeup_state and uses canonical key for photo_data_url
    const eveningDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const eveningJournal = await apiFetch('/journal', userA, {
      method: 'POST',
      body: JSON.stringify({
        date_key: '2026-12-14',
        period: 'evening',
        makeup_state: 'made-up',
        note: 'Evening check-in',
        photo_data_url: eveningDataUrl,
      }),
    });
    expect(eveningJournal.status).toBe(201);
    const eveningBody = (await eveningJournal.json()) as {
      entry: { makeup_state: string | null; photo_key: string | null };
    };
    const eveningKey = `users/${userA}/photos/14-12-2026-evening.jpg`;
    expect(eveningBody.entry.makeup_state).toBe('made-up');
    expect(eveningBody.entry.photo_key).toBe(eveningKey);

    // 503 when JOURNAL_PHOTOS binding is missing
    const token = await signTestWorkosToken(userA);
    const noBucketGet = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/journal/photo?date_key=2026-12-14&period=morning`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      { ...env, JOURNAL_PHOTOS: undefined },
    );
    expect(noBucketGet.status).toBe(503);

    const noBucketForm = new FormData();
    noBucketForm.append('photo', new File([jpegBytes], 'scan.jpg', { type: 'image/jpeg' }));
    noBucketForm.append('date_key', '2026-12-14');
    noBucketForm.append('period', 'morning');
    const noBucketPost = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/journal/photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: noBucketForm,
      }),
      { ...env, JOURNAL_PHOTOS: undefined },
    );
    expect(noBucketPost.status).toBe(503);

    // DELETE /memory deletes all R2 photos for the user
    const wipeRes = await apiFetch('/memory', userA, { method: 'DELETE' });
    expect(wipeRes.status).toBe(200);
    expect(await env.JOURNAL_PHOTOS?.get(expectedKey)).toBeNull();
    expect(await env.JOURNAL_PHOTOS?.get(eveningKey)).toBeNull();
    expect((await apiFetch('/journal/photo?date_key=2026-12-14&period=morning', userA)).status).toBe(404);
  });
});
