import { useState } from 'react';
import { addDays, formatShortDialDate } from '../lib/mirror/demoHistory';

export type MirrorPreviewState = 'pre-setup' | 'post-onboarding' | 'morning' | 'night';

interface DevStateBarProps {
  mirrorState: MirrorPreviewState;
  onChangeState: (next: MirrorPreviewState) => void;
  todayKey: string;
  onChangeTodayKey: (next: string) => void;
  onResetRitual: () => void;
}

const STATE_OPTIONS: { id: MirrorPreviewState; label: string }[] = [
  { id: 'pre-setup', label: 'Pre-setup' },
  { id: 'post-onboarding', label: 'Post-onboarding' },
  { id: 'morning', label: 'Morning' },
  { id: 'night', label: 'Night' },
];

/**
 * Compact collapsible dev state & date switcher (bottom-left).
 * Lets you swap instantly between known UI states and dates while iterating.
 */
export function DevStateBar({
  mirrorState,
  onChangeState,
  todayKey,
  onChangeTodayKey,
  onResetRitual,
}: DevStateBarProps) {
  const [expanded, setExpanded] = useState(true);

  if (!expanded) {
    return (
      <div className="dev-switcher is-collapsed">
        <button
          type="button"
          className="dev-switcher__toggle"
          onClick={() => setExpanded(true)}
          aria-label="Open state switcher"
        >
          <span className="dev-switcher__dot" aria-hidden="true" />
          <span>{STATE_OPTIONS.find((s) => s.id === mirrorState)?.label}</span>
          <span className="dev-switcher__sep">·</span>
          <span>{formatShortDialDate(todayKey)}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="dev-switcher" role="region" aria-label="Preview state and date controls">
      <div className="dev-switcher__states">
        {STATE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`dev-switcher__chip ${mirrorState === opt.id ? 'is-active' : ''}`}
            onClick={() => onChangeState(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="dev-switcher__divider" aria-hidden="true" />

      <div className="dev-switcher__date">
        <button
          type="button"
          className="dev-switcher__step"
          onClick={() => onChangeTodayKey(addDays(todayKey, -1))}
          aria-label="Previous day"
        >
          −
        </button>
        <span className="dev-switcher__date-text">{formatShortDialDate(todayKey)}</span>
        <button
          type="button"
          className="dev-switcher__step"
          onClick={() => onChangeTodayKey(addDays(todayKey, 1))}
          aria-label="Next day"
        >
          +
        </button>
        <button
          type="button"
          className="dev-switcher__step dev-switcher__step--text"
          onClick={() => onChangeTodayKey('2026-12-01')}
          title="Jump to 1st of month"
        >
          1 Dec
        </button>
        <button
          type="button"
          className="dev-switcher__step dev-switcher__step--text"
          onClick={onResetRitual}
          title="Reset current ritual progress"
        >
          Reset
        </button>
      </div>

      <button
        type="button"
        className="dev-switcher__collapse"
        onClick={() => setExpanded(false)}
        aria-label="Collapse state switcher"
        title="Collapse"
      >
        ×
      </button>
    </div>
  );
}
