/**
 * Which actives must not be stacked in one plan, worked out from the catalogue's tier 2 entries by name and id
 * (not a hard coded id list). Mirrors packages/evals/src/clashes.ts, which the eval harness fails runs on, so a plan
 * that passes the validator never has a hard clash. Edit the patterns if Jade adds a new kind of active.
 */
import type { CatalogueEntry } from '@day31/catalogue';

export type ActiveKind = 'exfoliating-acid' | 'retinoid' | 'azelaic' | 'vitamin-c' | null;

const EXFOLIATING = /\b(lactic|glycolic|salicylic|mandelic|malic|aha|bha|pha)\b/i;
const RETINOID = /\b(retinol|retinal|retinoid|retinoids|tretinoin|adapalene)\b/i;
const AZELAIC = /\bazelaic\b/i;
const VITAMIN_C = /\b(vitamin c|ascorbic)\b/i;

/** The mirror's own steps are matched on their NAME by keyword, at any tier, since there is no catalogue entry to read. */
const OWN_RETINOID = /\b(retinol|retinal|retinoid|retinoids|vitamin a)\b/i;
const OWN_EXFOLIATING = /\b(aha|bha|pha|glycolic|lactic|salicylic|mandelic|malic)\b|(?<!hyaluronic |ascorbic |azelaic |amino |fatty |tranexamic |ferulic |kojic )\bacid\b/i;

/** Most tier 2 actives one plan may hold. Introduce one at a time, never a pile. */
export const MAX_TIER_2_ACTIVES = 2;

type Clashable = Pick<CatalogueEntry, 'id' | 'name' | 'tier'> & { origin?: 'catalogue' | 'mirror' };

/** The kind of an own step's name, whatever tier it claims, so a "glycolic toner" can never slip past as a product. */
export function ownNameKind(name: string): ActiveKind {
  if (RETINOID.test(name) || OWN_RETINOID.test(name)) return 'retinoid';
  if (EXFOLIATING.test(name) || OWN_EXFOLIATING.test(name)) return 'exfoliating-acid';
  if (AZELAIC.test(name)) return 'azelaic';
  if (VITAMIN_C.test(name)) return 'vitamin-c';
  return null;
}

export function activeKind(entry: Clashable): ActiveKind {
  if (entry.origin === 'mirror') return ownNameKind(entry.name);
  if (entry.tier !== 2) return null;
  const text = `${entry.name} ${entry.id.replace(/-/g, ' ')}`;
  if (RETINOID.test(text)) return 'retinoid';
  if (EXFOLIATING.test(text)) return 'exfoliating-acid';
  if (AZELAIC.test(text)) return 'azelaic';
  if (VITAMIN_C.test(text)) return 'vitamin-c';
  return null;
}

/** True when the two entries must not be in the same plan: two exfoliating acids, or a retinoid with one. */
export function clashes(a: Clashable, b: Clashable): boolean {
  const ka = activeKind(a);
  const kb = activeKind(b);
  if (!ka || !kb) return false;
  if (ka === 'exfoliating-acid' && kb === 'exfoliating-acid') return true;
  return (ka === 'retinoid' && kb === 'exfoliating-acid') || (ka === 'exfoliating-acid' && kb === 'retinoid');
}

/** Whether `entry` can join `chosen` without a clash or going over the tier 2 cap. */
export function canJoin(entry: Clashable, chosen: readonly Clashable[]): boolean {
  // The cap counts catalogue tier 2 entries and own steps that read as actives, together.
  const isActive = (e: Clashable): boolean => e.tier === 2 || (e.origin === 'mirror' && activeKind(e) !== null);
  if (isActive(entry) && chosen.filter(isActive).length >= MAX_TIER_2_ACTIVES) return false;
  return !chosen.some((c) => clashes(entry, c));
}
