import { allDocuments, referenceDocuments } from "./documents";
import { ftsStrategy, replaceIndex, replaceSource } from "./recall-fts";
import type { RecallHit, RecallStrategy } from "./recall-strategy";
import { wordsStrategy } from "./recall-words";
import { deleteSetting, getSetting, saveSetting } from "./settings";

export const MAX_RECALL_HITS = 4;
const MAX_HIT_CHARS = 1_500;
const CUT = "[cut short]";
export const RECALL_STRATEGY = "recall_strategy";
export const DEFAULT_RECALL_STRATEGY = "fts";

export const RECALL_STRATEGIES: ReadonlyMap<string, RecallStrategy> = new Map([
  ["fts", ftsStrategy],
  ["words", wordsStrategy],
]);

export function resolveRecallStrategy(sql: SqlStorage, configured?: string): string {
  return [getSetting(sql, RECALL_STRATEGY), configured].find((name) => name && RECALL_STRATEGIES.has(name)) ?? DEFAULT_RECALL_STRATEGY;
}

export function setRecallStrategy(sql: SqlStorage, name: string | null): void {
  if (name === null) deleteSetting(sql, RECALL_STRATEGY);
  else saveSetting(sql, RECALL_STRATEGY, name);
}

export function rebuildRecallIndex(sql: SqlStorage): void {
  replaceIndex(sql, allDocuments(sql));
}

export function syncReferenceIndex(sql: SqlStorage): void {
  replaceSource(sql, "reference", referenceDocuments());
}

export function cut(text: string, at = 0): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_HIT_CHARS) return trimmed;
  const match = Math.max(0, at - (text.length - text.trimStart().length));
  const from = Math.min(Math.max(0, match - MAX_HIT_CHARS / 2), trimmed.length - MAX_HIT_CHARS);
  const to = from + MAX_HIT_CHARS;
  return [from > 0 && CUT, trimmed.slice(from, to), to < trimmed.length && CUT].filter(Boolean).join("\n");
}

export async function recall(sql: SqlStorage, query: string, configured?: string): Promise<RecallHit[]> {
  const strategy = RECALL_STRATEGIES.get(resolveRecallStrategy(sql, configured))!;
  const hits = await strategy.search(sql, query, MAX_RECALL_HITS);
  return hits.slice(0, MAX_RECALL_HITS).map(({ source, ref, text, at }) => ({ source, ref, text: cut(text, at) }));
}

export function renderRecall(hits: RecallHit[]): string {
  if (!hits.length) return "Nothing in the wiki or the reference notes matches that.";
  return hits.map(({ ref, text }) => `## ${ref}\n${text}`).join("\n\n");
}
