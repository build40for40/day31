/**
 * Trusts nothing in the model's plan. The model may only choose catalogue
 * entries by id and write the "why"; every number, name, tier and concern on
 * the finished Plan comes from the catalogue, and the time and budget are
 * enforced here rather than hoped for.
 */
import type { Catalogue, CatalogueEntry, ConcernId } from '@day31/catalogue';
import type { Concern, DroppedStep, Plan, PlanConstraints, PlanFit, PlanStep } from '@day31/journey';
import { EMPTY_PLAN_CHECK_IN_DAYS, MAX_CHECK_IN_DAYS, MIN_CHECK_IN_DAYS, passGuardrails, periodFor, writeWhy } from '@day31/plan';

/** Most steps the model may propose. A plan longer than this is not a gentle one. */
export const MAX_STEPS = 12;
/** A why longer than this is replaced rather than shown. */
export const MAX_WHY_CHARS = 400;
export const MAX_NOTE_CHARS = 300;

export interface PlanRequest {
  concerns: Concern[];
  constraints: PlanConstraints;
}

export interface ValidatedPlan {
  plan: Plan;
  /** A short extra line from the model, after the guardrails. Optional. */
  note?: string;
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
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

interface Candidate {
  entry: CatalogueEntry;
  helped: ConcernId[];
  professional: boolean;
  impact: number;
  firstConcern: number;
  order: number;
  why: string | null;
}

/**
 * Turns the model's answer into a real Plan, or null when it is unusable (the
 * route then answers 503 and the app keeps the catalogue plan).
 *
 * Dropped quietly: ids that are not in the catalogue, duplicates, entries that
 * help none of the person's concerns. Rejected outright: an educationOnly or
 * tier 4 entry in the steps, which means the model ignored the ladder.
 */
export function validatePlanAnswer(
  raw: unknown,
  catalogue: Catalogue,
  input: PlanRequest,
  now: Date = new Date(),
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
  let order = 0;
  for (const item of answer.steps.slice(0, MAX_STEPS * 2)) {
    if (!item || typeof item !== 'object') continue;
    const { entryId, why } = item as { entryId?: unknown; why?: unknown };
    if (typeof entryId !== 'string') continue;
    const entry = byId.get(entryId.trim());
    if (!entry) continue;
    if (entry.educationOnly || entry.tier === 4) return null;
    if (!relevant.has(entry.id) || candidates.has(entry.id)) continue;
    candidates.set(entry.id, makeCandidate(entry, typeof why === 'string' ? why : null, order++));
    if (candidates.size >= MAX_STEPS) break;
  }

  function makeCandidate(entry: CatalogueEntry, why: string | null, position: number): Candidate {
    const helped = helpedBy(entry);
    return {
      entry,
      helped,
      professional: entry.tier === 3 && helped.some((id) => flagged.has(id)),
      impact: helped.reduce((n, id) => n + (concerns[concernIndex.get(id) ?? 0]?.confidence ?? 1), 0),
      firstConcern: Math.min(...helped.map((id) => concernIndex.get(id) ?? 0)),
      order: position,
      why,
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

  const all = [...candidates.values()];
  const unknownConcerns = concerns.filter((c) => !catalogue.entries.some((e) => e.concerns.includes(c.id))).map((c) => c.id);
  if (all.length === 0) return null;

  // 3. Enforce time and budget: keep the most valuable first (professional, gentlest, most helpful, cheapest).
  const ranked = [...all].sort(
    (a, b) =>
      Number(b.professional) - Number(a.professional) ||
      a.entry.tier - b.entry.tier ||
      b.impact - a.impact ||
      a.entry.costGBP - b.entry.costGBP ||
      a.entry.minutesPerDay - b.entry.minutesPerDay ||
      a.order - b.order,
  );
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

  // 4. Order: a professional pointer first, then gentlest rung, morning, any, evening, then the model's order.
  const ordered = [...kept].sort(
    (a, b) =>
      Number(b.professional) - Number(a.professional) ||
      a.entry.tier - b.entry.tier ||
      PERIOD_ORDER[periodFor(a.entry)] - PERIOD_ORDER[periodFor(b.entry)] ||
      a.order - b.order,
  );
  const steps: PlanStep[] = ordered.map((c) => ({
    entryId: c.entry.id,
    name: c.entry.name,
    tier: c.entry.tier,
    concerns: c.helped,
    period: periodFor(c.entry),
    minutesPerDay: c.entry.minutesPerDay,
    costGBP: c.entry.costGBP,
    why: safeWhy(c),
    safetyNotes: c.entry.safetyNotes,
  }));

  function safeWhy(c: Candidate): string {
    const text = c.why === null ? '' : oneLine(c.why);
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
  return note ? { plan, note } : { plan };
}
