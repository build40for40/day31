/**
 * The ladder catalogue contract. Card 6 (building the plan) imports from here.
 *
 * The ladder: the plan starts at tier 0 and only climbs when it must.
 *
 *   0  Habits and natural remedies
 *   1  Everyday products, chosen by ingredient
 *   2  Targeted actives
 *   3  See a professional
 *   4  Procedures (education only, never recommended as a to-do)
 */

/** Bump when the shape of Catalogue or CatalogueEntry changes. */
export const CATALOGUE_SCHEMA_VERSION = 1;

export type Tier = 0 | 1 | 2 | 3 | 4;

export const TIERS: readonly Tier[] = [0, 1, 2, 3, 4];

export const TIER_LABELS: Readonly<Record<Tier, string>> = {
  0: "Habits and natural remedies",
  1: "Everyday products by ingredient",
  2: "Targeted actives",
  3: "See a professional",
  4: "Procedures (education only)",
};

/**
 * A concern is a normalised slug such as "dry-skin" (see normaliseConcern).
 * It is a free string, not a fixed enum: Jade owns the vocabulary, and the
 * validator keeps it honest by requiring a tier 0 entry for every concern
 * that appears anywhere in the catalogue.
 */
export type ConcernId = string;

export interface CatalogueEntry {
  /** Stable, unique, lower-case slug (a-z, 0-9, hyphens). Never reuse or rename once shipped. */
  id: string;
  /** Short display name shown to the user. */
  name: string;
  /** Rung on the ladder, 0 to 4. */
  tier: Tier;
  /** Concerns this entry helps, normalised and de-duplicated. At least one. */
  concerns: ConcernId[];
  /** Typical time it takes each day, in whole minutes (0 to 180). */
  minutesPerDay: number;
  /** Typical cost in GBP for getting started (0 for free, up to 10000). */
  costGBP: number;
  /** Typical days of consistent use before you would notice a change (0 to 365). */
  daysToChange: number;
  /** Plain-English safety notes. Required for tier 2 and above. Empty string when none. */
  safetyNotes: string;
  /** Short, friendly description or rationale: what it is and why it helps. */
  description: string;
  /**
   * True means the app may explain this but must never put it on a to-do list
   * or suggest booking it. Always true for tier 4, never true for tiers 0 to 3.
   */
  educationOnly: boolean;
}

export interface Catalogue {
  schemaVersion: typeof CATALOGUE_SCHEMA_VERSION;
  /**
   * True when any entry id starts with "example-". A placeholder catalogue is
   * a test fixture and must never be shown to real users.
   */
  placeholder: boolean;
  entries: CatalogueEntry[];
}

/** A problem found while validating. `where` is human-readable, such as "row 12" or "entries[3]". */
export interface ValidationIssue {
  where: string;
  message: string;
}

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ValidationIssue[] };
