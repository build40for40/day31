import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Dictation through the browser's own Web Speech API, where it exists
 * (SpeechRecognition, or webkitSpeechRecognition in Safari and Chrome). It never
 * sends anything itself and never submits: it only hands back words for the text
 * box, and the person taps to send. `supported` is false where the browser has
 * no speech recognition, and the UI hides the mic.
 */

interface SpeechAlternativeLike {
  transcript: string;
}
interface SpeechResultLike {
  isFinal: boolean;
  0: SpeechAlternativeLike;
}
interface SpeechEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function speechRecognitionCtor(scope: unknown = globalThis): SpeechRecognitionCtor | null {
  const w = scope as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechProblem = 'blocked' | 'failed' | null;

export interface UseSpeechInputResult {
  supported: boolean;
  listening: boolean;
  problem: SpeechProblem;
  /** Starts listening. `onText` gets the words heard so far in this go (interim and final), replacing the last call. */
  start: (onText: (heard: string) => void) => void;
  stop: () => void;
}

export function useSpeechInput(): UseSpeechInputResult {
  const [Ctor] = useState(() => (typeof window === 'undefined' ? null : speechRecognitionCtor(window)));
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<SpeechProblem>(null);
  const recogniser = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => () => recogniser.current?.abort(), []);

  const start = useCallback(
    (onText: (heard: string) => void) => {
      if (!Ctor || recogniser.current) return;
      const recognition = new Ctor();
      recognition.lang = 'en-GB';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let heard = '';
        for (let i = 0; i < event.results.length; i += 1) heard += event.results[i][0].transcript;
        onText(heard.trim());
      };
      recognition.onerror = (event) => {
        setProblem(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'blocked' : 'failed');
      };
      recognition.onend = () => {
        recogniser.current = null;
        setListening(false);
      };
      setProblem(null);
      recogniser.current = recognition;
      try {
        recognition.start();
        setListening(true);
      } catch {
        recogniser.current = null;
        setProblem('failed');
      }
    },
    [Ctor],
  );

  const stop = useCallback(() => recogniser.current?.stop(), []);

  return { supported: Ctor !== null, listening, problem, start, stop };
}
