import type { Plan } from "@day31/journey";
import { describe, expect, it } from "vitest";
import {
  acceptPlanAndReplaceRoutines,
  parseAcceptedPlan,
  planStepsToRoutineInputs,
  readAcceptedPlan,
  type AcceptedPlanRecord,
  type AcceptPlanResult,
} from "./plan";
import { getRoutineDay, MAX_LABEL_CHARS, MAX_NOTES_CHARS, type RoutineDayView } from "./routines";
import { apiFetch, fakeUserId, withSql } from "./testing";
import { ToolError } from "./types";

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    createdAt: "2026-12-14T09:00:00.000Z",
    concerns: [
      {
        id: "dry-skin",
        label: "Skin looks a bit thirsty",
        area: "cheeks",
        confidence: 0.85,
        observation: "Your cheeks look slightly dry around the edges.",
        source: "analysis",
        seeAProfessional: false,
      },
    ],
    constraints: {
      minutesPerDay: 10,
      budgetGBP: 30,
    },
    steps: [
      {
        entryId: "lukewarm-rinse",
        name: "Lukewarm water rinse",
        tier: 0,
        concerns: ["dry-skin"],
        period: "morning",
        minutesPerDay: 1,
        costGBP: 0,
        why: "Keeps your natural oils intact first thing.",
        safetyNotes: "Avoid hot water.",
      },
      {
        entryId: "mineral-spf-50",
        name: "Broad-spectrum SPF 50",
        tier: 1,
        concerns: ["dry-skin"],
        period: "morning",
        minutesPerDay: 1,
        costGBP: 12,
        why: "Protects skin barrier through the day.",
        safetyNotes: "",
      },
      {
        entryId: "barrier-balm",
        name: "Fragrance-free barrier balm",
        tier: 1,
        concerns: ["dry-skin"],
        period: "evening",
        minutesPerDay: 2,
        costGBP: 14,
        why: "Seals in moisture overnight.",
        safetyNotes: "Patch test first if skin feels reactive.",
      },
    ],
    learnMore: ["edu-barrier-science"],
    totalMinutesPerDay: 4,
    totalCostGBP: 26,
    checkInAfterDays: 14,
    leadsWithProfessional: false,
    ...overrides,
  };
}

describe("Plan validation and routine mapping", () => {
  it("validates a strict morning/evening Plan and rejects 'any' or invalid periods", () => {
    const valid = parseAcceptedPlan(makePlan());
    expect(valid.steps).toHaveLength(3);
    expect(valid.steps[0].period).toBe("morning");
    expect(valid.steps[2].period).toBe("evening");

    const withAnyPeriod = makePlan({
      steps: [
        {
          entryId: "hydrate-habit",
          name: "Drink water",
          tier: 0,
          concerns: ["dry-skin"],
          period: "any",
          minutesPerDay: 1,
          costGBP: 0,
          why: "Helps hydration.",
          safetyNotes: "",
        },
      ],
    });
    expect(() => parseAcceptedPlan(withAnyPeriod)).toThrow(ToolError);
    expect(() => parseAcceptedPlan(withAnyPeriod)).toThrow(/morning.*evening/i);

    const withBadPeriod = makePlan({
      steps: [
        {
          entryId: "hydrate-habit",
          name: "Drink water",
          tier: 0,
          concerns: ["dry-skin"],
          period: "afternoon" as "morning",
          minutesPerDay: 1,
          costGBP: 0,
          why: "Helps hydration.",
          safetyNotes: "",
        },
      ],
    });
    expect(() => parseAcceptedPlan(withBadPeriod)).toThrow(ToolError);
    expect(() => parseAcceptedPlan(withBadPeriod)).toThrow(/morning.*evening/i);
  });

  it("rejects malformed Plan payloads missing required fields", () => {
    expect(() => parseAcceptedPlan(null)).toThrow(ToolError);
    expect(() => parseAcceptedPlan({})).toThrow(ToolError);
    expect(() => parseAcceptedPlan(makePlan({ createdAt: "not-a-date" }))).toThrow(ToolError);
    expect(() => parseAcceptedPlan(makePlan({ totalCostGBP: -5 }))).toThrow(ToolError);
    expect(() =>
      parseAcceptedPlan(makePlan({ leadsWithProfessional: "yes" as unknown as boolean })),
    ).toThrow(ToolError);
  });

  it("maps PlanStep[] into morning/evening RoutineStepInput[] with deduplicated IDs and length caps", () => {
    const longName = "A".repeat(MAX_LABEL_CHARS + 30);
    const longWhy = "W".repeat(200);
    const longSafety = "S".repeat(200);

    const plan = parseAcceptedPlan(
      makePlan({
        steps: [
          {
            entryId: "gentle-cleanse",
            name: `  ${longName}  `,
            tier: 0,
            concerns: ["dry-skin"],
            period: "morning",
            minutesPerDay: 1,
            costGBP: 0,
            why: longWhy,
            safetyNotes: longSafety,
          },
          {
            entryId: "gentle-cleanse",
            name: "Second pass",
            tier: 0,
            concerns: ["dry-skin"],
            period: "morning",
            minutesPerDay: 1,
            costGBP: 0,
            why: "Only why text.",
            safetyNotes: "",
          },
          {
            entryId: "night-cream",
            name: "Night cream",
            tier: 1,
            concerns: ["dry-skin"],
            period: "evening",
            minutesPerDay: 2,
            costGBP: 15,
            why: "",
            safetyNotes: "Avoid eye area.",
          },
        ],
      }),
    );

    const mapped = planStepsToRoutineInputs(plan.steps);
    expect(mapped.morning).toHaveLength(2);
    expect(mapped.evening).toHaveLength(1);

    expect(mapped.morning[0].id).toBe("am-gentle-cleanse");
    expect(mapped.morning[0].label.length).toBe(MAX_LABEL_CHARS);
    expect(mapped.morning[0].notes?.length).toBe(MAX_NOTES_CHARS);

    expect(mapped.morning[1].id).toBe("am-gentle-cleanse-2");
    expect(mapped.morning[1].label).toBe("Second pass");
    expect(mapped.morning[1].notes).toBe("Only why text.");

    expect(mapped.evening[0].id).toBe("pm-night-cream");
    expect(mapped.evening[0].notes).toBe("Avoid eye area.");
  });

  it("clears the other period's default routine steps when accepting a morning-only plan", async () => {
    await withSql((sql) => {
      // Seeded defaults start with both morning and evening steps
      const before = getRoutineDay(sql, "2026-12-14");
      expect(before.morning.length).toBeGreaterThan(0);
      expect(before.evening.length).toBeGreaterThan(0);

      const morningOnly = parseAcceptedPlan(
        makePlan({
          steps: [
            {
              entryId: "mineral-spf-50",
              name: "Broad-spectrum SPF 50",
              tier: 1,
              concerns: ["dry-skin"],
              period: "morning",
              minutesPerDay: 1,
              costGBP: 12,
              why: "Daily sun protection.",
              safetyNotes: "",
            },
          ],
        }),
      );

      const result = acceptPlanAndReplaceRoutines(sql, morningOnly, "2026-12-14", "2026-12-14T09:10:00.000Z");
      expect(result.routines.morning).toHaveLength(1);
      expect(result.routines.morning[0].id).toBe("am-mineral-spf-50");
      expect(result.routines.evening).toHaveLength(0);

      const stored = readAcceptedPlan(sql);
      expect(stored.accepted_at).toBe("2026-12-14T09:10:00.000Z");
      expect(stored.plan?.steps).toHaveLength(1);
    });
  });
});

describe("Plan HTTP API (/day31/api/plan and /day31/api/plan/accept)", () => {
  it("rejects unauthenticated requests to /plan and /plan/accept with 401", async () => {
    const getRes = await apiFetch("/plan", "");
    expect(getRes.status).toBe(401);

    const postRes = await apiFetch("/plan/accept", "", {
      method: "POST",
      body: JSON.stringify(makePlan()),
    });
    expect(postRes.status).toBe(401);
  });

  it("returns null plan initially, rejects 'any' period with 400, accepts valid plan, supports daily tick resets, and wipes cleanly", async () => {
    const userId = fakeUserId();

    // 1. Before accepting any plan
    const initialRes = await apiFetch("/plan", userId);
    expect(initialRes.status).toBe(200);
    expect((await initialRes.json()) as AcceptedPlanRecord).toEqual({
      plan: null,
      accepted_at: null,
    });

    // 2. Rejects step with period: "any" with 400
    const badRes = await apiFetch("/plan/accept", userId, {
      method: "POST",
      body: JSON.stringify(
        makePlan({
          steps: [
            {
              entryId: "water-habit",
              name: "Hydrate",
              tier: 0,
              concerns: ["dry-skin"],
              period: "any",
              minutesPerDay: 1,
              costGBP: 0,
              why: "Simple habit.",
              safetyNotes: "",
            },
          ],
        }),
      ),
    });
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: string; message: string };
    expect(badBody.error).toBe("bad_request");
    expect(badBody.message).toMatch(/morning.*evening/i);

    // 3. Accepts a valid plan and replaces morning & evening routines
    const validPlan = makePlan();
    const acceptRes = await apiFetch("/plan/accept", userId, {
      method: "POST",
      body: JSON.stringify(validPlan),
    });
    expect(acceptRes.status).toBe(200);
    const accepted = (await acceptRes.json()) as AcceptPlanResult;
    expect(accepted.plan).toEqual(validPlan);
    expect(typeof accepted.accepted_at).toBe("string");
    expect(accepted.routines.morning.map((s) => s.id)).toEqual(["am-lukewarm-rinse", "am-mineral-spf-50"]);
    expect(accepted.routines.morning[0].notes).toBe("Keeps your natural oils intact first thing. Avoid hot water.");
    expect(accepted.routines.evening.map((s) => s.id)).toEqual(["pm-barrier-balm"]);

    // 4. GET /plan returns the stored plan
    const getPlanRes = await apiFetch("/plan", userId);
    expect(getPlanRes.status).toBe(200);
    const stored = (await getPlanRes.json()) as AcceptedPlanRecord;
    expect(stored.plan).toEqual(validPlan);
    expect(stored.accepted_at).toBe(accepted.accepted_at);

    // 5. Daily ticks & next-day reset work cleanly on the accepted routine steps
    const tickRes = await apiFetch("/routines/morning/completions", userId, {
      method: "POST",
      body: JSON.stringify({
        date_key: "2026-12-14",
        step_id: "am-lukewarm-rinse",
        completed: true,
      }),
    });
    expect(tickRes.status).toBe(200);

    const day1Res = await apiFetch("/routines?date=2026-12-14", userId);
    expect(day1Res.status).toBe(200);
    const day1 = (await day1Res.json()) as RoutineDayView;
    expect(day1.morning.find((s) => s.id === "am-lukewarm-rinse")?.done).toBe(true);
    expect(day1.morning.find((s) => s.id === "am-mineral-spf-50")?.done).toBe(false);

    const day2Res = await apiFetch("/routines?date=2026-12-15", userId);
    expect(day2Res.status).toBe(200);
    const day2 = (await day2Res.json()) as RoutineDayView;
    expect(day2.morning.every((s) => !s.done)).toBe(true);
    expect(day2.evening.every((s) => !s.done)).toBe(true);

    // 6. Accepting a morning-only plan clears evening steps so old steps don't linger
    const morningOnlyPlan = makePlan({
      steps: [validPlan.steps[0]],
    });
    const morningOnlyRes = await apiFetch("/plan/accept", userId, {
      method: "POST",
      body: JSON.stringify(morningOnlyPlan),
    });
    expect(morningOnlyRes.status).toBe(200);
    const morningOnlyAccepted = (await morningOnlyRes.json()) as AcceptPlanResult;
    expect(morningOnlyAccepted.routines.morning.map((s) => s.id)).toEqual(["am-lukewarm-rinse"]);
    expect(morningOnlyAccepted.routines.evening).toEqual([]);

    // 7. DELETE /memory wipes accepted_plans too
    const wipeRes = await apiFetch("/memory", userId, { method: "DELETE" });
    expect(wipeRes.status).toBe(200);

    const afterWipeRes = await apiFetch("/plan", userId);
    expect(afterWipeRes.status).toBe(200);
    expect((await afterWipeRes.json()) as AcceptedPlanRecord).toEqual({
      plan: null,
      accepted_at: null,
    });
  });
});
