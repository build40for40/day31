import { useId, useState, type KeyboardEvent } from 'react';

import {
  CLARIFY_ANSWER_LABEL,
  CLARIFY_PLACEHOLDER,
  CLARIFY_SEND,
  FREE_TEXT_LABEL,
  FREE_TEXT_MAX,
  FREE_TEXT_PLACEHOLDER,
  FREE_TEXT_PRIVACY,
  FREE_TEXT_SEND,
  FREE_TEXT_TITLE,
  FREE_TEXT_WORKING,
  MIC_BLOCKED,
  MIC_FAILED,
  MIC_LISTENING,
  MIC_START,
  MIC_STOP,
} from '../lib/concerns/copy';
import type { Understood } from '../lib/concerns/understand';
import type { SpeechProblem } from '../hooks/useSpeechInput';

export interface FreeTextBoxProps {
  text: string;
  onTextChange: (text: string) => void;
  working: boolean;
  result: Understood | null;
  /** The explicit tap to send. Nothing is ever sent while speaking. */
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
 * "Tell me in your own words": a text box with an optional mic. The result
 * pre-selects chips in the picker below it, so the person sees what was
 * understood and can untick or add more. It never builds a plan by itself.
 */
export function FreeTextBox({ text, onTextChange, working, result, onSubmit, onAnswerClarify, speech }: FreeTextBoxProps) {
  const [answer, setAnswer] = useState('');
  const answerId = useId();
  const inputId = useId();
  const privacyId = useId();
  const canSend = text.trim().length > 0 && !working;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends (Shift+Enter makes a new line), but never while the mic is open.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend && !speech.listening) onSubmit();
    }
  };

  const statusLine = speech.listening
    ? MIC_LISTENING
    : speech.problem === 'blocked'
      ? MIC_BLOCKED
      : speech.problem === 'failed'
        ? MIC_FAILED
        : working
          ? FREE_TEXT_WORKING
          : (result?.message ?? '');

  return (
    <div className="free-text">
      <h3 className="free-text__title">{FREE_TEXT_TITLE}</h3>

      <label className="free-text__label" htmlFor={inputId}>
        {FREE_TEXT_LABEL}
      </label>
      <textarea
        id={inputId}
        className="free-text__input"
        rows={3}
        maxLength={FREE_TEXT_MAX}
        value={text}
        placeholder={FREE_TEXT_PLACEHOLDER}
        aria-describedby={privacyId}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={onKeyDown}
      />

      <div className="free-text__actions">
        {speech.supported && (
          <button
            type="button"
            className={`free-text__mic ${speech.listening ? 'is-listening' : ''}`}
            aria-pressed={speech.listening}
            aria-label={speech.listening ? MIC_STOP : MIC_START}
            title={speech.listening ? MIC_STOP : MIC_START}
            onClick={speech.onToggle}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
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
        )}
        <button
          type="button"
          className="mirror-action mirror-action--primary free-text__send"
          onClick={onSubmit}
          disabled={!canSend || speech.listening}
        >
          {working ? FREE_TEXT_WORKING : FREE_TEXT_SEND}
        </button>
      </div>

      {/* Announced politely whenever the result, the listening state or a problem changes */}
      <div className={`free-text__status ${speech.listening ? 'is-listening' : ''}`} role="status" aria-live="polite">
        {statusLine}
      </div>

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

      <p id={privacyId} className="free-text__privacy">
        {FREE_TEXT_PRIVACY}
      </p>
    </div>
  );
}
