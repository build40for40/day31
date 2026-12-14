interface BottomDockProps {
  /** Main CTA label, tailored to current state and time of day. */
  ctaLabel: string;
  /** Softer treatment when the current ritual is already complete. */
  ctaSubtle?: boolean;
  onPrimaryAction: () => void;
  /** Quiet confirmation toast floating briefly above the CTA (e.g. "Reflection captured"). */
  toast?: string | null;
}

/**
 * Bottom-center focal action dock, kept cleanly below the chin so the face
 * stays completely unobstructed.
 */
export function BottomDock({
  ctaLabel,
  ctaSubtle = false,
  onPrimaryAction,
  toast = null,
}: BottomDockProps) {
  return (
    <div className="bottom-dock">
      {toast && (
        <div className="voice-caption" role="status" aria-live="polite">
          <span>{toast}</span>
        </div>
      )}

      <div className="bottom-dock__row">
        <button
          type="button"
          className={`central-cta ${ctaSubtle ? 'is-subtle' : ''}`}
          onClick={onPrimaryAction}
        >
          <span>{ctaLabel}</span>
          <svg className="central-cta__arrow" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M5 12h14m-5-5 5 5-5 5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
