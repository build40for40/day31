import { listConcerns, normaliseConcern, type Catalogue, type ConcernId } from '@day31/catalogue';

import { MEDICAL_ONLY_MESSAGE, NO_MATCH_MESSAGE, heardBack, matchedMessage } from './copy';
import { MAX_FREE_TEXT_MATCHES, cleanFreeText, mapFreeText, type FreeTextOutcome } from './freeText';
import { labelFor } from './picker';
import { reflectWords } from './reflect';

/** What the assistant route sends back. Only catalogue ids and one flag, never any text. */
export interface RemoteMapResult {
  ids: string[];
  seeAProfessional: boolean;
  /** The ids ranked by what matters most to the person. */
  priorities?: string[];
  /** One or two kind sentences in the mirror's voice, already through the guardrails on the Worker. */
  reflection?: string;
  /** One gentle follow up question, when the words were too ambiguous to map with confidence. */
  clarify?: string;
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
  /** The ids ranked by what matters most, most important first. Always a permutation of ids. */
  priorities: ConcernId[];
  /** The mirror's kind line about what it heard. Only the assistant writes one. */
  reflection?: string;
  /** A single gentle follow up question. Only the assistant asks one, and only when it is not sure. */
  clarify?: string;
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
  options: { /** True when the text already includes the person's answer to a follow up: do not ask again. */ answered?: boolean } = {},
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

  // The assistant may have something to say even when it matched nothing ("a bit of everything"), so
  // its reflection and question are kept whenever it answered at all.
  // (Not when the offline mapper found things the assistant did not: its line would be about something else.)
  const sameStory = useRemote || ids.length === 0;
  const reflection = sameStory ? remoteResult?.reflection : undefined;
  const clarify = options.answered || !sameStory ? undefined : remoteResult?.clarify;
  const ranked = useRemote ? (remoteResult!.priorities ?? []).map((id) => normaliseConcern(String(id))).filter((id) => ids.includes(id)) : [];
  const priorities = [...new Set([...ranked, ...ids])];

  // When the mirror has its own kind line it replaces the word for word playback, so it is not said twice.
  const spoken = [reflection ?? heardBack(reflectWords(heard)), message, clarify].filter(Boolean).join(' ');

  return {
    outcome,
    ids,
    labels,
    seeAProfessional,
    heard,
    priorities,
    ...(reflection ? { reflection } : {}),
    ...(clarify ? { clarify } : {}),
    source: useRemote ? 'assistant' : 'local',
    message,
    spoken,
  };
}
