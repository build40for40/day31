import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import {
  CLARIFY_ANSWER_LABEL,
  CLARIFY_PLACEHOLDER,
  CLARIFY_SEND,
  FREE_TEXT_LABEL,
  FREE_TEXT_MAX,
  FREE_TEXT_PLACEHOLDER,
  FREE_TEXT_PRIVACY,
  FREE_TEXT_SEND,
  FREE_TEXT_WORKING,
  MIC_BLOCKED,
  MIC_FAILED,
  MIC_LISTENING,
  MIC_START,
  MIC_STOP,
  MIC_TAP_TO_SPEAK,
  TYPE_INSTEAD,
  USE_VOICE,
} from '../lib/concerns/copy';
import type { Understood } from '../lib/concerns/understand';
import type { SpeechProblem } from '../hooks/useSpeechInput';

export interface FreeTextBoxProps {
  text: string;
  onTextChange: (text: string) => void;
  working: boolean;
  result: Understood | null;
  /** The explicit tap to send, or automatic after speech finishes. Nothing is sent while speaking. */
  onSubmit: () => void;
  /** Answers the mirror's follow up question: the answer is added to the words and the mapper runs again. */
  onAnswerClarify?: (answer: string) => void;
  speech: {
    supported: boolean;
    listening: boolean;
    problem: SpeechProblem;
    onToggle: () => void;
  };
}

/**
 * Voice-first "in your own words" input with a quiet typing fallback. The result
 * pre-selects tags in the picker below it, so the person sees what was understood
 * and can remove any tag. It never builds a plan by itself.
 */
export function FreeTextBox({ text, onTextChange, working, result, onSubmit, onAnswerClarify, speech }: FreeTextBoxProps) {
  const [typingMode, setTypingMode] = useState(!speech.supported);
  const [answer, setAnswer] = useState('');
  const wasListeningRef = useRef(false);
  const answerId = useId();
  const inputId = useId();
  const privacyId = useId();
  const canSend = text.trim().length > 0 && !working;
  const voiceFirst = speech.supported && !typingMode;

  useEffect(() => {
    if (speech.listening) {
      wasListeningRef.current = true;
    } else if (wasListeningRef.current) {
      wasListeningRef.current = false;
      if (text.trim().length > 0 && !working) {
        onSubmit();
      }
    }
  }, [speech.listening, text, working, onSubmit]);

  useEffect(() => {
    if (speech.problem === 'blocked' || speech.problem === 'failed') {
      setTypingMode(true);
    }
  }, [speech.problem]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends (Shift+Enter makes a new line), but never while the mic is open.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend && !speech.listening) onSubmit();
    }
  };

  const suppressMatchedMessage =
    result?.outcome === 'matched' && Boolean(result.reflection) && !speech.listening && !speech.problem && !working;

  const statusLine = speech.listening
    ? voiceFirst
      ? ''
      : MIC_LISTENING
    : speech.problem === 'blocked'
      ? MIC_BLOCKED
      : speech.problem === 'failed'
        ? MIC_FAILED
        : working
          ? voiceFirst
            ? ''
            : FREE_TEXT_WORKING
          : suppressMatchedMessage
            ? ''
            : (result?.message ?? '');

  return (
    <div className="free-text">
      {voiceFirst ? (
        <div className="free-text__voice-hero">
          <button
            type="button"
            className={`free-text__mic free-text__mic-hero ${speech.listening ? 'is-listening' : ''}`}
            aria-pressed={speech.listening}
            aria-label={speech.listening ? MIC_STOP : MIC_START}
            title={speech.listening ? MIC_STOP : MIC_START}
            onClick={speech.onToggle}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
              <path
                d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0M12 17v4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <p className={`free-text__voice-prompt ${speech.listening ? 'is-listening' : ''}`} role="status" aria-live="polite">
            {speech.listening ? MIC_LISTENING : working ? FREE_TEXT_WORKING : MIC_TAP_TO_SPEAK}
          </p>

          {speech.listening && text.trim() && (
            <p className="free-text__voice-live">&ldquo;{text.trim()}&rdquo;</p>
          )}

          <button type="button" className="free-text__mode-toggle" onClick={() => setTypingMode(true)}>
            {TYPE_INSTEAD}
          </button>
        </div>
      ) : (
        <>
          <label className="free-text__label" htmlFor={inputId}>
            {FREE_TEXT_LABEL}
          </label>
          <textarea
            id={inputId}
            className="free-text__input"
            rows={2}
            maxLength={FREE_TEXT_MAX}
            value={text}
            placeholder={FREE_TEXT_PLACEHOLDER}
            aria-describedby={privacyId}
            onChange={(event) => onTextChange(event.target.value)}
            onKeyDown={onKeyDown}
          />

          <div className="free-text__actions">
            <button
              type="button"
              className="mirror-action mirror-action--primary free-text__send"
              onClick={onSubmit}
              disabled={!canSend || speech.listening}
            >
              {working ? FREE_TEXT_WORKING : FREE_TEXT_SEND}
            </button>
            {speech.supported && (
              <button type="button" className="free-text__mode-toggle" onClick={() => setTypingMode(false)}>
                {USE_VOICE}
              </button>
            )}
          </div>
        </>
      )}

      {/* Announced politely whenever the result, the listening state or a problem changes */}
      {statusLine && (
        <div className={`free-text__status ${speech.listening ? 'is-listening' : ''}`} role="status" aria-live="polite">
          {statusLine}
        </div>
      )}

      {result && !working && !speech.listening && result.heard && (
        <p className="free-text__heard">
          <span className="free-text__heard-label">I heard:</span> &ldquo;{result.heard}&rdquo;
        </p>
      )}

      {result && !working && !speech.listening && result.reflection && <p className="free-text__reflection">{result.reflection}</p>}

      {result && !working && !speech.listening && result.clarify && (
        <div className="free-text__clarify">
          <label className="free-text__clarify-question" htmlFor={answerId}>
            {result.clarify}
          </label>
          {onAnswerClarify && (
            <div className="free-text__clarify-row">
              <input
                id={answerId}
                className="free-text__clarify-input"
                type="text"
                maxLength={200}
                value={answer}
                placeholder={CLARIFY_PLACEHOLDER}
                aria-label={CLARIFY_ANSWER_LABEL}
                onChange={(event) => setAnswer(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && answer.trim() && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    onAnswerClarify(answer);
                    setAnswer('');
                  }
                }}
              />
              <button
                type="button"
                className="mirror-action mirror-action--ghost"
                disabled={!answer.trim()}
                onClick={() => {
                  onAnswerClarify(answer);
                  setAnswer('');
                }}
              >
                {CLARIFY_SEND}
              </button>
            </div>
          )}
        </div>
      )}

      <details className="free-text__privacy-toggle">
        <summary>Privacy</summary>
        <p id={privacyId} className="free-text__privacy">
          {FREE_TEXT_PRIVACY}
        </p>
      </details>
    </div>
  );
}
