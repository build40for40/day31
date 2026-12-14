import type { Concern, ConcernId, Plan } from '@day31/journey';

/** Pixels in, pixels out. Same shape as the browser's ImageData, so no DOM is needed. */
export interface Pixels {
  width: number;
  height: number;
  /** RGBA, row by row, 8 bits a channel. */
  data: Uint8ClampedArray;
}

/** MediaPipe Face Landmarker points, normalised 0 to 1 over the image (unmirrored). */
export interface Point {
  x: number;
  y: number;
  z?: number;
}

/**
 * The only concern area the local renderer draws. Decided on 14 December 2026:
 * dark circles is the one a picture can show honestly. Everything else is
 * skipped, see docs/after-picture.md.
 */
export type RenderableConcern = 'dark-circles';

export type RefusalReason =
  /** No concern has a tier 0 to 2 step in the plan (only see-a-professional, procedures, or nothing). */
  | 'no-home-steps'
  /** Every concern with a home step looks medical (seeAProfessional). */
  | 'medical'
  /** The face map was missing or too short. */
  | 'no-face'
  /** The render broke one of the safety checks, so it is thrown away. */
  | 'invariant-failed'
  /** Nothing in the plan is something a picture can show honestly. */
  | 'nothing-renderable';

export interface ConcernStrength {
  concern: ConcernId;
  /** 0 to MAX_STRENGTH. How hard the renderer pushes. */
  strength: number;
  /** The highest tier of the step that earned it (0 to 2). */
  tier: 0 | 1 | 2;
  /** Days the slowest contributing step takes to show a change. */
  daysToChange: number;
}

export interface SkippedConcern {
  concern: ConcernId;
  why: 'medical' | 'tier-3-or-4-only' | 'not-shown-honestly' | 'no-steps';
}

export interface StrengthPlan {
  /** Plan's own timeframe in days (checkInAfterDays). */
  timeframeDays: number;
  render: ConcernStrength[];
  skipped: SkippedConcern[];
}

export interface InvariantReport {
  ok: boolean;
  /** Lab L of the median skin pixel, after minus before. Must not be above the tolerance. */
  medianLDelta: number;
  /** Chroma (a, b) distance of the median skin colour. */
  medianChromaDelta: number;
  /** Biggest landmark move as a share of face width, or null when the after landmarks were not given. */
  maxLandmarkShift: number | null;
  /** Lab L of the median under eye pixel, after minus before. Must be a real lift, never a fall. */
  underEyeLDelta: number;
  /** Share of under eye pixels that got visibly darker. Must be close to zero. */
  underEyeDarkerShare: number;
  /** Largest per pixel colour change (Lab distance) inside the face. */
  maxPixelDeltaE: number;
  /** Pixels outside the face area that changed. Must be zero. */
  changedOutsideFace: number;
  failures: string[];
}

export type AfterResult =
  | {
      status: 'rendered';
      image: Pixels;
      strengths: StrengthPlan;
      invariants: InvariantReport;
      /** Shown next to the picture. Passes the voice guardrails. */
      label: string;
    }
  | { status: 'refused'; reason: RefusalReason; strengths?: StrengthPlan; message: string; invariants?: InvariantReport };

export interface RenderInput {
  image: Pixels;
  landmarks: Point[];
  plan: Plan;
  concerns?: Concern[];
  /** The catalogue the plan was built from, for each step's daysToChange. */
  catalogue: { entries: { id: string; daysToChange: number; tier: number; educationOnly: boolean }[] };
}
