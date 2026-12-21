import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RevisionCache,
  paginateItems,
  buildTradeSearchBlob,
  buildUniversalSearchIndex,
  queryUniversalSearch,
} from './perf-engine.ts';
import { perfMonitor } from './perf-monitor.ts';
import {
  computeGroupMetrics,
  listComparisonOptions,
  computeComparisonReport,
  computeBehavioralPatternReport,
} from './comparison-center.ts';
import { auditJournalDataQuality, repairPartialExitTotals } from './data-quality.ts';
import {
  computePropFirmReport,
  computeBacktestSummaryReport,
  computeWeeklyMonthlyReport,
} from './reports-center.ts';
import {
  BUILT_IN_OVERVIEW_PRESETS,
  DEFAULT_DASHBOARD_WIDGETS,
  normalizeFavoriteKpis,
  normalizeSavedOverviewPresets,
} from './overview-layout.ts';
import { evaluateTradeQuality } from './trade-quality.ts';

function makeSyntheticTrades(count: number): Array<Record<string, unknown>> {
  const pairs = ['EURUSD', 'XAUUSD', 'NAS100', 'GBPUSD', 'BTCUSD'];
  const sessions = ['Asia', 'London', 'Overlap', 'New York'];
  const strategies = ['ICT Silver Bullet', 'London Breakout', 'Sweep & Reversal'];
  const out: Array<Record<string, unknown>> = [];

  for (let i = 0; i < count; i++) {
    const isWin = i % 3 !== 0;
    const pnl = isWin ? 180 + (i % 5) * 20 : -(100 + (i % 4) * 15);
    const day = String((i % 28) + 1).padStart(2, '0');
    const hour = String(8 + (i % 10)).padStart(2, '0');
    out.push({
      id: `syn_${i}`,
      accountId: i % 2 === 0 ? 'acc_1' : 'acc_2',
      pair: pairs[i % pairs.length],
      direction: i % 2 === 0 ? 'Long' : 'Short',
      session: sessions[i % sessions.length],
      strategy: strategies[i % strategies.length],
      datetime: `2026-04-${day}T${hour}:15`,
      durationMinutes: 15 + (i % 6) * 25,
      riskPct: i % 4 === 0 ? 1.8 : 1.0,
      entryPrice: 1.1,
      stopLoss: i % 2 === 0 ? 1.098 : 1.102,
      takeProfit: i % 2 === 0 ? 1.106 : 1.094,
      exitPrice: isWin ? (i % 2 === 0 ? 1.104 : 1.096) : (i % 2 === 0 ? 1.098 : 1.102),
      pnl,
      result: isWin ? 'Win' : 'Loss',
      rMultiple: isWin ? 1.8 : -1.0,
      disciplineScore: isWin ? 88 : 62,
      tags: isWin ? ['Plan Uyumu'] : ['FOMO'],
      notes: `Örnek işlem notu #${i}`,
      imgId: i % 10 === 0 ? `img_${i}` : undefined,
      screenshotName: i % 10 === 0 ? `chart_${pairs[i % pairs.length]}_${i}.png` : undefined,
    });
  }
  return out;
}

test('RevisionCache tracks hits, misses, LRU eviction, and invalidation cleanly', () => {
  perfMonitor.reset();
  const cache = new RevisionCache<number>(4);
  let computeCount = 0;
  const getVal = (k: string, rev: string) =>
    cache.getOrCompute(k, rev, () => {
      computeCount += 1;
      return computeCount * 10;
    });

  assert.equal(getVal('a', 'r1'), 10);
  assert.equal(getVal('a', 'r1'), 10); // cache hit
  assert.equal(getVal('a', 'r2'), 20); // rev changed -> miss
  assert.equal(computeCount, 2);

  // Eviction test (capacity 4)
  getVal('b', 'r1');
  getVal('c', 'r1');
  getVal('d', 'r1');
  getVal('e', 'r1'); // should evict oldest ('a')
  getVal('a', 'r2'); // miss because evicted
  assert.equal(computeCount, 7);

  cache.invalidate('b');
  getVal('b', 'r1');
  assert.equal(computeCount, 8);

  const snap = perfMonitor.getSnapshot();
  assert.equal(snap.cache.hits, 1);
  assert.equal(snap.cache.misses, 8);
});

test('paginateItems slices 10,000 items accurately and clamps out-of-range pages', () => {
  const list = Array.from({ length: 10_000 }, (_, i) => i);
  const p1 = paginateItems(list, 1, 100);
  assert.equal(p1.page, 1);
  assert.equal(p1.totalPages, 100);
  assert.equal(p1.startIndex, 0);
  assert.equal(p1.endIndex, 100);
  assert.equal(p1.items[0], 0);
  assert.equal(p1.items[99], 99);

  const clampedHigh = paginateItems(list, 999, 100);
  assert.equal(clampedHigh.page, 100);
  assert.equal(clampedHigh.items.length, 100);
  assert.equal(clampedHigh.items[99], 9999);

  const clampedLow = paginateItems([], -2, 50);
  assert.equal(clampedLow.page, 1);
  assert.equal(clampedLow.totalPages, 1);
  assert.equal(clampedLow.items.length, 0);
});

test('Universal Search indexes all 10,000 trades + screenshots + accounts + strategies without truncation', () => {
  const trades = makeSyntheticTrades(10_000);
  const backtests = makeSyntheticTrades(250).map((t, idx) => ({ ...t, id: `bt_${idx}` }));
  const index = buildUniversalSearchIndex({
    trades,
    backtestTrades: backtests,
    accounts: [{ id: 'acc_1', name: 'FTMO 100K', firm: 'FTMO', stage: 'Phase 1' }],
    strategies: [{ id: 's1', name: 'ICT Silver Bullet', rules: ['Sweep', 'FVG'] }],
  });

  // Ensure last trade (syn_9999) is searchable and not truncated at 60/30
  const blob9999 = buildTradeSearchBlob(trades[9999]);
  assert.ok(blob9999.includes('örnek işlem notu #9999'));

  const resLast = queryUniversalSearch(index, '#9999', 10);
  assert.equal(resLast.length, 1);
  assert.equal(resLast[0].refId, 'syn_9999');

  const resAcc = queryUniversalSearch(index, 'ftmo phase', 10);
  assert.ok(resAcc.some((x) => x.kind === 'account' && x.refId === 'acc_1'));

  const resImg = queryUniversalSearch(index, 'chart_eurusd_0', 10);
  assert.ok(resImg.some((x) => x.kind === 'screenshot'));
});

test('perfMonitor maintains zero-PII snapshot and resets counters', () => {
  perfMonitor.reset();
  perfMonitor.recordRouteSwitch('analytics', 42.5);
  perfMonitor.recordAnalyticsCalc(18.2, '1000 trades');
  perfMonitor.recordChartInit(12.4, 'overview');
  perfMonitor.recordCsvParse(33.1, 5000);
  perfMonitor.recordFirebaseOp('batch', 3, 25);

  const snap = perfMonitor.getSnapshot();
  assert.equal(snap.routeSwitches.analytics.lastMs, 42.5);
  assert.equal(snap.analyticsCalc.lastMs, 18.2);
  assert.equal(snap.chartInit.lastMs, 12.4);
  assert.equal(snap.csvParse.lastRows, 5000);
  assert.equal(snap.firebaseOps.batchedWrites, 3);
  assert.equal(JSON.stringify(snap).includes('notu'), false);

  perfMonitor.reset();
  assert.equal(perfMonitor.getSnapshot().firebaseOps.batchedWrites, 0);
});

test('comparison-center computes group deltas, low-sample warning, and behavioral patterns accurately', () => {
  const nowRef = new Date('2026-04-20T12:00:00Z');
  const trades = [
    {
      id: 'c1',
      pair: 'EURUSD',
      direction: 'Long',
      session: 'London',
      strategy: 'Breakout',
      datetime: '2026-04-18T09:00',
      durationMinutes: 30,
      riskPct: 1.0,
      pnl: 300,
      result: 'Win',
      rMultiple: 3.0,
      disciplineScore: 90,
    },
    {
      id: 'c2',
      pair: 'EURUSD',
      direction: 'Long',
      session: 'London',
      strategy: 'Breakout',
      datetime: '2026-04-19T09:30',
      durationMinutes: 45,
      riskPct: 1.0,
      pnl: 200,
      result: 'Win',
      rMultiple: 2.0,
      disciplineScore: 85,
    },
    {
      id: 'c3',
      pair: 'XAUUSD',
      direction: 'Short',
      session: 'New York',
      strategy: 'Scalp',
      datetime: '2026-04-10T14:00',
      durationMinutes: 150,
      riskPct: 2.5,
      pnl: -150,
      result: 'Loss',
      rMultiple: -1.5,
      disciplineScore: 50,
    },
    {
      id: 'c4',
      pair: 'XAUUSD',
      direction: 'Short',
      session: 'New York',
      strategy: 'Scalp',
      datetime: '2026-04-11T15:00',
      durationMinutes: 180,
      riskPct: 2.5,
      pnl: -100,
      result: 'Loss',
      rMultiple: -1.0,
      disciplineScore: 45,
    },
    {
      id: 'c5',
      pair: 'EURUSD',
      direction: 'Long',
      session: 'London',
      strategy: 'Breakout',
      datetime: '2026-04-12T10:00',
      durationMinutes: 20,
      riskPct: 1.0,
      pnl: 120,
      result: 'Win',
      rMultiple: 1.2,
      disciplineScore: 80,
    },
  ];

  const resolveR = (t: Record<string, unknown>) =>
    typeof t.rMultiple === 'number' ? t.rMultiple : null;

  const opts = listComparisonOptions('strategy', { trades, backtestTrades: [] });
  assert.ok(opts.some((o) => o.id === 'Breakout'));
  assert.ok(opts.some((o) => o.id === 'Scalp'));

  const cmp = computeComparisonReport({
    mode: 'strategy',
    optionAId: 'Breakout',
    optionBId: 'Scalp',
    trades,
    backtestTrades: [],
    resolveR,
    nowDate: nowRef,
  });

  assert.equal(cmp.sideA.tradeCount, 3);
  assert.equal(cmp.sideA.lowSampleWarning, true);
  assert.equal(cmp.sideA.netPnl, 620);
  assert.equal(cmp.sideB.netPnl, -250);
  assert.equal(cmp.delta.netPnlDiff, 870);
  assert.equal(cmp.delta.winRateDiff, 100);

  const periodCmp = computeComparisonReport({
    mode: 'period',
    optionAId: '7d_cur',
    optionBId: '7d_prev',
    trades,
    backtestTrades: [],
    resolveR,
    nowDate: nowRef,
  });
  assert.equal(periodCmp.sideA.netPnl, 500);
  assert.equal(periodCmp.sideB.netPnl, -130);

  const beh = computeBehavioralPatternReport(trades, resolveR);
  assert.equal(beh.sufficientSample, true);
  assert.equal(beh.sampleWarning, null);
  assert.equal(beh.bestCombo?.comboLabel, 'EURUSD · London · Long');
  assert.equal(beh.worstCombo?.comboLabel, 'XAUUSD · New York · Short');
  assert.ok(beh.durationCorrelation !== null && beh.durationCorrelation < -0.5);
  assert.equal(beh.postConsecutiveLossImpact.occurrences, 1);
  assert.equal(beh.postConsecutiveLossImpact.winRateAfterStreak, 100);

  const gmEmpty = computeGroupMetrics('Boş', [], resolveR);
  assert.equal(gmEmpty.tradeCount, 0);
  assert.equal(gmEmpty.lowSampleWarning, false);
});

test('data-quality detects partial_exit_mismatch and repairs partial exit totals cleanly', () => {
  const trades: Array<Record<string, unknown>> = [
    {
      id: 'pe1',
      accountId: 'acc_1',
      pair: 'EURUSD',
      direction: 'Long',
      datetime: '2026-04-01T10:00',
      entryPrice: 1.1,
      exitPrice: 1.105,
      stopLoss: 1.098,
      strategy: 'Breakout',
      pnl: 300,
      result: 'Win',
      partialExits: [
        { pct: 50, pnl: 100 },
        { pct: 50, pnl: 120 },
      ],
    },
    {
      id: 'pe2',
      accountId: 'acc_1',
      pair: 'XAUUSD',
      direction: 'Long',
      datetime: '2026-04-02T10:00',
      entryPrice: 2300,
      exitPrice: 2320,
      stopLoss: 2290,
      strategy: 'Breakout',
      pnl: 200,
      result: 'Win',
      partialExits: [
        { pct: 70, pnl: 100 },
        { pct: 60, pnl: 100 }, // > 100%
      ],
    },
  ];

  const audit = auditJournalDataQuality({
    trades,
    accounts: [{ id: 'acc_1', name: 'Ana Hesap' }],
    strategies: [{ name: 'Breakout' }],
  });
  assert.equal(audit.partialExitMismatchCount, 2);

  const repaired = repairPartialExitTotals(trades, '2026-04-10T00:00:00Z');
  assert.deepEqual(repaired, ['pe1']);
  assert.equal(trades[0].pnl, 220);
  assert.equal(trades[0].updatedAt, '2026-04-10T00:00:00Z');
});

test('reports-center computes Prop Firm, Backtest, and Weekly/Monthly summaries', () => {
  const resolveR = (t: any) => (typeof t.rMultiple === 'number' ? t.rMultiple : null);
  const trades = [
    { id: 't1', accountId: 'a1', pair: 'EURUSD', datetime: '2026-04-02T10:00', pnl: 250, result: 'Win', rMultiple: 2.5 },
    { id: 't2', accountId: 'a2', pair: 'XAUUSD', datetime: '2026-04-16T11:00', pnl: -100, result: 'Loss', rMultiple: -1.0 },
  ];
  const accounts = [
    { id: 'a1', name: 'FTMO 100K', stage: 'Funded' },
    { id: 'a2', name: 'Apex 50K', stage: 'Phase 1' },
  ];

  const propRep = computePropFirmReport(trades, accounts, resolveR);
  assert.equal(propRep.rows.length, 2);
  assert.equal(propRep.rows[0].label, 'FTMO 100K');
  assert.equal(propRep.rows[0].extra, 'Funded');

  const btRep = computeBacktestSummaryReport(
    [{ id: 'b1', pair: 'NAS100', strategy: 'SB', pnl: 400, result: 'Win', rMultiple: 2 }],
    resolveR
  );
  assert.equal(btRep.totalClosed, 1);
  assert.equal(btRep.rows[0].label, 'SB · NAS100');

  const wmRep = computeWeeklyMonthlyReport(trades, resolveR);
  assert.equal(wmRep.rows.length, 2);
  assert.equal(wmRep.rows[0].label, '2026-04 · 1. Hafta');
  assert.equal(wmRep.rows[1].label, '2026-04 · 3. Hafta');
});

test('overview-layout normalizes favorite KPIs and custom layout presets safely', () => {
  assert.ok(BUILT_IN_OVERVIEW_PRESETS.length >= 2);
  assert.deepEqual(normalizeFavoriteKpis(['winRate', 'invalid_id', 'winRate', 'maxDd']), [
    'winRate',
    'maxDd',
  ]);
  assert.deepEqual(normalizeFavoriteKpis([]), ['netPnl', 'winRate', 'profitFactor', 'avgR']);

  const presets = normalizeSavedOverviewPresets([
    { id: 'p1', name: 'Benim Görünümüm', layout: [{ id: 'kpis', visible: true }], favoriteKpis: ['avgR'] },
    { id: 'p1', name: 'Mükerrer ID' },
    { id: '', name: 'Geçersiz' },
  ]);
  assert.equal(presets.length, 1);
  assert.equal(presets[0].id, 'p1');
  assert.deepEqual(presets[0].favoriteKpis, ['avgR']);
  assert.equal(presets[0].layout.length, DEFAULT_DASHBOARD_WIDGETS.length);
});

test('evaluateTradeQuality preserves criterion weights cleanly for filled trades', () => {
  const rep = evaluateTradeQuality({
    pair: 'XAUUSD',
    direction: 'Long',
    entryPrice: 2300,
    stopLoss: 2290,
    takeProfit: 2320,
    riskPct: 1.0,
    ruleChecklist: [{ id: '1', label: 'Trend', checked: true }],
    tags: ['Plan Uyumu'],
  });
  assert.equal(rep.scorePct, 100);
  assert.equal(rep.evaluatedCount, 5);
});
