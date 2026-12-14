import type { RecallHit } from "./recall-strategy";
import { REFERENCE } from "./reference";

/** One searchable thing. `key` is the row it was built from, so a write can replace it. */
export interface RecallDocument {
  source: RecallHit["source"];
  key: string;
  ref: string;
  text: string;
}

export const noteDocument = (path: string, body: string): RecallDocument => ({
  source: "note",
  key: path,
  ref: path,
  text: body,
});

export const referenceDocuments = (): RecallDocument[] =>
  REFERENCE.map(({ path, body }) => ({ source: "reference", key: path, ref: path, text: body }));

/** Everything recall searches. Each source builds its own documents, and the full-text index stores the same ones as they're written. */
export function allDocuments(sql: SqlStorage): RecallDocument[] {
  const notes = sql.exec<{ path: string; body: string }>("SELECT path, body FROM files ORDER BY path").toArray();
  return [...notes.map((row) => noteDocument(row.path, row.body)), ...referenceDocuments()];
}
