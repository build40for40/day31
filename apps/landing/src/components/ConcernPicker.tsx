import { NOT_MEDICAL_ADVICE_NOTE } from '@day31/voice';

import {
  ASK_EYEBROW,
  ASK_JUST_LOOK,
  ASK_SCAN,
  ASK_SUBTITLE,
  ASK_TITLE,
  NOTHING_TO_WORK_ON,
  TAGS_EMPTY,
  TAGS_LABEL,
  TAG_REMOVE,
} from '../lib/concerns/copy';
import { labelFor } from '../lib/concerns/picker';
import { FreeTextBox, type FreeTextBoxProps } from './FreeTextBox';
import '../styles/concern-picker.css';

interface ConcernPickerProps {
  /** Kept so the caller does not change: the list of every concern is no longer shown. */
  options?: unknown;
  picked: string[];
  nothing: boolean;
  answered: boolean;
  onToggle: (id: string) => void;
  onToggleNothing: () => void;
  onShowPlan: () => void;
  onClose: () => void;
  /** The "in your own words" box. */
  freeText?: FreeTextBoxProps;
  /**
   * Ask first mode: shown before the scan. Your own words lead, and the footer
   * goes on to the scan instead of the plan.
   */
  ask?: { onScan: () => void; onJustLook: () => void };
}

/**
 * Only what the mirror understood, as removable tags with the catalogue's own
 * names. There is no list of the other concerns to browse: people say it in
 * their own words, and take a tag off if it got one wrong.
 */
export function ConcernTags({ picked, nothing, onRemove, onToggleNothing }: { picked: readonly string[]; nothing: boolean; onRemove: (id: string) => void; onToggleNothing?: () => void }) {
  return (
    <div className="picker-tags" role="group" aria-label={TAGS_LABEL}>
      {picked.length === 0 && !nothing && <p className="rail-copy rail-copy--muted picker-tags__empty">{TAGS_EMPTY}</p>}
      {picked.length > 0 && (
        <ul className="picker-chips">
          {picked.map((id) => (
            <li key={id}>
              <button type="button" className="picker-chip is-picked picker-tag" aria-label={TAG_REMOVE(labelFor(id))} onClick={() => onRemove(id)}>
                {labelFor(id)}
                <span aria-hidden="true" className="picker-tag__x">
                  {' '}
                  &times;
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {onToggleNothing && (
        <button type="button" className={`picker-chip picker-chip--nothing ${nothing ? 'is-picked' : ''}`} aria-pressed={nothing} onClick={onToggleNothing}>
          {NOTHING_TO_WORK_ON}
        </button>
      )}
    </div>
  );
}

/**
 * "What would you like to work on?" The person says it in their own words,
 * typed or spoken. Lives in a side panel, never over the face.
 */
export function ConcernPicker({ picked, nothing, answered, onToggle, onToggleNothing, onShowPlan, onClose, freeText, ask }: ConcernPickerProps) {
  if (ask) {
    return (
      <section className="picker-panel picker-panel--ask" aria-label={ASK_TITLE}>
        <header className="picker-panel__header">
          <p className="eyebrow">{ASK_EYEBROW}</p>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={onClose}>
            Close
          </button>
        </header>

        <h2 className="picker-panel__title">{ASK_TITLE}</h2>
        <p className="rail-copy rail-copy--muted">{ASK_SUBTITLE}</p>

        {freeText && <FreeTextBox {...freeText} />}

        <ConcernTags picked={picked} nothing={false} onRemove={onToggle} />

        <div className="picker-panel__footer">
          <button type="button" className="mirror-action mirror-action--primary" onClick={ask.onScan} disabled={!answered}>
            {ASK_SCAN}
          </button>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={ask.onJustLook}>
            {ASK_JUST_LOOK}
          </button>
          <p className="rail-copy rail-copy--muted">{NOT_MEDICAL_ADVICE_NOTE}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="picker-panel" aria-label="What to work on">
      <header className="picker-panel__header">
        <p className="eyebrow">Your call</p>
        <button type="button" className="mirror-action mirror-action--ghost" onClick={onClose}>
          Close
        </button>
      </header>

      <h2 className="picker-panel__title">What would you like to work on?</h2>
      <p className="rail-copy rail-copy--muted">Say it how you would say it to a friend. You can change your mind any time.</p>

      {freeText && <FreeTextBox {...freeText} />}

      <ConcernTags picked={picked} nothing={nothing} onRemove={onToggle} onToggleNothing={onToggleNothing} />

      <div className="picker-panel__footer">
        <button type="button" className="mirror-action mirror-action--primary" onClick={onShowPlan} disabled={!answered}>
          Show my plan
        </button>
        <p className="rail-copy rail-copy--muted">{NOT_MEDICAL_ADVICE_NOTE}</p>
      </div>
    </section>
  );
}
