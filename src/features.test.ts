import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createDefaultAccounts,
  evaluatePropAccountStatus,
  normalizeAccountProfile,
} from './prop-accounts.ts';
import {
  buildWeekdayHourHeatmap,
  computeAdvancedRiskMetrics,
  computeBacktestVsLiveComparison,
  computeCostOfMistakesAndTilt,
  computeDisciplineScoreFromChecklist,
  computePlaybookDisciplineStats,
  computeTagAttributionStats,
  computeTradeFeesAndPartialNet,
  computeWhatIfRrSimulation,
  extractHeatmapWeekKey,
  extractStrategyChecklistRules,
  filterTradesByCriteria,
  getAvailableHeatmapWeeks,
} from './analytics-pro.ts';
import {
  computeTradeDuplicateFingerprint,
  parseBrokerTradesCsv,
  parseTradingViewWebhookJson,
} from './broker-csv-import.ts';
import {
  calcFairValueGaps,
  calcMarketStructure,
  calcSessionVolumeProfile,
} from './chart-indicators-ext.ts';
import {
  calculatePositionSize,
  cascadeStrategyRename,
  computeDrawdownSeries,
  computePlanDisciplineScore,
  computeRDistributionBuckets,
  computeSessionPerformanceStats,
  computeWeeklyCalendarSummaries,
  extractBacktestCalendarDateKey,
  getNormalizedSignedPnl,
  getPresetContractSize,
  normalizeDailyPlan,
  reassignDeletedAccountTrades,
  shouldEngageVerticalPan,
} from './journal-extras.ts';
import {
  buildDefaultNewsEvents,
  buildMonteCarloVerdict,
  clampMtfVisibleTimeRange,
  completeExtractedTradeFields,
  DEFAULT_NEWS_EVENTS,
  deriveSessionFromHHMM,
  evaluatePairCorrelationRisk,
  evaluatePreTradeGuard,
  extractPairCurrencies,
  filterAndSortNewsEventsForClock,
  findMtfSyncCandleTime,
  findNearbyNewsEvents,
  formatNewsRelativeToClock,
  getMtfPaneCount,
  getNewsProximityWarning,
  normalizeMtfLayout,
  normalizeNewsEvent,
  parseEconomicCalendarFile,
  runMonteCarloSimulation,
} from './pro-tools.ts';

test('prop-accounts evaluates trailing HWM drawdown, daily loss breach, and consistency score', () => {
  const acc = normalizeAccountProfile({
    id: 'acc_ftmo',
    name: 'FTMO 100K',
    firm: 'FTMO',
    type: 'Challenge',
    startingBalance: 100000,
    dailyMaxLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'trailing',
    profitTargetPct: 10,
    consistencyThresholdPct: 40,
  });

  const trades = [
    { id: 't1', accountId: 'acc_ftmo', datetime: '2026-11-10T10:00', result: 'Win', pnl: 6000 },
    { id: 't2', accountId: 'acc_ftmo', datetime: '2026-11-11T10:00', result: 'Win', pnl: 1000 },
    { id: 't3', accountId: 'acc_ftmo', datetime: '2026-11-12T10:00', result: 'Loss', pnl: -5200 },
  ];

  const evalRes = evaluatePropAccountStatus(acc, trades, '2026-11-12');
  assert.equal(evalRes.currentBalance, 101800);
  assert.equal(evalRes.highWaterMark, 107000);
  assert.equal(evalRes.drawdownUsed, 5200);
  assert.equal(evalRes.dailyLossUsed, 5200);
  assert.equal(evalRes.dailyStatus, 'breach');
  assert.equal(evalRes.overallStatus, 'breach');
  assert.equal(evalRes.bestDayDate, '2026-11-10');
  assert.equal(evalRes.bestDayPnl, 6000);
});

test('prop-accounts evaluates static drawdown and profit target completion', () => {
  const acc = createDefaultAccounts(50000)[0];
  acc.drawdownMode = 'static';
  acc.profitTargetPct = 8;

  const trades = [
    { id: 'a1', datetime: '2026-11-09T09:00', result: 'Win', pnl: 1500 },
    { id: 'a2', datetime: '2026-11-10T09:00', result: 'Win', pnl: 1400 },
    { id: 'a3', datetime: '2026-11-11T09:00', result: 'Win', pnl: 1400 },
  ];

  const evalRes = evaluatePropAccountStatus(acc, trades, '2026-11-12');
  assert.equal(evalRes.currentBalance, 54300);
  assert.equal(evalRes.profitTargetAmount, 4000);
  assert.equal(evalRes.profitTargetPassed, true);
  assert.equal(evalRes.drawdownFloor, 45000);
  assert.equal(evalRes.consistencyStatus, 'ok');
  assert.equal(evalRes.overallStatus, 'ok');
});

test('analytics-pro calculates fees, partial exits, filters, heatmap, and tag stats', () => {
  const netInfo = computeTradeFeesAndPartialNet({
    grossPnl: 0,
    commission: 12,
    swap: -3,
    partialExits: [
      { price: 1.1, pct: 50, pnl: 200 },
      { price: 1.105, pct: 50, pnl: 300 },
    ],
    balance: 10000,
    riskPct: 1,
  });
  assert.equal(netInfo.partialPnlSum, 500);
  assert.equal(netInfo.netPnl, 485);
  assert.equal(netInfo.netR, 4.85);

  const sample = [
    { id: '1', pair: 'XAUUSD', strategy: 'Silver Bullet', datetime: '2026-11-09T14:00', result: 'Win', pnl: 400, tags: ['HTF Teyitli', 'Kurallara Tam Uyum'] }, // Mon 14:00
    { id: '2', pair: 'EURUSD', strategy: 'Breaker', datetime: '2026-11-10T10:00', result: 'Loss', pnl: -150, tags: ['FOMO'] }, // Tue 10:00
    { id: '3', pair: 'XAUUSD', strategy: 'Silver Bullet', datetime: '2026-11-09T14:30', result: 'Win', pnl: 250, tags: ['HTF Teyitli'] }, // Mon 14:00
  ];

  const filtered = filterTradesByCriteria(sample, {
    datePreset: '7d',
    pair: 'XAUUSD',
    tag: 'HTF Teyitli',
  }, new Date('2026-11-12T12:00'));
  assert.equal(filtered.length, 2);

  const hm = buildWeekdayHourHeatmap(sample);
  const mon14 = hm.cells.find((c) => c.dayIdx === 0 && c.hour === 14);
  assert.ok(mon14);
  assert.equal(mon14.count, 2);
  assert.equal(mon14.netPnl, 650);
  assert.equal(mon14.winRate, 100);

  const tagStats = computeTagAttributionStats(sample);
  const htfRow = tagStats.find((r) => r.tag === 'HTF Teyitli');
  assert.ok(htfRow);
  assert.equal(htfRow.count, 2);
  assert.equal(htfRow.netPnl, 650);
});

test('broker-csv-import auto-detects MT4, MT5, TradingView, Prop Journal, and split Date+Time CSV formats', () => {
  const mt5Csv = `\uFEFFPosition;Symbol;Type;Volume;Open Time;Open Price;S / L;T / P;Close Time;Close Price;Commission;Swap;Profit
1001;XAUUSD;buy;1.0;2026.11.10 09:15:00;2650.00;2640.00;2670.00;2026.11.10 11:00:00;2670.00;-7.00;-2.00;2000.00
1002;;balance;0;2026.11.01 00:00:00;0;0;0;2026.11.01 00:00:00;0;0;0;10000.00`;

  const resMt5 = parseBrokerTradesCsv(mt5Csv);
  assert.equal(resMt5.format, 'mt5');
  assert.equal(resMt5.trades.length, 1);
  assert.equal(resMt5.trades[0].pair, 'XAUUSD');
  assert.equal(resMt5.trades[0].direction, 'Long');
  assert.equal(resMt5.trades[0].pnl, 1991);
  assert.equal(resMt5.trades[0].rMultiple, 2);

  const tvCsv = `Trade #,Type,Signal,Date/Time,Price,Contracts,Profit USD
1,Exit Long,TP,2026-11-12 15:30,21000,1,450.50`;
  const resTv = parseBrokerTradesCsv(tvCsv, { defaultPair: 'NAS100' });
  assert.equal(resTv.format, 'tradingview');
  assert.equal(resTv.trades.length, 1);
  assert.equal(resTv.trades[0].pair, 'NAS100');
  assert.equal(resTv.trades[0].pnl, 450.5);
  assert.ok(computeTradeDuplicateFingerprint(resTv.trades[0]).includes('NAS100|Long|2026-11-12T15:30|450.50'));

  const splitDateCsv = `Pair,Direction,Date,Time,Entry,Exit,Lots,PnL
EURUSD,Long,2026-11-20,09:30,1.0500,1.0550,1.0,500
XAUUSD,Short,2026-11-21,14:15,2650,2640,0.5,480`;
  const resSplit = parseBrokerTradesCsv(splitDateCsv);
  assert.equal(resSplit.trades.length, 2);
  assert.equal(resSplit.trades[0].datetime, '2026-11-20T09:30');
  assert.equal(resSplit.trades[1].datetime, '2026-11-21T14:15');
});

test('chart-indicators-ext detects FVG zones, BOS/CHoCH breaks, and Session Volume Profile POC', () => {
  const candles = [
    { time: 1700000000, open: 100, high: 102, low: 99, close: 101, volume: 100 },
    { time: 1700000300, open: 101, high: 108, low: 101, close: 107, volume: 300 },
    { time: 1700000600, open: 107, high: 112, low: 105, close: 111, volume: 250 }, // Bull FVG: 102..105
    { time: 1700000900, open: 111, high: 113, low: 108, close: 109, volume: 120 },
    { time: 1700001200, open: 109, high: 111, low: 107, close: 108, volume: 110 },
    { time: 1700001500, open: 108, high: 114, low: 107, close: 113, volume: 220 },
    { time: 1700001800, open: 113, high: 115, low: 110, close: 114, volume: 180 },
    { time: 1700002100, open: 114, high: 116, low: 106, close: 107, volume: 150 },
    { time: 1700002400, open: 107, high: 109, low: 100, close: 101, volume: 260 }, // mitigates bull FVG (102)
  ];

  const unmitigated = calcFairValueGaps(candles, { showMitigated: false });
  assert.equal(unmitigated.filter((z) => z.dir === 'bull').length, 0);

  const allFvgs = calcFairValueGaps(candles, { showMitigated: true });
  const bull = allFvgs.find((z) => z.dir === 'bull');
  assert.ok(bull);
  assert.equal(bull.bottom, 102);
  assert.equal(bull.top, 105);
  assert.equal(bull.mitigated, true);

  // Market structure test with clear swing high then close above
  const msCandles = [];
  const prices = [100, 102, 105, 103, 101, 102, 104, 108, 106, 104, 103, 105, 110];
  for (let i = 0; i < prices.length; i++) {
    const p = prices[i];
    msCandles.push({ time: 1700000000 + i * 300, open: p - 0.5, high: p + 0.5, low: p - 1, close: p });
  }
  const ms = calcMarketStructure(msCandles, { swingLen: 2 });
  assert.ok(ms.breaks.length >= 1);
  assert.equal(ms.breaks[0].dir, 'bull');

  const svp = calcSessionVolumeProfile(candles, { bins: 12, valueAreaPct: 70 });
  assert.equal(svp.length, 1);
  assert.ok(svp[0].pocPrice >= svp[0].valPrice && svp[0].pocPrice <= svp[0].vahPrice);
});

test('journal-extras computes drawdown series, R distribution, session stats, weekly calendar, lot size, and daily plan score', () => {
  const sample = [
    { id: '1', pair: 'EURUSD', datetime: '2026-11-02T09:00', session: 'London', result: 'Win', pnl: 500, rMultiple: 2.5 },
    { id: '2', pair: 'EURUSD', datetime: '2026-11-03T14:00', session: 'New York', result: 'Loss', pnl: 200, rMultiple: -1.0 }, // positive stored pnl with Loss result!
    { id: '3', pair: 'XAUUSD', datetime: '2026-11-04T14:30', session: 'New York', result: 'BE', pnl: 99, rMultiple: 0 },
  ];

  assert.equal(getNormalizedSignedPnl(sample[1]), -200);
  assert.equal(getNormalizedSignedPnl(sample[2]), 0);

  const dd = computeDrawdownSeries(sample, 10000);
  assert.equal(dd.maxDdUsd, 200);
  assert.equal(dd.ddUsd[2], -200);

  const rDist = computeRDistributionBuckets(sample, (t) => t.rMultiple);
  assert.equal(rDist.totalWithR, 3);
  assert.equal(rDist.counts[1], 1); // -1.5R .. -0.5R
  assert.equal(rDist.counts[2], 1); // -0.5R .. +0.5R
  assert.equal(rDist.counts[5], 1); // +2.5R .. +4R

  const sessStats = computeSessionPerformanceStats(sample);
  const ny = sessStats.find((s) => s.session === 'New York');
  assert.ok(ny);
  assert.equal(ny.netPnl, -200);

  const byDay = new Map<string, any[]>([
    ['2026-11-02', [sample[0]]],
    ['2026-11-03', [sample[1]]],
    ['2026-11-04', [sample[2]]],
  ]);
  const weeks = computeWeeklyCalendarSummaries(byDay, 2026, 10, (t) => t.rMultiple);
  assert.equal(weeks[1].netPnl, 300); // Nov 2..8 is week 2 in 2026 (Nov 1 is Sunday)
  assert.equal(weeks[1].totalR, 1.5);

  const pos = calculatePositionSize({
    balance: 10000,
    riskPct: 1,
    entryPrice: 1.0850,
    stopLoss: 1.0830,
    takeProfit: 1.0910,
    pipSize: 0.0001,
    valuePerPipPerLot: 10,
  });
  assert.equal(pos.valid, true);
  assert.equal(pos.direction, 'Long');
  assert.equal(pos.riskAmount, 100);
  assert.equal(pos.slDistancePips, 20);
  assert.equal(pos.lotSize, 0.5);
  assert.equal(pos.rrRatio, 3);
  assert.equal(pos.potentialReward, 300);

  const plan = normalizeDailyPlan({
    dateKey: '2026-11-20',
    bias: 'Bullish',
    rating: 4,
    checkedRules: ['htf_bias', 'news_check', 'risk_cap', 'unknown_rule'],
  });
  assert.equal(plan.checkedRules.length, 3);
  assert.equal(computePlanDisciplineScore(plan), 60);
});

test('cross-feature sync helpers resolve contract sizes, cascade strategy renames, reassign deleted account trades, and gate vertical pan', () => {
  assert.equal(getPresetContractSize('gold'), 100);
  assert.equal(getPresetContractSize('fx'), 100000);
  assert.equal(getPresetContractSize('jpy'), 100000);
  assert.equal(getPresetContractSize('index'), 1);
  assert.equal(getPresetContractSize('crypto'), 1);

  const trades = [
    { id: 't1', strategy: 'Silver Bullet', accountId: 'acc_prop_1' },
    { id: 't2', strategy: 'OB Reversal', accountId: 'acc_default_main' },
    { id: 't3', strategy: 'Silver Bullet', accountId: 'acc_prop_1' },
  ];

  const ren = cascadeStrategyRename(trades, 'Silver Bullet', 'ICT Silver Bullet', '2026-12-02T10:00:00Z');
  assert.equal(ren.updatedCount, 2);
  assert.deepEqual(ren.updatedIds, ['t1', 't3']);
  assert.equal(trades[0].strategy, 'ICT Silver Bullet');
  assert.equal(trades[1].strategy, 'OB Reversal');

  const reas = reassignDeletedAccountTrades(trades, 'acc_prop_1', 'acc_default_main', '2026-12-02T10:05:00Z');
  assert.equal(reas.updatedCount, 2);
  assert.deepEqual(reas.updatedIds, ['t1', 't3']);
  assert.equal(trades[0].accountId, 'acc_default_main');
  assert.equal(trades[2].accountId, 'acc_default_main');

  // Horizontal pan should not accidentally trigger vertical manual price range
  assert.equal(shouldEngageVerticalPan(40, 5, false), false);
  assert.equal(shouldEngageVerticalPan(12, 14, false), false);
  // Intentional vertical drag engages manual price range
  assert.equal(shouldEngageVerticalPan(4, 15, false), true);
  // Once already in manual price range, diagonal drag still tracks Y smoothly
  assert.equal(shouldEngageVerticalPan(6, 5, true), true);
  assert.equal(shouldEngageVerticalPan(30, 5, true), false);
});

test('partial exits override stale grossPnl, single-day prop target flags consistency, and CSV handles round-trip + TV pairs', () => {
  const partialOverride = computeTradeFeesAndPartialNet({
    grossPnl: 120,
    commission: 10,
    swap: -2,
    partialExits: [
      { price: 1.102, pct: 50, pnl: 200 },
      { price: 1.105, pct: 50, pnl: 300 },
    ],
    balance: 10000,
    riskPct: 1,
  });
  assert.equal(partialOverride.partialPnlSum, 500);
  assert.equal(partialOverride.grossPnl, 500);
  assert.equal(partialOverride.netPnl, 488);

  const acc = createDefaultAccounts(10000)[0];
  acc.profitTargetPct = 8;
  acc.consistencyThresholdPct = 40;
  const singleDayHit = evaluatePropAccountStatus(acc, [
    { id: 's1', accountId: acc.id, datetime: '2026-11-18T14:00', result: 'Win', pnl: 950 },
  ], '2026-11-18');
  assert.equal(singleDayHit.profitTargetPassed, true);
  assert.equal(singleDayHit.consistencyStatus, 'warn');

  const multiDay = evaluatePropAccountStatus(acc, [
    { id: 'm1', accountId: acc.id, datetime: '2026-11-18T10:00', result: 'Win', pnl: 600 },
    { id: 'm2', accountId: acc.id, datetime: '2026-11-19T10:00', result: 'Win', pnl: 600 },
    { id: 'm3', accountId: acc.id, datetime: '2026-11-20T10:00', result: 'Loss', pnl: -400 },
  ], '2026-11-20');
  // bestDaySharePct = 600 / 1200 = 50% (not 600 / 800 = 75%)
  assert.equal(Math.round(multiDay.bestDaySharePct), 50);

  const propCsv = `Parite,Yön,Tarih,Timeframe,Seans,Strateji,Sonuç,Net P/L,Komisyon,Swap,R_Multiple,Etiketler
XAUUSD,Long,2026-11-21T13:30:00Z,M15,New York,Silver Bullet,Win,485,10,-5,2.45,"HTF Teyitli;Haber İşlemi"`;
  const propRes = parseBrokerTradesCsv(propCsv);
  assert.equal(propRes.format, 'prop_journal');
  assert.equal(propRes.trades.length, 1);
  assert.equal(propRes.trades[0].pnl, 485);
  assert.equal(propRes.trades[0].rMultiple, 2.45);
  assert.deepEqual(propRes.trades[0].tags, ['HTF Teyitli', 'Haber İşlemi']);

  const tvPaired = `Trade #,Type,Signal,Date/Time,Price,Contracts,Profit USD
1,Entry Long,OB,2026-11-22 10:00,2640.00,1,0
1,Exit Long,TP,2026-11-22 11:30,2660.00,1,2000`;
  const tvRes = parseBrokerTradesCsv(tvPaired, { defaultPair: 'XAUUSD' });
  assert.equal(tvRes.format, 'tradingview');
  assert.equal(tvRes.trades.length, 1);
  assert.equal(tvRes.trades[0].entryPrice, 2640);
  assert.equal(tvRes.trades[0].exitPrice, 2660);
  assert.equal(tvRes.trades[0].pnl, 2000);
});

test('analytics-pro calculates advanced risk ratios and playbook discipline attribution', () => {
  const sample = [
    { id: '1', pair: 'XAUUSD', datetime: '2026-11-01T10:00', result: 'Win', pnl: 300, rMultiple: 3.0, disciplineScore: 100 },
    { id: '2', pair: 'EURUSD', datetime: '2026-11-02T10:00', result: 'Loss', pnl: -100, rMultiple: -1.0, disciplineScore: 40 },
    { id: '3', pair: 'XAUUSD', datetime: '2026-11-03T10:00', result: 'Win', pnl: 200, rMultiple: 2.0, disciplineScore: 90 },
  ];

  const adv = computeAdvancedRiskMetrics(sample, (t) => t.rMultiple, 10000);
  assert.equal(adv.tradeCount, 3);
  assert.equal(adv.rSampleCount, 3);
  assert.equal(adv.expectancyR, 1.33);
  assert.equal(adv.maxDrawdownUsd, 100);
  assert.equal(adv.recoveryFactor, 4);
  assert.ok(adv.sqn > 0);
  assert.ok(adv.sharpeRatio > 0);
  assert.ok(adv.sortinoRatio !== null && adv.sortinoRatio > 0);

  const rules = extractStrategyChecklistRules({
    entryRules: '1. HTF likidite alımı\n- FVG dönüşü',
    exitRules: '* İlk likiditede %50 TP',
  });
  assert.equal(rules.length, 3);
  assert.equal(rules[0].group, 'Giriş');
  assert.equal(rules[2].group, 'Çıkış');
  assert.equal(computeDisciplineScoreFromChecklist([
    { checked: true },
    { checked: true },
    { checked: false },
  ]), 67);

  const pb = computePlaybookDisciplineStats(sample, (t) => t.rMultiple);
  assert.equal(pb.scoredCount, 3);
  assert.equal(pb.avgDisciplineScore, 77);
  const highBucket = pb.buckets.find((b) => b.key === 'high')!;
  assert.equal(highBucket.count, 2);
  assert.equal(highBucket.winRate, 100);
  assert.equal(highBucket.netPnl, 500);
});

test('extractBacktestCalendarDateKey maps backtest trades to real createdAt day rather than simulated datetime', () => {
  const isoCreated = '2026-12-04T16:20:00.000Z';
  const expectedLocalDate = (() => {
    const d = new Date(isoCreated);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  assert.equal(
    extractBacktestCalendarDateKey({
      id: 'bt_1',
      datetime: '2023-03-15T10:30',
      createdAt: isoCreated,
      isBacktest: true,
    }),
    expectedLocalDate
  );

  assert.equal(
    extractBacktestCalendarDateKey({
      id: 'bt_2',
      datetime: '2022-08-19T14:00',
      createdAt: '2026-12-04T09:15:00',
    }),
    '2026-12-04'
  );

  assert.equal(
    extractBacktestCalendarDateKey({
      id: 'bt_legacy',
      datetime: '2025-10-05T11:00',
    }),
    '2025-10-05'
  );

  assert.equal(extractBacktestCalendarDateKey(null), '');
});

test('pro-tools runs deterministic Monte Carlo simulation, detects nearby news events, and evaluates pre-trade guards', () => {
  const mcA = runMonteCarloSimulation({
    startingBalance: 10000,
    winRatePct: 55,
    avgWinR: 2.2,
    avgLossR: 1.0,
    riskPctPerTrade: 1.0,
    numTrades: 60,
    iterations: 200,
    propTargetPct: 10,
    propMaxDdPct: 10,
    seed: 12345,
  });
  const mcB = runMonteCarloSimulation({
    startingBalance: 10000,
    winRatePct: 55,
    avgWinR: 2.2,
    avgLossR: 1.0,
    riskPctPerTrade: 1.0,
    numTrades: 60,
    iterations: 200,
    propTargetPct: 10,
    propMaxDdPct: 10,
    seed: 12345,
  });
  assert.deepEqual(mcA, mcB);
  assert.equal(mcA.p50Curve.length, 61);
  assert.ok(mcA.p90FinalBalance >= mcA.medianFinalBalance);
  assert.ok(mcA.medianFinalBalance >= mcA.p10FinalBalance);
  assert.ok(mcA.targetPassProbPct >= 0 && mcA.targetPassProbPct <= 100);
  assert.ok(mcA.ruinProbPct >= 0 && mcA.ruinProbPct <= 100);

  const events = [
    ...DEFAULT_NEWS_EVENTS.map((e) => normalizeNewsEvent(e)),
    normalizeNewsEvent({ id: 'n_test', title: 'Test CPI', currency: 'USD', impact: 'high', datetimeLocal: '2026-12-01T15:30' }),
  ];
  const nearby = findNearbyNewsEvents('2026-12-01T15:15', events, 30);
  assert.equal(nearby.length, 1);
  assert.equal(nearby[0].diffMinutes, 15);

  const newsWarn = getNewsProximityWarning('2026-12-01T15:15', events, 30);
  assert.equal(newsWarn.hasWarning, true);
  assert.equal(newsWarn.highestImpact, 'high');

  const planWithLimit = normalizeDailyPlan({ dateKey: '2026-12-01', maxTrades: 3 });
  assert.equal(planWithLimit.maxTrades, 3);

  const guard = evaluatePreTradeGuard({
    accountStatus: {
      dailyLossLimitPct: 5,
      dailyLossUsedPctOfLimit: 85,
      dailyLossBreached: false,
      maxDrawdownUsedPctOfLimit: 90,
      maxDrawdownBreached: false,
      dailyRemainingUsd: 750,
    },
    dailyMaxTrades: planWithLimit.maxTrades,
    todayTradeCount: 3,
    newsWarning: newsWarn,
  });
  assert.equal(guard.shouldWarn, true);
  assert.equal(guard.level, 'critical');
  assert.equal(guard.reasons.length, 4);
  assert.ok(guard.suggestTags.includes('Haber İşlemi'));
});

test('index.html preserves all workspace DOM hooks and cleaned structural layout classes', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const requiredIds = [
    'appSidebar',
    'headerCmdPaletteBtn',
    'headerNewsBtn',
    'themeToggleBtn',
    'googleSignInBtn',
    'overviewFilterBar',
    'analyticsFilterBar',
    'propAccountTrackerCard',
    'journalFormCard',
    'journalFormCollapseBtn',
    'tradeForm',
    'f-pair',
    'f-tags-edit-btn',
    'bt-tags-edit-btn',
    'f-playbook-edit-btn',
    'bt-playbook-edit-btn',
    'analyticsPlaybookCard',
    'analyticsMonteCarloCard',
    'analyticsSessionTableCard',
    'analyticsTagStatsCard',
    'rp-toolbar',
    'rp-risk-input',
    'rp-mtf-split-btn',
    'rp-news-toggle-btn',
    'rp-sessions-btn',
    'cmdPaletteBackdrop',
    'newsCalendarModalBackdrop',
    'preTradeGuardBackdrop',
    'bt-stat-expectancy',
    'bt-stat-max-dd',
    'bt-stat-max-dd-sub',
  ];
  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `Missing required element id="${id}"`);
  }
  assert.ok(html.includes('class="nav-group-label"'), 'Expected grouped sidebar section labels');
  assert.ok(html.includes('class="dashboard-equal-grid"'), 'Expected side-by-side analytics table grid');
  assert.ok(html.includes('class="form-section-heading"'), 'Expected structured journal form section headings');
  assert.ok(html.includes('scrollbar-width: none'), 'Expected hidden scrollbar styling');
  assert.ok(html.includes('.data-table td[colspan] { white-space: normal;'), 'Expected wrapping colspan table cells');
  assert.ok(html.includes('#tradeForm #tradeDropzone'), 'Expected stretched tradeDropzone alignment rule');
  assert.ok(html.includes('extractBacktestCalendarDateKey'), 'Expected real-date Backtest calendar helper');
  assert.ok(!html.includes('settingPerfMode'), 'Expected Performans Modu toggle to be removed');
  assert.ok(!html.includes('data-perf="lite"'), 'Expected data-perf="lite" CSS to be removed');

  const removedMaeMfeTokens = [
    'f-mae-r',
    'f-mfe-r',
    'bt-mae-r',
    'bt-mfe-r',
    'analyticsMaeMfeCard',
    'chartMaeMfeScatter',
    'rp-res-mae',
    'rp-res-mfe',
    'computeCandleExcursionMetrics',
    'computeAggregateExcursionStats',
  ];
  for (const token of removedMaeMfeTokens) {
    assert.ok(!html.includes(token), `Expected removed MAE/MFE token "${token}" to be absent`);
  }

  // New controls for simplified Monte Carlo, weekly heatmap, 2x2 synced MTF, and chart news drawer
  const newRequiredIds = [
    'analyticsHeatmapWeekSelect',
    'analyticsHeatmapPrevWeekBtn',
    'analyticsHeatmapNextWeekBtn',
    'analyticsHeatmapThisWeekBtn',
    'analyticsHeatmapSummaryText',
    'mcVerdictBanner',
    'mcAdvancedDetails',
    'mcActiveRuleSummary',
    'mcVerdictHeadline',
    'mcTargetPassProb',
    'mcRuinProb',
    'mcMedianFinal',
    'rp-mtf-layout-group',
    'rp-mtf-sync-btn',
    'rp-mtf-pane-3',
    'rp-mtf-pane-4',
    'rp-news-drawer',
    'rp-news-panel-btn',
    'rp-news-alert-pill',
    'rp-news-quick-form',
  ];
  for (const id of newRequiredIds) {
    assert.ok(html.includes(`id="${id}"`), `Expected new required element id="${id}"`);
  }
  assert.ok(html.includes('data-mtf-layout="2x2"'), 'Expected 2x2 CSS grid support for MTF panes');

  // Ensure no duplicate ES named imports from ./src/pro-tools.ts
  const proToolsImportMatch = html.match(/import\s*\{([\s\S]*?)\}\s*from\s*["']\.\/src\/pro-tools\.ts["'];/);
  assert.ok(proToolsImportMatch, 'Expected import block from ./src/pro-tools.ts');
  const importedSymbols = proToolsImportMatch![1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  assert.equal(new Set(importedSymbols).size, importedSymbols.length, 'Duplicate ES import detected in ./src/pro-tools.ts import block');
});

test('buildMonteCarloVerdict produces positive, caution, and high-risk plain-language verdicts', () => {
  const strong = runMonteCarloSimulation({
    startingBalance: 10000,
    winRatePct: 62,
    avgWinR: 2.5,
    avgLossR: 1.0,
    riskPctPerTrade: 1.0,
    numTrades: 80,
    iterations: 250,
    propTargetPct: 10,
    propMaxDdPct: 10,
    seed: 99,
  });
  assert.ok(strong.expectancyR > 0);
  assert.ok(strong.profitProbPct > 80);
  const strongVerdict = buildMonteCarloVerdict(strong, 10, 10);
  assert.equal(strongVerdict.level, 'positive');
  assert.equal(strongVerdict.badge, 'Güçlü Senaryo');

  const risky = runMonteCarloSimulation({
    startingBalance: 10000,
    winRatePct: 25,
    avgWinR: 1.2,
    avgLossR: 1.0,
    riskPctPerTrade: 2.5,
    numTrades: 80,
    iterations: 250,
    propTargetPct: 10,
    propMaxDdPct: 10,
    seed: 99,
  });
  const riskVerdict = buildMonteCarloVerdict(risky, 10, 10);
  assert.equal(riskVerdict.level, 'risk');
  assert.equal(riskVerdict.badge, 'Yüksek Risk');
});

test('analytics-pro groups heatmap weeks (Mon-Sun) and filters weekday-hour heatmap by selected week', () => {
  const trades = [
    { id: 'w1a', datetime: '2026-11-16T10:15', result: 'Win', pnl: 300 }, // Mon W1
    { id: 'w1b', datetime: '2026-11-18T14:30', result: 'Loss', pnl: -100 }, // Wed W1
    { id: 'w2a', datetime: '2026-11-23T10:45', result: 'Win', pnl: 500 }, // Mon W2
  ];

  assert.equal(extractHeatmapWeekKey('2026-11-22T20:00'), '2026-11-16'); // Sunday belongs to Mon 16 week
  const weeks = getAvailableHeatmapWeeks(trades);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].weekKey, '2026-11-23');
  assert.equal(weeks[0].netPnl, 500);
  assert.equal(weeks[1].weekKey, '2026-11-16');
  assert.equal(weeks[1].count, 2);
  assert.equal(weeks[1].netPnl, 200);

  const week1Map = buildWeekdayHourHeatmap(trades, '2026-11-16');
  assert.equal(week1Map.count, 2);
  assert.equal(week1Map.cells.find((c) => c.dayIdx === 0 && c.hour === 10)?.netPnl, 300);
  assert.equal(week1Map.cells.find((c) => c.dayIdx === 2 && c.hour === 14)?.netPnl, -100);

  const week2Map = buildWeekdayHourHeatmap(trades, '2026-11-23');
  assert.equal(week2Map.count, 1);
  assert.equal(week2Map.cells.find((c) => c.dayIdx === 0 && c.hour === 10)?.netPnl, 500);
});

test('MTF layout and sync helpers support 1x1/1x2/2x1/2x2 panes, candle alignment, and visible time clamping', () => {
  assert.equal(normalizeMtfLayout('2x2'), '2x2');
  assert.equal(normalizeMtfLayout('invalid'), '1x1');
  assert.equal(getMtfPaneCount('1x1'), 1);
  assert.equal(getMtfPaneCount('1x2'), 2);
  assert.equal(getMtfPaneCount('2x1'), 2);
  assert.equal(getMtfPaneCount('2x2'), 4);

  const htfCandles = [
    { time: 1000 },
    { time: 4600 },
    { time: 8200 },
    { time: 11800 },
  ];
  assert.deepEqual(findMtfSyncCandleTime(htfCandles, 5000), { time: 4600, index: 1 });
  assert.deepEqual(findMtfSyncCandleTime(htfCandles, 500), { time: 1000, index: 0 });
  assert.deepEqual(findMtfSyncCandleTime([], 5000), null);

  assert.deepEqual(clampMtfVisibleTimeRange(2000, 9000, htfCandles), { from: 2000, to: 9000 });
  assert.deepEqual(clampMtfVisibleTimeRange(0, 5000, htfCandles), { from: 1000, to: 5000 });
  assert.deepEqual(clampMtfVisibleTimeRange(20000, 24000, htfCandles), { from: 7800, to: 11800 });
});

test('chart news drawer helpers extract active pair currencies and sort/filter events relative to replay clock', () => {
  assert.deepEqual(extractPairCurrencies('XAUUSD'), ['USD', 'XAU']);
  assert.deepEqual(extractPairCurrencies('EUR/USD'), ['USD', 'EUR']);
  assert.deepEqual(extractPairCurrencies('EURGBP'), ['EUR', 'GBP']);

  const refUnixSec = Math.floor(Date.parse('2026-12-01T15:15') / 1000);
  const relSoon = formatNewsRelativeToClock('2026-12-01T15:30', refUnixSec);
  assert.equal(relSoon.diffMinutes, 15);
  assert.equal(relSoon.isNearby, true);
  assert.equal(relSoon.label, '15 dk sonra');

  const events = [
    normalizeNewsEvent({ id: 'e1', title: 'ECB', currency: 'EUR', impact: 'high', datetimeLocal: '2026-12-01T14:45' }),
    normalizeNewsEvent({ id: 'e2', title: 'BOJ', currency: 'JPY', impact: 'medium', datetimeLocal: '2026-12-01T05:00' }),
    normalizeNewsEvent({ id: 'e3', title: 'NFP', currency: 'USD', impact: 'high', datetimeLocal: '2026-12-01T15:30' }),
  ];

  const activePairFiltered = filterAndSortNewsEventsForClock(events, {
    impact: 'high',
    currency: 'ACTIVE_PAIR',
    activePair: 'EUR/USD',
    refUnixSec,
  });
  assert.equal(activePairFiltered.length, 2);
  assert.equal(activePairFiltered[0].event.id, 'e1');
  assert.equal(activePairFiltered[1].event.id, 'e3');
  assert.equal(activePairFiltered[1].relative.isNearby, true);
});

test('completeExtractedTradeFields fills partial date/time, derives session & direction, computes implied riskPct, and matches strategies', () => {
  assert.equal(deriveSessionFromHHMM('03:30'), 'Asia');
  assert.equal(deriveSessionFromHHMM('09:45'), 'London');
  assert.equal(deriveSessionFromHHMM('14:30'), 'Overlap');
  assert.equal(deriveSessionFromHHMM('19:15'), 'New York');

  const completed = completeExtractedTradeFields(
    {
      pair: 'OANDA:EUR/USD.P',
      direction: null,
      date: '2026-11-25',
      time: null,
      timeframe: '15m',
      session: null,
      strategyHint: 'silver bullet',
      entry: 1.0500,
      exit: 1.0560,
      sl: 1.0480,
      tp: 1.0560,
      riskPct: null,
      pnl: 600,
      result: null,
      tags: ['FVG', 'FVG', 'Likidite Sweep'],
    },
    {
      strategyNames: ['ICT Silver Bullet', 'London Breakout'],
      existingDatetime: '2026-11-20T14:15',
      accountBalance: 10000,
    }
  );

  assert.equal(completed.pair, 'EURUSD');
  assert.equal(completed.direction, 'Long');
  assert.equal(completed.directionFromScan, true);
  assert.equal(completed.datetime, '2026-11-25T14:15');
  assert.equal(completed.datetimeStatus, 'partial_date');
  assert.equal(completed.timeframe, 'M15');
  assert.equal(completed.session, 'Overlap');
  assert.equal(completed.strategy, 'ICT Silver Bullet');
  assert.equal(completed.strategyMatched, true);
  assert.equal(completed.result, 'Win');
  assert.equal(completed.pnl, 600);
  assert.equal(completed.manualPnlFromScan, true);
  assert.equal(completed.riskPct, 2); // 600 / (10000 * 3R) = 2%
  assert.deepEqual(completed.tags, ['FVG', 'Likidite Sweep']);
});

test('prop-accounts supports eod_trailing drawdown, minTradingDays, and challenge fee / reset / payout Net ROI', () => {
  const acc = normalizeAccountProfile({
    id: 'acc_eod',
    name: 'Topstep 50K',
    firm: 'Topstep',
    startingBalance: 50000,
    dailyMaxLossPct: 2,
    maxDrawdownPct: 4,
    profitTargetPct: 6,
    drawdownMode: 'eod_trailing',
    minTradingDays: 5,
    challengeFee: 149,
    resetCost: 149,
    payouts: [{ id: 'p1', date: '2026-12-03', amount: 1200, note: 'İlk çekim' }],
  });

  // Same day intraday peak +$2500 followed by -$1500 ends day at +$1000; EOD trailing locks HWM at EOD (51000), not intraday 52500!
  const trades = [
    { id: 'e1', accountId: 'acc_eod', datetime: '2026-12-01T10:00', result: 'Win', pnl: 2500 },
    { id: 'e2', accountId: 'acc_eod', datetime: '2026-12-01T15:00', result: 'Loss', pnl: -1500 },
    { id: 'e3', accountId: 'acc_eod', datetime: '2026-12-02T11:00', result: 'Win', pnl: 600 },
  ];
  const st = evaluatePropAccountStatus(acc, trades, '2026-12-02');
  assert.equal(acc.drawdownMode, 'eod_trailing');
  assert.equal(st.currentBalance, 51600);
  assert.equal(st.highWaterMark, 51000); // Intraday 52500 ignored; Day 1 closed at 51000 and Day 2 is still in-progress referenceDateKey
  assert.equal(st.tradingDaysCount, 2);
  assert.equal(st.profitableDaysCount, 2);
  assert.equal(st.minTradingDays, 5);
  assert.equal(st.minTradingDaysRemaining, 3);
  assert.equal(st.totalInvested, 298);
  assert.equal(st.totalPayouts, 1200);
  assert.equal(st.netPropRoi, 902);
  assert.ok(st.roiPct > 300);
});

test('broker-csv-import parses DXtrade, Match-Trader, Tradovate, TopstepX CSVs and TradingView webhook JSON', () => {
  const tradovateCsv = [
    'symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp',
    'NQH6,1,21000.0,21022.5,450.50,2026-12-01 15:30:00,2026-12-01 15:45:00',
    'ESH6,2,6048.0,6050.0,-200.00,2026-12-01 16:15:00,2026-12-01 16:00:00',
  ].join('\n');
  const tvParsed = parseBrokerTradesCsv(tradovateCsv);
  assert.equal(tvParsed.format, 'tradovate');
  assert.equal(tvParsed.trades.length, 2);
  assert.equal(tvParsed.trades[0].pair, 'NQH6');
  assert.equal(tvParsed.trades[0].direction, 'Long');
  assert.equal(tvParsed.trades[0].result, 'Win');
  assert.equal(tvParsed.trades[1].direction, 'Short');
  assert.equal(tvParsed.trades[1].result, 'Loss');

  const topstepCsv = [
    'ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Type,Size',
    'MNQH6,2026-12-01 14:00:00,2026-12-01 14:25:00,21100,21150,2.50,100.00,Long,1',
  ].join('\n');
  const tsParsed = parseBrokerTradesCsv(topstepCsv);
  assert.equal(tsParsed.format, 'topstepx');
  assert.equal(tsParsed.trades.length, 1);
  assert.equal(tsParsed.trades[0].pair, 'MNQH6');

  const dxCsv = [
    'Position ID,Instrument,Side,Open Price,Close Price,Close Time,Net PL,Commission',
    'DX1,EURUSD,Sell,1.0850,1.0810,2026-12-02 10:00,400,-5',
  ].join('\n');
  const dxParsed = parseBrokerTradesCsv(dxCsv);
  assert.equal(dxParsed.format, 'dxtrade');
  assert.equal(dxParsed.trades.length, 1);
  assert.equal(dxParsed.trades[0].direction, 'Short');

  const mtCsv = [
    'Symbol,Side,Open Time,Close Time,Net Profit',
    'GBPUSD,Buy,2026-12-02 09:00,2026-12-02 10:30,220',
  ].join('\n');
  const mtParsed = parseBrokerTradesCsv(mtCsv);
  assert.equal(mtParsed.format, 'matchtrader');
  assert.equal(mtParsed.trades.length, 1);

  const jsonPayload = JSON.stringify({
    trades: [
      { ticker: 'OANDA:XAUUSD', action: 'buy', price: 2650.5, exit: 2665.5, sl: 2645.5, pnl: 300, time: '2026-12-03T14:20:00Z' },
    ],
  });
  const tvJson = parseTradingViewWebhookJson(jsonPayload);
  assert.equal(tvJson.format, 'tradingview');
  assert.equal(tvJson.trades.length, 1);
  assert.equal(tvJson.trades[0].pair, 'XAUUSD');
  assert.equal(tvJson.trades[0].direction, 'Long');
  assert.equal(tvJson.trades[0].result, 'Win');
});

test('pro-tools generates dynamic weekly news, imports ICS/JSON calendars, and checks pair correlation risk', () => {
  const dynamicDefaults = buildDefaultNewsEvents(new Date('2026-12-02T12:00:00'));
  assert.ok(dynamicDefaults.length >= 3);
  assert.ok(dynamicDefaults.every((ev) => ev.datetimeLocal.startsWith('2026-12-')));

  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20261204T133000Z',
    'SUMMARY:USD Non-Farm Payrolls [HIGH]',
    'DESCRIPTION:Impact: High | Currency: USD',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
  const parsedIcs = parseEconomicCalendarFile(ics);
  assert.equal(parsedIcs.length, 1);
  assert.equal(parsedIcs[0].currency, 'USD');
  assert.equal(parsedIcs[0].impact, 'high');

  const corr = evaluatePairCorrelationRisk({
    pair: 'EURUSD',
    direction: 'Long',
    datetime: '2026-12-04T10:00',
    existingTrades: [
      { id: 'c1', pair: 'GBPUSD', direction: 'Long', result: 'Open', status: 'OPEN', datetime: '2026-12-04T09:30' },
      { id: 'c2', pair: 'EURUSD', direction: 'Long', result: 'Open', status: 'OPEN', datetime: '2026-12-04T09:45' },
      { id: 'c3', pair: 'EURUSD', direction: 'Long', result: 'Open', status: 'OPEN', datetime: '2026-12-04T09:50' },
    ],
  });
  assert.equal(corr.hasWarning, true);
  assert.equal(corr.samePairCount, 2);
  assert.ok(corr.correlatedPairs.includes('GBPUSD (Long)'));

  const guardWithCurrency = evaluatePreTradeGuard({
    accountStatus: {
      currency: '€',
      dailyLossLimitPct: 5,
      dailyLossUsedPctOfLimit: 85,
      dailyLossBreached: false,
      maxDrawdownUsedPctOfLimit: 50,
      maxDrawdownBreached: false,
      dailyRemainingUsd: 400,
    },
    correlationWarning: corr,
  });
  assert.equal(guardWithCurrency.shouldWarn, true);
  assert.ok(guardWithCurrency.reasons.some((r) => r.includes('€400')));
  assert.ok(guardWithCurrency.reasons.some((r) => r.includes('Korelasyon')));
});

test('analytics-pro computes Cost of Mistakes & Tiltmeter, Backtest vs Live Drift, and What-If R:R simulation', () => {
  const liveTrades = [
    { id: 't1', strategy: 'SMC', datetime: '2026-12-01T10:00', result: 'Win', pnl: 300, risk: 1, disciplineScore: 100, tags: ['Setup'] },
    { id: 't2', strategy: 'SMC', datetime: '2026-12-01T11:00', result: 'Loss', pnl: -200, risk: 1, disciplineScore: 40, tags: ['FOMO'] },
    { id: 't3', strategy: 'SMC', datetime: '2026-12-01T12:00', result: 'Loss', pnl: -150, risk: 1, disciplineScore: 45, tags: ['İntikam'] },
    { id: 't4', strategy: 'SMC', datetime: '2026-12-01T13:00', result: 'Loss', pnl: -100, risk: 1, disciplineScore: 90, tags: [] },
  ];
  const btTrades = [
    { id: 'b1', strategy: 'SMC', datetime: '2026-11-10T10:00', result: 'Win', pnl: 250, risk: 1 },
    { id: 'b2', strategy: 'SMC', datetime: '2026-11-11T10:00', result: 'Win', pnl: 250, risk: 1 },
    { id: 'b3', strategy: 'SMC', datetime: '2026-11-12T10:00', result: 'Loss', pnl: -100, risk: 1 },
  ];
  const rResolver = (t: any) => (t.pnl || 0) / 100;

  const tilt = computeCostOfMistakesAndTilt(liveTrades, rResolver);
  assert.equal(tilt.mistakeCount, 2);
  assert.equal(tilt.mistakeNetPnl, -350);
  assert.equal(tilt.errorFreeNetPnl, 200);
  assert.equal(tilt.recentConsecLosses, 3);
  assert.ok(tilt.tiltScore >= 40);

  const cmp = computeBacktestVsLiveComparison(liveTrades, btTrades, 10000, 10000, rResolver);
  assert.equal(cmp.live.count, 4);
  assert.equal(cmp.backtest.count, 3);
  assert.ok(cmp.driftWinRatePp < 0);
  assert.equal(cmp.strategyRows[0].strategy, 'SMC');

  const whatIf = computeWhatIfRrSimulation(liveTrades, rResolver, {
    targetRs: [2.0, 3.0],
    enforceOneRLossCap: true,
    defaultRiskUsd: 100,
  });
  assert.equal(whatIf.sampleCount, 4);
  assert.equal(whatIf.baseline.netR, -1.5);
  assert.equal(whatIf.scenarios[0].netR, -1); // 1 win @ +2R + 3 losses capped @ -1R = -1R
});

test('index.html wires new pro features, EOD drawdown, IDB backup, fee preview, and dual-image hooks cleanly', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const proIds = [
    'propAccFee',
    'propAccResetCost',
    'propAccMinDays',
    'propPayoutAccountSelect',
    'propPayoutAmount',
    'propAddPayoutBtn',
    'newsImportFileInput',
    'newsImportFileBtn',
    'analyticsTiltMistakeCard',
    'analyticsBtVsLiveCard',
    'analyticsWhatIfCard',
    'whatIfStopCapCb',
    'rp-res-commission',
    'rp-res-swap',
    'overviewExportCardBtn',
    'analyticsExportCardBtn',
  ];
  for (const id of proIds) {
    assert.ok(html.includes(`id="${id}"`), `Missing pro element id="${id}"`);
  }
  assert.ok(html.includes('eod_trailing'), 'Expected eod_trailing dropdown option in index.html');
  assert.ok(html.includes('secondaryImageBase64'), 'Expected dual-image AI scan payload in index.html');
  assert.ok(html.includes('downloadPerformanceSummaryCard'), 'Expected PNG summary card exporter in index.html');
});



