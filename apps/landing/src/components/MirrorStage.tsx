import type { RefObject } from 'react';
import type { ScanPhase } from '../hooks/useGuidedScan';
import type { CameraStatus } from '../hooks/useMirrorCamera';

interface MirrorStageProps {
  status: CameraStatus;
  videoRef: RefObject<HTMLVideoElement | null>;
  scanPhase: ScanPhase;
  /** The chosen scan photo, shown in place of the live video for review. */
  scanPreviewSrc: string | null;
}

const STOCK_IMAGE_SRC = `${import.meta.env.BASE_URL}mirror-placeholder.jpg`;

export function MirrorStage({ status, videoRef, scanPhase, scanPreviewSrc }: MirrorStageProps) {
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
        <div className={`scan-oval scan-oval--${scanPhase}`} aria-hidden="true" />
      )}

      {/* Reserved overlay layer for future face-tracking & training guides (TBC) */}
      <canvas
        className="mirror-overlay-canvas"
        aria-hidden="true"
        data-layer="face-tracking-overlay"
      />

      {/* Soft peripheral edge gradients to keep side-rail text legible without touching the center face */}
      <div className="mirror-edge-scrim mirror-edge-scrim--left" aria-hidden="true" />
      <div className="mirror-edge-scrim mirror-edge-scrim--right" aria-hidden="true" />
    </div>
  );
}
