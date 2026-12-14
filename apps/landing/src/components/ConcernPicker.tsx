import { NOT_MEDICAL_ADVICE_NOTE } from '@day31/voice';

import { NOTHING_LABEL, type PickerOption } from '../lib/concerns/picker';
import { FreeTextBox, type FreeTextBoxProps } from './FreeTextBox';
import '../styles/concern-picker.css';

interface ConcernPickerProps {
  options: PickerOption[];
  picked: string[];
  nothing: boolean;
  answered: boolean;
  onToggle: (id: string) => void;
  onToggleNothing: () => void;
  onShowPlan: () => void;
  onClose: () => void;
  /** The "in your own words" box. Left out, the picker is just the list. */
  freeText?: FreeTextBoxProps;
}

/**
 * "What would you like to work on?" The fallback for card 4's analysis: the
 * person taps their own concerns. Lives in a side panel, never over the face.
 */
export function ConcernPicker({
  options,
  picked,
  nothing,
  answered,
  onToggle,
  onToggleNothing,
  onShowPlan,
  onClose,
  freeText,
}: ConcernPickerProps) {
  return (
    <section className="picker-panel" aria-label="Pick what to work on">
      <header className="picker-panel__header">
        <p className="eyebrow">Your call</p>
        <button type="button" className="mirror-action mirror-action--ghost" onClick={onClose}>
          Close
        </button>
      </header>

      <h2 className="picker-panel__title">What would you like to work on?</h2>
      <p className="rail-copy rail-copy--muted">Tap as many as feel right. You can change your mind any time.</p>

      {freeText && (
        <>
          <FreeTextBox {...freeText} />
          <p className="picker-or">Or pick from the list</p>
        </>
      )}

      <div className="picker-chips" role="group" aria-label="Concerns">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`picker-chip ${picked.includes(option.id) ? 'is-picked' : ''}`}
            aria-pressed={picked.includes(option.id)}
            onClick={() => onToggle(option.id)}
          >
            {option.label}
          </button>
        ))}
        <button
          type="button"
          className={`picker-chip picker-chip--nothing ${nothing ? 'is-picked' : ''}`}
          aria-pressed={nothing}
          onClick={onToggleNothing}
        >
          {NOTHING_LABEL}
        </button>
      </div>

      <div className="picker-panel__footer">
        <button type="button" className="mirror-action mirror-action--primary" onClick={onShowPlan} disabled={!answered}>
          Show my plan
        </button>
        <p className="rail-copy rail-copy--muted">{NOT_MEDICAL_ADVICE_NOTE}</p>
      </div>
    </section>
  );
}
