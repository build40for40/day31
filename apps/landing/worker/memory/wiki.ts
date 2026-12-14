import { recall, renderRecall } from "./recall";
import { REFERENCE } from "./reference";
import { ToolError } from "./types";
import { deleteFile, listFiles, londonDate, londonTime, readFile, rebuildLinks, writeFile, type Page } from "./vault";
import { resolveLink, rewriteLinks } from "./wikilinks";

export const WIKI = "wiki/";
export const SCHEMA_MD = "wiki/SCHEMA.md";
export const INDEX_MD = "wiki/index.md";
export const LOG_MD = "wiki/log.md";
const PINNED = [SCHEMA_MD, INDEX_MD, LOG_MD];

export const MAX_PAGES = 200;
export const MAX_PAGE_CHARS = 12_000;
export const MAX_LOG_ENTRIES = 200;
const MAX_PATH_CHARS = 120;
const MAX_SUMMARY_CHARS = 200;
const PAGE_PATH = /^wiki\/(?:[a-z0-9][a-z0-9-]*\/){0,3}[A-Za-z0-9][A-Za-z0-9-]*\.md$/;

export const LOG_START = "# Log\n\nEvery change to this wiki, newest last. The app writes it: nobody edits it.\n";

/**
 * The wiki as the model sees it during one pass: reads come from the stored pages, and writes collect here until the brain
 * commits them all in one transaction. A pass that fails leaves the stored wiki exactly as it was.
 */
export class Wiki {
  private readonly changes = new Map<string, string | null>();

  constructor(
    private readonly sql: SqlStorage,
    private readonly reference: Page[] = REFERENCE,
    private readonly recallStrategy?: string,
  ) {}

  read(path: string): string {
    const at = resolveLink(path) ?? "";
    const body = this.reference.find((p) => p.path === at)?.body ?? this.body(at);
    if (body === null) throw new ToolError(`There's no page at ${at || "that path"}.`);
    return body;
  }

  list(folder: string): Page[] {
    const prefix = folder.trim().replace(/^\/+|\/+$/g, "");
    return this.all().filter((p) => !prefix || p.path.startsWith(`${prefix}/`));
  }

  /** Searches the stored pages and the reference notes. A page this pass removed is left out. */
  async search(query: string): Promise<string> {
    const hits = await recall(this.sql, query, this.recallStrategy);
    return renderRecall(hits.filter((hit) => hit.source !== "note" || this.body(hit.ref) !== null));
  }

  write(path: string, body: string): void {
    const at = this.writable(path);
    if (body.length > MAX_PAGE_CHARS) {
      throw new ToolError(`A page can be at most ${MAX_PAGE_CHARS} characters. Split it into linked pages.`);
    }
    const held = neverStore(body);
    if (held) throw new ToolError(`That looks like ${held}, which is never kept. Leave it out.`);
    if (this.body(at) === null && this.pages().length >= MAX_PAGES) {
      throw new ToolError(`The wiki is full at ${MAX_PAGES} pages. Merge or remove some first.`);
    }
    this.changes.set(at, body);
  }

  edit(path: string, oldText: string, newText: string): void {
    const at = this.writable(path);
    const body = this.read(at);
    const count = oldText ? body.split(oldText).length - 1 : 0;
    if (count !== 1) {
      throw new ToolError(
        count
          ? `That text is on ${at} ${count} times. Include more around it so it's there once.`
          : `That text isn't on ${at}. Read the page and copy it exactly.`,
      );
    }
    this.write(at, body.replace(oldText, () => newText));
  }

  /** Moves a page and points every link to it at its new path. */
  move(from: string, to: string): void {
    const src = this.movable(from);
    const dst = this.movable(to);
    const body = this.read(src);
    if (this.body(dst) !== null) throw new ToolError(`There's already a page at ${dst}.`);
    this.changes.set(dst, body);
    this.changes.set(src, null);
    for (const page of this.pages().filter((p) => p.path !== LOG_MD)) {
      const next = rewriteLinks(page.body, src, dst);
      if (next !== page.body) this.changes.set(page.path, next);
    }
  }

  remove(path: string): void {
    const at = this.movable(path);
    this.read(at);
    this.changes.set(at, null);
  }

  /** What this pass changed: a body, or null for a page removed. */
  changed(): [string, string | null][] {
    return [...this.changes];
  }

  /** Every wiki page with this pass's changes applied, by path. */
  pages(): Page[] {
    const merged = new Map(listFiles(this.sql, WIKI).map((p) => [p.path, p.body]));
    for (const [path, body] of this.changes) {
      if (body === null) merged.delete(path);
      else merged.set(path, body);
    }
    return [...merged].sort(([a], [b]) => a.localeCompare(b)).map(([path, body]) => ({ path, body }));
  }

  private all(): Page[] {
    return [...this.pages(), ...this.reference];
  }

  private body(path: string): string | null {
    return this.changes.has(path) ? (this.changes.get(path) ?? null) : readFile(this.sql, path);
  }

  private writable(path: string): string {
    const at = resolveLink(path) ?? "";
    if (at.length > MAX_PATH_CHARS || !PAGE_PATH.test(at)) {
      throw new ToolError(
        `${at || "That"} isn't a page you can write. Pages live under wiki/, in lowercase-hyphenated folders at most three deep, and end in .md.`,
      );
    }
    if (at === LOG_MD) throw new ToolError(`${LOG_MD} is written by the app. Say what you changed in your last reply instead.`);
    return at;
  }

  private movable(path: string): string {
    const at = this.writable(path);
    if (PINNED.includes(at)) throw new ToolError(`${at} has to stay where it is.`);
    return at;
  }
}

/** What a body holds that is never kept, if anything. A backstop for the prompt's rules, not a filter that catches everything. */
export function neverStore(body: string): string | null {
  if (/[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}/i.test(body)) return "an email address";
  const phone = [...body.matchAll(/\+?\d[\d -]{8,}\d/g)].some(
    ([run]) => !/^\d{4}-\d{2}-\d{2}\b/.test(run) && run.replace(/\D/g, "").length >= 10,
  );
  return phone ? "a phone number" : null;
}

export interface Commit {
  op: "ingest" | "lint" | "person";
  actor: string;
  /** One short line on what changed, for the log. */
  summary: string;
  now: string;
}

/** Saves everything a pass changed as versions by one actor, adds its entry to the log and rebuilds the links. Returns the paths it changed. */
export function commit(sql: SqlStorage, wiki: Wiki, { op, actor, summary, now }: Commit): string[] {
  const changed = wiki.changed();
  for (const [path, body] of changed) {
    if (body === null) deleteFile(sql, path, now, actor);
    else writeFile(sql, path, body, now, actor);
  }
  const paths = changed.map(([path]) => path);
  appendLog(sql, `${op} | ${logLine(summary)}`, paths, now, actor);
  rebuildLinks(sql);
  return paths;
}

/** Adds one entry to the end of the log, keeping the newest entries. The only way anything reaches the log. */
export function appendLog(sql: SqlStorage, title: string, paths: string[], now: string, actor: string): void {
  const entry = [`## [${londonDate(now)} ${londonTime(now)}] ${title}`, ...paths.map((path) => `- ${path}`)].join("\n");
  const [head, ...entries] = (readFile(sql, LOG_MD) ?? LOG_START).trimEnd().split(/\n\n(?=## \[)/);
  writeFile(sql, LOG_MD, `${[head, ...[...entries, entry].slice(-MAX_LOG_ENTRIES)].join("\n\n")}\n`, now, actor);
}

function logLine(summary: string): string {
  const line = summary.replace(/\s+/g, " ").trim().slice(0, MAX_SUMMARY_CHARS);
  if (!line) return "No summary given.";
  return neverStore(line) ? "Summary left out: it looked like contact details." : line;
}

/** What code can see is wrong with the wiki's shape, for the lint pass to fix. The model judges the rest. */
export function lintReport(sql: SqlStorage): string {
  const pages = listFiles(sql, WIKI).map((p) => p.path);
  const links = sql.exec<{ src: string; dst: string }>("SELECT src, dst FROM links ORDER BY src, dst").toArray();
  const known = new Set([...pages, ...REFERENCE.map((p) => p.path)]);
  const loose = pages.filter((path) => !PINNED.includes(path));
  const indexed = new Set(links.filter((l) => l.src === INDEX_MD).map((l) => l.dst));
  const linkedTo = new Set(links.filter((l) => l.src !== INDEX_MD).map((l) => l.dst));
  const list = (title: string, items: string[]) => `## ${title}\n\n${items.length ? items.map((i) => `- ${i}`).join("\n") : "None."}`;
  return [
    `The wiki has ${pages.length} of at most ${MAX_PAGES} pages.`,
    list(
      "Missing from the index",
      loose.filter((path) => !indexed.has(path)),
    ),
    list(
      "No other page links here",
      loose.filter((path) => !linkedTo.has(path)),
    ),
    list(
      "Links to pages that don't exist",
      links.filter((l) => !known.has(l.dst)).map((l) => `${l.src} links to ${l.dst}`),
    ),
  ].join("\n\n");
}
