/**
 * Which catalogue the app uses. This is the ONE place to change when Jade's
 * real catalogue lands:
 *
 *   1. Convert her sheet:  pnpm --filter @day31/catalogue convert her.csv data/catalogue.json
 *   2. Change the ACTIVE import below from "catalogue.dev.json" to "catalogue.json".
 *
 * Nothing else needs to change: the plan builder and the screens only ever
 * receive a Catalogue, and `catalogue.placeholder` turns the "demo data" badge
 * off by itself once no id starts with "example-".
 *
 * Import this file as "@day31/catalogue/active" so the JSON is only bundled
 * by code that asks for it.
 */
import activeJson from "../data/catalogue.dev.json" with { type: "json" };
import devJson from "../data/catalogue.dev.json" with { type: "json" };
import seedJson from "../data/catalogue.seed.json" with { type: "json" };
import type { Catalogue } from "./types.ts";
import { formatIssues, validateCatalogue } from "./validate.ts";

function load(name: string, json: unknown): Catalogue {
  const result = validateCatalogue(json);
  if (!result.ok) throw new Error(`${name} is not a valid catalogue:\n${formatIssues(result.errors)}`);
  return result.value;
}

/** The dummy dev catalogue: realistic enough to try every screen. Placeholder, never for real users. */
export const devCatalogue: Catalogue = load("catalogue.dev.json", devJson);

/** The tiny template seed (example-concern-a and friends). */
export const seedCatalogue: Catalogue = load("catalogue.seed.json", seedJson);

/** What the app should use right now. Validated on load. */
export const activeCatalogue: Catalogue = load("the active catalogue", activeJson);
