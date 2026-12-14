import { useId } from 'react';
import type { Plan, PlanConstraints } from '@day31/journey';

import { BUDGET_RANGE, MINUTES_RANGE, fitMessage } from '../lib/plan/fit';
import { formatGBP, formatMinutes } from '../lib/plan/format';
import '../styles/fit-controls.css';

interface FitControlsProps {
  constraints: PlanConstraints;
  onChange: (constraints: PlanConstraints) => void;
  /** The plan for those constraints, used for the kind "what you would keep" line. */
  plan: Plan;
}

/**
 * The time and budget sliders (card 7). Wired in App.tsx to usePlan(), so
 * moving one rebuilds the plan straight away. Self contained (own CSS, only
 * needs a Plan and the constraints), so it survives card 8 replacing
 * PlanPreview.
 *
 * Not included: "days you will commit to". PlanConstraints has no such field
 * and the agreed shared types are not changed for it.
 */
export function FitControls({ constraints, onChange, plan }: FitControlsProps) {
  const id = useId();
  const message = fitMessage(plan);
  const { minutesPerDay, budgetGBP } = constraints;

  return (
    <section className="fit-controls" aria-label="Fit it to your life">
      <div className="fit-controls__row">
        <label htmlFor={`${id}-minutes`}>Time</label>
        <output htmlFor={`${id}-minutes`}>{formatMinutes(minutesPerDay)}</output>
        <input
          id={`${id}-minutes`}
          type="range"
          {...MINUTES_RANGE}
          value={minutesPerDay}
          aria-valuetext={`${formatMinutes(minutesPerDay)} a day`}
          onChange={(e) => onChange({ ...constraints, minutesPerDay: Number(e.target.value) })}
        />
      </div>

      <div className="fit-controls__row">
        <label htmlFor={`${id}-budget`}>Budget</label>
        <output htmlFor={`${id}-budget`}>{budgetGBP === 0 ? 'Habits only' : formatGBP(budgetGBP)}</output>
        <input
          id={`${id}-budget`}
          type="range"
          {...BUDGET_RANGE}
          value={budgetGBP}
          aria-valuetext={budgetGBP === 0 ? 'Habits only, no spend' : `${budgetGBP} pounds`}
          onChange={(e) => onChange({ ...constraints, budgetGBP: Number(e.target.value) })}
        />
      </div>

      <p className="fit-controls__message" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
