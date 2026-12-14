import type { Concern, ConcernId, FaceArea, Plan, PlanConstraints, PlanFit, PlanStep, Tier } from "@day31/journey";
import {
  getRoutineDay,
  MAX_LABEL_CHARS,
  MAX_NOTES_CHARS,
  MAX_STEPS_PER_PERIOD,
  replaceRoutine,
  type RoutineDayView,
  type RoutineStepInput,
} from "./routines";
import { RITUAL_PERIODS, ToolError, type RitualPeriod } from "./types";

const MAX_STEP_ID_CHARS = 64;
const VALID_TIERS = new Set<number>([0, 1, 2, 3, 4]);
const VALID_CONCERN_SOURCES = new Set<string>(["analysis", "user"]);

export type AcceptedPlanStep = Omit<PlanStep, "period"> & { period: RitualPeriod };
export type AcceptedPlan = Omit<Plan, "steps"> & { steps: AcceptedPlanStep[] };

export interface AcceptedPlanRecord {
  plan: AcceptedPlan | null;
  accepted_at: string | null;
}

export interface AcceptPlanResult {
  plan: AcceptedPlan;
  accepted_at: string;
  routines: RoutineDayView;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertNonNegativeNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new ToolError(`${field} must be a non-negative finite number.`);
  }
  return value;
}

function assertStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new ToolError(`${field} must be an array of strings.`);
  }
  return value;
}

function parseConcern(raw: unknown, index: number): Concern {
  if (!isPlainObject(raw)) {
    throw new ToolError(`concerns[${index}] must be an object.`);
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) throw new ToolError(`concerns[${index}].id must be a non-empty string.`);

  const label = typeof raw.label === "string" ? raw.label.trim() : "";
  if (!label) throw new ToolError(`concerns[${index}].label must be a non-empty string.`);

  if (raw.area !== undefined && (typeof raw.area !== "string" || !raw.area.trim())) {
    throw new ToolError(`concerns[${index}].area must be a non-empty string when provided.`);
  }

  if (typeof raw.confidence !== "number" || !Number.isFinite(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) {
    throw new ToolError(`concerns[${index}].confidence must be a number between 0 and 1.`);
  }

  if (typeof raw.observation !== "string") {
    throw new ToolError(`concerns[${index}].observation must be a string.`);
  }

  if (typeof raw.source !== "string" || !VALID_CONCERN_SOURCES.has(raw.source)) {
    throw new ToolError(`concerns[${index}].source must be "analysis" or "user".`);
  }

  if (typeof raw.seeAProfessional !== "boolean") {
    throw new ToolError(`concerns[${index}].seeAProfessional must be a boolean.`);
  }

  const concern: Concern = {
    id: id as ConcernId,
    label,
    confidence: raw.confidence,
    observation: raw.observation,
    source: raw.source as "analysis" | "user",
    seeAProfessional: raw.seeAProfessional,
  };
  if (raw.area !== undefined) {
    concern.area = raw.area as FaceArea;
  }
  return concern;
}

function parseConstraints(raw: unknown): PlanConstraints {
  if (!isPlainObject(raw)) {
    throw new ToolError("constraints must be an object with minutesPerDay and budgetGBP.");
  }
  return {
    minutesPerDay: assertNonNegativeNumber(raw.minutesPerDay, "constraints.minutesPerDay"),
    budgetGBP: assertNonNegativeNumber(raw.budgetGBP, "constraints.budgetGBP"),
  };
}

function parsePlanStep(raw: unknown, index: number): AcceptedPlanStep {
  if (!isPlainObject(raw)) {
    throw new ToolError(`steps[${index}] must be an object.`);
  }
  const entryId = typeof raw.entryId === "string" ? raw.entryId.trim() : "";
  if (!entryId) {
    throw new ToolError(`steps[${index}].entryId must be a non-empty string.`);
  }
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) {
    throw new ToolError(`steps[${index}].name must be a non-empty string.`);
  }
  if (typeof raw.tier !== "number" || !Number.isInteger(raw.tier) || !VALID_TIERS.has(raw.tier)) {
    throw new ToolError(`steps[${index}].tier must be an integer between 0 and 4.`);
  }
  const concerns = assertStringArray(raw.concerns, `steps[${index}].concerns`) as ConcernId[];

  if (typeof raw.period !== "string" || !RITUAL_PERIODS.includes(raw.period as RitualPeriod)) {
    throw new ToolError(
      `Step ${index + 1} ("${entryId}") has invalid period ${JSON.stringify(raw.period)}: every step must specify "morning" or "evening".`,
    );
  }
  const period = raw.period as RitualPeriod;

  const minutesPerDay = assertNonNegativeNumber(raw.minutesPerDay, `steps[${index}].minutesPerDay`);
  const costGBP = assertNonNegativeNumber(raw.costGBP, `steps[${index}].costGBP`);

  if (typeof raw.why !== "string") {
    throw new ToolError(`steps[${index}].why must be a string.`);
  }
  if (typeof raw.safetyNotes !== "string") {
    throw new ToolError(`steps[${index}].safetyNotes must be a string.`);
  }

  return {
    entryId,
    name,
    tier: raw.tier as Tier,
    concerns,
    period,
    minutesPerDay,
    costGBP,
    why: raw.why,
    safetyNotes: raw.safetyNotes,
  };
}

/**
 * Validates an incoming Plan payload at the Worker API boundary.
 * Enforces the strict period contract: every PlanStep.period must be explicitly "morning" or "evening".
 */
export function parseAcceptedPlan(raw: unknown): AcceptedPlan {
  if (!isPlainObject(raw)) {
    throw new ToolError("Plan payload must be a JSON object.");
  }

  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt.trim() : "";
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) {
    throw new ToolError("createdAt must be a valid ISO 8601 timestamp.");
  }

  if (!Array.isArray(raw.concerns)) {
    throw new ToolError("concerns must be an array.");
  }
  const concerns = raw.concerns.map((item, idx) => parseConcern(item, idx));
  const constraints = parseConstraints(raw.constraints);

  if (!Array.isArray(raw.steps)) {
    throw new ToolError("steps must be an array.");
  }
  const steps = raw.steps.map((item, idx) => parsePlanStep(item, idx));

  const counts: Record<RitualPeriod, number> = { morning: 0, evening: 0 };
  for (const step of steps) {
    counts[step.period] += 1;
  }
  if (counts.morning > MAX_STEPS_PER_PERIOD) {
    throw new ToolError(`Morning routine can have at most ${MAX_STEPS_PER_PERIOD} steps.`);
  }
  if (counts.evening > MAX_STEPS_PER_PERIOD) {
    throw new ToolError(`Evening routine can have at most ${MAX_STEPS_PER_PERIOD} steps.`);
  }

  const learnMore = assertStringArray(raw.learnMore, "learnMore");
  const totalMinutesPerDay = assertNonNegativeNumber(raw.totalMinutesPerDay, "totalMinutesPerDay");
  const totalCostGBP = assertNonNegativeNumber(raw.totalCostGBP, "totalCostGBP");
  const checkInAfterDays = assertNonNegativeNumber(raw.checkInAfterDays, "checkInAfterDays");

  if (typeof raw.leadsWithProfessional !== "boolean") {
    throw new ToolError("leadsWithProfessional must be a boolean.");
  }

  const plan: AcceptedPlan = {
    createdAt,
    concerns,
    constraints,
    steps,
    learnMore,
    totalMinutesPerDay,
    totalCostGBP,
    checkInAfterDays,
    leadsWithProfessional: raw.leadsWithProfessional,
  };

  if (raw.fit !== undefined) {
    if (!isPlainObject(raw.fit)) {
      throw new ToolError("fit must be an object when provided.");
    }
    plan.fit = raw.fit as unknown as PlanFit;
  }

  return plan;
}

function dedupeStepId(prefix: "am" | "pm", entryId: string, used: Set<string>): string {
  const base = `${prefix}-${entryId.trim()}`.slice(0, MAX_STEP_ID_CHARS);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    const tag = `-${suffix++}`;
    candidate = `${base.slice(0, MAX_STEP_ID_CHARS - tag.length)}${tag}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Maps validated PlanSteps into morning and evening RoutineStepInput arrays.
 */
export function planStepsToRoutineInputs(steps: readonly AcceptedPlanStep[]): Record<RitualPeriod, RoutineStepInput[]> {
  const mapped: Record<RitualPeriod, RoutineStepInput[]> = {
    morning: [],
    evening: [],
  };
  const usedIds: Record<RitualPeriod, Set<string>> = {
    morning: new Set<string>(),
    evening: new Set<string>(),
  };

  for (const step of steps) {
    const prefix = step.period === "morning" ? "am" : "pm";
    const id = dedupeStepId(prefix, step.entryId, usedIds[step.period]);
    const label = step.name.trim().slice(0, MAX_LABEL_CHARS).trim();
    const notes = [step.why.trim(), step.safetyNotes.trim()].filter(Boolean).join(" ").slice(0, MAX_NOTES_CHARS).trim();

    mapped[step.period].push({ id, label, notes });
  }

  return mapped;
}

export function saveAcceptedPlan(sql: SqlStorage, plan: AcceptedPlan, now: string): { plan: AcceptedPlan; accepted_at: string } {
  sql.exec(
    "INSERT INTO accepted_plans (id, plan_json, accepted_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET plan_json = excluded.plan_json, accepted_at = excluded.accepted_at",
    JSON.stringify(plan),
    now,
  );
  return { plan, accepted_at: now };
}

export function readAcceptedPlan(sql: SqlStorage): AcceptedPlanRecord {
  const row = sql
    .exec<{ plan_json: string; accepted_at: string }>("SELECT plan_json, accepted_at FROM accepted_plans WHERE id = 1")
    .toArray()[0];
  if (!row) {
    return { plan: null, accepted_at: null };
  }
  return {
    plan: JSON.parse(row.plan_json) as AcceptedPlan,
    accepted_at: row.accepted_at,
  };
}

/**
 * Persists the accepted plan and replaces BOTH morning and evening routine steps
 * (clearing any period that has 0 steps in the plan so old default steps don't linger).
 */
export function acceptPlanAndReplaceRoutines(
  sql: SqlStorage,
  plan: AcceptedPlan,
  dateKey: string,
  now: string,
): AcceptPlanResult {
  const routineInputs = planStepsToRoutineInputs(plan.steps);
  saveAcceptedPlan(sql, plan, now);
  replaceRoutine(sql, "morning", routineInputs.morning, now);
  replaceRoutine(sql, "evening", routineInputs.evening, now);
  const routines = getRoutineDay(sql, dateKey);
  return {
    plan,
    accepted_at: now,
    routines,
  };
}
