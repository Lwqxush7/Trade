import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkspaceSeries } from './workspace-series.ts';

const now = new Date(2026, 11, 21, 12);
test('orders closed trades and normalizes results', () => {
  const points = buildWorkspaceSeries([
    { datetime: '2026-12-21', result: 'Loss', pnl: 40 },
    { datetime: '2026-12-20', result: 'Win', pnl: -100 },
    { datetime: '2026-12-21', result: 'Open', pnl: 500 },
    { datetime: '2026-12-21', result: 'BE', pnl: 12 }
  ], '7d', now);
  assert.deepEqual(points.map(p => p.value), [0, 100, 60, 60]);
});
test('respects period boundaries and ignores invalid dates', () => {
  const trades = [
    { datetime: '2026-12-14', pnl: 10 },
    { datetime: '2026-12-15', pnl: 20 },
    { datetime: '2026-12-22', pnl: 30 },
    { datetime: 'invalid', pnl: 99 }
  ];
  assert.deepEqual(buildWorkspaceSeries(trades, '7d', now).map(p => p.value), [0, 20]);
  assert.deepEqual(buildWorkspaceSeries(trades, 'all', now).map(p => p.value), [0, 10, 30, 60]);
});
test('empty and open-only journals have no series', () => {
  assert.deepEqual(buildWorkspaceSeries([], 'all', now), []);
  assert.deepEqual(buildWorkspaceSeries([{ status: 'OPEN', datetime: '2026-12-21' }], 'all', now), []);
});
