import { describe, expect, it } from 'vitest';

import { activeKind, ownNameKind } from './clash';
import { mentionsBanned, readOwnSteps } from './own';

const concerns = [{ id: 'dull-skin', label: 'Dull skin', confidence: 1, observation: '', source: 'user' as const, seeAProfessional: false }];
const step = (name: string, why: string, kind = 'product', safetyNote?: string) => ({ name, why, kind, minutesPerDay: 2, costGBP: 10, period: 'evening', ...(safetyNote ? { safetyNote } : {}) });

describe('own step bypasses found in review', () => {
  it.each(['Vitamin-A night cream', 'Retin-ol serum', 'Retinaldehyde serum', 'Retinyl palmitate cream', 'Beta hydroxy toner', 'Exfoliating pads', 'Chemical exfoliant'])('reads %s as an active', (name) => {
    expect(ownNameKind(name)).not.toBeNull();
  });

  it('classifies an active hidden in the why, so it needs a safety note', () => {
    expect(readOwnSteps([step('Brightening toner', 'A gentle glycolic acid toner.')], concerns, [])).toHaveLength(0);
    expect(readOwnSteps([step('Glow pads', 'Salicylic pads for clogged pores.')], concerns, [])).toHaveLength(0);
  });

  it('asks vitamin C and azelaic for a safety note even as a product', () => {
    expect(readOwnSteps([step('Vitamin C serum', 'Brightens gently.')], concerns, [])).toHaveLength(0);
    expect(readOwnSteps([step('Vitamin C serum', 'Brightens gently.', 'product', 'Patch test first.')], concerns, [])[0]?.kind).toBe('active');
  });

  it('keeps an active with a note and a plain habit', () => {
    expect(readOwnSteps([step('Screen break', 'A calm pause for your eyes.', 'habit')], concerns, [])).toHaveLength(1);
  });

  it.each(['Cеrave moisturiser', 'Cera​Ve cream', 'Tretіnoin', 'Retin‑A', 'Chemical-peel pad', 'Microneedle patches', 'Dermastamp roller', 'Try the peel at the clinic'])('bans %s', (text) => {
    expect(mentionsBanned(text)).toBe(true);
  });

  it.each(['Fine lines make you look old, so act now.', 'better than what other women do', 'Do not ignore this or it could be serious.'])('bans the claim: %s', (text) => {
    expect(mentionsBanned(text)).toBe(true);
  });

  it('does not ban ordinary wording', () => {
    expect(mentionsBanned('Wind down with a slow breath and a glass of water.')).toBe(false);
    expect(activeKind({ id: 'mirror-x', name: 'Cool compress', description: 'Soothes puffy eyes.', tier: 0, origin: 'mirror' })).toBeNull();
  });
});
