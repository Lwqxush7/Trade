import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTimeframeSwitchLogicalRange,
  computeJumpToStartRange,
  computeJumpToEndRange,
  shiftPriceRangeByDeltaPx,
  zoomPriceRangeAroundCenter,
} from './chart-viewport.ts';

function makeCandles(startSec: number, stepSec: number, count: number) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({ time: startSec + i * stepSec });
  }
  return out;
}

function mapTimestampToCandlesLogical(candles: Array<{ time: number }>, stepSec: number, t: number): number | null {
  if (candles.length === 0 || !Number.isFinite(t)) return null;
  if (t <= candles[0].time) return -0.5 + (t - candles[0].time) / stepSec;
  const lastIdx = candles.length - 1;
  const lastEnd = candles[lastIdx].time + stepSec;
  if (t >= lastEnd) return (lastIdx + 0.5) + (t - lastEnd) / stepSec;
  let lo = 0;
  let hi = lastIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= t) lo = mid + 1;
    else hi = mid - 1;
  }
  const idx = Math.max(0, hi);
  const t0 = candles[idx].time;
  const t0End = idx + 1 < candles.length ? Math.min(t0 + stepSec * 1.15, candles[idx + 1].time) : t0 + stepSec;
  if (t <= t0End) {
    return (idx - 0.5) + (t - t0) / Math.max(1, t0End - t0);
  }
  return idx + 0.5;
}

test('computeTimeframeSwitchLogicalRange preserves exact historical time window when switching 15m -> 5m and back', () => {
  const t0 = 1763000000;
  const c15m = makeCandles(t0, 900, 400); // 100 hours
  const c5m = makeCandles(t0, 300, 1200);

  // Viewing 15m from left edge of bar 120 to right edge of bar 200 (81 bars on 15m, 243 bars on 5m)
  const fromT = c15m[120].time;
  const toT = c15m[200].time + 900;
  const anchorT = (fromT + toT) / 2;

  const rangeOn5m = computeTimeframeSwitchLogicalRange({
    fromTimeSec: fromT,
    toTimeSec: toT,
    anchorTimeSec: anchorT,
    atRightEdge: false,
    rightPadBars: 0,
    nextCandlesLength: c5m.length,
    mapTimeToLogical: (t) => mapTimestampToCandlesLogical(c5m, 300, t),
  });
  assert.ok(rangeOn5m);
  // Expect exact 243-bar window starting at 359.5 (bar 360 left edge) and ending at 602.5 (bar 602 right edge)
  assert.equal(Math.round(rangeOn5m.to - rangeOn5m.from), 243);
  assert.ok(Math.abs(rangeOn5m.from - 359.5) < 0.01);
  assert.ok(Math.abs(rangeOn5m.to - 602.5) < 0.01);

  // Switching back from 5m to 1h (3600s) preserves center around anchorT and enforces >= 10 bars
  const c1h = makeCandles(t0, 3600, 100);
  const rangeOn1h = computeTimeframeSwitchLogicalRange({
    fromTimeSec: fromT,
    toTimeSec: toT,
    anchorTimeSec: anchorT,
    atRightEdge: false,
    rightPadBars: 0,
    nextCandlesLength: c1h.length,
    mapTimeToLogical: (t) => mapTimestampToCandlesLogical(c1h, 3600, t),
  });
  assert.ok(rangeOn1h);
  const center1h = (rangeOn1h.from + rangeOn1h.to) / 2;
  const expectedCenter1h = mapTimestampToCandlesLogical(c1h, 3600, anchorT)!;
  assert.ok(Math.abs(center1h - expectedCenter1h) < 0.01);
  assert.equal(Math.round(rangeOn1h.to - rangeOn1h.from), 20);
});

test('computeTimeframeSwitchLogicalRange keeps right-edge live replay anchored cleanly across timeframes', () => {
  const t0 = 1763000000;
  const c1h = makeCandles(t0, 3600, 50);
  const c15m = makeCandles(t0, 900, 200);

  const fromT = c1h[25].time - 1800; // 25h visible
  const toT = c1h[49].time + 3600 + 3600 * 6; // right edge + 6 bars padding
  const anchorT = (fromT + toT) / 2;

  const rangeOn15m = computeTimeframeSwitchLogicalRange({
    fromTimeSec: fromT,
    toTimeSec: toT,
    anchorTimeSec: anchorT,
    atRightEdge: true,
    rightPadBars: 6,
    nextCandlesLength: c15m.length,
    mapTimeToLogical: (t) => mapTimestampToCandlesLogical(c15m, 900, t),
  });
  assert.ok(rangeOn15m);
  assert.equal(rangeOn15m.to, 199 + 6);
  assert.ok(rangeOn15m.from > 50 && rangeOn15m.from < 120);
});

test('computeJumpToStartRange and computeJumpToEndRange preserve zoom span and jump cleanly', () => {
  const startR = computeJumpToStartRange(1374, { from: 500, to: 580 });
  assert.deepEqual(startR, { from: -2, to: 78 });

  const endR = computeJumpToEndRange(1374, { from: 500, to: 580 });
  assert.deepEqual(endR, { from: 1297, to: 1377 });

  assert.equal(computeJumpToStartRange(0, null), null);
  assert.equal(computeJumpToEndRange(0, null), null);
});

test('shiftPriceRangeByDeltaPx and zoomPriceRangeAroundCenter move and zoom price bounds smoothly', () => {
  const movedDown = shiftPriceRangeByDeltaPx({ minValue: 25000, maxValue: 25200 }, 50, 500);
  assert.deepEqual(movedDown, { minValue: 25020, maxValue: 25220 });

  const movedUp = shiftPriceRangeByDeltaPx({ minValue: 25000, maxValue: 25200 }, -100, 500);
  assert.deepEqual(movedUp, { minValue: 24960, maxValue: 25160 });

  const zoomedOut = zoomPriceRangeAroundCenter({ minValue: 25000, maxValue: 25200 }, 40);
  assert.equal((zoomedOut.minValue + zoomedOut.maxValue) / 2, 25100);
  assert.ok((zoomedOut.maxValue - zoomedOut.minValue) > 200);

  const zoomedIn = zoomPriceRangeAroundCenter({ minValue: 25000, maxValue: 25200 }, -40);
  assert.equal((zoomedIn.minValue + zoomedIn.maxValue) / 2, 25100);
  assert.ok((zoomedIn.maxValue - zoomedIn.minValue) < 200);
});
