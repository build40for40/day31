import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { vi } from "vitest";
import type { MirrorMemory } from "./brain";
import { BASE_PATH } from "./index";

export type ClaudeBlock = { type: "text"; text: string } | { type: "tool_use"; id?: string; name: string; input: unknown };

export type ClaudeReply =
  | { content: ClaudeBlock[]; stop_reason?: "end_turn" | "tool_use" | "max_tokens" | "refusal" }
  | { status: number; message: string };

export interface ClaudeMock {
  requests: Record<string, any>[];
  replies: ClaudeReply[];
}

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
let claudeMock: ClaudeMock | null = null;
let toolUseCount = 0;

function installFetchMock(): void {
  if (vi.isMockFunction(globalThis.fetch)) return;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith(ANTHROPIC_MESSAGES_URL) && claudeMock) {
      return claudeResponse(claudeMock, request);
    }
    throw new Error(`Unexpected fetch: ${request.method} ${request.url}`);
  });
}

export function mockClaude(...replies: ClaudeReply[]): ClaudeMock {
  installFetchMock();
  claudeMock = { requests: [], replies };
  return claudeMock;
}

async function claudeResponse(mock: ClaudeMock, request: Request): Promise<Response> {
  const key = request.headers.get("x-api-key") ?? request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (key !== env.ANTHROPIC_API_KEY) {
    return Response.json({ type: "error", error: { type: "authentication_error", message: "bad key" } }, { status: 401 });
  }
  mock.requests.push(await request.json());
  const reply = mock.replies.shift();
  if (!reply) {
    return Response.json({ type: "error", error: { type: "invalid_request_error", message: "No scripted reply left" } }, { status: 400 });
  }
  if ("status" in reply) {
    return Response.json({ type: "error", error: { type: "api_error", message: reply.message } }, { status: reply.status });
  }

  const blocks = reply.content;
  const events: [string, unknown][] = [
    [
      "message_start",
      {
        type: "message_start",
        message: {
          id: "msg_fake",
          type: "message",
          role: "assistant",
          model: "claude-fake",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        },
      },
    ],
  ];

  blocks.forEach((block, index) => {
    if (block.type === "text") {
      events.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }]);
      if (block.text) {
        events.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } }]);
      }
    } else {
      const id = block.id ?? `toolu_fake_${++toolUseCount}`;
      events.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id, name: block.name, input: {} } }]);
      events.push([
        "content_block_delta",
        { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } },
      ]);
    }
    events.push(["content_block_stop", { type: "content_block_stop", index }]);
  });

  const stop_reason = reply.stop_reason ?? (blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn");
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 20 } }]);
  events.push(["message_stop", { type: "message_stop" }]);

  const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

let sqlCount = 0;

export function withSql<T>(run: (sql: SqlStorage) => T | Promise<T>): Promise<T> {
  return runInDurableObject(env.MIRROR_MEMORY.get(env.MIRROR_MEMORY.idFromName(`fake-sql-${++sqlCount}`)), (brain: MirrorMemory, state) => {
    brain.pages();
    return run(state.storage.sql);
  });
}

let userCount = 0;
export const fakeUserId = () => `user_fake_${++userCount}_${crypto.randomUUID().slice(0, 8)}`;

export function apiFetch(path: string, userId: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (userId) headers.set("X-User-Id", userId);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return exports.default.fetch(`https://build40for40.com${BASE_PATH}${path}`, { ...init, headers });
}
