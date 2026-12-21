import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBacktestSessionGroups,
  computeJournalSummaryStats,
  computeTradeNetBreakdown,
  getWeekDaysForDate,
  matchCoachTradeReferences,
  normalizeSessionBucket,
} from './workspace-visuals.ts';

test('normalizeSessionBucket maps TR/EN session names cleanly', () => {
  assert.equal(normalizeSessionBucket('New York'), 'NY');
  assert.equal(normalizeSessionBucket('NY'), 'NY');
  assert.equal(normalizeSessionBucket('Londra'), 'London');
  assert.equal(normalizeSessionBucket('London'), 'London');
  assert.equal(normalizeSessionBucket('Asya'), 'Asia');
  assert.equal(normalizeSessionBucket('Overlap'), 'Overlap');
  assert.equal(normalizeSessionBucket(''), 'Diğer');
});

test('computeJournalSummaryStats calculates net pnl, win rate, and avg R accurately', () => {
  const trades = [
    { result: 'Win', pnl: 300, rMultiple: 2.0 },
    { result: 'Loss', pnl: 100, rMultiple: -1.0 },
    { result: 'BE', pnl: 0, rMultiple: 0 },
  ];
  const stats = computeJournalSummaryStats(trades);
  assert.equal(stats.totalTrades, 3);
  assert.equal(stats.wins, 1);
  assert.equal(stats.losses, 1);
  assert.equal(stats.be, 1);
  assert.equal(stats.netPnl, 200);
  assert.equal(stats.winRatePct, 50);
  assert.equal(stats.avgR, 0.33);
});

test('computeTradeNetBreakdown handles gross, commission, and swap fields consistently', () => {
  const tr = { result: 'Win', pnl: 245.5, grossPnl: 255, commission: 7.5, swap: -2 };
  const br = computeTradeNetBreakdown(tr);
  assert.equal(br.hasCosts, true);
  assert.equal(br.grossPnl, 255);
  assert.equal(br.commission, 7.5);
  assert.equal(br.swap, -2);
  assert.equal(br.netPnl, 245.5);

  const simple = computeTradeNetBreakdown({ result: 'Win', pnl: 100 });
  assert.equal(simple.hasCosts, false);
  assert.equal(simple.grossPnl, 100);
});

test('getWeekDaysForDate yields Monday through Sunday containing anchor date', () => {
  // 2026-04-15 is a Wednesday
  const slots = getWeekDaysForDate(new Date(2026, 3, 15), new Date(2026, 3, 15));
  assert.equal(slots.length, 7);
  assert.equal(slots[0].dateKey, '2026-04-13');
  assert.equal(slots[0].weekdayLabel, 'Pzt');
  assert.equal(slots[2].isToday, true);
  assert.equal(slots[6].dateKey, '2026-04-19');
  assert.equal(slots[6].weekdayLabel, 'Paz');
});

test('buildBacktestSessionGroups groups strictly backtest trades by strategy and pair', () => {
  const bt = [
    { id: 'b1', pair: 'eurusd', strategy: 'FVG', result: 'Win', pnl: 200, datetime: '2026-04-01T10:00' },
    { id: 'b2', pair: 'EURUSD', strategy: 'FVG', result: 'Loss', pnl: 100, datetime: '2026-04-02T10:00' },
    { id: 'b3', pair: 'XAUUSD', strategy: 'ORB', result: 'Win', pnl: 300, datetime: '2026-04-03T10:00' },
  ];
  const groups = buildBacktestSessionGroups(bt);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].pair, 'EURUSD');
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].netPnl, 100);
  assert.deepEqual(groups[0].equitySeries, [200, 100]);
  assert.equal(groups[0].profitFactor, '2.00');
});

test('matchCoachTradeReferences safely matches trade pairs and prioritizes exact dates', () => {
  const trades = [
    { id: 't1', pair: 'EURUSD', result: 'Win', pnl: 180, datetime: '2026-04-10T10:00' },
    { id: 't2', pair: 'EURUSD', result: 'Loss', pnl: 120, datetime: '2026-04-14T10:00' },
    { id: 't3', pair: 'XAUUSD', result: 'Win', pnl: 340, datetime: '2026-04-12T10:00' },
  ];
  const matched = matchCoachTradeReferences(
    'Özellikle 2026-04-14 tarihindeki EURUSD işleminde ve XAUUSD kurulumunda sabırlı kaldın.',
    trades
  );
  assert.equal(matched.length, 2);
  assert.equal(matched[0].id, 't2');
  assert.equal(matched[1].id, 't3');
});
