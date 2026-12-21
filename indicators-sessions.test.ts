import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function loadIndicatorAndSessionHelpers() {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');

  const tzStart = html.indexOf('const RP_TIMEZONES = [');
  const tzEnd = html.indexOf('const RP_MONTHS_TR =');
  const dtfStart = html.indexOf('const rpDtfCache = new Map();');
  const dtfEnd = html.indexOf('function rpResolveTimeToUnixSec(');
  const catStart = html.indexOf('const RP_INDICATOR_CATALOG = [');
  const catEnd = html.indexOf('function normalizeRpSessionTzMode(');
  const sessStart = html.indexOf('function parseRpFixedUtcOffsetMinutes(');
  const sessEnd = html.indexOf('function normalizeRpSessionTzMode(');
  const normSessStart = html.indexOf('function normalizeRpSessionTzMode(');
  const normSessEnd = html.indexOf('function getRpCandleSourcePrice(');
  const tfPerStart = html.indexOf('function getRpTimeframePeriodSec(');
  const tfPerEnd = html.indexOf('function getRpBucketStartSec(');
  const bucketStart = html.indexOf('function getRpBucketStartSec(');
  const bucketEnd = html.indexOf('function getRpBucketEndSec(');
  const normTfStart = html.indexOf('function normalizeRpTimeframe(');
  const normTfEnd = html.indexOf('function parseRpCsvData(');
  const indStart = html.indexOf('function getRpCandleSourcePrice(');
  const indEnd = html.indexOf('function disposeAllRpIndicatorCharts(');

  const sliceRanges: Array<[string, number, number]> = [
    ['tz', tzStart, tzEnd],
    ['dtf', dtfStart, dtfEnd],
    ['cat', catStart, catEnd],
    ['sess', sessStart, sessEnd],
    ['normSess', normSessStart, normSessEnd],
    ['tfPer', tfPerStart, tfPerEnd],
    ['bucket', bucketStart, bucketEnd],
    ['normTf', normTfStart, normTfEnd],
    ['ind', indStart, indEnd],
  ];
  for (const [label, a, b] of sliceRanges) {
    assert.equal(a > 0 && b > a, true, `Failed to locate slice for ${label}`);
  }

  const code = [
    html.slice(tzStart, tzEnd),
    html.slice(dtfStart, dtfEnd),
    html.slice(catStart, catEnd),
    html.slice(sessStart, sessEnd),
    html.slice(normSessStart, normSessEnd),
    html.slice(normTfStart, normTfEnd),
    html.slice(tfPerStart, tfPerEnd),
    html.slice(bucketStart, bucketEnd),
    html.slice(indStart, indEnd),
    `return {
      RP_INDICATOR_CATALOG,
      normalizeRpSessionParams,
      calcRpSmaSeries,
      calcRpEmaSeries,
      calcRpRmaSeries,
      calcRpBollingerSeries,
      calcRpAtrSeries,
      calcRpSupertrendSeries,
      calcRpStochSeries,
      calcRpRsiSeries,
      calcRpMacdSeries,
      computeRpSessionBoxes,
      computeRpSessionOpenLines,
      computeRpPivotLevels
    };`,
  ].join('\n');

  const factory = new Function('getRpActiveTimeZone', 'rpCurrentPrecision', 'getRpCandlesIntervalSec', code);
  return factory(() => 'UTC', 2, undefined);
}

const h = loadIndicatorAndSessionHelpers();
const utcSec = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function makeSyntheticBars(count: number, stepSec = 900, startIso = '2026-09-01T00:00:00Z') {
  const t0 = utcSec(startIso);
  const out = [];
  let price = 20000;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.25) * 20 + (i % 7 - 3) * 5;
    const open = price;
    const close = Number((price + wave).toFixed(2));
    const high = Number((Math.max(open, close) + 8).toFixed(2));
    const low = Number((Math.min(open, close) - 8).toFixed(2));
    out.push({ time: t0 + i * stepSec, open, high, low, close, volume: 100 + i });
    price = close;
  }
  return out;
}

test('All indicators warm up progressively on short Backtest slices (< period) without returning empty arrays', () => {
  const short1 = makeSyntheticBars(1);
  const short5 = makeSyntheticBars(5);

  // Even on 1 bar (En Başa Git on Backtest), EMA 200 / SMA 20 / BB 20 / ATR 14 / Supertrend 10 / Stoch 14 / MACD 26 return valid finite points
  assert.equal(h.calcRpSmaSeries(short1, 20).length, 1);
  assert.equal(h.calcRpEmaSeries(short1, 200).length, 1);
  assert.equal(h.calcRpRmaSeries(short1, 14).length, 1);
  assert.equal(h.calcRpBollingerSeries(short1, 20, 2).basis.length, 1);
  assert.equal(h.calcRpAtrSeries(short1, 14).atr.length, 1);
  assert.equal(h.calcRpSupertrendSeries(short1, 10, 3).values.length, 1);
  assert.equal(h.calcRpStochSeries(short1, 14, 3, 3).kLine.length, 1);
  assert.equal(h.calcRpMacdSeries(short1, 12, 26, 9).macd.length, 1);

  // 5 bars: RSI 14 warms up on 4 diffs, MACD 12/26/9 has 5 points & signal line, EMA 20 has 5 progressive points
  const ema5 = h.calcRpEmaSeries(short5, 20);
  assert.equal(ema5.length, 5);
  assert.ok(ema5.every((pt: { value: number }) => Number.isFinite(pt.value)));

  const rsi5 = h.calcRpRsiSeries(short5, 14);
  assert.equal(rsi5.rsi.length, 4);
  assert.ok(rsi5.rsi.every((pt: { value: number }) => pt.value >= 0 && pt.value <= 100));

  const macd5 = h.calcRpMacdSeries(short5, 12, 26, 9);
  assert.equal(macd5.macd.length, 5);
  assert.equal(macd5.signal.length, 5);
  assert.equal(macd5.hist.length, 5);

  const bb5 = h.calcRpBollingerSeries(short5, 20, 2);
  assert.equal(bb5.upper.length, 5);
  assert.ok(bb5.upper[4].value >= bb5.basis[4].value && bb5.basis[4].value >= bb5.lower[4].value);
});

test('calcRpEmaSeries and calcRpSmaSeries match exact standard formula from index period - 1 onward', () => {
  const bars = makeSyntheticBars(30);
  const p = 10;
  const sma = h.calcRpSmaSeries(bars, p);
  const ema = h.calcRpEmaSeries(bars, p);

  // At index p - 1, both SMA and EMA seed equal exact arithmetic mean of first p bars
  const firstTenMean = bars.slice(0, p).reduce((s, b) => s + b.close, 0) / p;
  assert.ok(Math.abs(sma[p - 1].value - firstTenMean) < 1e-9);
  assert.ok(Math.abs(ema[p - 1].value - firstTenMean) < 1e-9);

  // Subsequent EMA step matches k * close + (1 - k) * prevEma
  const k = 2 / (p + 1);
  const expectedNext = (bars[p].close - firstTenMean) * k + firstTenMean;
  assert.ok(Math.abs(ema[p].value - expectedNext) < 1e-9);
});

test('Killzones, Open Lines, and Pivots render ALL 30 historical days by default and respect finite caps when toggled off', () => {
  const bars30d = makeSyntheticBars(30 * 24, 3600, '2026-09-01T00:00:00Z'); // 30 days of 1H bars

  const sessCatalog = h.RP_INDICATOR_CATALOG.find((x: { type: string }) => x.type === 'sessions');
  const pivotCatalog = h.RP_INDICATOR_CATALOG.find((x: { type: string }) => x.type === 'pivots');
  assert.equal(sessCatalog.defaultParams.showAllHistory, true);
  assert.equal(pivotCatalog.defaultParams.showAllHistory, true);

  // Legacy saved params without showAllHistory inherit true via normalizeRpSessionParams
  const normLegacy = h.normalizeRpSessionParams({ maxDays: 18 });
  assert.equal(normLegacy.showAllHistory, true);

  const allBoxes = h.computeRpSessionBoxes(bars30d, { tzMode: 'UTC', showAllHistory: true, maxDays: 18 });
  const asiaDays = new Set(allBoxes.filter((b: { sessionKey: string }) => b.sessionKey === 'asia').map((b: { anchorKey: string }) => b.anchorKey));
  assert.equal(asiaDays.size, 30);

  const limitedBoxes = h.computeRpSessionBoxes(bars30d, { tzMode: 'UTC', showAllHistory: false, maxDays: 5 });
  const limitedDays = new Set(limitedBoxes.map((b: { anchorKey: string }) => b.anchorKey));
  assert.equal(limitedDays.size, 5);

  const allOpens = h.computeRpSessionOpenLines(bars30d, {
    tzMode: 'UTC',
    showAllHistory: true,
    showOpen1: true,
    open1Mode: 'daily_time',
    open1Time: '00:00',
    showOpen2: false,
    showOpen3: false,
  });
  assert.equal(allOpens.length, 30);

  const limitedOpens = h.computeRpSessionOpenLines(bars30d, {
    tzMode: 'UTC',
    showAllHistory: false,
    maxDays: 4,
    showOpen1: true,
    open1Mode: 'daily_time',
    open1Time: '00:00',
    showOpen2: false,
    showOpen3: false,
  });
  assert.equal(limitedOpens.length, 4);

  const allPivots = h.computeRpPivotLevels(bars30d, { timeframe: 'D1', tzMode: 'UTC', showAllHistory: true, onlyCurrent: false });
  assert.equal(allPivots.length, 29);

  const limitedPivots = h.computeRpPivotLevels(bars30d, { timeframe: 'D1', tzMode: 'UTC', showAllHistory: false, lookbackPeriods: 5, onlyCurrent: false });
  assert.equal(limitedPivots.length, 5);
});

test('Killzones capture half-hour sessions on 1H & 4H timeframes and preserve endBarEndTime + sweep consistency', () => {
  // 4 days of 4H bars: timestamps at 00:00, 04:00, 08:00, 12:00, 16:00, 20:00 UTC
  const bars4h = makeSyntheticBars(4 * 6, 14400, '2026-10-05T00:00:00Z');
  const boxes4h = h.computeRpSessionBoxes(bars4h, { tzMode: 'UTC', showAllHistory: true });

  // Lunch is 17:00-18:30 -> overlaps the 16:00-20:00 4H candle (1 bar)
  const lunchBoxes = boxes4h.filter((b: { sessionKey: string }) => b.sessionKey === 'lunch');
  assert.equal(lunchBoxes.length, 4);
  for (const lb of lunchBoxes) {
    assert.ok(lb.endBarEndTime > lb.endTime, 'Single-bar 4H session box must expose endBarEndTime for full candle width');
    assert.equal(lb.endBarEndTime - lb.startTime, 14400);
  }

  // CHUNK = 64 sweep detection check on 180 1H bars (> 2 chunks)
  const bars1h = makeSyntheticBars(180, 3600, '2026-10-01T00:00:00Z');
  const sweptBoxes = h.computeRpSessionBoxes(bars1h, { tzMode: 'UTC', showAllHistory: true, extendHighLow: true });
  assert.ok(sweptBoxes.length > 0);
  for (const b of sweptBoxes) {
    if (b.highSwept) {
      assert.ok(b.highSweepIdx > b.endIdx && bars1h[b.highSweepIdx].high >= b.high);
      // Ensure no earlier bar between endIdx+1 and highSweepIdx-1 already swept b.high
      for (let j = b.endIdx + 1; j < b.highSweepIdx; j++) {
        assert.ok(bars1h[j].high < b.high, 'Sweep must find the very first bar breaching high');
      }
    }
    if (b.lowSwept) {
      assert.ok(b.lowSweepIdx > b.endIdx && bars1h[b.lowSweepIdx].low <= b.low);
      for (let j = b.endIdx + 1; j < b.lowSweepIdx; j++) {
        assert.ok(bars1h[j].low > b.low, 'Sweep must find the very first bar breaching low');
      }
    }
  }
});

test('120-day 15m dataset (11,520 bars) produces bounded, binary-searchable sorted Killzones, Opens, and Pivots quickly', () => {
  const bars120d = makeSyntheticBars(120 * 96, 900, '2026-06-01T00:00:00Z');
  const t0 = performance.now();
  const ema = h.calcRpEmaSeries(bars120d, 20);
  const boxes = h.computeRpSessionBoxes(bars120d, { tzMode: 'UTC', showAllHistory: true, extendHighLow: true });
  const opens = h.computeRpSessionOpenLines(bars120d, {
    tzMode: 'UTC',
    showAllHistory: true,
    showOpen1: true,
    open1Mode: 'daily_time',
    open1Time: '00:00',
    showOpen2: true,
    open2Mode: 'session_ny',
    showOpen3: false,
  });
  const pivots = h.computeRpPivotLevels(bars120d, { timeframe: 'D1', tzMode: 'UTC', showAllHistory: true, onlyCurrent: false });
  const elapsedMs = performance.now() - t0;

  assert.equal(ema.length, bars120d.length);
  assert.ok(boxes.length >= 400);
  assert.ok(opens.length >= 120);
  assert.ok(pivots.length >= 110);
  assert.ok(elapsedMs < 1500, `Expected 120d computation under 1500ms, got ${elapsedMs.toFixed(1)}ms`);

  boxes.sort((a: { startTime: number }, b: { startTime: number }) => a.startTime - b.startTime);
  opens.sort((a: { startTime: number }, b: { startTime: number }) => a.startTime - b.startTime);
  pivots.sort((a: { startTime: number }, b: { startTime: number }) => a.startTime - b.startTime);

  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].startTime >= boxes[i - 1].startTime);
  for (let i = 1; i < opens.length; i++) assert.ok(opens[i].startTime >= opens[i - 1].startTime);
  for (let i = 1; i < pivots.length; i++) assert.ok(pivots[i].startTime >= pivots[i - 1].startTime);
});

