import type Anthropic from "@anthropic-ai/sdk";
import { listRecentJournal, parseJournalInput, renderJournalSummary, type JournalEntryInput } from "./journal";
import { assertDateKey, assertPeriod, parseRoutineSteps, type RoutineStepInput } from "./routines";
import { RITUAL_PERIODS, ToolError, type RitualPeriod } from "./types";
import type { Wiki } from "./wiki";

/** Strict schemas reject `minimum`, `minLength` and friends, so limits live in descriptions and are checked at runtime. */
function tool(name: string, description: string, properties: Record<string, object>): Anthropic.Tool {
  return {
    name,
    description,
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: Object.keys(properties),
      properties,
    },
  };
}

const text = (description: string) => ({ type: "string", description });
const path = text("A page path like wiki/topics/hydration.md.");

export const WIKI_READ_TOOLS = [
  tool("wiki_read", "Read one page of the wiki, or a reference note, in full.", {
    path: text("The path, like wiki/profile.md or reference/about-still.md."),
  }),
  tool("wiki_list", "List the pages in a folder with their sizes. Empty lists everything.", {
    folder: text("A folder like wiki/topics, or empty for every page."),
  }),
  tool("wiki_search", "Find the pages, wiki or reference, that best match a few words. Use it when the index doesn't point you at a page.", {
    query: text("A few plain words. Never empty."),
  }),
];

export const WIKI_WRITE_TOOLS = [
  tool("wiki_write", "Create a page, or replace one in full.", {
    path,
    body: text("The whole page in markdown. At most 12,000 characters."),
  }),
  tool("wiki_edit", "Swap one piece of text on a page for another. The old text must be on the page exactly once.", {
    path,
    old_text: text("Text copied exactly from the page."),
    new_text: text("What replaces it. Empty deletes it."),
  }),
  tool("wiki_move", "Move or rename a page. Every link to it is updated.", {
    from: path,
    to: path,
  }),
  tool("wiki_remove", "Delete a page. Fix or remove the links to it as well.", {
    path,
  }),
];

/** Narrow tools for the typed tables + wiki reads during a live turn. */
export const LIVE_TOOLS = [
  tool("note", "Save one lasting fact or preference about the person so it gets filed in the wiki after this session. They don't see this call.", {
    fact: text("One short fact or preference, in plain words. Never empty."),
  }),
  tool("set_routine", "Replace the steps of the person's morning or evening routine in the app's records.", {
    period: { type: "string", enum: [...RITUAL_PERIODS], description: "morning or evening." },
    steps: {
      type: "array",
      description: "Ordered list of 1 to 20 routine steps.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "notes"],
        properties: {
          label: text("Short step name, 1 to 120 characters."),
          notes: text("Optional brief note (e.g. product or tip), or empty string."),
        },
      },
    },
  }),
  tool("log_routine_completion", "Mark a morning or evening routine step done or undone for a given day.", {
    date_key: text("Date as YYYY-MM-DD, or empty for today."),
    period: { type: "string", enum: [...RITUAL_PERIODS], description: "morning or evening." },
    step_id: text("The routine step id shown in the routine list, like am-cleanse."),
    completed: { type: "boolean", description: "true to mark done, false to uncheck." },
  }),
  tool("log_journal_entry", "Save a morning or evening journal reflection note (with optional mood and optional photo flag).", {
    date_key: text("Date as YYYY-MM-DD, or empty for today."),
    period: { type: "string", enum: [...RITUAL_PERIODS], description: "morning or evening." },
    note: text("Reflection note text, up to 2,000 characters."),
    mood: text("Optional short mood or feeling word, or empty string."),
    has_photo: { type: "boolean", description: "true if a photo accompanies this check-in, otherwise false." },
  }),
  tool("get_recent_journal", "Read recent morning and evening journal check-ins and the weekly reflection countdown.", {
    limit: { type: "integer", description: "Number of recent entries to return, between 1 and 30." },
  }),
  ...WIKI_READ_TOOLS,
];

/** What the ingest and lint passes can call: the whole wiki, and nothing else. */
export const MEMORY_TOOLS = [...WIKI_READ_TOOLS, ...WIKI_WRITE_TOOLS];

export interface RoutineUpdateEffect {
  period: RitualPeriod;
  steps: RoutineStepInput[];
}

export interface CompletionEffect {
  date_key: string;
  period: RitualPeriod;
  step_id: string;
  completed: boolean;
}

/** Where a turn's tool calls land. Table effects are applied atomically in the turn's transactionSync. */
export interface ToolContext {
  sql: SqlStorage;
  todayDateKey: string;
  wiki: Wiki;
  facts: string[];
  routineUpdates: RoutineUpdateEffect[];
  completions: CompletionEffect[];
  journalEntries: JournalEntryInput[];
}

export interface ToolResult {
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

/** Runs one tool call inside the Durable Object. A bad call returns an is_error result so Claude can fix it. */
export async function runTool(use: Anthropic.ToolUseBlock, allowed: readonly Anthropic.Tool[], context: ToolContext): Promise<ToolResult> {
  try {
    if (!allowed.some((t) => t.name === use.name)) throw new ToolError(`There's no tool called ${use.name}.`);
    return { tool_use_id: use.id, content: await run(use.name, (use.input ?? {}) as Record<string, unknown>, context) };
  } catch (e) {
    if (e instanceof ToolError) return { tool_use_id: use.id, content: e.message, is_error: true };
    throw e;
  }
}

function run(name: string, input: Record<string, unknown>, ctx: ToolContext): string | Promise<string> {
  const field = (key: string, canBeEmpty = false) => {
    const value = input[key];
    if (typeof value !== "string" || (!canBeEmpty && !value.trim())) {
      throw new ToolError(`${name} needs {${key}}${canBeEmpty ? "" : ", never empty"}.`);
    }
    return value;
  };

  switch (name) {
    case "note":
      ctx.facts.push(field("fact").trim());
      return "saved";
    case "set_routine": {
      const period = assertPeriod(input.period);
      const steps = parseRoutineSteps(input.steps);
      ctx.routineUpdates.push({ period, steps });
      return `saved ${steps.length} ${period} steps`;
    }
    case "log_routine_completion": {
      const rawDate = typeof input.date_key === "string" && input.date_key.trim() ? input.date_key.trim() : ctx.todayDateKey;
      const date_key = assertDateKey(rawDate);
      const period = assertPeriod(input.period);
      const step_id = field("step_id").trim();
      if (typeof input.completed !== "boolean") throw new ToolError("log_routine_completion needs boolean {completed}.");
      ctx.completions.push({ date_key, period, step_id, completed: input.completed });
      return input.completed ? "marked done" : "unmarked";
    }
    case "log_journal_entry": {
      const rawDate = typeof input.date_key === "string" && input.date_key.trim() ? input.date_key.trim() : ctx.todayDateKey;
      const entry = parseJournalInput({ ...input, date_key: rawDate });
      ctx.journalEntries.push(entry);
      return `saved ${entry.period} journal entry for ${entry.date_key}`;
    }
    case "get_recent_journal": {
      const limit = typeof input.limit === "number" && Number.isFinite(input.limit) ? Math.min(Math.max(1, Math.floor(input.limit)), 30) : 14;
      return renderJournalSummary(listRecentJournal(ctx.sql, limit));
    }
    case "wiki_read":
      return ctx.wiki.read(field("path"));
    case "wiki_list": {
      const pages = ctx.wiki.list(field("folder", true));
      return pages.length ? pages.map((p) => `${p.path} (${p.body.length} characters)`).join("\n") : "No pages there.";
    }
    case "wiki_search":
      return ctx.wiki.search(field("query"));
    case "wiki_write":
      ctx.wiki.write(field("path"), field("body"));
      return "written";
    case "wiki_edit":
      ctx.wiki.edit(field("path"), field("old_text"), field("new_text", true));
      return "edited";
    case "wiki_move":
      ctx.wiki.move(field("from"), field("to"));
      return "moved, and every link to it updated";
    case "wiki_remove":
      ctx.wiki.remove(field("path"));
      return "removed";
  }
  throw new ToolError(`There's no tool called ${name}.`);
}
