import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTrailingConsecutiveLosses,
  evaluateRiskGuardAlerts,
  normalizeRiskGuardSettings,
} from './risk-guard.ts';

test('normalizeRiskGuardSettings preserves backwards-compatible defaults', () => {
  const def = normalizeRiskGuardSettings(undefined);
  assert.equal(def.enabled, true);
  assert.equal(def.dailyLossWarnPct, 80);
  assert.equal(def.maxDdWarnPct, 80);
  assert.equal(def.consecutiveLossTrigger, 3);
  assert.equal(def.endOfDayHour, 17);
});

test('computeTrailingConsecutiveLosses stops at latest Win or BE', () => {
  const trades = [
    { id: '1', result: 'Win', pnl: 200, datetime: '2026-12-09T09:00' },
    { id: '2', result: 'Loss', pnl: -100, datetime: '2026-12-09T10:00' },
    { id: '3', result: 'Loss', pnl: -100, datetime: '2026-12-09T11:00' },
    { id: '4', result: 'Loss', pnl: -100, datetime: '2026-12-09T12:00' },
  ];
  assert.equal(computeTrailingConsecutiveLosses(trades), 3);

  trades.push({ id: '5', result: 'Win', pnl: 150, datetime: '2026-12-09T13:00' });
  assert.equal(computeTrailingConsecutiveLosses(trades), 0);
});

test('evaluateRiskGuardAlerts triggers 80% daily loss, max DD, max trades, consecutive losses, and end-of-day review', () => {
  const dateKey = '2026-12-09';
  const trades = [
    { id: '1', result: 'Loss', pnl: -150, datetime: `${dateKey}T10:00` },
    { id: '2', result: 'Loss', pnl: -150, datetime: `${dateKey}T11:00` },
    { id: '3', result: 'Loss', pnl: -120, datetime: `${dateKey}T12:00` },
  ];
  const evalMock: any = {
    dailyStatus: 'warn',
    dailyLossUsedPctOfLimit: 84,
    drawdownStatus: 'warn',
    drawdownUsedPctOfLimit: 81,
  };
  const res = evaluateRiskGuardAlerts({
    trades,
    propEval: evalMock,
    goals: { dailyMaxTrades: 2 },
    todayPlan: null,
    settings: { consecutiveLossTrigger: 3, dailyLossWarnPct: 80, maxDdWarnPct: 80, endOfDayHour: 17 },
    dateKey,
    now: new Date(2026, 11, 9, 18, 30),
  });

  const ids = res.alerts.map((a) => a.id);
  assert.ok(ids.includes('daily_loss_warn'));
  assert.ok(ids.includes('max_dd_warn'));
  assert.ok(ids.includes('daily_max_trades'));
  assert.ok(ids.includes('consecutive_losses'));
  assert.ok(ids.includes('missing_plan'));
  assert.ok(ids.includes('missing_review'));
  assert.equal(res.highestSeverity, 'critical');
});
