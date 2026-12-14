import { useEffect } from 'react';
import type { RitualPeriod, RoutineStep } from '../hooks/useRoutine';

interface RitualOverlayProps {
  period: RitualPeriod;
  steps: RoutineStep[];
  activeStepIndex: number;
  photoPromptOpen: boolean;
  cameraLive: boolean;
  onEnableCamera?: () => void;
  onSelectStep: (index: number) => void;
  onToggleStep: (id: string) => void;
  onCompleteCurrentStep: () => void;
  onSnapPhoto: () => void;
  onSkipPhoto: () => void;
  onClose: () => void;
}

function stepMinutes(minutes?: number): number {
  return Math.max(1, Math.round(minutes ?? 1));
}

/**
 * Active ritual mode:
 * - Bottom-left: minimal vertical checklist so progress is always calm & scannable.
 * - Bottom-center (below chin): one-step-at-a-time guided card, transitioning
 *   gently into an optional check-in photo prompt at the end.
 */
export function RitualOverlay({
  period,
  steps,
  activeStepIndex,
  photoPromptOpen,
  cameraLive,
  onEnableCamera,
  onSelectStep,
  onToggleStep,
  onCompleteCurrentStep,
  onSnapPhoto,
  onSkipPhoto,
  onClose,
}: RitualOverlayProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const currentStep = steps[activeStepIndex] ?? steps[0];
  const isLastStep = activeStepIndex >= steps.length - 1;
  const periodTitle = period === 'morning' ? 'Morning ritual' : 'Night ritual';
  const totalMinutes = steps.reduce((sum, s) => sum + stepMinutes(s.minutes), 0);
  const currentMinutes = currentStep ? stepMinutes(currentStep.minutes) : 1;
  const primaryStepLabel = isLastStep
    ? 'Finish ritual'
    : currentStep?.done
      ? 'Next'
      : 'Done · Next';

  return (
    <>
      {/* Minimal vertical checklist on the bottom-left */}
      <aside className="ritual-checklist" aria-label={`${periodTitle} steps`}>
        <p className="ritual-checklist__eyebrow">
          {periodTitle} · {totalMinutes} min
        </p>
        <ol className="ritual-checklist__list">
          {steps.map((step, idx) => {
            const isActive = !photoPromptOpen && idx === activeStepIndex;
            const mins = stepMinutes(step.minutes);
            return (
              <li key={step.id} className="ritual-checklist__item">
                <button
                  type="button"
                  className={`ritual-checklist__btn ${step.done ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
                  onClick={() => {
                    if (isActive) {
                      onToggleStep(step.id);
                    } else {
                      onSelectStep(idx);
                    }
                  }}
                >
                  <span className="ritual-checklist__indicator" aria-hidden="true">
                    {step.done ? '✓' : ''}
                  </span>
                  <span className="ritual-checklist__label">{step.label}</span>
                  <span className="ritual-checklist__time">{mins}m</span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>

      {/* One-step-at-a-time focus card (or end-of-ritual photo prompt) at bottom-center */}
      <div className="ritual-focus" role="region" aria-live="polite" aria-label="Current ritual step">
        {photoPromptOpen ? (
          <div className="ritual-card ritual-card--photo">
            <p className="ritual-card__eyebrow">{periodTitle} complete</p>
            <h2 className="ritual-card__title">Capture today&rsquo;s reflection?</h2>
            <p className="ritual-card__hint">
              {cameraLive
                ? 'Saved privately to your timeline.'
                : 'Turn on your mirror camera to save a private reflection.'}
            </p>
            <div className="ritual-card__actions">
              {cameraLive ? (
                <button type="button" className="central-cta central-cta--compact" onClick={onSnapPhoto}>
                  Snap photo
                </button>
              ) : (
                <button
                  type="button"
                  className="central-cta central-cta--compact"
                  onClick={() => onEnableCamera?.()}
                >
                  Open camera
                </button>
              )}
              <button type="button" className="glass-pill glass-pill--subtle" onClick={onSkipPhoto}>
                Skip
              </button>
            </div>
          </div>
        ) : (
          currentStep && (
            <div className="ritual-card">
              <div className="ritual-card__top">
                <span className="ritual-card__eyebrow">
                  Step {activeStepIndex + 1} of {steps.length} · {currentMinutes} min
                </span>
                <button
                  type="button"
                  className="ritual-card__close"
                  onClick={onClose}
                  aria-label="Exit ritual"
                >
                  ×
                </button>
              </div>
              <h2 className="ritual-card__title">{currentStep.label}</h2>
              <div className="ritual-card__actions">
                {activeStepIndex > 0 && (
                  <button
                    type="button"
                    className="glass-pill glass-pill--subtle"
                    onClick={() => onSelectStep(activeStepIndex - 1)}
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  className="central-cta central-cta--compact"
                  onClick={onCompleteCurrentStep}
                >
                  {primaryStepLabel}
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </>
  );
}
