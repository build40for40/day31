/**
 * The mirror's steps: since Samira's call on 14 Dec, Claude authors EVERY step of the plan (a habit, a generic
 * product type or a mild active), labelled `origin: 'mirror'`. Nothing here is trusted: names, words, numbers and
 * the safety note are all checked, and the hard NEVER list below is also in the prompt (see planSystemPrompt).
 * These rails are not Jade's logic and stay on whatever builds the plan. Jade should review the lists.
 */
import type { CatalogueEntry, ConcernId } from '@day31/catalogue';
import type { Concern, RoutinePeriod } from '@day31/journey';
import { NOT_MEDICAL_ADVICE_NOTE, checkGuardrails } from '@day31/voice';

import { ownNameKind, textVariants } from './clash';

export const MAX_OWN_STEPS = 8;
export const MAX_OWN_NAME_CHARS = 60;
export const MAX_OWN_WHY_CHARS = 240;
export const MAX_OWN_SAFETY_CHARS = 240;
export const MAX_OWN_MINUTES = 30;
export const MAX_OWN_COST_GBP = 150;
export const OWN_ID_PREFIX = 'mirror-';

export type OwnKind = 'habit' | 'product' | 'active';
const KINDS: readonly OwnKind[] = ['habit', 'product', 'active'];
const PERIODS: readonly RoutinePeriod[] = ['morning', 'evening', 'any'];

/** Prescription only medicines. Never a step, however it is worded. */
export const BANNED_MEDICINES: readonly RegExp[] = [
  /\b(tretinoin|isotretinoin|accutane|roaccutane|retin[- ]a|tazarotene|trifarotene|acitretin)\b/i,
  /\b(antibiotics?|doxycycline|lymecycline|minocycline|clindamycin|erythromycin|tetracycline|azithromycin)\b/i,
  /\b(steroids?|corticosteroids?|hydrocortisone|clobetasol|betamethasone|prednisolone)\b/i,
  /\b(hydroquinone|spironolactone|finasteride|minoxidil|methotrexate|ivermectin|benzoyl peroxide prescription)\b/i,
  /\bprescription\b/i,
  /\b(prescribed|prescribe)\b/i,
];

/** Procedures, injectables and clinic treatments. Never a step. */
export const BANNED_PROCEDURES: readonly RegExp[] = [
  /\b(botox|botulinum|toxin|fillers?|dermal fillers?|injectables?|injections?|inject)\b/i,
  /\b(lasers?|ipl|intense pulsed light|radiofrequency|rf microneedling|hifu|ultherapy|thermage)\b/i,
  /\b(micro[- ]?needling|derma[- ]?roller|dermaplaning|derma[- ]?pen|needling)\b/i,
  /\b(chemical peels?|clinic peels?|peels? at a clinic|tca peel|vampire facial|prp|mesotherapy|sclerotherapy|cryotherapy|cryolipolysis)\b/i,
  /\b(thread lifts?|facelift|face lift|blepharoplasty|surgery|surgical|cosmetic procedure|aesthetic clinic|polynucleotides?|profhilo)\b/i,
  /\b(laser|ablative)\b/i,
  /\b(peel|peels|peeling|micro ?needle|micro ?needles|microneedling|dermastamp|derma stamp|stamp roller|at the clinic|in a clinic|clinic treatment)\b/i,
];

/** Named brands, and any wording that points at one. A generic product type is the most a step may say. */
export const BANNED_BRANDS: readonly RegExp[] = [
  /\b(la roche[- ]posay|cerave|the ordinary|paula'?s choice|neutrogena|cetaphil|olay|garnier|nivea|vichy|bioderma|avene|eucerin|clinique|estee lauder|lancome|dermalogica|skinceuticals|drunk elephant|glow recipe|sunday riley|tatcha|kiehl'?s|aveeno|superdrug|elemis|medik8|murad|obagi|first aid beauty|youth to the people|byoma|inkey list|good molecules|geek and gorgeous|beauty of joseon|cosrx|laneige|innisfree|sk-?ii|la mer|chanel|dior|shiseido|e\.l\.f|elf cosmetics|fenty|rare beauty|glossier|charlotte tilbury|dr\.? jart|differin|effaclar|retin[- ]?a|nuxe|embryolisse|clarins|clarisonic|foreo|nuface|dyson|tria laser)\b/i,
  /\bbrand(ed)?\b|[™®©]/i,
];

/** Wording that claims a cure, diagnoses, or leans on fear or comparison, beyond what checkGuardrails already holds. */
export const BANNED_CLAIMS: readonly RegExp[] = [
  /\b(cures?|cured|heals? your|eliminates?|eradicates?|permanently (removes?|fix(es)?)|guaranteed|miracle)\b/i,
  /\b(look(s|ing)? old|better than (what )?(other|most) (women|people|girls)|(do not|don'?t) ignore this|could be serious|act now|before it'?s too late)\b/i,
  /\b(you probably have|you may have|diagnos(e|is|ed)|symptoms? of)\b/i,
  /\b(eczema|rosacea|psoriasis|dermatitis|melasma)\b.*\b(treat|cure|clear)/i,
];

const BANNED_ALL: readonly RegExp[] = [...BANNED_MEDICINES, ...BANNED_PROCEDURES, ...BANNED_BRANDS, ...BANNED_CLAIMS];

/** True when the text names a prescription medicine, a procedure, a brand or a claim. */
export function mentionsBanned(text: string): boolean {
  return textVariants(text).some((variant) => BANNED_ALL.some((pattern) => pattern.test(variant)));
}

export interface OwnStep {
  id: string;
  name: string;
  why: string;
  kind: OwnKind;
  minutesPerDay: number;
  costGBP: number;
  period: RoutinePeriod;
  safetyNote: string;
  /** Concerns it most plausibly serves. */
  concerns: ConcernId[];
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
const normaliseName = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '');
const clampNumber = (value: unknown, min: number, max: number): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
};

/** Concerns whose id or label shares a word with the step's text, or all of them when unsure. */
function concernsFor(text: string, concerns: readonly Concern[]): ConcernId[] {
  const words = new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const hits = concerns.filter((c) => `${c.id.replace(/-/g, ' ')} ${c.label}`.toLowerCase().match(/[a-z]{4,}/g)?.some((w) => words.has(w)));
  return (hits.length > 0 ? hits : concerns).map((c) => c.id);
}

/**
 * Reads the model's `ownSteps`. Drops, never repairs: banned wording, a why that fails the voice rules, an
 * active with no safety note, a duplicate of a catalogue step or of another own step. Numbers are clamped.
 */
export function readOwnSteps(raw: unknown, concerns: readonly Concern[], catalogueNames: readonly string[]): OwnStep[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set(catalogueNames.map(normaliseName));
  const out: OwnStep[] = [];
  for (const item of raw) {
    if (out.length >= MAX_OWN_STEPS) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.name !== 'string' || typeof r.why !== 'string' || typeof r.kind !== 'string') continue;
    if (!(KINDS as readonly string[]).includes(r.kind)) continue;
    let kind = r.kind as OwnKind;
    const name = oneLine(r.name).slice(0, MAX_OWN_NAME_CHARS).trim();
    const why = oneLine(r.why).slice(0, MAX_OWN_WHY_CHARS).trim();
    // A name that reads as an acid or a retinoid is an active, whatever the model called it.
    // Whatever it is called, a step whose name or why reads as an acid, a retinoid, azelaic or vitamin C is an active.
    if (ownNameKind(`${name} ${why}`) !== null) kind = 'active';
    const slug = slugOf(name);
    if (!name || !why || !slug) continue;
    const key = normaliseName(name);
    if (!key || taken.has(key)) continue;
    if (mentionsBanned(name) || mentionsBanned(why)) continue;
    if (!checkGuardrails(name).ok || !checkGuardrails(why).ok) continue;
    const minutes = clampNumber(r.minutesPerDay, 0, MAX_OWN_MINUTES);
    const cost = clampNumber(r.costGBP, 0, MAX_OWN_COST_GBP);
    if (minutes === null || cost === null) continue;
    let safetyNote = '';
    if (kind === 'active') {
      const given = typeof r.safetyNote === 'string' ? oneLine(r.safetyNote).slice(0, MAX_OWN_SAFETY_CHARS).trim() : '';
      if (!given || mentionsBanned(given) || !checkGuardrails(given).ok) continue;
      safetyNote = given.includes(NOT_MEDICAL_ADVICE_NOTE) ? given : `${given} ${NOT_MEDICAL_ADVICE_NOTE}`;
    }
    const period = (PERIODS as readonly string[]).includes(r.period as string) ? (r.period as RoutinePeriod) : 'any';
    taken.add(key);
    out.push({
      id: `${OWN_ID_PREFIX}${slug}`,
      name,
      why,
      kind,
      minutesPerDay: Math.round(minutes),
      costGBP: Math.round(cost * 100) / 100,
      period,
      safetyNote,
      concerns: concernsFor(`${name} ${why}`, concerns),
    });
  }
  // Two names can share a slug; the id must be unique.
  const ids = new Set<string>();
  return out.filter((s) => !ids.has(s.id) && ids.add(s.id));
}

/** The catalogue shaped entry the validator ranks and enforces, so own steps use the very same code path. */
export function ownAsEntry(step: OwnStep, tier: 0 | 1 | 2): CatalogueEntry & { origin: 'mirror' } {
  return {
    id: step.id,
    name: step.name,
    tier,
    concerns: step.concerns,
    minutesPerDay: step.minutesPerDay,
    costGBP: step.costGBP,
    daysToChange: tier === 2 ? 28 : tier === 1 ? 14 : 7,
    safetyNotes: step.safetyNote,
    description: step.why,
    educationOnly: false,
    origin: 'mirror',
  };
}

export const ownTier = (kind: OwnKind): 0 | 1 | 2 => (kind === 'habit' ? 0 : kind === 'product' ? 1 : 2);

export const isOwnId = (id: string): boolean => id.startsWith(OWN_ID_PREFIX);
