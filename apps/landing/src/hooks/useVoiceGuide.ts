import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceId } from '@day31/voice';
import {
  BROWSER_VOICE_PROFILES,
  VOICE_ENABLED_STORAGE_KEY,
  VOICE_ID_STORAGE_KEY,
  pickBrowserVoice,
  readStoredVoiceId,
  requestElevenLabsAudio,
} from '../lib/voice/speak';

/**
 * Says the mirror's lines out loud using ElevenLabs voices (Superthread card 588)
 * when configured on the Worker, falling back seamlessly to the browser's own
 * speechSynthesis whenever the key is missing or ElevenLabs is unavailable.
 *
 * On by default, with both on/off and selected voice remembered per device.
 * A new line cuts off the last so it never talks over itself, unless queued
 * (the next instruction after a bit of praise).
 */

const MAX_CACHE_ENTRIES = 40;

interface QueuedLine {
  text: string;
  voiceId: VoiceId;
}

export interface UseVoiceGuideOptions {
  getAccessToken?: () => Promise<string | null>;
}

export interface UseVoiceGuideResult {
  supported: boolean;
  enabled: boolean;
  voiceId: VoiceId;
  setVoiceId: (id: VoiceId) => void;
  toggle: () => void;
  /** Hush any in-flight or active speech immediately. */
  stop: () => void;
  /** Speak now, cutting off whatever's playing. With queue, wait for it to finish. */
  say: (text: string, options?: { queue?: boolean; voiceId?: VoiceId }) => void;
}

export function useVoiceGuide(options: UseVoiceGuideOptions = {}): UseVoiceGuideResult {
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const audioSupported = typeof window !== 'undefined' && typeof Audio !== 'undefined';
  const supported = speechSupported || audioSupported;

  const [enabled, setEnabled] = useState(() => {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(VOICE_ENABLED_STORAGE_KEY) !== 'off';
  });
  const [voiceId, setVoiceIdState] = useState<VoiceId>(() => readStoredVoiceId());

  const getAccessTokenRef = useRef(options.getAccessToken);
  getAccessTokenRef.current = options.getAccessToken;

  const voiceIdRef = useRef<VoiceId>(voiceId);
  voiceIdRef.current = voiceId;

  const browserVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const elevenLabsConfiguredRef = useRef(true);
  const cacheRef = useRef<Map<string, string>>(new Map());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const queueRef = useRef<QueuedLine[]>([]);
  const busyRef = useRef(false);
  const generationRef = useRef(0);

  useEffect(() => {
    if (!speechSupported) return;
    const load = () => {
      browserVoicesRef.current = window.speechSynthesis.getVoices();
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, [speechSupported]);

  const stop = useCallback(() => {
    generationRef.current += 1;
    queueRef.current = [];
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
  }, [speechSupported]);

  const speakWithBrowser = useCallback(
    (text: string, targetVoiceId: VoiceId, gen: number, onDone: () => void) => {
      if (!speechSupported || generationRef.current !== gen) {
        onDone();
        return;
      }
      const synth = window.speechSynthesis;
      const u = new SpeechSynthesisUtterance(text);
      const picked = pickBrowserVoice(browserVoicesRef.current, targetVoiceId);
      const profile = BROWSER_VOICE_PROFILES[targetVoiceId];
      if (picked) u.voice = picked;
      u.lang = picked?.lang ?? 'en-GB';
      u.rate = profile.rate;
      u.pitch = profile.pitch;
      u.onend = onDone;
      u.onerror = onDone;
      synth.speak(u);
    },
    [speechSupported],
  );

  const playNextRef = useRef<(line: QueuedLine, gen: number) => void>(() => {});

  const finishAndDrain = useCallback((gen: number) => {
    if (generationRef.current !== gen) return;
    const next = queueRef.current.shift();
    if (next) {
      playNextRef.current(next, gen);
    } else {
      busyRef.current = false;
    }
  }, []);

  const cacheUrl = useCallback((key: string, blob: Blob): string => {
    const cache = cacheRef.current;
    const existing = cache.get(key);
    if (existing) return existing;
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestUrl = cache.get(oldestKey);
        if (oldestUrl) URL.revokeObjectURL(oldestUrl);
        cache.delete(oldestKey);
      }
    }
    const url = URL.createObjectURL(blob);
    cache.set(key, url);
    return url;
  }, []);

  const playAudioUrl = useCallback(
    (url: string, gen: number, onFallback: () => void, onDone: () => void) => {
      if (generationRef.current !== gen) return;
      const audio = new Audio(url);
      audioRef.current = audio;
      const cleanup = () => {
        if (audioRef.current === audio) audioRef.current = null;
      };
      audio.onended = () => {
        cleanup();
        onDone();
      };
      audio.onerror = () => {
        cleanup();
        onFallback();
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          cleanup();
          onFallback();
        });
      }
    },
    [],
  );

  const playLine = useCallback(
    (line: QueuedLine, gen: number) => {
      busyRef.current = true;
      const onDone = () => finishAndDrain(gen);
      const fallback = () => speakWithBrowser(line.text, line.voiceId, gen, onDone);

      if (!audioSupported || !elevenLabsConfiguredRef.current) {
        fallback();
        return;
      }

      const key = `${line.voiceId}\0${line.text}`;
      const cached = cacheRef.current.get(key);
      if (cached) {
        playAudioUrl(cached, gen, fallback, onDone);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      void requestElevenLabsAudio(line.text, line.voiceId, {
        signal: controller.signal,
        getAccessToken: getAccessTokenRef.current,
      }).then((result) => {
        if (abortRef.current === controller) abortRef.current = null;
        if (generationRef.current !== gen) return;
        if (!result.ok) {
          if (result.reason === 'aborted') return;
          if (result.reason === 'not_configured') {
            elevenLabsConfiguredRef.current = false;
          }
          fallback();
          return;
        }
        const url = cacheUrl(key, result.blob);
        playAudioUrl(url, gen, fallback, onDone);
      });
    },
    [audioSupported, cacheUrl, finishAndDrain, playAudioUrl, speakWithBrowser],
  );

  playNextRef.current = playLine;

  const say = useCallback(
    (text: string, sayOptions?: { queue?: boolean; voiceId?: VoiceId }) => {
      if (!supported || !enabled || !text) return;
      const targetVoiceId = sayOptions?.voiceId ?? voiceIdRef.current;
      const line: QueuedLine = { text, voiceId: targetVoiceId };

      if (sayOptions?.queue && busyRef.current) {
        queueRef.current.push(line);
        return;
      }

      stop();
      const gen = generationRef.current;
      playLine(line, gen);
    },
    [enabled, playLine, stop, supported],
  );

  const setVoiceId = useCallback((id: VoiceId) => {
    setVoiceIdState(id);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_ID_STORAGE_KEY, id);
    }
  }, []);

  const toggle = useCallback(() => {
    setEnabled((on) => {
      const next = !on;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VOICE_ENABLED_STORAGE_KEY, next ? 'on' : 'off');
      }
      if (!next) stop();
      return next;
    });
  }, [stop]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      stop();
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      cache.clear();
    };
  }, [stop]);

  return { supported, enabled, voiceId, setVoiceId, toggle, stop, say };
}
