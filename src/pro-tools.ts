export interface MonteCarloInput {
  startingBalance?: number;
  winRatePct?: number;
  avgWinR?: number;
  avgLossR?: number;
  riskPctPerTrade?: number;
  numTrades?: number;
  iterations?: number;
  propTargetPct?: number;
  propMaxDdPct?: number;
  seed?: number;
}

export interface MonteCarloResult {
  iterations: number;
  numTrades: number;
  startingBalance: number;
  labels: string[];
  p10Curve: number[];
  p50Curve: number[];
  p90Curve: number[];
  ruinProbPct: number;
  targetPassProbPct: number;
  profitProbPct: number;
  expectancyR: number;
  medianFinalBalance: number;
  p10FinalBalance: number;
  p90FinalBalance: number;
  worstMaxDdPct: number;
  medianMaxDdPct: number;
  maxConsecLossesAvg: number;
}

export interface MonteCarloVerdict {
  level: 'positive' | 'caution' | 'risk';
  badge: string;
  headline: string;
  detail: string;
}

export function buildMonteCarloVerdict(result: MonteCarloResult, propTargetPct = 10, propMaxDdPct = 10): MonteCarloVerdict {
  const expSign = result.expectancyR >= 0 ? '+' : '';
  const expText = `${expSign}${result.expectancyR.toFixed(2)}R`;
  const medianDelta = result.medianFinalBalance - result.startingBalance;
  const medianSign = medianDelta >= 0 ? '+' : '-';
  const medianPct = result.startingBalance > 0
    ? ((medianDelta / result.startingBalance) * 100).toFixed(1)
    : '0.0';

  if (result.expectancyR <= 0 || result.ruinProbPct >= 35) {
    return {
      level: 'risk',
      badge: 'Yüksek Risk',
      headline: `Beklenti ${expText} · İhlal / Batma riski %${result.ruinProbPct.toFixed(1)}`,
      detail: `${result.numTrades} işlem sonunda %${propMaxDdPct} maksimum düşüş limitini aşma ihtimali yüksek. İşlem başı riski düşürmeyi veya R:R / kazanma oranını iyileştirmeyi deneyin.`,
    };
  }
  if (result.targetPassProbPct >= 65 && result.ruinProbPct <= 15) {
    return {
      level: 'positive',
      badge: 'Güçlü Senaryo',
      headline: `Hedefe ulaşma şansı %${result.targetPassProbPct.toFixed(1)} · Beklenti ${expText}`,
      detail: `${result.numTrades} işlemde kârda bitirme olasılığı %${result.profitProbPct.toFixed(1)}, beklenen getiri ${medianSign}%${Math.abs(Number(medianPct))}. Risk dengesi %${propTargetPct} hedefi için elverişli görünüyor.`,
    };
  }
  return {
    level: 'caution',
    badge: 'Dengeli / Dikkatli',
    headline: `Kârda bitirme %${result.profitProbPct.toFixed(1)} · Hedef şansı %${result.targetPassProbPct.toFixed(1)}`,
    detail: `İşlem başı beklenti ${expText}. Ortalama en kötü düşüş %${result.medianMaxDdPct.toFixed(1)} civarında; üst üste ${Math.round(result.maxConsecLossesAvg)} kayıp serisine karşı risk yönetimini koruyun.`,
  };
}

function createMulberry32(seed: number): () => number {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getPercentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = (sortedAsc.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  const frac = idx - lo;
  return sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac;
}

export function runMonteCarloSimulation(input: MonteCarloInput = {}): MonteCarloResult {
  const startingBalance = Number.isFinite(Number(input.startingBalance)) && Number(input.startingBalance) > 0
    ? Number(input.startingBalance)
    : 10000;
  const winRatePct = Math.max(0, Math.min(100, Number.isFinite(Number(input.winRatePct)) ? Number(input.winRatePct) : 50));
  const winProb = winRatePct / 100;
  const avgWinR = Math.max(0.05, Number.isFinite(Number(input.avgWinR)) ? Math.abs(Number(input.avgWinR)) : 2.0);
  const avgLossR = Math.max(0.05, Number.isFinite(Number(input.avgLossR)) ? Math.abs(Number(input.avgLossR)) : 1.0);
  const riskPctPerTrade = Math.max(0.05, Math.min(25, Number.isFinite(Number(input.riskPctPerTrade)) ? Number(input.riskPctPerTrade) : 1.0));
  const numTrades = Math.max(5, Math.min(500, Math.round(Number(input.numTrades) || 100)));
  const iterations = Math.max(50, Math.min(5000, Math.round(Number(input.iterations) || 1000)));
  const propTargetPct = Math.max(0.5, Number.isFinite(Number(input.propTargetPct)) ? Number(input.propTargetPct) : 10);
  const propMaxDdPct = Math.max(0.5, Number.isFinite(Number(input.propMaxDdPct)) ? Number(input.propMaxDdPct) : 10);
  const rand = createMulberry32(Number.isFinite(Number(input.seed)) ? Number(input.seed) : 20261203);

  const stepSnapshots: number[][] = Array.from({ length: numTrades + 1 }, () => new Array<number>(iterations));
  const maxDdPcts: number[] = new Array<number>(iterations);
  const finalBals: number[] = new Array<number>(iterations);
  let ruinCount = 0;
  let targetPassCount = 0;
  let maxConsecLossSum = 0;

  const targetEquity = startingBalance * (1 + propTargetPct / 100);
  const riskFrac = riskPctPerTrade / 100;

  for (let iter = 0; iter < iterations; iter++) {
    let equity = startingBalance;
    let peak = startingBalance;
    let maxDd = 0;
    let consecLoss = 0;
    let maxConsecLoss = 0;
    let breachedDd = false;
    let passedBeforeBreach = false;

    stepSnapshots[0][iter] = startingBalance;

    for (let step = 1; step <= numTrades; step++) {
      if (equity > 0) {
        const riskUsd = equity * riskFrac;
        const isWin = rand() < winProb;
        if (isWin) {
          equity += riskUsd * avgWinR;
          consecLoss = 0;
        } else {
          equity = Math.max(0, equity - riskUsd * avgLossR);
          consecLoss++;
          if (consecLoss > maxConsecLoss) maxConsecLoss = consecLoss;
        }
      }
      if (equity > peak) peak = equity;
      const ddFromStartPct = ((startingBalance - equity) / startingBalance) * 100;
      const ddFromPeakPct = peak > 0 ? ((peak - equity) / peak) * 100 : 100;
      const effectiveDdPct = Math.max(ddFromPeakPct, ddFromStartPct);
      if (effectiveDdPct > maxDd) maxDd = effectiveDdPct;

      if (!passedBeforeBreach && !breachedDd) {
        if (effectiveDdPct >= propMaxDdPct || equity <= 0) {
          breachedDd = true;
        } else if (equity >= targetEquity) {
          passedBeforeBreach = true;
        }
      }
      stepSnapshots[step][iter] = equity;
    }

    if (breachedDd) ruinCount++;
    if (passedBeforeBreach) targetPassCount++;
    maxDdPcts[iter] = maxDd;
    finalBals[iter] = equity;
    maxConsecLossSum += maxConsecLoss;
  }

  const labels: string[] = [];
  const p10Curve: number[] = [];
  const p50Curve: number[] = [];
  const p90Curve: number[] = [];

  for (let s = 0; s <= numTrades; s++) {
    labels.push(s === 0 ? 'Başlangıç' : `#${s}`);
    const col = stepSnapshots[s].slice().sort((a, b) => a - b);
    p10Curve.push(Number(getPercentile(col, 0.1).toFixed(2)));
    p50Curve.push(Number(getPercentile(col, 0.5).toFixed(2)));
    p90Curve.push(Number(getPercentile(col, 0.9).toFixed(2)));
  }

  const sortedFinals = finalBals.slice().sort((a, b) => a - b);
  const sortedDds = maxDdPcts.slice().sort((a, b) => a - b);
  const profitCount = finalBals.filter((b) => b > startingBalance).length;
  const expectancyR = winProb * avgWinR - (1 - winProb) * avgLossR;

  return {
    iterations,
    numTrades,
    startingBalance: Number(startingBalance.toFixed(2)),
    labels,
    p10Curve,
    p50Curve,
    p90Curve,
    ruinProbPct: Number(((ruinCount / iterations) * 100).toFixed(1)),
    targetPassProbPct: Number(((targetPassCount / iterations) * 100).toFixed(1)),
    profitProbPct: Number(((profitCount / iterations) * 100).toFixed(1)),
    expectancyR: Number(expectancyR.toFixed(2)),
    medianFinalBalance: Number(getPercentile(sortedFinals, 0.5).toFixed(2)),
    p10FinalBalance: Number(getPercentile(sortedFinals, 0.1).toFixed(2)),
    p90FinalBalance: Number(getPercentile(sortedFinals, 0.9).toFixed(2)),
    worstMaxDdPct: Number((sortedDds[sortedDds.length - 1] || 0).toFixed(1)),
    medianMaxDdPct: Number(getPercentile(sortedDds, 0.5).toFixed(1)),
    maxConsecLossesAvg: Number((maxConsecLossSum / iterations).toFixed(1)),
  };
}

export type NewsImpact = 'high' | 'medium' | 'low';

export interface EconomicNewsEvent {
  id: string;
  title: string;
  currency: string;
  impact: NewsImpact;
  datetimeLocal: string; // YYYY-MM-DDTHH:MM
  notes?: string;
}

function formatLocalDateYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildDefaultNewsEvents(referenceDate: Date = new Date()): EconomicNewsEvent[] {
  const base = Number.isFinite(referenceDate.getTime()) ? new Date(referenceDate.getTime()) : new Date();
  const day = base.getDay(); // 0=Sun..6=Sat
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() + mondayOffset);
  const addDays = (offset: number, hhmm: string): string => {
    const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset);
    return `${formatLocalDateYmd(dt)}T${hhmm}`;
  };
  return [
    { id: 'news_nfp_sample', title: 'ABD Tarım Dışı İstihdam (NFP)', currency: 'USD', impact: 'high', datetimeLocal: addDays(4, '16:30'), notes: 'Yüksek volatilite & spread genişlemesi' },
    { id: 'news_cpi_sample', title: 'ABD TÜFE (CPI) Enflasyon', currency: 'USD', impact: 'high', datetimeLocal: addDays(1, '16:30'), notes: 'Dolar ve endekslerde sert hareket' },
    { id: 'news_fomc_sample', title: 'FED Faiz Kararı (FOMC)', currency: 'USD', impact: 'high', datetimeLocal: addDays(2, '22:00'), notes: '22:00 karar, 22:30 Powell konuşması' },
    { id: 'news_ecb_sample', title: 'ECB Faiz Kararı', currency: 'EUR', impact: 'high', datetimeLocal: addDays(3, '16:15'), notes: 'EUR paritelerinde volatilite' },
    { id: 'news_boe_sample', title: 'BoE Faiz Kararı', currency: 'GBP', impact: 'medium', datetimeLocal: addDays(3, '15:00'), notes: 'GBPUSD & EURGBP odaklı' },
  ];
}

export const DEFAULT_NEWS_EVENTS: readonly EconomicNewsEvent[] = buildDefaultNewsEvents();

export function normalizeNewsEvent(raw: any): EconomicNewsEvent {
  const title = String(raw?.title || 'Ekonomik Haber').trim();
  const currency = String(raw?.currency || 'USD').trim().toUpperCase().slice(0, 6) || 'USD';
  const rawImp = String(raw?.impact || 'high').toLowerCase();
  const impact: NewsImpact = rawImp === 'medium' || rawImp === 'low' || rawImp === 'high' ? rawImp : 'high';
  const dtRaw = String(raw?.datetimeLocal || raw?.datetime || '').trim();
  const datetimeLocal = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dtRaw)
    ? dtRaw.slice(0, 16)
    : new Date().toISOString().slice(0, 16);
  const id = String(raw?.id || `news_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const notes = String(raw?.notes || '').trim();
  return { id, title, currency, impact, datetimeLocal, notes };
}

function parseIcsDateToLocal(rawVal: string): string {
  const cleaned = String(rawVal || '').trim();
  const m = cleaned.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/i);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const hh = Number(m[4] || '12');
  const mm = Number(m[5] || '0');
  const ss = Number(m[6] || '0');
  if (m[7] && m[7].toUpperCase() === 'Z') {
    const dt = new Date(Date.UTC(y, mo - 1, da, hh, mm, ss));
    if (Number.isFinite(dt.getTime())) {
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}T${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    }
  }
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseEconomicCalendarFile(content: string): EconomicNewsEvent[] {
  const rawText = String(content || '').trim();
  if (!rawText) return [];

  if (rawText.startsWith('[') || rawText.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawText);
      const arr: any[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.events)
        ? parsed.events
        : [];
      return arr
        .filter((ev) => ev && typeof ev === 'object')
        .map((ev, idx) => {
          const title = String(ev.title || ev.event || ev.name || '').trim();
          const dtRaw = String(ev.datetimeLocal || ev.datetime || (ev.date && ev.time ? `${ev.date}T${ev.time}` : ev.date) || '').trim();
          let normalizedDt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dtRaw) ? dtRaw.slice(0, 16) : '';
          if (!normalizedDt && dtRaw) {
            const parsedMs = Date.parse(dtRaw);
            if (Number.isFinite(parsedMs)) {
              const d = new Date(parsedMs);
              normalizedDt = `${formatLocalDateYmd(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            }
          }
          if (!title || !normalizedDt) return null;
          return normalizeNewsEvent({
            id: ev.id || `news_json_${Date.now()}_${idx}`,
            title,
            currency: ev.currency || ev.country || 'USD',
            impact: ev.impact || ev.importance || 'high',
            datetimeLocal: normalizedDt,
            notes: ev.notes || ev.forecast || ev.description || '',
          });
        })
        .filter((x): x is EconomicNewsEvent => Boolean(x));
    } catch {
      return [];
    }
  }

  // ICS / iCalendar VEVENT parsing
  const unfolded = rawText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events: EconomicNewsEvent[] = [];
  let inEvent = false;
  let cur: { summary?: string; dtstart?: string; desc?: string; categories?: string; uid?: string } = {};

  const knownCurs = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CNY', 'XAU', 'TRY'];
  for (const line of lines) {
    const t = line.trim();
    if (t === 'BEGIN:VEVENT') {
      inEvent = true;
      cur = {};
      continue;
    }
    if (t === 'END:VEVENT') {
      inEvent = false;
      const summary = (cur.summary || '').trim();
      const dtLocal = cur.dtstart ? parseIcsDateToLocal(cur.dtstart) : '';
      if (summary && dtLocal) {
        const upperAll = `${summary} ${cur.categories || ''} ${cur.desc || ''}`.toUpperCase();
        const foundCur = knownCurs.find((c) => new RegExp(`\\b${c}\\b`).test(upperAll)) || 'USD';
        let impact: NewsImpact = 'medium';
        if (/\b(HIGH|YÜKSEK|RED|FOMC|NFP|CPI|INTEREST RATE|FAİZ)\b/.test(upperAll)) impact = 'high';
        else if (/\b(LOW|DÜŞÜK)\b/.test(upperAll)) impact = 'low';
        events.push(
          normalizeNewsEvent({
            id: cur.uid ? `news_${cur.uid.replace(/[^a-zA-Z0-9_-]/g, '')}` : `news_ics_${Date.now()}_${events.length}`,
            title: summary.replace(/\\,/g, ',').replace(/\\n/g, ' '),
            currency: foundCur,
            impact,
            datetimeLocal: dtLocal,
            notes: (cur.desc || '').replace(/\\n/g, ' ').slice(0, 140),
          })
        );
      }
      cur = {};
      continue;
    }
    if (!inEvent) continue;
    const colonIdx = t.indexOf(':');
    if (colonIdx <= 0) continue;
    const keyPart = t.slice(0, colonIdx).toUpperCase().split(';')[0];
    const valPart = t.slice(colonIdx + 1);
    if (keyPart === 'SUMMARY') cur.summary = valPart;
    else if (keyPart === 'DTSTART') cur.dtstart = valPart;
    else if (keyPart === 'DESCRIPTION') cur.desc = valPart;
    else if (keyPart === 'CATEGORIES') cur.categories = valPart;
    else if (keyPart === 'UID') cur.uid = valPart;
  }
  return events;
}

function parseTimestampMs(val: string | number | Date | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return null;
    return val > 1e12 ? val : val * 1000;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const s = String(val).trim();
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

export interface NearbyNewsMatch {
  event: EconomicNewsEvent;
  diffMinutes: number; // positive = event after trade, negative = event before trade
  absMinutes: number;
}

export function findNearbyNewsEvents(
  targetTime: string | number | Date | null | undefined,
  events: EconomicNewsEvent[],
  windowMinutes = 30
): NearbyNewsMatch[] {
  const targetMs = parseTimestampMs(targetTime);
  if (targetMs === null || !Array.isArray(events) || events.length === 0) return [];
  const limit = Math.max(1, Number(windowMinutes) || 30);

  const matches: NearbyNewsMatch[] = [];
  for (const ev of events) {
    if (!ev || !ev.datetimeLocal) continue;
    const evMs = parseTimestampMs(ev.datetimeLocal);
    if (evMs === null) continue;
    const diffMinutes = Math.round((evMs - targetMs) / 60000);
    const absMinutes = Math.abs(diffMinutes);
    if (absMinutes <= limit) {
      matches.push({ event: ev, diffMinutes, absMinutes });
    }
  }
  matches.sort((a, b) => a.absMinutes - b.absMinutes);
  return matches;
}

export interface NewsProximityWarning {
  hasWarning: boolean;
  highestImpact: NewsImpact | null;
  closestMatch: NearbyNewsMatch | null;
  summaryText: string;
}

export function getNewsProximityWarning(
  targetTime: string | number | Date | null | undefined,
  events: EconomicNewsEvent[],
  windowMinutes = 30
): NewsProximityWarning {
  const matches = findNearbyNewsEvents(targetTime, events, windowMinutes);
  const relevant = matches.filter((m) => m.event.impact === 'high' || m.event.impact === 'medium');
  if (relevant.length === 0) {
    return { hasWarning: false, highestImpact: null, closestMatch: null, summaryText: '' };
  }
  const hasHigh = relevant.some((m) => m.event.impact === 'high');
  const highestImpact: NewsImpact = hasHigh ? 'high' : 'medium';
  const closest = relevant.find((m) => m.event.impact === highestImpact) || relevant[0];
  const relLabel =
    closest.diffMinutes === 0
      ? 'tam saatinde'
      : closest.diffMinutes > 0
      ? `${closest.diffMinutes} dk sonra`
      : `${Math.abs(closest.diffMinutes)} dk önce`;
  const summaryText = `${closest.event.currency} ${closest.event.title} (${relLabel})`;
  return {
    hasWarning: true,
    highestImpact,
    closestMatch: closest,
    summaryText,
  };
}

export interface CorrelationRiskResult {
  hasWarning: boolean;
  correlatedPairs: string[];
  samePairCount: number;
  summaryText: string;
}

const CORR_GROUP_USD_ANTI = new Set(['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'XAUUSD', 'XAGUSD']);
const CORR_GROUP_USD_PRO = new Set(['USDCHF', 'USDJPY', 'USDCAD']);
const CORR_GROUP_INDICES = new Set(['NAS100', 'NDX', 'US100', 'SPX500', 'US500', 'SPX', 'US30', 'DJI']);
const CORR_GROUP_CRYPTO = new Set(['BTCUSD', 'BTCUSDT', 'ETHUSD', 'ETHUSDT', 'SOLUSD']);

function normPairSym(raw: unknown): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/\.P$/, '');
}

function getEffectiveUsdBias(pair: string, direction: 'Long' | 'Short'): 'usd_short' | 'usd_long' | null {
  if (CORR_GROUP_USD_ANTI.has(pair)) return direction === 'Long' ? 'usd_short' : 'usd_long';
  if (CORR_GROUP_USD_PRO.has(pair)) return direction === 'Long' ? 'usd_long' : 'usd_short';
  return null;
}

export function evaluatePairCorrelationRisk(input: {
  pair: string;
  direction: 'Long' | 'Short' | string;
  datetime?: string;
  existingTrades?: any[];
}): CorrelationRiskResult {
  const pair = normPairSym(input.pair);
  const dirRaw = String(input.direction || 'Long').toLowerCase();
  const dir: 'Long' | 'Short' = dirRaw.includes('short') || dirRaw.includes('sell') ? 'Short' : 'Long';
  const dateKey = String(input.datetime || '').slice(0, 10);
  const list = Array.isArray(input.existingTrades) ? input.existingTrades : [];

  if (!pair || list.length === 0) {
    return { hasWarning: false, correlatedPairs: [], samePairCount: 0, summaryText: '' };
  }

  let samePairCount = 0;
  const corrPairs = new Set<string>();
  const myUsdBias = getEffectiveUsdBias(pair, dir);
  const isMyIndex = CORR_GROUP_INDICES.has(pair);
  const isMyCrypto = CORR_GROUP_CRYPTO.has(pair);

  for (const t of list) {
    if (!t) continue;
    const isOpen = t.result === 'Open' || t.status === 'OPEN';
    const tDate = String(t.datetime || t.createdAt || '').slice(0, 10);
    if (!isOpen && dateKey && tDate !== dateKey) continue;

    const tPair = normPairSym(t.pair);
    if (!tPair) continue;
    const tDir: 'Long' | 'Short' = String(t.direction || 'Long').toLowerCase().includes('short') ? 'Short' : 'Long';

    if (tPair === pair && tDir === dir) {
      samePairCount++;
      continue;
    }

    if (myUsdBias) {
      const otherBias = getEffectiveUsdBias(tPair, tDir);
      if (otherBias && otherBias === myUsdBias) {
        corrPairs.add(`${tPair} (${tDir})`);
      }
    }
    if (isMyIndex && CORR_GROUP_INDICES.has(tPair) && tDir === dir) {
      corrPairs.add(`${tPair} (${tDir})`);
    }
    if (isMyCrypto && CORR_GROUP_CRYPTO.has(tPair) && tDir === dir) {
      corrPairs.add(`${tPair} (${tDir})`);
    }
  }

  const correlatedList = Array.from(corrPairs);
  if (samePairCount >= 2) {
    return {
      hasWarning: true,
      correlatedPairs: correlatedList,
      samePairCount,
      summaryText: `${pair} (${dir}) yönünde bugün ${samePairCount} adet mevcut/açık işlem var (üst üste maruziyet).`,
    };
  }
  if (correlatedList.length > 0) {
    return {
      hasWarning: true,
      correlatedPairs: correlatedList,
      samePairCount,
      summaryText: `${pair} (${dir}) işlemi, aynı gün ${correlatedList.slice(0, 3).join(', ')} ile yüksek korelasyonlu aynı yön riski taşıyor.`,
    };
  }

  return { hasWarning: false, correlatedPairs: [], samePairCount, summaryText: '' };
}

export interface PreTradeGuardInput {
  accountStatus?: {
    currency?: string;
    dailyLossLimitPct?: number;
    dailyLossUsedPctOfLimit?: number;
    dailyLossBreached?: boolean;
    maxDrawdownUsedPctOfLimit?: number;
    maxDrawdownBreached?: boolean;
    dailyRemainingUsd?: number | null;
  } | null;
  dailyMaxTrades?: number | null;
  todayTradeCount?: number;
  newsWarning?: NewsProximityWarning | null;
  correlationWarning?: CorrelationRiskResult | null;
}

export interface PreTradeGuardResult {
  shouldWarn: boolean;
  level: 'none' | 'warning' | 'critical';
  reasons: string[];
  suggestTags: string[];
}

export function evaluatePreTradeGuard(input: PreTradeGuardInput = {}): PreTradeGuardResult {
  const reasons: string[] = [];
  const suggestTags: string[] = [];
  let level: 'none' | 'warning' | 'critical' = 'none';

  const st = input.accountStatus;
  const cur = st?.currency || '$';
  if (st) {
    if (st.dailyLossBreached) {
      level = 'critical';
      reasons.push('Günlük Prop kayıp limitiniz aşılmış görünüyor.');
    } else if ((st.dailyLossLimitPct || 0) > 0 && (st.dailyLossUsedPctOfLimit || 0) >= 80) {
      level = 'critical';
      const remTxt = st.dailyRemainingUsd !== null && st.dailyRemainingUsd !== undefined
        ? ` (Kalan: ${cur}${Number(st.dailyRemainingUsd).toFixed(2)})`
        : '';
      reasons.push(`Günlük kayıp limitinin %${Math.round(st.dailyLossUsedPctOfLimit || 80)} kadarı kullanıldı${remTxt}.`);
    }

    if (st.maxDrawdownBreached) {
      level = 'critical';
      reasons.push('Hesap maksimum drawdown limiti aşıldı.');
    } else if ((st.maxDrawdownUsedPctOfLimit || 0) >= 85) {
      if (level === 'none') level = 'warning';
      reasons.push(`Maksimum drawdown limitinin %${Math.round(st.maxDrawdownUsedPctOfLimit || 85)} seviyesindesiniz.`);
    }
  }

  const maxTrades = Number(input.dailyMaxTrades);
  const todayCnt = Number(input.todayTradeCount) || 0;
  if (Number.isFinite(maxTrades) && maxTrades > 0 && todayCnt >= maxTrades) {
    if (level === 'none') level = 'warning';
    reasons.push(`Günlük maksimum işlem hedefinize (${todayCnt}/${maxTrades}) ulaşıldı.`);
  }

  if (input.newsWarning && input.newsWarning.hasWarning) {
    if (level === 'none') level = 'warning';
    reasons.push(`Yakın ekonomik haber: ${input.newsWarning.summaryText}.`);
    suggestTags.push('Haber İşlemi');
  }

  if (input.correlationWarning && input.correlationWarning.hasWarning) {
    if (level === 'none') level = 'warning';
    reasons.push(`Korelasyon / Maruziyet Uyarısı: ${input.correlationWarning.summaryText}`);
  }

  return {
    shouldWarn: reasons.length > 0,
    level,
    reasons,
    suggestTags,
  };
}

export type MtfLayoutMode = '1x1' | '1x2' | '2x1' | '2x2';

export function normalizeMtfLayout(raw: unknown): MtfLayoutMode {
  const s = String(raw || '').trim().toLowerCase();
  if (s === '1x2' || s === '2x1' || s === '2x2') return s;
  return '1x1';
}

export function getMtfPaneCount(layout: MtfLayoutMode): number {
  if (layout === '2x2') return 4;
  if (layout === '1x2' || layout === '2x1') return 2;
  return 1;
}

export function findMtfSyncCandleTime(
  candles: ReadonlyArray<{ time: number }>,
  targetTimeSec: number
): { time: number; index: number } | null {
  if (!Array.isArray(candles) || candles.length === 0 || !Number.isFinite(targetTimeSec)) return null;
  let lo = 0;
  let hi = candles.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = Number(candles[mid]?.time);
    if (t === targetTimeSec) return { time: t, index: mid };
    if (t < targetTimeSec) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const idx = best >= 0 ? best : 0;
  const resolved = Number(candles[idx]?.time);
  return Number.isFinite(resolved) ? { time: resolved, index: idx } : null;
}

export function clampMtfVisibleTimeRange(
  fromSec: number,
  toSec: number,
  targetCandles: ReadonlyArray<{ time: number }>
): { from: number; to: number } | null {
  if (!Array.isArray(targetCandles) || targetCandles.length < 2) return null;
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec)) return null;
  const first = Number(targetCandles[0].time);
  const last = Number(targetCandles[targetCandles.length - 1].time);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last <= first) return null;

  let lo = Math.min(fromSec, toSec);
  let hi = Math.max(fromSec, toSec);
  if (hi < first || lo > last) {
    const span = Math.max(1, hi - lo);
    if (hi < first) {
      lo = first;
      hi = Math.min(last, first + span);
    } else {
      hi = last;
      lo = Math.max(first, last - span);
    }
  } else {
    lo = Math.max(first, lo);
    hi = Math.min(last, hi);
  }
  if (hi <= lo) {
    const fallbackIdx = Math.max(0, targetCandles.length - 2);
    return { from: Number(targetCandles[fallbackIdx].time), to: last };
  }
  return { from: lo, to: hi };
}

export function extractPairCurrencies(pair: string | null | undefined): string[] {
  const clean = String(pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return [];
  const known = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'XAU', 'XAG', 'BTC', 'ETH', 'TRY', 'NAS', 'SPX', 'US30', 'GER'];
  const found: string[] = [];
  for (const code of known) {
    if (clean.includes(code) && !found.includes(code)) found.push(code);
  }
  if (found.length === 0 && clean.length >= 6) {
    found.push(clean.slice(0, 3), clean.slice(3, 6));
  }
  return found;
}

export interface NewsClockRelativeInfo {
  diffMinutes: number | null;
  isNearby: boolean;
  label: string;
}

export function formatNewsRelativeToClock(
  evDatetimeLocal: string | null | undefined,
  refUnixSec: number | null | undefined
): NewsClockRelativeInfo {
  const evMs = parseTimestampMs(evDatetimeLocal);
  if (evMs === null || refUnixSec === null || refUnixSec === undefined || !Number.isFinite(refUnixSec)) {
    return { diffMinutes: null, isNearby: false, label: '' };
  }
  const refMs = refUnixSec > 1e12 ? refUnixSec : refUnixSec * 1000;
  const diffMinutes = Math.round((evMs - refMs) / 60000);
  const absMin = Math.abs(diffMinutes);
  const isNearby = absMin <= 30;
  if (absMin === 0) {
    return { diffMinutes: 0, isNearby: true, label: 'Tam şimdi' };
  }
  const suffix = diffMinutes > 0 ? 'sonra' : 'önce';
  if (absMin < 60) {
    return { diffMinutes, isNearby, label: `${absMin} dk ${suffix}` };
  }
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  if (hours < 24) {
    const label = mins > 0 ? `${hours} sa ${mins} dk ${suffix}` : `${hours} sa ${suffix}`;
    return { diffMinutes, isNearby, label };
  }
  const days = Math.floor(hours / 24);
  return { diffMinutes, isNearby, label: `${days} gün ${suffix}` };
}

export interface ChartNewsFilterOptions {
  impact?: string;
  currency?: string;
  activePair?: string;
  refUnixSec?: number | null;
}

export interface EnrichedChartNewsEvent {
  event: EconomicNewsEvent;
  unixSec: number | null;
  relative: NewsClockRelativeInfo;
}

export function filterAndSortNewsEventsForClock(
  events: EconomicNewsEvent[],
  opts: ChartNewsFilterOptions = {}
): EnrichedChartNewsEvent[] {
  if (!Array.isArray(events)) return [];
  const impactFilter = String(opts.impact || 'ALL').toLowerCase();
  const currencyFilter = String(opts.currency || 'ALL').toUpperCase();
  const pairCurrencies = currencyFilter === 'ACTIVE_PAIR' ? extractPairCurrencies(opts.activePair) : [];

  const filtered = events.filter((ev) => {
    if (!ev) return false;
    if (impactFilter !== 'all' && ev.impact.toLowerCase() !== impactFilter) return false;
    if (currencyFilter === 'ACTIVE_PAIR') {
      if (pairCurrencies.length === 0) return true;
      return pairCurrencies.includes(String(ev.currency || '').toUpperCase());
    }
    if (currencyFilter !== 'ALL') {
      return String(ev.currency || '').toUpperCase() === currencyFilter;
    }
    return true;
  });

  const enriched: EnrichedChartNewsEvent[] = filtered.map((ev) => {
    const ms = parseTimestampMs(ev.datetimeLocal);
    return {
      event: ev,
      unixSec: ms !== null ? Math.floor(ms / 1000) : null,
      relative: formatNewsRelativeToClock(ev.datetimeLocal, opts.refUnixSec ?? null),
    };
  });

  enriched.sort((a, b) => a.event.datetimeLocal.localeCompare(b.event.datetimeLocal));
  return enriched;
}

export interface RawExtractedTradeInput {
  pair?: string | null;
  direction?: string | null;
  date?: string | null;
  time?: string | null;
  datetime?: string | null;
  timeframe?: string | null;
  session?: string | null;
  strategyHint?: string | null;
  entry?: number | null;
  exit?: number | null;
  sl?: number | null;
  tp?: number | null;
  riskPct?: number | null;
  pnl?: number | null;
  result?: string | null;
  notes?: string | null;
  tags?: string[] | null;
  uncertainFields?: string[] | null;
}

export interface CompleteExtractedOptions {
  strategyNames?: string[];
  existingDatetime?: string;
  existingTimeframe?: string;
  existingRiskPct?: number | null;
  defaultRiskPct?: number | null;
  accountBalance?: number | null;
  nowDatetimeLocal?: string;
}

export interface CompletedExtractedTrade {
  pair: string | null;
  direction: 'Long' | 'Short';
  directionFromScan: boolean;
  datetime: string;
  datetimeStatus: 'exact' | 'partial_date' | 'partial_time' | 'fallback';
  timeframe: string;
  timeframeFromScan: boolean;
  session: 'Asia' | 'London' | 'Overlap' | 'New York';
  sessionFromScan: boolean;
  strategy: string | null;
  strategyMatched: boolean;
  entry: number | null;
  exit: number | null;
  sl: number | null;
  tp: number | null;
  riskPct: number;
  pnl: number | null;
  manualPnlFromScan: boolean;
  result: 'Win' | 'Loss' | 'BE';
  tags: string[];
}

export function deriveSessionFromHHMM(hhmm: string | null | undefined): 'Asia' | 'London' | 'Overlap' | 'New York' {
  const m = String(hhmm || '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return 'New York';
  const h = Number(m[1]);
  if (!Number.isFinite(h)) return 'New York';
  if (h >= 0 && h < 8) return 'Asia';
  if (h >= 8 && h < 13) return 'London';
  if (h >= 13 && h < 17) return 'Overlap';
  return 'New York';
}

export function completeExtractedTradeFields(
  rawInput: RawExtractedTradeInput | null | undefined,
  opts: CompleteExtractedOptions = {}
): CompletedExtractedTrade {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const nowDt =
    opts.nowDatetimeLocal && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(opts.nowDatetimeLocal)
      ? opts.nowDatetimeLocal.slice(0, 16)
      : (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        })();
  const fallbackDate =
    opts.existingDatetime && /^\d{4}-\d{2}-\d{2}/.test(opts.existingDatetime)
      ? opts.existingDatetime.slice(0, 10)
      : nowDt.slice(0, 10);
  const fallbackTime =
    opts.existingDatetime && /T\d{2}:\d{2}/.test(opts.existingDatetime)
      ? opts.existingDatetime.slice(11, 16)
      : nowDt.slice(11, 16);

  // Pair
  let pair: string | null = typeof raw.pair === 'string' ? raw.pair.trim().toUpperCase() : null;
  if (pair) {
    if (pair.includes(':')) pair = pair.split(':').pop() || '';
    pair = pair.replace(/[\/\\\s]/g, '').replace(/\.P$/i, '');
    if (!pair) pair = null;
  }

  // Numeric levels
  const numOrNull = (v: unknown): number | null => {
    const n = Number(v);
    return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null;
  };
  const entry = numOrNull(raw.entry);
  const sl = numOrNull(raw.sl);
  const tp = numOrNull(raw.tp);
  const rawExit = numOrNull(raw.exit);
  const rawPnl = numOrNull(raw.pnl);

  // Direction
  let direction: 'Long' | 'Short' = 'Long';
  let directionFromScan = false;
  const rawDir = String(raw.direction || '').trim().toLowerCase();
  if (rawDir === 'long' || rawDir === 'buy' || rawDir === 'alış') {
    direction = 'Long';
    directionFromScan = true;
  } else if (rawDir === 'short' || rawDir === 'sell' || rawDir === 'satış') {
    direction = 'Short';
    directionFromScan = true;
  } else if (entry !== null) {
    if (tp !== null && tp !== entry) {
      direction = tp > entry ? 'Long' : 'Short';
      directionFromScan = true;
    } else if (sl !== null && sl !== entry) {
      direction = sl < entry ? 'Long' : 'Short';
      directionFromScan = true;
    } else if (rawExit !== null && rawExit !== entry) {
      const hintedWin = String(raw.result || '').toLowerCase() !== 'loss';
      direction = hintedWin ? (rawExit > entry ? 'Long' : 'Short') : (rawExit < entry ? 'Long' : 'Short');
      directionFromScan = true;
    }
  }

  // Datetime
  let datetime = nowDt;
  let datetimeStatus: CompletedExtractedTrade['datetimeStatus'] = 'fallback';
  if (typeof raw.datetime === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw.datetime.trim())) {
    datetime = raw.datetime.trim().slice(0, 16);
    datetimeStatus = 'exact';
  } else if (raw.date && raw.time) {
    datetime = `${raw.date.trim().slice(0, 10)}T${raw.time.trim().slice(0, 5)}`;
    datetimeStatus = 'exact';
  } else if (raw.date) {
    datetime = `${raw.date.trim().slice(0, 10)}T${fallbackTime || '12:00'}`;
    datetimeStatus = 'partial_date';
  } else if (raw.time) {
    datetime = `${fallbackDate}T${raw.time.trim().slice(0, 5)}`;
    datetimeStatus = 'partial_time';
  } else if (opts.existingDatetime && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(opts.existingDatetime)) {
    datetime = opts.existingDatetime.slice(0, 16);
  }

  // Session
  const validSessions = ['Asia', 'London', 'Overlap', 'New York'] as const;
  let session: CompletedExtractedTrade['session'] = deriveSessionFromHHMM(datetime.slice(11, 16));
  let sessionFromScan = false;
  if (typeof raw.session === 'string') {
    const matchedSess = validSessions.find((s) => s.toLowerCase() === raw.session!.trim().toLowerCase());
    if (matchedSess) {
      session = matchedSess;
      sessionFromScan = true;
    }
  }

  // Timeframe
  const tfAliasMap: Record<string, string> = {
    '1': 'M1', '1M': 'M1', '1DK': 'M1', '1MIN': 'M1',
    '3': 'M3', '3M': 'M3', '3DK': 'M3', '3MIN': 'M3',
    '5': 'M5', '5M': 'M5', '5DK': 'M5', '5MIN': 'M5',
    '15': 'M15', '15M': 'M15', '15DK': 'M15', '15MIN': 'M15',
    '30': 'M30', '30M': 'M30', '30DK': 'M30', '30MIN': 'M30',
    '60': 'H1', '1H': 'H1', '1S': 'H1', '1SA': 'H1', '1SAAT': 'H1',
    '120': 'H2', '2H': 'H2', '2S': 'H2', '2SA': 'H2', '2SAAT': 'H2',
    '240': 'H4', '4H': 'H4', '4S': 'H4', '4SA': 'H4', '4SAAT': 'H4',
    'D': 'D1', '1D': 'D1', '1G': 'D1', 'DAILY': 'D1',
    'W': 'W1', '1W': 'W1', 'WEEKLY': 'W1',
    'M': 'MN1', 'MN': 'MN1', '1MO': 'MN1', 'MONTHLY': 'MN1',
  };
  const tfCleaned = typeof raw.timeframe === 'string' ? raw.timeframe.trim().toUpperCase().replace(/\s+/g, '') : '';
  const tfRaw = tfAliasMap[tfCleaned] || tfCleaned;
  const timeframeFromScan = Boolean(tfRaw);
  const existingTfCleaned = opts.existingTimeframe ? opts.existingTimeframe.trim().toUpperCase().replace(/\s+/g, '') : '';
  const timeframe = tfRaw || tfAliasMap[existingTfCleaned] || existingTfCleaned || 'M15';

  // Result & Exit
  let result: 'Win' | 'Loss' | 'BE' = 'Win';
  const rRaw = String(raw.result || '').trim().toLowerCase();
  const hasExplicitResult = rRaw === 'win' || rRaw === 'loss' || rRaw === 'be';
  if (rRaw === 'loss') result = 'Loss';
  else if (rRaw === 'be') result = 'BE';
  else if (rRaw === 'win') result = 'Win';

  let exit = rawExit;
  if (exit === null) {
    if (result === 'Win' && hasExplicitResult && tp !== null) exit = tp;
    else if (result === 'Loss' && hasExplicitResult && sl !== null) exit = sl;
    else if (result === 'BE' && hasExplicitResult && entry !== null) exit = entry;
  }

  if (!hasExplicitResult) {
    if (entry !== null && exit !== null) {
      if (Math.abs(exit - entry) === 0) result = 'BE';
      else if (direction === 'Long') result = exit > entry ? 'Win' : 'Loss';
      else result = exit < entry ? 'Win' : 'Loss';
    } else if (rawPnl !== null) {
      if (rawPnl > 0) result = 'Win';
      else if (rawPnl < 0) result = 'Loss';
      else result = 'BE';
    }
  }

  // Risk % and PnL reconciliation
  const balance = numOrNull(opts.accountBalance);
  const hasBalance = balance !== null && balance > 0;
  const rawRiskPct = numOrNull(raw.riskPct);
  const baseRiskPct =
    (rawRiskPct !== null && rawRiskPct > 0 ? rawRiskPct : null) ??
    (numOrNull(opts.existingRiskPct) && Number(opts.existingRiskPct) > 0 ? Number(opts.existingRiskPct) : null) ??
    (numOrNull(opts.defaultRiskPct) && Number(opts.defaultRiskPct) > 0 ? Number(opts.defaultRiskPct) : null) ??
    1.0;

  let priceR: number | null = null;
  if (entry !== null && exit !== null && sl !== null) {
    const riskDist = direction === 'Long' ? entry - sl : sl - entry;
    if (riskDist > 0) {
      const move = direction === 'Long' ? exit - entry : entry - exit;
      priceR = move / riskDist;
    }
  }

  let riskPct = baseRiskPct;
  let pnl: number | null = null;
  let manualPnlFromScan = false;

  if (rawPnl !== null) {
    pnl = Number(rawPnl.toFixed(2));
    manualPnlFromScan = true;
    if (rawRiskPct === null && hasBalance && priceR !== null && Math.abs(priceR) > 0.05) {
      const impliedRisk = (Math.abs(rawPnl) / (balance! * Math.abs(priceR))) * 100;
      if (Number.isFinite(impliedRisk) && impliedRisk >= 0.05 && impliedRisk <= 50) {
        riskPct = Number(impliedRisk.toFixed(2));
      }
    }
  } else if (priceR !== null && hasBalance) {
    pnl = Number((balance! * (riskPct / 100) * priceR).toFixed(2));
  } else if (result === 'BE' || (entry !== null && exit !== null && entry === exit)) {
    pnl = 0;
  }

  // Strategy matching
  const stratList = Array.isArray(opts.strategyNames) ? opts.strategyNames.filter(Boolean) : [];
  let strategy: string | null = null;
  let strategyMatched = false;
  const hint = String(raw.strategyHint || '').trim().toLowerCase();
  if (hint && stratList.length > 0) {
    const exact = stratList.find((s) => s.toLowerCase() === hint);
    const partial = stratList.find((s) => s.toLowerCase().includes(hint) || hint.includes(s.toLowerCase()));
    strategy = exact || partial || null;
    strategyMatched = Boolean(strategy);
  }
  if (!strategy && stratList.length === 1) {
    strategy = stratList[0];
    strategyMatched = true;
  }

  // Tags
  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.map((t) => String(t || '').trim()).filter((t) => t.length > 0 && t.length <= 32))).slice(0, 6)
    : [];

  return {
    pair,
    direction,
    directionFromScan,
    datetime,
    datetimeStatus,
    timeframe,
    timeframeFromScan,
    session,
    sessionFromScan,
    strategy,
    strategyMatched,
    entry,
    exit,
    sl,
    tp,
    riskPct,
    pnl,
    manualPnlFromScan,
    result,
    tags,
  };
}



