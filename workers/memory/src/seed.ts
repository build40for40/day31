import { rebuildLinks, writeFile } from "./vault";
import { appendLog, INDEX_MD, SCHEMA_MD } from "./wiki";

/** Starter wiki conventions for Still (Day 31 — Mirror on the Wall). */
export const STARTER_SCHEMA = `# Schema

How Still's memory wiki is laid out for this person. It's yours to evolve: when a better structure fits, or when they ask for something to be kept differently, update this page and move pages to match.

## Pages

- \`wiki/profile.md\`: skin type, undertones, sensitivities, time and budget constraints, goals, and how they like to be spoken to. One page, kept current.
- \`wiki/products.md\`: products and ingredients they love, currently use, or reacted to, with dates.
- \`wiki/reframes.md\`: thoughts, gratitude prompts, and reframes around confidence and aging that resonate with them.
- \`wiki/topics/<topic>.md\`: recurring themes, looks they enjoy, seasonal shifts, or experiments worth remembering.
- \`wiki/sessions/<yyyy-mm-dd>-<topic>.md\`: one page per conversation: what came up, what shifted, and links to pages updated.
- \`wiki/lessons.md\`: how to be a better mirror companion for them — tone, pacing, what worked and what didn't.

## Rules

- Paths are lowercase words joined by hyphens under \`wiki/\`, ending in \`.md\`.
- Link pages with wikilinks: \`[[wiki/path]]\` without \`.md\`. Every page links to at least one other, and \`wiki/index.md\` lists every page with a one-line summary.
- Date anything that changes over time ("since December 2026").
- When something new contradicts a page, update the page and note what changed rather than keeping both.
- Morning and evening routines, daily step completions, and daily journal check-ins live in the app's typed tables. Mention them where helpful, but the app's tables are the source of truth when they disagree.
- Pages edited directly by the person (actor \`person\`) reflect their own words; lint should respect them unless asked to tidy.
- Never write down a surname, home address, phone number, email address, payment details, or medical diagnoses.
`;

export const STARTER_INDEX = `# Index

Every page in this wiki, with one line on what it holds. Read this first.

- [[wiki/SCHEMA]]: how Still's memory wiki is laid out
`;

export const STARTER_PAGES = [
  { path: SCHEMA_MD, body: STARTER_SCHEMA },
  { path: INDEX_MD, body: STARTER_INDEX },
];

/** A new person's wiki: the schema, the index and the log's first entry. */
export function seedWiki(sql: SqlStorage, now: string): void {
  for (const page of STARTER_PAGES) writeFile(sql, page.path, page.body, now, "seed");
  appendLog(
    sql,
    "seed | Started Still memory wiki",
    STARTER_PAGES.map((page) => page.path),
    now,
    "seed",
  );
  rebuildLinks(sql);
}
