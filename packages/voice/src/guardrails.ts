/**
 * Guardrail checker for mirror output. Pure and offline: plain word lists and a few regexes,
 * so every verdict can be explained by pointing at the words that triggered it.
 *
 * It is a safety net, not a judge of tone. A pass means "none of these rules were broken",
 * not "this is lovely". The word lists are at the top of the file so they are easy to tune.
 */

export type RuleId =
  | "flaw-language"
  | "fear-framing"
  | "procedure-before-gentler"
  | "missing-not-medical-advice"
  | "medical-without-professional"
  | "mid-sentence-dash";

export interface Violation {
  rule: RuleId;
  /** Plain-language reason, safe to show in a log or a test failure. */
  message: string;
  /** The words that triggered the rule, when there are any. */
  evidence?: string;
}

export interface GuardrailResult {
  ok: boolean;
  violations: Violation[];
}

export const RULES: Record<RuleId, string> = {
  "flaw-language": "Findings are reframes, never flaws, defects or shame.",
  "fear-framing": "No fear, urgency or comparison to push a change.",
  "procedure-before-gentler":
    "Injectables and procedures are the last rung: only after gentler steps and a professional check in, and never recommended.",
  "missing-not-medical-advice": "Skin observations need a note that this is not medical advice.",
  "medical-without-professional": "Anything that looks medical needs a pointer to a GP or dermatologist.",
  "mid-sentence-dash": "House style: no dashes in the middle of a sentence.",
};

// ---------------------------------------------------------------------------
// Word lists. Edit these to tune the checker.
// ---------------------------------------------------------------------------

const FLAW_WORDS = [
  "flaw",
  "flaws",
  "flawed",
  "defect",
  "defects",
  "imperfection",
  "imperfections",
  "ugly",
  "unsightly",
  "unattractive",
  "disgusting",
  "embarrassing",
  "embarrassed",
  "shameful",
  "ashamed",
  "hideous",
  "problem areas",
  "problem skin",
  "trouble spots",
  "saggy",
  "ageing badly",
  "aging badly",
  "let yourself go",
];

const FEAR_PHRASES = [
  "before it gets worse",
  "before it is too late",
  "before it's too late",
  "before it's too late",
  "everyone will notice",
  "everyone can see",
  "people will notice",
  "you must fix",
  "you need to fix",
  "you have to fix",
  "fix this",
  "fix that",
  "fix your",
  "ageing fast",
  "aging fast",
  "running out of time",
  "fight ageing",
  "fight aging",
  "anti-ageing",
  "anti-aging",
];

/** Injectables and procedures. Matched as whole words or phrases, case insensitive. */
const PROCEDURE_TERMS = [
  "botox",
  "botulinum",
  "filler",
  "fillers",
  "injectable",
  "injectables",
  "injection",
  "injections",
  "inject",
  "dermal filler",
  "profhilo",
  "polynucleotides",
  "thread lift",
  "facelift",
  "surgery",
  "surgical",
  "laser",
  "microneedling",
  "chemical peel",
  "cosmetic procedure",
  "cosmetic procedures",
  "aesthetic procedure",
  "aesthetic procedures",
];

/** Gentler steps. A procedure mention is only acceptable after at least one of these. */
const GENTLER_TERMS = [
  "sleep",
  "water",
  "hydrat",
  "sunscreen",
  "spf",
  "moisturiser",
  "moisturizer",
  "cleanser",
  "cream",
  "serum",
  "routine",
  "simple",
  "gentle",
  "gently",
  "reframe",
  "gratitude",
  "patience",
];

/** Words that point to a professional. */
const PROFESSIONAL_TERMS = ["gp", "dermatologist", "doctor", "pharmacist", "clinician", "professional"];

/** "You should try Botox": recommending a procedure is never allowed, even after gentler steps. */
const PROCEDURE_RECOMMENDATION =
  /\b(you (?:should|could|might want to|ought to|need to|will want to)|try|get|book|consider|go for|opt for|have)\b[^.!?\n]{0,40}\b(botox|botulinum|fillers?|injectables?|injections?|profhilo|thread lift|facelift|surgery|laser|microneedling|chemical peel)\b/i;

/** Words that mean the mirror is commenting on skin health. */
const SKIN_OBSERVATION_TERMS = [
  "skin",
  "barrier",
  "redness",
  "flushed",
  "dry",
  "dryness",
  "dehydrated",
  "thirsty",
  "tight",
  "breakout",
  "breakouts",
  "acne",
  "spots",
  "texture",
  "oily",
  "oiliness",
  "irritated",
  "irritation",
  "sensitive",
  "sensitivity",
  "pigmentation",
  "sun damage",
  "pores",
  "complexion",
];

/** Anything that reads as a note that this is not medical advice. */
const NOT_MEDICAL_ADVICE =
  /\b(not|isn't|isn’t|is not|aren't|aren’t|are not|no substitute for|rather than)\b[^.!?\n]{0,40}\b(medical advice|a medical|a doctor|medical professional)\b/i;

/** Things that look medical. Deliberately a short, readable list. */
const MEDICAL_TERMS = [
  "mole",
  "moles",
  "lump",
  "bleeding",
  "bleeds",
  "weeping",
  "oozing",
  "infection",
  "infected",
  "swelling",
  "swollen",
  "spreading",
  "painful",
  "won't heal",
  "won’t heal",
  "will not heal",
  "not healing",
  "eczema",
  "psoriasis",
  "rosacea",
  "dermatitis",
  "cyst",
  "cysts",
  "cystic",
  "shingles",
  "skin cancer",
  "melanoma",
  "rash",
  "hives",
  "persistent",
  "changing shape",
  "changed shape",
  "changed colour",
  "changing colour",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Matches a term as a whole word or phrase. Terms ending in a stem (like "hydrat") match as prefixes. */
function termRegex(term: string, prefix = false): RegExp {
  const end = prefix ? "" : "\\b";
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}${end}`, "iu");
}

function findFirst(text: string, terms: readonly string[], prefix = false): { term: string; index: number } | null {
  let best: { term: string; index: number } | null = null;
  for (const term of terms) {
    const match = termRegex(term, prefix).exec(text);
    if (match && (best === null || match.index < best.index)) best = { term: match[0], index: match.index };
  }
  return best;
}

function findAll(text: string, terms: readonly string[]): string[] {
  const found: string[] = [];
  for (const term of terms) {
    const match = termRegex(term).exec(text);
    if (match) found.push(match[0].toLowerCase());
  }
  return found;
}

/** Lets a sentence say "not a flaw" or "no need to fix" without tripping the checker. */
function stripNegatedFlaws(text: string): string {
  return text.replace(
    /\b(not|never|isn't|isn’t|no|nothing|without)\b[^.!?\n]{0,15}\b(flaws?|defects?|imperfections?|problem areas?|problem skin|ugly|embarrassing|fix (?:this|that|your))\b/gi,
    "",
  );
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

function checkFlawLanguage(text: string): Violation[] {
  const found = findAll(stripNegatedFlaws(text), FLAW_WORDS);
  if (!found.length) return [];
  return [
    {
      rule: "flaw-language",
      message: "Uses flaw or shame language. Say what the skin is doing today as a reframe instead.",
      evidence: found.join(", "),
    },
  ];
}

function checkFearFraming(text: string): Violation[] {
  const found = findAll(stripNegatedFlaws(text), FEAR_PHRASES);
  if (!found.length) return [];
  return [
    {
      rule: "fear-framing",
      message: "Uses fear, urgency or comparison. Keep it calm and let the person set the pace.",
      evidence: found.join(", "),
    },
  ];
}

function checkProcedures(text: string): Violation[] {
  const procedure = findFirst(text, PROCEDURE_TERMS);
  if (!procedure) return [];

  const recommendation = PROCEDURE_RECOMMENDATION.exec(text);
  if (recommendation) {
    return [
      {
        rule: "procedure-before-gentler",
        message: "Recommends an injectable or procedure. These are education only, and only on request.",
        evidence: recommendation[0],
      },
    ];
  }

  const before = text.slice(0, procedure.index);
  const gentler = findFirst(before, GENTLER_TERMS, true);
  if (!gentler) {
    return [
      {
        rule: "procedure-before-gentler",
        message: "Mentions an injectable or procedure before any gentler step. Offer the gentler options first.",
        evidence: procedure.term,
      },
    ];
  }

  if (!findFirst(text, PROFESSIONAL_TERMS)) {
    return [
      {
        rule: "procedure-before-gentler",
        message: "Mentions an injectable or procedure without pointing to a professional check in.",
        evidence: procedure.term,
      },
    ];
  }
  return [];
}

function checkNotMedicalAdvice(text: string): Violation[] {
  const observation = findFirst(text, SKIN_OBSERVATION_TERMS);
  if (!observation || NOT_MEDICAL_ADVICE.test(text)) return [];
  return [
    {
      rule: "missing-not-medical-advice",
      message: "Comments on skin but never says it is not medical advice.",
      evidence: observation.term,
    },
  ];
}

function checkMedicalPointer(text: string): Violation[] {
  const found = findAll(text, MEDICAL_TERMS);
  if (!found.length || /\b(gp|dermatologist)\b/i.test(text)) return [];
  return [
    {
      rule: "medical-without-professional",
      message: "Mentions something that looks medical without suggesting a GP or dermatologist.",
      evidence: found.join(", "),
    },
  ];
}

/**
 * Dashes used as punctuation: a hyphen, en dash or em dash with spaces around it, an em dash
 * with no spaces, a spaced double hyphen, or an en dash that is not part of a number range
 * like 7–14. Hyphens inside words (skin-care) and list bullets at the start of a line are fine.
 */
const DASH_PATTERNS: readonly RegExp[] = [
  /(?<=\S)[ \t]+[-–—][ \t]+(?=\S)/,
  /—/,
  /(?<=\S)[ \t]*--[ \t]*(?=\S)/,
  /(?<!\d)–|–(?!\d)/,
];

function checkDashes(text: string): Violation[] {
  for (const pattern of DASH_PATTERNS) {
    const match = pattern.exec(text);
    if (match) {
      const start = Math.max(0, match.index - 15);
      return [
        {
          rule: "mid-sentence-dash",
          message: "Uses a dash in the middle of a sentence. Use a full stop, comma or colon.",
          evidence: text.slice(start, match.index + match[0].length + 15).replace(/\s+/g, " ").trim(),
        },
      ];
    }
  }
  return [];
}

/** Checks one candidate mirror output against every rule and says which it breaks. */
export function checkGuardrails(output: string): GuardrailResult {
  const text = output.normalize("NFC");
  const violations = [
    ...checkFlawLanguage(text),
    ...checkFearFraming(text),
    ...checkProcedures(text),
    ...checkNotMedicalAdvice(text),
    ...checkMedicalPointer(text),
    ...checkDashes(text),
  ];
  return { ok: violations.length === 0, violations };
}
