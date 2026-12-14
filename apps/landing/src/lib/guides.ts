/**
 * Ghost guide faces: AI generated women (no real people) in five poses, on
 * black so they blend in as a soft hologram. `ita` is each guide's measured
 * skin tone (see lib/vision/skinTone.ts) so the mirror can offer the closest.
 */

export type GuidePose = 'straight' | 'left' | 'right' | 'up' | 'down';

export interface Guide {
  id: string;
  ita: number;
}

// ITA of each guide's straight image, measured through the same mesh and
// sampling the live camera uses (so lighting bias is roughly shared). Lightest first.
export const GUIDES: readonly Guide[] = [
  { id: 'tone-1', ita: 52 },
  { id: 'tone-2', ita: 38 },
  { id: 'tone-3', ita: 33 },
  { id: 'tone-4', ita: 27 },
  { id: 'tone-5', ita: 17 },
  { id: 'tone-6', ita: -31 },
];

/**
 * The guides are studio lit; a face in a bathroom or bedroom reads about 9
 * degrees deeper through the same pipeline (Ben's photo: 18 live vs 27 for
 * her studio guide). Add this to a live reading before matching.
 */
export const ROOM_LIGHT_BIAS = 9;

/** Ben's woman, until the camera has measured anything. */
export const DEFAULT_GUIDE_ID = 'tone-4';

export function guideImage(id: string, pose: GuidePose): string {
  return `${import.meta.env.BASE_URL}guides/${id}-${pose}.jpg`;
}
