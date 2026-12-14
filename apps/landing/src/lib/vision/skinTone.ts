/**
 * Skin tone, measured on device, used only to pick a guide face that looks
 * a bit like you. We measure colour, never ethnicity: the Individual
 * Typology Angle (ITA) is a standard dermatology number from CIELAB,
 * higher for lighter skin and lower for deeper skin. Nothing leaves the
 * browser and the person can always pick a different guide.
 */

/** sRGB 0 to 255 to CIELAB (D65). */
export function rgbToLab(r: number, g: number, b: number): { L: number; a: number; b: number } {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);

  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** Individual Typology Angle in degrees. Roughly 55+ very light, under -30 very deep. */
export function ita(L: number, b: number): number {
  return (Math.atan2(L - 50, b) * 180) / Math.PI;
}

export function itaFromRgb(r: number, g: number, b: number): number {
  const lab = rgbToLab(r, g, b);
  return ita(lab.L, lab.b);
}

/** The guide whose ITA is closest. */
export function nearestByIta<T extends { ita: number }>(guides: readonly T[], value: number): T {
  let best = guides[0];
  for (const g of guides) {
    if (Math.abs(g.ita - value) < Math.abs(best.ita - value)) best = g;
  }
  return best;
}

/** Median, so one shadowy frame doesn't swing the pick. */
export function median(values: readonly number[]): number {
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
