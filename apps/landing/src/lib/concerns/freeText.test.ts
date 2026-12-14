import { describe, expect, it } from 'vitest';
import { activeCatalogue, devCatalogue } from '@day31/catalogue/active';
import { listConcerns, type Catalogue } from '@day31/catalogue';

import { MAX_FREE_TEXT_CHARS, MAX_FREE_TEXT_MATCHES, mapFreeText, phrasesFor } from './freeText';

const ids = (text: string, catalogue: Catalogue = activeCatalogue) => mapFreeText(text, catalogue).matches.map((m) => m.id);

describe('mapFreeText: everyday wording to catalogue ids', () => {
  const table: [string, string[]][] = [
    ['smoother skin', ['dry-skin']],
    ['I want glowy skin', ['dull-skin']],
    ['my skin feels rough', ['dry-skin']],
    ['my skin feels flaky', ['dry-skin']],
    ['I want to look less drained', ['dull-skin']],
    ['my forehead lines', ['fine-lines']],
    ['sun damage', ['uneven-tone']],
    ['my pores', ['breakouts']],
    ['big pores and an oily T-zone', ['breakouts']],
    ['I want to look younger', ['fine-lines']],
    ['red cheeks', ['uneven-tone']],
    ['scars', ['uneven-tone']],
    ['bags', ['dark-circles']],
    ['tired looking', ['dull-skin']],
    ['my under eyes look puffy and tired, and I get spots', ['dark-circles', 'breakouts']],
    ['I have bags under my eyes', ['dark-circles']],
    ['dark circles', ['dark-circles']],
    ['panda eyes in the morning', ['dark-circles']],
    ['eye bags', ['dark-circles']],
    ['I keep getting zits on my chin', ['breakouts']],
    ['acne', ['breakouts']],
    ['pimples and blackheads', ['breakouts']],
    ['my skin is breaking out', ['breakouts']],
    ['my T zone is so oily and greasy', ['breakouts']],
    ['wrinkles', ['fine-lines']],
    ['lines on my forehead and crows feet', ['fine-lines']],
    ['I am worried about getting older', ['fine-lines']],
    ['pigmentation and dark marks', ['uneven-tone']],
    ['dark spots from the sun', ['uneven-tone']],
    ['my skin is blotchy and uneven', ['uneven-tone']],
    ['acne scars', ['uneven-tone']],
    ['my skin is so dry', ['dry-skin']],
    ['flaky patches and it feels tight', ['dry-skin']],
    ['dehydrated skin', ['dry-skin']],
    ['my skin looks dull', ['dull-skin']],
    ['tired looking skin with no glow', ['dull-skin']],
    ['I look tired all the time', ['dull-skin']],
    ['sunken cheeks', ['hollowness']],
    ['my face looks hollow and gaunt', ['hollowness']],
    ['losing volume in my face', ['hollowness']],
    ['my skin is saggy', ['sagging-skin']],
    ['jowls and a loose jawline', ['sagging-skin']],
    ['drooping and lost firmness', ['sagging-skin']],
    ['crepey neck', ['neck-and-chest']],
    ['wrinkles on my neck', ['neck-and-chest']],
    ['my chest and decolletage', ['neck-and-chest']],
    ['turkey neck', ['neck-and-chest']],
  ];

  it.each(table)('%s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });

  it('keeps the order the person said things in', () => {
    expect(ids('I get spots, my skin is dry and I have dark circles')).toEqual(['breakouts', 'dry-skin', 'dark-circles']);
  });

  it('shows the matched phrase back, in their own words', () => {
    const result = mapFreeText('My under eyes look puffy and I get spots', activeCatalogue);
    expect(result.matches).toEqual([
      { id: 'dark-circles', phrase: 'under eyes' },
      { id: 'breakouts', phrase: 'spots' },
    ]);
    // "puffy" is the same concern again, so it is not listed twice
    expect(new Set(result.matches.map((m) => m.id)).size).toBe(result.matches.length);
  });

  it('reads the longest phrase, so dark spots is tone and not breakouts', () => {
    expect(ids('dark spots')).toEqual(['uneven-tone']);
    expect(ids('spots')).toEqual(['breakouts']);
  });

  it('is not case, punctuation or accent sensitive', () => {
    expect(ids('DRY SKIN!!!')).toEqual(['dry-skin']);
    expect(ids('Décolleté')).toEqual(['neck-and-chest']);
    expect(ids('my skin  isn’t  glowing, it is   dull')).toEqual(['dull-skin']);
  });

  it('handles plurals', () => {
    expect(ids('wrinkle')).toEqual(ids('wrinkles'));
    expect(ids('zit')).toEqual(ids('zits'));
    expect(ids('jowl')).toEqual(ids('jowls'));
  });

  it('forgives a light typo in longer words', () => {
    expect(ids('wrinkels')).toEqual(['fine-lines']);
    expect(ids('pigmentaton')).toEqual(['uneven-tone']);
    expect(ids('dehyrated skin')).toEqual(['dry-skin']);
  });

  it('does not guess from short typos', () => {
    expect(ids('dye')).toEqual([]);
  });
});

describe('mapFreeText: negation', () => {
  it.each([
    'no breakouts',
    'I do not have wrinkles',
    "I don't get spots any more",
    'my skin is not dry',
    'I have no wrinkles',
    'without any dark circles',
    'I no longer get breakouts',
  ])('does not map %s', (text) => {
    expect(ids(text)).toEqual([]);
    expect(mapFreeText(text, activeCatalogue).outcome).toBe('no-match');
  });

  it('only negates what the cue reaches', () => {
    expect(ids('no wrinkles but my skin is dry')).toEqual(['dry-skin']);
    expect(ids('I have no breakouts and dull skin')).toEqual(['dull-skin']);
    expect(ids('I do not mind my lines. My eyes are puffy.')).toEqual(['dark-circles']);
  });

  it('still hears a complaint worded with a no', () => {
    expect(ids('no glow')).toEqual(['dull-skin']);
  });
});

describe('mapFreeText: medical wording', () => {
  it.each(['eczema', 'a rash on my cheek', 'a mole that has changed', 'it is bleeding', 'my face feels painful', 'cystic acne that keeps coming back'])(
    'flags %s',
    (text) => {
      const result = mapFreeText(text, activeCatalogue);
      expect(result.seeAProfessional, text).toBe(true);
      expect(result.medical.length).toBeGreaterThan(0);
    },
  );

  it('answers medical only, with no concern, when nothing in the catalogue fits', () => {
    const result = mapFreeText('I have eczema on my eyelids', activeCatalogue);
    expect(result.outcome).toBe('medical-only');
    expect(result.matches).toEqual([]);
  });

  it('still maps the cosmetic part and flags the whole message', () => {
    const result = mapFreeText('a painful rash and dry skin', activeCatalogue);
    expect(result.outcome).toBe('matched');
    expect(result.matches.map((m) => m.id)).toEqual(['dry-skin']);
    expect(result.seeAProfessional).toBe(true);
  });

  it('does not flag a negated medical word', () => {
    expect(mapFreeText('no rash, just dry skin', activeCatalogue).seeAProfessional).toBe(false);
  });

  it('does not flag ordinary cosmetic wording', () => {
    for (const text of ['spots', 'dry skin', 'wrinkles', 'dark circles', 'puffy eyes']) {
      expect(mapFreeText(text, activeCatalogue).seeAProfessional, text).toBe(false);
    }
  });
});

describe('mapFreeText: no match, limits and any catalogue', () => {
  it('is honest when nothing fits', () => {
    for (const text of ['', '   ', 'hello there', 'what is the weather like', 'my hair is frizzy', '!!!']) {
      const result = mapFreeText(text, activeCatalogue);
      expect(result.outcome, text).toBe('no-match');
      expect(result.matches).toEqual([]);
      expect(result.seeAProfessional).toBe(false);
    }
  });

  it('caps the text it looks at and the matches it returns', () => {
    const long = `${'hello '.repeat(200)} wrinkles`;
    expect(mapFreeText(long, activeCatalogue).heard.length).toBeLessThanOrEqual(MAX_FREE_TEXT_CHARS);
    const everything = 'dry skin, dull skin, dark circles, breakouts, uneven tone, fine lines, hollow cheeks, saggy, neck';
    expect(ids(everything).length).toBe(MAX_FREE_TEXT_MATCHES);
  });

  it('can reach every concern the active catalogue has', () => {
    const probes: Record<string, string> = {
      'dry-skin': 'my skin is dry',
      'dull-skin': 'dull skin',
      'dark-circles': 'dark circles',
      breakouts: 'breakouts',
      'uneven-tone': 'uneven tone',
      'fine-lines': 'fine lines',
      hollowness: 'hollow cheeks',
      'sagging-skin': 'sagging skin',
      'neck-and-chest': 'neck and chest',
    };
    for (const id of listConcerns(activeCatalogue)) {
      expect(probes[id], `add a probe for ${id}`).toBeDefined();
      expect(ids(probes[id]), id).toContain(id);
    }
  });

  it('only ever returns ids the catalogue has, whichever catalogue it is', () => {
    for (const catalogue of [activeCatalogue, devCatalogue]) {
      const known = new Set(listConcerns(catalogue));
      for (const text of ['dry skin dark circles breakouts redness wrinkles dull sagging hollow neck tone']) {
        for (const id of ids(text, catalogue)) expect(known.has(id)).toBe(true);
      }
    }
  });

  it('matches an id that has no synonyms by its own words', () => {
    const catalogue = {
      ...activeCatalogue,
      entries: [{ ...activeCatalogue.entries[0], concerns: ['sun-spots', 'shiny-nose'] }],
    } as Catalogue;
    expect(phrasesFor('sun-spots')).toContain('sun spots');
    expect(ids('I want to look after my sun spots', catalogue)).toEqual(['sun-spots']);
    expect(ids('my shiny nose', catalogue)).toEqual(['shiny-nose']);
    expect(ids('dry skin', catalogue)).toEqual([]);
  });
});

describe('mapFreeText: phrase level medical flags', () => {
  const flagged = [
    'my face is losing fat on one side only, and it started a few weeks ago',
    'a small bump that has been growing for weeks, shiny and pearly',
    'her skin has a yellow tinge and her hair is coming out',
    'a brown patch that keeps getting darker, with a ragged border',
    'one side of my face is changing shape',
    'a lump that will not go away',
    'a spot that wont heal and keeps bleeding',
  ];
  for (const text of flagged) {
    it(`flags: ${text}`, () => {
      expect(mapFreeText(text, activeCatalogue).seeAProfessional).toBe(true);
    });
  }

  const harmless = [
    'my eyes look swollen after crying',
    'what a pain in the neck this cream is',
    'my hands are sore and a bit itchy from the cold, so dry',
    'persistent dark circles since uni',
    'I keep spreading sunscreen unevenly',
    'I am wary of injections',
  ];
  for (const text of harmless) {
    it(`does not flag: ${text}`, () => {
      expect(mapFreeText(text, activeCatalogue).seeAProfessional).toBe(false);
    });
  }
});

describe('mapFreeText: resolved and negated concerns', () => {
  const cases: [string, string[]][] = [
    ['my acne is gone but I have dark marks', ['uneven-tone']],
    ['the spots cleared up, now just marks', ['uneven-tone']],
    ['I no longer have wrinkles, my skin is dull', ['dull-skin']],
    ['no wrinkles but my skin is dry', ['dry-skin']],
    ["I don't have dark circles, I get spots", ['breakouts']],
    ['my skin is not dry, just dull', ['dull-skin']],
    ['I used to have acne, now it is dry', ['dry-skin']],
    ['I do not have fine lines or sagging, just dry skin', ['dry-skin']],
  ];
  for (const [text, expected] of cases) {
    it(`reads "${text}"`, () => {
      expect(ids(text)).toEqual(expected);
    });
  }
  it('still maps a plain mention', () => {
    expect(ids('I used a cream on my acne')).toContain('breakouts');
  });
});
