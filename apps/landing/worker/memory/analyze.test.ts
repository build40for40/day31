import type Anthropic from "@anthropic-ai/sdk";
import { env } from "cloudflare:workers";
import type { Analysis } from "@day31/journey";
import { NOT_MEDICAL_ADVICE_NOTE, PERSONALITY_PROMPT, SEE_A_PROFESSIONAL_NOTE } from "@day31/voice";
import { describe, expect, it } from "vitest";
import { API_PREFIX } from "../api";
import worker from "../index";
import {
  AnalysisError,
  analyzePhoto,
  findAnalysisViolations,
  MAX_FREE_TEXT_CHARS,
  MAX_PHOTO_BYTES,
  type AnalyzeClient,
} from "./analyze";
import { DEFAULT_LIVE_MODEL } from "./claude";
import { fakeUserId, mockClaude, signTestWorkosToken } from "./testing";

const SAMPLE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const SAMPLE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SAMPLE_WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

function makeMockClient(
  replies: Array<{ text: string; stop_reason?: Anthropic.Message["stop_reason"] } | Error>,
): { client: AnalyzeClient; calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  let index = 0;

  const client: AnalyzeClient = {
    messages: {
      stream(params) {
        calls.push(params);
        const reply = replies[index++];
        return {
          async finalMessage() {
            if (!reply) throw new Error("No mock reply remaining");
            if (reply instanceof Error) throw reply;
            return {
              id: `msg_test_${index}`,
              type: "message",
              role: "assistant",
              model: params.model,
              content: [{ type: "text", text: reply.text, citations: null }],
              stop_reason: reply.stop_reason ?? "end_turn",
              stop_sequence: null,
              usage: {
                input_tokens: 100,
                output_tokens: 50,
                cache_creation_input_tokens: 0,
                cache_read_input_tokens: 0,
                cache_creation: null,
                server_tool_use: null,
                service_tier: null,
              },
            } as unknown as Anthropic.Message;
          },
        };
      },
    },
  };

  return { client, calls };
}

function multipartRequest(
  token: string | null,
  file?: { bytes: Uint8Array; name: string; type: string } | null,
  fieldName = "photo",
): Request {
  const form = new FormData();
  if (file) {
    form.append(fieldName, new File([file.bytes], file.name, { type: file.type }));
  }
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return new Request(`https://build40for40.com${API_PREFIX}/analyze`, {
    method: "POST",
    headers,
    body: form,
  });
}

describe("analyzePhoto (unit, DI client)", () => {
  it("builds a prompt with @day31/voice and active catalogue slugs, and normalises valid concerns", async () => {
    const { client, calls } = makeMockClient([
      {
        text: JSON.stringify({
          strengths: ["Your skin tone looks warm and rested today."],
          concerns: [
            {
              id: " Dry Skin ",
              label: "Skin looks a bit thirsty",
              area: "cheeks",
              confidence: 1.4,
              observation: "Your cheeks look a bit thirsty today, so a gentle moisturiser could feel lovely.",
              seeAProfessional: false,
            },
            {
              id: "dry_skin",
              label: "Duplicate should be dropped",
              confidence: 0.5,
              observation: "Duplicate entry.",
              seeAProfessional: false,
            },
            {
              id: "not-in-catalogue",
              label: "Unknown concern",
              confidence: 0.9,
              observation: "Should be filtered out.",
              seeAProfessional: false,
            },
            {
              id: "UNEVEN_TONE",
              label: "A little uneven tone",
              area: "not-a-real-area",
              confidence: -0.3,
              observation: "Your skin tone looks a little uneven today, which can happen when it is feeling tired.",
              seeAProfessional: false,
            },
          ],
          summary: "You are looking well rested today.",
        }),
      },
    ]);

    const result = await analyzePhoto({
      client,
      model: DEFAULT_LIVE_MODEL,
      bytes: SAMPLE_JPEG,
      mediaType: "image/jpeg",
      now: () => "2026-12-14T14:00:00.000Z",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe(DEFAULT_LIVE_MODEL);
    const systemText = Array.isArray(calls[0].system)
      ? calls[0].system.map((b) => (b.type === "text" ? b.text : "")).join("\n")
      : String(calls[0].system ?? "");
    expect(systemText).toContain(PERSONALITY_PROMPT);
    expect(systemText).toContain(NOT_MEDICAL_ADVICE_NOTE);
    expect(systemText).toContain(SEE_A_PROFESSIONAL_NOTE);
    expect(systemText).toContain("dry-skin");
    expect(systemText).toContain("uneven-tone");

    // Image block sent as base64 with the right media_type
    const firstContent = calls[0].messages[0].content;
    expect(Array.isArray(firstContent)).toBe(true);
    if (Array.isArray(firstContent)) {
      const imageBlock = firstContent[0];
      expect(imageBlock.type).toBe("image");
      if (imageBlock.type === "image" && imageBlock.source.type === "base64") {
        expect(imageBlock.source.media_type).toBe("image/jpeg");
        expect(imageBlock.source.data.length).toBeGreaterThan(0);
      }
    }

    expect(result).toEqual({
      analysedAt: "2026-12-14T14:00:00.000Z",
      strengths: ["Your skin tone looks warm and rested today."],
      concerns: [
        {
          id: "dry-skin",
          label: "Skin looks a bit thirsty",
          area: "cheeks",
          confidence: 1,
          observation: "Your cheeks look a bit thirsty today, so a gentle moisturiser could feel lovely.",
          source: "analysis",
          seeAProfessional: false,
        },
        {
          id: "uneven-tone",
          label: "A little uneven tone",
          confidence: 0,
          observation: "Your skin tone looks a little uneven today, which can happen when it is feeling tired.",
          source: "analysis",
          seeAProfessional: false,
        },
      ],
      summary: `You are looking well rested today. ${NOT_MEDICAL_ADVICE_NOTE}`,
    });
    expect(findAnalysisViolations(result)).toEqual([]);
  });

  it("allows an empty concerns list and strips markdown fences around JSON", async () => {
    const { client } = makeMockClient([
      {
        text: `\`\`\`json
{
  "strengths": ["Your skin looks calm and balanced today."],
  "concerns": [],
  "summary": "Everything looks settled today. ${NOT_MEDICAL_ADVICE_NOTE}"
}
\`\`\``,
      },
    ]);

    const result = await analyzePhoto({
      client,
      model: DEFAULT_LIVE_MODEL,
      bytes: SAMPLE_PNG,
      mediaType: "image/png",
      now: () => "2026-12-14T14:05:00.000Z",
    });

    expect(result.concerns).toEqual([]);
    expect(result.strengths).toEqual(["Your skin looks calm and balanced today."]);
    expect(result.summary).toContain(NOT_MEDICAL_ADVICE_NOTE);
    expect(findAnalysisViolations(result)).toEqual([]);
  });

  it("retries once when the first reply violates @day31/voice guardrails", async () => {
    const { client, calls } = makeMockClient([
      {
        text: JSON.stringify({
          strengths: ["Bright eyes today."],
          concerns: [
            {
              id: "fine-lines",
              label: "Ugly flaws around eyes",
              area: "under-eyes",
              confidence: 0.8,
              observation: "You must fix this before it is too late with Botox.",
              seeAProfessional: false,
            },
          ],
          summary: `Let us fix those flaws — quickly. ${NOT_MEDICAL_ADVICE_NOTE}`,
        }),
      },
      {
        text: JSON.stringify({
          strengths: ["Your eyes look bright and expressive today."],
          concerns: [
            {
              id: "fine-lines",
              label: "Expression lines",
              area: "under-eyes",
              confidence: 0.7,
              observation: "Those lines are where your expressions have lived, and a gentle moisturiser keeps the area comfortable.",
              seeAProfessional: false,
            },
          ],
          summary: `Your skin looks well cared for today. ${NOT_MEDICAL_ADVICE_NOTE}`,
        }),
      },
    ]);

    const result = await analyzePhoto({
      client,
      model: DEFAULT_LIVE_MODEL,
      bytes: SAMPLE_WEBP,
      mediaType: "image/webp",
      now: () => "2026-12-14T14:10:00.000Z",
    });

    expect(calls).toHaveLength(2);
    expect(result.concerns[0].label).toBe("Expression lines");
    expect(result.concerns[0].observation).toContain("expressions have lived");
    expect(findAnalysisViolations(result)).toEqual([]);
  });

  it("safely sanitises and falls back when the retry still violates guardrails", async () => {
    const badReply = JSON.stringify({
      strengths: ["Warm glow — lovely tone.", "You have no ugly flaws? Actually ugly pores."],
      concerns: [
        {
          id: "breakouts",
          label: "Embarrassing problem skin",
          area: "chin",
          confidence: 0.6,
          observation: "You must fix this cystic flare before it gets worse.",
          seeAProfessional: false,
        },
      ],
      summary: "Fix your flaws before it is too late — everyone will notice.",
    });

    const { client, calls } = makeMockClient([{ text: badReply }, { text: badReply }]);

    const result = await analyzePhoto({
      client,
      model: DEFAULT_LIVE_MODEL,
      bytes: SAMPLE_JPEG,
      mediaType: "image/jpeg",
      now: () => "2026-12-14T14:15:00.000Z",
    });

    expect(calls).toHaveLength(2);
    expect(findAnalysisViolations(result)).toEqual([]);
    expect(result.summary).toContain(NOT_MEDICAL_ADVICE_NOTE);
    // Mid-sentence dash in strength[0] was sanitised, bad strength[1] was dropped
    expect(result.strengths).toEqual(["Warm glow, lovely tone."]);
    // Label and observation fell back safely; medical term triggered seeAProfessional
    expect(result.concerns[0].label).toBe("Breakouts");
    expect(result.concerns[0].seeAProfessional).toBe(true);
    expect(result.concerns[0].observation).toBe(SEE_A_PROFESSIONAL_NOTE);
  });

  it("throws AnalysisError when Claude refuses or fails", async () => {
    const { client } = makeMockClient([{ text: "", stop_reason: "refusal" }]);

    await expect(
      analyzePhoto({
        client,
        model: DEFAULT_LIVE_MODEL,
        bytes: SAMPLE_JPEG,
        mediaType: "image/jpeg",
      }),
    ).rejects.toBeInstanceOf(AnalysisError);
  });
});

describe("POST /day31/api/analyze route", () => {
  it("returns 401 when unauthenticated", async () => {
    const res = await worker.fetch(
      multipartRequest(null, { bytes: SAMPLE_JPEG, name: "scan.jpg", type: "image/jpeg" }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("returns 503 with ai_not_configured when ANTHROPIC_API_KEY is missing or blank", async () => {
    const token = await signTestWorkosToken(fakeUserId());
    const res = await worker.fetch(
      multipartRequest(token, { bytes: SAMPLE_JPEG, name: "scan.jpg", type: "image/jpeg" }),
      { ...env, ANTHROPIC_API_KEY: "   " },
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("ai_not_configured");
    expect(body.message).toBeTruthy();
  });

  it("returns 400 for non-multipart, missing photo, non-image, empty, or oversized uploads", async () => {
    const token = await signTestWorkosToken(fakeUserId());

    // Non-multipart JSON body
    const jsonRes = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ photo: "data:image/jpeg;base64,/9j/4AAQ" }),
      }),
      env,
    );
    expect(jsonRes.status).toBe(400);

    // Missing photo field
    const missingRes = await worker.fetch(multipartRequest(token, null), env);
    expect(missingRes.status).toBe(400);

    // Wrong MIME type
    const textRes = await worker.fetch(
      multipartRequest(token, { bytes: new Uint8Array([1, 2, 3]), name: "note.txt", type: "text/plain" }),
      env,
    );
    expect(textRes.status).toBe(400);

    // Empty file
    const emptyRes = await worker.fetch(
      multipartRequest(token, { bytes: new Uint8Array(0), name: "empty.jpg", type: "image/jpeg" }),
      env,
    );
    expect(emptyRes.status).toBe(400);

    // Oversized file (> 5 MiB)
    const oversizedRes = await worker.fetch(
      multipartRequest(token, {
        bytes: new Uint8Array(MAX_PHOTO_BYTES + 1),
        name: "huge.jpg",
        type: "image/jpeg",
      }),
      env,
    );
    expect(oversizedRes.status).toBe(400);
  });

  it("returns 200 with a validated @day31/journey Analysis for a valid multipart photo", async () => {
    const token = await signTestWorkosToken(fakeUserId());
    const claude = mockClaude({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            strengths: ["Your skin has a calm, even warmth today."],
            concerns: [
              {
                id: "dry-skin",
                label: "Skin looks a bit thirsty",
                area: "cheeks",
                confidence: 0.78,
                observation: "Your cheeks look a bit thirsty today. A gentle moisturiser could feel soothing.",
                seeAProfessional: false,
              },
            ],
            summary: `Your skin looks calm overall, with a little dryness around the cheeks. ${NOT_MEDICAL_ADVICE_NOTE}`,
          }),
        },
      ],
    });

    const res = await worker.fetch(
      multipartRequest(token, { bytes: SAMPLE_JPEG, name: "checkin.jpg", type: "image/jpeg" }),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(claude.requests).toHaveLength(1);

    const body = (await res.json()) as Analysis;
    expect(body.strengths).toEqual(["Your skin has a calm, even warmth today."]);
    expect(body.concerns).toEqual([
      {
        id: "dry-skin",
        label: "Skin looks a bit thirsty",
        area: "cheeks",
        confidence: 0.78,
        observation: "Your cheeks look a bit thirsty today. A gentle moisturiser could feel soothing.",
        source: "analysis",
        seeAProfessional: false,
      },
    ]);
    expect(body.summary).toContain(NOT_MEDICAL_ADVICE_NOTE);
    expect(body.photoKey).toBeUndefined();
    expect(Date.parse(body.analysedAt)).not.toBeNaN();
    expect(findAnalysisViolations(body)).toEqual([]);
  });

  it("passes optional free_text and angled photos (angle_left, angle_right, angle_up, angle_down) to Claude", async () => {
    const token = await signTestWorkosToken(fakeUserId());
    const claude = mockClaude({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            strengths: ["Your skin looks rested across all angles."],
            concerns: [
              {
                id: "dry-skin",
                label: "Cheeks feel a bit dry",
                area: "cheeks",
                confidence: 0.8,
                observation: "Your cheeks look a bit thirsty from the side views too. A gentle cream could help.",
                seeAProfessional: false,
              },
            ],
            summary: `Calm check-in overall. ${NOT_MEDICAL_ADVICE_NOTE}`,
          }),
        },
      ],
    });

    const form = new FormData();
    form.append("photo", new File([SAMPLE_JPEG], "straight.jpg", { type: "image/jpeg" }));
    form.append("angle_left", new File([SAMPLE_PNG], "left.png", { type: "image/png" }));
    form.append("angle_right", new File([SAMPLE_WEBP], "right.webp", { type: "image/webp" }));
    form.append("free_text", "  My cheeks feel tight after commuting. Concerns: dry-skin  ");

    const res = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/analyze`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(claude.requests).toHaveLength(1);

    const firstMsg = claude.requests[0].messages[0];
    expect(Array.isArray(firstMsg.content)).toBe(true);
    const blocks = firstMsg.content as Array<{ type: string; text?: string; source?: { media_type?: string } }>;
    const imageBlocks = blocks.filter((b) => b.type === "image");
    expect(imageBlocks).toHaveLength(3);
    expect(imageBlocks[0].source?.media_type).toBe("image/jpeg");
    expect(imageBlocks[1].source?.media_type).toBe("image/png");
    expect(imageBlocks[2].source?.media_type).toBe("image/webp");

    const textCombined = blocks
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("\n");
    expect(textCombined).toContain("Additional angled view (left):");
    expect(textCombined).toContain("Additional angled view (right):");
    expect(textCombined).toContain("My cheeks feel tight after commuting. Concerns: dry-skin");
  });

  it("returns 400 when free_text is too long or an angled photo is invalid", async () => {
    const token = await signTestWorkosToken(fakeUserId());

    const longTextForm = new FormData();
    longTextForm.append("photo", new File([SAMPLE_JPEG], "straight.jpg", { type: "image/jpeg" }));
    longTextForm.append("free_text", "a".repeat(MAX_FREE_TEXT_CHARS + 1));
    const longRes = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/analyze`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: longTextForm,
      }),
      env,
    );
    expect(longRes.status).toBe(400);

    const badAngleForm = new FormData();
    badAngleForm.append("photo", new File([SAMPLE_JPEG], "straight.jpg", { type: "image/jpeg" }));
    badAngleForm.append("angle_left", new File([new Uint8Array([1, 2, 3])], "left.txt", { type: "text/plain" }));
    const badAngleRes = await worker.fetch(
      new Request(`https://build40for40.com${API_PREFIX}/analyze`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: badAngleForm,
      }),
      env,
    );
    expect(badAngleRes.status).toBe(400);
  });

  it("returns 502 with analysis_failed when Claude returns an upstream error", async () => {
    const token = await signTestWorkosToken(fakeUserId());
    mockClaude({ status: 500, message: "Upstream error" }, { status: 500, message: "Upstream error" });

    const res = await worker.fetch(
      multipartRequest(token, { bytes: SAMPLE_PNG, name: "checkin.png", type: "image/png" }),
      env,
    );

    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("analysis_failed");
  });
});
