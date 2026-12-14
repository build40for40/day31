import { describe, expect, it } from "vitest";
import { activeCatalogue, devCatalogue, seedCatalogue } from "@day31/catalogue/active";
import type { Catalogue, CatalogueEntry } from "@day31/catalogue";
import type { Concern, PlanInput } from "@day31/journey";
import { checkGuardrails } from "@day31/voice";
import { buildPlan, isPlaceholderCatalogue, periodFor, shoppingList } from "./index.ts";

const NOW = new Date("2026-12-14T09:00:00.000Z");

const concern = (id: string, extra: Partial<Concern> = {}): Concern => ({
  id,
  label: id,
  confidence: 1,
  observation: "A calm note.",
  source: "user",
  seeAProfessional: false,
  ...extra,
});
const input = (ids: string[], minutesPerDay = 60, budgetGBP = 500, extra: Partial<PlanInput> = {}): PlanInput => ({
  concerns: ids.map((id) => concern(id)),
  constraints: { minutesPerDay, budgetGBP },
  ...extra,
});

const entry = (e: Partial<CatalogueEntry> & { id: string; tier: CatalogueEntry["tier"] }): CatalogueEntry => ({
  name: `EXAMPLE ${e.id}`,
  concerns: ["c1"],
  minutesPerDay: 2,
  costGBP: 0,
  daysToChange: 14,
  safetyNotes: e.tier >= 2 ? "EXAMPLE ONLY. Real safety guidance comes from Jade." : "",
  description: "EXAMPLE ONLY. Placeholder content.",
  educationOnly: e.tier === 4,
  ...e,
});
const mini = (...entries: CatalogueEntry[]): Catalogue => ({
  schemaVersion: 1,
  placeholder: true,
  entries,
});

const DEV_CONCERNS = ["dry-skin", "dullness", "uneven-tone", "breakouts", "redness", "dark-circles", "fine-lines"];

describe("ladder climbing", () => {
  it("starts at tier 0 and adds one everyday product (tier 1) when there is budget", () => {
    const plan = buildPlan(input(["dry-skin"], 60, 500), devCatalogue, NOW);
    expect(plan.steps.some((s) => s.tier === 0)).toBe(true);
    expect(plan.steps.filter((s) => s.tier === 1)).toHaveLength(1);
    expect(plan.steps.every((s) => s.tier <= 1)).toBe(true);
  });

  it("picks the cheapest tier 1 product that fits, and drops it first when sliders are tight", () => {
    const cat = mini(
      entry({ id: "example-t0", tier: 0, costGBP: 0 }),
      entry({ id: "example-t1-dear", tier: 1, costGBP: 20 }),
      entry({ id: "example-t1-cheap", tier: 1, costGBP: 5 }),
    );
    const roomy = buildPlan(input(["c1"], 60, 500), cat, NOW);
    expect(roomy.steps.map((s) => s.entryId).sort()).toEqual(["example-t0", "example-t1-cheap"]);
    const tight = buildPlan(input(["c1"], 60, 0), cat, NOW);
    expect(tight.steps.map((s) => s.entryId)).toEqual(["example-t0"]);
  });

  it("with the default sliders a plan includes a tier 1 product and a shopping list", () => {
    const plan = buildPlan(input(["dry-skin"]), devCatalogue, NOW);
    expect(plan.steps.some((s) => s.tier === 1)).toBe(true);
    expect(shoppingList(plan).itemCount).toBeGreaterThan(0);
  });

  it("starts where startTiers says and does not skip to a higher rung", () => {
    const cat = mini(entry({ id: "example-t0", tier: 0 }), entry({ id: "example-t2", tier: 2 }), entry({ id: "example-t1", tier: 1 }));
    const plan = buildPlan(input(["c1"], 60, 500, { startTiers: { c1: 1 } }), cat, NOW);
    expect(plan.steps.map((s) => s.entryId)).toEqual(["example-t1"]);
  });

  it("climbs past a rung that cannot fit the minutes, but only to the next usable rung", () => {
    const cat = mini(
      entry({ id: "example-t0", tier: 0, minutesPerDay: 30 }),
      entry({ id: "example-t1", tier: 1, minutesPerDay: 3, costGBP: 5 }),
      entry({ id: "example-t2", tier: 2, minutesPerDay: 3, costGBP: 5 }),
    );
    const plan = buildPlan(input(["c1"], 5, 50), cat, NOW);
    expect(plan.steps.map((s) => s.entryId)).toEqual(["example-t1"]);
    expect(plan.fit?.dropped.map((d) => [d.entryId, d.reason])).toEqual([["example-t0", "minutes"]]);
  });

  it("climbs past a rung that cannot be afforded", () => {
    const cat = mini(entry({ id: "example-t0", tier: 0, costGBP: 20 }), entry({ id: "example-t1", tier: 1, costGBP: 0 }));
    const plan = buildPlan(input(["c1"], 10, 5), cat, NOW);
    expect(plan.steps.map((s) => s.entryId)).toEqual(["example-t1"]);
  });

  it("honours startTiers for a rebuild after a check-in", () => {
    const plan = buildPlan(input(["breakouts"], 60, 500, { startTiers: { breakouts: 1 } }), devCatalogue, NOW);
    expect(plan.steps.every((s) => s.tier === 1)).toBe(true);
    expect(plan.steps.map((s) => s.entryId)).toContain("example-oil-free-cleanser");
  });

  it("never goes above tier 3", () => {
    const plan = buildPlan(input(["fine-lines"], 60, 5000, { startTiers: { "fine-lines": 3 } }), devCatalogue, NOW);
    expect(plan.steps.every((s) => s.tier <= 3)).toBe(true);
  });
});

describe("constraints", () => {
  const ALL = input(DEV_CONCERNS, 60, 1000);

  it("fits everything when there is room", () => {
    const plan = buildPlan(ALL, devCatalogue, NOW);
    expect(plan.fit?.fitsEverything).toBe(true);
    expect(plan.fit?.dropped).toEqual([]);
    expect(plan.fit?.keptShare).toBe(1);
    expect(plan.fit?.uncoveredConcerns).toEqual([]);
  });

  it("with tight minutes keeps the highest impact steps and reports what it dropped", () => {
    const full = buildPlan(ALL, devCatalogue, NOW);
    const tight = buildPlan(input(DEV_CONCERNS, 5, 1000), devCatalogue, NOW);
    expect(tight.totalMinutesPerDay).toBeLessThanOrEqual(5);
    expect(tight.steps.length).toBeLessThan(full.steps.length);
    expect(tight.fit?.fitsEverything).toBe(false);
    expect(tight.fit?.dropped.length).toBeGreaterThan(0);
    expect(tight.fit?.dropped.every((d) => d.reason === "minutes")).toBe(true);
    expect(tight.fit?.wantedMinutesPerDay).toBe(full.totalMinutesPerDay);
    expect(tight.fit!.keptShare).toBeGreaterThan(0);
    expect(tight.fit!.keptShare).toBeLessThan(1);
    // Impact first: the three-concern or two-concern steps survive before single-concern ones.
    expect(tight.steps.some((s) => s.concerns.length > 1)).toBe(true);
  });

  it("with a tight budget drops the pricier steps first and stays under budget", () => {
    const plan = buildPlan(input(DEV_CONCERNS, 60, 2), devCatalogue, NOW);
    expect(plan.totalCostGBP).toBeLessThanOrEqual(2);
    expect(plan.fit?.dropped.some((d) => d.reason === "budget")).toBe(true);
    expect(plan.steps.some((s) => s.costGBP === 0)).toBe(true);
  });

  it("zero budget means habits only, all free", () => {
    const plan = buildPlan(input(DEV_CONCERNS, 60, 0), devCatalogue, NOW);
    expect(plan.totalCostGBP).toBe(0);
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.steps.every((s) => s.tier === 0 && s.costGBP === 0)).toBe(true);
  });

  it("zero minutes leaves no daily steps", () => {
    const plan = buildPlan(input(["dry-skin"], 0, 100), devCatalogue, NOW);
    expect(plan.steps.every((s) => s.minutesPerDay === 0)).toBe(true);
  });

  it("never exceeds either limit across a grid of sliders", () => {
    for (const minutes of [0, 3, 5, 10, 20, 60]) {
      for (const budget of [0, 5, 15, 30, 100, 1000]) {
        const plan = buildPlan(input(DEV_CONCERNS, minutes, budget), devCatalogue, NOW);
        expect(plan.totalMinutesPerDay).toBeLessThanOrEqual(minutes);
        expect(plan.totalCostGBP).toBeLessThanOrEqual(budget);
      }
    }
  });

  it("more minutes never gives a smaller plan", () => {
    let last = -1;
    for (const minutes of [2, 5, 10, 20, 60]) {
      const n = buildPlan(input(DEV_CONCERNS, minutes, 1000), devCatalogue, NOW).steps.length;
      expect(n).toBeGreaterThanOrEqual(last);
      last = n;
    }
  });

  it("copes with odd slider values", () => {
    const plan = buildPlan(input(["dry-skin"], Number.NaN, -5), devCatalogue, NOW);
    expect(plan.totalCostGBP).toBe(0);
  });
});

describe("education only, professionals and unknowns", () => {
  it("never puts tier 4 in steps, only in learnMore", () => {
    const plan = buildPlan(input(DEV_CONCERNS, 60, 5000, { startTiers: { "fine-lines": 3 } }), devCatalogue, NOW);
    const tier4 = devCatalogue.entries.filter((e) => e.educationOnly).map((e) => e.id);
    expect(plan.steps.some((s) => tier4.includes(s.entryId))).toBe(false);
    expect(plan.learnMore.sort()).toEqual(tier4.sort());
  });

  it("only lists learnMore for the concerns asked about", () => {
    const plan = buildPlan(input(["breakouts"]), devCatalogue, NOW);
    expect(plan.learnMore).toEqual(["example-light-treatment-explainer"]);
  });

  it("adds tier 3 as a step with its safety note and leads with the professional when asked", () => {
    const plan = buildPlan(
      { concerns: [concern("redness", { seeAProfessional: true })], constraints: { minutesPerDay: 10, budgetGBP: 100 } },
      devCatalogue,
      NOW,
    );
    expect(plan.leadsWithProfessional).toBe(true);
    const pro = plan.steps.find((s) => s.tier === 3);
    expect(pro?.safetyNotes).toMatch(/Jade/);
    expect(pro?.why).toContain("GP or a dermatologist");
  });

  it("keeps the professional step ahead of everything when the budget is tight", () => {
    const plan = buildPlan(
      {
        concerns: [concern("redness", { seeAProfessional: true }), concern("dry-skin")],
        constraints: { minutesPerDay: 10, budgetGBP: 70 },
      },
      devCatalogue,
      NOW,
    );
    expect(plan.steps.some((s) => s.entryId === "example-pro-redness-review")).toBe(true);
  });

  it("says out loud when a professional step cannot be afforded", () => {
    const plan = buildPlan(
      { concerns: [concern("redness", { seeAProfessional: true })], constraints: { minutesPerDay: 10, budgetGBP: 0 } },
      devCatalogue,
      NOW,
    );
    expect(plan.leadsWithProfessional).toBe(true);
    expect(plan.fit?.dropped.map((d) => d.entryId)).toContain("example-pro-redness-review");
  });

  it("does not lead with a professional by default", () => {
    expect(buildPlan(input(DEV_CONCERNS), devCatalogue, NOW).leadsWithProfessional).toBe(false);
  });

  it("handles empty concerns", () => {
    const plan = buildPlan(input([]), devCatalogue, NOW);
    expect(plan.steps).toEqual([]);
    expect(plan.learnMore).toEqual([]);
    expect(plan.totalMinutesPerDay).toBe(0);
    expect(plan.totalCostGBP).toBe(0);
    expect(plan.checkInAfterDays).toBe(14);
    expect(plan.fit?.fitsEverything).toBe(true);
    expect(shoppingList(plan)).toEqual({ groups: [], totalGBP: 0, itemCount: 0 });
  });

  it("reports an unknown concern id instead of throwing", () => {
    const plan = buildPlan(input(["not-a-concern", "dullness"]), devCatalogue, NOW);
    expect(plan.fit?.unknownConcerns).toEqual(["not-a-concern"]);
    expect(plan.fit?.uncoveredConcerns).toEqual(["not-a-concern"]);
    expect(plan.fit?.fitsEverything).toBe(false);
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.concerns.map((c) => c.id)).toEqual(["not-a-concern", "dullness"]);
  });
});

describe("dedupe, ordering and periods", () => {
  it("merges steps shared by several concerns", () => {
    const plan = buildPlan(input(["uneven-tone", "fine-lines"]), devCatalogue, NOW);
    const shade = plan.steps.filter((s) => s.entryId === "example-shade-habit");
    expect(shade).toHaveLength(1);
    expect(shade[0].concerns).toEqual(["uneven-tone", "fine-lines"]);
    const ids = plan.steps.map((s) => s.entryId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("de-duplicates repeated concerns", () => {
    const once = buildPlan(input(["dullness"]), devCatalogue, NOW);
    const twice = buildPlan(input(["dullness", "dullness"]), devCatalogue, NOW);
    expect(twice.steps).toEqual(once.steps);
  });

  it("orders gentlest rung first, then morning, any, evening", () => {
    const plan = buildPlan(input(DEV_CONCERNS, 60, 1000, { startTiers: { "dry-skin": 1, redness: 2 } }), devCatalogue, NOW);
    const tiers = plan.steps.map((s) => s.tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    const order = { morning: 0, any: 1, evening: 2 } as const;
    for (const t of [0, 1, 2] as const) {
      const periods = plan.steps.filter((s) => s.tier === t).map((s) => order[s.period]);
      expect(periods).toEqual([...periods].sort((a, b) => a - b));
    }
  });

  it("assigns periods by the documented rule", () => {
    const e = (id: string, tier: 0 | 1 | 3 = 0, minutesPerDay = 2) =>
      periodFor({ id, name: `EXAMPLE ${id}`, tier, minutesPerDay });
    expect(e("example-daily-sunscreen", 1)).toBe("morning");
    expect(e("example-shade-habit")).toBe("morning");
    expect(e("example-sleep-wind-down")).toBe("evening");
    expect(e("example-clean-pillowcase")).toBe("evening");
    expect(e("example-water-habit")).toBe("any");
    expect(e("example-pro-tone-review", 3, 0)).toBe("any");
    expect(e("example-sunscreen", 3)).toBe("any");
  });

  it("copies entry details onto each step", () => {
    const plan = buildPlan(input(["uneven-tone"], 60, 500, { startTiers: { "uneven-tone": 2 } }), devCatalogue, NOW);
    const step = plan.steps.find((s) => s.entryId === "example-tone-active")!;
    expect(step).toMatchObject({ name: "EXAMPLE tone-evening active", tier: 2, minutesPerDay: 3, costGBP: 30 });
    expect(step.safetyNotes).not.toBe("");
  });
});

describe("totals and check-in", () => {
  it("sums minutes and cost", () => {
    const plan = buildPlan(input(DEV_CONCERNS, 60, 1000), devCatalogue, NOW);
    expect(plan.totalMinutesPerDay).toBe(plan.steps.reduce((n, s) => n + s.minutesPerDay, 0));
    expect(plan.totalCostGBP).toBeCloseTo(plan.steps.reduce((n, s) => n + s.costGBP, 0), 5);
  });

  it("checks in after the longest daysToChange, floored at 7 and capped at 42", () => {
    const slow = mini(entry({ id: "example-slow", tier: 0, daysToChange: 200 }));
    const quick = mini(entry({ id: "example-quick", tier: 0, daysToChange: 1 }));
    const mid = mini(entry({ id: "example-mid", tier: 0, daysToChange: 30 }));
    expect(buildPlan(input(["c1"]), slow, NOW).checkInAfterDays).toBe(42);
    expect(buildPlan(input(["c1"]), quick, NOW).checkInAfterDays).toBe(7);
    expect(buildPlan(input(["c1"]), mid, NOW).checkInAfterDays).toBe(30);
  });
});

describe("determinism", () => {
  it("gives the same plan for the same input and time", () => {
    const a = buildPlan(input(DEV_CONCERNS, 8, 25), devCatalogue, NOW);
    const b = buildPlan(input(DEV_CONCERNS, 8, 25), devCatalogue, NOW);
    expect(b).toEqual(a);
    expect(a.createdAt).toBe("2026-12-14T09:00:00.000Z");
  });

  it("does not change its input", () => {
    const i = input(DEV_CONCERNS, 8, 25);
    const copy = JSON.parse(JSON.stringify(i)) as typeof i;
    buildPlan(i, devCatalogue, NOW);
    expect(i).toEqual(copy);
  });
});

describe("guardrails on every why string", () => {
  const catalogues: [string, Catalogue][] = [
    ["dev", devCatalogue],
    ["seed", seedCatalogue],
  ];
  const concernsFor = (c: Catalogue) => [...new Set(c.entries.flatMap((e) => e.concerns))];

  for (const [name, cat] of catalogues) {
    it(`passes for every step in the ${name} catalogue, at every rung`, () => {
      const ids = concernsFor(cat);
      let checked = 0;
      for (const start of [0, 1, 2, 3] as const) {
        const startTiers = Object.fromEntries(ids.map((id) => [id, start]));
        for (const pro of [false, true]) {
          const plan = buildPlan(
            {
              concerns: ids.map((id) => concern(id, { seeAProfessional: pro })),
              constraints: { minutesPerDay: 500, budgetGBP: 100000 },
              startTiers,
            },
            cat,
            NOW,
          );
          for (const step of plan.steps) {
            checked += 1;
            expect(checkGuardrails(step.why), `${step.entryId}: ${step.why}`).toEqual({ ok: true, violations: [] });
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    });
  }

  it("falls back to safe wording when a catalogue description would break a rule", () => {
    const cat = mini(entry({ id: "example-bad", tier: 0, description: "Hides your flaws before it gets worse." }));
    const plan = buildPlan(input(["c1"]), cat, NOW);
    expect(checkGuardrails(plan.steps[0].why).ok).toBe(true);
    expect(plan.steps[0].why).not.toMatch(/flaw/);
  });

  it("adds the not medical advice note when the wording talks about skin", () => {
    const plan = buildPlan(input(["dry-skin"]), devCatalogue, NOW);
    expect(plan.steps[0].why).toContain("not medical advice");
  });
});

describe("works with the seed catalogue too", () => {
  it("builds a plan, a shopping list and a placeholder flag", () => {
    const ids = [...new Set(seedCatalogue.entries.flatMap((e) => e.concerns))];
    const plan = buildPlan(input(ids, 30, 500), seedCatalogue, NOW);
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.steps.every((s) => s.tier <= 3)).toBe(true);
    expect(isPlaceholderCatalogue(seedCatalogue)).toBe(true);
  });
});

describe("shoppingList", () => {
  it("groups paid steps by rung with subtotals and a total, leaving free habits out", () => {
    const plan = buildPlan(
      input(DEV_CONCERNS, 60, 1000, { startTiers: { "dry-skin": 1, dullness: 1, "dark-circles": 2 } }),
      devCatalogue,
      NOW,
    );
    const list = shoppingList(plan);
    expect(list.groups.map((g) => g.tier)).toEqual([...list.groups.map((g) => g.tier)].sort());
    expect(list.groups.every((g) => g.items.every((i) => i.costGBP > 0))).toBe(true);
    expect(list.itemCount).toBe(plan.steps.filter((s) => s.costGBP > 0).length);
    expect(list.totalGBP).toBeCloseTo(plan.totalCostGBP, 5);
    for (const g of list.groups) {
      expect(g.subtotalGBP).toBeCloseTo(g.items.reduce((n, i) => n + i.costGBP, 0), 5);
    }
  });

  it("is empty for a habits only plan", () => {
    const plan = buildPlan(input(["dry-skin"], 60, 0), devCatalogue, NOW);
    expect(shoppingList(plan).itemCount).toBe(0);
  });
});

describe("isPlaceholderCatalogue", () => {
  it("passes through the catalogue flag", () => {
    expect(isPlaceholderCatalogue(devCatalogue)).toBe(true);
    expect(isPlaceholderCatalogue({ ...devCatalogue, placeholder: false })).toBe(false);
  });
});

describe("useSpare: raising a slider adds steps", () => {
  const ids = (p: ReturnType<typeof buildPlan>) => p.steps.map((s) => s.entryId);

  it("off by default: more time and budget change nothing", () => {
    const small = buildPlan(input(["dry-skin"], 20, 30), activeCatalogue, NOW);
    const big = buildPlan(input(["dry-skin"], 30, 150), activeCatalogue, NOW);
    expect(ids(big)).toEqual(ids(small));
  });

  it("on: more time and budget only ever add steps, and never break the sliders", () => {
    const grid = [[5, 0], [10, 30], [20, 60], [30, 150]] as const;
    let previous: string[] = [];
    for (const [minutes, budget] of grid) {
      const plan = buildPlan(input(["dry-skin", "dark-circles"], minutes, budget, { useSpare: true }), activeCatalogue, NOW);
      expect(plan.totalMinutesPerDay).toBeLessThanOrEqual(minutes);
      expect(plan.totalCostGBP).toBeLessThanOrEqual(budget);
      expect(plan.steps.every((s) => s.tier <= 2)).toBe(true);
      expect(ids(plan)).toEqual(expect.arrayContaining(previous.filter((id) => plan.steps.some((s) => s.entryId === id))));
      expect(plan.steps.length).toBeGreaterThanOrEqual(previous.length);
      previous = ids(plan);
    }
  });

  it("on: a big budget gives more than the gentlest plan", () => {
    const base = buildPlan(input(["dry-skin", "dark-circles"], 30, 150), activeCatalogue, NOW);
    const full = buildPlan(input(["dry-skin", "dark-circles"], 30, 150, { useSpare: true }), activeCatalogue, NOW);
    expect(full.steps.length).toBeGreaterThan(base.steps.length);
  });

  it("on: never adds education only, tier 3 or tier 4 steps", () => {
    const plan = buildPlan(input(["dark-circles", "fine-lines"], 30, 500, { useSpare: true }), activeCatalogue, NOW);
    expect(plan.steps.every((s) => s.tier <= 2)).toBe(true);
  });

  it("on: respects startTiers on a rebuild", () => {
    const plan = buildPlan(input(["dry-skin"], 30, 150, { useSpare: true, startTiers: { "dry-skin": 2 } }), activeCatalogue, NOW);
    expect(plan.steps.every((s) => s.tier >= 2)).toBe(true);
  });
});
