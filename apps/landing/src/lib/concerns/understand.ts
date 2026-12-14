import { listConcerns, normaliseConcern, type Catalogue, type ConcernId } from '@day31/catalogue';

import { MEDICAL_ONLY_MESSAGE, NO_MATCH_MESSAGE, heardBack, matchedMessage } from './copy';
import { MAX_FREE_TEXT_MATCHES, cleanFreeText, mapFreeText, type FreeTextOutcome } from './freeText';
import { labelFor } from './picker';
import { reflectWords } from './reflect';

/** What the assistant route sends back. Only catalogue ids and one flag, never any text. */
export interface RemoteMapResult {
  ids: string[];
  seeAProfessional: boolean;
}

/** Asks the assistant. Resolves null on any failure: guest, offline, no key, bad answer. */
export type RemoteMapper = (text: string) => Promise<RemoteMapResult | null>;

export interface Understood {
  outcome: FreeTextOutcome;
  /** Catalogue concern ids to pre-select in the picker. */
  ids: ConcernId[];
  /** The friendly picker labels for those ids. */
  labels: string[];
  /** True when the wording sounded medical: the resulting concerns lead with a pointer to a GP. */
  seeAProfessional: boolean;
  /** The cleaned text, to show back as "I heard". */
  heard: string;
  /** Where the answer came from. The person is never told to care: either way they can untick. */
  source: 'assistant' | 'local';
  /** The sentence to show, and announce, for this result. */
  message: string;
  /** What the mirror says out loud: their own words played back, then the message. */
  spoken: string;
}

/**
 * Free text to picker ids. Tries the assistant first when one is supplied,
 * and silently falls back to the offline mapper when it is missing, fails, or
 * finds nothing. Never throws.
 */
export async function understandConcerns(
  text: string,
  catalogue: Catalogue,
  remote?: RemoteMapper,
): Promise<Understood> {
  const heard = cleanFreeText(text);
  const local = mapFreeText(heard, catalogue);

  let remoteResult: RemoteMapResult | null = null;
  if (remote && heard) {
    try {
      remoteResult = await remote(heard);
    } catch {
      remoteResult = null; // silent fallback to the local mapper
    }
  }

  const known = new Set(listConcerns(catalogue));
  const remoteIds = remoteResult
    ? [...new Set(remoteResult.ids.map((id) => normaliseConcern(String(id))))].filter((id) => known.has(id)).slice(0, MAX_FREE_TEXT_MATCHES)
    : [];
  const useRemote = remoteResult !== null && remoteIds.length > 0;

  const ids = useRemote ? remoteIds : local.matches.map((m) => m.id);
  const seeAProfessional = local.seeAProfessional || (useRemote && remoteResult!.seeAProfessional === true);
  const outcome: FreeTextOutcome = ids.length > 0 ? 'matched' : seeAProfessional ? 'medical-only' : 'no-match';
  const labels = ids.map(labelFor);
  const message =
    outcome === 'matched'
      ? matchedMessage(labels, seeAProfessional)
      : outcome === 'medical-only'
        ? MEDICAL_ONLY_MESSAGE
        : NO_MATCH_MESSAGE;

  const spoken = [heardBack(reflectWords(heard)), message].filter(Boolean).join(' ');

  return { outcome, ids, labels, seeAProfessional, heard, source: useRemote ? 'assistant' : 'local', message, spoken };
}
