import { RITUAL_PERIODS, ToolError, type RitualPeriod } from "./types";

export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_STEPS_PER_PERIOD = 20;
export const MAX_LABEL_CHARS = 120;
export const MAX_NOTES_CHARS = 300;

export interface RoutineStepInput {
  id?: string;
  label: string;
  notes?: string;
}

export interface RoutineStepRecord {
  id: string;
  period: RitualPeriod;
  position: number;
  label: string;
  notes: string;
  done: boolean;
  completed_at: string | null;
}

export interface RoutineDayView {
  date_key: string;
  morning: RoutineStepRecord[];
  evening: RoutineStepRecord[];
}

export const DEFAULT_ROUTINE_STEPS: Record<RitualPeriod, { id: string; label: string; notes: string }[]> = {
  morning: [
    { id: "am-cleanse", label: "Gentle cleanse", notes: "" },
    { id: "am-hydrate", label: "Hydrating serum", notes: "" },
    { id: "am-moisturise", label: "Moisturiser", notes: "" },
    { id: "am-spf", label: "Broad-spectrum SPF", notes: "" },
  ],
  evening: [
    { id: "pm-remove", label: "Dissolve SPF & makeup", notes: "" },
    { id: "pm-cleanse", label: "Calm second cleanse", notes: "" },
    { id: "pm-treat", label: "Barrier or treatment step", notes: "" },
    { id: "pm-seal", label: "Night cream", notes: "" },
  ],
};

export function assertPeriod(value: unknown): RitualPeriod {
  if (typeof value !== "string" || !RITUAL_PERIODS.includes(value as RitualPeriod)) {
    throw new ToolError(`period must be one of: ${RITUAL_PERIODS.join(", ")}.`);
  }
  return value as RitualPeriod;
}

export function assertDateKey(value: unknown): string {
  if (typeof value !== "string" || !DATE_KEY_RE.test(value)) {
    throw new ToolError("date_key must be YYYY-MM-DD.");
  }
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new ToolError("date_key must be a valid calendar date (YYYY-MM-DD).");
  }
  return value;
}

export function seedDefaultRoutines(sql: SqlStorage, now: string): void {
  for (const period of RITUAL_PERIODS) {
    const existing = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM routines WHERE period = ?", period).one().n;
    if (existing > 0) continue;
    replaceRoutine(sql, period, DEFAULT_ROUTINE_STEPS[period], now);
  }
}

export function parseRoutineSteps(rawSteps: unknown): RoutineStepInput[] {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    throw new ToolError("steps must be a non-empty list of routine steps.");
  }
  if (rawSteps.length > MAX_STEPS_PER_PERIOD) {
    throw new ToolError(`A routine can have at most ${MAX_STEPS_PER_PERIOD} steps.`);
  }
  return rawSteps.map((item, idx) => {
    if (typeof item === "string") {
      const label = item.trim();
      if (!label || label.length > MAX_LABEL_CHARS) {
        throw new ToolError(`Step ${idx + 1} label must be 1-${MAX_LABEL_CHARS} characters.`);
      }
      return { label };
    }
    if (!item || typeof item !== "object") {
      throw new ToolError(`Step ${idx + 1} must be an object with a label.`);
    }
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === "string" ? rec.label.trim() : "";
    if (!label || label.length > MAX_LABEL_CHARS) {
      throw new ToolError(`Step ${idx + 1} label must be 1-${MAX_LABEL_CHARS} characters.`);
    }
    const notes = typeof rec.notes === "string" ? rec.notes.trim() : "";
    if (notes.length > MAX_NOTES_CHARS) {
      throw new ToolError(`Step ${idx + 1} notes can be at most ${MAX_NOTES_CHARS} characters.`);
    }
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim().slice(0, 64) : undefined;
    return { id, label, notes };
  });
}

function slugStepId(period: RitualPeriod, label: string, index: number, used: Set<string>): string {
  const prefix = period === "morning" ? "am" : "pm";
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || `step-${index + 1}`;
  let candidate = `${prefix}-${base}`;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${prefix}-${base}-${suffix++}`;
  }
  used.add(candidate);
  return candidate;
}

export function replaceRoutine(sql: SqlStorage, period: RitualPeriod, steps: RoutineStepInput[], now: string): RoutineStepRecord[] {
  sql.exec(
    "INSERT INTO routines (period, updated_at) VALUES (?, ?) ON CONFLICT (period) DO UPDATE SET updated_at = excluded.updated_at",
    period,
    now,
  );
  sql.exec("DELETE FROM routine_steps WHERE period = ?", period);

  const used = new Set<string>();
  const saved: RoutineStepRecord[] = [];
  steps.forEach((step, index) => {
    const id = step.id && !used.has(step.id) ? (used.add(step.id), step.id) : slugStepId(period, step.label, index, used);
    const notes = step.notes ?? "";
    sql.exec(
      "INSERT INTO routine_steps (id, period, position, label, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      period,
      index,
      step.label,
      notes,
      now,
    );
    saved.push({ id, period, position: index, label: step.label, notes, done: false, completed_at: null });
  });
  return saved;
}

export function setRoutineCompletion(
  sql: SqlStorage,
  dateKey: string,
  period: RitualPeriod,
  stepId: string,
  completed: boolean,
  now: string,
): { step_id: string; done: boolean; completed_at: string | null } {
  const validDate = assertDateKey(dateKey);
  const validPeriod = assertPeriod(period);
  const exists = sql
    .exec<{ id: string }>("SELECT id FROM routine_steps WHERE id = ? AND period = ?", stepId, validPeriod)
    .toArray()[0];
  if (!exists) {
    throw new ToolError(`No ${validPeriod} routine step found with id "${stepId}".`);
  }
  if (completed) {
    sql.exec(
      "INSERT INTO routine_completions (date_key, period, step_id, completed_at) VALUES (?, ?, ?, ?) ON CONFLICT (date_key, period, step_id) DO UPDATE SET completed_at = excluded.completed_at",
      validDate,
      validPeriod,
      stepId,
      now,
    );
    return { step_id: stepId, done: true, completed_at: now };
  }
  sql.exec("DELETE FROM routine_completions WHERE date_key = ? AND period = ? AND step_id = ?", validDate, validPeriod, stepId);
  return { step_id: stepId, done: false, completed_at: null };
}

export function getRoutineDay(sql: SqlStorage, dateKey: string): RoutineDayView {
  const validDate = assertDateKey(dateKey);
  const steps = sql
    .exec<{ id: string; period: RitualPeriod; position: number; label: string; notes: string }>(
      "SELECT id, period, position, label, notes FROM routine_steps ORDER BY period, position",
    )
    .toArray();
  const completions = new Map(
    sql
      .exec<{ period: string; step_id: string; completed_at: string }>(
        "SELECT period, step_id, completed_at FROM routine_completions WHERE date_key = ?",
        validDate,
      )
      .toArray()
      .map((row) => [`${row.period}:${row.step_id}`, row.completed_at]),
  );

  const morning: RoutineStepRecord[] = [];
  const evening: RoutineStepRecord[] = [];
  for (const step of steps) {
    const completedAt = completions.get(`${step.period}:${step.id}`) ?? null;
    const record: RoutineStepRecord = {
      ...step,
      done: completedAt !== null,
      completed_at: completedAt,
    };
    if (step.period === "morning") morning.push(record);
    else evening.push(record);
  }
  return { date_key: validDate, morning, evening };
}

/** Compact summary for front-loaded Claude context and ingest prompts. */
export function renderRoutines(view: RoutineDayView): string {
  const formatPeriod = (title: string, steps: RoutineStepRecord[]) => {
    if (!steps.length) return `## ${title}\nNone set.`;
    return `## ${title}\n${steps
      .map((s) => `- [${s.done ? "x" : " "}] ${s.label} (id: ${s.id})${s.notes ? `: ${s.notes}` : ""}`)
      .join("\n")}`;
  };
  return `Date: ${view.date_key}\n\n${formatPeriod("Morning", view.morning)}\n\n${formatPeriod("Evening", view.evening)}`;
}
