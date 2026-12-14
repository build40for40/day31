/**
 * Tiny, offline text helpers for the free text concern mapper: normalise,
 * tokenise, a light stemmer and a one typo fuzzy compare. Plain TypeScript with
 * no DOM or Worker imports, so the browser and the Worker can share it.
 */

/** Words that add nothing to a match. Dropped from the text and from every phrase. */
const FILLER = new Set([
  'my', 'the', 'a', 'an', 'your', 'some', 'of', 'on', 'in', 'at', 'around', 'for', 'to',
  'really', 'very', 'so', 'quite', 'just', 'bit', 'little', 'kind', 'sort', 'i', 'me', 'it', 'is', 'are', 'and',
]);

/** Words that start a negation: "no breakouts", "without wrinkles", "I don't have spots". */
export const NEGATION_WORDS = new Set([
  'no', 'not', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'havent', 'hasnt', 'never', 'without',
  'nothing', 'none', 'free', 'cleared', 'gone', 'longer', 'nor', 'zero',
]);

/** Words that end a negation's reach: "no wrinkles but my skin is dry". */
const SCOPE_BREAKERS = new Set(['but', 'however', 'though', 'although', 'yet', 'except', 'and']);

export interface Token {
  /** The word as it should be compared: lower case, no accents, lightly stemmed. */
  stem: string;
  /** The word as the person wrote it, for showing back. */
  surface: string;
  /** True for a negation cue ("no", "dont"). Cues are kept in the stream, never matched against phrases. */
  negation: boolean;
  /** True when the word is a scope breaker ("but", "and"). */
  breaker: boolean;
  /** Which clause (split on full stops, commas and so on) the word is in. */
  clause: number;
  /** True when the word is filler. Filler tokens are kept so breakers like "and" still reach negation. */
  filler: boolean;
}

/** Lower case, strip accents, tidy apostrophes so "don't" and "don’t" become "dont". */
export function normaliseText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, ''); // contractions lose the apostrophe: "don't" becomes "dont"
}

/** Light plural stemmer: "lines" to "line", "bodies" to "body", "glass" stays "glass". */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('ss') || word.endsWith('us') || word.endsWith('is')) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

/** Splits text into tokens with clause numbers. Only letters and digits survive inside a word. */
export function tokenise(text: string): Token[] {
  const tokens: Token[] = [];
  let clause = 0;
  // Clause boundaries are full stops, commas, semicolons, colons, question and exclamation marks, line breaks.
  for (const chunk of normaliseText(text).split(/[.,;:!?\n\r]+/)) {
    const words = chunk.match(/[a-z0-9]+/g) ?? [];
    words.forEach((word, w) => {
      tokens.push({
        stem: stem(word),
        surface: word,
        // "used to have acne" is a past concern. A bare "used" ("used a roller") is not a cue.
        negation: NEGATION_WORDS.has(word) || (word === 'used' && words[w + 1] === 'to'),
        breaker: SCOPE_BREAKERS.has(word),
        clause,
        filler: FILLER.has(word),
      });
    });
    if (words.length) clause += 1;
  }
  return tokens;
}

/** Content words of a phrase as stems, with filler and negation cues removed. */
export function phraseStems(phrase: string): string[] {
  return tokenise(phrase)
    .filter((t) => !t.filler)
    .map((t) => t.stem);
}

/** Edit distance of at most one: a substitution, an insertion, a deletion or a swap of neighbours. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const gap = a.length - b.length;
  if (Math.abs(gap) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (gap === 0) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // one substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // one swap
  }
  const [long, short] = gap > 0 ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i); // one insertion or deletion
}

/** Do a word from the text and a word from a phrase count as the same? Typos only for longer words. */
export function sameWord(textStem: string, phraseStem: string): boolean {
  if (textStem === phraseStem) return true;
  // One letter apart but different things: "injection" must never read as "infection".
  if (textStem === 'injection' || textStem === 'injections') return false;
  return phraseStem.length >= 7 && textStem.length >= 6 && withinOneEdit(textStem, phraseStem);
}

export interface PhraseHit {
  /** Index of the first and last (inclusive) content token in the token list. */
  start: number;
  end: number;
  /** The words the person used, filler included, for showing back. */
  surface: string;
  negated: boolean;
}

/** A phrase and any words that cancel it when they appear in the same clause ("look tired" unless eyes). */
export interface PhraseSpec {
  stems: string[];
  unless: string[];
}

/** "look tired|!eye" means: look tired, unless the clause also mentions an eye. */
export function parsePhrase(raw: string): PhraseSpec {
  const [phrase, ...exclusions] = raw.split('|!');
  return { stems: phraseStems(phrase), unless: exclusions.flatMap((e) => phraseStems(e)) };
}

/**
 * Every place a phrase appears in the tokens. Filler words between content
 * words are skipped ("under my eyes" matches "under eye"). A hit is negated
 * when a negation cue sits just before it in the same clause with no
 * "but" or "and" between.
 */
export function findPhrase(tokens: Token[], spec: PhraseSpec): PhraseHit[] {
  const { stems, unless } = spec;
  if (stems.length === 0) return [];
  // A phrase that itself contains a cue ("no glow") has to be able to see the cue tokens.
  const usesCue = stems.some((s) => NEGATION_WORDS.has(s));
  const content = tokens
    .map((t, index) => ({ t, index }))
    .filter(({ t }) => !t.filler && (usesCue || (!t.negation && !t.breaker)));
  const hits: PhraseHit[] = [];
  for (let c = 0; c + stems.length <= content.length; c += 1) {
    const window = content.slice(c, c + stems.length);
    if (!window.every(({ t }, k) => sameWord(t.stem, stems[k]))) continue;
    const start = window[0].index;
    const end = window[window.length - 1].index;
    // Words in a phrase must sit in one clause and be close together in the text.
    if (window.some(({ t }) => t.clause !== tokens[start].clause) || end - start > stems.length + 2) continue;
    const clauseStems = tokens.filter((t) => t.clause === tokens[start].clause).map((t) => t.stem);
    if (unless.some((u) => clauseStems.some((s) => sameWord(s, u)))) continue;
    hits.push({
      start,
      end,
      surface: tokens.slice(start, end + 1).map((t) => t.surface).join(' '),
      negated: isNegated(tokens, start, end),
    });
  }
  return hits;
}

/** Words that do not use up the look back, so "do not have fine lines or sagging" still reaches "not". */
const TRANSPARENT = new Set(['or', 'nor', 'have', 'has', 'had', 'any', 'get', 'got', 'to', 'be']);

/** Words after a concern that say it has resolved: "my acne is gone", "the spots cleared up", "no longer". */
const RESOLVED_AFTER = new Set(['gone', 'cleared', 'vanished', 'disappeared', 'resolved', 'longer']);

/** Words straight before a one word concern that make it past: "marks from old spots". */
const PAST_BEFORE = new Set(['old', 'former', 'previous', 'past']);

/**
 * Looks back at most four counted words in the same clause for a negation cue,
 * stopping at "but" or "and". Also negated when the concern is followed by a
 * resolved cue ("X is gone", "X cleared up") before the clause or a breaker ends.
 */
function isNegated(tokens: Token[], start: number, end: number): boolean {
  let counted = 0;
  for (let i = start - 1; i >= 0 && counted <= 4; i -= 1) {
    const t = tokens[i];
    if (t.clause !== tokens[start].clause) break;
    if (t.negation) return true;
    if (t.breaker) break;
    if (end === start && PAST_BEFORE.has(t.surface) && i === start - 1) return true;
    if (!t.filler && !TRANSPARENT.has(t.surface)) counted += 1;
  }
  let after = 0;
  for (let i = end + 1; i < tokens.length && after < 4; i += 1) {
    const t = tokens[i];
    if (t.clause !== tokens[end].clause || t.breaker) break;
    if (RESOLVED_AFTER.has(t.surface)) return true;
    if (!t.filler) after += 1;
  }
  return false;
}
