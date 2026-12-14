/**
 * Extension point interfaces for upcoming computer-vision capabilities.
 *
 * Everything in this module is intentionally TBC and decoupled from the
 * core mirror UI so implementations (e.g. MediaPipe Face Landmarker,
 * WebGL/Canvas overlays, or opt-in cloud analysis) can be swapped in later.
 */

export interface NormalizedPoint {
  x: number;
  y: number;
  z?: number;
}

/**
 * TBC: Face tracking & overlay "training"
 * Allows anchoring calm visual guides or ritual cues directly onto the
 * live camera feed without obstructing the user's reflection.
 */
export interface FaceTrackingFrame {
  timestampMs: number;
  landmarks: NormalizedPoint[];
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  confidence: number;
}

export interface OverlayTrainingProfile {
  id: string;
  createdAt: string;
  calibrationSamples: number;
  notes?: string;
}

export interface FaceTracker {
  readonly id: string;
  init(): Promise<void>;
  detect(video: HTMLVideoElement, nowMs: number): FaceTrackingFrame | null;
  dispose(): void;
}

/**
 * TBC: Longitudinal face analysis to track progress and suggest gentle
 * course-corrections (surfaced weekly/biweekly, not daily, to avoid
 * comparison spirals).
 */
export interface FaceAnalysisInput {
  capturedAt: string;
  imageDataUrl: string;
  routineId?: string;
}

export interface FaceAnalysisSuggestion {
  id: string;
  area: string;
  observation: string;
  gentleAction: string;
  cadenceNote: string;
}

export interface FaceAnalysisResult {
  generatedAt: string;
  summary: string;
  suggestions: FaceAnalysisSuggestion[];
}

export interface FaceAnalyzer {
  readonly id: string;
  analyzeWindow(entries: FaceAnalysisInput[]): Promise<FaceAnalysisResult>;
}

/**
 * Future stretch goal: Selective background blur behind side-rail text
 * so minimalist typography stays effortlessly readable over busy rooms.
 */
export interface BackgroundBlurOptions {
  enabled: boolean;
  blurRadiusPx: number;
  edgeFeatherPx: number;
}

export interface BackgroundBlurPipeline {
  readonly id: string;
  init(): Promise<void>;
  renderFrame(
    source: HTMLVideoElement,
    target: HTMLCanvasElement,
    options: BackgroundBlurOptions,
  ): void;
  dispose(): void;
}
