import { describe, expect, it } from 'vitest';

import { laplacianVariance, rgbaToGrey } from './sharpness';

const SIZE = 32;

function checkerboard(cell: number): Float32Array {
  const grey = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      grey[y * SIZE + x] = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 ? 255 : 0;
    }
  }
  return grey;
}

function boxBlur(grey: Float32Array, passes: number): Float32Array {
  let src = grey;
  for (let pass = 0; pass < passes; pass += 1) {
    const out = new Float32Array(src.length);
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        let total = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy < 0 || yy >= SIZE || xx < 0 || xx >= SIZE) continue;
            total += src[yy * SIZE + xx];
            n += 1;
          }
        }
        out[y * SIZE + x] = total / n;
      }
    }
    src = out;
  }
  return src;
}

describe('laplacianVariance', () => {
  it('scores a flat image as zero', () => {
    expect(laplacianVariance(new Float32Array(SIZE * SIZE).fill(128), SIZE, SIZE)).toBe(0);
  });

  it('scores a sharp image above a blurred copy of it', () => {
    const sharp = checkerboard(4);
    const soft = boxBlur(sharp, 1);
    const softer = boxBlur(sharp, 3);

    const sharpScore = laplacianVariance(sharp, SIZE, SIZE);
    const softScore = laplacianVariance(soft, SIZE, SIZE);
    const softerScore = laplacianVariance(softer, SIZE, SIZE);

    expect(sharpScore).toBeGreaterThan(softScore);
    expect(softScore).toBeGreaterThan(softerScore);
  });

  it('copes with images too small to have an interior', () => {
    expect(laplacianVariance([1, 2, 3, 4], 2, 2)).toBe(0);
  });
});

describe('rgbaToGrey', () => {
  it('maps white to 255 and black to 0', () => {
    const grey = rgbaToGrey([255, 255, 255, 255, 0, 0, 0, 255], 2, 1);
    expect(grey[0]).toBeCloseTo(255);
    expect(grey[1]).toBe(0);
  });
});
