/**
 * AGREED (Samira confirmed on 14 December 2026): the shared types for the
 * journey scan → analyse → plan → results → routine.
 *
 * Built on top of @day31/catalogue (card 5) rather than replacing it:
 * ConcernId, Tier and CatalogueEntry come from there unchanged. This file
 * only fills the two gaps the catalogue doesn't cover yet:
 *
 *   Concern  what the analysis (card 4) outputs and the plan (card 6) takes in
 *   Plan     what the plan builder outputs, read by the results screen (card 8)
 *            and written into routines (card 9)
 */

import type { CatalogueEntry, ConcernId, Tier } from "@day31/catalogue";

export type { CatalogueEntry, ConcernId, Tier };

/* ------------------------------------------------------------------ */
/* Analysis output (card 4) → plan input (card 6)                     */
/* ------------------------------------------------------------------ */

/** Rough part of the face an observation is about. Lets the results screen point at it. */
export type FaceArea =
  | "forehead"
  | "brows"
  | "under-eyes"
  | "cheeks"
  | "nose"
  | "mouth"
  | "chin"
  | "jaw"
  | "whole-face";

/**
 * One thing the person might like to work on. Uses the catalogue's
 * vocabulary (`id` is a ConcernId, so it must exist in the catalogue to get
 * any recommendations) plus the mirror's own kind wording.
 */
export interface Concern {
  /** Catalogue slug, such as "dry-skin". Normalise with normaliseConcern. */
  id: ConcernId;
  /** Short friendly label shown to the person, such as "Skin looks a bit thirsty". */
  label: string;
  /** Where it shows, if it is local. */
  area?: FaceArea;
  /** 0 to 1. How sure the analysis is. Always 1 when the person picked it themselves. */
  confidence: number;
  /** One or two kind sentences on what the mirror noticed. Must pass @day31/voice checkGuardrails. */
  observation: string;
  /** "analysis" from the photo, or "user" when they chose it (the fallback if analysis is down). */
  source: "analysis" | "user";
  /** True when it looks medical: the plan should lead with SEE_A_PROFESSIONAL_NOTE, not products. */
  seeAProfessional: boolean;
}

/** Everything card 4's /analyze returns for one scan. */
export interface Analysis {
  /** At most a handful, most relevant first. Can be empty: "nothing to fix" is a valid answer. */
  concerns: Concern[];
  /** What is working, said first. The results screen leads with these. */
  strengths: string[];
  /** Short overall note in the mirror's voice, including NOT_MEDICAL_ADVICE_NOTE. */
  summary: string;
  /** R2 key of the scan photo (card 3), if it was saved. */
  photoKey?: string;
  /** ISO 8601. */
  analysedAt: string;
}

/* ------------------------------------------------------------------ */
/* Plan input and output (card 6, with card 7's sliders)              */
/* ------------------------------------------------------------------ */

/** The time and budget sliders (card 7). Defaults apply when the sliders are cut. */
export interface PlanConstraints {
  /** Total minutes a day across morning and evening. */
  minutesPerDay: number;
  /** Total GBP to get started. 0 means habits only. */
  budgetGBP: number;
}

export const DEFAULT_CONSTRAINTS: PlanConstraints = { minutesPerDay: 10, budgetGBP: 30 };

export interface PlanInput {
  concerns: Concern[];
  constraints: PlanConstraints;
  /**
   * Optional. Where on the ladder to start each concern, for a rebuild after a
   * check-in says the gentler rungs have had their time (card 9). Missing means
   * tier 0. Only tiers 0 to 3 are used.
   */
  startTiers?: Record<ConcernId, Tier>;
  /**
   * Optional. When true, spare time and budget go on the next best steps for the same concerns (up
   * to tier 2), so raising a slider adds steps. Off by default: the plan stays the gentlest that works.
   */
  useSpare?: boolean;
}

export type RoutinePeriod = "morning" | "evening" | "any";

/** One to-do in the plan, picked from the catalogue. */
export interface PlanStep {
  /** CatalogueEntry.id this step came from. Never an educationOnly entry. */
  entryId: string;
  /** Copied from the entry so the results screen and routine need no catalogue lookup. */
  name: string;
  tier: Tier;
  /** Which of the input concerns this step helps. */
  concerns: ConcernId[];
  period: RoutinePeriod;
  minutesPerDay: number;
  costGBP: number;
  /** Plain words on why this step, in the mirror's voice. */
  why: string;
  /** From the entry. Empty string when none. */
  safetyNotes: string;
  /** Where the step came from. Missing means the catalogue; "mirror" is a step the mirror added itself. */
  origin?: "catalogue" | "mirror";
}

/** Why a catalogue entry is not in the steps, so card 7 can say it kindly. */
export interface DroppedStep {
  entryId: string;
  name: string;
  tier: Tier;
  concerns: ConcernId[];
  minutesPerDay: number;
  costGBP: number;
  /** The first limit it ran into. */
  reason: "minutes" | "budget";
}

/** Optional summary of how well the plan fitted the sliders. */
export interface PlanFit {
  /** True when nothing wanted was dropped. */
  fitsEverything: boolean;
  /** Totals of everything the ladder wanted before the sliders were applied. */
  wantedMinutesPerDay: number;
  wantedCostGBP: number;
  /** 0 to 1. Share of the wanted concern coverage that made it in, for "you will get most of this". */
  keptShare: number;
  dropped: DroppedStep[];
  /** Input concerns with no step in the plan at all. */
  uncoveredConcerns: ConcernId[];
  /** Input concerns the catalogue has no entries for. */
  unknownConcerns: ConcernId[];
}

export interface Plan {
  /** ISO 8601. */
  createdAt: string;
  /** The concerns it was built for, kept whole so the results screen can show them. */
  concerns: Concern[];
  constraints: PlanConstraints;
  /** The to-dos, gentlest rung first. */
  steps: PlanStep[];
  /** Entry ids of educationOnly entries worth explaining. Never to-dos. */
  learnMore: string[];
  /** Sums of the steps, for "fits in 8 minutes and £24". */
  totalMinutesPerDay: number;
  totalCostGBP: number;
  /** Days until the mirror checks back on progress (the longest daysToChange, capped). */
  checkInAfterDays: number;
  /** True when a concern had seeAProfessional set, so the results screen shows that note first. */
  leadsWithProfessional: boolean;
  /** Optional: what was dropped to fit the sliders. Always set by @day31/plan. */
  fit?: PlanFit;
}
