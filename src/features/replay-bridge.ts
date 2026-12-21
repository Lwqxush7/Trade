export interface ReplayCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface ReplayTradeInput {
  id?: string;
  pair?: string;
  direction?: string;
  datetime?: string;
  timeframe?: string;
  entryPrice?: number | string | null;
  exitPrice?: number | string | null;
  stopLoss?: number | string | null;
  takeProfit?: number | string | null;
}

export interface ReplayTargetPreview {
  pair: string;
  direction: 'Buy' | 'Sell';
  entry: number | null;
  sl: number | null;
  tp: number | null;
}

export interface ReplayResolution {
  status: 'ok' | 'no_data' | 'pair_mismatch' | 'out_of_range';
  tf: string;
  index: number;
  candleTime: number | null;
  notice: string;
  preview: ReplayTargetPreview;
}

export interface ReplayHostApi {
  switchTabToChart: () => void;
  getLoadedPair: () => string;
  getCandlesByTf: () => Map<string, ReplayCandle[]>;
  getFlatCandles: () => ReplayCandle[];
  getActiveTf: () => string;
  restoreFromCache: () => Promise<boolean>;
  switchTimeframe: (tf: string) => void;
  jumpToIndex: (index: number) => void;
  applyTradePreview: (preview: ReplayTargetPreview) => void;
  scrollToTime: (timeSec: number) => void;
}

export function normalizeReplayPair(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().toUpperCase();
  if (s.includes(':')) s = s.split(':').pop() || '';
  return s.replace(/[\/\\\s]/g, '').replace(/\.P$/i, '');
}

export function normalizeReplayTf(raw: unknown): string {
  const s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return 'M15';
  const map: Record<string, string> = {
    '1': 'M1', '1M': 'M1', M1: 'M1', '1DK': 'M1',
    '3': 'M3', '3M': 'M3', M3: 'M3',
    '5': 'M5', '5M': 'M5', M5: 'M5',
    '15': 'M15', '15M': 'M15', M15: 'M15',
    '30': 'M30', '30M': 'M30', M30: 'M30',
    '60': 'H1', '1H': 'H1', H1: 'H1',
    '120': 'H2', '2H': 'H2', H2: 'H2',
    '240': 'H4', '4H': 'H4', H4: 'H4',
    D: 'D1', '1D': 'D1', D1: 'D1',
    W: 'W1', '1W': 'W1', W1: 'W1',
    MN: 'MN1', MN1: 'MN1', '1MO': 'MN1',
  };
  return map[s] || s;
}

export function parseTradeDatetimeToSec(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  const isoMatch = s.match(
    /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?([Zz]|[+-]\d{2}:?\d{2})?)?$/
  );
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const hour = isoMatch[4] ? Number(isoMatch[4]) : 0;
    const min = isoMatch[5] ? Number(isoMatch[5]) : 0;
    const sec = isoMatch[6] ? Number(isoMatch[6]) : 0;
    const tz = isoMatch[7];
    if (tz) {
      const normalized = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}${tz}`;
      const ms = Date.parse(normalized);
      return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
    }
    return Math.floor(Date.UTC(year, month - 1, day, hour, min, sec) / 1000);
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}

function toFiniteNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function findNearestCandleIndex(candles: ReadonlyArray<ReplayCandle>, targetSec: number): number {
  if (!Array.isArray(candles) || candles.length === 0) return -1;
  let lo = 0;
  let hi = candles.length - 1;
  if (targetSec <= candles[0].time) return 0;
  if (targetSec >= candles[hi].time) return hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time === targetSec) return mid;
    if (candles[mid].time < targetSec) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(0, Math.min(candles.length - 1, hi));
}

export function resolveTradeReplayTarget(
  trade: ReplayTradeInput,
  candlesByTf: ReadonlyMap<string, ReplayCandle[]> | null | undefined,
  flatCandles: ReadonlyArray<ReplayCandle>,
  loadedPair: string,
  activeTf: string = 'M15'
): ReplayResolution {
  const tradePair = normalizeReplayPair(trade.pair) || 'SEMBOl';
  const normLoadedPair = normalizeReplayPair(loadedPair);
  const targetTf = normalizeReplayTf(trade.timeframe || activeTf);
  const direction: 'Buy' | 'Sell' = String(trade.direction || '').toLowerCase() === 'short' ? 'Sell' : 'Buy';
  const entry = toFiniteNum(trade.entryPrice);
  const sl = toFiniteNum(trade.stopLoss);
  const tp = toFiniteNum(trade.takeProfit) ?? toFiniteNum(trade.exitPrice);

  const preview: ReplayTargetPreview = {
    pair: tradePair,
    direction,
    entry,
    sl,
    tp,
  };

  let chosenTf = targetTf;
  let candles: ReadonlyArray<ReplayCandle> = [];

  if (candlesByTf && candlesByTf.size > 0) {
    if (candlesByTf.has(targetTf)) {
      candles = candlesByTf.get(targetTf) || [];
    } else {
      const firstKey = candlesByTf.keys().next().value;
      if (firstKey) {
        chosenTf = firstKey;
        candles = candlesByTf.get(firstKey) || [];
      }
    }
  } else if (Array.isArray(flatCandles) && flatCandles.length > 0) {
    candles = flatCandles;
  }

  if (candles.length === 0) {
    return {
      status: 'no_data',
      tf: chosenTf,
      index: -1,
      candleTime: null,
      notice: `${tradePair} (${targetTf}) işlemini Replay'de açmak için Chart sekmesine ${tradePair} mum CSV verisi yükleyin. Giriş/SL/TP seviyeleri hazırlandı.`,
      preview,
    };
  }

  if (normLoadedPair && tradePair && normLoadedPair !== tradePair) {
    return {
      status: 'pair_mismatch',
      tf: chosenTf,
      index: -1,
      candleTime: null,
      notice: `Grafikte şu an ${normLoadedPair} yüklü. ${tradePair} işlemini görmek için ${tradePair} CSV verisi yükleyin.`,
      preview,
    };
  }

  const targetSec = parseTradeDatetimeToSec(trade.datetime);
  if (targetSec === null) {
    const idx = Math.max(0, candles.length - 1);
    return {
      status: 'out_of_range',
      tf: chosenTf,
      index: idx,
      candleTime: candles[idx].time,
      notice: `${tradePair} tarih/saati eşleştirilemedi; son mumda pozisyon önizlemesi açıldı.`,
      preview,
    };
  }

  const firstTime = candles[0].time;
  const lastTime = candles[candles.length - 1].time;
  const outside = targetSec < firstTime - 86400 || targetSec > lastTime + 86400;
  const idx = findNearestCandleIndex(candles, targetSec);

  if (outside) {
    return {
      status: 'out_of_range',
      tf: chosenTf,
      index: idx,
      candleTime: candles[idx]?.time ?? null,
      notice: `İşlem tarihi (${trade.datetime?.slice(0, 16) || ''}) yüklü CSV aralığının dışında; en yakın mum (${chosenTf}) ve fiyat seviyeleri açıldı.`,
      preview,
    };
  }

  const tfNote = chosenTf !== targetTf ? ` (${targetTf} yerine mevcut ${chosenTf} kullanıldı)` : '';
  return {
    status: 'ok',
    tf: chosenTf,
    index: idx,
    candleTime: candles[idx]?.time ?? null,
    notice: `${tradePair} ${direction === 'Buy' ? 'Long' : 'Short'} işlemi Replay'e yüklendi${tfNote}.`,
    preview,
  };
}

export function renderReplayBridgeNotice(message: string, tone: 'info' | 'warning' | 'success' = 'info'): void {
  const wrap = document.getElementById('rp-chart-card');
  if (!wrap) return;
  let banner = document.getElementById('pjReplayNotice');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'pjReplayNotice';
    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:10px;margin-bottom:10px;font-size:0.82rem;font-weight:700;';
    const toolbar = document.getElementById('rp-toolbar');
    if (toolbar && toolbar.parentNode) {
      toolbar.parentNode.insertBefore(banner, toolbar);
    } else {
      wrap.prepend(banner);
    }
  }
  const palette = tone === 'warning'
    ? 'border:1px solid rgba(251,191,36,0.45);background:rgba(251,191,36,0.12);color:var(--text-main);'
    : tone === 'success'
      ? 'border:1px solid rgba(85,229,177,0.45);background:rgba(85,229,177,0.12);color:var(--text-main);'
      : 'border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.12);color:var(--text-main);';
  banner.style.cssText = `display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:10px;margin-bottom:10px;font-size:0.82rem;font-weight:700;${palette}`;
  banner.replaceChildren();
  const span = document.createElement('span');
  span.textContent = message;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.className = 'global-filter-reset-btn';
  closeBtn.style.padding = '2px 8px';
  closeBtn.addEventListener('click', () => {
    if (banner) banner.style.display = 'none';
  });
  banner.append(span, closeBtn);
}

export async function openTradeInReplay(
  trade: ReplayTradeInput | null | undefined,
  api: ReplayHostApi,
  showToastFn?: (msg: string, type?: string) => void
): Promise<ReplayResolution | null> {
  if (!trade) return null;
  api.switchTabToChart();

  const byTf = api.getCandlesByTf();
  const flat = api.getFlatCandles();
  if ((!byTf || byTf.size === 0) && (!flat || flat.length === 0)) {
    try {
      await api.restoreFromCache();
    } catch {
      // Cache empty
    }
  }

  const res = resolveTradeReplayTarget(
    trade,
    api.getCandlesByTf(),
    api.getFlatCandles(),
    api.getLoadedPair(),
    api.getActiveTf()
  );

  api.applyTradePreview(res.preview);

  if (res.status === 'no_data' || res.status === 'pair_mismatch') {
    renderReplayBridgeNotice(res.notice, 'warning');
    showToastFn?.(res.notice, 'info');
    return res;
  }

  if (res.tf && res.tf !== api.getActiveTf() && api.getCandlesByTf().has(res.tf)) {
    api.switchTimeframe(res.tf);
  }

  if (res.index >= 0) {
    api.jumpToIndex(res.index);
    if (res.candleTime !== null) {
      api.scrollToTime(res.candleTime);
    }
  }

  renderReplayBridgeNotice(res.notice, res.status === 'ok' ? 'success' : 'warning');
  showToastFn?.(res.notice, res.status === 'ok' ? 'success' : 'info');
  return res;
}
