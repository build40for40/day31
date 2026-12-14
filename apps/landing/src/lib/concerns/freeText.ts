import { listConcerns, type Catalogue, type ConcernId } from '@day31/catalogue';

import { findMedical } from './medical';
import { SYNONYMS } from './synonyms';
import { findPhrase, parsePhrase, tokenise, type PhraseHit } from './text';

/**
 * The offline half of "tell me in your own words": plain words in, catalogue
 * concern ids out. No network, no model, the same answer every time. The
 * assistant route (worker/concerns) is an optional extra on top of this.
 *
 * It only ever returns ids the catalogue really has, so whatever it hands to
 * concernsFromPicks can be planned for.
 */

/** Longest text the mapper looks at, here and on the Worker route. */
export const MAX_FREE_TEXT_CHARS = 500;

/** Most concerns one message can add. More than this is a list of everything, not a list of priorities. */
export const MAX_FREE_TEXT_MATCHES = 5;

export interface ConcernMatch {
  id: ConcernId;
  /** The words the person used that led here, such as "under my eyes". */
  phrase: string;
}

export type FreeTextOutcome = 'matched' | 'medical-only' | 'no-match';

export interface FreeTextResult {
  outcome: FreeTextOutcome;
  /** Catalogue concerns found, in the order the person mentioned them. */
  matches: ConcernMatch[];
  /** Medical sounding wording in the text. Never mapped to a product. */
  medical: string[];
  /** True when anything medical sounding was said. The resulting concerns lead with a pointer to a GP. */
  seeAProfessional: boolean;
  /** The text, trimmed and capped, to show back as "I heard". */
  heard: string;
}

/** The phrases for an id: its table entry, plus the words of the id itself ("sun-spots" is "sun spots"). */
export function phrasesFor(id: ConcernId): string[] {
  const own = id.replace(/-/g, ' ').trim();
  return [...new Set([own, ...(SYNONYMS[id] ?? [])])].filter(Boolean);
}

interface Candidate {
  id: ConcernId;
  hit: PhraseHit;
  /** How many content words the phrase has. Longer phrases claim their words first. */
  length: number;
  /** Position of the id in the catalogue-derived order, the tie breaker. */
  order: number;
}

/** Trim, collapse whitespace and cap. */
export function cleanFreeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_FREE_TEXT_CHARS);
}

/** Free text to concern matches. Pure, offline and tested against a table of everyday phrases. */
export function mapFreeText(rawText: string, catalogue: Catalogue): FreeTextResult {
  const heard = cleanFreeText(rawText);
  const tokens = tokenise(heard);
  const ids = listConcerns(catalogue);
  // Specific ids ("redness") can share words with broader ones, so ids with their own table entry go first.
  const ordered = [...ids].sort((a, b) => Number(Boolean(SYNONYMS[b])) - Number(Boolean(SYNONYMS[a])));

  const candidates: Candidate[] = [];
  ordered.forEach((id, order) => {
    for (const phrase of phrasesFor(id)) {
      const spec = parsePhrase(phrase);
      for (const hit of findPhrase(tokens, spec)) {
        candidates.push({ id, hit, length: spec.stems.length, order });
      }
    }
  });

  // Longest phrase first, so "dark spots" is not also "spots". Each word is claimed once.
  candidates.sort((a, b) => b.length - a.length || a.hit.start - b.hit.start || a.order - b.order);
  const claimed = new Set<number>();
  const found = new Map<ConcernId, { start: number; phrase: string }>();
  for (const c of candidates) {
    const span = Array.from({ length: c.hit.end - c.hit.start + 1 }, (_, i) => c.hit.start + i);
    if (span.some((i) => claimed.has(i))) continue;
    span.forEach((i) => claimed.add(i));
    if (c.hit.negated) continue; // "no breakouts": the words are used up, and nothing is added
    const earlier = found.get(c.id);
    if (!earlier || c.hit.start < earlier.start) found.set(c.id, { start: c.hit.start, phrase: c.hit.surface });
  }

  const matches: ConcernMatch[] = [...found.entries()]
    .sort((a, b) => a[1].start - b[1].start)
    .slice(0, MAX_FREE_TEXT_MATCHES)
    .map(([id, { phrase }]) => ({ id, phrase }));

  const medical = findMedical(heard);
  const outcome: FreeTextOutcome = matches.length > 0 ? 'matched' : medical.length > 0 ? 'medical-only' : 'no-match';
  return { outcome, matches, medical, seeAProfessional: medical.length > 0, heard };
}
