# Day 31

Day 31 of 40 for 40, built live on Twitch on Monday 14 December 2026. Today is a guest day: a beauty product anchored on a "mirror on the wall" concept for young professional women. Work is tracked on the Superthread `day31` board.

- **Form factor:** Web app (web page with camera as MVP; physical smart mirror considered later).
- **Live at:** https://build40for40.com/day31/.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

## Layout

A pnpm workspace, so the day can add artifacts without restructuring.

- `apps/landing`: the Mirror web app (which is also the landing page) and unified `day31` Cloudflare Worker. Built with Vite + React + TypeScript (`dist/day31/` static assets), WorkOS AuthKit JWT verification (`/day31/api/*`), and the SQLite-backed `MirrorMemory` Durable Object (`worker/memory/`).
- Free text concerns: the concern picker has a "Tell me in your own words" box (typed, or dictated with the browser's Web Speech API). `apps/landing/src/lib/concerns/freeText.ts` maps it offline to catalogue ids using `synonyms.ts` (edit that when the catalogue changes). Everyone gets the Claude route `POST /day31/api/concerns/map` (`worker/concerns/map.ts`; guests are rate limited), which 503s without a key and falls back to the offline mapper. It answers `{ ids, seeAProfessional, priorities, reflection?, clarify? }`: ids ranked, a guardrail checked kind line, and one gentle follow up question when the words are ambiguous (answering it re-runs the mapper on the combined text). There is no list of concerns to browse: what was understood shows as removable tags. Text is never stored or logged.
- The plan brain: Claude alone writes the plan (Samira's call, 14 Dec): every step, how the person's time and budget are used, and the morning and evening routine. Guests go through the same rate limit as the mapper (10 requests a minute). `POST /day31/api/plan/build` (`apps/landing/worker/plan/`; `/plan` and `/plan/accept` are the accepted plan routes in `worker/memory`) takes `{ concerns: [{ id, label, seeAProfessional, confidence? }], constraints: { minutesPerDay, budgetGBP } }` (ids must be real catalogue concerns, at most 12, sliders clamped to 0 to 30 minutes and £0 to £150) plus optional `words`, `priorities` and `reflection`, and answers `{ plan: Plan, note?, summary? }`. The schema has Claude author up to 8 `steps` (`name`, `why`, `kind` habit|product|active, `minutesPerDay`, `costGBP`, `period` morning|evening|any, `safetyNote` for actives), a `summary`, `checkInAfterDays` and `learnMore` (education only catalogue ids, never steps). The prompt tells it to use the sliders well (generous means a fuller plan, small means a short one, never over either) and carries the NEVER rules. The catalogue is NOT the source of steps any more: it only supplies the one vetted tier 3 "see a professional" pointer a flagged concern always leads with, and the education only learnMore entries. `validatePlanAnswer` trusts nothing: banned wording drops a step, an active with no safety note is dropped, clashing actives (two exfoliating acids, a retinoid with an acid) and more than two actives are dropped lowest value first (`clash.ts`), numbers are clamped, time and budget are enforced by dropping the lowest value steps, sunscreen stays in the morning and acids in the evening, every why, note and summary goes through `checkGuardrails`, and every step carries `origin: 'mirror'` with id `mirror-<slug>`. Any failure (no key, timeout, bad answer, guest rate limit) is a 503, and a guest with no rate limiter bound gets a 401. In the app, `usePlan` shows a calm loading state ("The mirror is building your plan"), then Claude's plan. When the sliders move, the previous Claude plan stays (dimmed) until the new one arrives, and the catalogue plan never flashes in between (`src/lib/plan/choose.ts`). Only when Claude fails does it show the catalogue plan from `@day31/plan` `buildPlan`, a HIDDEN FALLBACK, with the honest line "This is the standard plan. The mirror could not personalise it just now." The routine rail holds its previous rows while the first plan loads. Nothing is stored or logged.
- Jade's catalogue and `buildPlan` are kept but are never the preferred path, never shown first and never labelled as Jade's. The safety rails are not her logic and stay: `worker/plan/own.ts` holds the hard NEVER lists (no prescription medicines, procedures or injectables, named brands, diagnoses, cure claims, fear or comparison) in the prompt and in the validator. Jade should review the banned lists and the wording before this goes live. The evals harness skips the catalogue id checks for `mirror-` steps but still runs time, budget, clash, guardrail wording and professional pointer invariants.
- `packages/catalogue`: `@day31/catalogue`, the ladder catalogue (card 5): types and validator card 6 imports, a CSV to `catalogue.json` converter, and `JADE-GUIDE.md` for the content author. Run `pnpm --filter @day31/catalogue convert <in.csv> <out.json>`.
- `packages/plan`: `@day31/plan`, the plan builder (card 6): `buildPlan(input, catalogue)` and `shoppingList(plan)`, plain rules in its README. The app picks its catalogue from `@day31/catalogue/active`, the one place to point at Jade's real catalogue instead of the dummy dev one.
- `packages/evals`: `@day31/evals`, evals for the mirror's brain: about 185 original cases in the voice of reviews, Reddit style threads and forums (never real posts), a runner with `offline`, `claude` and `compare` modes, and a manual `evals.yml` workflow. Real examples go in the gitignored `packages/evals/local/`. See its README; Claude runs cost API credits.
- `docs/architecture.md`: the architecture brief (format, mirror UI layout, TBC vision/analysis decisions, and stretch goals).
- `apps/`, `workers/` and `packages/`: where the day's other apps, Workers and shared code go.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`. A new dependency with an install script needs an entry under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- `pnpm dev`: the landing page at http://localhost:8787/day31/.
- `pnpm run deploy`: deploy the landing page as the `40for40` wrangler profile. CI does this on every push to `main`.
- Run wrangler as `pnpm --filter landing wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. PRs get a preview link in a comment once the Worker exists, which is after the first deploy. Pushes to `main` deploy the landing page. Deploys use the `CLOUDFLARE_API_TOKEN` organisation secret, and pass the `ANTHROPIC_API_KEY` organisation secret on to the Worker so the Claude routes work (a missing key leaves the Worker alone and those routes answer 503).

## Who's doing what

The units of work are cards 1 to 12 on the Superthread `day31` board.

- **First 10 minutes, everyone:** agree the shared `Concern` (analysis output, plan input) and `Plan` (plan output, read by the results screen and the routine) types in one TypeScript file.
- **Samira with Jade (today's guest):** Samira briefs Jade on the ladder catalogue (card 5), building the plan (card 6) and the mirror's personality, wording and guardrails (card 10), then they work on them together.
- **Lawrence, camera side (`apps/landing`):** guided scan (card 1), an oval guide then the MediaPipe face mesh (card 2), and the results screen (card 8).
- **Ben, server side (`workers/memory`):** the Claude vision analysis route (card 4), saving photos (card 3), and writing the accepted plan into routines (card 9).
- **Last 30 minutes, everyone:** hook it up end to end (scan, analyse, plan, results, routine), deploy, then a demo run with Jade as the face.

If time runs short, cut in this order: the MediaPipe mesh, the time and budget sliders (card 7), then fall back to the user picking their own concerns if analysis isn't working. Cards 11 and 12 are off today.

## The problem

Target user is defined by need rather than demographic: anyone who wants to boost their physical confidence or aesthetic, anchored on a narrow archetype of a young professional woman (where awareness of appearance and skincare tends to start). Ethnic minority users are especially underserved by mainstream beauty content and YouTube makeup tutorials that don't speak to them.

As people age, makeup shifts from creative expression to something preventative or covering, driven by societal pressure, comparison culture (Instagram), and shifting norms (blowouts, eyebrow tattooing, Botox, GLP-1s). That creates a tension between wanting to look youthful and knowing it is okay to age ("where's your line?"). Beauty choices should come from empowerment rather than fear, meeting people where they are with education and non-invasive alternatives first rather than pushing injectables.

## What we're building

A "mirror on the wall" web app used during morning or night skincare and makeup rituals: a camera check-in and daily photo journal paired with a routine to-do list, showing before-and-after progress and course-correcting based on subsequent days' photos.

## From the brief and plan

Pulled from Superthread page 237 ("Day 31 - plan and brief").

- **MVP (foundation first):**
  - Start as a web page with a camera (considering a physical mirror later).
  - Routine to-do list plus daily photo journal with a before-and-after state, course-correcting based on the next days' photos.
  - Cadence: capture daily photos for data, but surface results only weekly or biweekly to avoid preoccupation.
- **Key themes and decisions made:**
  - Start from the problem rather than presupposing the solution.
  - Narrow the archetype (young professional woman) so the product is specific, while explicitly serving ethnic minority users who are underserved by generic tutorials.
  - Empowerment over fear: challenge why you want a beauty change, pair external care with reframing/stoicism (lines as tree rings or autumn, scars as expressions of life, gratitude exercises).
  - Do not push injectables: offer alternatives to try first, check in later if the concern persists, and educate on safety and long-term consequences (minimal last step only).
  - The group leaned toward the **reframe lane** ("you're beautiful with what you have"), with quick wins potentially coming from trending looks.
  - Pricing analogy noted: free tracking tier plus paid AI tier (like a baby sleep app).
- **Open questions:**
  - What a dedicated mirror does that a webcam or phone does not (fixed place and lighting like a weighing scale, ring light, real-time input/output).
  - Exact age range for the young professional woman archetype.
- **Stretch goals / later directions on the same foundation:**
  - **The look:** pick trending looks (e.g. winter glam) and guide how to do them on the mirror.
  - **Reframe and retrain:** affirmation and gratitude exercises plus community around thinking differently about beauty.
  - **Beauty mark ("You Are [name]"):** turn an imperfection into a feature and build the look around it (note: needs evals and is heavier to build).
  - **Au naturale:** input time and budget, see a projected result, get a daily set list.
  - **Escalation route / injectables:** try a cream first, check in later, optionally contact a professional online, with education on body prep and long-term consequences.
  - **Other brainstormed ideas:** Clueless wardrobe picker / hair-first look builder, face training workout mirror, no-makeup photo angles, doppelganger / archetypes & golden ratio to minimise change, parents' historical / vintage looks.
- **Next steps:**
  - Build the foundation first (to-do list + daily photo journal with before/after and course correction), then layer divide-and-conquer expressions (reframe, the look, au naturale, injectables, beauty mark) on top.

## Decided

- Start the MVP as a camera-enabled web app, not hardware.
- The web app, WorkOS AuthKit API, and per-person `MirrorMemory` SQLite Durable Object all run in a single Cloudflare Worker (`day31` in `apps/landing`, mounted at `build40for40.com/day31/`).
- Full-screen mirrored webcam UI with a calm stock image until the user approves camera access, and minimalist writing placed on the sides so it never overlaps the face.
- Build the routine to-do list + daily photo journal foundation before adding separate feature lanes.
- Background blur behind side-rail text is a future stretch goal; face tracking/overlay training and face analysis remain TBC (see `docs/architecture.md`).
