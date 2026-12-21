import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeroScenarioVisuals,
  buildLandingFeatureCards,
  buildLandingWorkflowSteps,
  buildTourVisualMarkup,
} from './landing-visuals.ts';

test('buildHeroScenarioVisuals returns 6 distinct interactive workspace scenarios with SVG charts', () => {
  const scenarios = buildHeroScenarioVisuals();
  assert.deepEqual(Object.keys(scenarios), ['overview', 'journal', 'analytics', 'prop', 'backtest', 'coach']);
  assert.ok(scenarios.overview.extraHtml.includes('<svg'));
  assert.ok(scenarios.journal.extraHtml.includes('lp-feat-mini-table'));
  assert.ok(scenarios.analytics.extraHtml.includes('lp-mini-heatmap-grid'));
  assert.ok(scenarios.prop.extraHtml.includes('<svg'));
  assert.ok(scenarios.backtest.extraHtml.includes('<svg'));
  assert.ok(scenarios.coach.extraHtml.includes('lp-feat-coach-snippet'));
});

test('buildLandingFeatureCards builds 10 varied visual cards without duplicates', () => {
  const cards = buildLandingFeatureCards();
  assert.equal(cards.length, 10);
  const ids = new Set(cards.map((c) => c.id));
  assert.equal(ids.size, 10);
  for (const c of cards) {
    assert.ok(c.visualHtml.trim().length > 20);
  }
});

test('buildLandingWorkflowSteps returns 4 visual steps', () => {
  const steps = buildLandingWorkflowSteps();
  assert.equal(steps.length, 4);
  assert.equal(steps[0].step, '01');
  assert.equal(steps[3].step, '04');
});

test('buildTourVisualMarkup outputs SVG or visual bars per tour id', () => {
  assert.ok(buildTourVisualMarkup('tour-journal').includes('<svg'));
  assert.ok(buildTourVisualMarkup('tour-prop').includes('<svg'));
  assert.ok(buildTourVisualMarkup('tour-reports').includes('lp-mini-bar-row'));
});
