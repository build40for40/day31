import type Anthropic from "@anthropic-ai/sdk";
import { listConcerns, normaliseConcern, type Catalogue, type ConcernId } from "@day31/catalogue";
import { activeCatalogue } from "@day31/catalogue/active";
import type { Analysis, Concern, FaceArea } from "@day31/journey";
import {
  checkGuardrails,
  NOT_MEDICAL_ADVICE_NOTE,
  PERSONALITY_PROMPT,
  SEE_A_PROFESSIONAL_NOTE,
  type Violation,
} from "@day31/voice";
import { ToolError } from "./types";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

const ALLOWED_IMAGE_TYPE_SET: ReadonlySet<string> = new Set(ALLOWED_IMAGE_TYPES);

/** 5 MiB ceiling, matching Anthropic's vision image limit. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_FREE_TEXT_CHARS = 1_000;
export const MAX_CONCERNS = 5;
export const ANALYZE_MAX_TOKENS = 2048;

export const ANGLE_POSES = ["left", "right", "up", "down"] as const;
export type AnglePose = (typeof ANGLE_POSES)[number];

export const FACE_AREAS: readonly FaceArea[] = [
  "forehead",
  "brows",
  "under-eyes",
  "cheeks",
  "nose",
  "mouth",
  "chin",
  "jaw",
  "whole-face",
];

const FACE_AREA_SET: ReadonlySet<string> = new Set(FACE_AREAS);

/** Minimal Anthropic client shape needed for vision analysis (allows easy DI in tests). */
export interface AnalyzeClient {
  messages: {
    stream(params: Anthropic.MessageCreateParamsNonStreaming): {
      finalMessage(): Promise<Anthropic.Message>;
    };
  };
}

export interface ParsedPhoto {
  bytes: Uint8Array;
  mediaType: AllowedImageType;
}

export interface ParsedAnglePhoto extends ParsedPhoto {
  pose: AnglePose;
}

export interface ParsedAnalyzeInput extends ParsedPhoto {
  angles: ParsedAnglePhoto[];
  freeText?: string;
}

export interface AnalyzePhotoInput {
  client: AnalyzeClient;
  model: string;
  bytes: Uint8Array;
  mediaType: AllowedImageType;
  angles?: readonly ParsedAnglePhoto[];
  freeText?: string;
  catalogue?: Catalogue;
  now?: () => string;
}

export class AnalysisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnalysisError";
  }
}

export interface FieldViolation {
  field: string;
  violation: Violation;
}

async function parseImageFile(entry: string | File, label: string): Promise<ParsedPhoto> {
  if (typeof entry === "string") {
    throw new ToolError(`${label} must be an image file.`);
  }

  const mediaType = entry.type.toLowerCase().trim();
  if (!ALLOWED_IMAGE_TYPE_SET.has(mediaType)) {
    throw new ToolError(`${label} must be a JPEG, PNG, or WebP image.`);
  }

  if (entry.size === 0) {
    throw new ToolError(`${label} file is empty.`);
  }
  if (entry.size > MAX_PHOTO_BYTES) {
    throw new ToolError(`${label} must be ${MAX_PHOTO_BYTES / (1024 * 1024)} MB or smaller.`);
  }

  const buffer = await entry.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new ToolError(`${label} file is empty.`);
  }
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    throw new ToolError(`${label} must be ${MAX_PHOTO_BYTES / (1024 * 1024)} MB or smaller.`);
  }

  return { bytes, mediaType: mediaType as AllowedImageType };
}

/**
 * Extracts and validates the `photo` file field plus optional `angle_{left,right,up,down}`
 * image files and optional `free_text` from a `multipart/form-data` request.
 * Throws `ToolError` (mapped to HTTP 400) if missing, wrong MIME type, empty, or oversized.
 */
export async function parsePhotoFromMultipart(request: Request): Promise<ParsedAnalyzeInput> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!/^multipart\/form-data\b/i.test(contentType)) {
    throw new ToolError("Expected multipart/form-data with a photo file field.");
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new ToolError("Could not parse multipart/form-data body.");
  }

  const entry = formData.get("photo");
  if (!entry || typeof entry === "string") {
    throw new ToolError("Missing photo file field.");
  }

  const primary = await parseImageFile(entry, "Photo");

  const angles: ParsedAnglePhoto[] = [];
  for (const pose of ANGLE_POSES) {
    const angleEntry = formData.get(`angle_${pose}`);
    if (angleEntry === null) continue;
    const parsed = await parseImageFile(angleEntry, `angle_${pose}`);
    angles.push({ pose, ...parsed });
  }

  let freeText: string | undefined;
  const rawFreeText = formData.get("free_text");
  if (rawFreeText !== null) {
    if (typeof rawFreeText !== "string") {
      throw new ToolError("free_text must be a text field.");
    }
    const trimmed = rawFreeText.trim();
    if (trimmed.length > MAX_FREE_TEXT_CHARS) {
      throw new ToolError(`free_text must be at most ${MAX_FREE_TEXT_CHARS} characters.`);
    }
    if (trimmed) {
      freeText = trimmed;
    }
  }

  return { ...primary, angles, ...(freeText ? { freeText } : {}) };
}

/** Encodes raw bytes to base64 in 32 KiB chunks to avoid call stack overflows on large images. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(""));
}

/** Builds the system prompt for Claude vision analysis using @day31/voice and the active catalogue. */
export function buildAnalysisSystemPrompt(validConcerns: readonly ConcernId[]): string {
  const concernList = validConcerns.length ? validConcerns.join(", ") : "(none)";
  const areaList = FACE_AREAS.join(", ");

  return `${PERSONALITY_PROMPT}

## Photo analysis task

You are looking at face photo(s) from a mirror check-in (a straight-ahead photo, plus optional angled views if provided). Return ONLY a single valid JSON object (no markdown fences, no commentary before or after) with this exact shape:

{
  "strengths": ["Short, warm observation of what is working well."],
  "concerns": [
    {
      "id": "<slug from the allowed list>",
      "label": "Short friendly label in plain British English",
      "area": "<optional area from the allowed list>",
      "confidence": 0.7,
      "observation": "One or two kind sentences on what you noticed.",
      "seeAProfessional": false
    }
  ],
  "summary": "A short overall note in the mirror's voice, ending with: ${NOT_MEDICAL_ADVICE_NOTE}"
}

Rules for the JSON:
- Start from strengths: list 1 to 3 genuine things that look healthy, warm or working well.
- concerns must contain at most ${MAX_CONCERNS} items, ordered most relevant first. An empty array [] is completely valid when nothing stands out.
- Every concern "id" MUST be one of these exact catalogue slugs: ${concernList}. Never invent a slug outside this list.
- If you include "area", it MUST be one of: ${areaList}. Omit "area" if unsure.
- "confidence" must be a number between 0 and 1.
- Never use flaw or shame language, never use fear framing, never recommend injectables or procedures, and never use dashes in the middle of a sentence (use a full stop, comma or colon instead).
- If anything looks medical (such as a changing mole, bleeding, spreading rash, swelling, signs of infection, or a persistent flare), set "seeAProfessional": true and include this note in the observation: "${SEE_A_PROFESSIONAL_NOTE}"
- Always include this note in "summary": "${NOT_MEDICAL_ADVICE_NOTE}"
- If the person shared what they would like to work on in their own words, honour their priorities and reflect kindly on what they mentioned alongside what you see.`;
}

function extractText(message: Anthropic.Message): string {
  return message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n")
    .trim();
}

export function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  for (const candidate of [unfenced, sliceFirstJsonObject(unfenced)]) {
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }

  throw new AnalysisError("Analysis response did not contain valid JSON.");
}

function sliceFirstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

function clampConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0.5;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Math.round(value * 100) / 100;
}

function slugToFriendlyLabel(slug: ConcernId): string {
  const words = slug.split("-").filter(Boolean);
  if (!words.length) return "Gentle care";
  const phrase = words.join(" ");
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

function appendSentence(base: string, note: string): string {
  const clean = base.trim();
  if (!clean) return note;
  const separator = /[.!?]$/.test(clean) ? " " : ". ";
  return `${clean}${separator}${note}`;
}

function ensureNotMedicalAdvice(summary: string): string {
  const clean = summary.trim();
  if (!clean) return `Thank you for checking in today. ${NOT_MEDICAL_ADVICE_NOTE}`;
  const result = checkGuardrails(clean);
  const missingNote = result.violations.some((v) => v.rule === "missing-not-medical-advice");
  if (missingNote || !clean.toLowerCase().includes("not medical advice")) {
    return appendSentence(clean, NOT_MEDICAL_ADVICE_NOTE);
  }
  return clean;
}

function ensureProfessionalNote(observation: string, seeAProfessional: boolean): string {
  const clean = observation.trim();
  if (!seeAProfessional) return clean;
  if (/\b(gp|dermatologist)\b/i.test(clean)) return clean;
  return appendSentence(clean, SEE_A_PROFESSIONAL_NOTE);
}

export function normaliseAnalysisPayload(
  raw: Record<string, unknown>,
  validConcerns: ReadonlySet<ConcernId>,
  analysedAt: string,
): Analysis {
  const strengths: string[] = Array.isArray(raw.strengths)
    ? raw.strengths
        .filter((item): item is string => typeof item === "string")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const seenIds = new Set<ConcernId>();
  const concerns: Concern[] = [];

  if (Array.isArray(raw.concerns)) {
    for (const item of raw.concerns) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const rawId = typeof record.id === "string" ? record.id : "";
      const id = normaliseConcern(rawId);
      if (!id || !validConcerns.has(id) || seenIds.has(id)) continue;

      seenIds.add(id);
      const seeAProfessional = Boolean(record.seeAProfessional);
      const rawLabel = typeof record.label === "string" ? record.label.trim() : "";
      const label = rawLabel || slugToFriendlyLabel(id);
      const rawObs = typeof record.observation === "string" ? record.observation.trim() : "";
      const observation = ensureProfessionalNote(
        rawObs || "Your skin might appreciate a little extra gentle care here today.",
        seeAProfessional,
      );

      const rawArea = typeof record.area === "string" ? record.area.trim().toLowerCase() : "";
      const area = FACE_AREA_SET.has(rawArea) ? (rawArea as FaceArea) : undefined;

      concerns.push({
        id,
        label,
        ...(area ? { area } : {}),
        confidence: clampConfidence(record.confidence),
        observation,
        source: "analysis",
        seeAProfessional,
      });

      if (concerns.length >= MAX_CONCERNS) break;
    }
  }

  const rawSummary = typeof raw.summary === "string" ? raw.summary : "";
  const summary = ensureNotMedicalAdvice(rawSummary);

  return {
    concerns,
    strengths,
    summary,
    analysedAt,
  };
}

/**
 * Checks a single text field against @day31/voice guardrails.
 * Short fields (labels, observations, strengths) do not each repeat the medical disclaimer
 * because `summary` always carries `NOT_MEDICAL_ADVICE_NOTE`.
 */
function checkField(text: string, requireDisclaimer: boolean): Violation[] {
  const { violations } = checkGuardrails(text);
  if (requireDisclaimer) return violations;
  return violations.filter((v) => v.rule !== "missing-not-medical-advice");
}

/** Validates every text field in an Analysis against @day31/voice's `checkGuardrails`. */
export function findAnalysisViolations(analysis: Analysis): FieldViolation[] {
  const issues: FieldViolation[] = [];

  for (const violation of checkField(analysis.summary, true)) {
    issues.push({ field: "summary", violation });
  }

  analysis.strengths.forEach((strength, i) => {
    for (const violation of checkField(strength, false)) {
      issues.push({ field: `strengths[${i}]`, violation });
    }
  });

  analysis.concerns.forEach((concern, i) => {
    for (const violation of checkField(concern.label, false)) {
      issues.push({ field: `concerns[${i}].label`, violation });
    }
    for (const violation of checkField(concern.observation, false)) {
      issues.push({ field: `concerns[${i}].observation`, violation });
    }
  });

  return issues;
}

function replaceMidSentenceDashes(text: string): string {
  return text
    .replace(/(?<=\S)[ \t]+[-–—][ \t]+(?=\S)/g, ", ")
    .replace(/\s*—\s*/g, ", ")
    .replace(/(?<=\S)[ \t]*--[ \t]*(?=\S)/g, ", ")
    .replace(/(?<!\d)–|–(?!\d)/g, ", ")
    .replace(/\s+,/g, ",")
    .trim();
}

/**
 * Last-resort sanitisation when a retry still breaks a guardrail.
 * Guarantees that every returned string passes `checkGuardrails` and that
 * `summary` includes `NOT_MEDICAL_ADVICE_NOTE`.
 */
export function sanitiseAnalysis(analysis: Analysis): Analysis {
  const strengths: string[] = [];
  for (const item of analysis.strengths) {
    const cleaned = replaceMidSentenceDashes(item);
    if (cleaned && checkField(cleaned, false).length === 0) {
      strengths.push(cleaned);
    }
  }

  const concerns: Concern[] = analysis.concerns.map((concern) => {
    let label = replaceMidSentenceDashes(concern.label);
    if (!label || checkField(label, false).length > 0) {
      label = slugToFriendlyLabel(concern.id);
    }

    let seeAProfessional = concern.seeAProfessional;
    let observation = replaceMidSentenceDashes(concern.observation);
    const obsViolations = checkField(observation, false);
    if (obsViolations.some((v) => v.rule === "medical-without-professional")) {
      seeAProfessional = true;
      observation = ensureProfessionalNote(observation, true);
    }
    if (!observation || checkField(observation, false).length > 0) {
      observation = seeAProfessional
        ? SEE_A_PROFESSIONAL_NOTE
        : "Your skin might appreciate a little extra gentle care here today.";
    }

    return {
      ...concern,
      label,
      observation,
      seeAProfessional,
    };
  });

  let summary = ensureNotMedicalAdvice(replaceMidSentenceDashes(analysis.summary));
  const summaryViolations = checkField(summary, true);
  if (summaryViolations.some((v) => v.rule === "medical-without-professional")) {
    summary = ensureNotMedicalAdvice(appendSentence(summary, SEE_A_PROFESSIONAL_NOTE));
  }
  if (checkField(summary, true).length > 0) {
    summary = `Thank you for checking in today. ${NOT_MEDICAL_ADVICE_NOTE}`;
  }

  return {
    ...analysis,
    concerns,
    strengths,
    summary,
  };
}

/**
 * Runs Claude vision analysis on a validated photo, enforces catalogue slugs,
 * validates against @day31/voice guardrails (retrying once on violations),
 * and returns a `@day31/journey` `Analysis`.
 */
export async function analyzePhoto({
  client,
  model,
  bytes,
  mediaType,
  angles = [],
  freeText,
  catalogue = activeCatalogue,
  now = () => new Date().toISOString(),
}: AnalyzePhotoInput): Promise<Analysis> {
  const validConcernList = listConcerns(catalogue);
  const validConcernSet = new Set<ConcernId>(validConcernList);
  const systemPrompt = buildAnalysisSystemPrompt(validConcernList);
  const base64Image = bytesToBase64(bytes);

  const userContent: Anthropic.ContentBlockParam[] = [
    {
      type: "image",
      source: {
        type: "base64",
        media_type: mediaType,
        data: base64Image,
      },
    },
  ];

  for (const angle of angles) {
    userContent.push(
      {
        type: "text",
        text: `Additional angled view (${angle.pose}):`,
      },
      {
        type: "image",
        source: {
          type: "base64",
          media_type: angle.mediaType,
          data: bytesToBase64(angle.bytes),
        },
      },
    );
  }

  const trimmedFreeText = freeText?.trim();
  const instructionText = trimmedFreeText
    ? `Please look at the check-in photo(s) above and respond with the JSON analysis.\n\nWhat the person shared in their own words:\n${trimmedFreeText}`
    : "Please look at this check-in photo and respond with the JSON analysis.";

  userContent.push({
    type: "text",
    text: instructionText,
  });

  const initialUserMessage: Anthropic.MessageParam = {
    role: "user",
    content: userContent,
  };

  const callClaude = async (messages: Anthropic.MessageParam[]): Promise<string> => {
    let message: Anthropic.Message;
    try {
      message = await client.messages
        .stream({
          model,
          max_tokens: ANALYZE_MAX_TOKENS,
          system: [{ type: "text", text: systemPrompt }],
          messages,
        })
        .finalMessage();
    } catch (err) {
      throw new AnalysisError(`Vision model request failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (message.stop_reason === "refusal") {
      throw new AnalysisError("Vision model declined to analyse the photo.");
    }

    const text = extractText(message);
    if (!text) {
      throw new AnalysisError("Vision model returned an empty response.");
    }
    return text;
  };

  const analysedAt = now();
  const firstText = await callClaude([initialUserMessage]);

  let candidate: Analysis | null = null;
  let retryReason: string | null = null;

  try {
    const parsed = extractJsonObject(firstText);
    candidate = normaliseAnalysisPayload(parsed, validConcernSet, analysedAt);
    const violations = findAnalysisViolations(candidate);
    if (violations.length > 0) {
      retryReason = violations
        .map((v) => `- ${v.field}: ${v.violation.rule} (${v.violation.message}${v.violation.evidence ? `: "${v.violation.evidence}"` : ""})`)
        .join("\n");
    }
  } catch (err) {
    retryReason = err instanceof Error ? err.message : "Response was not valid JSON.";
  }

  if (!retryReason && candidate) {
    return candidate;
  }

  // Retry once with specific feedback about the JSON or guardrail violation.
  const retryMessages: Anthropic.MessageParam[] = [
    initialUserMessage,
    { role: "assistant", content: firstText },
    {
      role: "user",
      content: `Please revise your JSON response to fix these issues, returning ONLY valid JSON:\n${retryReason}`,
    },
  ];

  try {
    const secondText = await callClaude(retryMessages);
    const secondParsed = extractJsonObject(secondText);
    const secondCandidate = normaliseAnalysisPayload(secondParsed, validConcernSet, analysedAt);
    const secondViolations = findAnalysisViolations(secondCandidate);
    if (secondViolations.length === 0) {
      return secondCandidate;
    }
    return sanitiseAnalysis(secondCandidate);
  } catch (err) {
    if (candidate) {
      return sanitiseAnalysis(candidate);
    }
    throw err instanceof AnalysisError ? err : new AnalysisError("Analysis failed after retry.");
  }
}
