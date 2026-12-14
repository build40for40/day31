interface VoiceNoteDockProps {
  recording: boolean;
  liveTranscript: string;
  savedNote: string;
  expanded: boolean;
  errorMessage?: string | null;
  onToggleExpand: () => void;
  onToggleRecord: () => void;
}

/**
 * Bottom-right voice note control:
 * - Circular mic button to dictate today's note (no text inputs).
 * - Once a note exists, a `^` chevron toggle appears beside the mic to
 *   smoothly show or hide the dictated note card above the dock.
 */
export function VoiceNoteDock({
  recording,
  liveTranscript,
  savedNote,
  expanded,
  errorMessage,
  onToggleExpand,
  onToggleRecord,
}: VoiceNoteDockProps) {
  const hasNote = savedNote.trim().length > 0;
  const hasError = !recording && Boolean(errorMessage?.trim());
  const showCard = recording || hasError || (hasNote && expanded);

  return (
    <div className="voice-dock" aria-label="Daily voice note">
      {showCard && (
        <div
          className={`voice-note-card ${recording ? 'is-live' : ''} ${hasError ? 'is-error' : ''}`.trim()}
          role={hasError ? 'alert' : 'status'}
          aria-live={hasError ? 'assertive' : 'polite'}
        >
          <div className="voice-note-card__head">
            {recording ? (
              <>
                <span className="voice-caption__pulse" aria-hidden="true" />
                <span className="voice-note-card__eyebrow">Listening</span>
              </>
            ) : hasError ? (
              <span className="voice-note-card__eyebrow">Microphone</span>
            ) : (
              <span className="voice-note-card__eyebrow">Today&rsquo;s note</span>
            )}
          </div>
          <p className="voice-note-card__text">
            {recording
              ? liveTranscript
                ? `“${liveTranscript}”`
                : 'Speak freely… tap mic when finished.'
              : hasError
                ? errorMessage
                : `“${savedNote}”`}
          </p>
        </div>
      )}

      <div className="voice-dock__controls">
        {hasNote && !recording && (
          <button
            type="button"
            className={`voice-toggle-btn ${expanded ? 'is-expanded' : ''}`}
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide voice note' : 'Show voice note'}
            title={expanded ? 'Hide note' : 'Show note'}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="M6 14.5 12 8.5l6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}

        <button
          type="button"
          className={`voice-record-btn ${recording ? 'is-recording' : ''} ${hasNote ? 'has-note' : ''}`}
          onClick={onToggleRecord}
          aria-pressed={recording}
          aria-label={recording ? 'Stop recording daily note' : 'Record a daily voice note'}
          title={recording ? 'Stop & save note' : 'Record daily voice note'}
        >
          {recording ? (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0M12 17v4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {hasNote && !recording && <span className="voice-record-btn__dot" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
