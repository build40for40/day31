import { useEffect } from 'react';

import { GUIDES, guideImage, guidesForGender, type GuideGender, type GuidePose } from '../lib/guides';

const POSES: readonly GuidePose[] = ['straight', 'left', 'right', 'up', 'down'];

interface GhostGuideProps {
  guideId: string;
  pose: GuidePose;
  /** Fades right down once you're lined up, so it never hides your own face. */
  locked: boolean;
}

/**
 * The hologram guide: a see-through face inside the oval showing which way
 * to look. All five poses are stacked and crossfaded so a turn feels like
 * movement, not a slideshow. Black backgrounds vanish with screen blending.
 */
export function GhostGuide({ guideId, pose, locked }: GhostGuideProps) {
  // Warm the cache for this guide's poses so the first turn doesn't blink
  useEffect(() => {
    for (const p of POSES) {
      const img = new Image();
      img.src = guideImage(guideId, p);
    }
  }, [guideId]);

  return (
    <div className={`ghost-guide ${locked ? 'is-locked' : ''}`} aria-hidden="true">
      {POSES.map((p) => (
        <img
          key={`${guideId}-${p}`}
          src={guideImage(guideId, p)}
          alt=""
          className={`ghost-guide__face ${p === pose ? 'is-shown' : ''}`}
          draggable={false}
        />
      ))}
      <div className="ghost-guide__scan" />
    </div>
  );
}

export function nextGuideId(current: string, gender?: GuideGender): string {
  const pool = gender ? guidesForGender(gender) : GUIDES;
  const i = pool.findIndex((g) => g.id === current);
  return pool[(i + 1) % pool.length].id;
}
