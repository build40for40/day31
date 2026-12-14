import { activeCatalogue } from '@day31/catalogue/active';
import type { Concern, ConcernId, Tier } from '@day31/journey';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';
import { buildPlan } from '@day31/plan';
import landmarkData from './fixtures/portrait-landmarks.json' with { type: 'json' };
import { fillPolygon, FACE_OVAL } from './regions';
import type { Pixels, Point } from './types';

/** The face map of the repo's stock portrait (mirror-placeholder.jpg), 478 points. */
export const PORTRAIT_LANDMARKS: Point[] = (landmarkData as [number, number][]).map(([x, y]) => ({ x, y }));

/** Same aspect as the stock portrait, half the size so tests stay quick. */
export const TEST_W = 672;
export const TEST_H = 378;

/** Deterministic fine noise, so there is texture for the effects to leave alone. */
function noise(i: number): number {
  let x = (i * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177) >>> 0;
  return ((x >>> 0) % 1000) / 1000 - 0.5;
}

/**
 * A generated test image (not a real person): a flat wall and a face shaped
 * region in the given skin colour with a little texture, drawn from the
 * portrait's face oval.
 */
export function syntheticPortrait(skin: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(TEST_W * TEST_H * 4);
  const wall: [number, number, number] = [196, 190, 180];
  const oval = FACE_OVAL.map((i): [number, number] => [PORTRAIT_LANDMARKS[i].x * TEST_W, PORTRAIT_LANDMARKS[i].y * TEST_H]);
  const face = fillPolygon([oval], TEST_W, TEST_H);
  for (let i = 0; i < TEST_W * TEST_H; i += 1) {
    const f = face[i];
    const n = noise(i) * 5;
    for (let c = 0; c < 3; c += 1) data[i * 4 + c] = wall[c] * (1 - f) + (skin[c] + n) * f;
    data[i * 4 + 3] = 255;
  }
  return { width: TEST_W, height: TEST_H, data };
}

export const SKIN_TONES: Record<string, [number, number, number]> = {
  light: [226, 182, 160],
  medium: [176, 124, 92],
  deep: [98, 64, 48],
};

export function concern(id: ConcernId, seeAProfessional = false): Concern {
  return { id, label: id, confidence: 1, observation: 'You chose this.', source: 'user', seeAProfessional };
}

/** A real plan from Jade's real ladder. `start` is the rung the ladder starts on. */
export function planFor(ids: ConcernId[], start: Tier, opts: { professional?: ConcernId[] } = {}) {
  const concerns = ids.map((id) => concern(id, opts.professional?.includes(id) ?? false));
  return buildPlan(
    {
      concerns,
      constraints: { ...DEFAULT_CONSTRAINTS, minutesPerDay: 60, budgetGBP: 500 },
      startTiers: Object.fromEntries(ids.map((id) => [id, start])),
    },
    activeCatalogue,
    new Date('2026-12-14T09:00:00.000Z'),
  );
}

export const CATALOGUE = activeCatalogue;
