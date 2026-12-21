export interface CandleLike {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface FairValueGapZone {
  dir: 'bull' | 'bear';
  startTime: number;
  originTime: number;
  endTime: number | null;
  top: number;
  bottom: number;
  mitigated: boolean;
  mitigatedTime: number | null;
}

export interface MarketStructureBreak {
  type: 'BOS' | 'CHoCH';
  dir: 'bull' | 'bear';
  fromTime: number;
  toTime: number;
  price: number;
}

export interface VolumeProfileBin {
  low: number;
  high: number;
  mid: number;
  vol: number;
}

export interface SessionVolumeProfileBox {
  periodKey: string;
  startTime: number;
  endTime: number;
  minPrice: number;
  maxPrice: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  maxBinVol: number;
  bins: VolumeProfileBin[];
}

export interface IndicatorComboPreset {
  id: string;
  name: string;
  builtin?: boolean;
  indicators: Array<{ type: string; params?: Record<string, any> }>;
}

export const BUILTIN_INDICATOR_PRESETS: IndicatorComboPreset[] = [
  {
    id: 'preset_ict_killzone',
    name: 'ICT Killzone & SMC',
    builtin: true,
    indicators: [
      { type: 'sessions' },
      { type: 'fvg' },
      { type: 'structure' },
      { type: 'vwap', params: { anchor: 'day', showBands: true } },
    ],
  },
  {
    id: 'preset_trend_ema_rsi_atr',
    name: 'Trend EMA + RSI + ATR',
    builtin: true,
    indicators: [
      { type: 'ema', params: { period: 20, showSecondMa: true, secondPeriod: 50 } },
      { type: 'rsi', params: { period: 14 } },
      { type: 'atr', params: { period: 14 } },
    ],
  },
  {
    id: 'preset_svp_vwap_bb',
    name: 'SVP + Bollinger + VWAP',
    builtin: true,
    indicators: [
      { type: 'svp' },
      { type: 'bb', params: { period: 20, stdDev: 2 } },
      { type: 'vwap', params: { anchor: 'day' } },
    ],
  },
];

export function calcFairValueGaps(
  candles: CandleLike[],
  params: {
    showBullish?: boolean;
    showBearish?: boolean;
    showMitigated?: boolean;
    minGapPct?: number;
    maxZones?: number;
  } = {}
): FairValueGapZone[] {
  if (!Array.isArray(candles) || candles.length < 3) return [];
  const showBull = params.showBullish !== false;
  const showBear = params.showBearish !== false;
  const showMitigated = Boolean(params.showMitigated);
  const minGapPct = Math.max(0, Number(params.minGapPct) || 0) / 100;
  const maxZones = Math.max(10, Math.min(250, Number(params.maxZones) || 80));

  const zones: FairValueGapZone[] = [];

  for (let i = 2; i < candles.length; i++) {
    const c0 = candles[i - 2];
    const c2 = candles[i];
    if (!c0 || !c2) continue;

    // Bullish FVG: c2.low > c0.high
    if (showBull && c2.low > c0.high) {
      const bottom = c0.high;
      const top = c2.low;
      const refPrice = c0.close || bottom || 1;
      if ((top - bottom) / Math.abs(refPrice) >= minGapPct) {
        let mitigated = false;
        let mitigatedTime: number | null = null;
        for (let j = i + 1; j < candles.length; j++) {
          if (candles[j].low <= bottom) {
            mitigated = true;
            mitigatedTime = candles[j].time;
            break;
          }
        }
        if (!mitigated || showMitigated) {
          zones.push({
            dir: 'bull',
            startTime: candles[i - 1].time,
            originTime: c2.time,
            endTime: mitigated ? mitigatedTime : null,
            top,
            bottom,
            mitigated,
            mitigatedTime,
          });
        }
      }
    }

    // Bearish FVG: c2.high < c0.low
    if (showBear && c2.high < c0.low) {
      const bottom = c2.high;
      const top = c0.low;
      const refPrice = c0.close || top || 1;
      if ((top - bottom) / Math.abs(refPrice) >= minGapPct) {
        let mitigated = false;
        let mitigatedTime: number | null = null;
        for (let j = i + 1; j < candles.length; j++) {
          if (candles[j].high >= top) {
            mitigated = true;
            mitigatedTime = candles[j].time;
            break;
          }
        }
        if (!mitigated || showMitigated) {
          zones.push({
            dir: 'bear',
            startTime: candles[i - 1].time,
            originTime: c2.time,
            endTime: mitigated ? mitigatedTime : null,
            top,
            bottom,
            mitigated,
            mitigatedTime,
          });
        }
      }
    }
  }

  return zones.slice(-maxZones);
}

export function calcMarketStructure(
  candles: CandleLike[],
  params: {
    swingLen?: number;
    showBos?: boolean;
    showChoch?: boolean;
    maxBreaks?: number;
  } = {}
): { breaks: MarketStructureBreak[] } {
  const n = Array.isArray(candles) ? candles.length : 0;
  const len = Math.max(2, Math.min(25, Math.round(Number(params.swingLen) || 5)));
  if (n < len * 2 + 2) return { breaks: [] };

  const showBos = params.showBos !== false;
  const showChoch = params.showChoch !== false;
  const maxBreaks = Math.max(10, Math.min(200, Number(params.maxBreaks) || 60));

  let activeHigh: { time: number; price: number } | null = null;
  let activeLow: { time: number; price: number } | null = null;
  let bias: -1 | 0 | 1 = 0;

  const breaks: MarketStructureBreak[] = [];

  for (let i = len * 2; i < n; i++) {
    // Pivot confirmed at candidate index p = i - len using only candles [0..i]
    const p = i - len;
    const cand = candles[p];
    let isPivotHigh = true;
    let isPivotLow = true;
    for (let k = p - len; k <= p + len; k++) {
      if (k === p) continue;
      if (candles[k].high >= cand.high) isPivotHigh = false;
      if (candles[k].low <= cand.low) isPivotLow = false;
      if (!isPivotHigh && !isPivotLow) break;
    }
    if (isPivotHigh) {
      activeHigh = { time: cand.time, price: cand.high };
    }
    if (isPivotLow) {
      activeLow = { time: cand.time, price: cand.low };
    }

    const bar = candles[i];
    if (activeHigh && bar.close > activeHigh.price) {
      const kind: 'BOS' | 'CHoCH' = bias === -1 ? 'CHoCH' : 'BOS';
      if ((kind === 'BOS' && showBos) || (kind === 'CHoCH' && showChoch)) {
        breaks.push({
          type: kind,
          dir: 'bull',
          fromTime: activeHigh.time,
          toTime: bar.time,
          price: activeHigh.price,
        });
      }
      bias = 1;
      activeHigh = null;
    } else if (activeLow && bar.close < activeLow.price) {
      const kind: 'BOS' | 'CHoCH' = bias === 1 ? 'CHoCH' : 'BOS';
      if ((kind === 'BOS' && showBos) || (kind === 'CHoCH' && showChoch)) {
        breaks.push({
          type: kind,
          dir: 'bear',
          fromTime: activeLow.time,
          toTime: bar.time,
          price: activeLow.price,
        });
      }
      bias = -1;
      activeLow = null;
    }
  }

  return { breaks: breaks.slice(-maxBreaks) };
}

function getTzDayKey(unixSec: number, tzMode: string): string {
  const dt = new Date(unixSec * 1000);
  if (!tzMode || tzMode === 'UTC') {
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tzMode === 'chart' ? undefined : tzMode,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
  }
}

export function calcSessionVolumeProfile(
  candles: CandleLike[],
  params: {
    bins?: number;
    valueAreaPct?: number;
    maxPeriods?: number;
    tzMode?: string;
  } = {}
): SessionVolumeProfileBox[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const binCount = Math.max(8, Math.min(64, Math.round(Number(params.bins) || 24)));
  const vaRatio = Math.max(0.1, Math.min(0.95, (Number(params.valueAreaPct) || 70) / 100));
  const maxPeriods = Math.max(1, Math.min(20, Math.round(Number(params.maxPeriods) || 8)));
  const tzMode = params.tzMode || 'UTC';

  const groups: Array<{ key: string; bars: CandleLike[] }> = [];
  let curKey = '';
  let curBars: CandleLike[] = [];

  for (const c of candles) {
    if (!c || !Number.isFinite(c.time)) continue;
    const key = getTzDayKey(c.time, tzMode);
    if (key !== curKey) {
      if (curBars.length > 0) groups.push({ key: curKey, bars: curBars });
      curKey = key;
      curBars = [c];
    } else {
      curBars.push(c);
    }
  }
  if (curBars.length > 0) groups.push({ key: curKey, bars: curBars });

  const recentGroups = groups.slice(-maxPeriods);
  const profiles: SessionVolumeProfileBox[] = [];

  for (const grp of recentGroups) {
    const bars = grp.bars;
    if (bars.length === 0) continue;
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (const b of bars) {
      if (b.low < minPrice) minPrice = b.low;
      if (b.high > maxPrice) maxPrice = b.high;
    }
    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) continue;

    const step = (maxPrice - minPrice) / binCount;
    const bins: VolumeProfileBin[] = Array.from({ length: binCount }, (_, idx) => {
      const low = minPrice + idx * step;
      const high = low + step;
      return { low, high, mid: (low + high) / 2, vol: 0 };
    });

    let totalVol = 0;
    for (const b of bars) {
      const rawVol = Number(b.volume);
      const barVol = Number.isFinite(rawVol) && rawVol > 0 ? rawVol : Math.max(1e-6, b.high - b.low);
      const startBin = Math.max(0, Math.min(binCount - 1, Math.floor((b.low - minPrice) / step)));
      const endBin = Math.max(startBin, Math.min(binCount - 1, Math.floor((b.high - minPrice) / step)));
      const span = endBin - startBin + 1;
      const share = barVol / span;
      for (let bi = startBin; bi <= endBin; bi++) {
        bins[bi].vol += share;
      }
      totalVol += barVol;
    }

    let pocIdx = 0;
    let maxBinVol = 0;
    for (let i = 0; i < bins.length; i++) {
      if (bins[i].vol > maxBinVol) {
        maxBinVol = bins[i].vol;
        pocIdx = i;
      }
    }

    // Expand outward from POC until Value Area target volume reached
    let vaLowIdx = pocIdx;
    let vaHighIdx = pocIdx;
    let accumVol = bins[pocIdx].vol;
    const targetVaVol = totalVol * vaRatio;

    while (accumVol < targetVaVol && (vaLowIdx > 0 || vaHighIdx < binCount - 1)) {
      const upVol = vaHighIdx < binCount - 1 ? bins[vaHighIdx + 1].vol : -1;
      const dnVol = vaLowIdx > 0 ? bins[vaLowIdx - 1].vol : -1;
      if (upVol >= dnVol && vaHighIdx < binCount - 1) {
        vaHighIdx++;
        accumVol += bins[vaHighIdx].vol;
      } else if (vaLowIdx > 0) {
        vaLowIdx--;
        accumVol += bins[vaLowIdx].vol;
      } else {
        break;
      }
    }

    profiles.push({
      periodKey: grp.key,
      startTime: bars[0].time,
      endTime: bars[bars.length - 1].time,
      minPrice,
      maxPrice,
      pocPrice: bins[pocIdx].mid,
      vahPrice: bins[vaHighIdx].high,
      valPrice: bins[vaLowIdx].low,
      maxBinVol,
      bins,
    });
  }

  return profiles;
}
