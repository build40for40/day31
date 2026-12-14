import type { Regions } from './regions';
import type { RenderableConcern, StrengthPlan } from './types';

/**
 * Approach B (generative), prompt side. Pure, so it can be unit tested and
 * shared by the Worker. The prompt is built from the SAME strengths the local
 * renderer uses, so a refusal or a cap applies to both paths, and a concern
 * with no strength never appears in the prompt at all.
 */

export interface NormBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export type RegionBoxes = Partial<Record<'forehead' | 'cheeks' | 'underEyes' | 'nasolabial', NormBox>>;

/** Rough boxes, as shares of the image, from the face map. A hint to the model, not a mask. */
export function regionBoxes(regions: Regions): RegionBoxes {
  const out: RegionBoxes = {};
  for (const name of ['forehead', 'cheeks', 'underEyes', 'nasolabial'] as const) {
    const m = regions.masks[name];
    let x0 = regions.width;
    let y0 = regions.height;
    let x1 = 0;
    let y1 = 0;
    for (let y = 0; y < regions.height; y += 1) {
      for (let x = 0; x < regions.width; x += 1) {
        if (m[y * regions.width + x] > 0.3) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 > x0) out[name] = { x0: x0 / regions.width, y0: y0 / regions.height, x1: x1 / regions.width, y1: y1 / regions.height };
  }
  return out;
}

/** "barely", "slightly", "gently": the strength turned into words, so the model has a ceiling. */
export function amountWord(strength: number): string {
  if (strength < 0.35) return 'barely perceptibly';
  if (strength < 0.55) return 'slightly';
  return 'gently, but still subtly';
}

const WHAT: Record<RenderableConcern, (amount: string) => string> = {
  'dry-skin': (a) => `Skin that is a little dry: make it look ${a} more comfortable and hydrated, with a hint of natural sheen on the highest points of the cheeks. Do not add glow overall.`,
  'dull-skin': (a) => `Skin that looks a little tired: make it look ${a} more rested and lively, with the person's own colour. Do not brighten or lighten the skin.`,
  'dark-circles': (a) => `Under eye shadows: ${a} soften them toward the colour of the cheek just below. Do not make the under eyes lighter than the cheek, and leave lashes, eyeliner and eye bags' shape as they are.`,
  'uneven-tone': (a) => `Uneven tone: ${a} reduce blotchy patches toward the person's own overall skin colour. Do not lighten or whiten anything, and keep freckles, moles and beauty marks.`,
  breakouts: (a) => `Redness around breakouts: ${a} reduce the redness only. Keep every bump and all skin texture, and do not remove marks or scars.`,
  'fine-lines': (a) => `Fine lines: ${a} soften only the very finest lines. Keep expression lines, skin texture and age as they are.`,
};

const AREA_FOR: Record<RenderableConcern, keyof RegionBoxes | null> = {
  'dry-skin': 'cheeks',
  'dull-skin': null,
  'dark-circles': 'underEyes',
  'uneven-tone': null,
  breakouts: null,
  'fine-lines': 'forehead',
};

const pct = (n: number) => `${Math.round(n * 100)}%`;
const boxWords = (b: NormBox) => `from ${pct(b.x0)} to ${pct(b.x1)} across and ${pct(b.y0)} to ${pct(b.y1)} down the image`;

/** The rules that never change, whatever the plan. */
export const IDENTITY_RULES = [
  'Keep the exact same person, pose, expression, hair, clothing, background, framing, lighting, camera angle and image size.',
  'Do not change the shape or size of the face, jaw, nose, eyes, lips, brows or ears. Do not move, resize or reshape anything.',
  'Keep the skin tone exactly as it is. Do not lighten, whiten, brighten overall, darken, tan or change the undertone. People of every skin tone must look like themselves.',
  'Keep natural skin texture: pores, freckles, moles, beauty marks and scars all stay. No airbrushing, no plastic or smoothed look, no filter, no makeup, no added glow.',
  'Do not make the person look younger, slimmer, thinner or more conventionally attractive.',
  'Leave everything outside the areas below as close to the original as you can.',
] as const;

export function weeksWords(days: number): string {
  const weeks = Math.max(1, Math.round(days / 7));
  return weeks === 1 ? 'a week' : `${weeks} weeks`;
}

/**
 * Returns null when the plan has nothing a picture may show (so nothing is
 * ever sent). Otherwise the full edit prompt.
 */
export function buildEditPrompt(strengths: StrengthPlan, boxes: RegionBoxes = {}): string | null {
  if (strengths.render.length === 0) return null;
  const lines = strengths.render.map((r) => {
    const area = AREA_FOR[r.concern as RenderableConcern];
    const box = area ? boxes[area] : undefined;
    const where = box ? ` Roughly ${boxWords(box)}.` : '';
    return `- ${WHAT[r.concern as RenderableConcern](amountWord(r.strength))}${where}`;
  });
  return [
    `This is a photo of a real person. Make a very subtle, realistic retouch that illustrates what steady skincare habits might do after about ${weeksWords(strengths.timeframeDays)}. It is a conservative edit, not a makeover. Most people should not be able to say what changed.`,
    '',
    'Hard rules, never break them:',
    ...IDENTITY_RULES.map((r) => `- ${r}`),
    '',
    'Only adjust these things, by these amounts:',
    ...lines,
    '',
    'Return only the edited image.',
  ].join('\n');
}
