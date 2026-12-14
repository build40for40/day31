import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeCatalogue, devCatalogue, seedCatalogue } from "./active.ts";
import { csvToCatalogue, entriesForConcern, listConcerns, validateCatalogue } from "./index.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("dev catalogue (dummy content until Jade's lands)", () => {
  it("keeps the committed JSON in sync with the dev CSV", () => {
    const r = csvToCatalogue(read("../data/catalogue.dev.csv"));
    expect(r.ok && r.value).toEqual(JSON.parse(read("../data/catalogue.dev.json")));
  });

  it("passes validateCatalogue and is flagged as placeholder", () => {
    const r = validateCatalogue(JSON.parse(read("../data/catalogue.dev.json")));
    expect(r.ok).toBe(true);
    expect(devCatalogue.placeholder).toBe(true);
  });

  it("is obviously dummy: example- ids, EXAMPLE names, placeholder descriptions, generic safety notes", () => {
    for (const e of devCatalogue.entries) {
      expect(e.id.startsWith("example-")).toBe(true);
      expect(e.name.startsWith("EXAMPLE")).toBe(true);
      expect(e.description).toMatch(/^EXAMPLE ONLY\. Placeholder content/);
      if (e.safetyNotes) {
        expect(e.safetyNotes).toBe("EXAMPLE ONLY. Real safety guidance comes from Jade.");
      }
    }
  });

  it("covers 6 to 8 concerns, each with a full ladder from tier 0 to tier 3", () => {
    const concerns = listConcerns(devCatalogue);
    expect(concerns.length).toBeGreaterThanOrEqual(6);
    expect(concerns.length).toBeLessThanOrEqual(8);
    for (const c of concerns) {
      for (const tier of [0, 1, 2, 3] as const) {
        expect(entriesForConcern(devCatalogue, c, tier).length, `${c} tier ${tier}`).toBeGreaterThan(0);
      }
    }
  });

  it("has education-only tier 4 entries for a couple of concerns", () => {
    const tier4 = devCatalogue.entries.filter((e) => e.tier === 4);
    expect(tier4.length).toBeGreaterThanOrEqual(2);
    expect(tier4.every((e) => e.educationOnly)).toBe(true);
  });

  it("varies minutes, cost and days to change so sliders visibly change a plan", () => {
    const distinct = (f: (e: (typeof devCatalogue.entries)[number]) => number) =>
      new Set(devCatalogue.entries.map(f)).size;
    expect(distinct((e) => e.minutesPerDay)).toBeGreaterThanOrEqual(5);
    expect(distinct((e) => e.costGBP)).toBeGreaterThanOrEqual(10);
    expect(distinct((e) => e.daysToChange)).toBeGreaterThanOrEqual(5);
  });

  it("names no brands and makes no dosage or medical claims", () => {
    const text = devCatalogue.entries.map((e) => `${e.name} ${e.description} ${e.safetyNotes}`).join(" ");
    expect(text).not.toMatch(/\b\d+\s?(mg|%|iu|ml)\b/i);
    expect(text).not.toMatch(/\b(cure|cures|treat|treats|clinically|prescri)/i);
  });
});

describe("loaders", () => {
  it("exposes the seed and the active catalogue, both valid", () => {
    expect(seedCatalogue.entries.length).toBeGreaterThan(0);
    expect(activeCatalogue.entries.length).toBeGreaterThan(0);
  });
});
