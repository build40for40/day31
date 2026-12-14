import { describe, expect, it } from 'vitest';

import { NO_FACE, coverMapping, measureAlignment, poseFeedback, poseReached, toScreen, type Landmark } from './alignment';

/** A fake 468 point face: a box of points plus the few named ones we read. */
function fakeFace({ cx, cy, w, h, tilt = 0, noseShift = 0, noseDrop = 0 }: {
  cx: number; cy: number; w: number; h: number; tilt?: number; noseShift?: number; noseDrop?: number;
}): Landmark[] {
  const pts: Landmark[] = [];
  for (let i = 0; i < 468; i += 1) {
    const a = (i / 468) * Math.PI * 2;
    pts.push({ x: cx + (Math.cos(a) * w) / 2, y: cy + (Math.sin(a) * h) / 2 });
  }
  pts[33] = { x: cx - w * 0.3, y: cy - h * 0.1 - tilt };
  pts[263] = { x: cx + w * 0.3, y: cy - h * 0.1 + tilt };
  pts[234] = { x: cx - w / 2, y: cy };
  pts[454] = { x: cx + w / 2, y: cy };
  pts[1] = { x: cx + noseShift, y: cy + noseDrop };
  pts[10] = { x: cx, y: cy - h / 2 };
  pts[152] = { x: cx, y: cy + h / 2 };
  return pts;
}

// A square video in a square stage keeps the maths readable
const mapping = coverMapping(1000, 1000, 1000, 1000);
const oval = { x: 350, y: 250, width: 300, height: 400 };

describe('coverMapping and toScreen', () => {
  it('mirrors x and fills the box', () => {
    const m = coverMapping(1920, 1080, 390, 844);
    expect(m.scale).toBeCloseTo(844 / 1080);
    const left = toScreen({ x: 0, y: 0.5 }, m);
    const right = toScreen({ x: 1, y: 0.5 }, m);
    expect(left.x).toBeGreaterThan(right.x);
    expect(left.y).toBeCloseTo(422);
  });
});

describe('measureAlignment', () => {
  it('reports no face without landmarks', () => {
    expect(measureAlignment(undefined, mapping, oval).found).toBe(false);
  });

  it('locks on a centred, level, well sized face', () => {
    const m = measureAlignment(fakeFace({ cx: 0.5, cy: 0.45, w: 0.26, h: 0.34 }), mapping, oval);
    expect(m.hint).toBe('locked');
    expect(m.aligned).toBe(true);
  });

  it('asks to come closer when the face is small', () => {
    expect(measureAlignment(fakeFace({ cx: 0.5, cy: 0.45, w: 0.1, h: 0.15 }), mapping, oval).hint).toBe('closer');
  });

  it('asks to centre when the face is off to one side', () => {
    expect(measureAlignment(fakeFace({ cx: 0.3, cy: 0.45, w: 0.26, h: 0.34 }), mapping, oval).hint).toBe('centre');
  });

  it('asks to level a tilted head', () => {
    const m = measureAlignment(fakeFace({ cx: 0.5, cy: 0.45, w: 0.26, h: 0.34, tilt: 0.04 }), mapping, oval);
    expect(Math.abs(m.rollDeg)).toBeGreaterThan(7);
    expect(m.hint).toBe('level');
  });

  it('asks to face straight on when turned', () => {
    expect(
      measureAlignment(fakeFace({ cx: 0.5, cy: 0.45, w: 0.26, h: 0.34, noseShift: 0.06 }), mapping, oval).hint,
    ).toBe('straight');
  });
});

describe('poseReached', () => {
  const face = { cx: 0.5, cy: 0.45, w: 0.26, h: 0.34 };
  const base = measureAlignment(fakeFace(face), mapping, oval);

  it('reads a nose moving to screen left as their own left (video is mirrored)', () => {
    // Unmirrored video x going up is screen x going down
    const turned = measureAlignment(fakeFace({ ...face, noseShift: 0.05 }), mapping, oval);
    expect(turned.turnX).toBeLessThan(base.turnX);
    expect(poseReached('left', turned, base)).toBe(true);
    expect(poseReached('right', turned, base)).toBe(false);
  });

  it('spots a nod up and a nod down', () => {
    const up = measureAlignment(fakeFace({ ...face, noseDrop: -0.03 }), mapping, oval);
    const down = measureAlignment(fakeFace({ ...face, noseDrop: 0.03 }), mapping, oval);
    expect(poseReached('up', up, base)).toBe(true);
    expect(poseReached('down', down, base)).toBe(true);
    expect(poseReached('up', base, base)).toBe(false);
  });
});

describe('poseFeedback', () => {
  const base = { ...NO_FACE, found: true, turnX: 0, pitch: 0.5, sizeRatio: 0.85 };
  it('tells reached, partway, wrong way, not yet and lost apart', () => {
    expect(poseFeedback('left', { ...base, turnX: -0.12 }, base)).toBe('reached');
    expect(poseFeedback('left', { ...base, turnX: -0.05 }, base)).toBe('partway');
    expect(poseFeedback('left', { ...base, turnX: 0.08 }, base)).toBe('wrong-way');
    expect(poseFeedback('left', { ...base, turnX: 0.01 }, base)).toBe('not-yet');
    expect(poseFeedback('right', { ...base, turnX: -0.08 }, base)).toBe('wrong-way');
    expect(poseFeedback('up', { ...base, pitch: 0.53 }, base)).toBe('wrong-way');
    expect(poseFeedback('down', { ...base, pitch: 0.54 }, base)).toBe('reached');
    expect(poseFeedback('down', { ...NO_FACE }, base)).toBe('lost');
  });
});

describe('turns only count inside the oval', () => {
  const base = { ...NO_FACE, found: true, turnX: 0, pitch: 0.5, sizeRatio: 0.85 };
  it('says outside when the face has slid out of the circle, even mid turn', () => {
    expect(poseFeedback('left', { ...base, turnX: -0.12, offsetX: 0.4 }, base)).toBe('outside');
    expect(poseFeedback('left', { ...base, turnX: -0.12, sizeRatio: 0.3 }, base)).toBe('outside');
    expect(poseFeedback('left', { ...base, turnX: -0.12, offsetX: 0.15 }, base)).toBe('reached');
  });
});
