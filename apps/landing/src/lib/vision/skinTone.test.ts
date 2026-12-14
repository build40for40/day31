import { describe, expect, it } from 'vitest';

import { itaFromRgb, median, nearestByIta, rgbToLab } from './skinTone';

describe('rgbToLab', () => {
  it('maps white and black to the ends of L*', () => {
    expect(rgbToLab(255, 255, 255).L).toBeCloseTo(100, 0);
    expect(rgbToLab(0, 0, 0).L).toBeCloseTo(0, 0);
  });
});

describe('itaFromRgb', () => {
  it('reads lighter skin as a higher angle than deeper skin', () => {
    const light = itaFromRgb(236, 200, 180);
    const medium = itaFromRgb(198, 140, 105);
    const deep = itaFromRgb(95, 60, 45);
    expect(light).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(deep);
    expect(deep).toBeLessThan(0);
  });
});

describe('nearestByIta and median', () => {
  const guides = [{ id: 'a', ita: 50 }, { id: 'b', ita: 10 }, { id: 'c', ita: -40 }];
  it('picks the closest guide', () => {
    expect(nearestByIta(guides, 18).id).toBe('b');
    expect(nearestByIta(guides, -100).id).toBe('c');
  });
  it('takes the middle value', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
