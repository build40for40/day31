import type { RefObject } from 'react';
import type { ScanPhase } from '../hooks/useGuidedScan';
import type { MeshStatus } from '../hooks/useFaceMesh';
import type { CameraStatus } from '../hooks/useMirrorCamera';
import type { GuidePose } from '../lib/guides';
import { GhostGuide } from './GhostGuide';
import { HudOverlay } from './HudOverlay';

interface MirrorStageProps {
  status: CameraStatus;
  videoRef: RefObject<HTMLVideoElement | null>;
  scanPhase: ScanPhase;
  /** The chosen scan photo, shown in place of the live video for review. */
  scanPreviewSrc: string | null;
  scanStepIndex: number;
  framesTaken: number;
  frameCount: number;
  overlayCanvasRef: RefObject<HTMLCanvasElement | null>;
  meshStatus: MeshStatus;
  meshPoints: number;
  /**
   * What the ring shows. Outside: dim amber, nothing moves. Inside: neutral,
   * a slow look round. Holding: blue, filling, the scan sweep racing.
   */
  ringState: 'idle' | 'outside' | 'inside' | 'holding';
  /** The hologram guide to show beside the oval, or null for none. */
  ghost: { guideId: string; pose: GuidePose; label: string } | null;
  /** 0 to 1 through the current step: fills the ring round the oval. */
  stepProgress: number;
  /** Bumps on every photo taken, to flash the stage. */
  shots: number;
  /** What the mirror is doing right now, in the chip above the oval. */
  statusLabel: string | null;
  /** 3, 2, 1 before a turn is watched: shown big in the oval. */
  countdown?: number | null;
  /** A beat after each shot: a tick in the oval. */
  gotIt?: boolean;
}

const STOCK_IMAGE_SRC = `${import.meta.env.BASE_URL}mirror-placeholder.jpg`;

export function MirrorStage({
  status,
  videoRef,
  scanPhase,
  scanPreviewSrc,
  scanStepIndex,
  framesTaken,
  frameCount,
  overlayCanvasRef,
  meshStatus,
  meshPoints,
  ringState,
  ghost,
  stepProgress,
  shots,
  statusLabel,
  countdown = null,
  gotIt = false,
}: MirrorStageProps) {
  const isLive = status === 'live';
  const showOval =
    isLive && (scanPhase === 'aligning' || scanPhase === 'capturing' || scanPhase === 'error');
  const scanning = scanPhase === 'aligning' || scanPhase === 'capturing';
  const ringPct = Math.round(Math.max(0, Math.min(1, stepProgress)) * 100);

  return (
    <div className="mirror-stage" aria-label="Mirror reflection">
      <img
        src={STOCK_IMAGE_SRC}
        alt="Calm morning light reflecting in a minimalist mirror"
        className={`mirror-media mirror-placeholder ${isLive ? 'is-hidden' : ''}`}
      />

      <video
        ref={videoRef}
        className={`mirror-media mirror-video ${isLive ? 'is-visible' : ''}`}
        autoPlay
        playsInline
        muted
        aria-hidden={!isLive}
      />

      {scanPreviewSrc && (
        // Already mirrored at capture time, so no flip here
        <img
          src={scanPreviewSrc}
          alt="Your scan photo, ready to use or retake"
          className="mirror-media mirror-scan-preview"
        />
      )}

      {/* Oval face guide (card 2a). Plain CSS, no ML; the face mesh (2b) comes later */}
      {showOval && (
        <div
          className={`scan-oval scan-oval--${scanPhase} scan-oval--ring-${ringState}`}
          aria-hidden="true"
        >
          <svg className="scan-oval__svg" viewBox="0 0 300 400" preserveAspectRatio="none">
            <ellipse className="scan-oval__ring" cx="150" cy="200" rx="148" ry="198" />
            <ellipse className="scan-oval__ticks" cx="150" cy="200" rx="140" ry="190" />
            <path className="scan-oval__cardinal" d="M150 0v14M150 386v14M0 200h14M286 200h14" />
            {scanning && (
              <>
                {/* A short arc racing round the oval: the mirror is looking */}
                <ellipse className="scan-oval__sweep" cx="150" cy="200" rx="148" ry="198" pathLength={100} />
                {/* Fills as you hold the pose; full means it's got you */}
                <ellipse
                  className="scan-oval__progress"
                  cx="150"
                  cy="200"
                  rx="148"
                  ry="198"
                  pathLength={100}
                  strokeDasharray={`${ringPct} 100`}
                />
              </>
            )}
          </svg>
          {countdown !== null && (
            <div key={`count-${countdown}`} className="scan-countdown">
              {countdown}
            </div>
          )}
          {gotIt && <div className="scan-gotit">✓</div>}
          {statusLabel && (
            <div className={`scan-status scan-status--${scanPhase} ${ringState === 'holding' || gotIt ? 'is-locked' : ''} ${ringState === 'outside' ? 'is-outside' : ''}`}>
              <span className="scan-status__dot" />
              {statusLabel}
            </div>
          )}
        </div>
      )}

      {/* The guide stands beside you, not over you: copy her pose */}
      {isLive && ghost && (
        <div className="ghost-dock" aria-hidden="true">
          <span className="ghost-dock__label">Guide</span>
          <GhostGuide guideId={ghost.guideId} pose={ghost.pose} locked={false} />
          <span className="ghost-dock__pose">{ghost.label}</span>
        </div>
      )}

      {/* A soft flash on every photo, keyed so each shot replays it */}
      {shots > 0 && <div key={shots} className="scan-flash" aria-hidden="true" />}

      {/* Face mesh layer (card 2b), drawn in on-screen, already mirrored coordinates */}
      <canvas
        ref={overlayCanvasRef}
        className="mirror-overlay-canvas"
        aria-hidden="true"
        data-layer="face-tracking-overlay"
      />

      {scanPhase !== 'idle' && (
        <HudOverlay
          status={status}
          videoRef={videoRef}
          scanPhase={scanPhase}
          stepIndex={scanStepIndex}
          framesTaken={framesTaken}
          frameCount={frameCount}
          meshStatus={meshStatus}
          meshPoints={meshPoints}
        />
      )}

      {/* Soft peripheral edge gradients to keep side-rail text legible without touching the center face */}
      <div className="mirror-edge-scrim mirror-edge-scrim--left" aria-hidden="true" />
      <div className="mirror-edge-scrim mirror-edge-scrim--right" aria-hidden="true" />
    </div>
  );
}
