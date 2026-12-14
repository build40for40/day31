import { findPhrase, parsePhrase, tokenise } from './text';

/**
 * Wording that sounds medical rather than cosmetic. When any of it shows up
 * (and is not negated: "no rash" is fine) the person is pointed to a GP or
 * dermatologist and never told a product will fix it. Deliberately a short,
 * readable list; it errs on the side of the careful pointer.
 */
export const MEDICAL_PHRASES: readonly string[] = [
  'eczema', 'psoriasis', 'rosacea', 'dermatitis', 'rash', 'hives', 'shingles', 'ringworm', 'fungal',
  'mole', 'changing mole', 'lump', 'growth', 'skin cancer', 'melanoma',
  'bleeding', 'bleed', 'weeping', 'oozing', 'pus', 'infected', 'infection',
  'swollen', 'swelling', 'spreading', 'painful', 'pain', 'hurts', 'burning', 'blister', 'ulcer', 'sore',
  'cold sore', 'cyst', 'cystic', 'persistent', 'wont heal', 'not healing', 'not heal', 'will not heal',
  'allergic reaction', 'allergy', 'scabbing', 'crusty', 'crusting', 'itching', 'itchy',
];

const SPECS = MEDICAL_PHRASES.map(parsePhrase);

/** The medical sounding phrases in a piece of text, as the person wrote them. Negated ones are skipped. */
export function findMedical(text: string): string[] {
  const tokens = tokenise(text);
  const seen = new Set<string>();
  for (const spec of SPECS) {
    for (const hit of findPhrase(tokens, spec)) {
      if (!hit.negated) seen.add(hit.surface);
    }
  }
  return [...seen];
}
