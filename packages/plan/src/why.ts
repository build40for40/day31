import type { CatalogueEntry, ConcernId } from "@day31/catalogue";
import { NOT_MEDICAL_ADVICE_NOTE, SEE_A_PROFESSIONAL_NOTE, checkGuardrails } from "@day31/voice";

/** "dry-skin" to "dry skin". */
export const humaniseConcern = (id: ConcernId): string => id.replace(/-/g, " ");

/** "a", "a and b", "a, b and c". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

function draft(entry: CatalogueEntry, concerns: readonly ConcernId[], professional: boolean): string {
  const helps = concerns.length ? joinWords(concerns.map(humaniseConcern)) : "your routine";
  const cost = entry.costGBP === 0 ? "free" : `about £${entry.costGBP.toFixed(2).replace(/\.00$/, "")}`;
  const time = entry.minutesPerDay > 0 ? `, and takes about ${plural(entry.minutesPerDay, "minute")} a day` : "";
  const change =
    entry.daysToChange > 0 ? ` Give it about ${plural(entry.daysToChange, "day")} before you judge it.` : "";

  let lead: string;
  switch (entry.tier) {
    case 0:
      lead = `${entry.name} is a gentle place to start. It is ${cost}${time}, and it may help with ${helps}.`;
      break;
    case 1:
      lead = `${entry.name} is a small everyday step, ${cost}${time}, that may help with ${helps}.`;
      break;
    case 2:
      lead = `${entry.name} is a step up for when gentler habits have had their time. It is ${cost}${time}, and it may help with ${helps}. Read the safety note before you start.`;
      break;
    default:
      lead = `${entry.name} is a chance to talk it through with a qualified person who can look properly, at ${cost}.`;
  }
  const parts = [lead, sentence(entry.description), change.trim()].filter(Boolean);
  if (professional) parts.push(SEE_A_PROFESSIONAL_NOTE);
  return parts.join(" ");
}

/** Always passes checkGuardrails: no skin words, no medical words, no dashes. */
const SAFE_FALLBACK = "A gentle step for your routine, at your own pace.";

/**
 * Makes any text pass the guardrails if a note can fix it: adds
 * NOT_MEDICAL_ADVICE_NOTE or SEE_A_PROFESSIONAL_NOTE when that is the only
 * thing missing. Returns the (possibly extended) text, or null when it still
 * breaks a rule, such as a banned word. Used for model written text too.
 */
export function passGuardrails(input: string): string | null {
  let text = input;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = checkGuardrails(text);
    if (result.ok) return text;
    const rules = new Set(result.violations.map((v) => v.rule));
    let changed = false;
    if (rules.has("missing-not-medical-advice") && !text.includes(NOT_MEDICAL_ADVICE_NOTE)) {
      text = `${text} ${NOT_MEDICAL_ADVICE_NOTE}`;
      changed = true;
    }
    if (rules.has("medical-without-professional") && !text.includes(SEE_A_PROFESSIONAL_NOTE)) {
      text = `${text} ${SEE_A_PROFESSIONAL_NOTE}`;
      changed = true;
    }
    if (!changed) break;
  }
  return checkGuardrails(text).ok ? text : null;
}

/**
 * The step's `why`, in the mirror's voice, from plain templates. Guardrail
 * handling happens here, once, for every step: if the text comments on skin we
 * add NOT_MEDICAL_ADVICE_NOTE, if it sounds medical we add SEE_A_PROFESSIONAL_NOTE,
 * and if it still breaks a rule (say a catalogue description with a banned
 * word) we fall back to a plain safe sentence rather than show it.
 */
export function writeWhy(entry: CatalogueEntry, concerns: readonly ConcernId[], professional: boolean): string {
  return passGuardrails(draft(entry, concerns, professional)) ?? SAFE_FALLBACK;
}
