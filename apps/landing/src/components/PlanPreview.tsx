import { useEffect, useMemo, type ReactNode } from 'react';
import type { Plan } from '@day31/journey';
import { shoppingList } from '@day31/plan';
import { SEE_A_PROFESSIONAL_NOTE, type VoiceId } from '@day31/voice';

import { formatGBP, formatMinutes } from '../lib/plan/preview';
import { routineFromPlan } from '../lib/routine/fromPlan';
import '../styles/plan-preview.css';

interface PlanPreviewProps {
  plan: Plan;
  /** Kept for caller compatibility. */
  voiceId?: VoiceId;
  /** Kept for caller compatibility. */
  placeholder?: boolean;
  /** The mirror is building the plan. With steps already on screen they are the previous plan and are dimmed. */
  refining?: boolean;
  /** Kept for caller compatibility. */
  summary?: string;
  /** Kept for caller compatibility. */
  personalised?: boolean;
  /** Kept for caller compatibility. */
  standardReason?: 'guest' | 'unavailable';
  /** Claude failed, so this is the standard plan. Said honestly, in one line. */
  standardNote?: boolean;
  /** Optional slot for the fit sliders (time & budget). */
  controls?: ReactNode;
  /** Kept for caller compatibility. */
  afterPicture?: ReactNode;
  onEdit?: () => void;
  onClose: () => void;
  /** In the main check-in flow: saves the plan and goes on to the ritual. */
  onStart?: () => void;
  startLabel?: string;
}

const EMPTY_DONE = new Set<string>();

function stepMinutes(minutes?: number): number {
  return Math.max(1, Math.round(minutes ?? 1));
}

/**
 * Minimal routine-focused plan view:
 * Time & budget sliders, Morning & Night routines with estimated duration,
 * compact shopping list, and a single Save plan action.
 */
export function PlanPreview({ plan, refining = false, standardNote = false, controls, onClose, onStart }: PlanPreviewProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const routines = useMemo(() => routineFromPlan(plan, EMPTY_DONE), [plan]);
  const shopping = useMemo(() => shoppingList(plan), [plan]);
  const shoppingItems = useMemo(() => shopping.groups.flatMap((g) => g.items), [shopping]);

  const morningMinutes = routines.morning.reduce((sum, s) => sum + stepMinutes(s.minutes), 0);
  const eveningMinutes = routines.evening.reduce((sum, s) => sum + stepMinutes(s.minutes), 0);
  const hasMorning = routines.morning.length > 0;
  const hasEvening = routines.evening.length > 0;
  const isEmpty = !hasMorning && !hasEvening;
  // Building for the first time: a calm loading line instead of an empty plan.
  const building = refining && isEmpty && plan.concerns.length > 0;

  return (
    <section className="plan-preview" aria-label="Your plan">
      <header className="plan-preview__header">
        <p className="eyebrow">Your routine</p>
        {refining && !building && (
          <span className="plan-preview__refining" role="status" aria-live="polite">
            Refining…
          </span>
        )}
        <button type="button" className="plan-preview__close" onClick={onClose} aria-label="Close">
          &times;
        </button>
      </header>

      {controls}

      <div className={`plan-preview__body${refining && !isEmpty ? ' plan-preview__body--refining' : ''}`} aria-busy={refining}>
        {standardNote && !refining && (
          <p className="plan-preview__note">This is the standard plan. The mirror could not personalise it just now.</p>
        )}
        {plan.leadsWithProfessional && <p className="plan-preview__note">{SEE_A_PROFESSIONAL_NOTE}</p>}

        {building ? (
          <p className="plan-preview__empty" role="status" aria-live="polite">The mirror is building your plan</p>
        ) : isEmpty ? (
          <p className="plan-preview__empty">Nothing to change right now.</p>
        ) : (
          <>
            {hasMorning && (
              <div className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  <span>Morning</span>
                  {morningMinutes > 0 && (
                    <span className="plan-preview__heading-meta">{formatMinutes(morningMinutes)}</span>
                  )}
                </h3>
                <ol className="plan-preview__list">
                  {routines.morning.map((step) => (
                    <li key={step.id} className="plan-preview__item">
                      <span className="plan-preview__indicator" aria-hidden="true" />
                      <span className="plan-preview__label">{step.label}</span>
                      <span className="plan-preview__duration">{stepMinutes(step.minutes)} min</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {hasEvening && (
              <div className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  <span>Night</span>
                  {eveningMinutes > 0 && (
                    <span className="plan-preview__heading-meta">{formatMinutes(eveningMinutes)}</span>
                  )}
                </h3>
                <ol className="plan-preview__list">
                  {routines.evening.map((step) => (
                    <li key={step.id} className="plan-preview__item">
                      <span className="plan-preview__indicator" aria-hidden="true" />
                      <span className="plan-preview__label">{step.label}</span>
                      <span className="plan-preview__duration">{stepMinutes(step.minutes)} min</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {shopping.itemCount > 0 && (
              <div className="plan-preview__group">
                <h3 className="plan-preview__heading">
                  <span>Shopping list</span>
                  <span className="plan-preview__heading-meta">{formatGBP(shopping.totalGBP)}</span>
                </h3>
                <ul className="plan-preview__list">
                  {shoppingItems.map((item) => (
                    <li key={item.entryId} className="plan-preview__shop-item">
                      <span className="plan-preview__label">{item.name}</span>
                      <span className="plan-preview__price">{formatGBP(item.costGBP)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <footer className="plan-preview__footer">
        <button type="button" className="plan-preview__save" onClick={onStart ?? onClose}>
          Save plan
        </button>
      </footer>
    </section>
  );
}
