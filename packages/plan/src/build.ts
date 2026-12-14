import type { Catalogue, CatalogueEntry, ConcernId, Tier } from "@day31/catalogue";
import {
  DEFAULT_CONSTRAINTS,
  type DroppedStep,
  type Plan,
  type PlanConstraints,
  type PlanFit,
  type PlanInput,
  type PlanStep,
  type RoutinePeriod,
} from "@day31/journey";
import { periodFor } from "./period.ts";
import { writeWhy } from "./why.ts";

/** The check-in is never sooner than this many days... */
export const MIN_CHECK_IN_DAYS = 7;
/** ...and never later than this many days (six weeks), however slow the slowest step is. */
export const MAX_CHECK_IN_DAYS = 42;
/** Used when the plan has no steps at all. */
export const EMPTY_PLAN_CHECK_IN_DAYS = 14;

/** The highest rung the builder will climb to. Tier 4 is education only. */
const TOP_RUNG: Tier = 3;

const PERIOD_ORDER: Record<RoutinePeriod, number> = { morning: 0, any: 1, evening: 2 };

interface Candidate {
  entry: CatalogueEntry;
  /** Input concerns this entry helps, in input order. */
  concerns: ConcernId[];
  /** Wanted because a concern looks medical. Ranked first and never skipped silently. */
  professional: boolean;
  /** Sum of the confidence of the concerns it helps. The "impact" in the ranking. */
  impact: number;
  firstConcern: number;
}

const cleanNumber = (n: number, fallback: number): number =>
  Number.isFinite(n) ? Math.max(0, n) : fallback;
const toPence = (gbp: number): number => Math.round(gbp * 100);

/**
 * Build a plan from the person's concerns, their time and budget, and the
 * ladder catalogue. Pure and deterministic: the same input always gives the
 * same plan (pass `now` to pin createdAt). See README.md for the rules in
 * plain words.
 */
export function buildPlan(input: PlanInput, catalogue: Catalogue, now: Date = new Date()): Plan {
  const constraints: PlanConstraints = { ...input.constraints };
  const maxMinutes = cleanNumber(constraints.minutesPerDay, DEFAULT_CONSTRAINTS.minutesPerDay);
  const maxPence = toPence(cleanNumber(constraints.budgetGBP, DEFAULT_CONSTRAINTS.budgetGBP));

  // De-duplicate concerns by id, keeping the first.
  const seenConcern = new Set<ConcernId>();
  const concerns = input.concerns.filter((c) => !seenConcern.has(c.id) && seenConcern.add(c.id));
  const concernIndex = new Map(concerns.map((c, i) => [c.id, i] as const));

  const fitsAlone = (e: CatalogueEntry) => e.minutesPerDay <= maxMinutes && toPence(e.costGBP) <= maxPence;
  const skipped = new Map<string, CatalogueEntry>();
  const chosen = new Map<string, { entry: CatalogueEntry; professional: boolean }>();
  const learnMore = new Set<string>();
  const unknownConcerns: ConcernId[] = [];

  // 1. Climb the ladder, one concern at a time, one rung at a time.
  for (const concern of concerns) {
    const all = catalogue.entries.filter((e) => e.concerns.includes(concern.id));
    if (all.length === 0) {
      unknownConcerns.push(concern.id);
      continue;
    }
    for (const e of all) if (e.educationOnly || e.tier === 4) learnMore.add(e.id);
    const usable = all.filter((e) => !e.educationOnly && e.tier <= TOP_RUNG);

    const wanted = input.startTiers?.[concern.id];
    const start = (typeof wanted === "number" && wanted >= 0 ? Math.min(Math.floor(wanted), TOP_RUNG) : 0) as Tier;
    for (let tier = start; tier <= TOP_RUNG; tier += 1) {
      const rung = usable.filter((e) => e.tier === tier);
      if (rung.some(fitsAlone)) {
        for (const e of rung) chosen.set(e.id, { entry: e, professional: chosen.get(e.id)?.professional ?? false });
        // Habits alone are a thin plan, so when tier 0 was usable also offer the one cheapest everyday
        // product (tier 1) that fits. It ranks after the habits, so tight sliders drop it first.
        if (tier === 0) {
          const product = usable
            .filter((e) => e.tier === 1 && fitsAlone(e))
            .sort((a, b) => a.costGBP - b.costGBP || a.minutesPerDay - b.minutesPerDay || a.id.localeCompare(b.id))[0];
          if (product) chosen.set(product.id, { entry: product, professional: chosen.get(product.id)?.professional ?? false });
        }
        break;
      }
      // Nothing on this rung can be used. Remember it for the dropped list, then climb.
      for (const e of rung) skipped.set(e.id, e);
    }

    // Anything that looks medical also gets the professional rung, even if it can't be afforded,
    // so the plan can say so out loud instead of quietly leaving it out.
    if (concern.seeAProfessional) {
      for (const e of usable.filter((x) => x.tier === TOP_RUNG)) {
        chosen.set(e.id, { entry: e, professional: true });
        skipped.delete(e.id);
      }
    }
  }

  // 2. Merge: one candidate per entry, helping every input concern it lists.
  const candidates: Candidate[] = [...chosen.values()].map(({ entry, professional }) => {
    const helped = concerns.filter((c) => entry.concerns.includes(c.id));
    return {
      entry,
      professional,
      concerns: helped.map((c) => c.id),
      impact: helped.reduce((sum, c) => sum + (Number.isFinite(c.confidence) ? c.confidence : 1), 0),
      firstConcern: Math.min(...helped.map((c) => concernIndex.get(c.id) ?? 0)),
    };
  });

  // 3. Fit to the sliders: gentlest, then highest impact, then cheapest, then quickest.
  const ranked = [...candidates].sort(
    (a, b) =>
      Number(b.professional) - Number(a.professional) ||
      a.entry.tier - b.entry.tier ||
      b.impact - a.impact ||
      a.entry.costGBP - b.entry.costGBP ||
      a.entry.minutesPerDay - b.entry.minutesPerDay ||
      a.entry.id.localeCompare(b.entry.id),
  );
  let minutesLeft = maxMinutes;
  let penceLeft = maxPence;
  const kept: Candidate[] = [];
  const dropped: DroppedStep[] = [];
  const drop = (e: CatalogueEntry, helped: ConcernId[], reason: DroppedStep["reason"]) =>
    dropped.push({
      entryId: e.id,
      name: e.name,
      tier: e.tier,
      concerns: helped,
      minutesPerDay: e.minutesPerDay,
      costGBP: e.costGBP,
      reason,
    });
  for (const c of ranked) {
    const overMinutes = c.entry.minutesPerDay > minutesLeft;
    const overBudget = toPence(c.entry.costGBP) > penceLeft;
    if (overMinutes || overBudget) {
      drop(c.entry, c.concerns, overMinutes ? "minutes" : "budget");
      continue;
    }
    kept.push(c);
    minutesLeft -= c.entry.minutesPerDay;
    penceLeft -= toPence(c.entry.costGBP);
  }
  // 3b. Use what the sliders give. Spare time and budget go on the next best steps for the same
  // concerns (up to tier 2, never education only, never tier 3 unless a concern is flagged): gentlest
  // first, then the most concerns helped, then cheapest. So raising a slider can only add steps.
  const have = new Set(kept.map((c) => c.entry.id));
  const extras = new Map<string, Candidate>();
  for (const e of input.useSpare ? catalogue.entries : []) {
    if (have.has(e.id) || e.educationOnly || e.tier > 2) continue;
    const helped = concerns.filter((c) => e.concerns.includes(c.id));
    if (helped.length === 0) continue;
    // Never go below where a rebuild says to start.
    if (helped.every((c) => (input.startTiers?.[c.id] ?? 0) > e.tier)) continue;
    extras.set(e.id, {
      entry: e,
      professional: false,
      concerns: helped.map((c) => c.id),
      impact: helped.reduce((sum, c) => sum + (Number.isFinite(c.confidence) ? c.confidence : 1), 0),
      firstConcern: Math.min(...helped.map((c) => concernIndex.get(c.id) ?? 0)),
    });
  }
  const extraRanked = [...extras.values()].sort(
    (a, b) =>
      a.entry.tier - b.entry.tier ||
      b.impact - a.impact ||
      a.entry.costGBP - b.entry.costGBP ||
      a.entry.minutesPerDay - b.entry.minutesPerDay ||
      a.entry.id.localeCompare(b.entry.id),
  );
  for (const c of extraRanked) {
    if (c.entry.minutesPerDay > minutesLeft || toPence(c.entry.costGBP) > penceLeft) continue;
    kept.push(c);
    candidates.push(c);
    minutesLeft -= c.entry.minutesPerDay;
    penceLeft -= toPence(c.entry.costGBP);
  }
  for (const e of skipped.values()) {
    if (chosen.has(e.id)) continue;
    drop(e, concerns.filter((c) => e.concerns.includes(c.id)).map((c) => c.id), e.minutesPerDay > maxMinutes ? "minutes" : "budget");
  }

  // 4. Order: gentlest rung first, then morning, any, evening, then the order concerns were given.
  const ordered = [...kept].sort(
    (a, b) =>
      a.entry.tier - b.entry.tier ||
      PERIOD_ORDER[periodFor(a.entry)] - PERIOD_ORDER[periodFor(b.entry)] ||
      a.firstConcern - b.firstConcern ||
      a.entry.id.localeCompare(b.entry.id),
  );
  const professionalConcerns = new Set(concerns.filter((c) => c.seeAProfessional).map((c) => c.id));
  const steps: PlanStep[] = ordered.map(({ entry, concerns: helped }) => ({
    entryId: entry.id,
    name: entry.name,
    tier: entry.tier,
    concerns: helped,
    period: periodFor(entry),
    minutesPerDay: entry.minutesPerDay,
    costGBP: entry.costGBP,
    why: writeWhy(entry, helped, entry.tier === TOP_RUNG && helped.some((id) => professionalConcerns.has(id))),
    safetyNotes: entry.safetyNotes,
  }));

  // 5. Totals, check-in and the fit summary.
  const totalMinutesPerDay = ordered.reduce((n, c) => n + c.entry.minutesPerDay, 0);
  const totalCostGBP = ordered.reduce((n, c) => n + toPence(c.entry.costGBP), 0) / 100;
  const slowest = Math.max(0, ...ordered.map((c) => c.entry.daysToChange));
  const checkInAfterDays =
    ordered.length === 0
      ? EMPTY_PLAN_CHECK_IN_DAYS
      : Math.min(MAX_CHECK_IN_DAYS, Math.max(MIN_CHECK_IN_DAYS, slowest));

  const impactOf = (list: Candidate[]) => list.reduce((n, c) => n + c.concerns.length, 0);
  const coveredIds = new Set(kept.flatMap((c) => c.concerns));
  const fit: PlanFit = {
    fitsEverything: dropped.length === 0 && unknownConcerns.length === 0,
    wantedMinutesPerDay: candidates.reduce((n, c) => n + c.entry.minutesPerDay, 0),
    wantedCostGBP: candidates.reduce((n, c) => n + toPence(c.entry.costGBP), 0) / 100,
    keptShare: candidates.length === 0 ? 1 : impactOf(kept) / impactOf(candidates),
    dropped,
    uncoveredConcerns: concerns.filter((c) => !coveredIds.has(c.id)).map((c) => c.id),
    unknownConcerns,
  };

  return {
    createdAt: now.toISOString(),
    concerns: input.concerns,
    constraints,
    steps,
    learnMore: catalogue.entries.filter((e) => learnMore.has(e.id)).map((e) => e.id),
    totalMinutesPerDay,
    totalCostGBP,
    checkInAfterDays,
    leadsWithProfessional: concerns.some((c) => c.seeAProfessional),
    fit,
  };
}
