import type { Plan } from '@day31/journey';
import { checkGuardrails } from '@day31/voice';

import { formatGBP, formatMinutes } from './format';

/** The slider limits. Minutes go in fives, budget in pounds, both include 0. */
export const MINUTES_RANGE = { min: 0, max: 30, step: 5 } as const;
export const BUDGET_RANGE = { min: 0, max: 150, step: 5 } as const;

/** Rounds a 0..1 share to the nearest 5%, never claiming 0% or 100% for a partial plan. */
export function roundedShare(keptShare: number): number {
  const pct = Math.round((keptShare * 100) / 5) * 5;
  return Math.min(95, Math.max(5, pct));
}

/** "evening serum" from "Evening serum", but "SPF" stays "SPF". */
function inSentence(name: string): string {
  return /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
}

function nameList(names: string[]): string {
  const shown = names.slice(0, 2).map(inSentence);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length === 2 ? `${shown[0]} and ${shown[1]}` : (shown[0] ?? '');
}

function limitsPhrase(plan: Plan): string {
  const { minutesPerDay, budgetGBP } = plan.constraints;
  const reasons = new Set(plan.fit?.dropped.map((d) => d.reason));
  const time = `${formatMinutes(minutesPerDay)} a day`;
  const money = budgetGBP === 0 ? 'a habits only budget' : formatGBP(budgetGBP);
  if (reasons.has('minutes') && reasons.has('budget')) return `${time} and ${money}`;
  return reasons.has('budget') ? money : time;
}

/** What follows the main sentence when a pick has no steps in the catalogue yet. */
function unknownTail(plan: Plan): string {
  const n = plan.fit?.unknownConcerns.length ?? 0;
  if (n === 0) return '';
  return n === 1 ? ' We have no steps for one of your picks yet.' : ' We have no steps for some of your picks yet.';
}

function build(plan: Plan, withNames: boolean): string {
  const fit = plan.fit as NonNullable<Plan['fit']>;
  const { minutesPerDay, budgetGBP } = plan.constraints;
  const tail = unknownTail(plan);

  if (fit.dropped.length === 0) {
    if (plan.steps.length === 0) return tail.trim();
    return `All of this fits in ${formatMinutes(minutesPerDay)} a day and ${budgetGBP === 0 ? 'no spend' : formatGBP(budgetGBP)}. Nothing to give up.${tail}`;
  }

  // No daily steps made it in at all. (With zero minutes a conversation step can
  // still be in the plan, since it takes no daily time.)
  if (plan.totalMinutesPerDay === 0) {
    if (minutesPerDay === 0) {
      return `With no time set aside there is nothing daily to do, and that is fine. Slide the minutes up whenever you would like a few steps back.${tail}`;
    }
    return `Nothing fits in ${limitsPhrase(plan)} just yet, and that is okay. A little more room and the first steps appear.${tail}`;
  }

  const names = withNames ? nameList(fit.dropped.map((d) => d.name)) : '';
  const leave =
    fit.dropped.length === 1
      ? withNames
        ? `The ${names} is the one to leave for another day.`
        : 'There is one step to leave for another day.'
      : withNames
        ? `The ${names} can wait for another day.`
        : `There are ${fit.dropped.length} steps to leave for another day.`;
  return `With ${limitsPhrase(plan)} you will keep about ${roundedShare(fit.keptShare)}% of this. ${leave}${tail}`;
}

/**
 * A kind line about how the plan fits the sliders, in the mirror's voice, or
 * null when there is nothing to say (no plan yet).
 *
 * Fits: says so warmly. Doesn't: says what you keep and what waits, never
 * what is wrong with the person. It is about time and money only.
 *
 * Guardrails: the message is run through @day31/voice checkGuardrails. It
 * never talks about skin itself, so the "not medical advice" rule only bites
 * when a dropped step's catalogue name does (say "Dry skin moisturiser"). In
 * that case, or if a name breaks any other rule, it falls back to a version
 * that counts the steps instead of naming them, so the line can never need a
 * medical note of its own. The plan view already carries that note.
 */
export function fitMessage(plan: Plan): string | null {
  if (!plan.fit || plan.concerns.length === 0) return null;
  const named = build(plan, true);
  if (named === '' || checkGuardrails(named).ok) return named || null;
  const plain = build(plan, false);
  return plain || null;
}
