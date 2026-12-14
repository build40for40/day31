# @day31/plan

The plan builder (card 6). It takes the person's concerns plus their time and budget sliders, looks at the ladder catalogue, and gives back a gentle plan and a shopping list. No network, no AI: the same input always gives the same plan.

```ts
import { buildPlan, shoppingList } from "@day31/plan";
import { activeCatalogue } from "@day31/catalogue/active";

const plan = buildPlan({ concerns, constraints: { minutesPerDay: 10, budgetGBP: 30 } }, activeCatalogue);
const list = shoppingList(plan);
```

## The rules, in plain words

For Samira and Jade.

1. **Start gentle.** Every concern starts at tier 0 (habits and natural remedies). A higher rung is only used when the one below can't be: the catalogue has nothing there for that concern, or nothing there fits the person's minutes or budget. It climbs one rung at a time and never skips one. When tier 0 is usable it also adds the one cheapest everyday product (tier 1) per concern that fits, so a default plan is habits plus a small shopping list. That product ranks after the habits, so tight sliders drop it first.
2. **Climbing on purpose.** After a check-in, if the gentler rungs have had their time, rebuild with `startTiers` (for example `{ "breakouts": 1 }`) to start that concern one rung up.
3. **Tier 3 is a conversation.** It only comes in as a step when the concern looks medical (`seeAProfessional`), or when it is the rung that is left. It carries its safety note, and the plan sets `leadsWithProfessional` so the results screen opens with that.
4. **Tier 4 is never a to-do.** Education only entries go in `learnMore` and nowhere else.
5. **One step, many concerns.** If a step helps several concerns (shade helps tone and fine lines), it appears once and lists them all.
6. **Fitting the sliders.** If everything doesn't fit, it keeps the gentlest, then highest impact (helps the most concerns), then cheapest, then quickest, and drops the rest. A professional step for a medical looking concern is kept first. What was dropped is listed in `plan.fit` with the reason (minutes or budget), plus `keptShare`, so the screen can say "with 5 minutes you'll get most of this". Zero budget means free habits only.
7. **Morning or evening.** A step is "morning" if its id or name has a word like sunscreen, shade or vitamin, "evening" if it has sleep, night, pillowcase or renewal, and "any" otherwise (appointments are always "any"). Jade can steer this with the words in the name.
8. **Order.** Gentlest rung first, then morning, any, evening.
9. **Check-in.** The mirror checks back after the slowest step's days to change, never sooner than 7 days and never later than 42 (14 when the plan is empty).
10. **Wording.** Each step's `why` is a plain template using the entry's name, cost, time and description. Every `why` is run through the voice guardrails: the "not medical advice" note is added when it talks about skin, the "see your GP or a dermatologist" note when it sounds medical, and if a catalogue description would still break a rule the step falls back to a plain safe sentence.

Unknown concern ids don't crash anything: they show up in `plan.fit.unknownConcerns`.

## Demo data

`isPlaceholderCatalogue(catalogue)` is true while the catalogue is dummy content (every id starts with `example-`), so the UI can show a "demo data" badge.

## Swapping in Jade's catalogue

1. `pnpm --filter @day31/catalogue convert her.csv packages/catalogue/data/catalogue.json`
2. In `packages/catalogue/src/active.ts`, change the one `activeJson` import from `catalogue.dev.json` to `catalogue.json`.

That is all. The badge turns itself off once no id starts with `example-`.
