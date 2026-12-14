import { SCAN_STEPS, type UseGuidedScanResult } from '../hooks/useGuidedScan';

interface ScanPanelProps {
  scan: UseGuidedScanResult;
  /** True once a scan has been accepted this session. */
  hasScan: boolean;
}

/** Guided scan prompts and controls. Lives on the right rail, never over the face. */
export function ScanPanel({ scan, hasScan }: ScanPanelProps) {
  const { phase, stepIndex, errorMessage, start, retake, accept, cancel } = scan;
  const scanning = phase === 'aligning' || phase === 'capturing';

  if (phase === 'done') {
    return (
      <div className="scan-panel" aria-live="polite">
        <p className="scan-step-label">Here's you today</p>
        <p className="rail-copy">Happy with this one? Next we'll take a gentle look at it together.</p>
        <div className="scan-actions">
          <button type="button" className="mirror-action mirror-action--primary" onClick={accept}>
            Use this
          </button>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={retake}>
            Retake
          </button>
        </div>
      </div>
    );
  }

  if (scanning) {
    const current = SCAN_STEPS[stepIndex];
    return (
      <div className="scan-panel" aria-live="polite">
        <ol className="scan-steps" aria-label="Scan steps">
          {SCAN_STEPS.map((step, i) => (
            <li
              key={step.id}
              className={`scan-step ${i === stepIndex ? 'is-current' : ''} ${i < stepIndex ? 'is-done' : ''}`}
              aria-current={i === stepIndex ? 'step' : undefined}
            >
              {step.label}
            </li>
          ))}
        </ol>
        <p className="rail-copy rail-copy--muted scan-hint">
          {phase === 'capturing' ? 'Snapping now…' : current.hint}
        </p>
        <button type="button" className="mirror-action mirror-action--ghost" onClick={cancel}>
          Stop scan
        </button>
      </div>
    );
  }

  return (
    <div className="scan-panel">
      {phase === 'error' && errorMessage && (
        <p className="rail-error" role="status">
          {errorMessage}
        </p>
      )}
      {hasScan && phase === 'idle' && (
        <p className="rail-copy rail-copy--muted">Scan saved. Your read on it lands here soon.</p>
      )}
      <button type="button" className="mirror-action mirror-action--primary" onClick={start}>
        {phase === 'error' ? 'Try the scan again' : hasScan ? 'Scan again' : 'Start a guided scan'}
      </button>
    </div>
  );
}
