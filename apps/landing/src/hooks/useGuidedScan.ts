import { useCallback, useEffect, useRef, useState } from 'react';

import { scoreSharpness } from '../lib/scan/sharpness';
import {
  NO_FACE,
  poseFeedback,
  type AlignmentMetrics,
  type PoseFeedback,
  type TurnPose,
} from '../lib/vision/alignment';

/**
 * Guided scan (card 1): idle → aligning → capturing → done, or error.
 *
 * Aligning walks through the prompts on a gentle timer, capturing grabs a
 * few frames a beat apart and keeps the sharpest, done holds that photo
 * until the person says "Use this" (which fires onScanComplete) or retakes.
 */

export type ScanPhase = 'idle' | 'aligning' | 'capturing' | 'done' | 'error';

export interface ScanStep {
  id: 'straight' | TurnPose | 'still';
  label: string;
  hint: string;
}

export const SCAN_STEPS: readonly ScanStep[] = [
  { id: 'straight', label: 'Look straight ahead', hint: 'Hair off your face, then pop it inside the oval, chin level.' },
  { id: 'left', label: 'Turn to your left', hint: 'Gently, like you’re checking your profile.' },
  { id: 'right', label: 'Now to your right', hint: 'Slow and easy, follow your guide.' },
  { id: 'up', label: 'Chin up a touch', hint: 'Eyes to the ceiling for a second.' },
  { id: 'down', label: 'Chin down', hint: 'Like you’re reading a good book.' },
  { id: 'still', label: 'Hold still', hint: 'Three quick snaps, then you can relax.' },
];

/** What the scan hands over. Card 4 (/analyze) and card 8 (results) plug in here. */
export interface ScanPhoto {
  /** JPEG, mirrored like the reflection. Ready for a multipart upload. */
  blob: Blob;
  /** Same image as a data URL, handy for previews and JSON bodies. */
  dataUrl: string;
  width: number;
  height: number;
  /** Laplacian variance of the chosen frame; higher is sharper. */
  sharpness: number;
  capturedAt: string;
  /** One frame per head turn, so /analyze can see cheeks and jawline. Empty if skipped. */
  angles: ScanAngle[];
}

export interface ScanAngle {
  pose: TurnPose;
  blob: Blob;
  dataUrl: string;
  /** False when the mesh never saw the turn and we snapped on the timer instead. */
  confirmed: boolean;
}

export interface UseGuidedScanOptions {
  captureFrame: () => HTMLCanvasElement | null;
  cameraLive: boolean;
  onScanComplete: (photo: ScanPhoto) => void;
  /**
   * Optional live alignment from the face mesh (card 2b). When it's
   * available the scan waits for a lock instead of a timer, with a timeout
   * so it never gets stuck. Without it, the timers run as before.
   */
  readAlignment?: () => { available: boolean; metrics: AlignmentMetrics };
}

export interface UseGuidedScanResult {
  phase: ScanPhase;
  /** Index into SCAN_STEPS while aligning or capturing. */
  stepIndex: number;
  photo: ScanPhoto | null;
  /** Sharpness of each frame taken so far in this capture, in order. */
  frameScores: number[];
  /** Index into frameScores of the frame kept, or -1 before one is chosen. */
  bestFrame: number;
  /** 0 to 1 through the current step: a hold filling up, or a timer running. */
  stepProgress: number;
  /** Bumps every time a photo is taken, so the UI can flash. */
  shots: number;
  /** How many times the current step has been re-prompted for not being seen yet. */
  retries: number;
  /** 3, 2, 1 while you hold a pose, like a photo booth; the shot is taken at the end. Null otherwise. */
  countdown: number | null;
  /** True for a beat after each shot, so it's clear it was taken before the next step. */
  gotIt: boolean;
  /** How the last finished turn went: seen by face tracking, or skipped. */
  lastOutcome: 'confirmed' | 'skipped' | null;
  /** Give up on the current turn without a photo, and move on. */
  skipStep: () => void;
  /** On a turn step with face tracking: how the turn is going right now. */
  feedback: PoseFeedback | null;
  errorMessage: string | null;
  start: () => void;
  retake: () => void;
  accept: () => void;
  cancel: () => void;
}

/** Without the mesh: how long each prompt stays up. */
const STEP_MS: Record<ScanStep['id'], number> = {
  straight: 2200,
  left: 1800,
  right: 1800,
  up: 1600,
  down: 1600,
  still: 0,
};
/** With the mesh: re-prompt a turn that hasn't come after this long (the hold itself is the 3, 2, 1 below). */
const POSE_TIMEOUT_MS = 5000;
export const FRAME_COUNT = 3;
const FRAME_GAP_MS = 220;
const JPEG_QUALITY = 0.88;

/** With the mesh: how long a lock must hold, and the most we'll wait for one. */
// Long enough to see the scan grid build over your face
const LOCK_HOLD_MS = 1000;
const LOCK_TIMEOUT_MS = 9000;
const STILL_TIMEOUT_MS = 3500;

/**
 * Like a photo: the instruction, then once you're in the pose 3, 2, 1 while
 * you hold it, then the shutter. Break the pose and the count starts again.
 * After each shot, a beat to see and hear it was taken.
 */
const GOT_IT_MS = 1100;
const COUNT_FROM = 3;
const COUNT_MS = 800;
const COUNT_HOLD_MS = COUNT_FROM * COUNT_MS;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type Progress = (fraction: number) => void;

/**
 * Resolve once `ok()` has held for holdMs, or after timeoutMs, or when stale.
 * Reports how far through the hold it is, so the ring can fill as you lock on.
 */
async function waitForHold(
  ok: () => boolean,
  holdMs: number,
  timeoutMs: number,
  stale: () => boolean,
  onProgress?: Progress,
): Promise<boolean> {
  const started = Date.now();
  let heldSince: number | null = null;
  // Never time out in the middle of a hold: let a count that's going finish
  while (!stale() && (Date.now() - started < timeoutMs || heldSince !== null)) {
    if (ok()) {
      heldSince ??= Date.now();
      const held = Date.now() - heldSince;
      onProgress?.(Math.min(1, held / holdMs));
      if (held >= holdMs) return true;
    } else {
      heldSince = null;
      onProgress?.(0);
    }
    await wait(80);
  }
  return false;
}

/** A plain timed wait that still reports progress. */
async function waitTimed(ms: number, stale: () => boolean, onProgress?: Progress) {
  const started = Date.now();
  while (!stale() && Date.now() - started < ms) {
    onProgress?.((Date.now() - started) / ms);
    await wait(80);
  }
  onProgress?.(1);
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** One JPEG encode per angle; the data URL is read from the same bytes. */
async function encodeAngle(frame: HTMLCanvasElement, pose: TurnPose, confirmed: boolean): Promise<ScanAngle | null> {
  const blob = await canvasToBlob(frame);
  if (!blob) return null;
  return { pose, blob, dataUrl: await blobToDataUrl(blob), confirmed };
}

export function useGuidedScan({
  captureFrame,
  cameraLive,
  onScanComplete,
  readAlignment,
}: UseGuidedScanOptions): UseGuidedScanResult {
  const [phase, setPhase] = useState<ScanPhase>('idle');
  const [stepIndex, setStepIndex] = useState(0);
  const [photo, setPhoto] = useState<ScanPhoto | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [frameScores, setFrameScores] = useState<number[]>([]);
  const [bestFrame, setBestFrame] = useState(-1);
  const [stepProgress, setStepProgress] = useState(0);
  const [shots, setShots] = useState(0);
  const [retries, setRetries] = useState(0);
  const [feedback, setFeedback] = useState<PoseFeedback | null>(null);
  const [lastOutcome, setLastOutcome] = useState<'confirmed' | 'skipped' | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [gotIt, setGotIt] = useState(false);
  const skipRef = useRef(false);

  // Bumped on every start, cancel and retake so a stale run quietly stops.
  const runRef = useRef(0);
  // Keep the latest capture function without restarting a run mid-flight.
  const captureRef = useRef(captureFrame);
  captureRef.current = captureFrame;
  const alignmentRef = useRef(readAlignment);
  alignmentRef.current = readAlignment;

  const reset = useCallback(() => {
    runRef.current += 1;
    setPhase('idle');
    setStepIndex(0);
    setPhoto(null);
    setErrorMessage(null);
    setFrameScores([]);
    setBestFrame(-1);
    setStepProgress(0);
    setRetries(0);
    setFeedback(null);
    setLastOutcome(null);
    setCountdown(null);
    setGotIt(false);
  }, []);

  const run = useCallback(async () => {
    const runId = ++runRef.current;
    const stale = () => runRef.current !== runId;

    setPhoto(null);
    setErrorMessage(null);
    setFrameScores([]);
    setBestFrame(-1);
    setLastOutcome(null);
    setPhase('aligning');

    const meshOn = () => alignmentRef.current?.().available ?? false;
    const metrics = () => alignmentRef.current?.().metrics ?? NO_FACE;
    const locked = () => metrics().aligned;
    const pendingAngles: Promise<ScanAngle | null>[] = [];
    // Round to 5% so React doesn't re-render on every tick
    const progress: Progress = (f) => setStepProgress(Math.round(f * 20) / 20);
    let baseline: AlignmentMetrics = NO_FACE;
    // A clear pause after each shot, ring full, before the next instruction
    const pauseOnIt = async () => {
      setGotIt(true);
      setFeedback(null);
      setStepProgress(1);
      await wait(GOT_IT_MS);
      setGotIt(false);
    };
    // The hold, shown as 3, 2, 1: counts down while the pose holds, gone when it breaks
    const countdownProgress: Progress = (f) => {
      progress(f);
      setCountdown(f > 0 && f < 1 ? Math.max(1, Math.ceil((1 - f) * COUNT_FROM)) : null);
    };

    for (let i = 0; i < SCAN_STEPS.length - 1; i += 1) {
      const step = SCAN_STEPS[i];
      setStepIndex(i);
      setStepProgress(0);
      setRetries(0);
      setFeedback(null);
      skipRef.current = false;
      const skipped = () => skipRef.current;
      const halt = () => stale() || skipped();

      if (step.id === 'straight') {
        // Wait for a real lock when the mesh is running, and remember how
        // straight on looks for this face so turns are measured against it
        // Never move on until it's really seen you: keep waiting, re-prompting
        // each round, unless face tracking isn't running at all
        let held = false;
        while (!held && meshOn() && !halt()) {
          held = await waitForHold(locked, LOCK_HOLD_MS, LOCK_TIMEOUT_MS, halt, progress);
          if (!held && !halt()) setRetries((n) => n + 1);
        }
        if (!held && !meshOn() && !halt()) await waitTimed(STEP_MS.straight, stale, progress);
        baseline = metrics();
        if (held && !stale()) await pauseOnIt();
      } else if (step.id === 'still') {
        await waitTimed(STEP_MS[step.id], stale, progress);
      } else {
        const pose = step.id;
        let confirmed = false;
        if (meshOn() && baseline.found) {
          // Wait for the turn for real. If it doesn't come, say it again
          // (the retries count drives the voice) and offer a skip; never
          // pretend it happened
          while (!confirmed && meshOn() && !halt()) {
            confirmed = await waitForHold(
              () => {
                // Report how it's going on every tick (React drops repeats)
                const now = poseFeedback(pose, metrics(), baseline);
                setFeedback(now);
                return now === 'reached';
              },
              COUNT_HOLD_MS,
              POSE_TIMEOUT_MS,
              halt,
              countdownProgress,
            );
            setCountdown(null);
            if (!confirmed && !halt()) setRetries((n) => n + 1);
          }
        } else if (!halt()) {
          // No face tracking: a timed prompt is all we can do
          await waitTimed(STEP_MS[pose], halt, progress);
        }
        if (stale()) return;
        if (skipped()) {
          setLastOutcome('skipped');
        } else {
          // Grab the frame now, encode it in the background, and move straight
          // on: encoding a 1280x720 JPEG was holding each turn up by a second
          const frame = captureRef.current();
          if (frame) {
            setShots((n) => n + 1);
            pendingAngles.push(encodeAngle(frame, pose, confirmed));
          }
          setLastOutcome(confirmed ? 'confirmed' : null);
          if (frame && !stale()) await pauseOnIt();
        }
      }
      if (stale()) return;
    }

    setStepIndex(SCAN_STEPS.length - 1);
    setFeedback(null);
    setStepProgress(0);
    setRetries(0);
    // Hold still: with the mesh, snap only once they're back in the oval
    if (meshOn()) {
      // The main photo: 3, 2, 1 too
      await waitForHold(locked, COUNT_HOLD_MS, STILL_TIMEOUT_MS + COUNT_HOLD_MS, stale, countdownProgress);
      setCountdown(null);
      if (stale()) return;
    }
    setPhase('capturing');

    let best: { canvas: HTMLCanvasElement; score: number; index: number } | null = null;
    const scores: number[] = [];
    for (let i = 0; i < FRAME_COUNT; i += 1) {
      if (i > 0) await wait(FRAME_GAP_MS);
      if (stale()) return;
      const canvas = captureRef.current();
      if (!canvas) continue;
      const score = scoreSharpness(canvas);
      scores.push(score);
      setShots((n) => n + 1);
      setFrameScores([...scores]);
      if (!best || score > best.score) best = { canvas, score, index: scores.length - 1 };
    }
    if (best) setBestFrame(best.index);

    const [blob, angleResults] = await Promise.all([
      best ? canvasToBlob(best.canvas) : Promise.resolve(null),
      Promise.all(pendingAngles),
    ]);
    const angles = angleResults.filter((a): a is ScanAngle => a !== null);
    if (stale()) return;

    if (!best || !blob) {
      setErrorMessage("Couldn't catch a frame that time. Check the camera's on and give it another go?");
      setPhase('error');
      return;
    }

    setPhoto({
      blob,
      dataUrl: best.canvas.toDataURL('image/jpeg', JPEG_QUALITY),
      width: best.canvas.width,
      height: best.canvas.height,
      sharpness: best.score,
      capturedAt: new Date().toISOString(),
      angles,
    });
    setPhase('done');
  }, []);

  const start = useCallback(() => {
    if (!cameraLive) {
      setErrorMessage('Open the mirror first, then we can scan.');
      setPhase('error');
      return;
    }
    void run();
  }, [cameraLive, run]);

  const retake = useCallback(() => {
    if (cameraLive) void run();
    else reset();
  }, [cameraLive, reset, run]);

  const skipStep = useCallback(() => {
    skipRef.current = true;
  }, []);

  const accept = useCallback(() => {
    if (!photo) return;
    onScanComplete(photo);
    reset();
  }, [onScanComplete, photo, reset]);

  // Camera paused mid-scan: drop back to idle rather than capture nothing.
  useEffect(() => {
    if (!cameraLive && (phase === 'aligning' || phase === 'capturing')) reset();
  }, [cameraLive, phase, reset]);

  // Stop any pending timers from writing state after unmount.
  useEffect(() => () => {
    runRef.current += 1;
  }, []);

  return {
    phase,
    stepIndex,
    photo,
    frameScores,
    bestFrame,
    stepProgress,
    shots,
    retries,
    feedback,
    lastOutcome,
    countdown,
    gotIt,
    skipStep,
    errorMessage,
    start,
    retake,
    accept,
    cancel: reset,
  };
}
