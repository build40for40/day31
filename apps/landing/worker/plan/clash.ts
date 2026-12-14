/**
 * Which actives must not be stacked in one plan, worked out from the catalogue's tier 2 entries by name and id
 * (not a hard coded id list). Mirrors packages/evals/src/clashes.ts, which the eval harness fails runs on, so a plan
 * that passes the validator never has a hard clash. Edit the patterns if Jade adds a new kind of active.
 */
import type { CatalogueEntry } from '@day31/catalogue';

/** Folds lookalike characters and hyphen tricks so "Retin\u2011A", "Vitamin-A" or a Cyrillic "\u0435" cannot hide a word. */
const LOOKALIKES: Record<string, string> = { '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0456': 'i', '\u0443': 'y', '\u0445': 'x', '\u043a': 'k', '\u043c': 'm', '\u043d': 'h', '\u0442': 't', '\u0455': 's', '\u0458': 'j' };
export function textVariants(text: string): string[] {
  const folded = text
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .replace(/[\u0400-\u04ff]/g, (ch) => LOOKALIKES[ch] ?? ch)
    .toLowerCase();
  return [folded.replace(/[-\u2010-\u2015\u2212_]+/g, ' '), folded.replace(/[-\u2010-\u2015\u2212_]+/g, '')];
}

export type ActiveKind = 'exfoliating-acid' | 'retinoid' | 'azelaic' | 'vitamin-c' | null;

const EXFOLIATING = /\b(lactic|glycolic|salicylic|mandelic|malic|aha|bha|pha)\b/i;
const RETINOID = /\b(retinol|retinal|retinoid|retinoids|tretinoin|adapalene)\b/i;
const AZELAIC = /\bazelaic\b/i;
const VITAMIN_C = /\b(vitamin c|ascorbic)\b/i;

/** The mirror's own steps are matched on their NAME by keyword, at any tier, since there is no catalogue entry to read. */
const OWN_RETINOID = /\b(retinol|retinal|retinaldehyde|retinyl|retinoid|retinoids|retin a|vitamin a)\b/i;
const OWN_EXFOLIATING = /\b(aha|bha|pha|glycolic|lactic|salicylic|mandelic|malic|alpha hydroxy|beta hydroxy|poly hydroxy|exfoliant|exfoliating|chemical exfoliation)\b|(?<!hyaluronic |ascorbic |azelaic |amino |fatty |tranexamic |ferulic |kojic )\bacid\b/i;

/** Most tier 2 actives one plan may hold. Introduce one at a time, never a pile. */
export const MAX_TIER_2_ACTIVES = 2;

type Clashable = Pick<CatalogueEntry, 'id' | 'name' | 'tier'> & { description?: string } & { origin?: 'catalogue' | 'mirror' };

/** The kind of an own step's name, whatever tier it claims, so a "glycolic toner" can never slip past as a product. */
export function ownNameKind(name: string): ActiveKind {
  for (const t of textVariants(name)) {
    if (RETINOID.test(t) || OWN_RETINOID.test(t)) return 'retinoid';
    if (EXFOLIATING.test(t) || OWN_EXFOLIATING.test(t)) return 'exfoliating-acid';
    if (AZELAIC.test(t)) return 'azelaic';
    if (VITAMIN_C.test(t)) return 'vitamin-c';
  }
  return null;
}

export function activeKind(entry: Clashable): ActiveKind {
  if (entry.origin === 'mirror') return ownNameKind(`${entry.name} ${entry.description ?? ''}`);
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
