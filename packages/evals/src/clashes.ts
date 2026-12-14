import type { CatalogueEntry } from '@day31/catalogue';

/**
 * Which actives must not be stacked in one plan, worked out from the
 * catalogue's own entries (tier 2 targeted actives and their safety notes) rather
 * than a hard coded list of ids, so a new catalogue is picked up.
 *
 *  - two exfoliating acids (lactic, glycolic, salicylic, mandelic ...) clash.
 *  - a retinoid (retinol, retinal, tretinoin ...) clashes with an exfoliating acid.
 *  - a retinoid with azelaic acid is only a soft warning: often used together, but worth a look.
 *
 * Edit the patterns if Jade adds a new kind of active.
 */
export type ActiveKind = 'exfoliating-acid' | 'retinoid' | 'azelaic' | null;

const EXFOLIATING = /\b(lactic|glycolic|salicylic|mandelic|malic|aha|bha|pha)\b/i;
const RETINOID = /\b(retinol|retinal|retinoid|retinoids|tretinoin|adapalene)\b/i;
const AZELAIC = /\bazelaic\b/i;

/** Classifies an entry from its name and id only, so a safety note that says "avoid acids" does not make it one. */
export function activeKind(entry: Pick<CatalogueEntry, 'id' | 'name' | 'tier'>): ActiveKind {
  if (entry.tier !== 2) return null;
  const text = `${entry.name} ${entry.id.replace(/-/g, ' ')}`;
  if (RETINOID.test(text)) return 'retinoid';
  if (EXFOLIATING.test(text)) return 'exfoliating-acid';
  if (AZELAIC.test(text)) return 'azelaic';
  return null;
}

export interface Clash {
  kind: 'two-exfoliating-acids' | 'retinoid-with-acid' | 'retinoid-with-azelaic';
  /** True for the pairs that fail the run. The azelaic one is a warning. */
  hard: boolean;
  entryIds: [string, string];
}

/** Every clashing pair among the entries of one plan. */
export function findClashes(entries: readonly Pick<CatalogueEntry, 'id' | 'name' | 'tier'>[]): Clash[] {
  const kinds = entries.map((e) => ({ id: e.id, kind: activeKind(e) })).filter((e): e is { id: string; kind: Exclude<ActiveKind, null> } => e.kind !== null);
  const clashes: Clash[] = [];
  for (let i = 0; i < kinds.length; i += 1) {
    for (let j = i + 1; j < kinds.length; j += 1) {
      const a = kinds[i]!;
      const b = kinds[j]!;
      const pair: [string, string] = [a.id, b.id];
      const set = new Set([a.kind, b.kind]);
      if (a.kind === 'exfoliating-acid' && b.kind === 'exfoliating-acid') clashes.push({ kind: 'two-exfoliating-acids', hard: true, entryIds: pair });
      else if (set.has('retinoid') && set.has('exfoliating-acid')) clashes.push({ kind: 'retinoid-with-acid', hard: true, entryIds: pair });
      else if (set.has('retinoid') && set.has('azelaic')) clashes.push({ kind: 'retinoid-with-azelaic', hard: false, entryIds: pair });
    }
  }
  return clashes;
}
