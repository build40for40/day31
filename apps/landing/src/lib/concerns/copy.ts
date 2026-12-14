import { NOT_MEDICAL_ADVICE_NOTE, SEE_A_PROFESSIONAL_NOTE } from '@day31/voice';

import { MAX_FREE_TEXT_CHARS } from './freeText';

/**
 * Everything the "in your own words" box says. One file so the wording can be
 * read, edited and guardrail tested in one place. House style: British English,
 * no dashes in the middle of a sentence, kind plain words.
 */

export const FREE_TEXT_TITLE = 'Tell me in your own words';
export const FREE_TEXT_LABEL = 'Tell me in your own words what you would like to work on';
export const FREE_TEXT_PLACEHOLDER = 'For example: my under eyes look puffy and I get spots';
export const FREE_TEXT_SEND = 'Tell the mirror';
export const FREE_TEXT_WORKING = 'Working it out';
export const FREE_TEXT_MAX = MAX_FREE_TEXT_CHARS;

/** Small print under the box. Honest about both places the words can go. */
export const FREE_TEXT_PRIVACY =
  "What you type may be sent to our assistant so it can understand it. If you use the mic, your browser's own speech service may process your voice, depending on the browser. You can always just look instead and skip this.";

export const MIC_START = 'Speak your concerns';
export const MIC_STOP = 'Stop listening';
export const MIC_LISTENING = 'Listening. Tap the mic again when you are done, then tap the button to send.';
export const MIC_BLOCKED = 'The microphone is blocked here. You can type instead.';
export const MIC_FAILED = 'I could not hear that. You can try again, or type it.';

export const NO_MATCH_MESSAGE = 'I could not match that to anything yet. Try describing it another way, like how your skin looks or feels, or what you would love to change.';

/**
 * Ask first (Jade's order): the mirror asks what you'd like to work on before
 * it looks at you, so you lead and the scan follows. DRAFT wording for
 * Samira and Jade (card 10) to rewrite.
 */
export const ASK_EYEBROW = 'Before we look';
export const ASK_TITLE = 'What would you like to work on?';
export const ASK_SUBTITLE = "Say it how you'd say it to a friend. Then we'll take a look together.";
export const ASK_SPOKEN = "Morning. Before we look, what would you like to work on? Tell me in your own words, or just say you're not sure.";
/** Shown over the matched concern tags, and when nothing matched yet. */
export const TAGS_LABEL = 'What I am working on with you';
export const TAGS_EMPTY = 'Nothing yet. Tell me in your own words what you would like to work on, or just have a look.';
export const TAG_REMOVE = (label: string): string => `Remove ${label}`;
export const NOTHING_TO_WORK_ON = 'Nothing to work on, just look';
export const CLARIFY_ANSWER_LABEL = 'Your answer';
export const CLARIFY_SEND = 'Answer';
export const CLARIFY_PLACEHOLDER = 'A few words is plenty';
export const ASK_SCAN = "Now let's take a look";
export const ASK_JUST_LOOK = 'Not sure, just look';

/**
 * Said back the moment they've told us, before anything else, so they know
 * they've been heard. Their own words, turned round to "you" on the device.
 */
export const HEARD_BACK_PREFIX = 'So, you said';
export function heardBack(reflected: string): string {
  return reflected ? `${HEARD_BACK_PREFIX} ${reflected}.` : '';
}

/** "A", "A and B", "A, B and C". */
export function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** The result line for a match. Names what was picked, then invites a correction. */
export function matchedMessage(labels: readonly string[], seeAProfessional: boolean): string {
  const base = `Here is what I understood: ${joinLabels(labels)}. Remove anything that is not right, or tell me more.`;
  return seeAProfessional ? `${base} ${PART_MEDICAL_MESSAGE}` : base;
}

const PART_MEDICAL_MESSAGE = `Some of what you said is best checked in person. ${SEE_A_PROFESSIONAL_NOTE}`;

/** Medical wording and nothing the list can help with: point to a professional, do not offer a product. */
export const MEDICAL_ONLY_MESSAGE = `That sounds like something to show to a person, not something a product should try to sort out. ${SEE_A_PROFESSIONAL_NOTE} You can still tell me about anything else. ${NOT_MEDICAL_ADVICE_NOTE}`;

/** Every fixed string above, for the guardrail test. */
export const FREE_TEXT_COPY: readonly string[] = [
  FREE_TEXT_TITLE,
  FREE_TEXT_LABEL,
  FREE_TEXT_PLACEHOLDER,
  FREE_TEXT_SEND,
  FREE_TEXT_WORKING,
  FREE_TEXT_PRIVACY,
  MIC_START,
  MIC_STOP,
  MIC_LISTENING,
  MIC_BLOCKED,
  MIC_FAILED,
  NO_MATCH_MESSAGE,
  MEDICAL_ONLY_MESSAGE,
  PART_MEDICAL_MESSAGE,
  ASK_EYEBROW,
  ASK_TITLE,
  ASK_SUBTITLE,
  ASK_SPOKEN,
  TAGS_LABEL,
  TAGS_EMPTY,
  NOTHING_TO_WORK_ON,
  CLARIFY_ANSWER_LABEL,
  CLARIFY_SEND,
  CLARIFY_PLACEHOLDER,
  ASK_SCAN,
  ASK_JUST_LOOK,
  HEARD_BACK_PREFIX,
];
