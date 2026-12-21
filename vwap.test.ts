import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function loadVwapHelpersFromIndexHtml() {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');

  const tzStart = html.indexOf('const RP_TIMEZONES = [');
  const tzEnd = html.indexOf('const RP_MONTHS_TR =');
  const dtfStart = html.indexOf('const rpDtfCache = new Map();');
  const dtfEnd = html.indexOf('function rpResolveTimeToUnixSec(');
  const sessStart = html.indexOf('function parseRpFixedUtcOffsetMinutes(');
  const sessEnd = html.indexOf('function normalizeRpSessionParams(');
  const srcStart = html.indexOf('function getRpCandleSourcePrice(');
  const srcEnd = html.indexOf('function calcRpSmaSeries(');
  const offStart = html.indexOf('function applyRpSeriesOffset(');
  const offEnd = html.indexOf('function applyRpSlopeColors(');
  const vwapStart = html.indexOf('function isRpVwapHiddenForTf(');
  const vwapEnd = html.indexOf('function calcRpAtrSeries(');
  const tfPerStart = html.indexOf('function getRpTimeframePeriodSec(');
  const tfPerEnd = html.indexOf('function getRpBucketStartSec(');
  const normTfStart = html.indexOf('function normalizeRpTimeframe(');
  const normTfEnd = html.indexOf('function parseRpCsvData(');

  const sliceRanges: Array<[string, number, number]> = [
    ['tz', tzStart, tzEnd],
    ['dtf', dtfStart, dtfEnd],
    ['sess', sessStart, sessEnd],
    ['src', srcStart, srcEnd],
    ['off', offStart, offEnd],
    ['vwap', vwapStart, vwapEnd],
    ['tfPer', tfPerStart, tfPerEnd],
    ['normTf', normTfStart, normTfEnd],
  ];
  for (const [label, a, b] of sliceRanges) {
    assert.equal(a > 0 && b > a, true, `Failed to locate slice for ${label}`);
  }

  const code = [
    html.slice(tzStart, tzEnd),
    html.slice(dtfStart, dtfEnd),
    html.slice(sessStart, sessEnd),
    html.slice(srcStart, srcEnd),
    html.slice(offStart, offEnd),
    html.slice(normTfStart, normTfEnd),
    html.slice(tfPerStart, tfPerEnd),
    html.slice(vwapStart, vwapEnd),
    'return { isRpVwapHiddenForTf, calcRpVwapSeries, getRpSessionTimeParts, getRpCandleSourcePrice };',
  ].join('\n');

  const factory = new Function('getRpActiveTimeZone', 'RP_SESSION_TIMEZONES', code);
  return factory(() => 'UTC', []);
}

const helpers = loadVwapHelpersFromIndexHtml();
const utcSec = (iso: string) => Math.floor(Date.parse(iso) / 1000);

test('calcRpVwapSeries computes exact volume-weighted mean and weighted StDev bands', () => {
  const candles = [
    { time: utcSec('2026-10-05T10:00:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 2 },
    { time: utcSec('2026-10-05T10:05:00Z'), open: 110, high: 110, low: 110, close: 110, volume: 3 },
    { time: utcSec('2026-10-05T10:10:00Z'), open: 115, high: 115, low: 115, close: 115, volume: 5 },
  ];
  const res = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, { bandMult2: 2, bandMult3: 3, tzMode: 'UTC' });

  // Bar 0: mean = 100, sd = 0
  assert.equal(res.hasRealVolume, true);
  assert.equal(res.vwap[0].value, 100);
  assert.equal(res.upper[0].value, 100);
  assert.equal(res.lower[0].value, 100);

  // Bar 1: (100*2 + 110*3) / 5 = 106; var = (2*36 + 3*16)/5 = 24; sd = sqrt(24)
  assert.ok(Math.abs(res.vwap[1].value - 106) < 1e-10);
  assert.ok(Math.abs(res.upper[1].value - (106 + Math.sqrt(24))) < 1e-10);
  assert.ok(Math.abs(res.lower[1].value - (106 - Math.sqrt(24))) < 1e-10);

  // Bar 2: (200 + 330 + 575)/10 = 110.5; var = (2*110.25 + 3*0.25 + 5*20.25)/10 = 32.25; sd = sqrt(32.25)
  const sd2 = Math.sqrt(32.25);
  assert.ok(Math.abs(res.vwap[2].value - 110.5) < 1e-10);
  assert.ok(Math.abs(res.upper2[2].value - (110.5 + 2 * sd2)) < 1e-10);
  assert.ok(Math.abs(res.lower3[2].value - (110.5 - 3 * sd2)) < 1e-10);
});

test('calcRpVwapSeries supports Percentage band mode (TradingView Percentage)', () => {
  const candles = [
    { time: utcSec('2026-10-05T10:00:00Z'), open: 200, high: 200, low: 200, close: 200, volume: 10 },
    { time: utcSec('2026-10-05T10:05:00Z'), open: 200, high: 200, low: 200, close: 200, volume: 10 },
  ];
  const res = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, {
    bandsMode: 'pct',
    bandMult2: 2.5,
    bandMult3: 5,
    tzMode: 'UTC',
  });
  assert.equal(res.bandsMode, 'pct');
  assert.equal(res.vwap[1].value, 200);
  assert.equal(res.upper[1].value, 202);
  assert.equal(res.lower[1].value, 198);
  assert.equal(res.upper2[1].value, 205);
  assert.equal(res.lower3[1].value, 190);
});

test('calcRpVwapSeries resets cleanly across day/week/month/quarter/year/session anchors and tracks prevPeriods', () => {
  const candles = [
    // Q1 Jan 2026 (Monday)
    { time: utcSec('2026-01-05T02:00:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 10 }, // Asia
    { time: utcSec('2026-01-05T09:00:00Z'), open: 110, high: 110, low: 110, close: 110, volume: 10 }, // London
    // Next day Tue Jan 6
    { time: utcSec('2026-01-06T15:00:00Z'), open: 200, high: 200, low: 200, close: 200, volume: 10 }, // NY
    // Next week Mon Jan 12
    { time: utcSec('2026-01-12T10:00:00Z'), open: 300, high: 300, low: 300, close: 300, volume: 10 },
    // Next month Feb 2
    { time: utcSec('2026-02-02T10:00:00Z'), open: 400, high: 400, low: 400, close: 400, volume: 10 },
    // Next quarter Apr 1
    { time: utcSec('2026-04-01T10:00:00Z'), open: 500, high: 500, low: 500, close: 500, volume: 10 },
    // Next year Jan 4 2027
    { time: utcSec('2027-01-04T10:00:00Z'), open: 600, high: 600, low: 600, close: 600, volume: 10 },
  ];

  const dayRes = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(dayRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 0, 1, 2, 3, 4, 5]);
  // Day 1 starts fresh at 200 (zero bleed from Day 0's 105)
  assert.equal(dayRes.vwap[2].value, 200);
  // prevPeriods[0] records Day 0 close VWAP (105) across Day 1
  assert.equal(dayRes.prevPeriods[0].price, 105);

  const sessRes = helpers.calcRpVwapSeries(candles, 'session', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(sessRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 1, 2, 3, 4, 5, 6]);

  const weekRes = helpers.calcRpVwapSeries(candles, 'week', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(weekRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 0, 0, 1, 2, 3, 4]);

  const monthRes = helpers.calcRpVwapSeries(candles, 'month', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(monthRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 0, 0, 0, 1, 2, 3]);

  const quarterRes = helpers.calcRpVwapSeries(candles, 'quarter', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(quarterRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 0, 0, 0, 0, 1, 2]);

  const yearRes = helpers.calcRpVwapSeries(candles, 'year', 'close', 1, { tzMode: 'UTC' });
  assert.deepEqual(yearRes.vwap.map((p: { periodId: number }) => p.periodId), [0, 0, 0, 0, 0, 0, 1]);
});

test('calcRpVwapSeries supports custom anchorResetTime (e.g. 18:00 rollover)', () => {
  const candles = [
    { time: utcSec('2026-10-05T17:55:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 10 },
    { time: utcSec('2026-10-05T18:00:00Z'), open: 150, high: 150, low: 150, close: 150, volume: 10 },
    { time: utcSec('2026-10-06T09:00:00Z'), open: 170, high: 170, low: 170, close: 170, volume: 10 },
  ];
  const res = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, {
    tzMode: 'UTC',
    anchorResetTime: '18:00',
  });
  assert.deepEqual(res.vwap.map((p: { periodId: number }) => p.periodId), [0, 1, 1]);
  assert.equal(res.vwap[1].value, 150);
  assert.equal(res.vwap[2].value, 160);
});

test('calcRpVwapSeries handles zero-volume bars in real-volume feeds and missing-volume Forex feeds', () => {
  const realVolWithZeroBar = [
    { time: utcSec('2026-10-05T10:00:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 10 },
    { time: utcSec('2026-10-05T10:05:00Z'), open: 999, high: 999, low: 999, close: 999, volume: 0 },
  ];
  const r1 = helpers.calcRpVwapSeries(realVolWithZeroBar, 'day', 'close', 1, { tzMode: 'UTC' });
  assert.equal(r1.hasRealVolume, true);
  // Zero-volume bar must NOT pull VWAP away when real volume exists
  assert.equal(r1.vwap[1].value, 100);

  const noVolFeed = [
    { time: utcSec('2026-10-05T10:00:00Z'), open: 100, high: 100, low: 100, close: 100 },
    { time: utcSec('2026-10-05T10:05:00Z'), open: 120, high: 120, low: 120, close: 120 },
  ];
  const r2 = helpers.calcRpVwapSeries(noVolFeed, 'day', 'close', 1, { tzMode: 'UTC' });
  assert.equal(r2.hasRealVolume, false);
  assert.equal(r2.vwap[1].value, 110);
});

test('calcRpVwapSeries preserves periodId across bar offset and emits crossover signals only inside same period', () => {
  const candles = [
    { time: utcSec('2026-10-05T10:00:00Z'), open: 100, high: 102, low: 98, close: 99, volume: 10 },
    { time: utcSec('2026-10-05T10:05:00Z'), open: 99, high: 105, low: 99, close: 104, volume: 10 }, // cross above
    // New day resets below previous close — should NOT trigger fake crossover on reset bar
    { time: utcSec('2026-10-06T10:00:00Z'), open: 80, high: 81, low: 79, close: 80, volume: 10 },
  ];
  const res = helpers.calcRpVwapSeries(candles, 'day', 'hlc3', 1, {
    tzMode: 'UTC',
    offset: 1,
    colorMode: 'price',
    showCrossovers: true,
    upColor: '#10B981',
    downColor: '#F43F5E',
  });
  assert.equal(res.vwap.length, 2);
  assert.equal(res.vwap[0].time, candles[1].time);
  assert.equal(res.vwap[0].periodId, 0);
  assert.equal(res.signals.length, 1);
  assert.equal(res.signals[0].dir, 'up');
  assert.equal(res.signals[0].time, candles[1].time);
});

test('isRpVwapHiddenForTf hides VWAP on 1D/1W/1M when hideOnDwm is enabled', () => {
  assert.equal(helpers.isRpVwapHiddenForTf('M15', { hideOnDwm: true }), false);
  assert.equal(helpers.isRpVwapHiddenForTf('H4', { hideOnDwm: true }), false);
  assert.equal(helpers.isRpVwapHiddenForTf('D1', { hideOnDwm: true }), true);
  assert.equal(helpers.isRpVwapHiddenForTf('W1', { hideOnDwm: true }), true);
  assert.equal(helpers.isRpVwapHiddenForTf('MN1', { hideOnDwm: true }), true);
  assert.equal(helpers.isRpVwapHiddenForTf('D1', { hideOnDwm: false }), false);
});

test('calcRpVwapSeries falls back to equal weights on historical zero-volume days while keeping real volume on newer days', () => {
  const candles = [
    // Historical day 1: missing/zero volumes on all bars
    { time: utcSec('2026-10-01T10:00:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 0 },
    { time: utcSec('2026-10-01T10:05:00Z'), open: 120, high: 120, low: 120, close: 120, volume: 0 },
    // Newer day 2: real positive volumes + one zero-volume glitch bar
    { time: utcSec('2026-10-02T10:00:00Z'), open: 200, high: 200, low: 200, close: 200, volume: 5 },
    { time: utcSec('2026-10-02T10:05:00Z'), open: 999, high: 999, low: 999, close: 999, volume: 0 },
    { time: utcSec('2026-10-02T10:10:00Z'), open: 220, high: 220, low: 220, close: 220, volume: 5 },
  ];
  const res = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, { tzMode: 'UTC' });
  assert.equal(res.hasRealVolume, true);
  // Day 1 uses equal weight (100+120)/2 = 110 with StDev = 10 -> upper = 120, lower = 100
  assert.ok(Math.abs(res.vwap[1].value - 110) < 1e-10);
  assert.ok(Math.abs(res.upper[1].value - 120) < 1e-10);
  assert.ok(Math.abs(res.lower[1].value - 100) < 1e-10);
  // Day 2 ignores the 0-volume glitch bar (999) and stays 200, then averages 200 & 220 to 210
  assert.equal(res.vwap[3].value, 200);
  assert.ok(Math.abs(res.vwap[4].value - 210) < 1e-10);
});

test('calcRpVwapSeries keeps periodRanges within bounds across positive and negative offsets', () => {
  const candles = [
    { time: utcSec('2026-10-01T10:00:00Z'), open: 100, high: 100, low: 100, close: 100, volume: 5 },
    { time: utcSec('2026-10-01T10:05:00Z'), open: 105, high: 105, low: 105, close: 105, volume: 5 },
    { time: utcSec('2026-10-02T10:00:00Z'), open: 110, high: 110, low: 110, close: 110, volume: 5 },
    { time: utcSec('2026-10-02T10:05:00Z'), open: 115, high: 115, low: 115, close: 115, volume: 5 },
    { time: utcSec('2026-10-03T10:00:00Z'), open: 120, high: 120, low: 120, close: 120, volume: 5 },
  ];
  for (const offset of [2, -2]) {
    const res = helpers.calcRpVwapSeries(candles, 'day', 'close', 1, { tzMode: 'UTC', offset });
    assert.ok(res.vwap.length > 0);
    assert.ok(res.periodRanges.length > 0);
    for (const pr of res.periodRanges) {
      assert.ok(pr.startIdx >= 0 && pr.endIdx >= pr.startIdx && pr.endIdx < res.vwap.length);
      assert.ok(res.upper[pr.endIdx] !== undefined && res.lower[pr.endIdx] !== undefined);
    }
  }
});

test('isRpVwapHiddenForTf keeps VWAP visible on intraday candles when tf string is empty', () => {
  const intraday = [
    { time: utcSec('2026-10-01T10:00:00Z') },
    { time: utcSec('2026-10-01T10:15:00Z') },
    { time: utcSec('2026-10-01T10:30:00Z') },
  ];
  assert.equal(helpers.isRpVwapHiddenForTf('', { hideOnDwm: true }, intraday), false);
  const daily = [
    { time: utcSec('2026-10-01T00:00:00Z') },
    { time: utcSec('2026-10-02T00:00:00Z') },
    { time: utcSec('2026-10-03T00:00:00Z') },
  ];
  assert.equal(helpers.isRpVwapHiddenForTf('', { hideOnDwm: true }, daily), true);
});

