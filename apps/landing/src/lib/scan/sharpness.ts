/**
 * Cheap focus score for picking the sharpest of a few camera frames.
 *
 * We take a small greyscale copy of each frame and measure the variance of
 * its Laplacian: crisp edges give big second derivatives, motion blur and
 * soft focus flatten them out. Higher score means sharper.
 */

/** Width of the downscaled copy we score. Small keeps it well under a frame. */
export const SHARPNESS_SAMPLE_WIDTH = 160;

/** RGBA pixels to luma (Rec. 601 weights), one value per pixel. */
export function rgbaToGrey(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
  const grey = new Float32Array(width * height);
  for (let i = 0, p = 0; i < grey.length; i += 1, p += 4) {
    grey[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return grey;
}

/** Variance of the 4-neighbour Laplacian over the interior pixels. */
export function laplacianVariance(grey: ArrayLike<number>, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const i = row + x;
      const lap = grey[i - width] + grey[i + width] + grey[i - 1] + grey[i + 1] - 4 * grey[i];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }

  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/** Score a canvas (or anything drawable) by downscaling it first. */
export function scoreSharpness(source: CanvasImageSource & { width: number; height: number }): number {
  const width = Math.min(SHARPNESS_SAMPLE_WIDTH, source.width);
  const height = Math.max(3, Math.round((source.height / source.width) * width));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;

  ctx.drawImage(source, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  return laplacianVariance(rgbaToGrey(data, width, height), width, height);
}
