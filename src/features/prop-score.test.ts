import test from 'node:test';
import assert from 'node:assert/strict';
import { computePropScore, PROP_SCORE_AXES, PROP_SCORE_MIN_TRADES } from './prop-score.ts';

function makeClosedTrade(idx: number, result: 'Win' | 'Loss' | 'BE', pnl: number, disciplineScore = 85) {
  const day = String(1 + (idx % 12)).padStart(2, '0');
  return {
    id: `t_${idx}`,
    datetime: `2026-11-${day}T14:00`,
    pair: 'EURUSD',
    direction: 'Long',
    result,
    pnl,
    disciplineScore,
  };
}

test('computePropScore returns insufficient when closed trades < 10', () => {
  const few = [
    makeClosedTrade(0, 'Win', 200),
    makeClosedTrade(1, 'Loss', -100),
    { id: 'open_1', result: 'Open', pnl: 0, datetime: '2026-11-05T10:00' },
  ];
  const res = computePropScore(few, { startingBalance: 10000 });
  assert.equal(res.sufficient, false);
  if (!res.sufficient) {
    assert.equal(res.closedCount, 2);
    assert.equal(res.minRequired, PROP_SCORE_MIN_TRADES);
    assert.match(res.reason, /en az 10/i);
  }
});

test('computePropScore calculates all 6 axes and composite score deterministically', () => {
  const trades = [
    makeClosedTrade(0, 'Win', 300, 90),
    makeClosedTrade(1, 'Win', 250, 95),
    makeClosedTrade(2, 'Loss', -100, 80),
    makeClosedTrade(3, 'Win', 220, 90),
    makeClosedTrade(4, 'Loss', -110, 85),
    makeClosedTrade(5, 'Win', 280, 90),
    makeClosedTrade(6, 'Win', 260, 100),
    makeClosedTrade(7, 'Loss', -90, 85),
    makeClosedTrade(8, 'Win', 240, 95),
    makeClosedTrade(9, 'Win', 250, 90),
  ];
  const res = computePropScore(trades, { startingBalance: 10000 });
  assert.equal(res.sufficient, true);
  if (res.sufficient) {
    assert.equal(res.closedCount, 10);
    assert.ok(res.totalScore >= 75 && res.totalScore <= 100);
    assert.equal(res.tierLabel, 'Güçlü');
    for (const ax of PROP_SCORE_AXES) {
      assert.ok(res.axes[ax.id] >= 0 && res.axes[ax.id] <= 100);
    }
    assert.equal(res.rawStats.hasChecklistData, true);
  }
});

test('PROP_SCORE_AXES weights sum cleanly to 1.0', () => {
  const sum = PROP_SCORE_AXES.reduce((a, b) => a + b.weight, 0);
  assert.ok(Math.abs(sum - 1.0) < 1e-9);
});
