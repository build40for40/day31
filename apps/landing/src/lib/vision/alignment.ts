/**
 * Pure maths for the face mesh (card 2b): where the face sits on screen
 * against the oval guide, and whether it's lined up well enough to scan.
 * No MediaPipe import here, so it's cheap to unit test.
 */

export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How a video of videoW×videoH is drawn into a box with object-fit: cover, mirrored. */
export interface CoverMapping {
  scale: number;
  offsetX: number;
  offsetY: number;
  videoW: number;
  videoH: number;
}

export function coverMapping(videoW: number, videoH: number, boxW: number, boxH: number): CoverMapping {
  const scale = Math.max(boxW / videoW, boxH / videoH);
  return {
    scale,
    offsetX: (boxW - videoW * scale) / 2,
    offsetY: (boxH - videoH * scale) / 2,
    videoW,
    videoH,
  };
}

/** Normalised landmark (unmirrored video space) to on-screen pixels in the mirrored stage. */
export function toScreen(p: Landmark, m: CoverMapping): { x: number; y: number } {
  return {
    x: m.offsetX + (1 - p.x) * m.videoW * m.scale,
    y: m.offsetY + p.y * m.videoH * m.scale,
  };
}

// Face Landmarker indices (canonical 468 point mesh)
const EYE_OUTER_RIGHT = 33; // subject's right eye, outer corner
const EYE_OUTER_LEFT = 263;
const NOSE_TIP = 1;
const CHEEK_RIGHT = 234;
const CHEEK_LEFT = 454;

export type AlignmentHint =
  | 'searching'
  | 'closer'
  | 'further'
  | 'centre'
  | 'level'
  | 'straight'
  | 'locked';

export interface AlignmentMetrics {
  found: boolean;
  /** Face centre minus oval centre, as a fraction of the oval's width and height. */
  offsetX: number;
  offsetY: number;
  /** Face height over oval height. About 0.85 fills it nicely. */
  sizeRatio: number;
  /** Head roll in degrees, 0 is level. */
  rollDeg: number;
  /** Nose position between the cheeks, minus 0.5. 0 is facing straight on. */
  yaw: number;
  aligned: boolean;
  hint: AlignmentHint;
}

export const NO_FACE: AlignmentMetrics = {
  found: false,
  offsetX: 0,
  offsetY: 0,
  sizeRatio: 0,
  rollDeg: 0,
  yaw: 0,
  aligned: false,
  hint: 'searching',
};

export const TOLERANCE = {
  offset: 0.14,
  sizeMin: 0.6,
  sizeMax: 1.12,
  rollDeg: 7,
  yaw: 0.12,
};

export function measureAlignment(
  landmarks: readonly Landmark[] | undefined,
  mapping: CoverMapping,
  oval: Rect,
): AlignmentMetrics {
  if (!landmarks || landmarks.length < 468) return NO_FACE;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of landmarks) {
    const s = toScreen(p, mapping);
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }

  const faceCx = (minX + maxX) / 2;
  const faceCy = (minY + maxY) / 2;
  const ovalCx = oval.x + oval.width / 2;
  const ovalCy = oval.y + oval.height / 2;

  const offsetX = (faceCx - ovalCx) / oval.width;
  const offsetY = (faceCy - ovalCy) / oval.height;
  const sizeRatio = (maxY - minY) / oval.height;

  const eyeA = toScreen(landmarks[EYE_OUTER_RIGHT], mapping);
  const eyeB = toScreen(landmarks[EYE_OUTER_LEFT], mapping);
  // Order by screen x so a level head reads 0 whichever way it's mirrored
  const [l, r] = eyeA.x <= eyeB.x ? [eyeA, eyeB] : [eyeB, eyeA];
  const rollDeg = (Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI;

  const nose = landmarks[NOSE_TIP].x;
  const cheekA = landmarks[CHEEK_RIGHT].x;
  const cheekB = landmarks[CHEEK_LEFT].x;
  const span = cheekB - cheekA;
  const yaw = span === 0 ? 0 : (nose - cheekA) / span - 0.5;

  let hint: AlignmentHint = 'locked';
  if (sizeRatio < TOLERANCE.sizeMin) hint = 'closer';
  else if (sizeRatio > TOLERANCE.sizeMax) hint = 'further';
  else if (Math.abs(offsetX) > TOLERANCE.offset || Math.abs(offsetY) > TOLERANCE.offset) hint = 'centre';
  else if (Math.abs(rollDeg) > TOLERANCE.rollDeg) hint = 'level';
  else if (Math.abs(yaw) > TOLERANCE.yaw) hint = 'straight';

  return { found: true, offsetX, offsetY, sizeRatio, rollDeg, yaw, aligned: hint === 'locked', hint };
}

/** Warm, dash free nudges for the rail. */
export const HINT_COPY: Record<AlignmentHint, string> = {
  searching: "Looking for you… pop your face in the oval.",
  closer: 'Come a little closer.',
  further: 'Ease back a touch.',
  centre: 'Slide into the middle of the oval.',
  level: 'Level your head, like a calm horizon.',
  straight: 'Face the mirror straight on.',
  locked: "Lovely, that's you locked in.",
};
