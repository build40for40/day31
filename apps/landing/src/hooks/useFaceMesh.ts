import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';

import {
  NO_FACE,
  coverMapping,
  measureAlignment,
  toScreen,
  type AlignmentMetrics,
  type Landmark,
  type Rect,
} from '../lib/vision/alignment';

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

interface UseFaceMeshOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Load the model (camera is live). */
  enabled: boolean;
  /** Run detection and draw (a scan is in progress). */
  active: boolean;
}

export interface UseFaceMeshResult {
  status: MeshStatus;
  metrics: AlignmentMetrics;
  /** Latest metrics without waiting for a render, for the scan's run loop. */
  readMetrics: () => AlignmentMetrics;
  pointCount: number;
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

export function useFaceMesh({ videoRef, canvasRef, enabled, active }: UseFaceMeshOptions): UseFaceMeshResult {
  const [status, setStatus] = useState<MeshStatus>('off');
  const [metrics, setMetrics] = useState<AlignmentMetrics>(NO_FACE);
  const [pointCount, setPointCount] = useState(0);
  const metricsRef = useRef<AlignmentMetrics>(NO_FACE);
  const modelRef = useRef<Awaited<ReturnType<typeof loadLandmarker>> | null>(null);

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

      if (landmarks) {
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
  }, [active, status, videoRef, canvasRef]);

  const readMetrics = useCallback(() => metricsRef.current, []);

  return { status, metrics, readMetrics, pointCount };
}
