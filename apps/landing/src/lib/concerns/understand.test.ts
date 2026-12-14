import { describe, expect, it, vi } from 'vitest';
import { activeCatalogue } from '@day31/catalogue/active';
import { NOT_MEDICAL_ADVICE_NOTE, checkGuardrails } from '@day31/voice';
import { listConcerns } from '@day31/catalogue';

import { FREE_TEXT_COPY, MEDICAL_ONLY_MESSAGE, NO_MATCH_MESSAGE, matchedMessage } from './copy';
import { EMPTY_PICKS, concernsFromPicks, pickerReducer, planFromPicks, labelFor, withProfessionalPointer } from './picker';
import { createRemoteMapper, parseRemoteResult } from './remote';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ConcernPicker, ConcernTags } from '../../components/ConcernPicker';
import { FreeTextBox } from '../../components/FreeTextBox';
import { understandConcerns } from './understand';

const NOW = new Date('2026-12-14T09:00:00.000Z');

describe('understandConcerns: local mapper only', () => {
  it('pre-selects the matching concerns, with friendly labels and an echo', async () => {
    const result = await understandConcerns('my under eyes look puffy and tired, and I get spots', activeCatalogue);
    expect(result).toMatchObject({ outcome: 'matched', ids: ['dark-circles', 'breakouts'], source: 'local', seeAProfessional: false });
    expect(result.labels).toEqual(result.ids.map(labelFor));
    expect(result.heard).toBe('my under eyes look puffy and tired, and I get spots');
    expect(result.message).toContain('Remove anything that is not right');
    expect(result.priorities).toEqual(result.ids);
    expect(result.reflection).toBeUndefined();
    expect(result.clarify).toBeUndefined();
  });

  it('says so kindly when nothing matched, and keeps what they said', async () => {
    const result = await understandConcerns('my hair is frizzy', activeCatalogue);
    expect(result).toMatchObject({ outcome: 'no-match', ids: [], heard: 'my hair is frizzy' });
    expect(result.message).toBe(NO_MATCH_MESSAGE);
    expect(result.message).toMatch(/another way/);
    expect(result.message).not.toMatch(/list/);
  });

  it('points medical only wording to a professional, with no ids and no product', async () => {
    const result = await understandConcerns('I have eczema on my eyelids', activeCatalogue);
    expect(result).toMatchObject({ outcome: 'medical-only', ids: [], seeAProfessional: true });
    expect(result.message).toMatch(/GP or a dermatologist/);
  });
});

describe('understandConcerns: the assistant and the silent fallback', () => {
  it('uses the assistant when it answers, keeping only real catalogue ids', async () => {
    const remote = vi.fn().mockResolvedValue({ ids: ['dry-skin', 'not-a-concern', 'dry-skin'], seeAProfessional: false });
    const result = await understandConcerns('the skin on my cheeks is parched', activeCatalogue, remote);
    expect(remote).toHaveBeenCalledWith('the skin on my cheeks is parched');
    expect(result).toMatchObject({ ids: ['dry-skin'], source: 'assistant' });
  });

  it.each([
    ['null (guest, 503, offline)', () => Promise.resolve(null)],
    ['a thrown error', () => Promise.reject(new Error('network'))],
    ['an empty answer', () => Promise.resolve({ ids: [], seeAProfessional: false })],
    ['only unknown ids', () => Promise.resolve({ ids: ['nope'], seeAProfessional: false })],
  ])('falls back to the local mapper on %s', async (_name, remote) => {
    const result = await understandConcerns('I get spots', activeCatalogue, remote);
    expect(result).toMatchObject({ ids: ['breakouts'], source: 'local' });
  });

  it('keeps the medical flag from either side', async () => {
    const remote = async () => ({ ids: ['dry-skin'], seeAProfessional: true });
    expect((await understandConcerns('dry skin', activeCatalogue, remote)).seeAProfessional).toBe(true);
    const local = await understandConcerns('dry skin and a rash', activeCatalogue, async () => ({ ids: ['dry-skin'], seeAProfessional: false }));
    expect(local.seeAProfessional).toBe(true);
  });

  it('does not call the assistant for empty text', async () => {
    const remote = vi.fn();
    await understandConcerns('   ', activeCatalogue, remote);
    expect(remote).not.toHaveBeenCalled();
  });
});

describe('the same Concern shape, so plans work unchanged', () => {
  it('adds to the picks without removing any and never submits', () => {
    let state = pickerReducer(EMPTY_PICKS, { type: 'toggle', id: 'dry-skin' });
    state = pickerReducer(state, { type: 'add', ids: ['dry-skin', 'breakouts', 'breakouts'] });
    expect(state).toEqual({ picked: ['dry-skin', 'breakouts'], nothing: false });
    expect(pickerReducer(state, { type: 'add', ids: [] })).toBe(state);
    expect(pickerReducer({ picked: [], nothing: true }, { type: 'add', ids: ['breakouts'] })).toEqual({ picked: ['breakouts'], nothing: false });
  });

  it('gives source user, confidence 1 concerns and a real plan', async () => {
    const result = await understandConcerns('puffy eyes and spots', activeCatalogue);
    const concerns = concernsFromPicks(result.ids);
    expect(concerns.every((c) => c.source === 'user' && c.confidence === 1)).toBe(true);
    const plan = planFromPicks({ picked: result.ids, nothing: false }, { minutesPerDay: 10, budgetGBP: 30 }, activeCatalogue, NOW);
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.leadsWithProfessional).toBe(false);
  });

  it('a medical flag makes the plan lead with the pointer to a GP', () => {
    const [concern] = concernsFromPicks(['dry-skin']);
    const flagged = withProfessionalPointer(concern);
    expect(flagged).toMatchObject({ seeAProfessional: true, source: 'user' });
    expect(checkGuardrails(flagged.observation)).toEqual({ ok: true, violations: [] });
  });
});

describe('the remote mapper client', () => {
  const config = { isAuthenticated: true, getAccessToken: async () => 'token' };

  it('lets guests ask too, with no token, and a refusal quietly resolves null', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ ids: ['fine-lines'], seeAProfessional: false }));
    const guest = createRemoteMapper({ isAuthenticated: false, fetchImpl })!;
    expect(await guest('smoother skin')).toEqual({ ids: ['fine-lines'], seeAProfessional: false });
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBeUndefined();
    const refused = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }));
    expect(await createRemoteMapper({ isAuthenticated: false, fetchImpl: refused })!('smoother skin')).toBeNull();
  });

  it('posts the text with the bearer token and returns the validated answer', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ ids: ['breakouts'], seeAProfessional: false }));
    const mapper = createRemoteMapper({ ...config, fetchImpl })!;
    expect(await mapper('spots')).toEqual({ ids: ['breakouts'], seeAProfessional: false });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/day31/api/concerns/map');
    expect(init.headers.Authorization).toBe('Bearer token');
    expect(JSON.parse(init.body)).toEqual({ text: 'spots' });
  });

  it('resolves null on a 503, a 401, a network error, a bad body or no token', async () => {
    for (const fetchImpl of [
      vi.fn().mockResolvedValue(Response.json({ error: 'ai_not_configured' }, { status: 503 })),
      vi.fn().mockResolvedValue(Response.json({ error: 'Sign in' }, { status: 401 })),
      vi.fn().mockRejectedValue(new TypeError('offline')),
      vi.fn().mockResolvedValue(Response.json({ nothing: true })),
    ]) {
      expect(await createRemoteMapper({ ...config, fetchImpl })!('spots')).toBeNull();
    }
    expect(await createRemoteMapper({ isAuthenticated: true, getAccessToken: async () => null, fetchImpl: vi.fn() })!('spots')).toBeNull();
  });

  it('parseRemoteResult rejects the wrong shape', () => {
    expect(parseRemoteResult({ ids: [1] })).toBeNull();
    expect(parseRemoteResult(null)).toBeNull();
    expect(parseRemoteResult({ ids: ['a'] })).toEqual({ ids: ['a'], seeAProfessional: false });
  });
});

describe('guardrails on everything the box says', () => {
  it('passes every fixed string, with the note the picker always shows beside them', () => {
    for (const line of FREE_TEXT_COPY) {
      expect(checkGuardrails(`${line} ${NOT_MEDICAL_ADVICE_NOTE}`), line).toEqual({ ok: true, violations: [] });
    }
  });

  it('passes the result line for every active catalogue concern, with and without the medical pointer', () => {
    for (const id of listConcerns(activeCatalogue)) {
      for (const medical of [false, true]) {
        const line = matchedMessage([labelFor(id)], medical);
        expect(checkGuardrails(`${line} ${NOT_MEDICAL_ADVICE_NOTE}`), `${id} ${medical}`).toEqual({ ok: true, violations: [] });
      }
    }
  });

  it('has no dashes mid sentence and is honest about both places the words can go', () => {
    for (const line of [...FREE_TEXT_COPY, MEDICAL_ONLY_MESSAGE, NO_MATCH_MESSAGE]) {
      expect(line, line).not.toMatch(/\s[-–—]\s/);
      expect(line, line).not.toMatch(/[–—]/);
    }
    const privacy = FREE_TEXT_COPY.find((line) => line.startsWith('What you type'))!;
    expect(privacy).toMatch(/sent to our assistant/);
    expect(privacy).toMatch(/browser's own speech service/);
    expect(privacy).not.toMatch(/list/);
  });
});

describe('saying it back', () => {
  it("plays the person's own words back before the match", async () => {
    const result = await understandConcerns('I have small marks on my face, probably sleep and hydration', activeCatalogue);
    expect(result.spoken.startsWith('So, you said you have small marks on your face, probably sleep and hydration.')).toBe(true);
    expect(result.spoken.endsWith(result.message)).toBe(true);
  });
});

describe('the assistant: priorities, reflection and a follow up question', () => {
  it('keeps the ranking, the kind line and the question, and speaks the kind line instead of a word for word echo', async () => {
    const remote = vi.fn().mockResolvedValue({
      ids: ['dry-skin', 'uneven-tone'],
      priorities: ['uneven-tone', 'dry-skin', 'made-up'],
      seeAProfessional: false,
      reflection: 'Smoother and softer is a lovely thing to want.',
      clarify: 'Does it feel rough, or is it more about even colour?',
    });
    const result = await understandConcerns('smoother skin', activeCatalogue, remote);
    expect(result.ids).toEqual(['dry-skin', 'uneven-tone']);
    expect(result.priorities).toEqual(['uneven-tone', 'dry-skin']);
    expect(result.reflection).toBe('Smoother and softer is a lovely thing to want.');
    expect(result.clarify).toBe('Does it feel rough, or is it more about even colour?');
    expect(result.spoken).toContain('Smoother and softer');
    expect(result.spoken).not.toContain('So, you said');
    expect(result.spoken).toContain('even colour?');
  });

  it('does not ask a second question once the person has answered one', async () => {
    const remote = vi.fn().mockResolvedValue({ ids: ['dry-skin'], seeAProfessional: false, clarify: 'Anything else?' });
    const result = await understandConcerns('smoother skin. it feels rough', activeCatalogue, remote, { answered: true });
    expect(result.clarify).toBeUndefined();
  });

  it('keeps the question even when nothing matched ("a bit of everything")', async () => {
    const remote = vi.fn().mockResolvedValue({ ids: [], seeAProfessional: false, reflection: 'That is okay.', clarify: 'What did you notice first this morning?' });
    const result = await understandConcerns('a bit of everything', activeCatalogue, remote);
    expect(result).toMatchObject({ outcome: 'no-match', ids: [], reflection: 'That is okay.', clarify: 'What did you notice first this morning?' });
  });

  it('parses the new fields and ignores malformed ones', () => {
    expect(parseRemoteResult({ ids: ['a'], priorities: ['a'], reflection: ' Kind. ', clarify: 'Which?' })).toEqual({
      ids: ['a'],
      seeAProfessional: false,
      priorities: ['a'],
      reflection: 'Kind.',
      clarify: 'Which?',
    });
    expect(parseRemoteResult({ ids: ['a'], priorities: [1], reflection: 5, clarify: 'x'.repeat(500) })).toEqual({ ids: ['a'], seeAProfessional: false });
  });
});

describe('the box shows the reflection and the question', () => {
  const speech = { supported: false, listening: false, problem: null as never, onToggle: () => {} };
  const base = { text: 'smoother skin', onTextChange: () => {}, working: false, onSubmit: () => {}, speech };
  const understood = async (remote: Parameters<typeof understandConcerns>[2]) => understandConcerns('smoother skin', activeCatalogue, remote);

  it('renders the reflection, and the question with an answer box', async () => {
    const result = await understood(async () => ({ ids: ['dry-skin'], seeAProfessional: false, reflection: 'A lovely thing to want.', clarify: 'Rough, or uneven colour?' }));
    const html = renderToStaticMarkup(createElement(FreeTextBox, { ...base, result, onAnswerClarify: () => {} }));
    expect(html).toContain('A lovely thing to want.');
    expect(html).toContain('Rough, or uneven colour?');
    expect(html).toContain('free-text__clarify-input');
    expect(html).toContain('I heard:');
  });

  it('shows neither when the assistant sent neither', async () => {
    const result = await understood(async () => ({ ids: ['dry-skin'], seeAProfessional: false }));
    const html = renderToStaticMarkup(createElement(FreeTextBox, { ...base, result, onAnswerClarify: () => {} }));
    expect(html).not.toContain('free-text__reflection');
    expect(html).not.toContain('free-text__clarify');
  });
});

describe('matched concerns as removable tags, with no list to browse', () => {
  const props = { nothing: false, answered: true, onToggle: () => {}, onToggleNothing: () => {}, onShowPlan: () => {}, onClose: () => {} };

  it('shows only the matched concerns, by catalogue name, each with a remove button', () => {
    const html = renderToStaticMarkup(createElement(ConcernTags, { picked: ['dry-skin', 'dark-circles'], nothing: false, onRemove: () => {} }));
    expect(html).toContain('Dry skin');
    expect(html).toContain('Dark circles');
    expect(html).toContain('aria-label="Remove Dry skin"');
    for (const other of listConcerns(activeCatalogue).filter((id) => !['dry-skin', 'dark-circles'].includes(id))) {
      expect(html).not.toContain(labelFor(other));
    }
  });

  it('says nothing yet and invites other words when nothing matched', () => {
    const html = renderToStaticMarkup(createElement(ConcernTags, { picked: [], nothing: false, onRemove: () => {} }));
    expect(html).toMatch(/Nothing yet/);
    expect(html).not.toContain('Remove');
  });

  it('renders no chip list in the ask first screen or the later view, and keeps the just look path', () => {
    const ask = renderToStaticMarkup(createElement(ConcernPicker, { ...props, picked: ['dry-skin'], ask: { onScan: () => {}, onJustLook: () => {} } }));
    const later = renderToStaticMarkup(createElement(ConcernPicker, { ...props, picked: ['dry-skin'] }));
    for (const html of [ask, later]) {
      expect(html).not.toMatch(/pick from/i);
      expect(html).not.toContain('<details');
      for (const other of listConcerns(activeCatalogue).filter((id) => id !== 'dry-skin')) expect(html).not.toContain(labelFor(other));
    }
    expect(ask).not.toContain('Not sure, just look');
    expect(later).toContain('Nothing to work on, just look');
    expect(later).toContain('Show my plan');
  });

  it('removing a tag updates the picks', () => {
    const picks = pickerReducer(pickerReducer(EMPTY_PICKS, { type: 'add', ids: ['dry-skin', 'dark-circles'] }), { type: 'toggle', id: 'dry-skin' });
    expect(picks.picked).toEqual(['dark-circles']);
  });
});
