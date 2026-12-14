/**
 * Trusts nothing in the model's plan. The model may only choose catalogue
 * entries by id and write the "why"; every number, name, tier and concern on
 * the finished Plan comes from the catalogue, and the time and budget are
 * enforced here rather than hoped for.
 */
import type { Catalogue, CatalogueEntry, ConcernId } from '@day31/catalogue';
import type { Concern, DroppedStep, Plan, PlanConstraints, PlanFit, PlanStep, RoutinePeriod } from '@day31/journey';
import { EMPTY_PLAN_CHECK_IN_DAYS, MAX_CHECK_IN_DAYS, MIN_CHECK_IN_DAYS, passGuardrails, periodFor, writeWhy } from '@day31/plan';

import { activeKind, canJoin } from './clash';
import { ownAsEntry, ownTier, readOwnSteps } from './own';

/** Most steps the model may propose. A plan longer than this is not a gentle one. */
export const MAX_STEPS = 12;
/** A why longer than this is replaced rather than shown. */
export const MAX_WHY_CHARS = 400;
export const MAX_NOTE_CHARS = 300;
/** A plan summary longer than this is dropped rather than shown. */
export const MAX_SUMMARY_CHARS = 500;
/** Longest piece of the person's own words passed on to the planner. */
export const MAX_WORDS_CHARS = 500;
/** Longest mapper reflection passed on to the planner. */
export const MAX_REFLECTION_CHARS = 320;

export interface PlanRequest {
  concerns: Concern[];
  constraints: PlanConstraints;
  /** The person's own words, cleaned and capped. Data only. */
  words?: string;
  /** Concern ids ranked by what matters most to them, known ids only. The concerns are already in this order. */
  priorities?: string[];
  /** The mapper's kind line about what it heard. Data only. */
  reflection?: string;
}

export interface ValidatedPlan {
  plan: Plan;
  /** A short extra line from the model, after the guardrails. Optional. */
  note?: string;
  /** Two or three kind sentences on the approach and what to expect, after the guardrails. Optional. */
  summary?: string;
}

const PERIOD_ORDER = { morning: 0, any: 1, evening: 2 } as const;
const toPence = (gbp: number): number => Math.round(gbp * 100);

/** Entries that help at least one of the concerns, in catalogue order. */
export function relevantEntries(catalogue: Catalogue, concerns: readonly Pick<Concern, 'id'>[]): CatalogueEntry[] {
  const ids = new Set(concerns.map((c) => c.id));
  return catalogue.entries.filter((e) => e.concerns.some((id) => ids.has(id)));
}

function parse(raw: unknown): Record<string, unknown> | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      // Tolerate a code fence or a line of chatter around the object.
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start === -1 || end <= start) return null;
      try {
        value = JSON.parse(raw.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

interface Candidate {
  entry: CatalogueEntry & { origin?: 'catalogue' | 'mirror' };
  helped: ConcernId[];
  professional: boolean;
  impact: number;
  firstConcern: number;
  order: number;
  why: string | null;
  /** The model's suggestion, only ever used when allowedPeriods includes it. */
  suggestedPeriod: unknown;
}

/**
 * The periods a step may be placed in. The catalogue rule (periodFor) is authoritative: an entry it puts
 * in the morning (sunscreen) or evening (retinoid, sleep) stays there, and anything that is not a daily
 * habit stays "any". Only an entry the rule leaves as "any" may be moved by the model, to morning or evening.
 */
export function allowedPeriods(entry: CatalogueEntry): RoutinePeriod[] {
  const base = periodFor(entry);
  if (base !== 'any' || entry.tier >= 3 || entry.minutesPerDay === 0) return [base];
  return ['any', 'morning', 'evening'];
}

/**
 * Turns the model's answer into a real Plan, or null when it is unusable (the
 * route then answers 503 and the app keeps the catalogue plan).
 *
 * Dropped quietly, never rejecting the whole answer: ids that are not in the
 * catalogue, duplicates, entries that help none of the person's concerns, an
 * educationOnly or tier 4 entry in the steps (moved to learnMore when relevant),
 * and the lower value step of any clashing actives (see clash.ts).
 */
export function validatePlanAnswer(
  raw: unknown,
  catalogue: Catalogue,
  input: PlanRequest,
  now: Date = new Date(),
  options: { fillSpare?: boolean } = {},
): ValidatedPlan | null {
  const answer = parse(raw);
  if (!answer || !Array.isArray(answer.steps)) return null;

  const seen = new Set<ConcernId>();
  const concerns = input.concerns.filter((c) => !seen.has(c.id) && seen.add(c.id));
  const concernIndex = new Map(concerns.map((c, i) => [c.id, i] as const));
  const flagged = new Set(concerns.filter((c) => c.seeAProfessional).map((c) => c.id));
  const maxMinutes = Math.max(0, input.constraints.minutesPerDay);
  const maxPence = toPence(Math.max(0, input.constraints.budgetGBP));

  const byId = new Map(catalogue.entries.map((e) => [e.id, e] as const));
  const relevant = new Set(relevantEntries(catalogue, concerns).map((e) => e.id));
  const helpedBy = (e: CatalogueEntry): ConcernId[] => concerns.filter((c) => e.concerns.includes(c.id)).map((c) => c.id);

  // 1. Read the steps: catalogue ids only.
  const candidates = new Map<string, Candidate>();
  const misplacedEducation = new Set<string>();
  let order = 0;
  for (const item of answer.steps.slice(0, MAX_STEPS * 2)) {
    if (!item || typeof item !== 'object') continue;
    const { entryId, why, period } = item as { entryId?: unknown; why?: unknown; period?: unknown };
    if (typeof entryId !== 'string') continue;
    const entry = byId.get(entryId.trim());
    if (!entry) continue;
    if (entry.educationOnly || entry.tier === 4) {
      // Never a step, but still worth reading about.
      misplacedEducation.add(entry.id);
      continue;
    }
    if (!relevant.has(entry.id) || candidates.has(entry.id)) continue;
    candidates.set(entry.id, makeCandidate(entry, typeof why === 'string' ? why : null, order++, period));
    if (candidates.size >= MAX_STEPS) break;
  }

  // 1b. The mirror's own steps, beside the catalogue ones. Same ranking, time, budget and clash rules below.
  const catalogueNames = catalogue.entries.map((e) => e.name);
  for (const own of readOwnSteps(answer.ownSteps, concerns, catalogueNames)) {
    if (candidates.size >= MAX_STEPS) break;
    const entry = ownAsEntry(own, ownTier(own.kind));
    const c = makeCandidate(entry, own.why, order++, own.period);
    c.helped = own.concerns;
    c.impact = own.concerns.reduce((n, id) => n + (concerns[concernIndex.get(id) ?? 0]?.confidence ?? 1), 0);
    c.firstConcern = Math.min(...own.concerns.map((id) => concernIndex.get(id) ?? 0));
    candidates.set(entry.id, c);
  }

  function makeCandidate(entry: CatalogueEntry & { origin?: 'catalogue' | 'mirror' }, why: string | null, position: number, suggestedPeriod?: unknown): Candidate {
    const helped = helpedBy(entry);
    return {
      entry,
      helped,
      professional: entry.tier === 3 && helped.some((id) => flagged.has(id)),
      impact: helped.reduce((n, id) => n + (concerns[concernIndex.get(id) ?? 0]?.confidence ?? 1), 0),
      firstConcern: Math.min(...helped.map((id) => concernIndex.get(id) ?? 0)),
      order: position,
      why,
      suggestedPeriod,
    };
  }

  // 2. A flagged concern always gets a professional rung, even if the model forgot it.
  for (const id of flagged) {
    const covered = [...candidates.values()].some((c) => c.professional && c.helped.includes(id));
    if (covered) continue;
    const pro = catalogue.entries
      .filter((e) => e.tier === 3 && !e.educationOnly && e.concerns.includes(id))
      .sort((a, b) => a.costGBP - b.costGBP || a.minutesPerDay - b.minutesPerDay || a.id.localeCompare(b.id))[0];
    if (pro && !candidates.has(pro.id)) candidates.set(pro.id, makeCandidate(pro, null, order++));
  }

  const valueOrder = (a: Candidate, b: Candidate): number =>
    Number(b.professional) - Number(a.professional) ||
    a.entry.tier - b.entry.tier ||
    Number(a.entry.origin === 'mirror') - Number(b.entry.origin === 'mirror') ||
    b.impact - a.impact ||
    a.firstConcern - b.firstConcern ||
    a.entry.costGBP - b.entry.costGBP ||
    a.entry.minutesPerDay - b.entry.minutesPerDay ||
    a.order - b.order;

  // 2b. Clash backstop: keep the most valuable first, and drop any active that clashes with one already kept
  // (two exfoliating acids, a retinoid with an acid) or that would take the plan past two tier 2 actives.
  const accepted: Candidate[] = [];
  for (const c of [...candidates.values()].sort(valueOrder)) {
    if (canJoin(c.entry, accepted.map((a) => a.entry))) accepted.push(c);
    else candidates.delete(c.entry.id);
  }

  const all = [...candidates.values()];
  const unknownConcerns = concerns.filter((c) => !catalogue.entries.some((e) => e.concerns.includes(c.id))).map((c) => c.id);
  if (all.length === 0) return null;

  // 3. Enforce time and budget: keep the most valuable first (professional, gentlest, most helpful, cheapest).
  const ranked = [...all].sort(valueOrder);
  let minutesLeft = maxMinutes;
  let penceLeft = maxPence;
  const kept: Candidate[] = [];
  const dropped: DroppedStep[] = [];
  for (const c of ranked) {
    const overMinutes = c.entry.minutesPerDay > minutesLeft;
    const overBudget = toPence(c.entry.costGBP) > penceLeft;
    if (overMinutes || overBudget) {
      dropped.push({
        entryId: c.entry.id,
        name: c.entry.name,
        tier: c.entry.tier,
        concerns: c.helped,
        minutesPerDay: c.entry.minutesPerDay,
        costGBP: c.entry.costGBP,
        reason: overMinutes ? 'minutes' : 'budget',
      });
      continue;
    }
    kept.push(c);
    minutesLeft -= c.entry.minutesPerDay;
    penceLeft -= toPence(c.entry.costGBP);
  }
  if (kept.length === 0) return null;

  // 3b. Raising a slider must never leave the plan the same. If the model left time and budget unused, the
  // next best catalogue steps (tier 0 to 2, never education only) fill it, so a bigger budget only ever adds steps.
  const haveIds = new Set(all.map((c) => c.entry.id));
  const extras = (options.fillSpare ? catalogue.entries : [])
    .filter((e) => relevant.has(e.id) && !haveIds.has(e.id) && !e.educationOnly && e.tier <= 2)
    .map((e) => makeCandidate(e, null, order++))
    .sort(
      (a, b) =>
        a.entry.tier - b.entry.tier ||
        b.impact - a.impact ||
        a.entry.costGBP - b.entry.costGBP ||
        a.entry.minutesPerDay - b.entry.minutesPerDay ||
        a.entry.id.localeCompare(b.entry.id),
    );
  for (const c of extras) {
    if (kept.length >= MAX_STEPS) break;
    if (c.entry.minutesPerDay > minutesLeft || toPence(c.entry.costGBP) > penceLeft) continue;
    if (!canJoin(c.entry, kept.map((k) => k.entry))) continue;
    kept.push(c);
    minutesLeft -= c.entry.minutesPerDay;
    penceLeft -= toPence(c.entry.costGBP);
  }

  // 4. Order: a professional pointer first, then gentlest rung, morning, any, evening, then the model's order.
  const periodOf = (c: Candidate): RoutinePeriod => {
    if (c.entry.origin === 'mirror') {
      // Own steps keep their suggested period, except sunscreen (morning) and acids or retinoids (evening).
      if (/\b(sunscreen|spf)\b/i.test(c.entry.name)) return 'morning';
      const kind = activeKind(c.entry);
      if (kind === 'retinoid' || kind === 'exfoliating-acid') return 'evening';
      const wanted = c.suggestedPeriod;
      return wanted === 'morning' || wanted === 'evening' ? wanted : 'any';
    }
    const allowed = allowedPeriods(c.entry);
    const wanted = c.suggestedPeriod;
    return typeof wanted === 'string' && (allowed as string[]).includes(wanted) ? (wanted as RoutinePeriod) : periodFor(c.entry);
  };
  const ordered = [...kept].sort(
    (a, b) =>
      Number(b.professional) - Number(a.professional) ||
      a.entry.tier - b.entry.tier ||
      PERIOD_ORDER[periodOf(a)] - PERIOD_ORDER[periodOf(b)] ||
      a.firstConcern - b.firstConcern ||
      a.order - b.order,
  );
  const steps: PlanStep[] = ordered.map((c) => ({
    entryId: c.entry.id,
    name: c.entry.name,
    tier: c.entry.tier,
    concerns: c.helped,
    period: periodOf(c),
    minutesPerDay: c.entry.minutesPerDay,
    costGBP: c.entry.costGBP,
    why: safeWhy(c),
    safetyNotes: c.entry.safetyNotes,
    ...(c.entry.origin === 'mirror' ? { origin: 'mirror' as const } : {}),
  }));

  function safeWhy(c: Candidate): string {
    const text = c.why === null ? '' : oneLine(c.why);
    if (c.entry.origin === 'mirror') return text; // already checked strictly in own.ts
    if (text && text.length <= MAX_WHY_CHARS) {
      const fixed = passGuardrails(text);
      if (fixed) return fixed;
    }
    return writeWhy(c.entry, c.helped, c.professional);
  }

  // 5. Learn more: education only entries the model named that help these concerns. Never to-dos.
  const learnMore: string[] = [];
  if (Array.isArray(answer.learnMore)) {
    const named = new Set<string>();
    for (const item of answer.learnMore) {
      const id = item && typeof item === 'object' ? (item as { entryId?: unknown }).entryId : undefined;
      if (typeof id === 'string') named.add(id.trim());
    }
    for (const e of catalogue.entries) if (named.has(e.id) && e.educationOnly && relevant.has(e.id)) learnMore.push(e.id);
  }
  for (const id of misplacedEducation) if (!learnMore.includes(id)) learnMore.push(id);

  // 6. Every number is recomputed from the catalogue.
  const totalMinutesPerDay = ordered.reduce((n, c) => n + c.entry.minutesPerDay, 0);
  const totalCostGBP = ordered.reduce((n, c) => n + toPence(c.entry.costGBP), 0) / 100;
  const slowest = Math.max(0, ...ordered.map((c) => c.entry.daysToChange));
  const asked = typeof answer.checkInAfterDays === 'number' && Number.isFinite(answer.checkInAfterDays) ? Math.round(answer.checkInAfterDays) : 0;
  const clampDays = (n: number) => Math.min(MAX_CHECK_IN_DAYS, Math.max(MIN_CHECK_IN_DAYS, n));
  // Never sooner than the slowest step needs, never outside 7 to 42 days.
  const checkInAfterDays = ordered.length === 0 ? EMPTY_PLAN_CHECK_IN_DAYS : clampDays(Math.max(asked, slowest));

  const impactOf = (list: Candidate[]) => list.reduce((n, c) => n + c.helped.length, 0);
  const coveredIds = new Set(kept.flatMap((c) => c.helped));
  const fit: PlanFit = {
    fitsEverything: dropped.length === 0 && unknownConcerns.length === 0,
    wantedMinutesPerDay: all.reduce((n, c) => n + c.entry.minutesPerDay, 0),
    wantedCostGBP: all.reduce((n, c) => n + toPence(c.entry.costGBP), 0) / 100,
    keptShare: impactOf(all) === 0 ? 1 : impactOf(kept) / impactOf(all),
    dropped,
    uncoveredConcerns: concerns.filter((c) => !coveredIds.has(c.id)).map((c) => c.id),
    unknownConcerns,
  };

  const plan: Plan = {
    createdAt: now.toISOString(),
    concerns: input.concerns,
    constraints: { ...input.constraints },
    steps,
    learnMore,
    totalMinutesPerDay,
    totalCostGBP,
    checkInAfterDays,
    leadsWithProfessional: flagged.size > 0,
    fit,
  };

  const noteText = typeof answer.note === 'string' ? oneLine(answer.note) : '';
  const note = noteText && noteText.length <= MAX_NOTE_CHARS ? (passGuardrails(noteText) ?? undefined) : undefined;
  const summaryText = typeof answer.summary === 'string' ? oneLine(answer.summary) : '';
  const summary = summaryText && summaryText.length <= MAX_SUMMARY_CHARS ? (passGuardrails(summaryText) ?? undefined) : undefined;
  return { plan, ...(note ? { note } : {}), ...(summary ? { summary } : {}) };
}
