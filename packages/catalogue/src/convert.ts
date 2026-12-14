import { parseConcernCell } from "./concerns.ts";
import { parseCsv } from "./csv.ts";
import {
  CATALOGUE_SCHEMA_VERSION,
  type Catalogue,
  type CatalogueEntry,
  type Result,
  type Tier,
  type ValidationIssue,
} from "./types.ts";
import { checkCatalogueRules, checkEntry, isPlaceholderCatalogue } from "./validate.ts";

/**
 * The CSV columns, in this exact order. The header row must match (case and
 * surrounding spaces are ignored).
 */
export const CSV_COLUMNS = [
  "id",
  "name",
  "tier",
  "concerns",
  "minutes_per_day",
  "cost_gbp",
  "days_to_change",
  "safety_notes",
  "description",
  "education_only",
] as const;

type Col = (typeof CSV_COLUMNS)[number];

const normHeader = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, "_");

/** "12", "12.50", "£12.50", "1,200" or "free" to a number. NaN if unreadable. */
function parseNumber(raw: string, allowFree: boolean): number {
  const s = raw.trim().toLowerCase().replace(/^£/, "").replace(/,/g, "");
  if (allowFree && s === "free") return 0;
  if (s === "" || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

function parseYesNo(raw: string): boolean | undefined {
  const s = raw.trim().toLowerCase();
  if (s === "") return false;
  if (["yes", "y", "true"].includes(s)) return true;
  if (["no", "n", "false"].includes(s)) return false;
  return undefined;
}

/**
 * Convert CSV text (as exported from the Google Sheet) into a validated
 * Catalogue. Row numbers in errors match the spreadsheet (header is row 1).
 * Collects every problem it can in one go, so Jade can fix them all at once.
 */
export function csvToCatalogue(csvText: string): Result<Catalogue> {
  let parsed;
  try {
    parsed = parseCsv(csvText);
  } catch (err) {
    return { ok: false, errors: [{ where: "file", message: (err as Error).message }] };
  }
  const { rows, rowNumbers } = parsed;
  if (rows.length === 0) {
    return { ok: false, errors: [{ where: "file", message: "the file is empty" }] };
  }

  const header = rows[0].map(normHeader);
  const headerErrors: ValidationIssue[] = [];
  CSV_COLUMNS.forEach((col, i) => {
    if (header[i] !== col) {
      headerErrors.push({
        where: "row 1",
        message: `column ${i + 1} should be "${col}" but is "${rows[0][i] ?? ""}". Columns must be in this order: ${CSV_COLUMNS.join(", ")}`,
      });
    }
  });
  if (rows[0].length > CSV_COLUMNS.length && rows[0].slice(CSV_COLUMNS.length).some((c) => c.trim())) {
    headerErrors.push({ where: "row 1", message: `there are extra columns after "${CSV_COLUMNS[CSV_COLUMNS.length - 1]}"; please remove them` });
  }
  if (headerErrors.length) return { ok: false, errors: headerErrors };

  if (rows.length === 1) {
    return { ok: false, errors: [{ where: "file", message: "there are no entries below the header row" }] };
  }

  const errors: ValidationIssue[] = [];
  const entries: CatalogueEntry[] = [];
  const rowOf: number[] = [];

  for (let r = 1; r < rows.length; r++) {
    const rowNo = rowNumbers[r];
    const where = `row ${rowNo}`;
    const cells = rows[r];
    if (cells.length > CSV_COLUMNS.length && cells.slice(CSV_COLUMNS.length).some((c) => c.trim())) {
      errors.push({ where, message: "has more cells than the template. A comma in a cell may need the cell wrapped in quotes" });
      continue;
    }
    const get = (c: Col) => (cells[CSV_COLUMNS.indexOf(c)] ?? "").trim();
    const rowErrors: string[] = [];

    const tierRaw = get("tier");
    const tier = /^[0-4]$/.test(tierRaw) ? (Number(tierRaw) as Tier) : NaN;
    if (Number.isNaN(tier)) rowErrors.push(`tier must be a whole number from 0 to 4 (got "${tierRaw}")`);

    const numeric = (col: Col, label: string, allowFree = false) => {
      const n = parseNumber(get(col), allowFree);
      if (Number.isNaN(n)) rowErrors.push(`${label} must be a number (got "${get(col)}")`);
      return n;
    };
    const minutesPerDay = numeric("minutes_per_day", "minutes per day");
    const costGBP = numeric("cost_gbp", "cost in GBP", true);
    const daysToChange = numeric("days_to_change", "days to change");

    const edu = parseYesNo(get("education_only"));
    if (edu === undefined) rowErrors.push(`education only must be yes or no (got "${get("education_only")}")`);

    const concerns = parseConcernCell(get("concerns"));
    // Hand NaN-free values to the shared checker; skip it for fields already reported.
    const candidate = {
      id: get("id"),
      name: get("name"),
      tier,
      concerns,
      minutesPerDay,
      costGBP,
      daysToChange,
      safetyNotes: get("safety_notes"),
      description: get("description"),
      educationOnly: edu ?? false,
    };
    const shared = checkEntry(candidate).filter(
      (m) =>
        !(Number.isNaN(tier) && m.startsWith("tier must")) &&
        !(Number.isNaN(minutesPerDay) && m.startsWith("minutes per day must be a number")) &&
        !(Number.isNaN(costGBP) && m.startsWith("cost in GBP must be a number")) &&
        !(Number.isNaN(daysToChange) && m.startsWith("days to change must be a number")),
    );
    for (const m of [...rowErrors, ...shared]) errors.push({ where, message: m });
    if (rowErrors.length === 0 && shared.length === 0) {
      entries.push(candidate as CatalogueEntry);
      rowOf.push(rowNo);
    }
  }

  if (errors.length === 0) {
    errors.push(...checkCatalogueRules(entries, (i) => `row ${rowOf[i]}`));
  }
  // Cross-row rules only run once every row is valid: a missing tier 0 may just
  // be sitting on a row that still has an error.
  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      schemaVersion: CATALOGUE_SCHEMA_VERSION,
      placeholder: isPlaceholderCatalogue(entries),
      entries,
    },
  };
}
