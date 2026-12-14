import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CSV_COLUMNS,
  csvToCatalogue,
  entriesForConcern,
  formatIssues,
  listConcerns,
  normaliseConcern,
  validateCatalogue,
  validateEntry,
  type CatalogueEntry,
} from "./index.ts";
import { parseCsv } from "./csv.ts";

const HEADER = CSV_COLUMNS.join(",");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const ok0 = "example-a,A,0,c1,2,0,7,,Desc,no";
function errorsOf(...rows: string[]): string {
  const r = csvToCatalogue([HEADER, ...rows].join("\n"));
  if (r.ok) throw new Error("expected errors");
  return formatIssues(r.errors);
}

describe("normaliseConcern", () => {
  it("normalises case, spaces, underscores, accents and stray punctuation", () => {
    expect(normaliseConcern(" Dry Skin ")).toBe("dry-skin");
    expect(normaliseConcern("dry_skin")).toBe("dry-skin");
    expect(normaliseConcern("Café / Glow!")).toBe("cafe-glow");
    expect(normaliseConcern("--x--")).toBe("x");
    expect(normaliseConcern("!!!")).toBe("");
  });
});

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, newlines in cells and CRLF", () => {
    const { rows } = parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n');
    expect(rows).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });
  it("skips blank rows but keeps spreadsheet row numbers", () => {
    const { rowNumbers } = parseCsv("a\n\n\nb\n");
    expect(rowNumbers).toEqual([1, 4]);
  });
  it("throws on an unclosed quote", () => {
    expect(() => parseCsv('a\n"oops')).toThrow(/closing quote/);
  });
});

describe("csvToCatalogue", () => {
  it("converts the shipped template, flagged as placeholder", () => {
    const r = csvToCatalogue(read("../data/catalogue-template.csv"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.placeholder).toBe(true);
      expect(new Set(r.value.entries.map((e) => e.tier))).toEqual(new Set([0, 1, 2, 3, 4]));
    }
  });

  it("keeps the committed seed in sync with the template", () => {
    const r = csvToCatalogue(read("../data/catalogue-template.csv"));
    expect(r.ok && r.value).toEqual(JSON.parse(read("../data/catalogue.seed.json")));
  });

  it("parses multi-value concerns, pounds signs, free and yes/no", () => {
    const csv = [
      HEADER,
      'example-a,A,0,"Dry Skin; dull_skin, dry skin",2,free,7,,Desc,',
      'example-b,B,4,dry-skin,0,"£1,200",30,Risks apply,Desc,YES',
    ].join("\n");
    const r = csvToCatalogue(csv);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.entries[0].concerns).toEqual(["dry-skin", "dull-skin"]);
      expect(r.value.entries[0].costGBP).toBe(0);
      expect(r.value.entries[1].costGBP).toBe(1200);
      expect(r.value.entries[1].educationOnly).toBe(true);
    }
  });

  it("round-trips through the JSON validator", () => {
    const r = csvToCatalogue(read("../data/catalogue-template.csv"));
    expect(r.ok && validateCatalogue(JSON.parse(JSON.stringify(r.value))).ok).toBe(true);
  });

  it("rejects an empty file and a header-only file", () => {
    expect(csvToCatalogue("").ok).toBe(false);
    expect(errorsOf()).toMatch(/no entries below the header/);
  });

  it("rejects columns in the wrong order, naming the column", () => {
    const swapped = "name,id," + CSV_COLUMNS.slice(2).join(",");
    const r = csvToCatalogue(`${swapped}\n${ok0}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(formatIssues(r.errors)).toMatch(/row 1: column 1 should be "id"/);
  });

  it("says which row and what to fix for tier 4 without a safety note", () => {
    const out = errorsOf(ok0, "example-b,B,4,c1,0,100,30,,Desc,yes");
    expect(out).toContain("row 3: tier 4 entries need a safety note");
  });

  it("requires tier 4 to be marked education only", () => {
    expect(errorsOf(ok0, "example-b,B,4,c1,0,100,30,Risks,Desc,")).toContain(
      "row 3: tier 4 entries must be marked education only",
    );
  });

  it("does not allow education only below tier 4", () => {
    expect(errorsOf("example-a,A,1,c1,2,0,7,,Desc,yes")).toContain(
      "only tier 4 entries can be education only",
    );
  });

  it("requires safety notes from tier 2", () => {
    expect(errorsOf(ok0, "example-b,B,2,c1,2,5,7,,Desc,no")).toContain(
      "row 3: tier 2 entries need a safety note",
    );
  });

  it("reports bad numbers and bad tiers by row", () => {
    const out = errorsOf(ok0, "example-b,B,9,c1,lots,-5,7,,Desc,no");
    expect(out).toContain('row 3: tier must be a whole number from 0 to 4 (got "9")');
    expect(out).toContain('row 3: minutes per day must be a number (got "lots")');
    expect(out).toContain("row 3: cost in GBP must be between 0 and 10000 (got -5)");
  });

  it("enforces numeric ranges and whole numbers", () => {
    const out = errorsOf("example-a,A,0,c1,500,0,1.5,,Desc,no");
    expect(out).toContain("minutes per day must be between 0 and 180");
    expect(out).toContain("days to change must be a whole number");
  });

  it("reports missing required text and bad ids", () => {
    const out = errorsOf(",,0,c1,1,0,1,,,no", "Bad Id,B,0,c1,1,0,1,,Desc,no");
    expect(out).toContain("row 2: id must be lower-case");
    expect(out).toContain("row 2: name is required");
    expect(out).toContain("row 2: description is required");
    expect(out).toContain("row 3: id must be lower-case");
  });

  it("requires at least one concern", () => {
    expect(errorsOf("example-a,A,0, ; ,1,0,1,,Desc,no")).toContain("at least one concern is required");
  });

  it("flags duplicate ids against the first row", () => {
    expect(errorsOf(ok0, ok0)).toContain('row 3: duplicate id "example-a" (already used at row 2)');
  });

  it("requires a tier 0 entry for every concern", () => {
    const out = errorsOf(ok0, "example-b,B,1,c1;c2,1,5,7,,Desc,no");
    expect(out).toContain('row 3: concern "c2" has no tier 0 entry');
    expect(out).not.toContain('"c1" has no tier 0');
  });

  it("reports every problem in one pass", () => {
    const r = csvToCatalogue([HEADER, "x,,0,c,1,0,1,,D,no", "y,Y,7,c,1,0,1,,D,no"].join("\n"));
    expect(r.ok === false && r.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("explains a row with too many cells", () => {
    expect(errorsOf(`${ok0},extra`)).toMatch(/more cells than the template/);
  });
});

describe("validateCatalogue / validateEntry", () => {
  const seed = JSON.parse(read("../data/catalogue.seed.json"));
  const entry = (): CatalogueEntry => structuredClone(seed.entries[0]);

  it("accepts the seed", () => {
    expect(validateCatalogue(seed).ok).toBe(true);
    expect(validateEntry(entry()).ok).toBe(true);
  });

  it("rejects non-objects, wrong version and empty entries", () => {
    expect(validateCatalogue(null).ok).toBe(false);
    expect(validateCatalogue({ ...seed, schemaVersion: 2 }).ok).toBe(false);
    expect(validateCatalogue({ ...seed, entries: [] }).ok).toBe(false);
    expect(validateEntry("nope").ok).toBe(false);
  });

  it("rejects wrong field types and unnormalised concerns", () => {
    const e = { ...entry(), tier: "0", minutesPerDay: "2", concerns: ["Dry Skin"] };
    const r = validateEntry(e);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const out = formatIssues(r.errors);
      expect(out).toMatch(/tier must be a whole number/);
      expect(out).toMatch(/minutes per day must be a number/);
      expect(out).toMatch(/not normalised/);
    }
  });

  it("applies tier 4 rules to JSON too", () => {
    const bad = { ...entry(), tier: 4, safetyNotes: "", educationOnly: false };
    const r = validateEntry(bad);
    expect(r.ok === false && formatIssues(r.errors)).toMatch(/education only[\s\S]*safety note/);
  });

  it("rejects duplicate ids and concerns lacking tier 0 in JSON", () => {
    const dup = { ...seed, entries: [seed.entries[0], seed.entries[0]] };
    const r1 = validateCatalogue(dup);
    expect(r1.ok === false && formatIssues(r1.errors)).toMatch(/duplicate id/);
    const noZero = { ...seed, entries: seed.entries.filter((e: CatalogueEntry) => e.tier !== 0) };
    const r2 = validateCatalogue(noZero);
    expect(r2.ok === false && formatIssues(r2.errors)).toMatch(/no tier 0 entry/);
  });

  it("keeps the placeholder flag honest", () => {
    const r = validateCatalogue({ ...seed, placeholder: false });
    expect(r.ok === false && formatIssues(r.errors)).toMatch(/placeholder must be true/);
  });
});

describe("queries", () => {
  const r = csvToCatalogue(read("../data/catalogue-template.csv"));
  const cat = r.ok ? r.value : (undefined as never);
  it("lists concerns and finds entries by concern and tier", () => {
    expect(listConcerns(cat)).toEqual(["example-concern-a", "example-concern-b", "example-concern-c"]);
    expect(entriesForConcern(cat, "example-concern-a", 0).map((e) => e.id)).toEqual(["example-habit-a"]);
    expect(entriesForConcern(cat, "example-concern-a").length).toBe(3);
  });
});
