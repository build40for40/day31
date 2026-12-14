import { useCallback, useMemo, useState } from 'react';
import type { Catalogue, ConcernId } from '@day31/catalogue';

import { createRemoteMapper } from '../lib/concerns/remote';
import { MAX_FREE_TEXT_CHARS } from '../lib/concerns/freeText';
import { understandConcerns, type Understood } from '../lib/concerns/understand';

/** What the plan brain is told about the person's own words. All of it optional. */
export interface PlanIntent {
  /** The person's words (cleaned and capped). Sent to the planner inside the data tags. */
  words: string;
  /** Concern ids ranked by what matters most to them. */
  priorities: ConcernId[];
  /** The mirror's kind line about what it heard, when the assistant wrote one. */
  reflection?: string;
}

export interface UseFreeTextArgs {
  catalogue: Catalogue;
  /** Pre-selects ids in the picker. Never submits a plan. */
  onUnderstood: (ids: ConcernId[], seeAProfessional: boolean, intent?: PlanIntent) => void;
  isAuthenticated: boolean;
  getAccessToken?: () => Promise<string | null>;
}

export interface UseFreeTextResult {
  text: string;
  setText: (text: string) => void;
  working: boolean;
  result: Understood | null;
  /** The tap to send. Understands the text, pre-selects the chips, keeps the text. */
  submit: () => Promise<void>;
  /**
   * The answer to the mirror's follow up question. The answer is added to what they said and the
   * assistant runs again on the lot. The mirror never asks a second question after an answer.
   */
  answerClarify: (answer: string) => Promise<void>;
}

/**
 * State for the "in your own words" box. Signed in people get the assistant
 * first with the offline mapper as the silent fallback; guests only use the
 * offline mapper and make no network call.
 */
export function useFreeText({ catalogue, onUnderstood, isAuthenticated, getAccessToken }: UseFreeTextArgs): UseFreeTextResult {
  const [text, setText] = useState('');
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Understood | null>(null);

  const remote = useMemo(
    () => createRemoteMapper({ isAuthenticated, getAccessToken }),
    [isAuthenticated, getAccessToken],
  );

  const run = useCallback(
    async (input: string, answered: boolean) => {
      setWorking(true);
      try {
        const understood = await understandConcerns(input, catalogue, remote, { answered });
        setResult(understood);
        if (understood.ids.length > 0) {
          onUnderstood(understood.ids, understood.seeAProfessional, {
            words: understood.heard,
            priorities: understood.priorities,
            ...(understood.reflection ? { reflection: understood.reflection } : {}),
          });
        }
      } finally {
        setWorking(false);
      }
    },
    [catalogue, remote, onUnderstood],
  );

  const submit = useCallback(async () => {
    if (!text.trim() || working) return;
    await run(text, false);
  }, [text, working, run]);

  const answerClarify = useCallback(
    async (answer: string) => {
      const extra = answer.replace(/\s+/g, ' ').trim();
      if (!extra || working) return;
      // Keep the most recent words if the two together are too long: the answer matters most.
      const combined = `${text.trim()}. ${extra}`.slice(-MAX_FREE_TEXT_CHARS);
      setText(combined);
      await run(combined, true);
    },
    [text, working, run],
  );

  return { text, setText, working, result, submit, answerClarify };
}
