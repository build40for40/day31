/** Append-only: once the Worker has been deployed, never edit a migration, add a new one. */
const migrations: string[] = [
  `
  CREATE TABLE files (
    path TEXT PRIMARY KEY,
    body TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE file_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('created', 'modified', 'deleted')),
    body TEXT NOT NULL,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX file_versions_path ON file_versions (path, id);
  CREATE INDEX file_versions_actor ON file_versions (actor);

  CREATE TABLE links (
    src TEXT NOT NULL,
    dst TEXT NOT NULL,
    PRIMARY KEY (src, dst)
  );
  CREATE INDEX links_dst ON links (dst);

  CREATE TABLE routines (
    period TEXT PRIMARY KEY CHECK (period IN ('morning', 'evening')),
    updated_at TEXT NOT NULL
  );

  CREATE TABLE routine_steps (
    id TEXT PRIMARY KEY,
    period TEXT NOT NULL CHECK (period IN ('morning', 'evening')),
    position INTEGER NOT NULL,
    label TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  CREATE INDEX routine_steps_period_pos ON routine_steps (period, position);

  CREATE TABLE routine_completions (
    date_key TEXT NOT NULL CHECK (date_key GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    period TEXT NOT NULL CHECK (period IN ('morning', 'evening')),
    step_id TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    PRIMARY KEY (date_key, period, step_id)
  );
  CREATE INDEX routine_completions_date ON routine_completions (date_key, period);

  CREATE TABLE journal_entries (
    id TEXT PRIMARY KEY,
    date_key TEXT NOT NULL CHECK (date_key GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    period TEXT NOT NULL CHECK (period IN ('morning', 'evening')),
    note TEXT NOT NULL DEFAULT '',
    mood TEXT,
    has_photo INTEGER NOT NULL DEFAULT 0 CHECK (has_photo IN (0, 1)),
    photo_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (date_key, period)
  );
  CREATE INDEX journal_entries_date ON journal_entries (date_key DESC, period);

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    model TEXT NOT NULL,
    context TEXT NOT NULL,
    messages TEXT NOT NULL DEFAULT '[]',
    turns TEXT NOT NULL DEFAULT '[]',
    facts TEXT NOT NULL DEFAULT '[]',
    user_turns INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    last_message_at TEXT NOT NULL,
    ended_at TEXT,
    end_reason TEXT,
    ingest_after TEXT,
    ingest_attempts INTEGER NOT NULL DEFAULT 0,
    ingested_at TEXT,
    ingest TEXT,
    ingest_error TEXT
  );
  CREATE INDEX sessions_ended_at ON sessions (ended_at);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE VIRTUAL TABLE recall_index USING fts5(source UNINDEXED, key UNINDEXED, ref, text, tokenize = 'porter unicode61 remove_diacritics 2');
  `,
  `
  ALTER TABLE journal_entries ADD COLUMN makeup_state TEXT CHECK (makeup_state IN ('bare', 'made-up'));
  `,
  `
  CREATE TABLE accepted_plans (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    plan_json TEXT NOT NULL,
    accepted_at TEXT NOT NULL
  );
  `,
];

export const SCHEMA_VERSION = migrations.length;

/** Applies pending migrations and returns the version the database started at. */
export function migrate(sql: SqlStorage, now: string): number {
  sql.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  const from = sql.exec<{ version: number }>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations").one().version;
  for (let version = from + 1; version <= migrations.length; version++) {
    sql.exec(migrations[version - 1]);
    sql.exec("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", version, now);
  }
  return from;
}
