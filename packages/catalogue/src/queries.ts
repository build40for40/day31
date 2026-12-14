import type { Catalogue, CatalogueEntry, ConcernId, Tier } from "./types.ts";

/** Every concern in the catalogue, sorted. */
export function listConcerns(catalogue: Catalogue): ConcernId[] {
  return [...new Set(catalogue.entries.flatMap((e) => e.concerns))].sort();
}

/** Entries that help a concern, optionally at one tier, in catalogue order. */
export function entriesForConcern(
  catalogue: Catalogue,
  concern: ConcernId,
  tier?: Tier,
): CatalogueEntry[] {
  return catalogue.entries.filter(
    (e) => e.concerns.includes(concern) && (tier === undefined || e.tier === tier),
  );
}
