import type { MeshStatus } from '../hooks/useFaceMesh';
import { SCAN_STEPS, type UseGuidedScanResult } from '../hooks/useGuidedScan';
import { HINT_COPY, type AlignmentMetrics } from '../lib/vision/alignment';

interface ScanPanelProps {
  scan: UseGuidedScanResult;
  /** True once a scan has been accepted this session. */
  hasScan: boolean;
  meshStatus: MeshStatus;
  alignment: AlignmentMetrics;
  /** Whether the guide face was matched to their measured skin tone. */
  guideMatched: boolean;
  onChangeGuide: () => void;
  /** Measured skin tone (ITA), shown in the open. Null before a reading. */
  skinIta: number | null;
  voiceSupported: boolean;
  voiceOn: boolean;
  onToggleVoice: () => void;
}

/** Guided scan prompts and controls. Lives on the right rail, never over the face. */
export function ScanPanel({
  scan,
  hasScan,
  meshStatus,
  alignment,
  guideMatched,
  onChangeGuide,
  skinIta,
  voiceSupported,
  voiceOn,
  onToggleVoice,
}: ScanPanelProps) {
  const voiceToggle = voiceSupported && (
    <button
      type="button"
      className="mirror-action mirror-action--ghost guide-switch"
      onClick={onToggleVoice}
      aria-pressed={voiceOn}
    >
      {voiceOn ? '◉ Voice guide on' : '○ Voice guide off'}
    </button>
  );
  const { phase, stepIndex, frameScores, bestFrame, errorMessage, start, retake, accept, cancel } = scan;
  const scanning = phase === 'aligning' || phase === 'capturing';

  // Nothing hidden: show every frame's sharpness and which one we kept
  const telemetry = frameScores.length > 0 && (
    <dl className="hud-readout" aria-label="Frame sharpness">
      {frameScores.map((score, i) => (
        <div key={i} className={`hud-readout__row ${i === bestFrame ? 'is-kept' : ''}`}>
          <dt>Frame {i + 1}</dt>
          <dd>
            {Math.round(score)}
            {i === bestFrame ? ' ◂ kept' : ''}
          </dd>
        </div>
      ))}
    </dl>
  );

  const meshLive = meshStatus === 'ready';
  // Live geometry from the mesh, in the open, while lining up
  const meshReadout = meshLive && phase === 'aligning' && (
    <dl className="hud-readout" aria-label="Face alignment">
      <div className={`hud-readout__row ${alignment.aligned ? 'is-kept' : ''}`}>
        <dt>Face</dt>
        <dd>{alignment.found ? (alignment.aligned ? 'Locked' : 'Tracking') : 'Searching'}</dd>
      </div>
      {alignment.found && (
        <>
          <div className="hud-readout__row">
            <dt>Tilt</dt>
            <dd>{alignment.rollDeg.toFixed(1)}°</dd>
          </div>
          <div className="hud-readout__row">
            <dt>Offset</dt>
            <dd>
              {Math.round(alignment.offsetX * 100)},{Math.round(alignment.offsetY * 100)}
            </dd>
          </div>
          <div className="hud-readout__row">
            <dt>Fill</dt>
            <dd>{Math.round(alignment.sizeRatio * 100)}%</dd>
          </div>
          <div className="hud-readout__row">
            <dt>Turn</dt>
            <dd>{Math.round(alignment.turnX * 100)}</dd>
          </div>
          <div className="hud-readout__row">
            <dt>Nod</dt>
            <dd>{Math.round(alignment.pitch * 100)}</dd>
          </div>
          {skinIta !== null && (
            <div className="hud-readout__row">
              <dt>Tone ITA</dt>
              <dd>{Math.round(skinIta)}°</dd>
            </div>
          )}
        </>
      )}
    </dl>
  );

  if (phase === 'done') {
    return (
      <div className="scan-panel" aria-live="polite">
        <p className="scan-step-label">Here's you today</p>
        <p className="rail-copy">Happy with this one? Next we'll take a gentle look at it together.</p>
        {scan.photo && (
          <ul className="scan-angles" aria-label="Angles captured">
            {(['left', 'right', 'up', 'down'] as const).map((pose) => {
              const angle = scan.photo?.angles.find((a) => a.pose === pose);
              return (
                <li key={pose} className={`scan-angle ${angle?.confirmed ? 'is-confirmed' : ''}`}>
                  {angle ? <img src={angle.dataUrl} alt={`Your ${pose} angle`} /> : <span className="scan-angle__empty" />}
                  <span className="scan-angle__label">
                    {pose} {angle ? (angle.confirmed ? '✓' : '·') : 'skipped'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {telemetry}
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
          {phase === 'capturing'
            ? 'Snapping now…'
            : meshLive && (current.id === 'straight' || current.id === 'still')
              ? HINT_COPY[alignment.hint]
              : scan.retries > 0
                ? "Not seen yet. Turn a little further and hold it."
                : current.hint}
        </p>
        {scan.retries > 0 && current.id !== 'straight' && phase === 'aligning' && (
          <button type="button" className="mirror-action mirror-action--ghost" onClick={scan.skipStep}>
            Skip this angle
          </button>
        )}
        <button type="button" className="mirror-action mirror-action--ghost guide-switch" onClick={onChangeGuide}>
          {guideMatched ? 'Guide matched to your skin tone · Swap' : 'Swap guide'}
        </button>
        {voiceToggle}
        {meshReadout}
        {telemetry}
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
      {voiceToggle}
    </div>
  );
}
