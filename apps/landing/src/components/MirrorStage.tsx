import type { RefObject } from 'react';
import type { CameraStatus } from '../hooks/useMirrorCamera';

interface MirrorStageProps {
  status: CameraStatus;
  videoRef: RefObject<HTMLVideoElement | null>;
}

const STOCK_IMAGE_SRC = `${import.meta.env.BASE_URL}mirror-placeholder.jpg`;

export function MirrorStage({ status, videoRef }: MirrorStageProps) {
  const isLive = status === 'live';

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
