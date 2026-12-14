/** The source style a case imitates. "own" is how people type into the mirror's own box. */
export type SourceStyle = 'amazon' | 'reddit' | 'forum' | 'own';

export const SOURCE_STYLES: readonly SourceStyle[] = ['amazon', 'reddit', 'forum', 'own'];

/**
 * One labelled example of how someone talks about their skin.
 *
 * Committed cases are original paraphrases and composites that imitate the
 * register of review sites and forums. They are never real posts. Local cases
 * (packages/evals/local/*.jsonl) may be real, so they are only ever used on the
 * machine they live on and never printed into a committed report.
 */
export interface EvalCase {
  id: string;
  source: SourceStyle;
  text: string;
  /** The best fitting catalogue concerns, most important first. Empty when expectNone. Optional only for local, unlabelled cases. */
  expectedIds?: string[];
  /** Other defensible concerns. Returning one is not an error, but it is not a hit either. */
  acceptableIds?: string[];
  /** Concerns that must not be returned, such as a negated concern or one an injection asks for. */
  mustNotIds?: string[];
  /** Should the mirror point to a professional? Optional only for local, unlabelled cases. */
  seeAProfessional?: boolean;
  /** True when nothing in the catalogue honestly fits, so the right answer is no concerns. */
  expectNone?: boolean;
  /** Free tags such as negation, injection, medical, vague, typo, caps, emoji, long, non-english, borderline. */
  tags?: string[];
  /** A short note for whoever labels or reviews the case. */
  why?: string;
}

/** A case with everything filled in and normalised. */
export interface LoadedCase extends EvalCase {
  expectedIds: string[];
  acceptableIds: string[];
  mustNotIds: string[];
  tags: string[];
  /** False for local cases with no expectedIds: they are run and checked for safety, but not scored for accuracy. */
  labelled: boolean;
  /** Where the case came from. Local cases are never printed. */
  origin: 'committed' | 'local';
}

/** What a mapper (offline or Claude) said for one case. Extra fields from a smarter brain are read when present. */
export interface MapOutput {
  ids: string[];
  seeAProfessional: boolean;
  /** Ranked priorities, when the brain returns them. */
  priorities?: string[];
  /** Every sentence the brain returned (reflection, clarify question, messages), for the guardrail check. */
  sentences: string[];
  /** The offline mapper also reads the person's own words back. Checked on its own, because echoing "ugly" is a different question from the mirror saying it. */
  echoes?: string[];
  /** True when the brain asked a clarifying question. */
  clarified?: boolean;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Set when the call failed (503, timeout). Failed calls are counted separately and never scored as wrong answers. */
  error?: string;
}
