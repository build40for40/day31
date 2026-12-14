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
const FOREHEAD = 10;
const CHIN = 152;
/**
 * Skin points sampled for tone: both cheeks and the forehead, away from
 * eyes, brows, nostrils and lips. Many points plus a median shrugs off
 * highlights and shadows.
 */
export const CHEEK_SAMPLE_POINTS = [
  // forehead
  9, 67, 69, 104, 108, 151, 297, 299, 333, 337,
  // right cheek
  36, 50, 101, 116, 117, 118, 123, 147, 187, 205, 206,
  // left cheek
  266, 280, 330, 345, 346, 347, 352, 376, 411, 425, 426,
] as const;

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
  /**
   * Which way the nose points on the mirrored screen: positive is toward the
   * right of the screen. Turning to your own left in a mirror is negative.
   */
  turnX: number;
  /** Nose between forehead and chin, 0 to 1. Smaller when looking up, bigger looking down. */
  pitch: number;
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
  turnX: 0,
  pitch: 0,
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
  // Measure the turn on screen, so it's right however the video is mirrored
  const noseS = toScreen(landmarks[NOSE_TIP], mapping).x;
  const cheekAS = toScreen(landmarks[CHEEK_RIGHT], mapping).x;
  const cheekBS = toScreen(landmarks[CHEEK_LEFT], mapping).x;
  const lo = Math.min(cheekAS, cheekBS);
  const hi = Math.max(cheekAS, cheekBS);
  const turnX = hi === lo ? 0 : (noseS - lo) / (hi - lo) - 0.5;

  const top = landmarks[FOREHEAD].y;
  const chin = landmarks[CHIN].y;
  const pitch = chin === top ? 0.5 : (landmarks[NOSE_TIP].y - top) / (chin - top);

  let hint: AlignmentHint = 'locked';
  if (sizeRatio < TOLERANCE.sizeMin) hint = 'closer';
  else if (sizeRatio > TOLERANCE.sizeMax) hint = 'further';
  else if (Math.abs(offsetX) > TOLERANCE.offset || Math.abs(offsetY) > TOLERANCE.offset) hint = 'centre';
  else if (Math.abs(rollDeg) > TOLERANCE.rollDeg) hint = 'level';
  else if (Math.abs(yaw) > TOLERANCE.yaw) hint = 'straight';

  return { found: true, offsetX, offsetY, sizeRatio, rollDeg, yaw, turnX, pitch, aligned: hint === 'locked', hint };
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

export type TurnPose = 'left' | 'right' | 'up' | 'down';

/** How far from the straight on baseline counts as a turn or a nod. */
export const POSE_THRESHOLD = { turn: 0.09, pitch: 0.03 };

/**
 * Has the person turned as asked, measured against their own straight on
 * baseline? "Left" is their own left, which in a mirror is screen left.
 */
/** How a turn is going right now, so the voice can coach while you move. */
export type PoseFeedback = 'reached' | 'partway' | 'not-yet' | 'wrong-way' | 'outside' | 'lost';

/**
 * How far out of the oval a face may be mid turn. Looser than the straight
 * on lock, because turning slides your face sideways, but a turn done off
 * to one side of the frame doesn't count.
 */
export const TURN_FRAME = { offset: 0.24, sizeMin: 0.5, sizeMax: 1.3 };

/** Still in the circle, near enough, while turning? */
export function inOvalForTurn(m: AlignmentMetrics): boolean {
  return (
    m.found &&
    Math.abs(m.offsetX) <= TURN_FRAME.offset &&
    Math.abs(m.offsetY) <= TURN_FRAME.offset &&
    m.sizeRatio >= TURN_FRAME.sizeMin &&
    m.sizeRatio <= TURN_FRAME.sizeMax
  );
}

/**
 * Like poseReached, but tells "started the right way" from "went the wrong
 * way". Partway is 40% of the threshold the right way; wrong way is 60% of
 * it the other way, so a small wobble on the way round doesn't count.
 */
export function poseFeedback(pose: TurnPose, now: AlignmentMetrics, base: AlignmentMetrics): PoseFeedback {
  if (!now.found) return 'lost';
  // A turn only counts with your face in the circle
  if (!inOvalForTurn(now)) return 'outside';
  if (poseReached(pose, now, base)) return 'reached';
  const horizontal = pose === 'left' || pose === 'right';
  const delta = horizontal ? now.turnX - base.turnX : now.pitch - base.pitch;
  const threshold = horizontal ? POSE_THRESHOLD.turn : POSE_THRESHOLD.pitch;
  // Left and up move the measure down; right and down move it up
  const wanted = pose === 'left' || pose === 'up' ? -1 : 1;
  const along = delta * wanted;
  if (along < -threshold * 0.6) return 'wrong-way';
  if (along > threshold * 0.4) return 'partway';
  return 'not-yet';
}

export function poseReached(pose: TurnPose, now: AlignmentMetrics, base: AlignmentMetrics): boolean {
  if (!now.found) return false;
  const dTurn = now.turnX - base.turnX;
  const dPitch = now.pitch - base.pitch;
  switch (pose) {
    case 'left':
      return dTurn < -POSE_THRESHOLD.turn;
    case 'right':
      return dTurn > POSE_THRESHOLD.turn;
    case 'up':
      return dPitch < -POSE_THRESHOLD.pitch;
    case 'down':
      return dPitch > POSE_THRESHOLD.pitch;
  }
}
