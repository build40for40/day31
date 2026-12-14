import { TIER_LABELS, type Tier } from "@day31/catalogue";
import type { ConcernId, Plan } from "@day31/journey";

export interface ShoppingItem {
  entryId: string;
  name: string;
  costGBP: number;
  concerns: ConcernId[];
}

export interface ShoppingGroup {
  tier: Tier;
  /** From the catalogue's tier labels, such as "Everyday products by ingredient". */
  label: string;
  items: ShoppingItem[];
  subtotalGBP: number;
}

export interface ShoppingList {
  /** Only tiers that have something to buy, gentlest first. */
  groups: ShoppingGroup[];
  totalGBP: number;
  itemCount: number;
}

const pence = (n: number) => Math.round(n * 100) / 100;

/** The steps with a cost, grouped by rung, with a total. Free habits are left out. */
export function shoppingList(plan: Plan): ShoppingList {
  const byTier = new Map<Tier, ShoppingItem[]>();
  for (const step of plan.steps) {
    if (step.costGBP <= 0) continue;
    const items = byTier.get(step.tier) ?? [];
    items.push({ entryId: step.entryId, name: step.name, costGBP: step.costGBP, concerns: [...step.concerns] });
    byTier.set(step.tier, items);
  }
  const groups: ShoppingGroup[] = [...byTier.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tier, items]) => ({
      tier,
      label: TIER_LABELS[tier],
      items,
      subtotalGBP: pence(items.reduce((sum, i) => sum + i.costGBP, 0)),
    }));
  return {
    groups,
    totalGBP: pence(groups.reduce((sum, g) => sum + g.subtotalGBP, 0)),
    itemCount: groups.reduce((n, g) => n + g.items.length, 0),
  };
}
