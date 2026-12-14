import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'denied'
  | 'unsupported';

export interface UseMirrorCameraResult {
  status: CameraStatus;
  errorMessage: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enableCamera: () => Promise<void>;
  disableCamera: () => void;
  /** The current frame, mirrored to match the reflection, on a fresh canvas. */
  captureFrame: () => HTMLCanvasElement | null;
  captureSnapshot: () => string | null;
}

export function useMirrorCamera(): UseMirrorCameraResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>(() =>
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? 'idle'
      : 'unsupported',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const disableCamera = useCallback(() => {
    stopStream();
    setErrorMessage(null);
    setStatus('idle');
  }, [stopStream]);

  const enableCamera = useCallback(async () => {
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      setStatus('unsupported');
      setErrorMessage('This browser does not support camera access.');
      return;
    }

    setStatus('requesting');
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setStatus('live');
    } catch (err) {
      stopStream();
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera access was declined. You can enable it anytime in your browser settings.'
          : 'Could not start the camera right now. Please check that no other app is using it.';
      setErrorMessage(message);
      setStatus('denied');
    }
  }, [stopStream]);

  const captureFrame = useCallback((): HTMLCanvasElement | null => {
    const video = videoRef.current;
    if (!video || status !== 'live' || video.videoWidth === 0) {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Mirror horizontally so the saved check-in matches the reflection
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return canvas;
  }, [status]);

  const captureSnapshot = useCallback((): string | null => {
    const canvas = captureFrame();
    return canvas ? canvas.toDataURL('image/jpeg', 0.85) : null;
  }, [captureFrame]);

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  return {
    status,
    errorMessage,
    videoRef,
    enableCamera,
    disableCamera,
    captureFrame,
    captureSnapshot,
  };
}
