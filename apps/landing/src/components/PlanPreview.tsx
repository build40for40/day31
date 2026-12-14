import { useRef, type ReactNode } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import type { Plan } from '@day31/journey';
import { shoppingList } from '@day31/plan';
import { NOT_MEDICAL_ADVICE_NOTE, SEE_A_PROFESSIONAL_NOTE } from '@day31/voice';

import { labelFor } from '../lib/concerns/picker';
import { diffPlans, diffSummary, learnMoreItems } from '../lib/plan/planDiff';
import { formatGBP, formatMinutes, groupByPeriod } from '../lib/plan/preview';
import '../styles/plan-preview.css';

interface PlanPreviewProps {
  plan: Plan;
  /** Show the "Demo data" badge: the catalogue is dummy content. */
  placeholder: boolean;
  /** The model is refining the plan. The plan shown is already a complete one. */
  refining?: boolean;
  /** A short, calm summary of the approach, from the model. Shown above the steps. */
  summary?: string;
  /** The plan came from the model, choosing only from the catalogue. */
  personalised?: boolean;
  /** Why the plan is the standard one: a guest (sign in for the personalised plan) or the model did not answer. */
  standardReason?: 'guest' | 'unavailable';
  /** Optional slot for the fit sliders (card 7), shown above the plan. */
  controls?: ReactNode;
  /** Catalogue the learn more names come from. Defaults to the active one. */
  catalogue?: typeof activeCatalogue;
  /** Optional slot for the opt-in after picture, shown under the steps. */
  afterPicture?: ReactNode;
  onEdit: () => void;
  onClose: () => void;
  /** In the main check-in flow: the primary button goes on to the ritual. */
  onStart?: () => void;
  startLabel?: string;
}

/**
 * STAND-IN plan view so the demo runs end to end (scan, pick, plan).
 * Lawrence's results screen (card 8) replaces this whole file, plus
 * styles/plan-preview.css and lib/plan/preview.ts. The only wiring is in
 * App.tsx where <PlanPreview> is rendered from usePlan().plan, so swapping
 * it is one import and one element.
 */
export function PlanPreview({ plan, summary, refining = false, personalised = false, standardReason, placeholder, controls, catalogue = activeCatalogue, afterPicture, onEdit, onClose, onStart, startLabel = 'Start my ritual' }: PlanPreviewProps) {
  const groups = groupByPeriod(plan);
  // The plan before the last change, so a slider move can say what it did.
  const seen = useRef<{ current: Plan; previous: Plan | null }>({ current: plan, previous: null });
  // Only move on when the steps really changed, so a rebuild with the same steps keeps the line showing.
  if (seen.current.current !== plan) {
    const moved = diffPlans(seen.current.current, plan);
    seen.current = moved.added.length + moved.removed.length > 0
      ? { current: plan, previous: seen.current.current }
      : { ...seen.current, current: plan };
  }
  const previous = seen.current.previous;
  const diff = diffPlans(previous, plan);
  const changeLine = diffSummary(diff, previous, plan);
  const waiting = plan.fit?.dropped ?? [];
  const learn = learnMoreItems(plan, catalogue);
  const shopping = shoppingList(plan);
  // The concern names the person recognises, from the plan itself, with the catalogue name as the fallback
  const nameOf = new Map(plan.concerns.map((c) => [c.id, c.label] as const));
  const forConcerns = (ids: readonly string[]) => ids.map((id) => nameOf.get(id) ?? labelFor(id)).join(', ');

  return (
    <section className="plan-preview" aria-label="Your plan">
      <header className="plan-preview__header">
        <p className="eyebrow">Your plan</p>
        {placeholder && <span className="plan-preview__badge">Demo data</span>}
        <button type="button" className="mirror-action mirror-action--ghost" onClick={onClose}>
          Close
        </button>
      </header>

      {controls}

      {changeLine && (
        <p className="plan-preview__change" role="status" aria-live="polite">
          {changeLine}
        </p>
      )}

      {waiting.length > 0 && (
        <details className="plan-preview__waiting">
          <summary>Would fit with more time or money</summary>
          <ul className="plan-preview__steps">
            {waiting.map((d) => (
              <li key={d.entryId}>
                <span className="plan-preview__step-name">{d.name}</span>
                <span className="plan-preview__step-meta">
                  {formatMinutes(d.minutesPerDay)} · {formatGBP(d.costGBP)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!refining && !personalised && standardReason && (
        <p className="rail-copy rail-copy--muted" role="status" aria-live="polite">
          {standardReason === 'guest'
            ? 'This is the standard plan. Sign in and the mirror will personalise it for you.'
            : 'This is the standard plan. The mirror could not personalise it just now.'}
        </p>
      )}

      {refining && (
        <p className="plan-preview__thinking" role="status" aria-live="polite">
          Thinking about your plan...
        </p>
      )}

      {!refining && personalised && (
        <p className="rail-copy rail-copy--muted" role="status" aria-live="polite">
          Personalised for you
        </p>
      )}

      <div className={`plan-preview__body${refining ? ' is-refining' : ''}`} aria-busy={refining}>
        {plan.leadsWithProfessional && <p className="plan-preview__note">{SEE_A_PROFESSIONAL_NOTE}</p>}

        {summary && <p className="plan-preview__summary">{summary}</p>}

        {plan.steps.length === 0 ? (
          <p className="rail-copy">
            {plan.concerns.length === 0
              ? 'Nothing to change, then. Keep doing what you love, and we will check in again in '
              : 'We have no steps for that yet. We will check in again in '}
            {plan.checkInAfterDays} days.
          </p>
        ) : (
          <>
            <p className="plan-preview__totals">
              {formatMinutes(plan.totalMinutesPerDay)} a day, {formatGBP(plan.totalCostGBP)} to start. Check in after{' '}
              {plan.checkInAfterDays} days.
            </p>

            {groups.map((group) => (
              <div key={group.period} className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  {group.label} <span>{formatMinutes(group.minutes)}</span>
                </h3>
                <ul className="plan-preview__steps">
                  {group.steps.map((step) => (
                    <li key={step.entryId} className={step.tier === 3 ? 'is-pointer' : undefined}>
                      <span className="plan-preview__step-name">{step.name}</span>
                      {step.tier === 3 && <span className="plan-preview__pointer">See a professional</span>}
                      <span className="plan-preview__step-concern">For: {forConcerns(step.concerns)}</span>
                      <span className="plan-preview__step-meta">
                        {formatMinutes(step.minutesPerDay)} · {formatGBP(step.costGBP)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {shopping.itemCount > 0 && (
              <div className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  Shopping list <span>{formatGBP(shopping.totalGBP)}</span>
                </h3>
                {shopping.groups.map((g) => (
                  <div key={g.tier}>
                    <p className="plan-preview__tier">{g.label}</p>
                    <ul className="plan-preview__steps">
                      {g.items.map((item) => (
                        <li key={item.entryId}>
                          <span className="plan-preview__step-name">{item.name}</span>
                          <span className="plan-preview__step-concern">For: {forConcerns(item.concerns)}</span>
                          <span className="plan-preview__step-meta">{formatGBP(item.costGBP)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {learn.length > 0 && (
          <div className="plan-preview__group plan-preview__learn">
            <h3 className="plan-preview__heading">Learn more</h3>
            <p className="rail-copy rail-copy--muted">Just for reading. Nothing here is on your to do list.</p>
            <ul className="plan-preview__steps">
              {learn.map((item) => (
                <li key={item.id}>
                  <span className="plan-preview__step-name">{item.name}</span>
                  <span className="plan-preview__step-concern">{item.description}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {afterPicture}
      </div>

      <footer className="plan-preview__footer">
        {onStart && (
          <button type="button" className="mirror-action mirror-action--primary" onClick={onStart}>
            {startLabel}
          </button>
        )}
        <button
          type="button"
          className={`mirror-action ${onStart ? 'mirror-action--ghost' : 'mirror-action--primary'}`}
          onClick={onEdit}
        >
          Change my picks
        </button>
        <p className="rail-copy rail-copy--muted">{NOT_MEDICAL_ADVICE_NOTE}</p>
      </footer>
    </section>
  );
}
