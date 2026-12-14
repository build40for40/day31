import type { CatalogueEntry } from "@day31/catalogue";
import type { RoutinePeriod } from "@day31/journey";

/** Words in an entry's id or name that put it in the morning. */
export const MORNING_WORDS: readonly string[] = ["sunscreen", "spf", "shade", "hat", "vitamin", "morning"];

/** Words in an entry's id or name that put it in the evening. */
export const EVENING_WORDS: readonly string[] = [
  "sleep",
  "night",
  "evening",
  "pillowcase",
  "renewal",
  "retinoid",
  "bedtime",
];

/**
 * The period rule, in plain words:
 *   1. Anything that is not a daily habit (a professional appointment, or
 *      anything that takes no time) is "any".
 *   2. If the id or name has a morning word (sunscreen, shade, vitamin...), "morning".
 *   3. Else if it has an evening word (sleep, night, pillowcase, renewal...), "evening".
 *   4. Otherwise "any": do it whenever suits you.
 * Jade can steer this with the words in an entry's name.
 */
export function periodFor(entry: Pick<CatalogueEntry, "id" | "name" | "tier" | "minutesPerDay">): RoutinePeriod {
  if (entry.tier >= 3 || entry.minutesPerDay === 0) return "any";
  const words = new Set(`${entry.id} ${entry.name}`.toLowerCase().split(/[^a-z]+/).filter(Boolean));
  if (MORNING_WORDS.some((w) => words.has(w))) return "morning";
  if (EVENING_WORDS.some((w) => words.has(w))) return "evening";
  return "any";
}
