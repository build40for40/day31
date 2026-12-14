import type { ScanStep } from '../../hooks/useGuidedScan';

/** What the mirror says out loud at each step. Warm, short, no dashes. */
export const STEP_LINES: Record<ScanStep['id'], string> = {
  straight: "Let's begin. Look straight at me and pop your face inside the oval.",
  left: 'Now turn your head slowly to your left, like your guide.',
  right: 'Now slowly over to your right.',
  up: 'Chin up a touch.',
  down: "Now chin down, like you're reading a good book.",
  hair: 'Pull your hair back off your face for me.',
  still: 'Perfect. Hold still for three quick snaps.',
};

/** Said only when face tracking actually saw the last turn. */
export const CONFIRMED_PREFIX = 'Got it.';

/**
 * Said when a step hasn't been seen yet. Honest: it says it didn't catch it,
 * and never moves on by itself.
 */
export const RETRY_LINES: Partial<Record<ScanStep['id'], string>> = {
  straight: "I can't quite see you yet. Face me, and fill the oval.",
  left: "I didn't catch that one. Turn a little further to your left, and hold it.",
  right: "Not quite yet. Turn a little further to your right, and hold it.",
  up: 'A touch higher with your chin, and hold it there.',
  down: 'Tip your chin down a bit more, and hold it.',
};

export const SKIP_HINT_LINE = 'If that angle is tricky, you can skip it.';

export const DONE_LINE = "All done. Here's you today. Use this, or have another go.";
