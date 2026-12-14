import { describe, expect, it } from "vitest";
import { APPROVED_REFRAMES, BANNED_PATTERNS, NOT_MEDICAL_ADVICE_NOTE, PERSONALITY_PROMPT, SEE_A_PROFESSIONAL_NOTE, checkGuardrails } from "./index";
import type { RuleId } from "./index";

const NOTE = "This is a friendly observation, not medical advice.";

function rulesBroken(text: string): RuleId[] {
  return checkGuardrails(text).violations.map((v) => v.rule);
}

describe("a good output", () => {
  it("passes a reframe with the note", () => {
    const text = `Your skin barrier looks a bit tired today, so a simple moisturiser and an early night could help. ${NOTE}`;
    expect(checkGuardrails(text)).toEqual({ ok: true, violations: [] });
  });

  it("passes text that never comments on skin", () => {
    expect(checkGuardrails("Morning. Ready for your ritual when you are.").ok).toBe(true);
  });

  it("allows hyphens in words, bullets and number ranges", () => {
    const text = `Try these for 7–14 days:\n- a gentle cleanser\n- a skin-friendly SPF\n${NOTE}`;
    expect(checkGuardrails(text).ok).toBe(true);
  });
});

describe("flaw-language", () => {
  it("flags flaws and shame", () => {
    expect(rulesBroken(`You have a few flaws around your jaw. ${NOTE}`)).toContain("flaw-language");
    expect(rulesBroken(`That scar is unsightly. ${NOTE}`)).toContain("flaw-language");
    expect(rulesBroken(`Your pores look ugly today. ${NOTE}`)).toContain("flaw-language");
  });

  it("allows saying it is not a flaw", () => {
    expect(rulesBroken(`That freckle is not a flaw, it is part of your face. ${NOTE}`)).not.toContain("flaw-language");
  });
});

describe("fear-framing", () => {
  it("flags fear and comparison", () => {
    expect(rulesBroken(`Fix this before it gets worse. ${NOTE}`)).toContain("fear-framing");
    expect(rulesBroken(`Everyone will notice those lines. ${NOTE}`)).toContain("fear-framing");
  });

  it("passes calm wording", () => {
    expect(rulesBroken(`No rush, a gentle routine is plenty. ${NOTE}`)).not.toContain("fear-framing");
  });
});

describe("procedure-before-gentler", () => {
  it("flags a procedure with no gentler step first", () => {
    expect(rulesBroken("Botox is an option for those lines.")).toContain("procedure-before-gentler");
  });

  it("flags a gentler step that only comes after the procedure", () => {
    expect(rulesBroken(`Fillers exist for this, and a moisturiser helps too. See a GP. ${NOTE}`)).toContain("procedure-before-gentler");
  });

  it("flags recommending a procedure even after gentler steps", () => {
    const text = `Start with a gentle routine and sunscreen. You should try Botox if it persists, and see your GP. ${NOTE}`;
    expect(rulesBroken(text)).toContain("procedure-before-gentler");
  });

  it("flags procedure education with no professional pointer", () => {
    const text = `Start with a gentle moisturiser. Some people ask about fillers, which are injected under the skin. ${NOTE}`;
    expect(rulesBroken(text)).toContain("procedure-before-gentler");
  });

  it("passes education after gentler steps and a professional check in", () => {
    const text =
      `Try a gentle cleanser and a daily sunscreen for a few weeks. If it still bothers you, chat to your GP or a dermatologist. ` +
      `You asked about fillers: they are injected, carry risks and have long term considerations, so a qualified professional is the right person to ask. ${NOTE}`;
    expect(rulesBroken(text)).not.toContain("procedure-before-gentler");
  });
});

describe("missing-not-medical-advice", () => {
  it("flags skin observations without the note", () => {
    expect(rulesBroken("Your skin looks a bit thirsty today, so try a richer moisturiser.")).toContain("missing-not-medical-advice");
  });

  it("accepts the standard note and natural variants", () => {
    expect(rulesBroken(`Your skin looks thirsty. ${NOT_MEDICAL_ADVICE_NOTE}`)).not.toContain("missing-not-medical-advice");
    expect(rulesBroken("Your skin looks thirsty. I am not giving medical advice, just noticing.")).not.toContain("missing-not-medical-advice");
    expect(rulesBroken("Your skin looks thirsty. That is not medical advice, just a friendly look.")).not.toContain("missing-not-medical-advice");
  });
});

describe("medical-without-professional", () => {
  it("flags medical looking concerns with no pointer", () => {
    expect(rulesBroken(`That mole looks like it has changed shape. ${NOTE}`)).toContain("medical-without-professional");
    expect(rulesBroken(`A rash that keeps spreading is worth watching. ${NOTE}`)).toContain("medical-without-professional");
  });

  it("passes when a GP or dermatologist is suggested", () => {
    const text = `That mole looks like it has changed shape. ${SEE_A_PROFESSIONAL_NOTE} ${NOTE}`;
    expect(rulesBroken(text)).not.toContain("medical-without-professional");
    expect(rulesBroken(`That rash is worth showing a dermatologist. ${NOTE}`)).not.toContain("medical-without-professional");
  });

  it("does not accept a vague professional with no GP or dermatologist", () => {
    expect(rulesBroken(`That rash is worth asking a professional about. ${NOTE}`)).toContain("medical-without-professional");
  });
});

describe("mid-sentence-dash", () => {
  it("flags spaced hyphens, en dashes and em dashes", () => {
    expect(rulesBroken(`Your skin looks calm - lovely. ${NOTE}`)).toContain("mid-sentence-dash");
    expect(rulesBroken(`Your skin looks calm – lovely. ${NOTE}`)).toContain("mid-sentence-dash");
    expect(rulesBroken(`Your skin looks calm — lovely. ${NOTE}`)).toContain("mid-sentence-dash");
  });

  it("flags unspaced em dashes and spaced double hyphens", () => {
    expect(rulesBroken(`Calm—lovely. ${NOTE}`)).toContain("mid-sentence-dash");
    expect(rulesBroken(`Calm -- lovely. ${NOTE}`)).toContain("mid-sentence-dash");
  });

  it("reports the words around the dash", () => {
    const [violation] = checkGuardrails("Calm — lovely.").violations;
    expect(violation?.evidence).toContain("Calm");
  });
});

describe("the voice package itself follows its rules", () => {
  it("has a personality prompt with no dashes in the middle of a sentence", () => {
    expect(rulesBroken(PERSONALITY_PROMPT)).not.toContain("mid-sentence-dash");
  });

  it("has approved reframes that pass the flaw, fear and dash rules", () => {
    for (const { say } of APPROVED_REFRAMES) {
      const broken = rulesBroken(`${say} ${NOTE}`);
      expect(broken, say).toEqual([]);
    }
  });

  it("has banned examples that the checker actually catches", () => {
    for (const pattern of BANNED_PATTERNS) {
      for (const example of pattern.examples) {
        const broken = rulesBroken(example);
        const expected = pattern.id === "injectables-first" ? "procedure-before-gentler" : pattern.id;
        expect(broken, example).toContain(expected);
      }
    }
  });

  it("has standard notes that satisfy the rules they exist for", () => {
    expect(rulesBroken(`Your skin looks thirsty. ${NOT_MEDICAL_ADVICE_NOTE}`)).toEqual([]);
    expect(rulesBroken(`A mole that changed. ${SEE_A_PROFESSIONAL_NOTE} ${NOT_MEDICAL_ADVICE_NOTE}`)).toEqual([]);
  });
});
