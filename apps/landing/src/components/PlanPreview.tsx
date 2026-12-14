import type { ReactNode } from 'react';
import type { Plan } from '@day31/journey';
import { NOT_MEDICAL_ADVICE_NOTE, SEE_A_PROFESSIONAL_NOTE, getVoice, type VoiceId } from '@day31/voice';

import { labelFor } from '../lib/concerns/picker';
import { effortOf, formatGBP, formatMinutes, groupByPeriod, itemsToBuy } from '../lib/plan/preview';
import '../styles/plan-preview.css';

interface PlanPreviewProps {
  plan: Plan;
  /** The tone of voice the plan intro is written in. Defaults to the default voice. */
  voiceId?: VoiceId;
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
  /** Optional slot for the fit sliders (card 7), shown under the plan so the suggestion comes first. */
  controls?: ReactNode;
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
export function PlanPreview({ plan, voiceId, summary, refining = false, personalised = false, standardReason, placeholder, controls, afterPicture, onEdit, onClose, onStart, startLabel = 'Start my ritual' }: PlanPreviewProps) {
  const groups = groupByPeriod(plan);
  const toBuy = itemsToBuy(plan);
  const intro = getVoice(voiceId).planIntro;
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

      {!refining && !personalised && standardReason && (
        <p className="rail-copy rail-copy--muted" role="status" aria-live="polite">
          {standardReason === 'guest'
            ? 'This is the standard plan. Sign in and the mirror will personalise it for you.'
            : 'This is the standard plan. The mirror could not personalise it just now.'}
        </p>
      )}

      {(refining || personalised) && (
        <p className="rail-copy rail-copy--muted" role="status" aria-live="polite">
          {refining ? 'Refining your plan' : 'Personalised for you'}
        </p>
      )}

      <div className="plan-preview__body">
        <p className="plan-preview__intro">{intro}</p>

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
              {formatMinutes(plan.totalMinutesPerDay)} a day, {formatGBP(plan.totalCostGBP)} to start.
            </p>

            <dl className="plan-preview__facts">
              <div>
                <dt>Time</dt>
                <dd>{formatMinutes(plan.totalMinutesPerDay)} a day</dd>
              </div>
              <div>
                <dt>Effort</dt>
                <dd>{effortOf(plan)}</dd>
              </div>
              <div>
                <dt>Cost</dt>
                <dd>{formatGBP(plan.totalCostGBP)}</dd>
              </div>
              <div>
                <dt>Check in</dt>
                <dd>After {plan.checkInAfterDays} days</dd>
              </div>
            </dl>

            <div className="plan-preview__group">
              <h3 className="plan-preview__heading">
                What you will need <span>{toBuy.length === 0 ? 'Nothing to buy' : formatGBP(plan.totalCostGBP)}</span>
              </h3>
              {toBuy.length === 0 ? (
                <p className="rail-copy rail-copy--muted">This plan is all habits, so there is nothing to buy.</p>
              ) : (
                <ul className="plan-preview__steps">
                  {toBuy.map((item) => (
                    <li key={item.entryId}>
                      <span className="plan-preview__step-name">{item.name}</span>
                      <span className="plan-preview__step-meta">{formatGBP(item.costGBP)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <h3 className="plan-preview__section">The plan</h3>
            {groups.map((group) => (
              <div key={group.period} className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  {group.label} <span>{formatMinutes(group.minutes)}</span>
                </h3>
                <ul className="plan-preview__steps">
                  {group.steps.map((step) => (
                    <li key={step.entryId}>
                      <span className="plan-preview__step-name">{step.name}</span>
                      {step.origin === 'mirror' && <span className="plan-preview__step-concern">The mirror's idea</span>}
                      <span className="plan-preview__step-concern">For: {forConcerns(step.concerns)}</span>
                      {step.origin === 'mirror' && step.tier === 2 && step.safetyNotes && (
                        <span className="plan-preview__step-concern">{step.safetyNotes}</span>
                      )}
                      <span className="plan-preview__step-meta">
                        {formatMinutes(step.minutesPerDay)} · {formatGBP(step.costGBP)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {controls && (
              <div className="plan-preview__adjust">
                <h3 className="plan-preview__section">Make it fit your life</h3>
                <p className="rail-copy rail-copy--muted">More time or budget adds steps. Less takes the smallest wins out.</p>
                {controls}
              </div>
            )}
          </>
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
