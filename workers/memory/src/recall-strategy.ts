const MAX_QUERY_TERMS = 8;

/** One thing a search found: a wiki page or a shared reference note. */
export interface RecallHit {
  source: "note" | "reference";
  ref: string;
  text: string;
}

/** A hit with how well it matched, higher is better. */
export interface ScoredHit extends RecallHit {
  score: number;
  at?: number;
}

/** One way of searching a person's memory. */
export interface RecallStrategy {
  search(sql: SqlStorage, query: string, limit: number): ScoredHit[] | Promise<ScoredHit[]>;
}

/** The query's distinct words of 3+ letters or digits, lowercased, at most 8. */
export const queryTerms = (query: string): string[] =>
  [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, MAX_QUERY_TERMS);
