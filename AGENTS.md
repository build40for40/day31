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
- The plan brain: everyone gets a plan chosen by Claude (guests through the same rate limit as the mapper, 10 requests a minute), with the catalogue as the guardrail. `POST /day31/api/plan/build` (`apps/landing/worker/plan/`; `/plan` and `/plan/accept` are the accepted plan routes in `worker/memory`) takes `{ concerns: [{ id, label, seeAProfessional, confidence? }], constraints: { minutesPerDay, budgetGBP } }` (ids must be real catalogue concerns, at most 12, sliders clamped to 0 to 30 minutes and £0 to £150) and also takes optional `words`, `priorities` and `reflection` from the free text step, and answers `{ plan: Plan, note?, summary? }` (the summary is two or three guardrail checked sentences on the approach, and a step's `period` may follow the model's suggestion only where the catalogue rule allows). The model gets `PERSONALITY_PROMPT`, the relevant catalogue entries and a JSON schema whose `entryId` is an enum of catalogue ids (education only entries are offered only for `learnMore`). It writes the "why" and picks entries, nothing else. `validatePlanAnswer` trusts nothing: unknown, duplicate or irrelevant ids are dropped, an educationOnly or tier 4 step is dropped (to learnMore) rather than rejecting the answer, clashing actives (two exfoliating acids, a retinoid with an acid) and more than two tier 2 actives are dropped lowest value first (`clash.ts`), every number, name, tier and concern is recomputed from the catalogue, the sliders are enforced by dropping the lowest value steps, a flagged concern always gets a tier 3 step first, every why and the note go through `checkGuardrails` (a failing why is replaced by the catalogue template), and the result is a normal `Plan`. If the model leaves time and budget unused, the next best tier 0 to 2 steps top the plan up, so raising a slider only adds steps. The model may also include one tier 3 pointer whenever it judges a professional would help, and may name tier 4 entries in learnMore; tier 4 is never a step. Any failure (no key, timeout, bad answer) is a 503, and a guest with no rate limiter bound gets a 401. In the app, `usePlan({ isAuthenticated, getAccessToken, refine })` always builds the deterministic `buildPlan` plan first, asks the route once the plan screen is open (and again 600ms after the sliders settle), swaps the model plan in only when it is for exactly the current concerns and sliders, and exposes `source` (`model` or `catalogue`) and `loading`. Errors keep the catalogue plan silently, and stale answers are ignored (`src/lib/plan/refine.ts`). Nothing is stored or logged.
- Plan brain, own steps (Samira's call, 14 Dec): the plan is no longer catalogue only. Claude may add up to 4 `ownSteps` (a habit, a generic product type or a mild active, each with an honest minutes and cost estimate, and a `safetyNote` for actives) beside Jade's catalogue steps, because anything Claude judges helpful for the person's words should be allowed, with time and budget still enforced. Jade's catalogue stays the preferred, vetted core: a catalogue step outranks an own step of the same tier, and own steps are labelled `origin: 'mirror'` ("The mirror's idea" in the plan screen) with ids `mirror-<slug>`. `worker/plan/own.ts` holds the hard NEVER list, in the prompt and the validator: no prescription medicines, procedures or injectables, named brands, diagnoses, cure claims, fear or comparison, and every name, why and safety note goes through `checkGuardrails` (a failing one drops the step). Names that read as an acid or retinoid become tier 2 actives and share the clash rules and the cap of two actives with the catalogue (`clash.ts`). The evals harness allows `mirror-` ids and reports them as `own-step` soft findings. Jade should review the NEVER list and the own step wording before this goes live.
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
