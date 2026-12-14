import { describe, expect, it } from 'vitest';
import { buildRegions, hasFaceMap, FACE_OVAL, EYE_LEFT, EYE_RIGHT, LIPS } from './regions';
import { PORTRAIT_LANDMARKS, TEST_H, TEST_W } from './testing';

const regions = buildRegions(PORTRAIT_LANDMARKS, TEST_W, TEST_H);
const at = (m: Float32Array, nx: number, ny: number) => m[Math.round(ny * TEST_H) * TEST_W + Math.round(nx * TEST_W)];
const lm = (i: number) => PORTRAIT_LANDMARKS[i];
const sum = (m: Float32Array) => m.reduce((s, v) => s + v, 0);
const range = (m: Float32Array) => m.reduce((r, v) => ({ lo: Math.min(r.lo, v), hi: Math.max(r.hi, v) }), { lo: Infinity, hi: -Infinity });

describe('face map fixture', () => {
  it('is a full mesh with the iris points', () => {
    expect(PORTRAIT_LANDMARKS).toHaveLength(478);
    expect(hasFaceMap(PORTRAIT_LANDMARKS)).toBe(true);
    expect(hasFaceMap(PORTRAIT_LANDMARKS.slice(0, 100))).toBe(false);
    expect(hasFaceMap(undefined)).toBe(false);
  });
});

describe('masks from landmarks', () => {
  it('are soft, between 0 and 1, and sized to the image', () => {
    for (const m of Object.values(regions.masks)) {
      expect(m).toHaveLength(TEST_W * TEST_H);
      expect(range(m).lo).toBeGreaterThanOrEqual(0);
      expect(range(m).hi).toBeLessThanOrEqual(1.0001);
      expect(sum(m)).toBeGreaterThan(0);
    }
  });

  it('keep skin masks off the eyes, brows and lips', () => {
    for (const ring of [EYE_LEFT, EYE_RIGHT, LIPS] as readonly (readonly number[])[]) {
      const cx = ring.reduce((s, i) => s + lm(i).x, 0) / ring.length;
      const cy = ring.reduce((s, i) => s + lm(i).y, 0) / ring.length;
      expect(at(regions.masks.skin, cx, cy)).toBeLessThan(0.05);
    }
  });

  it('put the under eye band below each eye and nowhere near the lash line or the mouth', () => {
    const m = regions.masks.underEyes;
    for (const [lowerLid, eyeCentre] of [
      [145, 159],
      [374, 386],
    ]) {
      const lid = lm(lowerLid);
      expect(at(m, lid.x, lid.y + 0.012)).toBeGreaterThan(0.3);
      expect(at(m, lm(eyeCentre).x, lm(eyeCentre).y)).toBeLessThan(0.05);
    }
    expect(at(m, lm(0).x, lm(0).y)).toBe(0);
    // Nothing above the brows
    const browY = lm(105).y;
    for (let x = 0; x < TEST_W; x += 1) expect(m[Math.floor((browY - 0.02) * TEST_H) * TEST_W + x]).toBe(0);
  });

  it('puts cheeks between the eyes and the mouth, and the forehead above the brows', () => {
    expect(at(regions.masks.cheeks, lm(205).x, lm(205).y)).toBeGreaterThan(0.5);
    expect(at(regions.masks.cheeks, lm(10).x, lm(10).y + 0.02)).toBe(0);
    expect(at(regions.masks.forehead, lm(10).x, lm(10).y + 0.03)).toBeGreaterThan(0.5);
    expect(at(regions.masks.forehead, lm(205).x, lm(205).y)).toBe(0);
  });

  it('follows the nasolabial fold from nostril to mouth corner', () => {
    const mid = { x: (lm(129).x + lm(61).x) / 2, y: (lm(129).y + lm(61).y) / 2 };
    expect(at(regions.masks.nasolabial, mid.x, mid.y)).toBeGreaterThan(0.4);
  });

  it('never reach the neck: the mesh ends at the chin, so nothing below it is masked', () => {
    const below = Math.round((lm(152).y + 0.02) * TEST_H);
    for (const m of Object.values(regions.masks)) {
      for (let y = below; y < TEST_H; y += 1) {
        for (let x = 0; x < TEST_W; x += 1) expect(m[y * TEST_W + x]).toBe(0);
      }
    }
  });

  it('keeps everything inside the face box, which sits inside the oval plus a margin', () => {
    const { x0, y0, x1, y1 } = regions.faceBox;
    for (const m of Object.values(regions.masks)) {
      for (let y = 0; y < TEST_H; y += 1) {
        for (let x = 0; x < TEST_W; x += 1) {
          if (m[y * TEST_W + x] > 0 && (x < x0 || x > x1 || y < y0 || y > y1)) throw new Error(`mask outside the box at ${x},${y}`);
        }
      }
    }
    expect(FACE_OVAL.length).toBe(36);
  });

  it('survives a rotated, smaller face without throwing', () => {
    const tilted = PORTRAIT_LANDMARKS.map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.7 + (p.y - 0.5) * 0.15, y: 0.5 + (p.y - 0.5) * 0.7 }));
    const r = buildRegions(tilted, TEST_W, TEST_H);
    expect(sum(r.masks.underEyes)).toBeGreaterThan(0);
  });
});
