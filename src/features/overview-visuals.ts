import {
  buildProgressRingSvg,
  buildSparklineSvg,
  computeHeatmapIntensityLevel,
  escapeHtmlText,
  PJ_PALETTE,
} from './visual-kit.ts';

export interface OverviewTradeLike {
  id?: string;
  date?: string;
  datetime?: string;
  timestamp?: number;
  pair?: string;
  type?: string;
  session?: string;
  strategy?: string;
  strategyId?: string;
  result?: string;
  status?: string;
  pnl?: number;
  commission?: number;
  swap?: number;
  rMultiple?: number;
  rr?: number;
  riskAmount?: number;
  riskPct?: number;
  risk?: number;
}

export interface OverviewStrategyLike {
  id?: string;
  name?: string;
}

export type EquityChartMode = 'pnl' | 'balance';
export type EquityChartPeriod = 'all' | '30d' | '7d';

export interface OverviewWelcomeStats {
  todayCount: number;
  todayWins: number;
  todayWinRate: number;
  todayPnl: number;
  todayRiskPct: number;
  todayBestSetup: string | null;
  totalClosed: number;
  openCount: number;
  streakText: string;
}

export interface KpiSparklineSeriesMap {
  totalTrades: number[];
  winRate: number[];
  netPnl: number[];
  profitFactor: number[];
  avgRR: number[];
  avgWin: number[];
  avgLoss: number[];
  expectancy: number[];
}

export interface EquitySeriesResult {
  labels: string[];
  values: number[];
  drawdownsPct: number[];
  tradeIds: Array<string | null>;
  netChange: number;
  maxDdPct: number;
  pointCount: number;
}

export interface Heatmap28DayItem {
  dateKey: string;
  dayNum: string;
  weekdayShort: string;
  pnl: number;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  sign: 'pos' | 'neg' | 'flat';
}

export interface WeekdayBarItem {
  key: number;
  label: string;
  count: number;
  wins: number;
  winRate: number;
  netPnl: number;
  barPct: number;
}

export interface StrategyVisualSummary {
  name: string;
  count: number;
  wins: number;
  winRate: number;
  netPnl: number;
  avgR: number;
}

export interface SessionVisualSummary {
  session: string;
  count: number;
  wins: number;
  winRate: number;
  netPnl: number;
  barPct: number;
}

function isClosedTrade(t: OverviewTradeLike): boolean {
  return t.result !== 'Open' && t.status !== 'OPEN';
}

export function getNormalizedPnl(t: OverviewTradeLike): number {
  const raw = Number(t.pnl);
  const absVal = Number.isFinite(raw) ? Math.abs(raw) : 0;
  if (t.result === 'Loss') return -absVal;
  if (t.result === 'BE') return Number.isFinite(raw) ? raw : 0;
  if (t.result === 'Win') return absVal;
  return Number.isFinite(raw) ? raw : 0;
}

function getTradeTimestampMs(t: OverviewTradeLike): number {
  if (typeof t.timestamp === 'number' && Number.isFinite(t.timestamp) && t.timestamp > 0) {
    return t.timestamp;
  }
  if (t.datetime) {
    const parsedDt = Date.parse(String(t.datetime));
    if (Number.isFinite(parsedDt)) return parsedDt;
  }
  if (t.date) {
    const parsed = Date.parse(`${t.date}T12:00:00Z`);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function formatShortCurrency(val: number, currency = '$'): string {
  const sign = val < 0 ? '-' : val > 0 ? '+' : '';
  const abs = Math.abs(val);
  if (abs >= 10000) return `${sign}${currency}${(abs / 1000).toFixed(1)}k`;
  return `${sign}${currency}${abs.toFixed(0)}`;
}

function formatFullCurrency(val: number, currency = '$'): string {
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  return `${sign}${currency}${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildOverviewWelcomeStats(
  trades: ReadonlyArray<OverviewTradeLike>,
  todayKey: string
): OverviewWelcomeStats {
  const list = Array.isArray(trades) ? trades : [];
  let openCount = 0;
  const closed: OverviewTradeLike[] = [];
  for (const t of list) {
    if (!isClosedTrade(t)) openCount++;
    else closed.push(t);
  }

  const todayTrades = closed.filter((t) => String(t.date || t.datetime || '').slice(0, 10) === todayKey);
  const todayWins = todayTrades.filter((t) => t.result === 'Win').length;
  const todayLosses = todayTrades.filter((t) => t.result === 'Loss').length;
  const todayDecided = todayWins + todayLosses;
  const todayWinRate = todayDecided > 0 ? Math.round((todayWins / todayDecided) * 100) : 0;
  const todayPnl = todayTrades.reduce((acc, t) => acc + getNormalizedPnl(t), 0);
  const todayRiskPct = todayTrades.reduce((acc, t) => {
    const r = Number(t.riskPct ?? t.risk);
    return Number.isFinite(r) && r > 0 ? acc + r : acc;
  }, 0);

  let todayBestSetup: string | null = null;
  if (todayTrades.length > 0) {
    const setupPnl = new Map<string, number>();
    for (const t of todayTrades) {
      const lbl = String(t.strategy || t.session || '').trim();
      if (!lbl) continue;
      setupPnl.set(lbl, (setupPnl.get(lbl) || 0) + getNormalizedPnl(t));
    }
    const topSetup = Array.from(setupPnl.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topSetup) todayBestSetup = topSetup[0];
  }

  const sortedDesc = [...closed].sort((a, b) => getTradeTimestampMs(b) - getTradeTimestampMs(a));
  let streakLen = 0;
  let streakType: 'Win' | 'Loss' | null = null;
  for (const t of sortedDesc) {
    if (t.result !== 'Win' && t.result !== 'Loss') continue;
    if (!streakType) {
      streakType = t.result;
      streakLen = 1;
    } else if (t.result === streakType) {
      streakLen++;
    } else {
      break;
    }
  }
  const streakText =
    streakLen > 0 && streakType
      ? `${streakLen} ${streakType === 'Win' ? 'Kazanç' : 'Kayıp'} Serisi`
      : 'Seri yok';

  return {
    todayCount: todayTrades.length,
    todayWins,
    todayWinRate,
    todayPnl: Number(todayPnl.toFixed(2)),
    todayRiskPct: Number(todayRiskPct.toFixed(2)),
    todayBestSetup,
    totalClosed: closed.length,
    openCount,
    streakText,
  };
}

export function buildKpiSparklineSeries(
  trades: ReadonlyArray<OverviewTradeLike>,
  resolveRFn?: (t: OverviewTradeLike) => number | null
): KpiSparklineSeriesMap {
  const closed = [...(Array.isArray(trades) ? trades : [])]
    .filter(isClosedTrade)
    .sort((a, b) => getTradeTimestampMs(a) - getTradeTimestampMs(b));
  const window = closed.slice(-20);

  const totalTrades: number[] = [];
  const winRate: number[] = [];
  const netPnl: number[] = [];
  const profitFactor: number[] = [];
  const avgRR: number[] = [];
  const avgWin: number[] = [];
  const avgLoss: number[] = [];
  const expectancy: number[] = [];

  let cumCount = Math.max(0, closed.length - window.length);
  let cumPnl = 0;
  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let rSum = 0;
  let rCount = 0;

  for (const t of window) {
    cumCount++;
    const p = getNormalizedPnl(t);
    cumPnl += p;
    if (t.result === 'Win') {
      wins++;
      grossWin += Math.max(0, p);
    } else if (t.result === 'Loss') {
      losses++;
      grossLoss += Math.abs(Math.min(0, p));
    }

    const rVal = resolveRFn ? resolveRFn(t) : Number(t.rMultiple ?? t.rr);
    if (typeof rVal === 'number' && Number.isFinite(rVal)) {
      rSum += rVal;
      rCount++;
    }

    const decided = wins + losses;
    totalTrades.push(cumCount);
    winRate.push(decided > 0 ? Number(((wins / decided) * 100).toFixed(1)) : 0);
    netPnl.push(Number(cumPnl.toFixed(2)));
    profitFactor.push(
      grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 3 : 0
    );
    avgRR.push(rCount > 0 ? Number((rSum / rCount).toFixed(2)) : 0);
    avgWin.push(wins > 0 ? Number((grossWin / wins).toFixed(2)) : 0);
    avgLoss.push(losses > 0 ? Number((grossLoss / losses).toFixed(2)) : 0);
    expectancy.push(Number((cumPnl / Math.max(1, totalTrades.length)).toFixed(2)));
  }

  return {
    totalTrades,
    winRate,
    netPnl,
    profitFactor,
    avgRR,
    avgWin,
    avgLoss,
    expectancy,
  };
}

export function buildEquitySeriesForMode(
  trades: ReadonlyArray<OverviewTradeLike>,
  startingBalance: number,
  mode: EquityChartMode = 'pnl',
  period: EquityChartPeriod = 'all',
  nowMs: number = Date.now()
): EquitySeriesResult {
  const safeStart = Number.isFinite(startingBalance) && startingBalance > 0 ? startingBalance : 10000;
  const closed = [...(Array.isArray(trades) ? trades : [])]
    .filter(isClosedTrade)
    .sort((a, b) => getTradeTimestampMs(a) - getTradeTimestampMs(b));

  const cutoffMs =
    period === '7d'
      ? nowMs - 7 * 86400000
      : period === '30d'
        ? nowMs - 30 * 86400000
        : 0;

  const filtered = cutoffMs > 0 ? closed.filter((t) => getTradeTimestampMs(t) >= cutoffMs) : closed;
  const baseVal = mode === 'balance' ? safeStart : 0;

  const labels: string[] = ['Başlangıç'];
  const values: number[] = [Number(baseVal.toFixed(2))];
  const drawdownsPct: number[] = [0];
  const tradeIds: Array<string | null> = [null];

  let runningPnl = 0;
  let peakEquity = safeStart;
  let maxDdPct = 0;

  filtered.forEach((t, idx) => {
    runningPnl += getNormalizedPnl(t);
    const curEquity = safeStart + runningPnl;
    if (curEquity > peakEquity) peakEquity = curEquity;
    const ddPct = peakEquity > 0 ? ((peakEquity - curEquity) / peakEquity) * 100 : 0;
    if (ddPct > maxDdPct) maxDdPct = ddPct;

    labels.push(`#${idx + 1} ${String(t.pair || '').toUpperCase() || 'İŞLEM'}`);
    values.push(Number((baseVal + runningPnl).toFixed(2)));
    drawdownsPct.push(Number(ddPct.toFixed(2)));
    tradeIds.push(t.id ? String(t.id) : null);
  });

  return {
    labels,
    values,
    drawdownsPct,
    tradeIds,
    netChange: Number(runningPnl.toFixed(2)),
    maxDdPct: Number(maxDdPct.toFixed(2)),
    pointCount: filtered.length,
  };
}

export function buildLast28DaysHeatmap(
  trades: ReadonlyArray<OverviewTradeLike>,
  endDateKey?: string
): Heatmap28DayItem[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const byDate = new Map<string, { pnl: number; count: number }>();
  for (const t of closed) {
    const d = String(t.date || t.datetime || '').slice(0, 10);
    if (!d) continue;
    const cur = byDate.get(d) || { pnl: 0, count: 0 };
    cur.pnl += getNormalizedPnl(t);
    cur.count += 1;
    byDate.set(d, cur);
  }

  let baseDate: Date;
  if (endDateKey && /^\d{4}-\d{2}-\d{2}$/.test(endDateKey)) {
    baseDate = new Date(`${endDateKey}T12:00:00Z`);
  } else {
    baseDate = new Date();
  }

  const weekdayNames = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const rawDays: { dateKey: string; dayNum: string; weekdayShort: string; pnl: number; count: number }[] = [];
  let maxAbs = 0;

  for (let i = 27; i >= 0; i--) {
    const d = new Date(baseDate.getTime() - i * 86400000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const key = `${y}-${m}-${day}`;
    const stat = byDate.get(key) || { pnl: 0, count: 0 };
    if (Math.abs(stat.pnl) > maxAbs) maxAbs = Math.abs(stat.pnl);
    rawDays.push({
      dateKey: key,
      dayNum: day,
      weekdayShort: weekdayNames[d.getUTCDay()] || '',
      pnl: Number(stat.pnl.toFixed(2)),
      count: stat.count,
    });
  }

  return rawDays.map((item) => {
    const sign: 'pos' | 'neg' | 'flat' =
      item.pnl > 0.005 ? 'pos' : item.pnl < -0.005 ? 'neg' : 'flat';
    const level =
      item.count === 0 ? 0 : computeHeatmapIntensityLevel(item.pnl, maxAbs);
    return { ...item, level, sign };
  });
}

export function buildWeekdayPerformanceBars(
  trades: ReadonlyArray<OverviewTradeLike>
): WeekdayBarItem[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const days: { key: number; label: string; count: number; wins: number; losses: number; netPnl: number }[] = [
    { key: 1, label: 'Pzt', count: 0, wins: 0, losses: 0, netPnl: 0 },
    { key: 2, label: 'Sal', count: 0, wins: 0, losses: 0, netPnl: 0 },
    { key: 3, label: 'Çar', count: 0, wins: 0, losses: 0, netPnl: 0 },
    { key: 4, label: 'Per', count: 0, wins: 0, losses: 0, netPnl: 0 },
    { key: 5, label: 'Cum', count: 0, wins: 0, losses: 0, netPnl: 0 },
  ];
  const dayMap = new Map(days.map((d) => [d.key, d]));

  for (const t of closed) {
    if (!t.date) continue;
    const dt = new Date(`${String(t.date).slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(dt.getTime())) continue;
    const dow = dt.getUTCDay(); // 1..5 Mon-Fri
    const bucket = dayMap.get(dow);
    if (!bucket) continue;
    bucket.count++;
    if (t.result === 'Win') bucket.wins++;
    else if (t.result === 'Loss') bucket.losses++;
    bucket.netPnl += getNormalizedPnl(t);
  }

  const maxAbs = days.reduce((mx, d) => Math.max(mx, Math.abs(d.netPnl)), 0);
  return days.map((d) => {
    const decided = d.wins + d.losses;
    return {
      key: d.key,
      label: d.label,
      count: d.count,
      wins: d.wins,
      winRate: decided > 0 ? Math.round((d.wins / decided) * 100) : 0,
      netPnl: Number(d.netPnl.toFixed(2)),
      barPct: maxAbs > 0 ? Math.max(10, Math.round((Math.abs(d.netPnl) / maxAbs) * 100)) : 0,
    };
  });
}

export function buildTopStrategySummaries(
  trades: ReadonlyArray<OverviewTradeLike>,
  strategies: ReadonlyArray<OverviewStrategyLike>,
  resolveRFn?: (t: OverviewTradeLike) => number | null,
  limit = 4
): StrategyVisualSummary[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const stratNameById = new Map<string, string>();
  for (const s of strategies || []) {
    if (s?.id && s?.name) stratNameById.set(s.id, s.name);
  }

  const map = new Map<string, { count: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }>();
  for (const t of closed) {
    const rawName = (t.strategyId && stratNameById.get(t.strategyId)) || t.strategy || 'Diğer / Etiketsiz';
    const cur = map.get(rawName) || { count: 0, wins: 0, losses: 0, netPnl: 0, rSum: 0, rCount: 0 };
    cur.count++;
    if (t.result === 'Win') cur.wins++;
    else if (t.result === 'Loss') cur.losses++;
    cur.netPnl += getNormalizedPnl(t);
    const r = resolveRFn ? resolveRFn(t) : Number(t.rMultiple ?? t.rr);
    if (typeof r === 'number' && Number.isFinite(r)) {
      cur.rSum += r;
      cur.rCount++;
    }
    map.set(rawName, cur);
  }

  return Array.from(map.entries())
    .map(([name, st]) => {
      const decided = st.wins + st.losses;
      return {
        name,
        count: st.count,
        wins: st.wins,
        winRate: decided > 0 ? Math.round((st.wins / decided) * 100) : 0,
        netPnl: Number(st.netPnl.toFixed(2)),
        avgR: st.rCount > 0 ? Number((st.rSum / st.rCount).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => b.count - a.count || b.netPnl - a.netPnl)
    .slice(0, limit);
}

export function buildSessionSummaries(
  trades: ReadonlyArray<OverviewTradeLike>
): SessionVisualSummary[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const order = ['London', 'NY', 'Asia', 'Overlap'];
  const map = new Map<string, { count: number; wins: number; losses: number; netPnl: number }>();
  for (const s of order) map.set(s, { count: 0, wins: 0, losses: 0, netPnl: 0 });

  for (const t of closed) {
    const sess = t.session && map.has(t.session) ? t.session : 'Diğer';
    const cur = map.get(sess) || { count: 0, wins: 0, losses: 0, netPnl: 0 };
    cur.count++;
    if (t.result === 'Win') cur.wins++;
    else if (t.result === 'Loss') cur.losses++;
    cur.netPnl += getNormalizedPnl(t);
    map.set(sess, cur);
  }

  const rows = Array.from(map.entries()).filter(([k, v]) => order.includes(k) || v.count > 0);
  const maxAbs = rows.reduce((mx, [, v]) => Math.max(mx, Math.abs(v.netPnl)), 0);

  return rows.map(([session, st]) => {
    const decided = st.wins + st.losses;
    return {
      session,
      count: st.count,
      wins: st.wins,
      winRate: decided > 0 ? Math.round((st.wins / decided) * 100) : 0,
      netPnl: Number(st.netPnl.toFixed(2)),
      barPct: maxAbs > 0 && st.count > 0 ? Math.max(8, Math.round((Math.abs(st.netPnl) / maxAbs) * 100)) : 0,
    };
  });
}

export function getRecentClosedTrades(
  trades: ReadonlyArray<OverviewTradeLike>,
  resolveRFn?: (t: OverviewTradeLike) => number | null,
  limit = 6
): Array<{
  id: string;
  date: string;
  pair: string;
  type: string;
  session: string;
  result: string;
  pnl: number;
  rVal: number | null;
}> {
  const closed = [...(Array.isArray(trades) ? trades : [])]
    .filter(isClosedTrade)
    .sort((a, b) => getTradeTimestampMs(b) - getTradeTimestampMs(a))
    .slice(0, limit);

  return closed.map((t) => {
    const r = resolveRFn ? resolveRFn(t) : Number(t.rMultiple ?? t.rr);
    return {
      id: String(t.id || ''),
      date: String(t.date || '').slice(0, 10),
      pair: String(t.pair || '-').toUpperCase(),
      type: String(t.type || 'Long'),
      session: String(t.session || '-'),
      result: String(t.result || 'BE'),
      pnl: getNormalizedPnl(t),
      rVal: typeof r === 'number' && Number.isFinite(r) ? Number(r.toFixed(2)) : null,
    };
  });
}

export function renderOverviewWelcomeHeader(
  host: HTMLElement | null,
  opts: {
    userName?: string;
    accountName?: string;
    isDemoMode: boolean;
    currency: string;
    stats: OverviewWelcomeStats;
    onAddTrade: () => void;
    onOpenCsv: () => void;
    onOpenCoach: () => void;
  }
): void {
  if (!host) return;
  const { stats, currency } = opts;
  const pnlCls = stats.todayPnl > 0 ? 'is-pos' : stats.todayPnl < 0 ? 'is-neg' : 'is-flat';
  const greetingName = opts.userName ? escapeHtmlText(opts.userName.split(' ')[0]) : 'Trader';
  const accBadge = opts.accountName ? escapeHtmlText(opts.accountName) : 'Tüm Hesaplar';

  const smartSummaryHtml =
    stats.todayCount > 0
      ? `<div class="pj-daily-smart-summary">
          <span class="pj-daily-smart-pill">Akıllı Günlük Özet</span>
          <span><strong>${stats.todayCount}</strong> kapalı işlem</span>
          <span class="pj-welcome-dot">·</span>
          <span>Net: <strong class="${pnlCls}">${formatFullCurrency(stats.todayPnl, currency)}</strong></span>
          ${stats.todayRiskPct > 0 ? `<span class="pj-welcome-dot">·</span><span>Kullanılan Risk: <strong>%${stats.todayRiskPct}</strong></span>` : ''}
          ${stats.todayBestSetup ? `<span class="pj-welcome-dot">·</span><span>Öne Çıkan: <strong>${escapeHtmlText(stats.todayBestSetup)}</strong></span>` : ''}
        </div>`
      : `<div class="pj-daily-smart-summary">
          <span class="pj-daily-smart-pill">Akıllı Günlük Özet</span>
          <span>Bugün kapanmış işlem yok · Toplam <strong>${stats.totalClosed}</strong> kapalı kayıt · Güncel ritim: <strong>${escapeHtmlText(stats.streakText)}</strong></span>
        </div>`;

  host.innerHTML = `
    <div class="glass-surface pj-surface-elevated pj-welcome-banner">
      <div class="pj-welcome-left">
        <div class="pj-welcome-title-row">
          <h2 class="pj-welcome-title">Hoş geldin, ${greetingName}</h2>
          <span class="pj-welcome-acc-pill">${accBadge}</span>
          ${opts.isDemoMode ? '<span class="pj-welcome-demo-pill">Örnek Demo Verisi</span>' : ''}
        </div>
        <div class="pj-welcome-meta-row">
          <span>Bugün: <strong>${stats.todayCount}</strong> işlem (${stats.todayWins}W · %${stats.todayWinRate} WR)</span>
          <span class="pj-welcome-dot">·</span>
          <span>Bugünkü Net: <strong class="pj-welcome-pnl ${pnlCls}">${formatFullCurrency(stats.todayPnl, currency)}</strong></span>
          <span class="pj-welcome-dot">·</span>
          <span>Durum: <strong>${escapeHtmlText(stats.streakText)}</strong></span>
          ${stats.openCount > 0 ? `<span class="pj-welcome-dot">·</span><span>Açık: <strong>${stats.openCount}</strong></span>` : ''}
        </div>
        ${smartSummaryHtml}
      </div>
      <div class="pj-welcome-actions">
        <button type="button" class="btn-primary pj-welcome-cta" data-pj-welcome-act="add">+ İşlem Ekle</button>
        <button type="button" class="global-filter-reset-btn pj-welcome-sec" data-pj-welcome-act="csv">CSV Aktar</button>
        <button type="button" class="global-filter-reset-btn pj-welcome-sec" data-pj-welcome-act="coach">AI Koç</button>
      </div>
    </div>
  `;

  host.querySelector('[data-pj-welcome-act="add"]')?.addEventListener('click', opts.onAddTrade);
  host.querySelector('[data-pj-welcome-act="csv"]')?.addEventListener('click', opts.onOpenCsv);
  host.querySelector('[data-pj-welcome-act="coach"]')?.addEventListener('click', opts.onOpenCoach);
}

export function injectKpiSparklines(
  secOverview: HTMLElement | null,
  series: KpiSparklineSeriesMap
): void {
  if (!secOverview) return;
  const mapping: Array<{
    statId: string;
    data: number[];
    stroke: string;
    fill: string;
  }> = [
    { statId: 'stat-total-trades', data: series.totalTrades, stroke: PJ_PALETTE.violetPrimary, fill: 'rgba(146, 118, 232, 0.16)' },
    { statId: 'stat-win-rate', data: series.winRate, stroke: PJ_PALETTE.positive, fill: PJ_PALETTE.positiveSoft },
    {
      statId: 'stat-net-pnl',
      data: series.netPnl,
      stroke: (series.netPnl[series.netPnl.length - 1] ?? 0) >= 0 ? PJ_PALETTE.positive : PJ_PALETTE.negative,
      fill: (series.netPnl[series.netPnl.length - 1] ?? 0) >= 0 ? PJ_PALETTE.positiveSoft : PJ_PALETTE.negativeSoft,
    },
    { statId: 'stat-profit-factor', data: series.profitFactor, stroke: PJ_PALETTE.tealMuted, fill: 'rgba(88, 195, 181, 0.16)' },
    { statId: 'stat-avg-rr', data: series.avgRR, stroke: PJ_PALETTE.violetSoft, fill: 'rgba(184, 169, 235, 0.16)' },
    { statId: 'stat-avg-win', data: series.avgWin, stroke: PJ_PALETTE.positive, fill: 'rgba(67, 201, 154, 0.14)' },
    { statId: 'stat-avg-loss', data: series.avgLoss, stroke: PJ_PALETTE.negative, fill: 'rgba(232, 117, 134, 0.14)' },
    {
      statId: 'stat-expectancy',
      data: series.expectancy,
      stroke: (series.expectancy[series.expectancy.length - 1] ?? 0) >= 0 ? PJ_PALETTE.violetPrimary : PJ_PALETTE.negative,
      fill: (series.expectancy[series.expectancy.length - 1] ?? 0) >= 0 ? 'rgba(146, 118, 232, 0.16)' : PJ_PALETTE.negativeSoft,
    },
  ];

  for (const item of mapping) {
    const valEl = secOverview.querySelector(`#${item.statId}`);
    const card = valEl?.closest('.stat-card') as HTMLElement | null;
    if (!card) continue;
    let host = card.querySelector('.pj-kpi-spark-host') as HTMLElement | null;
    if (!host) {
      host = document.createElement('div');
      host.className = 'pj-kpi-spark-host';
      card.appendChild(host);
    }
    host.innerHTML = buildSparklineSvg(item.data, {
      width: 148,
      height: 28,
      strokeColor: item.stroke,
      fillColor: item.fill,
      ariaLabel: `${item.statId} trendi`,
    });
  }
}

export function renderOverviewVisualGrid(
  host: HTMLElement | null,
  input: {
    trades: ReadonlyArray<OverviewTradeLike>;
    strategies: ReadonlyArray<OverviewStrategyLike>;
    currency: string;
    todayKey: string;
    resolveRFn?: (t: OverviewTradeLike) => number | null;
    onOpenCalendar: () => void;
    onOpenTrade: (tradeId: string) => void;
    onOpenJournal: () => void;
  }
): void {
  if (!host) return;
  const heatmap = buildLast28DaysHeatmap(input.trades, input.todayKey);
  const weekdays = buildWeekdayPerformanceBars(input.trades);
  const sessions = buildSessionSummaries(input.trades);
  const topStrategies = buildTopStrategySummaries(input.trades, input.strategies, input.resolveRFn, 4);
  const recent = getRecentClosedTrades(input.trades, input.resolveRFn, 6);

  const hmHtml = heatmap
    .map((d) => {
      const title = `${d.dateKey} (${d.weekdayShort}): ${d.count} işlem · ${formatFullCurrency(d.pnl, input.currency)}`;
      return `<div class="pj-ov-hm-cell is-${d.sign} lv-${d.level}" title="${escapeHtmlText(title)}">
        <span class="pj-ov-hm-day">${escapeHtmlText(d.dayNum)}</span>
      </div>`;
    })
    .join('');

  const wdHtml = weekdays
    .map((w) => {
      const cls = w.netPnl > 0 ? 'is-pos' : w.netPnl < 0 ? 'is-neg' : 'is-flat';
      return `<div class="pj-ov-bar-row">
        <span class="pj-ov-bar-lbl">${escapeHtmlText(w.label)}</span>
        <div class="pj-ov-bar-track">
          <div class="pj-ov-bar-fill ${cls}" style="width:${w.barPct}%;"></div>
        </div>
        <span class="pj-ov-bar-val ${cls}">${w.count > 0 ? formatShortCurrency(w.netPnl, input.currency) : '-'}</span>
        <span class="pj-ov-bar-sub">${w.count} işl</span>
      </div>`;
    })
    .join('');

  const sessHtml = sessions
    .map((s) => {
      const cls = s.netPnl > 0 ? 'is-pos' : s.netPnl < 0 ? 'is-neg' : 'is-flat';
      return `<div class="pj-ov-bar-row">
        <span class="pj-ov-bar-lbl">${escapeHtmlText(s.session)}</span>
        <div class="pj-ov-bar-track">
          <div class="pj-ov-bar-fill ${cls}" style="width:${s.barPct}%;"></div>
        </div>
        <span class="pj-ov-bar-val ${cls}">${s.count > 0 ? formatShortCurrency(s.netPnl, input.currency) : '-'}</span>
        <span class="pj-ov-bar-sub">%${s.winRate} WR</span>
      </div>`;
    })
    .join('');

  const stratHtml =
    topStrategies.length > 0
      ? topStrategies
          .map((st) => {
            const cls = st.netPnl >= 0 ? 'is-pos' : 'is-neg';
            const ring = buildProgressRingSvg(st.winRate, {
              size: 44,
              strokeWidth: 4.5,
              color: st.winRate >= 50 ? PJ_PALETTE.positive : PJ_PALETTE.warning,
              label: `${st.winRate}%`,
            });
            return `<div class="pj-ov-strat-row">
              <div class="pj-ov-strat-ring">${ring}</div>
              <div class="pj-ov-strat-meta">
                <strong title="${escapeHtmlText(st.name)}">${escapeHtmlText(st.name)}</strong>
                <span>${st.count} işlem · Ort ${st.avgR >= 0 ? '+' : ''}${st.avgR}R</span>
              </div>
              <div class="pj-ov-strat-pnl ${cls}">${formatShortCurrency(st.netPnl, input.currency)}</div>
            </div>`;
          })
          .join('')
      : '<div class="pj-ov-empty">Strateji bazlı performans için sonuçlanmış işlem ekleyin.</div>';

  const recentHtml =
    recent.length > 0
      ? recent
          .map((r) => {
            const cls = r.pnl > 0 ? 'is-pos' : r.pnl < 0 ? 'is-neg' : 'is-flat';
            const dirCls = r.type.toLowerCase() === 'short' ? 'is-short' : 'is-long';
            const rBadge = r.rVal !== null ? `${r.rVal >= 0 ? '+' : ''}${r.rVal}R` : r.result;
            return `<button type="button" class="pj-ov-recent-row" data-pj-open-trade="${escapeHtmlText(r.id)}">
              <span class="pj-ov-recent-pair">${escapeHtmlText(r.pair)}</span>
              <span class="pj-ov-dir-chip ${dirCls}">${escapeHtmlText(r.type)}</span>
              <span class="pj-ov-recent-date">${escapeHtmlText(r.date)} · ${escapeHtmlText(r.session)}</span>
              <span class="pj-ov-r-chip">${escapeHtmlText(rBadge)}</span>
              <strong class="pj-ov-recent-pnl ${cls}">${formatFullCurrency(r.pnl, input.currency)}</strong>
            </button>`;
          })
          .join('')
      : '<div class="pj-ov-empty">Henüz kapanmış işlem kaydı bulunmuyor.</div>';

  host.innerHTML = `
    <div class="glass-surface pj-ov-vis-card">
      <div class="pj-ov-vis-head">
        <div>
          <h4>Son 28 Gün Aktivite Haritası</h4>
          <span class="pj-ov-vis-sub">Günlük yoğunluk ve kâr/zarar dağılımı</span>
        </div>
        <button type="button" class="pj-coach-clear-btn" data-pj-vis-act="calendar">Takvime Git →</button>
      </div>
      <div class="pj-ov-hm-grid">${hmHtml}</div>
    </div>

    <div class="glass-surface pj-ov-vis-card">
      <div class="pj-ov-vis-head">
        <div>
          <h4>Hafta İçi &amp; Seans Performansı</h4>
          <span class="pj-ov-vis-sub">Günlük ritim (Pzt–Cum) ve seans verimliliği</span>
        </div>
      </div>
      <div class="pj-ov-bars-split">
        <div class="pj-ov-bars-col">
          <div class="pj-ov-col-label">Günler (Pzt–Cum)</div>
          ${wdHtml}
        </div>
        <div class="pj-ov-bars-col">
          <div class="pj-ov-col-label">Seanslar</div>
          ${sessHtml}
        </div>
      </div>
    </div>

    <div class="glass-surface pj-ov-vis-card">
      <div class="pj-ov-vis-head">
        <div>
          <h4>Öne Çıkan Stratejiler</h4>
          <span class="pj-ov-vis-sub">Kazanma oranı halkaları ve ortalama R</span>
        </div>
      </div>
      <div class="pj-ov-strat-list">${stratHtml}</div>
    </div>

    <div class="glass-surface pj-ov-vis-card">
      <div class="pj-ov-vis-head">
        <div>
          <h4>Son İşlemler</h4>
          <span class="pj-ov-vis-sub">Detay modalını açmak için satıra tıklayın</span>
        </div>
        <button type="button" class="pj-coach-clear-btn" data-pj-vis-act="journal">Tümünü Gör →</button>
      </div>
      <div class="pj-ov-recent-list">${recentHtml}</div>
    </div>
  `;

  host.querySelector('[data-pj-vis-act="calendar"]')?.addEventListener('click', input.onOpenCalendar);
  host.querySelector('[data-pj-vis-act="journal"]')?.addEventListener('click', input.onOpenJournal);
  host.querySelectorAll('[data-pj-open-trade]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pj-open-trade');
      if (id) input.onOpenTrade(id);
    });
  });
}
