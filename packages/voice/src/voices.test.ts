import { describe, expect, it } from "vitest";
import { DEFAULT_VOICE_ID, PERSONALITY_PROMPT, VOICES, checkGuardrails, getVoice, voicePrompt } from "./index";
import type { RuleId } from "./index";

const NOTE = "This is a friendly observation, not medical advice.";
const rules = (text: string): RuleId[] => checkGuardrails(text).violations.map((v) => v.rule);

describe("voices", () => {
  it("has three voices with corporate babe as the default", () => {
    expect(VOICES.map((v) => v.id)).toEqual(["corporate-babe", "excited-and-flamboyant", "big-sister"]);
    expect(DEFAULT_VOICE_ID).toBe("corporate-babe");
    expect(getVoice().id).toBe("corporate-babe");
  });

  it("builds each prompt on top of the personality prompt and rules", () => {
    for (const v of VOICES) {
      const prompt = voicePrompt(v.id);
      expect(prompt.startsWith(PERSONALITY_PROMPT)).toBe(true);
      expect(prompt).toContain(v.promptAddendum);
      expect(prompt).toContain("never the advice");
    }
  });

  it("follows house style in every voice prompt, summary, behaviour and example", () => {
    for (const v of VOICES) {
      const texts = [voicePrompt(v.id), v.summary, v.exampleLine, v.planIntro, ...v.behaviours];
      for (const t of texts) expect(rules(`${t} ${NOTE}`)).not.toContain("mid-sentence-dash");
    }
  });

  it("keeps example lines free of flaw and fear language and procedures", () => {
    for (const v of VOICES) {
      const broken = rules(`${v.exampleLine} ${NOTE}`);
      expect(broken).not.toContain("flaw-language");
      expect(broken).not.toContain("fear-framing");
      expect(broken).not.toContain("procedure-before-gentler");
    }
  });

  it("uses no brand names or injectables in the voice wording", () => {
    for (const v of VOICES) {
      expect(v.promptAddendum.toLowerCase()).not.toMatch(/botox|filler|inject/);
    }
  });
});
