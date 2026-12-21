import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWeeklyDigest,
  computeGoalsProgress,
  normalizeUserGoals,
  getMonSunWeekBounds,
} from './overview-goals.ts';

test('getMonSunWeekBounds resolves Monday through Sunday correctly across mid-week and Sunday', () => {
  // 2026-12-09 is Wednesday -> Mon 2026-12-07 .. Sun 2026-12-13
  const wed = new Date(2026, 11, 9, 12, 0, 0);
  const bWed = getMonSunWeekBounds(wed);
  assert.equal(bWed.weekStartKey, '2026-12-07');
  assert.equal(bWed.weekEndKey, '2026-12-13');

  // 2026-12-13 is Sunday -> same Mon 2026-12-07 .. Sun 2026-12-13
  const sun = new Date(2026, 11, 13, 20, 0, 0);
  const bSun = getMonSunWeekBounds(sun);
  assert.equal(bSun.weekStartKey, '2026-12-07');
  assert.equal(bSun.weekEndKey, '2026-12-13');
});

test('computeWeeklyDigest filters current Mon-Sun closed trades and computes net P&L, avg R, extremes, and discipline', () => {
  const ref = new Date(2026, 11, 9, 12, 0, 0);
  const trades = [
    // Prior week (ignored)
    { id: 't0', pair: 'EURUSD', result: 'Win', pnl: 500, rMultiple: 2, datetime: '2026-12-06T15:00' },
    // Open trade in week (ignored)
    { id: 't_open', pair: 'XAUUSD', result: 'Open', pnl: 0, datetime: '2026-12-08T10:00' },
    // Closed trades in week 2026-12-07 .. 2026-12-13
    { id: 't1', pair: 'XAUUSD', result: 'Win', pnl: 820, rMultiple: 2.05, disciplineScore: 100, datetime: '2026-12-07T09:30' },
    { id: 't2', pair: 'NAS100', result: 'Loss', pnl: 300, rMultiple: -1.0, disciplineScore: 60, datetime: '2026-12-08T14:15' },
    { id: 't3', pair: 'EURUSD', result: 'BE', pnl: 0, rMultiple: 0, disciplineScore: 80, datetime: '2026-12-09T11:00' },
  ];

  const digest = computeWeeklyDigest(trades, { referenceDate: ref });
  assert.equal(digest.closedCount, 3);
  assert.equal(digest.wins, 1);
  assert.equal(digest.losses, 1);
  assert.equal(digest.breakevens, 1);
  // getNormalizedSignedPnl turns Loss pnl=300 into -300 -> net = 820 - 300 = 520
  assert.equal(digest.netPnl, 520);
  assert.equal(digest.avgR, 0.35);
  assert.equal(digest.bestTrade?.pair, 'XAUUSD');
  assert.equal(digest.bestTrade?.pnl, 820);
  assert.equal(digest.worstTrade?.pair, 'NAS100');
  assert.equal(digest.worstTrade?.pnl, -300);
  assert.equal(digest.avgDisciplinePct, 80);
});

test('normalizeUserGoals & computeGoalsProgress handle empty/partial values and threshold flags cleanly', () => {
  assert.deepEqual(normalizeUserGoals(undefined), {
    monthlyPnlTarget: null,
    dailyMaxTrades: null,
    disciplineTargetPct: null,
  });

  const goals = normalizeUserGoals({
    monthlyPnlTarget: '4000',
    dailyMaxTrades: 2,
    disciplineTargetPct: 85,
  });
  assert.deepEqual(goals, {
    monthlyPnlTarget: 4000,
    dailyMaxTrades: 2,
    disciplineTargetPct: 85,
  });

  const ref = new Date(2026, 11, 9, 12, 0, 0);
  const trades = [
    { id: 'm1', result: 'Win', pnl: 1500, disciplineScore: 90, datetime: '2026-12-02T10:00' },
    { id: 'd1', result: 'Win', pnl: 500, disciplineScore: 80, datetime: '2026-12-09T09:00' },
    { id: 'd2', result: 'Loss', pnl: -200, disciplineScore: 70, datetime: '2026-12-09T11:00' },
    { id: 'd3', result: 'Open', pnl: 0, datetime: '2026-12-09T14:00' },
  ];

  const progress = computeGoalsProgress(trades, goals, ref);
  assert.equal(progress.monthlyNetPnl, 1800);
  assert.equal(progress.monthlyProgressPct, 45);
  assert.equal(progress.todayTradeCount, 3);
  assert.equal(progress.dailyExceeded, true);
  assert.equal(progress.avgDisciplinePct, 80);
  assert.equal(progress.disciplineMet, false);
});
