import type { Catalogue } from "@day31/catalogue";

export { buildPlan, MAX_CHECK_IN_DAYS, MIN_CHECK_IN_DAYS, EMPTY_PLAN_CHECK_IN_DAYS } from "./build.ts";
export { passGuardrails, writeWhy } from "./why.ts";
export { shoppingList } from "./shopping.ts";
export type { ShoppingGroup, ShoppingItem, ShoppingList } from "./shopping.ts";
export { periodFor, MORNING_WORDS, EVENING_WORDS } from "./period.ts";

/**
 * True when the catalogue is dummy content (an id starts with "example-"), so
 * the UI can show a "demo data" badge and never present it as real advice.
 */
export function isPlaceholderCatalogue(catalogue: Catalogue): boolean {
  return catalogue.placeholder;
}
