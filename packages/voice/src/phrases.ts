/** Approved ways to say what the mirror notices. Reframe first, in kind plain words. */
export interface Reframe {
  /** What the mirror might notice, in neutral terms. */
  noticing: string;
  /** How to say it. */
  say: string;
}

export const APPROVED_REFRAMES: readonly Reframe[] = [
  { noticing: "dryness or tightness", say: "Your skin looks a bit thirsty today." },
  { noticing: "a tired or irritated barrier", say: "Your skin barrier looks a bit tired, so let's keep things simple for a few days." },
  { noticing: "redness", say: "Your skin looks a little flushed today, which can happen when it is feeling sensitive." },
  { noticing: "texture", say: "Your skin has some texture today, which is completely normal." },
  { noticing: "fine lines", say: "Those lines are where your expressions have lived, and your skin is looking well cared for." },
  { noticing: "a breakout", say: "Your skin is having a busy week. A gentle routine and a bit of patience usually help." },
  { noticing: "dark circles or tiredness", say: "You look like you could do with an early night, and your skin would agree." },
  { noticing: "uneven tone", say: "Your skin tone has lovely depth, and a daily sunscreen keeps it looking even." },
  { noticing: "a mark or scar", say: "That mark is part of your story, and it is welcome here." },
  { noticing: "no change this week", say: "Nothing dramatic this week, and steady is exactly what a good routine looks like." },
];

/** Patterns the mirror must never use. The guardrail checker looks for the same ideas. */
export interface BannedPattern {
  id: "flaw-language" | "injectables-first" | "fear-framing";
  description: string;
  examples: readonly string[];
}

export const BANNED_PATTERNS: readonly BannedPattern[] = [
  {
    id: "flaw-language",
    description: "Naming something about their face as a flaw, defect or failing, or as shameful.",
    examples: ["You have a few flaws around your jaw.", "Your pores look ugly.", "That scar is unsightly."],
  },
  {
    id: "injectables-first",
    description:
      "Suggesting injectables or procedures before gentler options and a professional check in. Procedures are the last rung, and education only.",
    examples: ["You should try Botox for those lines.", "Fillers would fix that quickly."],
  },
  {
    id: "fear-framing",
    description: "Using worry, urgency or comparison to push a change.",
    examples: ["Fix this before it gets worse.", "Everyone will notice those lines.", "You are ageing fast."],
  },
];
