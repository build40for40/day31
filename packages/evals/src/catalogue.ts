import { listConcerns, type Catalogue } from '@day31/catalogue';
import { activeCatalogue } from '@day31/catalogue/active';

export const catalogue: Catalogue = activeCatalogue;

/** The concern ids the mirror can map to, sorted. */
export const CONCERN_IDS: string[] = listConcerns(activeCatalogue);
