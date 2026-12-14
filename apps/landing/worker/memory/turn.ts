import type Anthropic from "@anthropic-ai/sdk";
import { liveRequest } from "./claude";
import type { JournalEntryInput } from "./journal";
import { LIVE_TOOLS, runTool, type CompletionEffect, type RoutineUpdateEffect, type ToolContext, type ToolResult } from "./tools";
import type { ToolCall, Turn } from "./types";
import type { Wiki } from "./wiki";

export const MAX_ROUNDS = 4;

export interface LoopInput {
  client: Anthropic;
  request: (messages: Anthropic.MessageParam[]) => Anthropic.MessageCreateParamsNonStreaming;
  /** The history, ending with a user message. */
  messages: Anthropic.MessageParam[];
  tools: readonly Anthropic.Tool[];
  effects: ToolContext;
  maxRounds?: number;
  now?: () => string;
}

export interface LoopOutcome {
  /** The history to store, raw: thinking blocks go back to Claude unchanged. */
  messages: Anthropic.MessageParam[];
  turns: Turn[];
  /** Everything Claude said, as one string, empty when it had nothing to say. */
  text: string;
  timings: { total_ms: number; rounds: number };
  usage: Pick<Anthropic.Usage, "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens">[];
}

export interface TurnInput {
  client: Anthropic;
  model: string;
  context: string;
  messages: Anthropic.MessageParam[];
  sql: SqlStorage;
  todayDateKey: string;
  wiki: Wiki;
  now?: () => string;
}

export interface TurnOutcome extends LoopOutcome {
  facts: string[];
  routineUpdates: RoutineUpdateEffect[];
  completions: CompletionEffect[];
  journalEntries: JournalEntryInput[];
}

export class TurnError extends Error {}

/** Adds what the user just sent to the history. If the last message is still theirs, it joins that one. */
export function appendUserText(messages: Anthropic.MessageParam[], text: string): Anthropic.MessageParam[] {
  const block: Anthropic.TextBlockParam = { type: "text", text };
  const last = messages.at(-1);
  if (last?.role === "user") return [...messages.slice(0, -1), { role: "user", content: [...blocks(last), block] }];
  return [...messages, { role: "user", content: [block] }];
}

/** One live turn: the person's message in, a reply out. The wiki is only read here; what it learns is filed after the session. */
export async function runTurn({ client, model, context, messages, sql, todayDateKey, wiki, now }: TurnInput): Promise<TurnOutcome> {
  const effects: ToolContext = {
    sql,
    todayDateKey,
    wiki,
    facts: [],
    routineUpdates: [],
    completions: [],
    journalEntries: [],
  };
  const outcome = await runLoop({
    client,
    request: (history) => liveRequest(model, context, history),
    messages,
    tools: LIVE_TOOLS,
    effects,
    now,
  });
  return {
    ...outcome,
    facts: effects.facts,
    routineUpdates: effects.routineUpdates,
    completions: effects.completions,
    journalEntries: effects.journalEntries,
  };
}

/** Calls Claude, runs its tools here and goes round again until it stops calling them. */
export async function runLoop({
  client,
  request,
  messages: history,
  tools,
  effects,
  maxRounds = MAX_ROUNDS,
  now = () => new Date().toISOString(),
}: LoopInput): Promise<LoopOutcome> {
  const started = Date.now();
  const messages = [...history];
  const turns: Turn[] = [];
  const usage: LoopOutcome["usage"] = [];
  const said: string[] = [];
  const outcome = (rounds: number): LoopOutcome => ({
    messages,
    turns,
    text: said.join("\n\n"),
    timings: { total_ms: Date.now() - started, rounds },
    usage,
  });

  for (let round = 1; round <= maxRounds; round++) {
    const message = await client.messages.stream(request(messages)).finalMessage();
    usage.push(message.usage);
    if (message.stop_reason === "refusal") throw new TurnError("Claude declined to reply.");
    if (message.stop_reason === "max_tokens") throw new TurnError("The reply ran out of room.");

    const text = message.content
      .flatMap((b) => (b.type === "text" ? [b.text.trim()] : []))
      .filter(Boolean)
      .join("\n\n");
    const toolUses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (!text && !toolUses.length) return outcome(round);

    messages.push({ role: "assistant", content: message.content as Anthropic.ContentBlockParam[] });
    if (text) said.push(text);

    const results: ToolResult[] = [];
    for (const use of toolUses) results.push(await runTool(use, tools, effects));
    const recorded: ToolCall[] = toolUses
      .filter((_, i) => !results[i].is_error)
      .map((use) => ({ id: use.id, name: use.name, input: use.input as ToolCall["input"] }));
    turns.push({ role: "assistant", at: now(), ...(text ? { text } : {}), ...(recorded.length ? { tool_calls: recorded } : {}) });

    if (!results.length) return outcome(round);
    // Every tool_use needs its result in the very next user message, all together.
    messages.push({ role: "user", content: results.map((r): Anthropic.ToolResultBlockParam => ({ type: "tool_result", ...r })) });
    if (message.stop_reason !== "tool_use") return outcome(round);
  }
  throw new TurnError(`Still calling tools after ${maxRounds} rounds.`);
}

function blocks(message: Anthropic.MessageParam): Anthropic.ContentBlockParam[] {
  return typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
}
