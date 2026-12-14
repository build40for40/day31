import { describe, expect, it } from 'vitest';

import { MAX_REFLECT_WORDS, reflectWords } from './reflect';

describe('reflectWords', () => {
  it("turns the person's own words round to you", () => {
    expect(reflectWords('I have small marks on my face I wish I could get rid of, probably sleep and hydration.')).toBe(
      'you have small marks on your face you wish you could get rid of, probably sleep and hydration',
    );
    expect(reflectWords("I'm tired and my skin feels dry")).toBe("you're tired and your skin feels dry");
    expect(reflectWords('I am worried my under eyes look puffy')).toBe('you are worried your under eyes look puffy');
    expect(reflectWords('It bothers me')).toBe('it bothers you');
  });

  it('handles curly apostrophes and leading fillers', () => {
    expect(reflectWords('Um, so I’ve got spots on my chin')).toBe("you've got spots on your chin");
  });

  it('only swaps was and am after I', () => {
    expect(reflectWords('it was dry yesterday and I was stressed')).toBe('it was dry yesterday and you were stressed');
  });

  it('keeps it short and empty stays empty', () => {
    const long = Array.from({ length: 50 }, () => 'dry').join(' ');
    expect(reflectWords(long).split(' ')).toHaveLength(MAX_REFLECT_WORDS);
    expect(reflectWords(long).endsWith('…')).toBe(true);
    expect(reflectWords('   ')).toBe('');
  });
});
