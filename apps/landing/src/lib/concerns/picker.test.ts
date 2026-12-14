import { describe, expect, it } from 'vitest';
import { activeCatalogue, devCatalogue } from '@day31/catalogue/active';
import { listConcerns } from '@day31/catalogue';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';
import { NOT_MEDICAL_ADVICE_NOTE, checkGuardrails } from '@day31/voice';

import {
  CONCERN_COPY,
  EMPTY_PICKS,
  GENERIC_LABEL,
  concernFromPick,
  concernsFromPicks,
  hasAnswered,
  labelFor,
  pickerOptions,
  pickerReducer,
  planFromConcerns,
  planFromPicks,
} from './picker';

const NOW = new Date('2026-12-14T09:00:00.000Z');

describe('guardrails on the picker wording', () => {
  const ids = listConcerns(devCatalogue);

  it('has a mapped label for every dev catalogue concern', () => {
    for (const id of ids) expect(CONCERN_COPY[id], id).toBeDefined();
  });

  it('has a kind mapped label for every concern in the active catalogue', () => {
    for (const id of listConcerns(activeCatalogue)) expect(CONCERN_COPY[id], id).toBeDefined();
  });

  // Labels are always shown beside the "not medical advice" note in the picker,
  // so they are checked the way the person sees them.
  it('passes every label (shown with the note) and every observation', () => {
    for (const id of ids) {
      const concern = concernFromPick(id);
      expect(checkGuardrails(`${concern.label}. ${NOT_MEDICAL_ADVICE_NOTE}`), `label ${id}`).toEqual({ ok: true, violations: [] });
      expect(checkGuardrails(concern.observation), `observation ${id}`).toEqual({ ok: true, violations: [] });
    }
  });

  it('is kind: no flaw or shame wording, and no dashes in the picker options', () => {
    for (const option of pickerOptions(activeCatalogue)) {
      expect(option.label).not.toMatch(/flaw|ugly|defect|problem|fix|[-–—]/i);
    }
  });
});

describe('concern shape', () => {
  it('builds user concerns with confidence 1 and no professional flag', () => {
    expect(concernFromPick('dry-skin')).toMatchObject({
      id: 'dry-skin',
      label: 'Skin feels thirsty',
      confidence: 1,
      source: 'user',
      seeAProfessional: false,
    });
  });

  it('normalises ids, drops blanks and de-duplicates, keeping pick order', () => {
    const concerns = concernsFromPicks(['Dry Skin', 'dullness', 'dry_skin', '   ', '']);
    expect(concerns.map((c) => c.id)).toEqual(['dry-skin', 'dullness']);
  });

  it('falls back to a humanised label for unknown ids', () => {
    expect(labelFor('sun-spots')).toBe('Sun spots');
    const concern = concernFromPick('sun-spots');
    expect(checkGuardrails(concern.observation).ok).toBe(true);
    expect(concern.seeAProfessional).toBe(false);
  });

  it('never shows an unknown id that breaks the guardrails', () => {
    expect(labelFor('ugly-skin')).toBe(GENERIC_LABEL);
  });

  it('points an unmapped medical-sounding id to a GP and flags it', () => {
    const concern = concernFromPick('eczema');
    expect(concern.seeAProfessional).toBe(true);
    expect(concern.observation).toMatch(/GP/);
    expect(checkGuardrails(concern.observation).ok).toBe(true);
  });
});

describe('pickerOptions', () => {
  it('lists every catalogue concern once, mapped ones in a friendly order', () => {
    const options = pickerOptions(devCatalogue);
    expect(options.map((o) => o.id).sort()).toEqual(listConcerns(devCatalogue));
    expect(options[0].id).toBe('dry-skin');
  });
});

describe('pickerReducer', () => {
  it('toggles concerns on and off in tap order', () => {
    let state = pickerReducer(EMPTY_PICKS, { type: 'toggle', id: 'dullness' });
    state = pickerReducer(state, { type: 'toggle', id: 'dry-skin' });
    expect(state.picked).toEqual(['dullness', 'dry-skin']);
    state = pickerReducer(state, { type: 'toggle', id: 'dullness' });
    expect(state.picked).toEqual(['dry-skin']);
  });

  it('treats "nothing to work on" as an answer that excludes picks, both ways', () => {
    expect(hasAnswered(EMPTY_PICKS)).toBe(false);
    let state = pickerReducer({ picked: ['dry-skin'], nothing: false }, { type: 'nothing' });
    expect(state).toEqual({ picked: [], nothing: true });
    expect(hasAnswered(state)).toBe(true);
    state = pickerReducer(state, { type: 'toggle', id: 'redness' });
    expect(state).toEqual({ picked: ['redness'], nothing: false });
    state = pickerReducer(pickerReducer(EMPTY_PICKS, { type: 'nothing' }), { type: 'nothing' });
    expect(hasAnswered(state)).toBe(false);
  });
});

describe('planFromPicks', () => {
  it('builds a plan for the picks with the shared constraints', () => {
    const plan = planFromPicks({ picked: ['dry-skin'], nothing: false }, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.concerns.map((c) => c.id)).toEqual(['dry-skin']);
    expect(plan.totalMinutesPerDay).toBeLessThanOrEqual(DEFAULT_CONSTRAINTS.minutesPerDay);
    expect(plan.totalCostGBP).toBeLessThanOrEqual(DEFAULT_CONSTRAINTS.budgetGBP);
  });

  it('gives the builder\'s empty plan for no picks and for "nothing to work on"', () => {
    for (const state of [EMPTY_PICKS, { picked: [], nothing: true }]) {
      const plan = planFromPicks(state, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
      expect(plan.steps).toEqual([]);
      expect(plan.concerns).toEqual([]);
      expect(plan.totalMinutesPerDay).toBe(0);
      expect(plan.totalCostGBP).toBe(0);
      expect(plan.leadsWithProfessional).toBe(false);
    }
  });

  it('reports an unknown id as unknown rather than throwing', () => {
    const plan = planFromPicks({ picked: ['not-in-catalogue'], nothing: false }, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    expect(plan.steps).toEqual([]);
    expect(plan.fit?.unknownConcerns).toEqual(['not-in-catalogue']);
  });

  it('rebuilds with tighter sliders and says what was dropped', () => {
    const picked = { picked: ['dry-skin', 'dullness', 'breakouts'], nothing: false };
    const roomy = planFromPicks(picked, { minutesPerDay: 60, budgetGBP: 500 }, devCatalogue, NOW);
    const tight = planFromPicks(picked, { minutesPerDay: 3, budgetGBP: 0 }, devCatalogue, NOW);
    expect(tight.totalMinutesPerDay).toBeLessThanOrEqual(3);
    expect(tight.steps.length).toBeLessThan(roomy.steps.length);
    expect(tight.fit?.fitsEverything).toBe(false);
  });
});

describe('planFromConcerns', () => {
  it('plans from supplied concerns the same as from picks', () => {
    const a = planFromPicks({ picked: ['dry-skin'], nothing: false }, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    const b = planFromConcerns(concernsFromPicks(['dry-skin']), DEFAULT_CONSTRAINTS, devCatalogue, NOW);
    expect(b).toEqual(a);
  });
});
