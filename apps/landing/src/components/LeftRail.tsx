import type { RitualPeriod, RoutineStep } from '../hooks/useRoutine';

interface LeftRailProps {
  period: RitualPeriod;
  onPeriodChange: (period: RitualPeriod) => void;
  steps: RoutineStep[];
  completedCount: number;
  totalCount: number;
  onToggleStep: (id: string) => void;
  /** The rows come from the person's plan. */
  followsPlan?: boolean;
}

const REFRAME_PROMPTS: Record<RitualPeriod, string> = {
  morning: 'Begin with care, not comparison.',
  evening: 'Wash the day off gently. Your skin is living, not performing.',
};

export function LeftRail({
  period,
  onPeriodChange,
  steps,
  completedCount,
  totalCount,
  onToggleStep,
  followsPlan = false,
}: LeftRailProps) {
  return (
    <aside className="side-rail side-rail--left" aria-label="Daily ritual">
      <header className="rail-block rail-header">
        <p className="eyebrow">Mirror on the wall</p>
        <h1 className="brand-title">Still</h1>
        <p className="reframe-note">{REFRAME_PROMPTS[period]}</p>
      </header>

      <section className="rail-block routine-section" aria-label="Routine checklist">
        <div className="section-heading-row">
          <div className="period-switch" role="tablist" aria-label="Ritual time">
            <button
              type="button"
              role="tab"
              aria-selected={period === 'morning'}
              className={`period-tab ${period === 'morning' ? 'is-active' : ''}`}
              onClick={() => onPeriodChange('morning')}
            >
              Morning
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'evening'}
              className={`period-tab ${period === 'evening' ? 'is-active' : ''}`}
              onClick={() => onPeriodChange('evening')}
            >
              Evening
            </button>
          </div>
          <span className="quiet-counter">
            {completedCount}/{totalCount}
          </span>
        </div>

        <ul className="routine-list">
          {steps.map((step) => (
            <li key={step.id} className="routine-item">
              <label className={`routine-label ${step.done ? 'is-done' : ''}`}>
                <input
                  type="checkbox"
                  checked={step.done}
                  onChange={() => onToggleStep(step.id)}
                  className="routine-checkbox"
                />
                <span className="routine-indicator" aria-hidden="true" />
                <span className="routine-text">
                  {step.label}
                  {(step.minutes || step.hint) && (
                    <span className="routine-meta">
                      {[step.minutes ? `${step.minutes} min` : '', step.hint ?? ''].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {followsPlan && steps.length === 0 && (
          <p className="routine-note">Nothing in your plan for this time of day.</p>
        )}
        {followsPlan && steps.length > 0 && <p className="routine-note">Your routine follows your plan.</p>}
      </section>
    </aside>
  );
}
