import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePositionLotSize,
  calculatePropDrawdownBuffer,
  calculateRiskRewardExpectancy,
} from './calculators.ts';

test('calculatePositionLotSize computes exact lot sizing and rejects invalid inputs', () => {
  const res = calculatePositionLotSize({
    balance: 100000,
    riskPct: 1,
    stopDistance: 20,
    valuePerUnitPerLot: 10,
  });
  assert.equal(res.valid, true);
  assert.equal(res.riskAmount, 1000);
  assert.equal(res.lots, 5);
  assert.equal(res.miniLots, 50);
  assert.equal(res.microLots, 500);

  const bad = calculatePositionLotSize({
    balance: 0,
    riskPct: 1,
    stopDistance: 10,
    valuePerUnitPerLot: 10,
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
});

test('calculateRiskRewardExpectancy computes expectancy, breakeven win rate, and net R projection', () => {
  const res = calculateRiskRewardExpectancy({
    winRatePct: 50,
    avgWinR: 2,
    avgLossR: 1,
    tradeCount: 100,
  });
  assert.equal(res.valid, true);
  assert.equal(res.expectancyR, 0.5);
  assert.equal(res.breakevenWinRatePct, 33.3);
  assert.equal(res.projectedNetR, 50);
  assert.equal(res.edgePositive, true);
  assert.equal(res.profitFactorEstimate, 2);

  const neg = calculateRiskRewardExpectancy({
    winRatePct: 20,
    avgWinR: 1,
    avgLossR: 1,
    tradeCount: 50,
  });
  assert.equal(neg.valid, true);
  assert.equal(neg.edgePositive, false);
  assert.ok(neg.expectancyR < 0);
});

test('calculatePropDrawdownBuffer distinguishes static vs trailing floors and flags breaches', () => {
  const stat = calculatePropDrawdownBuffer({
    startBalance: 100000,
    currentBalance: 104000,
    highWaterMark: 106000,
    maxDdPct: 10,
    dailyLossPct: 5,
    todayPnl: -1000,
    mode: 'static',
  });
  assert.equal(stat.valid, true);
  assert.equal(stat.breachFloor, 90000);
  assert.equal(stat.remainingTotalBuffer, 14000);
  assert.equal(stat.remainingDailyBuffer, 4000);
  assert.equal(stat.status, 'ok');

  const tr = calculatePropDrawdownBuffer({
    startBalance: 100000,
    currentBalance: 96500,
    highWaterMark: 106000,
    maxDdPct: 10,
    dailyLossPct: 5,
    todayPnl: -4200,
    mode: 'trailing',
  });
  assert.equal(tr.valid, true);
  assert.equal(tr.breachFloor, 96000);
  assert.equal(tr.remainingTotalBuffer, 500);
  assert.equal(tr.remainingDailyBuffer, 800);
  assert.equal(tr.status, 'warn');
});
