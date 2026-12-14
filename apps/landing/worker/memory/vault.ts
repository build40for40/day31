import { noteDocument } from "./documents";
import { indexDocument, syncDocument } from "./recall-fts";
import { parseWikilinks } from "./wikilinks";

export interface Page {
  path: string;
  body: string;
}

export interface PageVersion {
  id: number;
  path: string;
  operation: "created" | "modified" | "deleted";
  /** Who wrote it: `seed`, `person`, `ingest:<session id>`, `lint:<time>`, `restore:<version id>` or `revert:<actor>`. */
  actor: string;
  at: string;
}

interface VersionRow extends Record<string, SqlStorageValue> {
  id: number;
  path: string;
  operation: string;
  body: string;
}

/** Older versions of a page than this are dropped. */
export const MAX_VERSIONS_PER_PAGE = 50;

export const londonDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(iso));
export const londonTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
export const londonDay = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

/** When the London day that `iso` falls in ends. */
export function nextLondonMidnight(iso: string): string {
  const at = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const elapsed = (part("hour") * 3600 + part("minute") * 60 + part("second")) * 1000 + at.getMilliseconds();
  return new Date(at.getTime() + 24 * 3600 * 1000 - elapsed).toISOString();
}

export function readFile(sql: SqlStorage, path: string): string | null {
  return sql.exec<{ body: string }>("SELECT body FROM files WHERE path = ?", path).toArray()[0]?.body ?? null;
}

export function listFiles(sql: SqlStorage, prefix: string): Page[] {
  return sql
    .exec<Page & Record<string, SqlStorageValue>>(
      "SELECT path, body FROM files WHERE substr(path, 1, ?) = ? ORDER BY path",
      prefix.length,
      prefix,
    )
    .toArray();
}

/** Saves a page and keeps the version, leaving both untouched when nothing changed. */
export function writeFile(sql: SqlStorage, path: string, body: string, now: string, actor: string): void {
  const current = readFile(sql, path);
  if (current === body) return;
  sql.exec(
    "INSERT INTO files (path, body, updated_at) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
    path,
    body,
    now,
  );
  indexDocument(sql, noteDocument(path, body));
  keepVersion(sql, path, current === null ? "created" : "modified", body, now, actor);
}

/** Deletes a page. Its last body is kept as a `deleted` version, so it can be brought back. */
export function deleteFile(sql: SqlStorage, path: string, now: string, actor: string): void {
  const current = readFile(sql, path);
  if (current === null) return;
  sql.exec("DELETE FROM files WHERE path = ?", path);
  syncDocument(sql, "note", path, null);
  keepVersion(sql, path, "deleted", current, now, actor);
}

function keepVersion(sql: SqlStorage, path: string, operation: PageVersion["operation"], body: string, now: string, actor: string): void {
  sql.exec("INSERT INTO file_versions (path, operation, body, actor, at) VALUES (?, ?, ?, ?, ?)", path, operation, body, actor, now);
  sql.exec(
    "DELETE FROM file_versions WHERE path = ? AND id NOT IN (SELECT id FROM file_versions WHERE path = ? ORDER BY id DESC LIMIT ?)",
    path,
    path,
    MAX_VERSIONS_PER_PAGE,
  );
}

/** Throws away the links table and reads it back from every page's [[wikilinks]], so it can never drift from the pages. */
export function rebuildLinks(sql: SqlStorage): void {
  sql.exec("DELETE FROM links");
  for (const { path, body } of listFiles(sql, "")) {
    for (const dst of parseWikilinks(body)) {
      if (dst !== path) sql.exec("INSERT OR IGNORE INTO links (src, dst) VALUES (?, ?)", path, dst);
    }
  }
}

/** Every kept version of a page, newest first. */
export function versionsOf(sql: SqlStorage, path: string): PageVersion[] {
  return sql
    .exec<PageVersion & Record<string, SqlStorageValue>>(
      "SELECT id, path, operation, actor, at FROM file_versions WHERE path = ? ORDER BY id DESC",
      path,
    )
    .toArray();
}

/** Recent versions across the whole wiki, newest first. */
export function recentVersions(sql: SqlStorage, limit = 30): PageVersion[] {
  return sql
    .exec<PageVersion & Record<string, SqlStorageValue>>(
      "SELECT id, path, operation, actor, at FROM file_versions ORDER BY id DESC LIMIT ?",
      limit,
    )
    .toArray();
}

/** Puts a page back to how one of its versions left it, as a new version. Returns the page's path, or null when there's no such version. */
export function restoreVersion(sql: SqlStorage, id: number, now: string): string | null {
  const version = sql
    .exec<VersionRow>("SELECT id, path, operation, body FROM file_versions WHERE id = ? AND operation != 'deleted'", id)
    .toArray()[0];
  if (!version) return null;
  writeFile(sql, version.path, version.body, now, `restore:${id}`);
  rebuildLinks(sql);
  return version.path;
}

/**
 * Undoes everything one actor wrote, however many pages it touched: each page goes back to how it was just before the actor's
 * first change to it. Pages in `keep` are left alone. Returns the paths it put back.
 */
export function revertActor(sql: SqlStorage, actor: string, now: string, keep: string[] = []): string[] {
  const firsts = sql
    .exec<VersionRow>(
      "SELECT id, path, operation, body FROM file_versions WHERE id IN (SELECT MIN(id) FROM file_versions WHERE actor = ? GROUP BY path) ORDER BY path",
      actor,
    )
    .toArray();
  const reverted: string[] = [];
  for (const first of firsts.filter((f) => !keep.includes(f.path))) {
    const { path } = first;
    const before = sql
      .exec<VersionRow>(
        "SELECT id, path, operation, body FROM file_versions WHERE path = ? AND id < ? ORDER BY id DESC LIMIT 1",
        path,
        first.id,
      )
      .toArray()[0];
    if (before && before.operation !== "deleted") writeFile(sql, path, before.body, now, `revert:${actor}`);
    else if (before || first.operation === "created") deleteFile(sql, path, now, `revert:${actor}`);
    else continue;
    reverted.push(path);
  }
  rebuildLinks(sql);
  return reverted;
}
