export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const RITUAL_PERIODS = ["morning", "evening"] as const;
export type RitualPeriod = (typeof RITUAL_PERIODS)[number];

export const MAKEUP_STATES = ["bare", "made-up"] as const;
export type MakeupState = (typeof MAKEUP_STATES)[number];

/** A tool the assistant ran during a turn. */
export interface ToolCall {
  id: string;
  name: string;
  input: { [key: string]: JsonValue };
}

/** One line of the transcript the ingest reads. Raw Claude messages are stored separately. */
export type Turn =
  | { role: "user"; at: string; text: string }
  | { role: "assistant"; at: string; text?: string; tool_calls?: ToolCall[] };

/** A tool call that can't be carried out. Its message goes back to Claude as an error result, so it can try again. */
export class ToolError extends Error {}
