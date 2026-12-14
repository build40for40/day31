import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';

import {
  CHEEK_SAMPLE_POINTS,
  NO_FACE,
  coverMapping,
  measureAlignment,
  toScreen,
  type AlignmentMetrics,
  type Landmark,
  type Rect,
} from '../lib/vision/alignment';
import { itaFromRgb, median } from '../lib/vision/skinTone';

/**
 * Card 2b: MediaPipe Face Landmarker on the live mirror.
 *
 * Loads lazily once the camera is live, runs only while `active` (the scan
 * is aligning or capturing), draws a faint mesh on the overlay canvas and
 * reports how well the face sits in the oval. If anything fails to load it
 * says so and the scan falls back to its timers, so the mesh is safe to cut.
 */

export type MeshStatus = 'off' | 'loading' | 'ready' | 'failed';

// Keep the wasm in step with the installed package version
const MEDIAPIPE_VERSION = '1.4.0';
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** How often React state gets the latest metrics. Drawing runs every frame regardless. */
const METRICS_INTERVAL_MS = 120;
/** Skin tone sampling: how often, how small a copy, and how many samples to keep. */
const SKIN_INTERVAL_MS = 400;
const SKIN_SAMPLE_WIDTH = 200;
const SKIN_SAMPLES_KEPT = 15;

/** Median ITA over many small skin patches. On device, nothing stored. */
function sampleSkinIta(video: HTMLVideoElement, landmarks: Landmark[], scratch: HTMLCanvasElement): number | null {
  const w = SKIN_SAMPLE_WIDTH;
  const h = Math.round((video.videoHeight / video.videoWidth) * w);
  scratch.width = w;
  scratch.height = h;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const perPoint: number[] = [];
  for (const i of CHEEK_SAMPLE_POINTS) {
    const p = landmarks[i];
    if (!p) continue;
    const cx = Math.round(p.x * w);
    const cy = Math.round(p.y * h);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const o = (y * w + x) * 4;
        r += data[o];
        g += data[o + 1];
        b += data[o + 2];
        n += 1;
      }
    }
    if (n) perPoint.push(itaFromRgb(r / n, g / n, b / n));
  }
  return perPoint.length ? median(perPoint) : null;
}

interface UseFaceMeshOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Load the model (camera is live). */
  enabled: boolean;
  /** Run detection (a scan is in progress). */
  active: boolean;
  /** Draw the wireframe too. Off now that the ghost guide does the guiding. */
  drawMesh?: boolean;
  /**
   * 0 to 1: how much of the "scanning your face" polygon grid to show. Read
   * every frame, so it can follow a hold without restarting the loop. The
   * grid builds top to bottom as it rises and fades out when it drops.
   */
  revealRef?: { current: number };
}

export interface UseFaceMeshResult {
  status: MeshStatus;
  metrics: AlignmentMetrics;
  /** Latest metrics without waiting for a render, for the scan's run loop. */
  readMetrics: () => AlignmentMetrics;
  pointCount: number;
  /** Median measured skin tone (ITA) this session, or null before a face is seen. */
  skinIta: number | null;
}

let landmarkerPromise: Promise<{ landmarker: FaceLandmarker; tesselation: { start: number; end: number }[] }> | null =
  null;

function loadLandmarker() {
  landmarkerPromise ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    const landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    return { landmarker, tesselation: FaceLandmarker.FACE_LANDMARKS_TESSELATION };
  })();
  // Let a later attempt retry after a failure
  landmarkerPromise.catch(() => {
    landmarkerPromise = null;
  });
  return landmarkerPromise;
}

/** The oval guide's rect relative to the stage, or null when it isn't on screen. */
function ovalRect(canvas: HTMLCanvasElement): Rect | null {
  const oval = canvas.parentElement?.querySelector('.scan-oval');
  if (!oval) return null;
  const o = oval.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  return { x: o.left - c.left, y: o.top - c.top, width: o.width, height: o.height };
}

export function useFaceMesh({
  videoRef,
  canvasRef,
  enabled,
  active,
  drawMesh = false,
  revealRef,
}: UseFaceMeshOptions): UseFaceMeshResult {
  const [status, setStatus] = useState<MeshStatus>('off');
  const [metrics, setMetrics] = useState<AlignmentMetrics>(NO_FACE);
  const [pointCount, setPointCount] = useState(0);
  const [skinIta, setSkinIta] = useState<number | null>(null);
  const skinSamplesRef = useRef<number[]>([]);
  const metricsRef = useRef<AlignmentMetrics>(NO_FACE);
  const modelRef = useRef<Awaited<ReturnType<typeof loadLandmarker>> | null>(null);

  // New camera session, new person maybe: forget earlier skin samples
  useEffect(() => {
    if (!enabled) {
      skinSamplesRef.current = [];
      setSkinIta(null);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled || modelRef.current) return;
    let cancelled = false;
    setStatus('loading');
    loadLandmarker().then(
      (model) => {
        if (cancelled) return;
        modelRef.current = model;
        setStatus('ready');
      },
      () => {
        if (!cancelled) setStatus('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const clear = () => {
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    if (!active || status !== 'ready' || !canvas) {
      clear();
      metricsRef.current = NO_FACE;
      setMetrics(NO_FACE);
      return;
    }

    let raf = 0;
    let lastVideoTime = -1;
    let lastPublish = 0;
    let lastSkin = 0;
    // Eased towards revealRef so the grid glides in and fades out
    let shown = 0;
    const scratch = document.createElement('canvas');

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const video = videoRef.current;
      const model = modelRef.current;
      if (!video || !model || video.readyState < 2 || video.videoWidth === 0) return;
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;

      const now = performance.now();
      let landmarks: Landmark[] | undefined;
      try {
        landmarks = model.landmarker.detectForVideo(video, now).faceLandmarks[0];
      } catch {
        return;
      }

      // Match the canvas to its on-screen size at device pixel ratio
      const dpr = window.devicePixelRatio || 1;
      const boxW = canvas.clientWidth;
      const boxH = canvas.clientHeight;
      if (canvas.width !== Math.round(boxW * dpr) || canvas.height !== Math.round(boxH * dpr)) {
        canvas.width = Math.round(boxW * dpr);
        canvas.height = Math.round(boxH * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, boxW, boxH);

      const mapping = coverMapping(video.videoWidth, video.videoHeight, boxW, boxH);
      const oval = ovalRect(canvas);
      const next = oval ? measureAlignment(landmarks, mapping, oval) : NO_FACE;
      metricsRef.current = next;

      shown += ((revealRef?.current ?? 0) - shown) * 0.2;
      if (landmarks && !drawMesh && shown > 0.02) {
        drawScanGrid(ctx, landmarks.map((p) => toScreen(p, mapping)), model.tesselation, shown);
      }

      if (landmarks && drawMesh) {
        const pts = landmarks.map((p) => toScreen(p, mapping));
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = next.aligned ? 'rgba(191, 232, 224, 0.42)' : 'rgba(251, 248, 243, 0.26)';
        ctx.beginPath();
        for (const { start, end } of model.tesselation) {
          const a = pts[start];
          const b = pts[end];
          if (!a || !b) continue;
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }

      if (landmarks && now - lastSkin > SKIN_INTERVAL_MS) {
        lastSkin = now;
        const sample = sampleSkinIta(video, landmarks, scratch);
        if (sample !== null) {
          const kept = [...skinSamplesRef.current, sample].slice(-SKIN_SAMPLES_KEPT);
          skinSamplesRef.current = kept;
          setSkinIta(median(kept));
        }
      }

      if (now - lastPublish > METRICS_INTERVAL_MS) {
        lastPublish = now;
        setMetrics(next);
        setPointCount(landmarks?.length ?? 0);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clear();
    };
  }, [active, status, videoRef, canvasRef, drawMesh, revealRef]);

  const readMetrics = useCallback(() => metricsRef.current, []);

  return { status, metrics, readMetrics, pointCount, skinIta };
}

/**
 * The "I'm scanning your face" grid: the face mesh drawn top to bottom up to
 * a bright scan line, as far as `amount` (0 to 1) has got, with the vertices
 * dotted in. At 1 the whole face is mapped.
 */
function drawScanGrid(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  edges: readonly { start: number; end: number }[],
  amount: number,
) {
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;
  for (const p of pts) {
    if (p.y < top) top = p.y;
    if (p.y > bottom) bottom = p.y;
    if (p.x < left) left = p.x;
    if (p.x > right) right = p.x;
  }
  const scanY = top + (bottom - top) * Math.min(1, amount * 1.05);

  ctx.save();
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = `rgba(150, 230, 235, ${0.5 * amount})`;
  ctx.shadowColor = 'rgba(150, 230, 235, 0.8)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  for (const { start, end } of edges) {
    const a = pts[start];
    const b = pts[end];
    if (!a || !b || (a.y + b.y) / 2 > scanY) continue;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  // Dots on every few vertices already scanned
  ctx.shadowBlur = 0;
  ctx.fillStyle = `rgba(220, 250, 250, ${0.7 * amount})`;
  for (let i = 0; i < pts.length; i += 3) {
    const p = pts[i];
    if (p.y <= scanY) ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6);
  }

  // The scan line itself, until the whole face is done
  if (amount < 0.97) {
    const pad = (right - left) * 0.08;
    const grad = ctx.createLinearGradient(left - pad, 0, right + pad, 0);
    grad.addColorStop(0, 'rgba(150, 230, 235, 0)');
    grad.addColorStop(0.5, 'rgba(200, 250, 250, 0.95)');
    grad.addColorStop(1, 'rgba(150, 230, 235, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(150, 230, 235, 1)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(left - pad, scanY);
    ctx.lineTo(right + pad, scanY);
    ctx.stroke();
  }
  ctx.restore();
}
