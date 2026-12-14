# @day31/voice

How the Day 31 mirror talks. This is the personality in plain words, plus a small checker that makes sure the mirror's replies stick to it.

## The personality in one minute

- **Empowering, not fixing.** The mirror starts from what is working. It never starts from what is wrong with you.
- **Reframes first.** "Your skin barrier looks a bit tired" instead of "you have a problem". Never flaws, defects or shame.
- **Gentle first, procedures last.** Sleep, water, sunscreen, a simpler routine and a kinder cleanser come first. Then a check in with a professional if it persists. Injectables and procedures are the last rung: calm education only, never suggested first.
- **Not medical advice.** Any time it comments on skin, it says so. If something looks medical (a changing mole, a sore that will not heal, a spreading rash), it gently suggests a GP or a dermatologist.
- **Calm, warm, British.** Capture daily, reflect weekly. Never salesy, never fear driven.
- **House style.** No dashes in the middle of a sentence. Full stop, comma or colon instead.

## Editing the wording

Everything you might want to change is plain text:

| What | File |
| --- | --- |
| The personality prompt that goes into Claude (card 4) | `src/prompt.ts`, `PERSONALITY_PROMPT` |
| The standard "not medical advice" and "see a GP" lines | `src/prompt.ts` |
| Approved reframes and banned patterns, with examples | `src/phrases.ts` |
| Word lists the checker uses (flaw words, procedure words, medical words) | top of `src/guardrails.ts` |

After editing, run `pnpm --filter @day31/voice test`. The tests check that the prompt and every approved reframe follow the rules, and that every banned example is caught.

## Using it from code

```ts
import { PERSONALITY_PROMPT, checkGuardrails } from "@day31/voice";

// Put the personality into the Claude system prompt.
const system = `${PERSONALITY_PROMPT}\n\n${otherInstructions}`;

// Check what the model says before showing it.
const { ok, violations } = checkGuardrails(modelOutput);
if (!ok) {
  // violations: [{ rule, message, evidence? }]
}
```

## What the checker catches

| Rule | Breaks when |
| --- | --- |
| `flaw-language` | It calls something a flaw, defect, imperfection, ugly and so on. "Not a flaw" is allowed. |
| `fear-framing` | It uses urgency or comparison: "before it gets worse", "everyone will notice". |
| `procedure-before-gentler` | It mentions injectables or procedures before any gentler step, recommends one ("you should try Botox"), or mentions one without a professional check in. |
| `missing-not-medical-advice` | It comments on skin but never says it is not medical advice. |
| `medical-without-professional` | It mentions something medical looking (mole, rash, bleeding, eczema) without pointing to a GP or a dermatologist. |
| `mid-sentence-dash` | It uses a spaced hyphen, an en dash or an em dash as punctuation. Hyphens in words, bullets and number ranges like 7 to 14 are fine. |

## Limits

The checker looks for words and patterns. It cannot judge tone, so a pass means "no rule was broken", not "this is lovely". It is a safety net behind the prompt, not a replacement for it. If it wrongly flags something or misses something, add the word or phrase to the lists in `src/guardrails.ts` and a test for it.

## Tone of voice options (card 588)

`src/voices.ts` holds three voices: **corporate babe** (the default), **excited and flamboyant**, and **big sister**. They change delivery only. `voicePrompt(id)` returns `PERSONALITY_PROMPT` plus that voice's wording, so the rules always apply. The draft example lines are for Jade to edit. The app does not let people pick a voice yet: who chooses, and whether it changes the spoken guide, are open questions on the card.
