import { useEffect, useState, type RefObject } from 'react';

import { SCAN_STEPS, type ScanPhase } from '../hooks/useGuidedScan';
import type { MeshStatus } from '../hooks/useFaceMesh';
import type { CameraStatus } from '../hooks/useMirrorCamera';

interface HudOverlayProps {
  status: CameraStatus;
  videoRef: RefObject<HTMLVideoElement | null>;
  scanPhase: ScanPhase;
  stepIndex: number;
  framesTaken: number;
  frameCount: number;
  meshStatus: MeshStatus;
  meshPoints: number;
}

const MESH_LABELS: Record<MeshStatus, string> = {
  off: 'Mesh off',
  loading: 'Mesh loading',
  ready: 'Mesh ready',
  failed: 'Mesh offline',
};

const ukTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const PHASE_LABELS: Record<ScanPhase, string> = {
  idle: 'Standby',
  aligning: 'Aligning',
  capturing: 'Capturing',
  done: 'Review',
  error: 'Retry',
};

/**
 * The instrument layer: corner brackets, a status line above the head and a
 * telemetry line below the chin. Says exactly what the mirror is doing, so
 * nothing is hidden. Purely decorative for screen readers.
 */
export function HudOverlay({
  status,
  videoRef,
  scanPhase,
  stepIndex,
  framesTaken,
  frameCount,
  meshStatus,
  meshPoints,
}: HudOverlayProps) {
  const [now, setNow] = useState(() => new Date());
  const isLive = status === 'live';

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const video = videoRef.current;
  const resolution = isLive && video?.videoWidth ? `${video.videoWidth}×${video.videoHeight}` : '----×----';

  const phaseDetail =
    scanPhase === 'aligning'
      ? `Step ${stepIndex + 1}/${SCAN_STEPS.length}`
      : scanPhase === 'capturing'
        ? `Frame ${Math.min(framesTaken + 1, frameCount)}/${frameCount}`
        : scanPhase === 'done'
          ? 'Sharpest frame kept'
          : isLive
            ? 'Ready'
            : 'Camera off';

  return (
    <div className={`hud hud--${scanPhase} ${isLive ? 'is-live' : ''}`} aria-hidden="true">
      <span className="hud-corner hud-corner--tl" />
      <span className="hud-corner hud-corner--tr" />
      <span className="hud-corner hud-corner--bl" />
      <span className="hud-corner hud-corner--br" />

      <div className="hud-line hud-line--top">
        <span className={`hud-dot ${isLive ? 'is-on' : ''}`} />
        <span>{isLive ? 'Live' : 'Offline'}</span>
        <span className="hud-sep">/</span>
        <span>{resolution}</span>
        <span className="hud-sep">/</span>
        <span>Mirrored</span>
        <span className="hud-sep">/</span>
        <span>{meshPoints > 0 ? `Mesh ${meshPoints} pts` : MESH_LABELS[meshStatus]}</span>
      </div>

      <div className="hud-line hud-line--bottom">
        <span>{ukTime.format(now)} UK</span>
        <span className="hud-sep">/</span>
        <span>Scan {PHASE_LABELS[scanPhase]}</span>
        <span className="hud-sep">/</span>
        <span>{phaseDetail}</span>
      </div>

      {scanPhase === 'capturing' && <div className="hud-scanline" />}
    </div>
  );
}
