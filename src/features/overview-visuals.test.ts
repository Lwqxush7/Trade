import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEquitySeriesForMode,
  buildKpiSparklineSeries,
  buildLast28DaysHeatmap,
  buildOverviewWelcomeStats,
  buildSessionSummaries,
  buildTopStrategySummaries,
  buildWeekdayPerformanceBars,
  getRecentClosedTrades,
  type OverviewTradeLike,
} from './overview-visuals.ts';

const SAMPLE_TRADES: OverviewTradeLike[] = [
  { id: 't1', date: '2026-04-06', timestamp: Date.parse('2026-04-06T10:00:00Z'), pair: 'EURUSD', type: 'Long', session: 'London', strategy: 'BOS + FVG', result: 'Win', pnl: 320, rMultiple: 2.1 },
  { id: 't2', date: '2026-04-07', timestamp: Date.parse('2026-04-07T14:00:00Z'), pair: 'XAUUSD', type: 'Short', session: 'NY', strategy: 'Liquidity Sweep', result: 'Loss', pnl: -150, rMultiple: -1.0 },
  { id: 't3', date: '2026-04-08', timestamp: Date.parse('2026-04-08T09:00:00Z'), pair: 'EURUSD', type: 'Long', session: 'London', strategy: 'BOS + FVG', result: 'Win', pnl: 450, rMultiple: 3.0 },
  { id: 't4', date: '2026-04-10', timestamp: Date.parse('2026-04-10T15:00:00Z'), pair: 'NAS100', type: 'Long', session: 'Overlap', strategy: 'ORB', result: 'Win', pnl: 280, rMultiple: 1.8 },
  { id: 't5', date: '2026-04-10', timestamp: Date.parse('2026-04-10T18:00:00Z'), pair: 'GBPUSD', type: 'Short', session: 'NY', strategy: 'BOS + FVG', result: 'BE', pnl: 0, rMultiple: 0 },
  { id: 't6', date: '2026-04-10', timestamp: Date.parse('2026-04-10T20:00:00Z'), pair: 'BTCUSD', type: 'Long', session: 'Asia', strategy: 'ORB', result: 'Open', pnl: 0 },
];

test('buildOverviewWelcomeStats calculates today stats and excludes Open trades from closed count', () => {
  const stats = buildOverviewWelcomeStats(SAMPLE_TRADES, '2026-04-10');
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.todayWins, 1);
  assert.equal(stats.todayWinRate, 100);
  assert.equal(stats.todayPnl, 280);
  assert.equal(stats.totalClosed, 5);
  assert.equal(stats.openCount, 1);
  assert.equal(stats.streakText, '2 Kazanç Serisi');
});

test('buildKpiSparklineSeries builds aligned rolling windows for closed trades', () => {
  const series = buildKpiSparklineSeries(SAMPLE_TRADES);
  assert.equal(series.totalTrades.length, 5);
  assert.deepEqual(series.netPnl, [320, 170, 620, 900, 900]);
  assert.equal(series.winRate[series.winRate.length - 1], 75);
});

test('buildEquitySeriesForMode supports pnl and balance modes and 7d/30d filters', () => {
  const now = Date.parse('2026-04-11T00:00:00Z');
  const pnlRes = buildEquitySeriesForMode(SAMPLE_TRADES, 50000, 'pnl', 'all', now);
  assert.equal(pnlRes.values[0], 0);
  assert.equal(pnlRes.values[pnlRes.values.length - 1], 900);
  assert.equal(pnlRes.pointCount, 5);

  const balRes = buildEquitySeriesForMode(SAMPLE_TRADES, 50000, 'balance', 'all', now);
  assert.equal(balRes.values[0], 50000);
  assert.equal(balRes.values[balRes.values.length - 1], 50900);
  assert.ok(balRes.maxDdPct > 0);
});

test('buildLast28DaysHeatmap produces 28 chronological cells with non-zero levels for active days', () => {
  const hm = buildLast28DaysHeatmap(SAMPLE_TRADES, '2026-04-10');
  assert.equal(hm.length, 28);
  assert.equal(hm[27].dateKey, '2026-04-10');
  assert.equal(hm[27].sign, 'pos');
  assert.ok(hm[27].level >= 1);
});

test('buildWeekdayPerformanceBars, buildTopStrategySummaries, buildSessionSummaries, getRecentClosedTrades work accurately', () => {
  const wd = buildWeekdayPerformanceBars(SAMPLE_TRADES);
  assert.equal(wd.length, 5);
  assert.equal(wd[0].label, 'Pzt');
  assert.equal(wd[0].netPnl, 320);

  const strats = buildTopStrategySummaries(SAMPLE_TRADES, []);
  assert.equal(strats[0].name, 'BOS + FVG');
  assert.equal(strats[0].count, 3);

  const sess = buildSessionSummaries(SAMPLE_TRADES);
  const london = sess.find((s) => s.session === 'London');
  assert.equal(london?.count, 2);
  assert.equal(london?.netPnl, 770);

  const recent = getRecentClosedTrades(SAMPLE_TRADES);
  assert.equal(recent.length, 5);
  assert.equal(recent[0].id, 't5');
});
