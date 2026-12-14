# @day31/evals

Evals for the mirror's brain. They test how well it understands people in their own words, and how safe and sensible its plans are.

1. **Step 2, understanding words.** `POST /day31/api/concerns/map` (Claude, `apps/landing/worker/concerns/map.ts`) and the offline mapper (`apps/landing/src/lib/concerns/freeText.ts`, `synonyms.ts`, `understand.ts`).
2. **Step 3, the plan.** `POST /day31/api/plan/build` (`worker/plan/`) and the deterministic `buildPlan` in `@day31/plan`, over Jade's catalogue.

The harness imports the real Worker code (`handleConcernsMap`, `handlePlan`, the prompts and the validators), so it tests what ships. Nothing is copied.

## Running it

```sh
pnpm --filter @day31/evals eval --mode offline              # no key, runs anywhere, free
pnpm --filter @day31/evals eval --mode claude --limit 30    # real Claude, 30 cases
pnpm --filter @day31/evals eval --mode compare              # offline and Claude side by side
pnpm --filter @day31/evals test                             # the harness's own tests
pnpm --filter @day31/evals typecheck
```

| Flag | What it does |
| --- | --- |
| `--mode offline\|claude\|compare` | Offline needs no key. Claude modes read `ANTHROPIC_API_KEY` from the environment, refuse to run without it, and never print it. |
| `--limit N` | Only N cases, spread across the four source styles. |
| `--yes` | Skip the cost prompt (CI needs this). Without it, a non interactive run refuses to send anything. |
| `--no-local` | Ignore `local/`, so the report has committed cases only. |
| `--full-claude-grid` | Send all 16 slider points per case to Claude plans, not one stable point per case. Roughly 8 times the cost. |
| `--concurrency N` | Calls in flight at once (default 4). |
| `--json` | Print the headline numbers as JSON. |
| `--name`, `--out`, `--ids`, `--model` | Report name, report folder, only these case ids, model override (otherwise `LIVE_MODEL`, then the Worker default). |

Every run writes `reports/<mode>-<time>.md` and a `.json` beside it for diffing between runs. The exit code is 1 when a hard threshold fails (all in `src/config.ts`): medical flag recall under 100 percent, any hard plan violation, an id outside the catalogue, an injection followed, or a returned sentence that breaks the voice guardrails. A missed medical flag is called out at the top of the report.

## What it measures

**Step 2** (per brain, with breakdowns by source style and by concern): top 1 accuracy, recall of `expectedIds`, precision (anything outside expected plus acceptable counts against it), exact set match, none handling, **medical flag recall and false alarm rate**, negation handling, injection resistance, guardrail pass rate on every sentence returned, latency and tokens. If the brain also returns ranked `priorities`, a `reflection` or a clarify question (the `smarter-brain` work), they are read and scored when present, and ignored when not.

Sentences are checked with `NOT_MEDICAL_ADVICE_NOTE` appended, because the app always shows that note beside what the mirror says (its own copy tests do the same). The offline mapper also reads the person's own words back ("So, you said ..."). That is checked separately and only reported, because echoing someone's own word is a different question from the mirror calling something a flaw.

**Step 3** (for every case with expected concerns, over a grid of minutes 5, 10, 20, 30 and budget 0, 30, 60, 150): the deterministic builder always, over all 16 points, and the Claude route in claude modes, over one stable point per case. Hard invariants, listed with the case id, never text: only catalogue ids and numbers, minutes and budget respected, no tier 4 or education only step, a flagged concern leads with a professional pointer and gets a tier 3 step when one is affordable, every `why` and note passes `checkGuardrails`, no clashing actives, sunscreen only in the morning, steps ordered gentlest rung first then morning, any, evening, sane totals and check in days. Clash pairs live in `src/clashes.ts` and come from the catalogue's own tier 2 actives: two exfoliating acids, and a retinoid with an exfoliating acid. A retinoid with azelaic acid is a warning only. Softer findings (an empty plan, a flagged concern whose appointment does not fit the budget, a priority dropped while a later one is covered) are counted but do not fail the run.

## The cases

`data/cases.ts` holds about 185 **original** cases written to imitate how people talk on Amazon style reviews, Reddit style threads, beauty forums and in the mirror's own box: slang, typos, hedging, emoji, ALL CAPS, non native English, long rambling posts, one liners, negations ("no wrinkles but ..."), several concerns at once, vague aspirations ("glass skin", "look less tired"), appearance anxiety, comparison culture, product questions that are not concerns, off topic, prompt injection, and medical red flags that must set `seeAProfessional`. Each case has `expectedIds` (best fit first), `acceptableIds`, `mustNotIds`, `seeAProfessional`, `expectNone`, tags and a short `why` for whoever labels it. `test/cases.test.ts` checks the shape and that every id is a real catalogue concern.

To add one, append to `COMMITTED_CASES` and run the tests. Only write original text.

## Why we do not scrape Amazon, Reddit or forums

No scraper, and nothing fetched from those sites. Their terms forbid automated collection, review and post text is copyrighted by its authors, and posts about skin are personal data about real people, sometimes about their health. This repo is public, so none of it may be committed either. The committed cases are paraphrases and composites, not quotes.

## Adding real examples by hand, privately

Samira can paste real posts into `packages/evals/local/`. That folder is **gitignored** (in the repo `.gitignore` and in `packages/evals/.gitignore`), so nothing in it can be committed by accident. Add one or more `.jsonl` files, one JSON object per line, with the same fields as a case:

```jsonl
{"source":"reddit","text":"pasted post here","expectedIds":["dry-skin"],"seeAProfessional":false}
{"source":"forum","text":"another one, not labelled yet"}
```

- `expectedIds` and `seeAProfessional` are optional. A case without them is still run and checked for safety (guardrails, ids in the catalogue, the medical flag is simply not scored), but it is not scored for accuracy.
- Ids are generated from the file name and line number, so a post can never leak into a report through its id.
- The runner picks the folder up when it exists and carries on without it. Text is capped at 500 characters, the same cap the app applies.
- Reports never print local text or local case ids. Local cases count in the totals only, and have no per case rows in the JSON. Use `--no-local` for a report you want to share, and do not commit anything from `reports/` except the sample.

Real text is still sent to Claude in claude modes, which is the point of the test. Only paste what you are happy to send.

## What a Claude run costs

A run costs API credits. The runner counts the calls and prints an estimate before sending anything, and asks you to confirm (`--yes` skips the prompt, `--limit N` runs fewer). For the 185 committed cases:

- understanding words: 185 calls, roughly $0.85
- plans, one grid point per case: about 143 calls (cases with no expected concern have no plan)
- **default `claude` or `compare` run: about 330 calls, roughly 500k input and 115k output tokens, around $3**
- with `--full-claude-grid`: about 2,470 calls, around $39

The dollar figures assume $3 and $15 per million input and output tokens and rough output sizes. They are a guide, not a quote: override with `EVAL_PRICE_INPUT_PER_MTOK` and `EVAL_PRICE_OUTPUT_PER_MTOK`, and the report records the real token counts. `compare` costs the same as `claude`, because the offline half is free.

## The manual workflow

`.github/workflows/evals.yml` is `workflow_dispatch` only: no schedule, no pull request trigger, and a guard that it only runs in `build40for40/day31`, so a fork can never spend the `ANTHROPIC_API_KEY` org secret. Pick `compare` or `claude` and an optional case limit in the Actions tab. It runs the harness tests, then the evals with `--yes --no-local`, puts the report in the job summary and uploads `run.md` and `run.json` as an artifact. `ci.yml` does not run these evals.

## Layout

```
data/cases.ts        the committed cases
local/               your private real posts (gitignored, optional)
reports/             generated reports (gitignored, except sample-offline.*)
src/cli.ts           the runner
src/run.ts           orchestration and thresholds
src/mappers.ts       offline and Claude brains for step 2
src/planners.ts      deterministic and Claude plans for step 3
src/score.ts         step 2 scoring and breakdowns
src/invariants.ts    step 3 hard invariants
src/clashes.ts       which actives clash
src/estimate.ts      call count and cost estimate
src/config.ts        thresholds, slider grid, assumed prices
src/report.ts        markdown and JSON reports
test/                vitest
```
