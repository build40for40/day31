// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { devCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS, type Plan } from '@day31/journey';

import { planFromPicks } from '../lib/concerns/picker';
import { diffPlans, diffSummary, learnMoreItems } from '../lib/plan/planDiff';
import { PlanPreview } from './PlanPreview';

const NOW = new Date('2026-12-14T09:00:00.000Z');
const noop = () => {};
const base = planFromPicks({ picked: ['dry-skin'], nothing: false }, DEFAULT_CONSTRAINTS, devCatalogue, NOW);
const html = (plan: Plan, extra: Partial<Parameters<typeof PlanPreview>[0]> = {}) =>
  renderToStaticMarkup(<PlanPreview plan={plan} placeholder={false} onEdit={noop} onClose={noop} {...extra} />);

describe('PlanPreview slider feedback', () => {
  it('shows a calm loading line and keeps the plan, dimmed', () => {
    const out = html(base, { refining: true });
    expect(out).toContain('Thinking about your plan...');
    expect(out).toContain('is-refining');
    expect(out).toContain('plan-preview__totals');
    expect(out).not.toContain('Personalised for you');
  });

  it('keeps Personalised for you and the summary when not loading', () => {
    const out = html(base, { personalised: true, summary: 'A gentle start.' });
    expect(out).toContain('Personalised for you');
    expect(out).toContain('A gentle start.');
    expect(out).not.toContain('Thinking about');
  });

  it('says plainly what moved when steps are added or removed', () => {
    const fewer: Plan = { ...base, steps: base.steps.slice(0, 1) };
    const more: Plan = { ...base, constraints: { ...base.constraints, minutesPerDay: base.constraints.minutesPerDay + 5, budgetGBP: base.constraints.budgetGBP + 20 } };
    const lost = diffPlans(base, fewer);
    expect(lost.removed.length).toBe(base.steps.length - 1);
    expect(diffSummary(lost, base, fewer)).toMatch(/wait until you have more time or budget|waits until/);
    const gained = diffPlans(fewer, more);
    expect(diffSummary(gained, fewer, more)).toBe(`${gained.added.length} more ${gained.added.length === 1 ? 'step' : 'steps'} with your extra time and budget`);
    expect(diffSummary(diffPlans(base, base), base, base)).toBeNull();
  });

  it('lists what waited under a quiet disclosure with minutes and cost', () => {
    const dropped = { entryId: 'x', name: 'Night serum', tier: 1 as const, concerns: ['dry-skin'], minutesPerDay: 3, costGBP: 12, reason: 'budget' as const };
    const plan: Plan = { ...base, fit: { ...(base.fit as NonNullable<Plan['fit']>), dropped: [dropped] } };
    const out = html(plan);
    expect(out).toContain('Would fit with more time or money');
    expect(out).toContain('Night serum');
    expect(out).toContain('3 minutes');
    expect(out).toContain('£12');
  });

  it('shows learn more as reading from the catalogue, never as steps', () => {
    const edu = devCatalogue.entries.find((e) => e.educationOnly);
    expect(edu).toBeDefined();
    const plan: Plan = { ...base, learnMore: [edu!.id, 'not-in-catalogue'] };
    expect(learnMoreItems(plan, devCatalogue)).toEqual([{ id: edu!.id, name: edu!.name, description: edu!.description }]);
    const out = html(plan, { catalogue: devCatalogue });
    expect(out).toContain('Learn more');
    expect(out).toContain('Nothing here is on your to do list');
    expect(out).toContain(edu!.name);
  });

  it('labels a tier 3 step as see a professional, with no checkbox', () => {
    const step = { ...base.steps[0]!, tier: 3 as const };
    const out = html({ ...base, steps: [step, ...base.steps.slice(1)] });
    expect(out).toContain('See a professional');
    expect(out).not.toContain('type="checkbox"');
  });
});
