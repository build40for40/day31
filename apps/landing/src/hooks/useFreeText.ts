import { useCallback, useMemo, useState } from 'react';
import type { Catalogue, ConcernId } from '@day31/catalogue';

import { createRemoteMapper } from '../lib/concerns/remote';
import { understandConcerns, type Understood } from '../lib/concerns/understand';

export interface UseFreeTextArgs {
  catalogue: Catalogue;
  /** Pre-selects ids in the picker. Never submits a plan. */
  onUnderstood: (ids: ConcernId[], seeAProfessional: boolean) => void;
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

  const submit = useCallback(async () => {
    if (!text.trim() || working) return;
    setWorking(true);
    try {
      const understood = await understandConcerns(text, catalogue, remote);
      setResult(understood);
      if (understood.ids.length > 0) onUnderstood(understood.ids, understood.seeAProfessional);
    } finally {
      setWorking(false);
    }
  }, [text, working, catalogue, remote, onUnderstood]);

  return { text, setText, working, result, submit };
}
