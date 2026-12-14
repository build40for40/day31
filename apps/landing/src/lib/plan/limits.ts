import { MINUTES_RANGE, BUDGET_RANGE } from './fit';

/**
 * Limits shared by the model plan route and its client, so the browser never
 * sends something the Worker would refuse.
 */
export const MAX_PLAN_CONCERNS = 12;
export const MAX_LABEL_CHARS = 80;
export const MIN_MINUTES = MINUTES_RANGE.min;
export const MAX_MINUTES = MINUTES_RANGE.max;
export const MIN_BUDGET = BUDGET_RANGE.min;
export const MAX_BUDGET = BUDGET_RANGE.max;
