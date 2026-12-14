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
});
