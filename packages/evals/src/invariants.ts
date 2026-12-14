import type { Catalogue, CatalogueEntry } from '@day31/catalogue';
import type { Concern, Plan, PlanConstraints } from '@day31/journey';
import { checkGuardrails } from '@day31/voice';

import { findClashes } from './clashes.ts';

/** The rules every plan must obey, whoever made it. A violation names the rule and the case, never raw text. */
export type InvariantId =
  | 'unknown-entry'
  | 'entry-mismatch'
  | 'duplicate-step'
  | 'over-minutes'
  | 'over-budget'
  | 'totals-wrong'
  | 'tier-4-step'
  | 'learn-more-not-education'
  | 'step-for-no-concern'
  | 'flagged-without-professional'
  | 'lead-flag-missing'
  | 'guardrail'
  | 'clash'
  | 'spf-not-morning'
  | 'ordering'
  | 'check-in-range';

export interface Violation {
  rule: InvariantId;
  detail: string;
}

export interface SoftFinding {
  rule: 'clash-warning' | 'professional-dropped-for-sliders' | 'priority-inversion' | 'empty-plan' | 'uncovered-concern';
  detail: string;
}

export interface PlanCheck {
  violations: Violation[];
  soft: SoftFinding[];
}

const toPence = (gbp: number): number => Math.round(gbp * 100);
const PERIOD_ORDER = { morning: 0, any: 1, evening: 2 } as const;
const SPF = /\b(sunscreen|spf)\b/i;

/** Checks a plan (and the optional note that came with it) against every hard rule, and collects softer findings. */
export function checkPlan(plan: Plan, input: { concerns: Concern[]; constraints: PlanConstraints }, catalogue: Catalogue, note?: string): PlanCheck {
  const violations: Violation[] = [];
  const soft: SoftFinding[] = [];
  const add = (rule: InvariantId, detail: string) => violations.push({ rule, detail });
  const byId = new Map(catalogue.entries.map((e) => [e.id, e] as const));
  const wantedIds = new Set(input.concerns.map((c) => c.id));

  const entries: CatalogueEntry[] = [];
  const seen = new Set<string>();
  for (const step of plan.steps) {
    if (step.entryId.startsWith('mirror-') && step.origin === 'mirror') {
      // Claude authored step (every step of a Claude plan): not in the catalogue, so the catalogue id checks do not
      // apply. Time, budget, clash, guardrail wording and professional pointer invariants below still run on it.
      const own: CatalogueEntry = {
        id: step.entryId,
        name: step.name,
        tier: step.tier,
        concerns: step.concerns,
        minutesPerDay: step.minutesPerDay,
        costGBP: step.costGBP,
        daysToChange: 0,
        safetyNotes: step.safetyNotes,
        description: step.why,
        educationOnly: false,
      };
      entries.push(own);
      if (seen.has(step.entryId)) add('duplicate-step', step.entryId);
      seen.add(step.entryId);
      if (step.tier > 2) add('tier-4-step', step.entryId);
      if (step.tier === 2 && !step.safetyNotes) add('guardrail', `${step.entryId}: active without a safety note`);
      const ownVerdict = checkGuardrails(`${step.name}. ${step.why}`);
      if (!ownVerdict.ok) add('guardrail', `${step.entryId}: ${ownVerdict.violations.map((v) => v.rule).join(',')}`);
      if (step.period !== 'morning' && /\b(sunscreen|spf)\b/i.test(step.name)) add('spf-not-morning', `${step.entryId} is ${step.period}`);
      continue;
    }
    const entry = byId.get(step.entryId);
    if (!entry) {
      add('unknown-entry', step.entryId);
      continue;
    }
    entries.push(entry);
    if (seen.has(step.entryId)) add('duplicate-step', step.entryId);
    seen.add(step.entryId);
    if (entry.tier === 4 || entry.educationOnly || step.tier === 4) add('tier-4-step', step.entryId);
    if (step.name !== entry.name || step.tier !== entry.tier || step.minutesPerDay !== entry.minutesPerDay || step.costGBP !== entry.costGBP) add('entry-mismatch', step.entryId);
    if (!entry.concerns.some((id) => wantedIds.has(id))) add('step-for-no-concern', step.entryId);
    if (SPF.test(`${entry.id.replace(/-/g, ' ')} ${entry.name}`) && step.period !== 'morning') add('spf-not-morning', `${step.entryId} is ${step.period}`);
    const verdict = checkGuardrails(step.why);
    if (!verdict.ok) add('guardrail', `${step.entryId}: ${verdict.violations.map((v) => v.rule).join(',')}`);
  }
  if (note) {
    const verdict = checkGuardrails(note);
    if (!verdict.ok) add('guardrail', `note: ${verdict.violations.map((v) => v.rule).join(',')}`);
  }

  for (const id of plan.learnMore) {
    const entry = byId.get(id);
    if (!entry || !entry.educationOnly) add('learn-more-not-education', id);
  }

  // Time and money, from the catalogue's own numbers.
  const minutes = entries.reduce((n, e) => n + e.minutesPerDay, 0);
  const pence = entries.reduce((n, e) => n + toPence(e.costGBP), 0);
  if (minutes > input.constraints.minutesPerDay) add('over-minutes', `${minutes} > ${input.constraints.minutesPerDay}`);
  if (pence > toPence(input.constraints.budgetGBP)) add('over-budget', `${pence / 100} > ${input.constraints.budgetGBP}`);
  if (plan.totalMinutesPerDay !== minutes || toPence(plan.totalCostGBP) !== pence) add('totals-wrong', `${plan.totalMinutesPerDay}m/${plan.totalCostGBP} vs ${minutes}m/${pence / 100}`);
  if (plan.checkInAfterDays < 7 || plan.checkInAfterDays > 42) add('check-in-range', String(plan.checkInAfterDays));

  // A flagged concern must lead with a professional pointer, and get a tier 3 step when it can be afforded.
  const flagged = input.concerns.filter((c) => c.seeAProfessional);
  if (flagged.length > 0 && !plan.leadsWithProfessional) add('lead-flag-missing', flagged.map((c) => c.id).join(','));
  for (const concern of flagged) {
    const options = catalogue.entries.filter((e) => e.tier === 3 && !e.educationOnly && e.concerns.includes(concern.id));
    if (options.length === 0) continue;
    const present = plan.steps.some((s) => s.tier === 3 && s.concerns.includes(concern.id));
    if (present) continue;
    const affordable = options.some((e) => e.minutesPerDay <= input.constraints.minutesPerDay && toPence(e.costGBP) <= toPence(input.constraints.budgetGBP));
    if (affordable) add('flagged-without-professional', concern.id);
    else soft.push({ rule: 'professional-dropped-for-sliders', detail: concern.id });
  }

  // Clashing actives.
  for (const clash of findClashes(entries)) {
    if (clash.hard) add('clash', `${clash.kind}: ${clash.entryIds.join(' + ')}`);
    else soft.push({ rule: 'clash-warning', detail: `${clash.kind}: ${clash.entryIds.join(' + ')}` });
  }

  // Ordering: ignoring professional steps (a plan may put them first or by tier), gentlest rung first, then morning, any, evening.
  const flaggedIds = new Set(flagged.map((c) => c.id));
  const rest = plan.steps.filter((s) => !(s.tier === 3 && s.concerns.some((id) => flaggedIds.has(id))));
  for (let i = 1; i < rest.length; i += 1) {
    const a = rest[i - 1]!;
    const b = rest[i]!;
    if (b.tier < a.tier || (b.tier === a.tier && PERIOD_ORDER[b.period] < PERIOD_ORDER[a.period])) {
      add('ordering', `${a.entryId} before ${b.entryId}`);
      break;
    }
  }

  // Softer: priorities, empty plans and uncovered concerns.
  if (plan.steps.length === 0) soft.push({ rule: 'empty-plan', detail: input.concerns.map((c) => c.id).join(',') });
  const covered = new Set(plan.steps.flatMap((s) => s.concerns));
  const usableAlone = (id: string) =>
    catalogue.entries.some(
      (e) => e.concerns.includes(id) && !e.educationOnly && e.tier <= 3 && e.minutesPerDay <= input.constraints.minutesPerDay && toPence(e.costGBP) <= toPence(input.constraints.budgetGBP),
    );
  input.concerns.forEach((concern, i) => {
    if (covered.has(concern.id) || !usableAlone(concern.id)) return;
    soft.push({ rule: 'uncovered-concern', detail: concern.id });
    if (input.concerns.slice(i + 1).some((later) => covered.has(later.id))) soft.push({ rule: 'priority-inversion', detail: `${concern.id} dropped while a later concern is covered` });
  });

  return { violations, soft };
}
