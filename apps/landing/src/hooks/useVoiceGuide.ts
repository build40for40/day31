import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Says the scan steps out loud with the browser's own speech (no keys, no
 * server, works offline on most devices). On by default, remembered per
 * device. A new line cuts off the last so it never talks over itself, unless
 * it's queued (the next instruction after a bit of praise).
 */

const STORAGE_KEY = 'day31.voice';

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  // A warm British voice if there is one, then any English
  const preferred = ['Serena', 'Kate', 'Martha', 'Stephanie', 'Google UK English Female', 'Microsoft Libby', 'Microsoft Sonia'];
  for (const name of preferred) {
    const v = voices.find((voice) => voice.name.includes(name));
    if (v) return v;
  }
  return (
    voices.find((v) => v.lang === 'en-GB') ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null
  );
}

export interface UseVoiceGuideResult {
  supported: boolean;
  enabled: boolean;
  toggle: () => void;
  /** Speak now, cutting off whatever's playing. With queue, wait for it to finish. */
  say: (text: string, options?: { queue?: boolean }) => void;
}

export function useVoiceGuide(): UseVoiceGuideResult {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [enabled, setEnabled] = useState(() => {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  });
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (!supported) return;
    const load = () => {
      voiceRef.current = pickVoice();
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, [supported]);

  const say = useCallback(
    (text: string, options?: { queue?: boolean }) => {
      if (!supported || !enabled || !text) return;
      const synth = window.speechSynthesis;
      if (!options?.queue) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voiceRef.current) u.voice = voiceRef.current;
      u.lang = voiceRef.current?.lang ?? 'en-GB';
      u.rate = 1;
      u.pitch = 1.05;
      synth.speak(u);
    },
    [enabled, supported],
  );

  const toggle = useCallback(() => {
    setEnabled((on) => {
      const next = !on;
      localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
      if (!next && supported) window.speechSynthesis.cancel();
      return next;
    });
  }, [supported]);

  useEffect(() => () => {
    if (supported) window.speechSynthesis.cancel();
  }, [supported]);

  return { supported, enabled, toggle, say };
}
