import {
  BEHAVIOR_EMOTION_TAGS,
  computePlaybookDisciplineStats,
  normalizeTradeTags,
} from '../analytics-pro.ts';
import { getNormalizedSignedPnl } from '../journal-extras.ts';

export type ReportCategory =
  | 'time'
  | 'instrument'
  | 'strategy'
  | 'tags'
  | 'risk'
  | 'behavior'
  | 'direction'
  | 'propFirm'
  | 'backtest'
  | 'period';

export type TimeSubMode = 'hour' | 'weekday' | 'session' | 'month';

export interface ReportRow {
  label: string;
  count: number;
  wins: number;
  losses: number;
  be: number;
  winRate: number;
  netPnl: number;
  avgR: number | null;
  profitFactor: number | null;
  extra?: string;
}

export interface ReportSummary {
  rows: ReportRow[];
  totalClosed: number;
  totalNetPnl: number;
  overallWinRate: number;
  overallAvgR: number | null;
  bestSegment: ReportRow | null;
  weakestSegment: ReportRow | null;
}

const WEEKDAY_NAMES_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const WEEKDAY_ORDER_MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

function closedOnly(trades: unknown[]): any[] {
  return (Array.isArray(trades) ? trades : []).filter(
    (t: any) => t && t.result !== 'Open' && t.status !== 'OPEN'
  );
}

function finalizeRows(
  buckets: Map<string, { label: string; count: number; wins: number; losses: number; be: number; netPnl: number; grossWin: number; grossLossAbs: number; rSum: number; rCnt: number; extraParts: string[] }>,
  preserveOrder = false,
  closedTrades: any[] = [],
  resolveR?: (t: any) => number | null
): ReportSummary {
  const rows: ReportRow[] = [];

  for (const b of buckets.values()) {
    const dec = b.wins + b.losses;
    const winRate = dec > 0 ? Number(((b.wins / dec) * 100).toFixed(1)) : 0;
    const avgR = b.rCnt > 0 ? Number((b.rSum / b.rCnt).toFixed(2)) : null;
    const profitFactor =
      b.grossLossAbs > 0 ? Number((b.grossWin / b.grossLossAbs).toFixed(2)) : b.grossWin > 0 ? null : 0;
    rows.push({
      label: b.label,
      count: b.count,
      wins: b.wins,
      losses: b.losses,
      be: b.be,
      winRate,
      netPnl: Number(b.netPnl.toFixed(2)),
      avgR,
      profitFactor,
      extra: b.extraParts.length > 0 ? b.extraParts[0] : undefined,
    });
  }

  if (!preserveOrder) {
    rows.sort((a, b) => b.netPnl - a.netPnl || b.count - a.count);
  }

  const nonZero = rows.filter((r) => r.count > 0);
  let bestSegment: ReportRow | null = null;
  let weakestSegment: ReportRow | null = null;
  if (nonZero.length > 0) {
    bestSegment = [...nonZero].sort((a, b) => b.netPnl - a.netPnl || b.winRate - a.winRate)[0];
    weakestSegment = [...nonZero].sort((a, b) => a.netPnl - b.netPnl || a.winRate - b.winRate)[0];
  }

  // Compute unique overall totals from closedTrades (avoids double-counting multi-tag or behavior+discipline buckets)
  let totalClosed = 0;
  let totalWins = 0;
  let totalLosses = 0;
  let totalNetPnl = 0;
  let totalRSum = 0;
  let totalRCnt = 0;
  for (const t of closedTrades) {
    totalClosed += 1;
    totalNetPnl += getNormalizedSignedPnl(t);
    if (t.result === 'Win') totalWins += 1;
    else if (t.result === 'Loss') totalLosses += 1;
    if (resolveR) {
      const r = resolveR(t);
      if (r !== null && Number.isFinite(r)) {
        totalRSum += r;
        totalRCnt += 1;
      }
    }
  }

  const totalDec = totalWins + totalLosses;
  return {
    rows,
    totalClosed,
    totalNetPnl: Number(totalNetPnl.toFixed(2)),
    overallWinRate: totalDec > 0 ? Number(((totalWins / totalDec) * 100).toFixed(1)) : 0,
    overallAvgR: totalRCnt > 0 ? Number((totalRSum / totalRCnt).toFixed(2)) : null,
    bestSegment,
    weakestSegment,
  };
}

function accumulateBucket(
  map: Map<string, any>,
  key: string,
  label: string,
  trade: any,
  resolveR: (t: any) => number | null,
  extra = ''
): void {
  let b = map.get(key);
  if (!b) {
    b = {
      label,
      count: 0,
      wins: 0,
      losses: 0,
      be: 0,
      netPnl: 0,
      grossWin: 0,
      grossLossAbs: 0,
      rSum: 0,
      rCnt: 0,
      extraParts: extra ? [extra] : [],
    };
    map.set(key, b);
  }
  const pnl = getNormalizedSignedPnl(trade);
  b.count += 1;
  b.netPnl += pnl;
  if (pnl > 0) b.grossWin += pnl;
  else if (pnl < 0) b.grossLossAbs += Math.abs(pnl);

  if (trade.result === 'Win') b.wins += 1;
  else if (trade.result === 'Loss') b.losses += 1;
  else b.be += 1;

  const r = resolveR(trade);
  if (r !== null && Number.isFinite(r)) {
    b.rSum += r;
    b.rCnt += 1;
  }
}

export function computeTimeBreakdownReport(
  trades: unknown[],
  mode: TimeSubMode,
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();

  if (mode === 'weekday') {
    for (const dayIdx of WEEKDAY_ORDER_MON_FIRST) {
      map.set(String(dayIdx), {
        label: WEEKDAY_NAMES_TR[dayIdx],
        count: 0,
        wins: 0,
        losses: 0,
        be: 0,
        netPnl: 0,
        grossWin: 0,
        grossLossAbs: 0,
        rSum: 0,
        rCnt: 0,
        extraParts: [],
      });
    }
    for (const t of closed) {
      const d = new Date(String(t.datetime || t.createdAt || ''));
      if (!Number.isFinite(d.getTime())) continue;
      const key = String(d.getDay());
      accumulateBucket(map, key, WEEKDAY_NAMES_TR[d.getDay()], t, resolveR);
    }
    return finalizeRows(map, true, closed, resolveR);
  }

  if (mode === 'session') {
    for (const s of ['Asia', 'London', 'Overlap', 'New York']) {
      map.set(s, {
        label: s,
        count: 0,
        wins: 0,
        losses: 0,
        be: 0,
        netPnl: 0,
        grossWin: 0,
        grossLossAbs: 0,
        rSum: 0,
        rCnt: 0,
        extraParts: [],
      });
    }
    for (const t of closed) {
      const s = map.has(t.session) ? t.session : 'New York';
      accumulateBucket(map, s, s, t, resolveR);
    }
    return finalizeRows(map, true, closed, resolveR);
  }

  if (mode === 'month') {
    for (const t of closed) {
      const raw = String(t.datetime || t.createdAt || '');
      const ym = raw.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym)) continue;
      accumulateBucket(map, ym, ym, t, resolveR);
    }
    const ordered = new Map(Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0])));
    return finalizeRows(ordered, true, closed, resolveR);
  }

  // 'hour'
  for (const t of closed) {
    const d = new Date(String(t.datetime || t.createdAt || ''));
    if (!Number.isFinite(d.getTime())) continue;
    const h = d.getHours();
    const key = String(h).padStart(2, '0');
    accumulateBucket(map, key, `${key}:00 - ${key}:59`, t, resolveR);
  }
  const ordered = new Map(Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0])));
  return finalizeRows(ordered, true, closed, resolveR);
}

export function computeInstrumentReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();
  for (const t of closed) {
    const pair = String(t.pair || 'BİLİNMEYEN').trim().toUpperCase() || 'BİLİNMEYEN';
    accumulateBucket(map, pair, pair, t, resolveR);
  }
  return finalizeRows(map, false, closed, resolveR);
}

export function computeStrategyReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();
  for (const t of closed) {
    const strat = String(t.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup';
    accumulateBucket(map, strat, strat, t, resolveR);
  }
  for (const [strat, bucket] of map.entries()) {
    const sTrades = closed.filter((t) => (String(t.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup') === strat);
    const pb = computePlaybookDisciplineStats(sTrades, resolveR);
    bucket.extraParts = pb.avgDisciplineScore !== null ? [`Disiplin %${pb.avgDisciplineScore}`] : ['Kural verisi yok'];
  }
  return finalizeRows(map, false, closed, resolveR);
}

export function computeTagReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();
  for (const t of closed) {
    const tags = normalizeTradeTags(t.tags);
    if (tags.length === 0) {
      accumulateBucket(map, '__none__', 'Etiketsiz İşlemler', t, resolveR);
      continue;
    }
    for (const tg of tags) {
      accumulateBucket(map, tg.toLowerCase(), tg, t, resolveR);
    }
  }
  return finalizeRows(map, false, closed, resolveR);
}

export function computeRiskReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const buckets = [
    { key: 'r_big_loss', label: '< -1.5R (Büyük Kayıp)', match: (r: number) => r < -1.5 },
    { key: 'r_std_loss', label: '-1.5R .. -0.5R (Standart Stop)', match: (r: number) => r >= -1.5 && r < -0.5 },
    { key: 'r_be', label: '-0.5R .. +0.5R (Başabaş / Küçük)', match: (r: number) => r >= -0.5 && r < 0.5 },
    { key: 'r_mod_win', label: '+0.5R .. +1.5R', match: (r: number) => r >= 0.5 && r < 1.5 },
    { key: 'r_good_win', label: '+1.5R .. +2.5R', match: (r: number) => r >= 1.5 && r < 2.5 },
    { key: 'r_great_win', label: '>= +2.5R (Yüksek R:R)', match: (r: number) => r >= 2.5 },
  ];

  const map = new Map<string, any>();
  for (const bk of buckets) {
    map.set(bk.key, {
      label: bk.label,
      count: 0,
      wins: 0,
      losses: 0,
      be: 0,
      netPnl: 0,
      grossWin: 0,
      grossLossAbs: 0,
      rSum: 0,
      rCnt: 0,
      extraParts: [],
    });
  }

  for (const t of closed) {
    const r = resolveR(t);
    if (r === null || !Number.isFinite(r)) continue;
    const hit = buckets.find((b) => b.match(r));
    if (hit) accumulateBucket(map, hit.key, hit.label, t, resolveR);
  }

  return finalizeRows(map, true, closed, resolveR);
}

export function computeBehaviorReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const behaviorLower = new Set(BEHAVIOR_EMOTION_TAGS.map((x) => x.toLowerCase()));
  const map = new Map<string, any>();

  for (const bTag of BEHAVIOR_EMOTION_TAGS) {
    map.set(bTag.toLowerCase(), {
      label: bTag,
      count: 0,
      wins: 0,
      losses: 0,
      be: 0,
      netPnl: 0,
      grossWin: 0,
      grossLossAbs: 0,
      rSum: 0,
      rCnt: 0,
      extraParts: ['Duygu / Davranış'],
    });
  }

  for (const t of closed) {
    const tags = normalizeTradeTags(t.tags);
    for (const tg of tags) {
      if (behaviorLower.has(tg.toLowerCase()) || /fomo|stres|sakin|panik|acele|sabır|intikam|tereddüt/i.test(tg)) {
        accumulateBucket(map, tg.toLowerCase(), tg, t, resolveR, 'Duygu / Davranış');
      }
    }
  }

  // Also add discipline high vs low comparison rows
  const highDisc = closed.filter((t) => Number(t.disciplineScore) >= 80);
  const lowDisc = closed.filter(
    (t) => t.disciplineScore !== null && t.disciplineScore !== undefined && Number.isFinite(Number(t.disciplineScore)) && Number(t.disciplineScore) < 80
  );
  highDisc.forEach((t) => accumulateBucket(map, '_disc_high', 'Yüksek Disiplin (>= %80)', t, resolveR, 'Kural Uyumu'));
  lowDisc.forEach((t) => accumulateBucket(map, '_disc_low', 'Düşük Disiplin (< %80)', t, resolveR, 'Kural Sapması'));

  const filtered = new Map(Array.from(map.entries()).filter(([, v]) => v.count > 0));
  return finalizeRows(filtered, false, closed, resolveR);
}

export function resolveTradeHoldMinutes(trade: any): number | null {
  if (!trade) return null;
  const openRaw = trade.entryTime || trade.openTime || trade.datetime;
  const closeRaw = trade.closeTime || trade.exitTime;
  if (openRaw && closeRaw) {
    const t1 = Date.parse(String(openRaw));
    const t2 = Date.parse(String(closeRaw));
    if (Number.isFinite(t1) && Number.isFinite(t2) && t2 >= t1) {
      return Math.round((t2 - t1) / 60_000);
    }
  }
  const explicitMin = Number(trade.durationMinutes ?? trade.holdMinutes);
  if (Number.isFinite(explicitMin) && explicitMin >= 0) return explicitMin;
  return null;
}

export function computeDirectionAndDurationReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();

  for (const t of closed) {
    const dir = t.direction === 'Short' ? 'Short' : 'Long';
    const holdMin = resolveTradeHoldMinutes(t);
    let durLabel = 'Süre Kayıtsız';
    if (holdMin !== null) {
      if (holdMin < 15) durLabel = '< 15 dk';
      else if (holdMin < 60) durLabel = '15–60 dk';
      else if (holdMin <= 240) durLabel = '1–4 saat';
      else durLabel = '> 4 saat';
    }
    accumulateBucket(map, `dir_${dir}`, `${dir} İşlemler`, t, resolveR, 'Yön');
    if (holdMin !== null) {
      accumulateBucket(map, `dur_${durLabel}`, `Tutma: ${durLabel}`, t, resolveR, 'Süre');
    }
  }

  return finalizeRows(map, true, closed, resolveR);
}

export function computePropFirmReport(
  trades: unknown[],
  accounts: ReadonlyArray<Record<string, unknown>>,
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const accMap = new Map<string, Record<string, unknown>>();
  for (const a of Array.isArray(accounts) ? accounts : []) {
    if (a?.id) accMap.set(String(a.id), a);
  }
  const map = new Map<string, any>();
  for (const t of closed) {
    const aid = String(t.accountId || 'acc_default_main');
    const acc = accMap.get(aid);
    const label = acc ? String(acc.name || acc.firm || aid) : aid === 'acc_default_main' ? 'Ana Hesap' : aid;
    const stage = acc?.stage ? String(acc.stage) : '';
    accumulateBucket(map, aid, label, t, resolveR, stage);
  }
  return finalizeRows(map, false, closed, resolveR);
}

export function computeBacktestSummaryReport(
  backtestTrades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(backtestTrades);
  const map = new Map<string, any>();
  for (const t of closed) {
    const strat = String(t.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup';
    const pair = String(t.pair || '—').toUpperCase();
    accumulateBucket(map, `${strat}|${pair}`, `${strat} · ${pair}`, t, resolveR, 'Backtest');
  }
  return finalizeRows(map, false, closed, resolveR);
}

export function computeWeeklyMonthlyReport(
  trades: unknown[],
  resolveR: (t: any) => number | null
): ReportSummary {
  const closed = closedOnly(trades);
  const map = new Map<string, any>();
  for (const t of closed) {
    const raw = String(t.datetime || t.createdAt || '');
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) continue;
    const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const weekOfMonth = Math.min(5, Math.floor((d.getDate() - 1) / 7) + 1);
    const key = `${monthKey}-H${weekOfMonth}`;
    accumulateBucket(map, key, `${monthKey} · ${weekOfMonth}. Hafta`, t, resolveR, 'Haftalık');
  }
  const ordered = new Map(Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0])));
  return finalizeRows(ordered, true, closed, resolveR);
}

export function formatReportCurrency(amount: number, currency = '$', includePlus = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (safe < 0) return `-${currency}${formatted}`;
  return `${includePlus && safe > 0 ? '+' : ''}${currency}${formatted}`;
}

export function buildReportInsightText(category: ReportCategory, summary: ReportSummary, currency = '$'): string {
  if (summary.totalClosed === 0 || summary.rows.length === 0) {
    return 'Seçili filtreler için henüz kapanmış işlem bulunmuyor; işlem eklendikçe otomatik içgörü üretilir.';
  }
  const best = summary.bestSegment;
  const worst = summary.weakestSegment;
  if (!best) return `${summary.totalClosed} işlem incelendi.`;

  const fmt = (n: number) => formatReportCurrency(n, currency, true);
  if (best && worst && best.label !== worst.label && worst.netPnl < 0) {
    if (category === 'behavior') {
      return `En kârlı davranış profili "${best.label}" (${fmt(best.netPnl)}), en maliyetli kalıp ise "${worst.label}" (${fmt(worst.netPnl)}).`;
    }
    return `En güçlü performans "${best.label}" (${fmt(best.netPnl)}, %${best.winRate} WR); en çok kayıp "${worst.label}" (${fmt(worst.netPnl)}) segmentinde oluştu.`;
  }
  return `"${best.label}" ${best.count} işlemde ${fmt(best.netPnl)} net sonuç ve %${best.winRate} kazanma oranı ile öne çıkıyor.`;
}

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildReportCsv(summary: ReportSummary): string {
  const headers = ['Segment', 'İşlem', 'Kazanç', 'Kayıp', 'Başabaş', 'Win Rate (%)', 'Net P/L', 'Ort. R', 'Profit Factor', 'Not'];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of summary.rows) {
    lines.push(
      [
        r.label,
        r.count,
        r.wins,
        r.losses,
        r.be,
        r.winRate,
        r.netPnl,
        r.avgR !== null ? r.avgR : '',
        r.profitFactor !== null ? r.profitFactor : '∞',
        r.extra || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

const REPORT_TABS: Array<{ id: ReportCategory; label: string; linkCardId: string; linkLabel: string }> = [
  { id: 'time', label: 'Zaman', linkCardId: 'analyticsHeatmapCard', linkLabel: 'Gün × Saat Isı Haritasına Git' },
  { id: 'instrument', label: 'Enstrüman', linkCardId: 'analyticsHeatmapCard', linkLabel: 'Performans Analizine Git' },
  { id: 'strategy', label: 'Strateji / Playbook', linkCardId: 'analyticsPlaybookCard', linkLabel: 'Playbook Attribution Kartına Git' },
  { id: 'tags', label: 'Etiketler & Hatalar', linkCardId: 'analyticsTagStatsCard', linkLabel: 'Etiket Analizi Kartına Git' },
  { id: 'risk', label: 'Risk (R:R & DD)', linkCardId: 'analyticsMonteCarloCard', linkLabel: 'Monte Carlo Simülatörüne Git' },
  { id: 'behavior', label: 'Davranış & Psikoloji', linkCardId: 'analyticsTiltMistakeCard', linkLabel: 'Hata Maliyeti & Tiltmeter Kartına Git' },
  { id: 'direction', label: 'Long/Short & Süre', linkCardId: 'analyticsWhatIfCard', linkLabel: 'What-If R:R Simülatörüne Git' },
  { id: 'propFirm', label: 'Prop Hesap & Risk', linkCardId: 'propAccountTrackerCard', linkLabel: 'Prop Takip Kartına Git' },
  { id: 'backtest', label: 'Backtest Raporu', linkCardId: 'analyticsNextGenHost', linkLabel: 'Backtest vs Canlı Karşılaştırma' },
  { id: 'period', label: 'Haftalık & Aylık', linkCardId: 'analyticsHeatmapCard', linkLabel: 'Dönem Analizine Git' },
];

let activeCategory: ReportCategory = 'time';
let activeTimeMode: TimeSubMode = 'weekday';
let reportChartInstance: { destroy: () => void } | null = null;

export function setActiveReportCategory(cat: ReportCategory): void {
  activeCategory = cat;
}

export interface ReportsRenderContext {
  filteredTrades: any[];
  backtestTrades?: any[];
  accounts?: any[];
  currency: string;
  resolveR: (t: any) => number | null;
}

export function scrollToAnalyticsCard(cardId: string): void {
  const switchTab = (window as unknown as { switchTab?: (t: string) => void }).switchTab;
  if (typeof switchTab === 'function') switchTab(cardId === 'propAccountTrackerCard' ? 'overview' : 'analytics');
  requestAnimationFrame(() => {
    setTimeout(() => {
      document.getElementById(cardId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  });
}

function computeSummaryForCategory(ctx: ReportsRenderContext): ReportSummary {
  switch (activeCategory) {
    case 'time':
      return computeTimeBreakdownReport(ctx.filteredTrades, activeTimeMode, ctx.resolveR);
    case 'instrument':
      return computeInstrumentReport(ctx.filteredTrades, ctx.resolveR);
    case 'strategy':
      return computeStrategyReport(ctx.filteredTrades, ctx.resolveR);
    case 'tags':
      return computeTagReport(ctx.filteredTrades, ctx.resolveR);
    case 'risk':
      return computeRiskReport(ctx.filteredTrades, ctx.resolveR);
    case 'behavior':
      return computeBehaviorReport(ctx.filteredTrades, ctx.resolveR);
    case 'direction':
      return computeDirectionAndDurationReport(ctx.filteredTrades, ctx.resolveR);
    case 'propFirm':
      return computePropFirmReport(ctx.filteredTrades, ctx.accounts || [], ctx.resolveR);
    case 'backtest':
      return computeBacktestSummaryReport(ctx.backtestTrades || [], ctx.resolveR);
    case 'period':
      return computeWeeklyMonthlyReport(ctx.filteredTrades, ctx.resolveR);
  }
}

export function renderReportsCenter(ctx: ReportsRenderContext): void {
  const sec = document.getElementById('sec-reports');
  if (!sec) return;

  const summary = computeSummaryForCategory(ctx);
  const insightText = buildReportInsightText(activeCategory, summary, ctx.currency);
  const activeTabMeta = REPORT_TABS.find((t) => t.id === activeCategory) || REPORT_TABS[0];

  sec.replaceChildren();

  const headerCard = document.createElement('div');
  headerCard.className = 'glass-surface';
  headerCard.style.padding = '22px 24px';
  headerCard.style.marginBottom = '18px';

  const topRow = document.createElement('div');
  topRow.className = 'pj-report-toolbar';

  const titleBox = document.createElement('div');
  const h3 = document.createElement('h3');
  h3.style.margin = '0 0 4px 0';
  h3.style.fontSize = '1.1rem';
  h3.style.fontWeight = '800';
  h3.textContent = 'Raporlar Merkezi';
  const sub = document.createElement('p');
  sub.style.margin = '0';
  sub.style.fontSize = '0.82rem';
  sub.style.color = 'var(--text-secondary)';
  sub.textContent = `Aktif filtre kapsamındaki ${summary.totalClosed} kapanmış işlem ${REPORT_TABS.length} boyutta analiz ediliyor.`;
  titleBox.append(h3, sub);

  const rightBtns = document.createElement('div');
  rightBtns.className = 'pj-report-no-print';
  rightBtns.style.display = 'flex';
  rightBtns.style.gap = '8px';
  rightBtns.style.flexWrap = 'wrap';

  const deepLinkBtn = document.createElement('button');
  deepLinkBtn.type = 'button';
  deepLinkBtn.className = 'global-filter-reset-btn';
  deepLinkBtn.textContent = `${activeTabMeta.linkLabel} →`;
  deepLinkBtn.addEventListener('click', () => scrollToAnalyticsCard(activeTabMeta.linkCardId));

  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.id = 'pjReportPrintBtn';
  printBtn.className = 'global-filter-reset-btn';
  printBtn.textContent = 'Yazdır / PDF';
  printBtn.addEventListener('click', () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  });

  const csvBtn = document.createElement('button');
  csvBtn.type = 'button';
  csvBtn.className = 'btn-primary';
  csvBtn.style.padding = '8px 14px';
  csvBtn.style.fontSize = '0.8rem';
  csvBtn.textContent = 'Raporu CSV İndir';
  csvBtn.addEventListener('click', () => {
    const csv = buildReportCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prop-journal-rapor-${activeCategory}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  rightBtns.append(deepLinkBtn, printBtn, csvBtn);
  topRow.append(titleBox, rightBtns);

  const tabsRow = document.createElement('div');
  tabsRow.className = 'pj-reports-tabs';
  tabsRow.setAttribute('role', 'tablist');
  REPORT_TABS.forEach((tab) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pj-report-tab-btn${tab.id === activeCategory ? ' active' : ''}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', tab.id === activeCategory ? 'true' : 'false');
    b.textContent = tab.label;
    b.addEventListener('click', () => {
      activeCategory = tab.id;
      renderReportsCenter(ctx);
    });
    tabsRow.appendChild(b);
  });

  headerCard.append(topRow, tabsRow);

  if (activeCategory === 'time') {
    const subWrap = document.createElement('div');
    subWrap.className = 'pj-report-subtabs';
    const subModes: Array<{ id: TimeSubMode; label: string }> = [
      { id: 'weekday', label: 'Haftanın Günü' },
      { id: 'hour', label: 'Saat Dilimi' },
      { id: 'session', label: 'Seans' },
      { id: 'month', label: 'Aylık' },
    ];
    subModes.forEach((m) => {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = `pj-report-subbtn${activeTimeMode === m.id ? ' active' : ''}`;
      sb.textContent = m.label;
      sb.addEventListener('click', () => {
        activeTimeMode = m.id;
        renderReportsCenter(ctx);
      });
      subWrap.appendChild(sb);
    });
    headerCard.appendChild(subWrap);
  }

  sec.appendChild(headerCard);

  // Insight bar
  const insightEl = document.createElement('div');
  insightEl.className = 'pj-report-insight';
  insightEl.textContent = insightText;
  sec.appendChild(insightEl);

  // KPI strip
  const kpiStrip = document.createElement('div');
  kpiStrip.className = 'pj-report-kpis';
  const kpiItems = [
    { k: 'Kapanmış İşlem', v: String(summary.totalClosed) },
    { k: 'Win Rate', v: `%${summary.overallWinRate}` },
    {
      k: 'Toplam Net P/L',
      v: formatReportCurrency(summary.totalNetPnl, ctx.currency, true),
    },
    { k: 'Ortalama R', v: summary.overallAvgR !== null ? `${summary.overallAvgR > 0 ? '+' : ''}${summary.overallAvgR}R` : '—' },
  ];
  kpiItems.forEach((item) => {
    const box = document.createElement('div');
    box.className = 'pj-report-kpi-box';
    const kEl = document.createElement('span');
    kEl.className = 'pj-report-kpi-k';
    kEl.textContent = item.k;
    const vEl = document.createElement('span');
    vEl.className = 'pj-report-kpi-v';
    vEl.textContent = item.v;
    box.append(kEl, vEl);
    kpiStrip.appendChild(box);
  });
  sec.appendChild(kpiStrip);

  if (summary.bestSegment || summary.weakestSegment) {
    const hiGrid = document.createElement('div');
    hiGrid.className = 'pj-report-highlight-pair';
    const makeHiCard = (title: string, seg: ReportRow | null, isBest: boolean) => {
      if (!seg) return null;
      const box = document.createElement('div');
      box.className = `glass-surface pj-report-hi-card ${isBest ? 'is-best' : 'is-weak'}`;
      const cap = document.createElement('span');
      cap.className = 'pj-report-hi-cap';
      cap.textContent = title;
      const nameEl = document.createElement('strong');
      nameEl.className = 'pj-report-hi-name';
      nameEl.textContent = seg.label;
      const meta = document.createElement('div');
      meta.className = 'pj-report-hi-meta';
      meta.textContent = `${seg.count} işlem · %${seg.winRate} WR · ${formatReportCurrency(seg.netPnl, ctx.currency, true)}`;
      box.append(cap, nameEl, meta);
      return box;
    };
    const bCard = makeHiCard('En Güçlü Segment', summary.bestSegment, true);
    const wCard = summary.weakestSegment && summary.weakestSegment.label !== summary.bestSegment?.label
      ? makeHiCard('En Zayıf / İyileştirme Alanı', summary.weakestSegment, false)
      : null;
    if (bCard) hiGrid.appendChild(bCard);
    if (wCard) hiGrid.appendChild(wCard);
    if (hiGrid.childElementCount > 0) sec.appendChild(hiGrid);
  }

  // Chart + Table grid
  const grid = document.createElement('div');
  grid.className = 'pj-report-grid';

  const chartCard = document.createElement('div');
  chartCard.className = 'glass-surface chart-container-card';
  const chartTitle = document.createElement('h4');
  chartTitle.className = 'chart-title';
  chartTitle.textContent = `${activeTabMeta.label} Net P/L Dağılımı`;
  const chartWrap = document.createElement('div');
  chartWrap.className = 'chart-canvas-wrapper';
  chartWrap.style.height = '300px';
  chartWrap.style.position = 'relative';
  const canvas = document.createElement('canvas');
  canvas.id = 'pjReportChart';
  chartWrap.appendChild(canvas);
  if (summary.totalClosed === 0) {
    canvas.style.opacity = '0.16';
    const emptyChartOverlay = document.createElement('div');
    emptyChartOverlay.className = 'pj-empty-state';
    const eTitle = document.createElement('div');
    eTitle.className = 'pj-empty-title';
    eTitle.textContent = 'Rapor grafiği için kapanmış işlem bekleniyor';
    const eDesc = document.createElement('div');
    eDesc.className = 'pj-empty-desc';
    eDesc.textContent = 'Kapanan işlemler eklendikçe kategori kırılım grafiği otomatik güncellenir.';
    emptyChartOverlay.append(eTitle, eDesc);
    chartWrap.appendChild(emptyChartOverlay);
  }
  chartCard.append(chartTitle, chartWrap);

  const tableCard = document.createElement('div');
  tableCard.className = 'glass-surface chart-container-card';
  const tableTitle = document.createElement('h4');
  tableTitle.className = 'chart-title';
  tableTitle.textContent = 'Detaylı Kırılım Tablosu';
  const tableWrap = document.createElement('div');
  tableWrap.className = 'data-table-responsive';
  tableWrap.style.maxHeight = '340px';
  tableWrap.style.overflow = 'auto';

  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const headTr = document.createElement('tr');
  ['Segment', 'İşlem', 'W / L', 'Win Rate', 'Ort. R', 'PF', 'Net P/L'].forEach((col) => {
    const th = document.createElement('th');
    th.textContent = col;
    headTr.appendChild(th);
  });
  thead.appendChild(headTr);

  const tbody = document.createElement('tbody');
  if (summary.rows.length === 0) {
    const emptyTr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.style.textAlign = 'center';
    td.style.color = 'var(--text-muted)';
    td.textContent = 'Bu kategoride gösterilecek kapanmış işlem bulunmuyor.';
    emptyTr.appendChild(td);
    tbody.appendChild(emptyTr);
  } else {
    const maxAbsPnl = summary.rows.reduce((mx, r) => Math.max(mx, Math.abs(r.netPnl)), 0);
    summary.rows.forEach((row) => {
      const tr = document.createElement('tr');
      const tdLabel = document.createElement('td');
      tdLabel.style.fontWeight = '700';
      tdLabel.textContent = row.extra ? `${row.label} (${row.extra})` : row.label;

      const tdCnt = document.createElement('td');
      tdCnt.className = 'pj-tabular';
      tdCnt.textContent = String(row.count);

      const tdWl = document.createElement('td');
      tdWl.className = 'pj-tabular';
      tdWl.textContent = `${row.wins}W / ${row.losses}L`;

      const tdWr = document.createElement('td');
      tdWr.className = 'pj-tabular';
      tdWr.style.fontWeight = '700';
      tdWr.style.color = row.winRate >= 50 || row.count === 0 ? 'var(--color-neon-green)' : 'var(--color-danger)';
      tdWr.textContent = `%${row.winRate}`;

      const tdR = document.createElement('td');
      tdR.className = 'pj-tabular';
      tdR.textContent = row.avgR !== null ? `${row.avgR > 0 ? '+' : ''}${row.avgR}R` : '—';

      const tdPf = document.createElement('td');
      tdPf.className = 'pj-tabular';
      tdPf.textContent = row.profitFactor !== null ? String(row.profitFactor) : '∞';

      const tdPnl = document.createElement('td');
      tdPnl.className = 'pj-tabular';
      const pnlWrap = document.createElement('div');
      pnlWrap.className = 'pj-rep-pnl-cell';
      const pnlVal = document.createElement('span');
      pnlVal.style.fontWeight = '800';
      pnlVal.style.color = row.netPnl >= 0 ? 'var(--color-neon-green)' : 'var(--color-danger)';
      pnlVal.textContent = formatReportCurrency(row.netPnl, ctx.currency, true);
      const track = document.createElement('div');
      track.className = 'pj-rep-pnl-track';
      const fill = document.createElement('div');
      fill.className = `pj-rep-pnl-fill ${row.netPnl >= 0 ? 'is-pos' : 'is-neg'}`;
      const barPct = maxAbsPnl > 0 ? Math.max(6, Math.round((Math.abs(row.netPnl) / maxAbsPnl) * 100)) : 0;
      fill.style.width = `${barPct}%`;
      track.appendChild(fill);
      pnlWrap.append(pnlVal, track);
      tdPnl.appendChild(pnlWrap);

      tr.append(tdLabel, tdCnt, tdWl, tdWr, tdR, tdPf, tdPnl);
      tbody.appendChild(tr);
    });
  }

  table.append(thead, tbody);
  tableWrap.appendChild(table);
  tableCard.append(tableTitle, tableWrap);
  grid.append(chartCard, tableCard);
  sec.appendChild(grid);

  // Render Chart.js chart if available
  const ChartCtor = (window as unknown as { Chart?: any }).Chart;
  if (reportChartInstance) {
    try {
      reportChartInstance.destroy();
    } catch {
      // ignore destroy error
    }
    reportChartInstance = null;
  }

  if (ChartCtor && summary.rows.length > 0) {
    const topRows = summary.rows.slice(0, 12);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const textColor = isLight ? '#242033' : '#B8B2C8';
    const gridColor = isLight ? 'rgba(44, 35, 65, 0.08)' : 'rgba(235, 230, 255, 0.08)';
    const posCol = isLight ? '#168B66' : '#43C99A';
    const negCol = isLight ? '#D85F74' : '#EF7185';
    reportChartInstance = new ChartCtor(canvas, {
      type: 'bar',
      data: {
        labels: topRows.map((r) => r.label),
        datasets: [
          {
            label: `Net P/L (${ctx.currency})`,
            data: topRows.map((r) => r.netPnl),
            backgroundColor: topRows.map((r) => (r.netPnl >= 0 ? posCol : negCol)),
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: { ticks: { color: textColor, maxRotation: 30 }, grid: { display: false } },
          y: { ticks: { color: textColor }, grid: { color: gridColor } },
        },
        plugins: { legend: { display: false } },
      },
    });
  }
}
