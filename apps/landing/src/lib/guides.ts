/**
 * Ghost guide faces: AI generated models (no real people) in five poses, on
 * pure black so they blend in as a soft hologram. `ita` is each guide's skin
 * tone angle (see lib/vision/skinTone.ts) so the mirror can offer the closest
 * match, and `gender` lets the mirror swap between female and male guide sets
 * based on detected gender or user preference.
 */

export type GuidePose = 'straight' | 'left' | 'right' | 'up' | 'down';
export type GuideGender = 'woman' | 'man';

export interface Guide {
  id: string;
  ita: number;
  gender: GuideGender;
}

// ITA of each guide's straight image, measured through the same mesh and
// sampling the live camera uses (so lighting bias is roughly shared). Lightest first.
export const WOMEN_GUIDES: readonly Guide[] = [
  { id: 'tone-1', ita: 52, gender: 'woman' },
  { id: 'tone-2', ita: 38, gender: 'woman' },
  { id: 'tone-3', ita: 33, gender: 'woman' },
  { id: 'tone-4', ita: 27, gender: 'woman' },
  { id: 'tone-5', ita: 17, gender: 'woman' },
  { id: 'tone-6', ita: -31, gender: 'woman' },
];

export const MEN_GUIDES: readonly Guide[] = [
  { id: 'man-1', ita: 52, gender: 'man' },
  { id: 'man-2', ita: 38, gender: 'man' },
  { id: 'man-3', ita: 33, gender: 'man' },
  { id: 'man-4', ita: 24, gender: 'man' },
  { id: 'man-6', ita: 17, gender: 'man' },
  { id: 'man-5', ita: -25, gender: 'man' },
];

export const GUIDES: readonly Guide[] = [...WOMEN_GUIDES, ...MEN_GUIDES];

export function guidesForGender(gender: GuideGender): readonly Guide[] {
  return gender === 'man' ? MEN_GUIDES : WOMEN_GUIDES;
}

/**
 * The guides are studio lit; a face in a bathroom or bedroom reads about 9
 * degrees deeper through the same pipeline (Ben's photo: 18 live vs 27 for
 * her studio guide). Add this to a live reading before matching.
 */
export const ROOM_LIGHT_BIAS = 9;

export const DEFAULT_GUIDE_BY_GENDER: Record<GuideGender, string> = {
  woman: 'tone-4',
  man: 'man-4',
};

/** Default guide until the camera has measured skin tone / gender. */
export const DEFAULT_GUIDE_ID = DEFAULT_GUIDE_BY_GENDER.woman;

export function guideImage(id: string, pose: GuidePose): string {
  return `${import.meta.env.BASE_URL}guides/${id}-${pose}.jpg`;
}
