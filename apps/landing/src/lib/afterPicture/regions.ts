import { blur } from './colour';
import type { Point } from './types';

/**
 * Face Landmarker (canonical 468 point mesh plus 10 iris points) index loops.
 * Right and left are the subject's. The mesh covers the face from the
 * hairline to the chin and ear to ear. It does NOT cover the neck or chest,
 * so "neck and chest" can never be masked from these points.
 */
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;
export const EYE_RIGHT = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] as const;
export const EYE_LEFT = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398] as const;
export const BROW_RIGHT = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46] as const;
export const BROW_LEFT = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276] as const;
export const LIPS = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
] as const;
/** Lower lid, outer corner to inner corner. */
const LOWER_LID_RIGHT = [33, 7, 163, 144, 145, 153, 154, 155, 133] as const;
const LOWER_LID_LEFT = [263, 249, 390, 373, 374, 380, 381, 382, 362] as const;
const NOSTRIL_RIGHT = 129;
const NOSTRIL_LEFT = 358;
const MOUTH_CORNER_RIGHT = 61;
const MOUTH_CORNER_LEFT = 291;
const CHEEK_RIGHT = 234;
const CHEEK_LEFT = 454;
const MIN_POINTS = 468;

export type RegionName = 'skin' | 'forehead' | 'cheeks' | 'underEyes' | 'nasolabial' | 'faceOval';

export interface Regions {
  width: number;
  height: number;
  /** Face width in pixels (ear to ear), the yardstick for every radius. */
  faceWidth: number;
  masks: Record<RegionName, Float32Array>;
  /** Pixels that are even slightly inside the face oval, dilated. Nothing outside is ever touched. */
  faceBox: { x0: number; y0: number; x1: number; y1: number };
}

type Px = [number, number];

export const hasFaceMap = (landmarks: Point[] | undefined): landmarks is Point[] =>
  !!landmarks && landmarks.length >= MIN_POINTS;

const px = (landmarks: Point[], i: number, w: number, h: number): Px => [landmarks[i].x * w, landmarks[i].y * h];

/** Even-odd scanline fill, anti-aliased by 4x vertical sub-samples. Returns 0 to 1 per pixel. */
export function fillPolygon(polys: Px[][], width: number, height: number, into?: Float32Array): Float32Array {
  const out = into ?? new Float32Array(width * height);
  const SUB = 4;
  for (const poly of polys) {
    if (poly.length < 3) continue;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of poly) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y += 1) {
      for (let s = 0; s < SUB; s += 1) {
        const sy = y + (s + 0.5) / SUB;
        const xs: number[] = [];
        for (let i = 0; i < poly.length; i += 1) {
          const [ax, ay] = poly[i];
          const [bx, by] = poly[(i + 1) % poly.length];
          if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const xa = Math.max(0, xs[k]);
          const xb = Math.min(width, xs[k + 1]);
          for (let x = Math.floor(xa); x < Math.ceil(xb); x += 1) {
            const cover = Math.min(x + 1, xb) - Math.max(x, xa);
            if (cover > 0) out[y * width + x] += cover / SUB;
          }
        }
      }
    }
  }
  for (let i = 0; i < out.length; i += 1) if (out[i] > 1) out[i] = 1;
  return out;
}

/** A line of a given pixel width as a polygon. */
function strokeLine(a: Px, b: Px, widthPx: number): Px[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (widthPx / 2);
  const ny = (dx / len) * (widthPx / 2);
  return [
    [a[0] + nx, a[1] + ny],
    [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny],
    [a[0] - nx, a[1] - ny],
  ];
}

/** Move a polygon's points away from its centre by a factor, to grow or shrink it. */
function scaleAbout(poly: Px[], factor: number): Px[] {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return poly.map(([x, y]) => [cx + (x - cx) * factor, cy + (y - cy) * factor]);
}

/**
 * The band just below one eye: follows the lower lid, starts a little below
 * it (never on the lash line) and reaches about 0.45 of the eye width down,
 * in the direction away from the eye axis towards the mouth.
 */
function underEyePolygon(landmarks: Point[], lid: readonly number[], w: number, h: number, towards: Px): Px[] {
  const pts = lid.map((i) => px(landmarks, i, w, h));
  const outer = pts[0];
  const inner = pts[pts.length - 1];
  const ew = Math.hypot(inner[0] - outer[0], inner[1] - outer[1]);
  const ax = (inner[0] - outer[0]) / ew;
  const ay = (inner[1] - outer[1]) / ew;
  // Perpendicular to the eye axis, flipped to point at the mouth
  let nx = -ay;
  let ny = ax;
  const mid: Px = [(outer[0] + inner[0]) / 2, (outer[1] + inner[1]) / 2];
  if ((towards[0] - mid[0]) * nx + (towards[1] - mid[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const near = 0.06 * ew;
  const far = 0.5 * ew;
  const top = pts.map(([x, y]): Px => [x + nx * near, y + ny * near]);
  // Taper at the ends so the band stays under the eye, wider in the middle
  const bottom = pts
    .map(([x, y], k): Px => {
      const t = k / (pts.length - 1);
      const taper = 0.55 + 0.45 * Math.sin(Math.PI * t);
      return [x + nx * far * taper, y + ny * far * taper];
    })
    .reverse();
  return [...top, ...bottom];
}

/**
 * Build every mask the renderer uses, at the image's size, from the face
 * map alone. Masks are soft (feathered), 0 to 1.
 */
export function buildRegions(landmarks: Point[], width: number, height: number): Regions {
  const P = (i: number) => px(landmarks, i, width, height);
  const loop = (ids: readonly number[]) => ids.map(P);
  const faceWidth = Math.hypot(P(CHEEK_LEFT)[0] - P(CHEEK_RIGHT)[0], P(CHEEK_LEFT)[1] - P(CHEEK_RIGHT)[1]);
  const feather = Math.max(2, faceWidth * 0.02);

  // The oval, pulled in a touch so we stay off hair, ears and jaw shadow
  const oval = scaleAbout(loop(FACE_OVAL), 0.965);
  const faceOval = fillPolygon([oval], width, height);

  // Things that are not skin: eyes (grown a little for lashes and lids), brows, lips
  const holes = new Float32Array(width * height);
  fillPolygon(
    [
      scaleAbout(loop(EYE_RIGHT), 1.35),
      scaleAbout(loop(EYE_LEFT), 1.35),
      scaleAbout(loop(BROW_RIGHT), 1.25),
      scaleAbout(loop(BROW_LEFT), 1.25),
      scaleAbout(loop(LIPS), 1.3),
    ],
    width,
    height,
    holes,
  );
  const holesSoft = blur(holes, width, height, feather * 1.5);
  const ovalSoft = blur(faceOval, width, height, feather * 2);
  const skin = new Float32Array(width * height);
  for (let i = 0; i < skin.length; i += 1) skin[i] = Math.max(0, ovalSoft[i] - Math.min(1, holesSoft[i] * 1.6));

  // Zones by height: forehead above the brows, cheeks between eye bottoms and the mouth
  const browTop = Math.min(...[...BROW_RIGHT, ...BROW_LEFT].map((i) => P(i)[1]));
  const eyeBottom = Math.max(...[...LOWER_LID_RIGHT, ...LOWER_LID_LEFT].map((i) => P(i)[1]));
  const mouthTop = P(0)[1];
  const rows = (y0: number, y1: number) => {
    const m = new Float32Array(width * height);
    const soft = feather * 3;
    for (let y = 0; y < height; y += 1) {
      const v = Math.min(1, Math.max(0, Math.min((y - y0) / soft + 0.5, (y1 - y) / soft + 0.5)));
      if (v > 0) m.fill(v, y * width, (y + 1) * width);
    }
    return m;
  };
  const times = (a: Float32Array, b: Float32Array) => {
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i += 1) out[i] = a[i] * b[i];
    return out;
  };
  const forehead = times(skin, rows(-1e6, browTop - faceWidth * 0.02));
  const cheeks = times(skin, rows(eyeBottom + faceWidth * 0.06, mouthTop));

  // Under eyes
  const mouthMid = P(0);
  const ueRight = underEyePolygon(landmarks, LOWER_LID_RIGHT, width, height, mouthMid);
  const ueLeft = underEyePolygon(landmarks, LOWER_LID_LEFT, width, height, mouthMid);
  const underEyesHard = fillPolygon([ueRight, ueLeft], width, height);
  const underEyes = times(blur(underEyesHard, width, height, feather * 1.5), skin);

  // Nasolabial folds: nostril wing to mouth corner, a soft stripe
  const stripe = faceWidth * 0.07;
  const folds = fillPolygon(
    [
      strokeLine(P(NOSTRIL_RIGHT), P(MOUTH_CORNER_RIGHT), stripe),
      strokeLine(P(NOSTRIL_LEFT), P(MOUTH_CORNER_LEFT), stripe),
    ],
    width,
    height,
  );
  const nasolabial = times(blur(folds, width, height, feather * 2), skin);

  // Bounding box of the whole face oval, grown a little: the only place that may change
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  for (const [x, y] of loop(FACE_OVAL)) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const pad = faceWidth * 0.08;
  const faceBox = {
    x0: Math.max(0, Math.floor(x0 - pad)),
    y0: Math.max(0, Math.floor(y0 - pad)),
    x1: Math.min(width - 1, Math.ceil(x1 + pad)),
    y1: Math.min(height - 1, Math.ceil(y1 + pad)),
  };

  return { width, height, faceWidth, masks: { skin, forehead, cheeks, underEyes, nasolabial, faceOval }, faceBox };
}
