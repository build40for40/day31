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
  faceLocked: boolean;
  /** The hologram guide to show in the oval, or null for none. */
  ghost: { guideId: string; pose: GuidePose } | null;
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
  faceLocked,
  ghost,
}: MirrorStageProps) {
  const isLive = status === 'live';
  const showOval = isLive && scanPhase !== 'done';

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
          className={`scan-oval scan-oval--${scanPhase} ${faceLocked ? 'is-locked' : ''}`}
          aria-hidden="true"
        >
          <svg className="scan-oval__svg" viewBox="0 0 300 400" preserveAspectRatio="none">
            <ellipse className="scan-oval__ring" cx="150" cy="200" rx="148" ry="198" />
            <ellipse className="scan-oval__ticks" cx="150" cy="200" rx="140" ry="190" />
            <path className="scan-oval__cardinal" d="M150 0v14M150 386v14M0 200h14M286 200h14" />
          </svg>
          {ghost && <GhostGuide guideId={ghost.guideId} pose={ghost.pose} locked={faceLocked && ghost.pose === 'straight'} />}
        </div>
      )}

      {/* Face mesh layer (card 2b), drawn in on-screen, already mirrored coordinates */}
      <canvas
        ref={overlayCanvasRef}
        className="mirror-overlay-canvas"
        aria-hidden="true"
        data-layer="face-tracking-overlay"
      />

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

      {/* Soft peripheral edge gradients to keep side-rail text legible without touching the center face */}
      <div className="mirror-edge-scrim mirror-edge-scrim--left" aria-hidden="true" />
      <div className="mirror-edge-scrim mirror-edge-scrim--right" aria-hidden="true" />
    </div>
  );
}
