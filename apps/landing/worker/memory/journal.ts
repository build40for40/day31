import { assertDateKey, assertPeriod } from "./routines";
import { MAKEUP_STATES, ToolError, type MakeupState, type RitualPeriod } from "./types";

export const REVEAL_CADENCE_DAYS = 7;
const MAX_NOTE_CHARS = 2_000;
const MAX_MOOD_CHARS = 60;
const MAX_PHOTO_KEY_CHARS = 256;

export interface JournalEntryInput {
  date_key: string;
  period: RitualPeriod;
  note: string;
  mood?: string | null;
  makeup_state?: MakeupState | null;
  has_photo?: boolean;
  photo_key?: string | null;
}

export interface JournalEntryRecord {
  id: string;
  date_key: string;
  period: RitualPeriod;
  note: string;
  mood: string | null;
  makeup_state: MakeupState | null;
  has_photo: boolean;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface JournalSummary {
  entries: JournalEntryRecord[];
  days_logged: number;
  days_until_reveal: number;
  weekly_reveal_ready: boolean;
}

interface JournalRow extends Record<string, SqlStorageValue> {
  id: string;
  date_key: string;
  period: string;
  note: string;
  mood: string | null;
  makeup_state: string | null;
  has_photo: number;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export function assertMakeupState(value: unknown): MakeupState | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || !MAKEUP_STATES.includes(value as MakeupState)) {
    throw new ToolError(`makeup_state must be one of: ${MAKEUP_STATES.join(", ")}.`);
  }
  return value as MakeupState;
}

/**
 * Builds the canonical user-scoped R2 object key for a journal scan photo:
 * `users/${userId}/photos/${dd}-${mm}-${yyyy}-${period}.jpg`
 */
export function journalPhotoKey(userId: string, dateKey: string, period: RitualPeriod): string {
  const validDate = assertDateKey(dateKey);
  const validPeriod = assertPeriod(period);
  const [yyyy, mm, dd] = validDate.split("-");
  return `users/${userId}/photos/${dd}-${mm}-${yyyy}-${validPeriod}.jpg`;
}

export function parseJournalInput(input: Record<string, unknown>): JournalEntryInput {
  const date_key = assertDateKey(input.date_key);
  const period = assertPeriod(input.period);
  const makeup_state = assertMakeupState(input.makeup_state);
  const note = typeof input.note === "string" ? input.note.trim() : "";
  const moodRaw = typeof input.mood === "string" ? input.mood.trim() : "";
  const hasPhoto = Boolean(input.has_photo || (typeof input.photo_key === "string" && input.photo_key.trim()));
  const photoKey = typeof input.photo_key === "string" && input.photo_key.trim() ? input.photo_key.trim() : null;

  if (!note && !hasPhoto) {
    throw new ToolError("A journal entry needs a reflection note, a photo, or both.");
  }
  if (note.length > MAX_NOTE_CHARS) {
    throw new ToolError(`Journal note can be at most ${MAX_NOTE_CHARS} characters.`);
  }
  if (moodRaw.length > MAX_MOOD_CHARS) {
    throw new ToolError(`Mood can be at most ${MAX_MOOD_CHARS} characters.`);
  }
  if (photoKey && photoKey.length > MAX_PHOTO_KEY_CHARS) {
    throw new ToolError(`photo_key can be at most ${MAX_PHOTO_KEY_CHARS} characters.`);
  }
  return {
    date_key,
    period,
    note,
    mood: moodRaw || null,
    ...(makeup_state !== undefined ? { makeup_state } : {}),
    has_photo: hasPhoto,
    photo_key: photoKey,
  };
}

export function upsertJournalEntry(sql: SqlStorage, entry: JournalEntryInput, now: string): JournalEntryRecord {
  const existing = sql
    .exec<JournalRow>(
      "SELECT id, date_key, period, note, mood, makeup_state, has_photo, photo_key, created_at, updated_at FROM journal_entries WHERE date_key = ? AND period = ?",
      entry.date_key,
      entry.period,
    )
    .toArray()[0];

  const id = existing?.id ?? `${entry.date_key}-${entry.period}`;
  const makeupState: MakeupState | null =
    entry.makeup_state !== undefined
      ? entry.makeup_state
      : ((existing?.makeup_state as MakeupState | null) ?? null);
  const hasPhoto = entry.has_photo ? 1 : existing?.has_photo && entry.has_photo === undefined ? 1 : 0;
  const photoKey = entry.photo_key !== undefined ? entry.photo_key : existing?.photo_key ?? null;
  const createdAt = existing?.created_at ?? now;

  sql.exec(
    `INSERT INTO journal_entries (id, date_key, period, note, mood, makeup_state, has_photo, photo_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (date_key, period) DO UPDATE SET
       note = excluded.note,
       mood = excluded.mood,
       makeup_state = excluded.makeup_state,
       has_photo = excluded.has_photo,
       photo_key = excluded.photo_key,
       updated_at = excluded.updated_at`,
    id,
    entry.date_key,
    entry.period,
    entry.note,
    entry.mood ?? null,
    makeupState,
    hasPhoto,
    photoKey,
    createdAt,
    now,
  );

  return {
    id,
    date_key: entry.date_key,
    period: entry.period,
    note: entry.note,
    mood: entry.mood ?? null,
    makeup_state: makeupState,
    has_photo: hasPhoto === 1,
    photo_key: photoKey,
    created_at: createdAt,
    updated_at: now,
  };
}

export function listRecentJournal(sql: SqlStorage, limit = 14): JournalSummary {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 60);
  const rows = sql
    .exec<JournalRow>(
      "SELECT id, date_key, period, note, mood, makeup_state, has_photo, photo_key, created_at, updated_at FROM journal_entries ORDER BY date_key DESC, CASE period WHEN 'evening' THEN 0 ELSE 1 END LIMIT ?",
      safeLimit,
    )
    .toArray();

  const daysLogged = sql.exec<{ n: number }>("SELECT COUNT(DISTINCT date_key) AS n FROM journal_entries").one().n;
  const remainder = daysLogged % REVEAL_CADENCE_DAYS;
  const daysUntilReveal = daysLogged === 0 ? REVEAL_CADENCE_DAYS : remainder === 0 ? 0 : REVEAL_CADENCE_DAYS - remainder;

  return {
    entries: rows.map((row) => ({
      id: row.id,
      date_key: row.date_key,
      period: row.period as RitualPeriod,
      note: row.note,
      mood: row.mood,
      makeup_state: (row.makeup_state as MakeupState | null) ?? null,
      has_photo: row.has_photo === 1,
      photo_key: row.photo_key,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })),
    days_logged: daysLogged,
    days_until_reveal: daysUntilReveal,
    weekly_reveal_ready: daysLogged > 0 && daysUntilReveal === 0,
  };
}

export function listPhotoKeys(sql: SqlStorage): string[] {
  return sql
    .exec<{ photo_key: string }>("SELECT photo_key FROM journal_entries WHERE photo_key IS NOT NULL")
    .toArray()
    .map((r) => r.photo_key);
}

/** Compact summary for Claude context and tool output. */
export function renderJournalSummary(summary: JournalSummary): string {
  const cadence =
    summary.days_logged === 0
      ? "No days logged yet."
      : summary.weekly_reveal_ready
        ? `${summary.days_logged} days logged, and your weekly reflection window is ready.`
        : `${summary.days_logged} days logged (${summary.days_until_reveal} more until the next weekly reflection).`;

  if (!summary.entries.length) return cadence;
  const lines = summary.entries.map((entry) => {
    const tags = [
      entry.makeup_state ? entry.makeup_state : null,
      entry.mood ? `mood: ${entry.mood}` : null,
      entry.has_photo ? "photo attached" : "note only",
    ]
      .filter(Boolean)
      .join(", ");
    const notePreview = entry.note || "(photo check-in)";
    return `- ${entry.date_key} (${entry.period}, ${tags}): ${notePreview}`;
  });
  return `${cadence}\n\n${lines.join("\n")}`;
}
