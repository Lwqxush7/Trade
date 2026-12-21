import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEquitySeriesForMode,
  buildOverviewWelcomeStats,
} from './overview-visuals.ts';
import {
  normalizeJournalColumns,
  normalizeJournalViewMode,
  JOURNAL_OPTIONAL_COLUMNS,
} from './journal-tools.ts';
import { evaluateTradeQuality } from './trade-quality.ts';
import { buildHeroScenarioVisuals } from '../landing/landing-visuals.ts';

test('buildEquitySeriesForMode maps tradeIds per point and supports datetime sorting', () => {
  const trades = [
    { id: 't2', datetime: '2026-04-10T15:00', pair: 'XAUUSD', result: 'Win', pnl: 300 },
    { id: 't1', datetime: '2026-04-10T09:00', pair: 'EURUSD', result: 'Loss', pnl: -100 },
  ];
  const res = buildEquitySeriesForMode(trades, 10000, 'pnl', 'all');
  assert.deepEqual(res.tradeIds, [null, 't1', 't2']);
  assert.deepEqual(res.values, [0, -100, 200]);
  assert.ok(res.maxDdPct >= 1);
  assert.equal(res.drawdownsPct.length, res.values.length);
});

test('buildOverviewWelcomeStats computes todayRiskPct and todayBestSetup honestly', () => {
  const trades = [
    { id: '1', datetime: '2026-04-12T10:00', strategy: 'LDN BOS', risk: 1.0, result: 'Win', pnl: 200 },
    { id: '2', datetime: '2026-04-12T14:00', strategy: 'NY Sweep', risk: 0.75, result: 'Win', pnl: 450 },
    { id: '3', datetime: '2026-04-11T14:00', strategy: 'Old Setup', risk: 2.0, result: 'Win', pnl: 900 },
  ];
  const stats = buildOverviewWelcomeStats(trades, '2026-04-12');
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.todayPnl, 650);
  assert.equal(stats.todayRiskPct, 1.75);
  assert.equal(stats.todayBestSetup, 'NY Sweep');

  const emptyDay = buildOverviewWelcomeStats(trades, '2026-04-15');
  assert.equal(emptyDay.todayCount, 0);
  assert.equal(emptyDay.todayRiskPct, 0);
  assert.equal(emptyDay.todayBestSetup, null);
});

test('normalizeJournalColumns includes account, session, and quality and normalizeJournalViewMode sanitizes', () => {
  const keys = JOURNAL_OPTIONAL_COLUMNS.map((c) => c.id);
  assert.ok(keys.includes('account'));
  assert.ok(keys.includes('session'));
  assert.ok(keys.includes('quality'));

  const defaults = normalizeJournalColumns(null);
  assert.equal(defaults.account, true);
  assert.equal(defaults.session, true);
  assert.equal(defaults.quality, true);

  const custom = normalizeJournalColumns({ account: false, quality: false });
  assert.equal(custom.account, false);
  assert.equal(custom.quality, false);
  assert.equal(custom.session, true);

  assert.equal(normalizeJournalViewMode('compact'), 'compact');
  assert.equal(normalizeJournalViewMode('cards'), 'cards');
  assert.equal(normalizeJournalViewMode('invalid'), 'table');
});

test('evaluateTradeQuality returns null score on insufficient data and numeric score when complete', () => {
  const sparse = evaluateTradeQuality({ pair: 'EURUSD', direction: 'Long', result: 'Win', pnl: 100 });
  assert.equal(sparse.scorePct, null);
  assert.equal(sparse.gradeLabel, 'Yetersiz Veri');

  const full = evaluateTradeQuality(
    {
      pair: 'XAUUSD',
      direction: 'Long',
      entryPrice: 2300,
      exitPrice: 2315,
      stopLoss: 2295,
      risk: 1.0,
      result: 'Win',
      pnl: 300,
      notes: 'Clean sweep',
      psychology: 'Sakin ve plan uyumu yüksek',
      ruleChecklist: [{ id: 'r1', label: 'Sweep', checked: true }],
    },
    { resolvedRMultiple: 3.0 }
  );
  assert.equal(typeof full.scorePct, 'number');
  assert.ok((full.scorePct ?? 0) >= 80);
});

test('buildHeroScenarioVisuals covers all 6 core workspaces cleanly', () => {
  const scenarios = buildHeroScenarioVisuals();
  assert.equal(Object.keys(scenarios).length, 6);
  for (const key of ['overview', 'journal', 'analytics', 'prop', 'backtest', 'coach'] as const) {
    assert.ok(scenarios[key].title.length > 0);
    assert.equal(scenarios[key].kpis.length, 3);
    assert.ok(scenarios[key].equityPoints.length >= 5);
  }
});
