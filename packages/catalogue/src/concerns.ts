import type { ConcernId } from "./types.ts";

/**
 * Normalisation rule for concerns: trim, lower-case, turn any run of spaces,
 * underscores, slashes or hyphens into a single hyphen, and drop anything that
 * is not a-z, 0-9 or a hyphen. "Dry Skin", " dry_skin " and "dry-skin" all
 * become "dry-skin". Returns "" if nothing usable is left.
 */
export function normaliseConcern(raw: string): ConcernId {
  return raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s_/\-]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "");
}

/**
 * Split a spreadsheet cell into normalised, de-duplicated concerns.
 * The documented separator is a semicolon; commas are tolerated too because
 * no concern name should ever contain one.
 */
export function parseConcernCell(cell: string): ConcernId[] {
  const seen = new Set<ConcernId>();
  for (const part of cell.split(/[;,]/)) {
    const id = normaliseConcern(part);
    if (id) seen.add(id);
  }
  return [...seen];
}
