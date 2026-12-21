import test from 'node:test';
import assert from 'node:assert/strict';
import { safeDateTimestamp, computeDrawdownSeries, calculatePositionSize } from '../journal-extras.ts';
import { computeAdvancedRiskMetrics } from '../analytics-pro.ts';
import { parseBrokerTradesCsv, parseTradingViewWebhookJson } from '../broker-csv-import.ts';
import { evaluateTradeQuality } from './trade-quality.ts';
import {
  auditJournalDataQuality,
  repairOrphanedTradeAccounts,
  repairMismatchedTradePnls,
} from './data-quality.ts';

test('safeDateTimestamp and drawdown/risk metrics tolerate invalid or missing dates without NaN', () => {
  assert.equal(safeDateTimestamp(''), 0);
  assert.equal(safeDateTimestamp('not-a-date'), 0);
  assert.ok(safeDateTimestamp('2026-05-01T10:30') > 0);

  const trades = [
    { id: 't1', pair: 'EURUSD', datetime: 'not-valid', result: 'Loss', pnl: 150 },
    { id: 't2', pair: 'XAUUSD', datetime: '2026-05-02T12:00', result: 'Win', pnl: 300 },
  ];
  const dd = computeDrawdownSeries(trades, 10000);
  assert.equal(dd.maxDdUsd, 150);
  assert.ok(Number.isFinite(dd.maxDdPct));

  const risk = computeAdvancedRiskMetrics(trades, () => 1.5, 10000);
  assert.equal(risk.tradeCount, 2);
  assert.ok(Number.isFinite(risk.maxDrawdownUsd));
});

test('calculatePositionSize enforces explicit Long/Short SL side and avoids negative R:R', () => {
  const invalidLong = calculatePositionSize({
    balance: 10000,
    riskPct: 1,
    entryPrice: 1.1,
    stopLoss: 1.105,
    takeProfit: 1.12,
    pipSize: 0.0001,
    valuePerPipPerLot: 10,
    direction: 'Long',
  });
  assert.equal(invalidLong.valid, false);
  assert.ok(invalidLong.error && invalidLong.error.includes('Long'));

  const invalidShort = calculatePositionSize({
    balance: 10000,
    riskPct: 1,
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.08,
    pipSize: 0.0001,
    valuePerPipPerLot: 10,
    direction: 'Short',
  });
  assert.equal(invalidShort.valid, false);
  assert.ok(invalidShort.error && invalidShort.error.includes('Short'));

  const validShortWrongTp = calculatePositionSize({
    balance: 10000,
    riskPct: 1,
    entryPrice: 1.1,
    stopLoss: 1.105,
    takeProfit: 1.11,
    pipSize: 0.0001,
    valuePerPipPerLot: 10,
    direction: 'Short',
  });
  assert.equal(validShortWrongTp.valid, true);
  assert.equal(validShortWrongTp.direction, 'Short');
  assert.equal(validShortWrongTp.rrRatio, null);
  assert.equal(validShortWrongTp.potentialReward, null);

  const validLong = calculatePositionSize({
    balance: 10000,
    riskPct: 1,
    entryPrice: 1.1,
    stopLoss: 1.098,
    takeProfit: 1.106,
    pipSize: 0.0001,
    valuePerPipPerLot: 10,
    direction: 'Long',
  });
  assert.equal(validLong.valid, true);
  assert.equal(validLong.lotSize, 0.5);
  assert.equal(validLong.rrRatio, 3);
  assert.equal(validLong.potentialReward, 300);
});

test('parseBrokerTradesCsv and parseTradingViewWebhookJson expose detectedColumns and skippedRowDetails', () => {
  const csv = [
    'Symbol,Type,Open Time,Volume,Open Price,Close Price,S/L,T/P,Commission,Swap,Profit',
    'EURUSD,Buy,2026.05.01 09:30:00,0.50,1.0800,1.0840,1.0780,1.0840,-3.50,-0.50,200.00',
    'BALANCE,Deposit,2026.05.01 08:00:00,0,0,0,0,0,0,0,10000.00',
    'GBPUSD,Buy,,0.25,1.2500,1.2520,1.2480,1.2520,0,0,50.00',
  ].join('\n');

  const parsedCsv = parseBrokerTradesCsv(csv);
  assert.equal(parsedCsv.trades.length, 1);
  assert.equal(parsedCsv.skippedRows, 2);
  assert.ok(parsedCsv.detectedColumns.some((c) => c.role === 'Parite' && c.columnName === 'Symbol'));
  assert.ok(parsedCsv.detectedColumns.some((c) => c.role === 'Net / Brüt P/L' && c.columnName === 'Profit'));
  assert.equal(parsedCsv.skippedRowDetails.length, 2);
  assert.ok(parsedCsv.skippedRowDetails[0].reason.includes('Bakiye'));
  assert.ok(parsedCsv.skippedRowDetails[1].reason.includes('Tarih'));

  const json = JSON.stringify([
    { symbol: 'XAUUSD', side: 'sell', time: '2026-05-03T14:00:00Z', entry: 2350, exit: 2330, sl: 2360, pnl: 400 },
    { side: 'buy', pnl: 10 },
  ]);
  const parsedJson = parseTradingViewWebhookJson(json);
  assert.equal(parsedJson.trades.length, 1);
  assert.equal(parsedJson.skippedRows, 1);
  assert.ok(parsedJson.detectedColumns.some((c) => c.role === 'Parite'));
  assert.equal(parsedJson.skippedRowDetails[0].rowNumber, 2);
});

test('evaluateTradeQuality returns null scorePct on insufficient data and evaluates filled criteria honestly', () => {
  const emptyReport = evaluateTradeQuality({ pair: 'EURUSD', direction: 'Long', datetime: '2026-05-01T10:00' });
  assert.equal(emptyReport.scorePct, null);
  assert.equal(emptyReport.gradeLabel, 'Yetersiz Veri');
  assert.ok(emptyReport.missingFields.length >= 4);

  const highQuality = evaluateTradeQuality(
    {
      pair: 'EURUSD',
      direction: 'Long',
      entryPrice: 1.1,
      stopLoss: 1.098,
      takeProfit: 1.106,
      riskPct: 1,
      ruleChecklist: [
        { id: 'r1', label: 'HTF', checked: true },
        { id: 'r2', label: 'BOS', checked: true },
      ],
      tags: ['Sakin & Planlı'],
      psychology: 'Kurallara tam uyum',
    },
    {
      checkDailyPlanPresence: true,
      dailyPlan: { dateKey: '2026-05-01', keyLevels: '1.0980 OB', notes: 'Sabırlı bekle', checkedRules: ['htf_bias'] },
    }
  );
  assert.equal(highQuality.scorePct, 100);
  assert.equal(highQuality.gradeLabel, 'Yüksek Disiplin');

  const poorQuality = evaluateTradeQuality({
    pair: 'EURUSD',
    direction: 'Long',
    entryPrice: 1.1,
    stopLoss: 1.105, // wrong side for Long!
    riskPct: 5.0,
    tags: ['FOMO'],
  });
  assert.equal(poorQuality.scorePct, 0);
  assert.equal(poorQuality.gradeLabel, 'Geliştirilmeli');
});

test('auditJournalDataQuality detects orphans, pnl mismatch, invalid SL and repairs them cleanly', () => {
  const accounts = [{ id: 'acc_main', name: 'Ana Hesap' }];
  const strategies = [{ name: 'ICT Silver Bullet' }];
  const trades: Array<Record<string, unknown>> = [
    {
      id: 't1',
      accountId: 'deleted_acc',
      pair: 'EURUSD',
      direction: 'Long',
      datetime: '2026-05-01T10:00',
      entryPrice: 1.1,
      stopLoss: 1.098,
      exitPrice: 1.098,
      pnl: 120,
      result: 'Loss',
      strategy: 'ICT Silver Bullet',
    },
    {
      id: 't2',
      accountId: 'acc_main',
      pair: 'XAUUSD',
      direction: 'Short',
      datetime: 'bad-date',
      entryPrice: 2300,
      stopLoss: 2290, // invalid SL for Short
      exitPrice: 2310,
      pnl: -200,
      result: 'Loss',
      lot: -1,
      strategy: 'UnknownStrat',
    },
  ];
  const backtestTrades: Array<Record<string, unknown>> = [
    {
      id: 'bt1',
      accountId: 'acc_main',
      pair: 'NAS100',
      direction: 'Long',
      datetime: '2026-05-02T14:30',
      entryPrice: 18000,
      exitPrice: 18100,
      stopLoss: 17950,
      pnl: 250,
      result: 'Win',
      strategy: 'ICT Silver Bullet',
    },
  ];

  const audit = auditJournalDataQuality({ trades, backtestTrades, accounts, strategies });
  assert.equal(audit.totalChecked, 3);
  assert.equal(audit.cleanTradesCount, 1);
  assert.equal(audit.orphanCount, 1);
  assert.equal(audit.pnlMismatchCount, 1);
  assert.ok(audit.issues.some((i) => i.type === 'invalid_sl_direction' && i.severity === 'critical'));
  assert.ok(audit.issues.some((i) => i.type === 'invalid_datetime'));
  assert.ok(audit.issues.some((i) => i.type === 'invalid_lot'));

  const orphanFixed = repairOrphanedTradeAccounts(trades, new Set(['acc_main']), 'acc_main', '2026-05-10T00:00:00Z');
  assert.deepEqual(orphanFixed, ['t1']);
  assert.equal(trades[0].accountId, 'acc_main');

  const pnlFixed = repairMismatchedTradePnls(trades, '2026-05-10T00:00:00Z');
  assert.deepEqual(pnlFixed, ['t1']);
  assert.equal(trades[0].pnl, -120);
});
