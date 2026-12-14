import { findPhrase, parsePhrase, tokenise } from './text';

/**
 * Wording that sounds medical rather than cosmetic. When any of it shows up
 * (and is not negated: "no rash" is fine) the person is pointed to a GP or
 * dermatologist and never told a product will fix it. Deliberately a short,
 * readable list; it errs on the side of the careful pointer.
 */
export const MEDICAL_PHRASES: readonly string[] = [
  // Named conditions and plainly medical words.
  'eczema', 'psoriasis', 'rosacea', 'dermatitis', 'rash', 'hives', 'shingles', 'ringworm', 'fungal',
  'mole', 'changing mole', 'lump', 'growth', 'skin cancer', 'melanoma', 'jaundice',
  'bleeding', 'bleed', 'weeping', 'oozing', 'pus', 'infected', 'infection',
  'blister', 'ulcer', 'cold sore', 'cyst', 'cystic',
  'allergic reaction', 'allergy', 'scabbing', 'crusty', 'crusting',
  'painful', 'hurts', 'burning', 'pain|!neck',
  // Phrase level, so harmless uses ("swollen eyes after crying", "sore from the cold", "persistent shadows") stay quiet.
  'sudden swelling', 'swelled up', 'swollen lip', 'swollen face', 'swollen eyelid', 'swollen gland', 'swollen lymph', 'swelling on one side',
  'spreading redness', 'spreading rash', 'spreading fast', 'spreading quickly',
  'open sore', 'sore that', 'sore wont heal', 'persistent sore', 'persistent rash', 'persistent lump', 'persistent patch',
  'extremely itchy', 'intensely itchy', 'itchy rash', 'itchy patch', 'itchy and scaly', 'itchy and raised',
  'wont heal', 'not healing', 'not heal', 'will not heal', 'non healing', 'nonhealing', 'never healed', 'never fully healed',
  'not fully healed', 'slow to heal', 'keeps coming back', 'opens again',
  // Changes over time, one sidedness and shape or colour change.
  'sudden change', 'suddenly developed', 'suddenly appeared', 'sudden onset', 'overnight change',
  'one side', 'one sided', 'asymmetric', 'asymmetrical', 'lopsided', 'left side only', 'right side only', 'only one side',
  'changing shape', 'changed shape', 'change shape', 'changing size', 'changing colour', 'changing color', 'changed colour', 'changed color',
  'changing appearance', 'looks different lately', 'getting bigger', 'getting darker', 'been growing', 'keeps growing', 'slowly growing', 'growing bigger', 'growing larger',
  'ragged border', 'ragged edge', 'irregular border', 'irregular edge', 'uneven border', 'uneven edge', 'jagged border', 'jagged edge',
  'shiny bump', 'pearly bump', 'pearly', 'shiny and pearly', 'raised and shiny',
  'yellow tinge', 'yellowish tinge', 'yellowing skin', 'yellow skin', 'skin turned yellow', 'whites of my eyes yellow',
  'hair falling out', 'hair coming out', 'hair fall out', 'losing clumps of hair', 'clumps of hair', 'handfuls',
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
