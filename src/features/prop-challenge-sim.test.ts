import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROP_SIM_MIN_TRADES,
  runPropChallengeSimulation,
  runPropChallengeSimulationChunked,
} from './prop-challenge-sim.ts';

test('runPropChallengeSimulation rejects fewer than 20 closed trades', () => {
  const few = Array.from({ length: 12 }, (_, i) => ({
    id: `t_${i}`,
    result: i % 2 === 0 ? 'Win' : 'Loss',
    pnl: i % 2 === 0 ? 150 : -100,
    datetime: `2026-11-${String(1 + i).padStart(2, '0')}T10:00`,
  }));
  const res = runPropChallengeSimulation({ trades: few });
  assert.equal(res.sufficient, false);
  if (!res.sufficient) {
    assert.equal(res.closedCount, 12);
    assert.equal(res.minRequired, PROP_SIM_MIN_TRADES);
  }
});

test('runPropChallengeSimulation is strictly deterministic for identical seeds', () => {
  const trades = Array.from({ length: 24 }, (_, i) => ({
    id: `t_${i}`,
    result: i % 3 === 0 ? 'Loss' : 'Win',
    pnl: i % 3 === 0 ? -100 : 180,
    datetime: `2026-11-${String(1 + Math.floor(i / 2)).padStart(2, '0')}T14:00`,
  }));
  const account = {
    startingBalance: 10000,
    profitTargetPct: 10,
    dailyMaxLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'trailing' as const,
    minTradingDays: 4,
    consistencyThresholdPct: 40,
  };
  const run1 = runPropChallengeSimulation({ trades, account, iterations: 400, seed: 98765 });
  const run2 = runPropChallengeSimulation({ trades, account, iterations: 400, seed: 98765 });
  assert.deepEqual(run1, run2);
  assert.equal(run1.sufficient, true);
  if (run1.sufficient) {
    assert.ok(run1.passProbPct > 50);
    assert.ok(run1.avgDaysToPass !== null && run1.avgDaysToPass >= 4);
  }
});

test('runPropChallengeSimulationChunked matches synchronous result identically', async () => {
  const returns = Array.from({ length: 25 }, (_, i) => (i % 3 === 0 ? -1.0 : 1.7));
  const syncRes = runPropChallengeSimulation({
    tradeReturnPcts: returns,
    iterations: 600,
    seed: 4242,
  });
  const chunkedRes = await runPropChallengeSimulationChunked(
    { tradeReturnPcts: returns, iterations: 600, seed: 4242 },
    { chunkSize: 150 }
  );
  assert.deepEqual(chunkedRes, syncRes);
});
