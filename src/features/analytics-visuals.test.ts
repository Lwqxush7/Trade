import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHoldingDurationBuckets,
  computeRiskBucketMatrix,
  computeRollingTrendSeries,
  filterTradesByPeriod,
  resolveHoldMinutes,
  type AnalyticsTradeLike,
} from './analytics-visuals.ts';

const SAMPLE: AnalyticsTradeLike[] = [
  { id: '1', date: '2026-04-01', entryTime: '2026-04-01T10:00:00Z', closeTime: '2026-04-01T10:10:00Z', result: 'Win', pnl: 220, rMultiple: 2.2 },
  { id: '2', date: '2026-04-05', entryTime: '2026-04-05T10:00:00Z', closeTime: '2026-04-05T10:45:00Z', result: 'Loss', pnl: -100, rMultiple: -1.0 },
  { id: '3', date: '2026-04-08', entryTime: '2026-04-08T10:00:00Z', closeTime: '2026-04-08T12:30:00Z', result: 'Win', pnl: 340, rMultiple: 3.4 },
  { id: '4', date: '2026-04-10', durationMinutes: 300, result: 'Win', pnl: 150, rMultiple: 1.5 },
  { id: '5', date: '2026-04-11', result: 'Open', pnl: 0 },
];

test('resolveHoldMinutes & computeHoldingDurationBuckets categorize trades accurately', () => {
  assert.equal(resolveHoldMinutes(SAMPLE[0]), 10);
  assert.equal(resolveHoldMinutes(SAMPLE[3]), 300);

  const buckets = computeHoldingDurationBuckets(SAMPLE);
  const lt15 = buckets.find((b) => b.key === 'lt15');
  const gt4h = buckets.find((b) => b.key === 'gt4h');
  assert.equal(lt15?.count, 1);
  assert.equal(lt15?.netPnl, 220);
  assert.equal(gt4h?.count, 1);
  assert.equal(gt4h?.netPnl, 150);
});

test('computeRiskBucketMatrix distributes closed trades into R spectrum buckets', () => {
  const matrix = computeRiskBucketMatrix(SAMPLE);
  const totalCount = matrix.reduce((acc, m) => acc + m.count, 0);
  assert.equal(totalCount, 4);
  assert.equal(matrix.find((m) => m.key === 'r_ge_3')?.count, 1);
  assert.equal(matrix.find((m) => m.key === 'r_neg15_05')?.count, 1);
});

test('computeRollingTrendSeries and filterTradesByPeriod return clean windows', () => {
  const now = Date.parse('2026-04-12T00:00:00Z');
  const last7 = filterTradesByPeriod(SAMPLE, '7d', now);
  assert.equal(last7.length, 4);

  const rolling = computeRollingTrendSeries(SAMPLE, 3);
  assert.equal(rolling.sampleCount, 4);
  assert.equal(rolling.expectancySeries.length, 4);
  assert.ok(rolling.currentWinRate > 0);
});
