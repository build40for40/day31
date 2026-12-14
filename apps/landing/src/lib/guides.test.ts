import { describe, expect, it } from 'vitest';

import {
  DEFAULT_GUIDE_BY_GENDER,
  GUIDES,
  MEN_GUIDES,
  WOMEN_GUIDES,
  guideImage,
  guidesForGender,
} from './guides';
import { nearestByIta } from './vision/skinTone';

describe('guides', () => {
  it('provides 6 female and 6 male models across the skin-tone spectrum', () => {
    expect(WOMEN_GUIDES).toHaveLength(6);
    expect(MEN_GUIDES).toHaveLength(6);
    expect(GUIDES).toHaveLength(12);
  });

  it('returns the right model pool for a detected gender', () => {
    expect(guidesForGender('woman').every((g) => g.gender === 'woman')).toBe(true);
    expect(guidesForGender('man').every((g) => g.gender === 'man')).toBe(true);
    expect(nearestByIta(guidesForGender('man'), 50).id).toBe('man-1');
    expect(nearestByIta(guidesForGender('man'), 16).id).toBe('man-6');
    expect(nearestByIta(guidesForGender('man'), -20).id).toBe('man-5');
    expect(DEFAULT_GUIDE_BY_GENDER.man).toBe('man-4');
  });

  it('builds consistent guide image paths for all poses', () => {
    expect(guideImage('man-3', 'up')).toMatch(/guides\/man-3-up\.jpg$/);
  });
});
