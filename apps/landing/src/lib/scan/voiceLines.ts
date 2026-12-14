import { DEFAULT_VOICE_ID, type VoiceId } from '@day31/voice';
import type { ScanStep } from '../../hooks/useGuidedScan';
import type { PoseFeedback, TurnPose } from '../vision/alignment';

/**
 * Everything the mirror says out loud during the scan, in one place, keyed by
 * moment and by tone of voice (packages/voice). Each voice has its own set:
 * swap the strings, keep the keys. House style: warm, short, British, no
 * dashes mid sentence, and never flaw or fear language.
 *
 * When each is said:
 * - steps: the instruction as each step starts.
 * - praise: the moment face tracking sees you got it right.
 * - corrections: live, as soon as you're going wrong (rate limited).
 * - retries: after 5 seconds without it, plus skipHint the 2nd time.
 */
export interface ScanLines {
  steps: Record<ScanStep['id'], string>;
  /** Said the moment you're in position. Short, so it lands before the next line. */
  praise: { locked: string; pose: string };
  /** Live coaching while you turn, keyed by what face tracking sees. */
  corrections: Record<TurnPose, Partial<Record<Exclude<PoseFeedback, 'reached'>, string>>>;
  /** Said when a step hasn't been seen for 5 seconds. Honest: it never moves on by itself. */
  retries: Partial<Record<ScanStep['id'], string>>;
  skipHint: string;
  done: string;
}

function corrections(
  outside: string,
  lost: string,
  c: Record<TurnPose, { wrong: string; partway: string }>,
): ScanLines['corrections'] {
  const out = {} as ScanLines['corrections'];
  for (const pose of Object.keys(c) as TurnPose[]) {
    out[pose] = { 'wrong-way': c[pose].wrong, partway: c[pose].partway, outside, lost };
  }
  return out;
}

const CORPORATE_BABE: ScanLines = {
  steps: {
    straight: "Let's begin. If your hair covers your face, tie it back. Then look straight at me and pop your face inside the oval.",
    left: 'Now turn your head slowly to your left, like your guide.',
    right: 'Now slowly over to your right.',
    up: 'Chin up a touch.',
    down: "Now chin down, like you're reading a good book.",
    still: 'Now hold still for three quick snaps.',
  },
  praise: { locked: 'Perfect, hold right there.', pose: "That's it, hold there." },
  corrections: corrections('Keep your face inside the circle as you turn.', "I've lost you, come back into the frame.", {
    left: { wrong: 'Other way, to your left.', partway: 'A little further.' },
    right: { wrong: 'Other way, to your right.', partway: 'A little further.' },
    up: { wrong: 'Chin up, not down.', partway: 'A touch higher.' },
    down: { wrong: 'Chin down, not up.', partway: 'A touch lower.' },
  }),
  retries: {
    straight: "I can't quite see you yet. Face me, and fill the oval.",
    left: "I didn't catch that one. Turn a little further to your left, and hold it.",
    right: 'Not quite yet. Turn a little further to your right, and hold it.',
    up: 'A touch higher with your chin, and hold it there.',
    down: 'Tip your chin down a bit more, and hold it.',
  },
  skipHint: 'If that angle is tricky, you can skip it.',
  done: "All done. Here's you today. Use this, or have another go.",
};

/** Camp chat show host energy: gasps, squeals and compliments everything. */
const EXCITED_AND_FLAMBOYANT: ScanLines = {
  steps: {
    straight:
      "Oh hello, gorgeous! Stop it, look at you! If your hair's covering that beautiful face, tie it back, darling. Now look straight at me and pop yourself in the oval.",
    left: 'Ooh, now turn to your left for me, slowly, like a proper movie star.',
    right: 'And now over to the right, darling. Give me the other side, I need to see it!',
    up: "Chin up, sweetheart! Like you've just walked into your own surprise party.",
    down: 'Now chin down a touch, all coy and mysterious. Oh, I love it.',
    still: 'Hold still for three little snaps. Oh, the camera loves you!',
  },
  praise: { locked: "Yaaas darling, work it! Hold it right there.", pose: 'Yaaas, work it! Oh, that angle! Hold it!' },
  corrections: corrections(
    "Stay in the circle, darling, I can't have you wandering off!",
    "Where've you gone? Come back, I was enjoying that!",
    {
      left: { wrong: 'Ooh, other way, darling! Your left!', partway: 'A little bit more, go on, give me drama!' },
      right: { wrong: 'Other way, sweetheart! To your right!', partway: 'Bit further, go on, you know you want to!' },
      up: { wrong: 'Up, darling, up! Chin to the heavens!', partway: 'A touch higher, gorgeous!' },
      down: { wrong: 'Down, darling, not up! All coy now!', partway: 'Just a smidge lower, sweetheart!' },
    },
  ),
  retries: {
    straight: "I can't see you yet, and honestly I'm devastated. Face me and fill that oval!",
    left: "Missed it! Do that again, a bit further to your left, and hold it for me, darling.",
    right: 'Not quite! Bit further to your right, and hold it. I am on the edge of my seat!',
    up: 'Chin a touch higher, gorgeous, and hold it there.',
    down: 'Tip that chin down a bit more, darling, and hold it.',
  },
  skipHint: "If that angle's being awkward, skip it. You look fabulous from every side anyway.",
  done: "Oh, look at you! Do you even need anything done? Flawless. But if you must, here's you today. Use this, or have another go.",
};

/** Borderline Essex big sister: bubbly, cheeky, a bit sassy, all heart. */
const BIG_SISTER: ScanLines = {
  steps: {
    straight:
      "Right babe, let's do this. If your hair's in your face, tie it up, yeah? Then look straight at me and pop your face in the oval.",
    left: 'Okay, turn your head to your left, nice and slow, babe.',
    right: 'Now the other side, over to your right. Literally gorgeous.',
    up: "Chin up, babe, like you've just seen your ex and you're living your best life.",
    down: 'Now chin down a bit, like you\'re checking your phone. Love that.',
    still: "Hold still for three quick snaps. Honestly, you look lush.",
  },
  praise: { locked: "Oh my god, yes babe! Hold it there.", pose: "Shut up, that's perfect! Hold it." },
  corrections: corrections("Stay in the circle, babe, don't go wandering off.", "Where've you gone, babe? Come back in the frame.", {
    left: { wrong: 'Other way, hun! Your left!', partway: 'Bit more, babe.' },
    right: { wrong: 'Other way, babe, to your right!', partway: 'Little bit further, hun.' },
    up: { wrong: 'Up, babe, not down!', partway: 'Bit higher, babe.' },
    down: { wrong: 'Down, babe, not up!', partway: 'Bit lower, hun.' },
  }),
  retries: {
    straight: "I'm not being funny, but I can't see you yet, babe. Face me and fill the oval.",
    left: "Didn't catch that one, hun. Bit further to your left, and hold it.",
    right: 'Not quite, babe. Bit further to your right, and hold it.',
    up: 'Chin up a touch more, babe, and hold it there.',
    down: 'Tip your chin down a bit more, hun, and hold it.',
  },
  skipHint: "If that angle's doing your head in, just skip it, babe. No drama.",
  done: "Done, babe! Honestly, you look amazing. Here's you today. Use this, or have another go.",
};

export const SCAN_LINES: Record<VoiceId, ScanLines> = {
  'corporate-babe': CORPORATE_BABE,
  'excited-and-flamboyant': EXCITED_AND_FLAMBOYANT,
  'big-sister': BIG_SISTER,
};

export function scanLines(voiceId: VoiceId = DEFAULT_VOICE_ID): ScanLines {
  return SCAN_LINES[voiceId] ?? SCAN_LINES[DEFAULT_VOICE_ID];
}

// The default voice's lines, kept under their old names for anything that imports them directly.
export const STEP_LINES = CORPORATE_BABE.steps;
export const PRAISE = CORPORATE_BABE.praise;
export const CORRECTIONS = CORPORATE_BABE.corrections;
export const RETRY_LINES = CORPORATE_BABE.retries;
export const SKIP_HINT_LINE = CORPORATE_BABE.skipHint;
export const DONE_LINE = CORPORATE_BABE.done;
/** Said with the shutter after each photo, before the next instruction. */
export const GOT_IT_LINE = 'Got it.';
