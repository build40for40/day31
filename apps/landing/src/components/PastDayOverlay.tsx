import { useEffect } from 'react';
import { formatLongDate, type DayRecord } from '../lib/mirror/demoHistory';

interface PastDayOverlayProps {
  record: DayRecord;
  onReturnToday: () => void;
}

/**
 * Calm editorial memory view revealed when the user scrolls the altimeter
 * dial to a previous day: check-in photo, voice note transcript, and completed routine.
 */
export function PastDayOverlay({ record, onReturnToday }: PastDayOverlayProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onReturnToday();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onReturnToday]);

  return (
    <section className="past-day" aria-label={`Memory from ${formatLongDate(record.dateKey)}`}>
      <div className="past-day__scrim" aria-hidden="true" />

      <div className="past-day__sheet">
        <header className="past-day__header">
          <div>
            <p className="past-day__eyebrow">Reflection</p>
            <h2 className="past-day__date">{formatLongDate(record.dateKey)}</h2>
          </div>
          <button type="button" className="glass-pill glass-pill--subtle" onClick={onReturnToday}>
            Return to today
          </button>
        </header>

        {!record.hasEntry ? (
          <div className="past-day__empty">
            <p className="past-day__empty-title">A quiet day</p>
            <p className="past-day__empty-copy">No check-in or voice note was recorded on this day.</p>
          </div>
        ) : (
          <div className="past-day__grid">
            {/* Check-in photo */}
            <figure className="past-day__photo-frame">
              {record.photoUrl ? (
                <img
                  src={record.photoUrl}
                  alt={`Check-in reflection from ${formatLongDate(record.dateKey)}`}
                  className="past-day__photo"
                />
              ) : (
                <div className="past-day__photo-placeholder">
                  <span>No photo taken</span>
                </div>
              )}
            </figure>

            {/* Voice note + completed routines */}
            <div className="past-day__details">
              <div className="past-day__block">
                <div className="past-day__block-head">
                  <svg className="past-day__icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                    <path
                      d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0M12 17v4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="past-day__label">Voice note</span>
                </div>
                {record.voiceNote ? (
                  <blockquote className="past-day__note">&ldquo;{record.voiceNote}&rdquo;</blockquote>
                ) : (
                  <p className="past-day__muted">No voice note recorded.</p>
                )}
              </div>

              <div className="past-day__block">
                <span className="past-day__label">Rituals completed</span>
                {record.routines.length === 0 ? (
                  <p className="past-day__muted">No ritual logged.</p>
                ) : (
                  <div className="past-day__routines">
                    {record.routines.map((group) => (
                      <div key={group.period} className="past-day__routine-group">
                        <div className="past-day__routine-head">
                          <span className="past-day__routine-title">
                            {group.period === 'morning' ? 'Morning' : 'Evening'}
                          </span>
                          <span className="past-day__routine-count">
                            {group.completed.length}/{group.total}
                          </span>
                        </div>
                        <ul className="past-day__step-list">
                          {group.completed.map((step) => (
                            <li key={step} className="past-day__step">
                              <span className="past-day__check" aria-hidden="true">
                                ✓
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
