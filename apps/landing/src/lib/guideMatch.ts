import type { GuideGender } from './guides';

const GUIDE_MATCH_URL = `${import.meta.env.BASE_URL}api/guide/match`;
const FRAME_MAX_WIDTH = 256;
const FRAME_QUALITY = 0.65;

/**
 * Captures a tiny downscaled JPEG frame from the live webcam video (~8-15 KB)
 * for one-shot guide model matching. Returns null if the video isn't ready.
 */
export function captureSmallGuideFrame(video: HTMLVideoElement): string | null {
  if (video.videoWidth === 0 || video.videoHeight === 0) return null;

  const scale = Math.min(1, FRAME_MAX_WIDTH / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', FRAME_QUALITY);
}

export interface DetectGuideGenderOptions {
  image: string;
  getAccessToken?: () => Promise<string | null>;
  signal?: AbortSignal;
}

/**
 * Calls POST /day31/api/guide/match to pick the closest hologram guide gender
 * ('woman' or 'man'). Silently returns null on any error so the mirror keeps
 * working seamlessly offline or without an API key.
 */
export async function detectGuideGender({
  image,
  getAccessToken,
  signal,
}: DetectGuideGenderOptions): Promise<GuideGender | null> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (getAccessToken) {
      const token = await getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(GUIDE_MATCH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ image }),
      signal,
    });
    if (!res.ok) return null;

    const data = (await res.json()) as { gender?: unknown };
    if (data.gender === 'woman' || data.gender === 'man') {
      return data.gender;
    }
    return null;
  } catch {
    return null;
  }
}
