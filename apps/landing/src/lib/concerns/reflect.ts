/**
 * Says the person's own words back to them, turned round to "you", so they
 * know they've been heard: "I have marks on my face" becomes "you have marks
 * on your face". Done on the device with plain word swaps, so it never makes
 * anything up and works with or without the assistant.
 */

/** Longest stretch of their words we read back, so the playback stays short. */
export const MAX_REFLECT_WORDS = 30;

const SWAPS: Record<string, string> = {
  i: 'you',
  "i'm": "you're",
  im: "you're",
  "i've": "you've",
  ive: "you've",
  "i'd": "you'd",
  "i'll": "you'll",
  me: 'you',
  my: 'your',
  mine: 'yours',
  myself: 'yourself',
  am: 'are',
  was: 'were',
  "wasn't": "weren't",
};

// Fillers that sound odd read back at the start: "um, so, I have" -> "you have"
const LEADING_FILLER = /^(?:(?:um+|uh+|erm+|so|well|okay|ok|like|hi|hello|hey)[\s,.!]+)+/i;

/** Only "was" and "am" after I/me get swapped, so "it was dry" stays as it is. */
const FIRST_PERSON = new Set(['i', 'you']);

export function reflectWords(text: string): string {
  const words = text
    .replace(/[’‘]/g, "'")
    .replace(LEADING_FILLER, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';

  const clipped = words.length > MAX_REFLECT_WORDS;
  const out: string[] = [];
  let prev = '';
  for (const word of words.slice(0, MAX_REFLECT_WORDS)) {
    const match = /^([^A-Za-z']*)([A-Za-z']+)([^A-Za-z']*)$/.exec(word);
    if (!match) {
      out.push(word);
      prev = '';
      continue;
    }
    const [, before, core, after] = match;
    const lower = core.toLowerCase();
    const needsSubject = lower === 'am' || lower === 'was' || lower === "wasn't";
    const swap = needsSubject && !FIRST_PERSON.has(prev) ? undefined : SWAPS[lower];
    // It's read mid sentence ("So, you said it bothers you"), so drop a leading capital
    const kept = out.length === 0 && /^[A-Z][a-z]/.test(core) ? lower : core;
    out.push(`${before}${swap ?? kept}${after}`);
    prev = lower === 'i' ? 'i' : swap === 'you' ? 'you' : lower;
  }

  let sentence = out.join(' ').replace(/[\s,;:.!?]+$/, '');
  if (clipped) sentence += '…';
  return sentence;
}
