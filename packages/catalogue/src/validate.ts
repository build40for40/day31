import { normaliseConcern } from "./concerns.ts";
import {
  CATALOGUE_SCHEMA_VERSION,
  type Catalogue,
  type CatalogueEntry,
  type Result,
  type Tier,
  type ValidationIssue,
} from "./types.ts";

export const LIMITS = {
  minutesPerDay: { min: 0, max: 180 },
  costGBP: { min: 0, max: 10000 },
  daysToChange: { min: 0, max: 365 },
} as const;

export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const PLACEHOLDER_ID_PREFIX = "example-";

/** Tiers at or above this need safety notes. */
export const SAFETY_NOTES_FROM_TIER: Tier = 2;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Check one entry. Returns plain-English messages (no location prefix) so the
 * caller can say "row 12: ..." or "entries[3]: ...". Used by both validators.
 */
export function checkEntry(e: unknown): string[] {
  if (!isObject(e)) return ["this entry is not an object"];
  const out: string[] = [];

  if (typeof e.id !== "string" || !ID_PATTERN.test(e.id)) {
    out.push('id must be lower-case letters, numbers and hyphens only, like "example-drink-water"');
  }
  if (typeof e.name !== "string" || e.name.trim() === "") out.push("name is required");
  if (typeof e.description !== "string" || e.description.trim() === "") {
    out.push("description is required");
  }

  const tier = e.tier;
  const tierOk = typeof tier === "number" && Number.isInteger(tier) && tier >= 0 && tier <= 4;
  if (!tierOk) out.push("tier must be a whole number from 0 to 4");

  if (!Array.isArray(e.concerns) || e.concerns.length === 0) {
    out.push("at least one concern is required");
  } else {
    const seen = new Set<string>();
    for (const c of e.concerns) {
      if (typeof c !== "string" || c === "" || normaliseConcern(c) !== c) {
        out.push(`concern ${JSON.stringify(c)} is not normalised (use lower-case words joined by hyphens)`);
      } else if (seen.has(c)) {
        out.push(`concern "${c}" is listed twice`);
      }
      if (typeof c === "string") seen.add(c);
    }
  }

  const range = (
    key: "minutesPerDay" | "costGBP" | "daysToChange",
    label: string,
    whole: boolean,
  ) => {
    const v = e[key];
    const { min, max } = LIMITS[key];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      out.push(`${label} must be a number`);
    } else if (v < min || v > max) {
      out.push(`${label} must be between ${min} and ${max} (got ${v})`);
    } else if (whole && !Number.isInteger(v)) {
      out.push(`${label} must be a whole number (got ${v})`);
    }
  };
  range("minutesPerDay", "minutes per day", true);
  range("costGBP", "cost in GBP", false);
  range("daysToChange", "days to change", true);

  if (typeof e.safetyNotes !== "string") out.push("safety notes must be text (leave empty if none)");
  if (typeof e.educationOnly !== "boolean") out.push("education only must be yes or no");

  if (tierOk) {
    const notes = typeof e.safetyNotes === "string" ? e.safetyNotes.trim() : "";
    if (tier === 4) {
      if (e.educationOnly !== true) {
        out.push("tier 4 entries must be marked education only (yes)");
      }
      if (notes === "") out.push("tier 4 entries need a safety note");
    } else {
      if (e.educationOnly === true) out.push("only tier 4 entries can be education only");
      if ((tier as number) >= SAFETY_NOTES_FROM_TIER && notes === "") {
        out.push(`tier ${tier} entries need a safety note`);
      }
    }
  }
  return out;
}

/**
 * Cross-entry rules: no duplicate ids, and every concern used anywhere has at
 * least one tier 0 entry. `label` turns an index into "row 12" or "entries[3]".
 * Assumes each entry is already individually valid.
 */
export function checkCatalogueRules(
  entries: CatalogueEntry[],
  label: (index: number) => string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const firstById = new Map<string, number>();
  entries.forEach((e, i) => {
    const first = firstById.get(e.id);
    if (first === undefined) firstById.set(e.id, i);
    else {
      issues.push({
        where: label(i),
        message: `duplicate id "${e.id}" (already used at ${label(first)})`,
      });
    }
  });

  const hasTier0 = new Set<string>();
  const firstSeen = new Map<string, number>();
  entries.forEach((e, i) => {
    for (const c of e.concerns) {
      if (!firstSeen.has(c)) firstSeen.set(c, i);
      if (e.tier === 0) hasTier0.add(c);
    }
  });
  for (const [c, i] of firstSeen) {
    if (!hasTier0.has(c)) {
      issues.push({
        where: label(i),
        message: `concern "${c}" has no tier 0 entry. Every concern needs at least one habit or natural remedy to start the ladder`,
      });
    }
  }
  return issues;
}

export function isPlaceholderCatalogue(entries: readonly { id: string }[]): boolean {
  return entries.some((e) => e.id.startsWith(PLACEHOLDER_ID_PREFIX));
}

/** Validate one unknown value as a CatalogueEntry. */
export function validateEntry(input: unknown): Result<CatalogueEntry> {
  const messages = checkEntry(input);
  if (messages.length > 0) {
    return { ok: false, errors: messages.map((message) => ({ where: "entry", message })) };
  }
  return { ok: true, value: input as CatalogueEntry };
}

/** Validate parsed catalogue.json (or anything else) as a Catalogue. */
export function validateCatalogue(input: unknown): Result<Catalogue> {
  if (!isObject(input)) {
    return { ok: false, errors: [{ where: "catalogue", message: "catalogue must be an object" }] };
  }
  const errors: ValidationIssue[] = [];
  if (input.schemaVersion !== CATALOGUE_SCHEMA_VERSION) {
    errors.push({
      where: "catalogue",
      message: `schemaVersion must be ${CATALOGUE_SCHEMA_VERSION} (got ${JSON.stringify(input.schemaVersion)})`,
    });
  }
  if (!Array.isArray(input.entries) || input.entries.length === 0) {
    errors.push({ where: "catalogue", message: "entries must be a non-empty list" });
    return { ok: false, errors };
  }
  const entries = input.entries as unknown[];
  const label = (i: number) => {
    const id = isObject(entries[i]) ? (entries[i] as Record<string, unknown>).id : undefined;
    return typeof id === "string" ? `entries[${i}] (${id})` : `entries[${i}]`;
  };
  let allValid = true;
  entries.forEach((e, i) => {
    const messages = checkEntry(e);
    if (messages.length) allValid = false;
    for (const message of messages) errors.push({ where: label(i), message });
  });
  if (allValid) errors.push(...checkCatalogueRules(entries as CatalogueEntry[], label));
  if (typeof input.placeholder !== "boolean") {
    errors.push({ where: "catalogue", message: "placeholder must be true or false" });
  } else if (allValid && input.placeholder !== isPlaceholderCatalogue(entries as CatalogueEntry[])) {
    errors.push({
      where: "catalogue",
      message: `placeholder must be ${!input.placeholder} (it is true exactly when an entry id starts with "${PLACEHOLDER_ID_PREFIX}")`,
    });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: input as unknown as Catalogue };
}

/** Render issues as one line each, for logs and the CLI. */
export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((i) => `${i.where}: ${i.message}`).join("\n");
}
