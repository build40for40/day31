# Jade's guide to the ladder catalogue

Hi Jade. This is the list of everything the mirror is allowed to recommend. The app never makes up its own advice: it only picks from what you put here. So you are writing the brain of the mirror.

You fill in a table (a Google Sheet is perfect), one row per recommendation, and hand it back. We turn it into the app's catalogue and check it for you, and anything that needs fixing comes back as a plain list like "row 12: tier 4 entries need a safety note".

## The ladder

The mirror starts at the bottom rung and only climbs when it has to. Empowerment, not fear: gentle things first.

| Tier | What goes here |
| --- | --- |
| 0 | Habits and natural remedies. Free or nearly free, low risk. |
| 1 | Everyday products, described by ingredient (never by brand). |
| 2 | Targeted actives: stronger ingredients for a specific concern. |
| 3 | See a professional: when someone should book a qualified person. |
| 4 | Procedures: explained so people are informed. The app never recommends these, and never puts them on a to-do list. |

Every concern you mention must have at least one tier 0 row. That is how the ladder always has a first step.

## The columns

Keep the columns in this order and keep the header row exactly as it is.

| Column | What to put | Example (not real) |
| --- | --- | --- |
| `id` | A short unique label: lower-case letters, numbers and hyphens, no spaces. Never change it once we are live. | `example-habit-a` |
| `name` | What the user sees. Short and friendly. | `EXAMPLE habit A` |
| `tier` | A number from 0 to 4 (see above). | `0` |
| `concerns` | Everything it helps. Separate several with a semicolon. Any wording works ("Dry skin", "dry_skin" and "dry-skin" count as the same thing). | `example-concern-a; example-concern-b` |
| `minutes_per_day` | Whole minutes a day it takes. Use 0 for one-offs like an appointment. Max 180. | `2` |
| `cost_gbp` | Typical cost in pounds to get started. Write 0 or free if it is free. | `12.50` |
| `days_to_change` | Honest days of steady use before someone would notice a change. Use 0 if it does not apply. Max 365. | `28` |
| `safety_notes` | Who should check first, who should avoid it, what to watch for. Required for tier 2, 3 and 4. Leave blank for tiers 0 and 1 if there is nothing to say. | `EXAMPLE ONLY...` |
| `description` | One or two friendly sentences: what it is and why it helps. | `EXAMPLE ONLY...` |
| `education_only` | `yes` for tier 4 (required). Leave blank or `no` for everything else. | `yes` |

Tips:

- Rows can use the same concern as many times as you like. Choose a naming style for concerns and stick to it.
- Write no brand names. Describe the ingredient or the kind of professional.
- Keep to the tone of the app: warm, honest, no fear, no "fixing" flaws.
- If a cell contains a comma, Google Sheets handles it for you when you export. You do not need to do anything.

## Examples (examples only!)

These are made-up rows to show the shape. They are not advice. Please replace them all.

| id | name | tier | concerns | minutes_per_day | cost_gbp | days_to_change | safety_notes | description | education_only |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| example-habit-a | EXAMPLE habit A | 0 | example-concern-a; example-concern-b | 2 | 0 | 14 | | EXAMPLE ONLY. A habit goes here. | no |
| example-active-a | EXAMPLE targeted active | 2 | example-concern-b | 3 | 25 | 56 | EXAMPLE ONLY. Say who should check first. | EXAMPLE ONLY. A stronger ingredient goes here. | no |
| example-procedure-a | EXAMPLE procedure | 4 | example-concern-a | 0 | 300 | 90 | EXAMPLE ONLY. Risks and recovery go here. | EXAMPLE ONLY. Explained, never recommended. | yes |

There is a ready-to-copy file with the exact headers at `data/catalogue-template.csv`. Rows whose id starts with `example-` are treated as placeholders, so the app knows it is still test content. Use your own ids (no `example-` start) for real rows.

## The rules we check for you

- Every concern has at least one tier 0 row.
- Tier 2, 3 and 4 rows have a safety note.
- Tier 4 rows are marked `education_only = yes`, and nothing else can be.
- No two rows share an id.
- Minutes, cost and days are sensible numbers.

Do not worry about getting it perfect. You get the full list of fixes in one go.

## Handing it back

1. In Google Sheets choose File, Download, Comma Separated Values (.csv). Do this for the tab with your table only.
2. Send us the file (or the sheet link and we will export it).
3. We run it through the checker. If something needs fixing you get a list with row numbers (row 1 is the header, so the first entry is row 2, matching the numbers in your sheet).
4. Once it passes, it becomes the catalogue the mirror picks from.

You can hand back a half-finished table for a first check at any time.
