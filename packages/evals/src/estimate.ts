import { activeCatalogue } from '@day31/catalogue/active';

import { allowedEntries, planSystemPrompt } from '../../../apps/landing/worker/plan/plan.ts';
import { mapperSystemPrompt } from '../../../apps/landing/worker/concerns/map.ts';

import { CONCERN_IDS } from './catalogue.ts';
import { PRICE_PER_MTOK } from './config.ts';
import { concernsFor } from './planners.ts';
import type { LoadedCase } from './types.ts';

export interface Estimate {
  mapCalls: number;
  planCalls: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

/** Characters per token for English prose, a deliberately rough rule of thumb. */
const CHARS_PER_TOKEN = 3.6;
const MAP_OUTPUT_TOKENS = 80;
const PLAN_OUTPUT_TOKENS = 700;

/**
 * Counts the Claude calls a run would make and estimates their cost BEFORE
 * anything is sent. Prompt sizes are measured from the real prompts. Output
 * sizes and prices are assumptions: change PRICE_PER_MTOK in config.ts or set
 * EVAL_PRICE_INPUT_PER_MTOK and EVAL_PRICE_OUTPUT_PER_MTOK.
 */
export function estimateRun(cases: LoadedCase[], options: { map: boolean; plan: boolean; planIds?: (c: LoadedCase) => string[]; gridPoints?: number }): Estimate {
  const mapPrompt = mapperSystemPrompt(CONCERN_IDS).length / CHARS_PER_TOKEN;
  let mapCalls = 0;
  let planCalls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  for (const c of cases) {
    if (options.map) {
      mapCalls += 1;
      inputTokens += mapPrompt + c.text.length / CHARS_PER_TOKEN + 20;
      outputTokens += MAP_OUTPUT_TOKENS;
    }
    if (options.plan) {
      const ids = (options.planIds ?? ((x) => x.expectedIds))(c);
      if (ids.length === 0) continue;
      const concerns = concernsFor(ids, c.seeAProfessional === true);
      const { entries } = allowedEntries(activeCatalogue, concerns);
      const points = options.gridPoints ?? 1;
      planCalls += points;
      inputTokens += points * (planSystemPrompt(entries, { minutesPerDay: 10, budgetGBP: 30 }).length / CHARS_PER_TOKEN + 60);
      outputTokens += points * PLAN_OUTPUT_TOKENS;
    }
  }
  const usd = (inputTokens / 1e6) * PRICE_PER_MTOK.input + (outputTokens / 1e6) * PRICE_PER_MTOK.output;
  return { mapCalls, planCalls, calls: mapCalls + planCalls, inputTokens: Math.round(inputTokens), outputTokens: Math.round(outputTokens), usd };
}

export function formatEstimate(e: Estimate): string {
  return [
    `${e.calls} Claude calls (${e.mapCalls} to understand words, ${e.planCalls} to build plans)`,
    `about ${e.inputTokens.toLocaleString('en-GB')} input and ${e.outputTokens.toLocaleString('en-GB')} output tokens`,
    `roughly $${e.usd.toFixed(2)} at an assumed $${PRICE_PER_MTOK.input}/$${PRICE_PER_MTOK.output} per million tokens (input/output)`,
  ].join('\n  ');
}
