import type { ScanStep } from '../../hooks/useGuidedScan';
import type { PoseFeedback, TurnPose } from '../vision/alignment';

/**
 * Everything the mirror says out loud during the scan, in one place, keyed by
 * moment. Jade's personality harness maps onto these keys: swap the strings,
 * keep the keys. House style: warm, short, British, no dashes mid sentence.
 *
 * When each is said:
 * - STEP_LINES: the instruction as each step starts.
 * - PRAISE: the moment face tracking sees you got it right.
 * - CORRECTIONS: live, as soon as you're going wrong (rate limited).
 * - RETRY_LINES: after 5 seconds without it, plus SKIP_HINT_LINE the 2nd time.
 */
export const STEP_LINES: Record<ScanStep['id'], string> = {
  straight: "Let's begin. If your hair covers your face, tie it back. Then look straight at me and pop your face inside the oval.",
  left: 'Now turn your head slowly to your left, like your guide.',
  right: 'Now slowly over to your right.',
  up: 'Chin up a touch.',
  down: "Now chin down, like you're reading a good book.",
  still: 'Now hold still for three quick snaps.',
};

/** Said the moment you're in position. Short, so it lands before the next line. */
export const PRAISE = {
  locked: 'Perfect, hold right there.',
  pose: "That's it, hold there.",
} as const;

const OUTSIDE_LINE = 'Keep your face inside the circle as you turn.';
const LOST_LINE = "I've lost you, come back into the frame.";

/** Live coaching while you turn, keyed by what face tracking sees. */
export const CORRECTIONS: Record<TurnPose, Partial<Record<Exclude<PoseFeedback, 'reached'>, string>>> = {
  left: { 'wrong-way': 'Other way, to your left.', partway: 'A little further.', outside: OUTSIDE_LINE, lost: LOST_LINE },
  right: { 'wrong-way': 'Other way, to your right.', partway: 'A little further.', outside: OUTSIDE_LINE, lost: LOST_LINE },
  up: { 'wrong-way': 'Chin up, not down.', partway: 'A touch higher.', outside: OUTSIDE_LINE, lost: LOST_LINE },
  down: { 'wrong-way': 'Chin down, not up.', partway: 'A touch lower.', outside: OUTSIDE_LINE, lost: LOST_LINE },
};

/** Said when a step hasn't been seen for 5 seconds. Honest: it never moves on by itself. */
export const RETRY_LINES: Partial<Record<ScanStep['id'], string>> = {
  straight: "I can't quite see you yet. Face me, and fill the oval.",
  left: "I didn't catch that one. Turn a little further to your left, and hold it.",
  right: 'Not quite yet. Turn a little further to your right, and hold it.',
  up: 'A touch higher with your chin, and hold it there.',
  down: 'Tip your chin down a bit more, and hold it.',
};

export const SKIP_HINT_LINE = 'If that angle is tricky, you can skip it.';

export const DONE_LINE = "All done. Here's you today. Use this, or have another go.";
