import type { Pixels, Point } from './types';

// Keep in step with useFaceMesh.ts and the installed @mediapipe/tasks-vision
const MEDIAPIPE_VERSION = '1.4.0';
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** Face map of one still image. On device, nothing is sent anywhere. Throws when no face is found. */
export async function detectLandmarks(source: HTMLCanvasElement): Promise<Point[]> {
  const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    numFaces: 1,
  });
  try {
    const pts = landmarker.detect(source).faceLandmarks[0];
    if (!pts) throw new Error('No face found');
    return pts.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  } finally {
    landmarker.close();
  }
}

/** Decode a data URL into a canvas and its pixels, capped in width so a phone stays quick. */
export async function decodePhoto(dataUrl: string, maxWidth = 1024): Promise<{ canvas: HTMLCanvasElement; pixels: Pixels }> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, pixels: { width: d.width, height: d.height, data: d.data } };
}
