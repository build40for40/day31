import type { ScanStep } from '../../hooks/useGuidedScan';

/** What the mirror says out loud at each step. Warm, short, no dashes. */
export const STEP_LINES: Record<ScanStep['id'], string> = {
  straight: "Let's begin. Look straight at me and pop your face inside the oval.",
  left: 'Lovely. Now turn gently to your left, like your guide.',
  right: 'And slowly over to your right.',
  up: 'Chin up a touch.',
  down: "Now chin down, like you're reading a good book.",
  hair: 'Pull your hair back off your face for me.',
  still: 'Perfect. Hold still for three quick snaps.',
};

export const DONE_LINE = "All done. Here's you today. Use this, or have another go.";
