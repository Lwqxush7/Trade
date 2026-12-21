import { DEFAULT_ACCOUNT_ID } from './prop-accounts.ts';

export const BEHAVIOR_EMOTION_TAGS: readonly string[] = [
  'Sakin & Planlı',
  'Sabırsız',
  'FOMO',
  'Erken Çıkış',
  'İntikam İşlemi',
  'Aşırı Özgüven',
  'Stop Genişletme',
  'Tereddüt',
  'Haber Öncesi',
];

export const STARTER_TRADE_TAGS: readonly string[] = [
  'Kurallara Tam Uyum',
  'HTF Teyitli',
  'Likidite Avı',
  'Sakin & Planlı',
  'Sabırsız',
  'FOMO',
  'Erken Çıkış',
  'İntikam İşlemi',
  'Aşırı Özgüven',
  'Stop Genişletme',
  'Tereddüt',
  'Haber Öncesi',
];

export interface PartialExitEntry {
  id?: string;
  price?: number | null;
  pct: number;
  pnl?: number | null;
  note?: string;
}

export interface TradeFilterCriteria {
  datePreset: 'all' | '7d' | '30d' | 'month' | 'custom';
  dateFrom?: string;
  dateTo?: string;
  accountId: string;
  pair: string;
  strategy: string;
  tag: string;
}

export interface HeatmapCell {
  dayIdx: number; // 0=Pzt .. 6=Paz
  hour: number; // 0..23
  count: number;
  wins: number;
  losses: number;
  be: number;
  netPnl: number;
  winRate: number;
}

export interface TagAttributionRow {
  tag: string;
  count: number;
  wins: number;
  losses: number;
  be: number;
  winRate: number;
  netPnl: number;
  avgPnl: number;
}

export function createDefaultFilterCriteria(): TradeFilterCriteria {
  return {
    datePreset: 'all',
    dateFrom: '',
    dateTo: '',
    accountId: 'ALL',
    pair: 'ALL',
    strategy: 'ALL',
    tag: 'ALL',
  };
}

export function normalizeTradeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item ?? '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function normalizePartialExits(raw: unknown): PartialExitEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: PartialExitEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const pct = Number((item as any).pct);
    const priceRaw = (item as any).price;
    const price = priceRaw === null || priceRaw === undefined || priceRaw === '' ? null : Number(priceRaw);
    const pnlRaw = (item as any).pnl;
    const pnl = pnlRaw === null || pnlRaw === undefined || pnlRaw === '' ? null : Number(pnlRaw);
    if (!Number.isFinite(pct) && (pnl === null || !Number.isFinite(pnl))) continue;
    out.push({
      id: typeof (item as any).id === 'string' ? (item as any).id : undefined,
      price: price !== null && Number.isFinite(price) ? price : null,
      pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
      pnl: pnl !== null && Number.isFinite(pnl) ? Number(pnl.toFixed(2)) : null,
      note: typeof (item as any).note === 'string' ? (item as any).note.trim() : undefined,
    });
  }
  return out;
}

export function computeTradeFeesAndPartialNet(params: {
  grossPnl: number;
  commission?: number | null;
  swap?: number | null;
  partialExits?: PartialExitEntry[];
  balance?: number | null;
  riskPct?: number | null;
  preferPartialsSum?: boolean;
}): {
  grossPnl: number;
  totalFees: number;
  partialPnlSum: number;
  netPnl: number;
  netR: number | null;
} {
  const commission = Number.isFinite(Number(params.commission)) ? Number(params.commission) : 0;
  const swap = Number.isFinite(Number(params.swap)) ? Number(params.swap) : 0;
  const totalFees = Number((commission + swap).toFixed(2));
  const partials = normalizePartialExits(params.partialExits);
  const explicitPartialPnls = partials.filter((p) => p.pnl !== null && Number.isFinite(p.pnl));
  const partialPnlSum = explicitPartialPnls.reduce((acc, p) => acc + Number(p.pnl || 0), 0);

  const baseGross =
    explicitPartialPnls.length > 0 && params.preferPartialsSum !== false
      ? partialPnlSum
      : Number(params.grossPnl || 0);

  // Commission/swap entered as negative cost or positive fee magnitude?
  // Support standard trading export convention AND journal positive-fee input:
  // If someone uses positive fee in journal input, user expects net = gross - Math.abs(commission) + swap?
  // Wait: swap can be positive (rollover credit) or negative (carry cost); commission is always a fee when positive in form inputs or negative in broker CSV.
  // Normalize via explicit helper `commissionCost = Math.abs(commission)` and `swapValue`:
  // Better: if `commission < 0` it's already signed cost; if `commission > 0`, treat as fee magnitude (`-commission`) so both MT5 `-7.00` and manual `7.00` deduct $7!
  // For swap: negative is cost, positive is credit ONLY if explicitly signed, wait — in manual form if user enters `swap: 2.5` or `-2.5`, let signed swap be added directly (`netPnl = baseGross - Math.abs(commission) + swap`).
  const netPnl = Number((baseGross - Math.abs(commission) + swap).toFixed(2));

  let netR: number | null = null;
  const bal = Number(params.balance);
  const riskPct = Number(params.riskPct);
  if (Number.isFinite(bal) && bal > 0 && Number.isFinite(riskPct) && riskPct > 0) {
    const riskAmt = bal * (riskPct / 100);
    if (riskAmt > 0) {
      netR = Number((netPnl / riskAmt).toFixed(4));
    }
  }

  return {
    grossPnl: Number(baseGross.toFixed(2)),
    totalFees,
    partialPnlSum: Number(partialPnlSum.toFixed(2)),
    netPnl,
    netR,
  };
}

function safeTradeTimestamp(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) ? ts : 0;
}

function getSignedTradePnl(trade: any): number {
  let pnl = parseFloat(trade?.pnl);
  if (!Number.isFinite(pnl)) pnl = 0;
  if (trade?.result === 'Loss') pnl = -Math.abs(pnl);
  else if (trade?.result === 'Win') pnl = Math.abs(pnl);
  else if (trade?.result === 'BE') pnl = 0;
  return pnl;
}

export function filterTradesByCriteria(
  trades: any[],
  criteria: Partial<TradeFilterCriteria> = {},
  nowDate: Date = new Date()
): any[] {
  const list = Array.isArray(trades) ? trades : [];
  const preset = criteria.datePreset || 'all';
  const accountId = criteria.accountId || 'ALL';
  const pair = (criteria.pair || 'ALL').toUpperCase();
  const strategy = criteria.strategy || 'ALL';
  const tag = (criteria.tag || 'ALL').toLowerCase();

  let minTime = -Infinity;
  let maxTime = Infinity;

  const endOfNow = new Date(nowDate);
  endOfNow.setHours(23, 59, 59, 999);

  if (preset === '7d') {
    const start = new Date(nowDate);
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    minTime = start.getTime();
    maxTime = endOfNow.getTime();
  } else if (preset === '30d') {
    const start = new Date(nowDate);
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    minTime = start.getTime();
    maxTime = endOfNow.getTime();
  } else if (preset === 'month') {
    const start = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1, 0, 0, 0, 0);
    minTime = start.getTime();
    maxTime = endOfNow.getTime();
  } else if (preset === 'custom') {
    if (criteria.dateFrom) {
      const df = new Date(`${criteria.dateFrom}T00:00:00`);
      if (Number.isFinite(df.getTime())) minTime = df.getTime();
    }
    if (criteria.dateTo) {
      const dt = new Date(`${criteria.dateTo}T23:59:59.999`);
      if (Number.isFinite(dt.getTime())) maxTime = dt.getTime();
    }
  }

  return list.filter((t) => {
    if (!t) return false;
    if (accountId !== 'ALL') {
      const tAcc = t.accountId || DEFAULT_ACCOUNT_ID;
      if (tAcc !== accountId) return false;
    }
    if (pair !== 'ALL') {
      if (String(t.pair || '').trim().toUpperCase() !== pair) return false;
    }
    if (strategy !== 'ALL') {
      if ((t.strategy || 'Varsayılan Setup') !== strategy) return false;
    }
    if (tag !== 'all') {
      const tags = normalizeTradeTags(t.tags);
      if (!tags.some((tg) => tg.toLowerCase() === tag)) return false;
    }
    if (preset !== 'all') {
      const ts = Date.parse(String(t.datetime || t.createdAt || ''));
      if (!Number.isFinite(ts) || ts < minTime || ts > maxTime) return false;
    }
    return true;
  });
}

export interface HeatmapWeekOption {
  weekKey: string; // Monday YYYY-MM-DD
  startDate: string;
  endDate: string;
  label: string;
  count: number;
  wins: number;
  losses: number;
  be: number;
  netPnl: number;
  winRate: number;
}

const HEATMAP_MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

function formatLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatWeekRangeTr(mon: Date, sun: Date): string {
  const mDay = mon.getDate();
  const sDay = sun.getDate();
  const mMon = HEATMAP_MONTHS_TR[mon.getMonth()] || '';
  const sMon = HEATMAP_MONTHS_TR[sun.getMonth()] || '';
  if (mon.getFullYear() === sun.getFullYear()) {
    if (mon.getMonth() === sun.getMonth()) {
      return `${mDay}–${sDay} ${sMon} ${sun.getFullYear()}`;
    }
    return `${mDay} ${mMon} – ${sDay} ${sMon} ${sun.getFullYear()}`;
  }
  return `${mDay} ${mMon} ${mon.getFullYear()} – ${sDay} ${sMon} ${sun.getFullYear()}`;
}

export function extractHeatmapWeekKey(rawOrDate: string | Date | number | null | undefined): string | null {
  if (rawOrDate === null || rawOrDate === undefined || rawOrDate === '') return null;
  const d = rawOrDate instanceof Date ? new Date(rawOrDate.getTime()) : new Date(rawOrDate);
  if (!Number.isFinite(d.getTime())) return null;
  const dayOffset = (d.getDay() + 6) % 7; // 0 = Monday .. 6 = Sunday
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dayOffset);
  return formatLocalYmd(monday);
}

export function getAvailableHeatmapWeeks(trades: any[]): HeatmapWeekOption[] {
  const map = new Map<string, HeatmapWeekOption>();
  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const raw = String(t.datetime || t.createdAt || '');
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) continue;
    const weekKey = extractHeatmapWeekKey(d);
    if (!weekKey) continue;
    let entry = map.get(weekKey);
    if (!entry) {
      const [yy, mm, dd] = weekKey.split('-').map(Number);
      const mon = new Date(yy, mm - 1, dd);
      const sun = new Date(yy, mm - 1, dd + 6);
      entry = {
        weekKey,
        startDate: weekKey,
        endDate: formatLocalYmd(sun),
        label: formatWeekRangeTr(mon, sun),
        count: 0,
        wins: 0,
        losses: 0,
        be: 0,
        netPnl: 0,
        winRate: 0,
      };
      map.set(weekKey, entry);
    }
    const pnl = getSignedTradePnl(t);
    entry.count += 1;
    entry.netPnl = Number((entry.netPnl + pnl).toFixed(2));
    if (t.result === 'Win') entry.wins += 1;
    else if (t.result === 'Loss') entry.losses += 1;
    else entry.be += 1;
  }

  const list = Array.from(map.values()).map((w) => {
    const dec = w.wins + w.losses;
    return {
      ...w,
      winRate: dec > 0 ? Number(((w.wins / dec) * 100).toFixed(1)) : 0,
    };
  });
  list.sort((a, b) => b.weekKey.localeCompare(a.weekKey));
  return list;
}

export function buildWeekdayHourHeatmap(trades: any[], weekKey = 'ALL'): {
  cells: HeatmapCell[];
  maxAbsPnl: number;
  dayLabels: string[];
  count: number;
  wins: number;
  losses: number;
  be: number;
  netPnl: number;
  winRate: number;
} {
  const dayLabels = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  const grid: HeatmapCell[][] = Array.from({ length: 7 }, (_, dayIdx) =>
    Array.from({ length: 24 }, (_, hour) => ({
      dayIdx,
      hour,
      count: 0,
      wins: 0,
      losses: 0,
      be: 0,
      netPnl: 0,
      winRate: 0,
    }))
  );

  const normalizedWeekKey = weekKey && weekKey !== 'ALL' ? String(weekKey) : 'ALL';
  let totalCount = 0;
  let totalWins = 0;
  let totalLosses = 0;
  let totalBe = 0;
  let totalNetPnl = 0;

  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const raw = String(t.datetime || t.createdAt || '');
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) continue;
    if (normalizedWeekKey !== 'ALL') {
      const tw = extractHeatmapWeekKey(d);
      if (tw !== normalizedWeekKey) continue;
    }
    const dayIdx = (d.getDay() + 6) % 7;
    const hour = d.getHours();
    const cell = grid[dayIdx][hour];
    const pnl = getSignedTradePnl(t);
    cell.count += 1;
    cell.netPnl = Number((cell.netPnl + pnl).toFixed(2));
    totalCount += 1;
    totalNetPnl = Number((totalNetPnl + pnl).toFixed(2));
    if (t.result === 'Win') {
      cell.wins += 1;
      totalWins += 1;
    } else if (t.result === 'Loss') {
      cell.losses += 1;
      totalLosses += 1;
    } else {
      cell.be += 1;
      totalBe += 1;
    }
  }

  let maxAbsPnl = 0;
  const cells: HeatmapCell[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const cell = grid[d][h];
      const dec = cell.wins + cell.losses;
      cell.winRate = dec > 0 ? Number(((cell.wins / dec) * 100).toFixed(1)) : 0;
      if (Math.abs(cell.netPnl) > maxAbsPnl) maxAbsPnl = Math.abs(cell.netPnl);
      cells.push(cell);
    }
  }

  const totalDec = totalWins + totalLosses;
  const winRate = totalDec > 0 ? Number(((totalWins / totalDec) * 100).toFixed(1)) : 0;

  return {
    cells,
    maxAbsPnl,
    dayLabels,
    count: totalCount,
    wins: totalWins,
    losses: totalLosses,
    be: totalBe,
    netPnl: totalNetPnl,
    winRate,
  };
}

export function computeTagAttributionStats(trades: any[]): TagAttributionRow[] {
  const map = new Map<string, TagAttributionRow>();
  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const tags = normalizeTradeTags(t.tags);
    if (tags.length === 0) continue;
    const pnl = getSignedTradePnl(t);
    for (const tag of tags) {
      let row = map.get(tag);
      if (!row) {
        row = { tag, count: 0, wins: 0, losses: 0, be: 0, winRate: 0, netPnl: 0, avgPnl: 0 };
        map.set(tag, row);
      }
      row.count += 1;
      row.netPnl = Number((row.netPnl + pnl).toFixed(2));
      if (t.result === 'Win') row.wins += 1;
      else if (t.result === 'Loss') row.losses += 1;
      else row.be += 1;
    }
  }

  const rows = Array.from(map.values()).map((r) => {
    const dec = r.wins + r.losses;
    return {
      ...r,
      winRate: dec > 0 ? Number(((r.wins / dec) * 100).toFixed(1)) : 0,
      avgPnl: r.count > 0 ? Number((r.netPnl / r.count).toFixed(2)) : 0,
    };
  });

  rows.sort((a, b) => b.count - a.count || Math.abs(b.netPnl) - Math.abs(a.netPnl));
  return rows;
}

export interface AdvancedRiskMetrics {
  tradeCount: number;
  rSampleCount: number;
  expectancyR: number;
  avgWinR: number;
  avgLossR: number;
  sqn: number;
  sharpeRatio: number;
  sortinoRatio: number | null;
  recoveryFactor: number | null;
  maxDrawdownUsd: number;
}

export function computeAdvancedRiskMetrics(
  trades: any[],
  resolveRFn: (trade: any) => number | null,
  startingBalance = 10000
): AdvancedRiskMetrics {
  const closed = (Array.isArray(trades) ? trades : [])
    .filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN')
    .slice()
    .sort((a, b) => safeTradeTimestamp(a.datetime || a.createdAt) - safeTradeTimestamp(b.datetime || b.createdAt));

  if (closed.length === 0) {
    return {
      tradeCount: 0,
      rSampleCount: 0,
      expectancyR: 0,
      avgWinR: 0,
      avgLossR: 0,
      sqn: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      recoveryFactor: 0,
      maxDrawdownUsd: 0,
    };
  }

  const pnls: number[] = [];
  const rVals: number[] = [];
  let running = Number.isFinite(Number(startingBalance)) && Number(startingBalance) > 0 ? Number(startingBalance) : 10000;
  let peak = running;
  let maxDd = 0;
  let netPnl = 0;

  for (const t of closed) {
    const p = getSignedTradePnl(t);
    pnls.push(p);
    netPnl += p;
    running += p;
    if (running > peak) peak = running;
    const dd = peak - running;
    if (dd > maxDd) maxDd = dd;

    const r = resolveRFn(t);
    if (r !== null && Number.isFinite(r)) {
      rVals.push(r);
    }
  }

  let expectancyR = 0;
  let avgWinR = 0;
  let avgLossR = 0;
  let sqn = 0;
  if (rVals.length > 0) {
    const posR = rVals.filter((r) => r > 0);
    const negR = rVals.filter((r) => r < 0);
    avgWinR = posR.length > 0 ? posR.reduce((a, b) => a + b, 0) / posR.length : 0;
    avgLossR = negR.length > 0 ? Math.abs(negR.reduce((a, b) => a + b, 0) / negR.length) : 0;
    const meanR = rVals.reduce((a, b) => a + b, 0) / rVals.length;
    expectancyR = meanR;
    if (rVals.length >= 2) {
      const varianceR = rVals.reduce((acc, r) => acc + Math.pow(r - meanR, 2), 0) / (rVals.length - 1);
      const stdR = Math.sqrt(varianceR);
      if (stdR > 1e-9) {
        sqn = (meanR / stdR) * Math.sqrt(rVals.length);
      }
    }
  }

  const meanPnl = pnls.reduce((a, b) => a + b, 0) / pnls.length;
  let sharpeRatio = 0;
  if (pnls.length >= 2) {
    const varPnl = pnls.reduce((acc, p) => acc + Math.pow(p - meanPnl, 2), 0) / (pnls.length - 1);
    const stdPnl = Math.sqrt(varPnl);
    if (stdPnl > 1e-9) {
      sharpeRatio = meanPnl / stdPnl;
    }
  }

  const downSqSum = pnls.reduce((acc, p) => acc + (p < 0 ? p * p : 0), 0);
  const downsideDev = Math.sqrt(downSqSum / pnls.length);
  let sortinoRatio: number | null = 0;
  if (downsideDev > 1e-9) {
    sortinoRatio = meanPnl / downsideDev;
  } else if (meanPnl > 0) {
    sortinoRatio = null;
  }

  let recoveryFactor: number | null = 0;
  if (maxDd > 1e-9) {
    recoveryFactor = netPnl / maxDd;
  } else if (netPnl > 0) {
    recoveryFactor = null;
  }

  return {
    tradeCount: closed.length,
    rSampleCount: rVals.length,
    expectancyR: Number(expectancyR.toFixed(2)),
    avgWinR: Number(avgWinR.toFixed(2)),
    avgLossR: Number(avgLossR.toFixed(2)),
    sqn: Number(sqn.toFixed(2)),
    sharpeRatio: Number(sharpeRatio.toFixed(2)),
    sortinoRatio: sortinoRatio !== null ? Number(sortinoRatio.toFixed(2)) : null,
    recoveryFactor: recoveryFactor !== null ? Number(recoveryFactor.toFixed(2)) : null,
    maxDrawdownUsd: Number(maxDd.toFixed(2)),
  };
}

export type PlaybookRuleGroup = 'Giriş' | 'Risk' | 'Yönetim' | 'Çıkış';

export interface StrategyChecklistRule {
  id: string;
  group: PlaybookRuleGroup;
  text: string;
}

export interface TradeRuleCheckItem {
  id: string;
  group: PlaybookRuleGroup;
  text: string;
  checked: boolean;
}

export function extractStrategyChecklistRules(
  strategy: {
    entryRules?: string;
    riskRules?: string;
    managementRules?: string;
    exitRules?: string;
  } | null | undefined
): StrategyChecklistRule[] {
  if (!strategy) return [];
  const rules: StrategyChecklistRule[] = [];
  const parseBlock = (raw: string | undefined, group: PlaybookRuleGroup, prefix: string) => {
    const lines = String(raw || '')
      .split(/\r?\n+/)
      .map((line) => line.replace(/^\s*(?:\d+[.)]\s*|[-•*]\s*)/, '').trim())
      .filter(Boolean);
    lines.forEach((text, idx) => {
      rules.push({ id: `${prefix}_${idx}`, group, text });
    });
  };
  parseBlock(strategy.entryRules, 'Giriş', 'in');
  parseBlock(strategy.riskRules, 'Risk', 'risk');
  parseBlock(strategy.managementRules, 'Yönetim', 'mgmt');
  parseBlock(strategy.exitRules, 'Çıkış', 'out');
  return rules;
}

export function computeDisciplineScoreFromChecklist(items: Array<{ checked?: boolean }> | null | undefined): number | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const checkedCount = items.filter((item) => Boolean(item && item.checked)).length;
  return Math.round((checkedCount / items.length) * 100);
}

export interface PlaybookDisciplineBucket {
  key: 'high' | 'medium' | 'low';
  label: string;
  count: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  avgR: number | null;
}

export function computePlaybookDisciplineStats(
  trades: any[],
  resolveRFn: (trade: any) => number | null
): {
  scoredCount: number;
  avgDisciplineScore: number | null;
  buckets: PlaybookDisciplineBucket[];
} {
  const buckets: PlaybookDisciplineBucket[] = [
    { key: 'high', label: 'Tam Uyum (%80–100)', count: 0, wins: 0, losses: 0, winRate: 0, netPnl: 0, avgR: null },
    { key: 'medium', label: 'Kısmi Uyum (%50–79)', count: 0, wins: 0, losses: 0, winRate: 0, netPnl: 0, avgR: null },
    { key: 'low', label: 'Kural İhlali (< %50)', count: 0, wins: 0, losses: 0, winRate: 0, netPnl: 0, avgR: null },
  ];
  const rAcc = { high: { sum: 0, cnt: 0 }, medium: { sum: 0, cnt: 0 }, low: { sum: 0, cnt: 0 } };
  let scoreSum = 0;
  let scoredCount = 0;

  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const score =
      t.disciplineScore !== null && t.disciplineScore !== undefined && Number.isFinite(Number(t.disciplineScore))
        ? Number(t.disciplineScore)
        : computeDisciplineScoreFromChecklist(t.ruleChecklist);
    if (score === null) continue;
    scoredCount++;
    scoreSum += score;
    const key: 'high' | 'medium' | 'low' = score >= 80 ? 'high' : score >= 50 ? 'medium' : 'low';
    const b = buckets.find((x) => x.key === key)!;
    b.count++;
    b.netPnl = Number((b.netPnl + getSignedTradePnl(t)).toFixed(2));
    if (t.result === 'Win') b.wins++;
    else if (t.result === 'Loss') b.losses++;
    const r = resolveRFn(t);
    if (r !== null && Number.isFinite(r)) {
      rAcc[key].sum += r;
      rAcc[key].cnt += 1;
    }
  }

  for (const b of buckets) {
    const dec = b.wins + b.losses;
    b.winRate = dec > 0 ? Number(((b.wins / dec) * 100).toFixed(1)) : 0;
    const ra = rAcc[b.key];
    b.avgR = ra.cnt > 0 ? Number((ra.sum / ra.cnt).toFixed(2)) : null;
  }

  return {
    scoredCount,
    avgDisciplineScore: scoredCount > 0 ? Math.round(scoreSum / scoredCount) : null,
    buckets,
  };
}

export interface MistakeTagBreakdownRow {
  tag: string;
  count: number;
  netPnl: number;
  netR: number;
}

export interface CostOfMistakesAndTiltResult {
  closedCount: number;
  mistakeCount: number;
  mistakeNetPnl: number;
  mistakeNetR: number;
  actualNetPnl: number;
  errorFreeNetPnl: number;
  costAbsUsd: number;
  perTag: MistakeTagBreakdownRow[];
  tiltScore: number; // 0..100
  tiltLevel: 'calm' | 'elevated' | 'tilt';
  tiltLabel: string;
  tiltAdvice: string;
  recentConsecLosses: number;
}

const MISTAKE_TAGS_NORMALIZED = new Map<string, string>([
  ['fomo', 'FOMO'],
  ['erken çıkış', 'Erken Çıkış'],
  ['erken cikis', 'Erken Çıkış'],
  ['intikam işlemi', 'İntikam İşlemi'],
  ['intikam islemi', 'İntikam İşlemi'],
  ['stop genişletme', 'Stop Genişletme'],
  ['stop genisletme', 'Stop Genişletme'],
  ['sabırsız', 'Sabırsız'],
  ['sabirsiz', 'Sabırsız'],
  ['aşırı özgüven', 'Aşırı Özgüven'],
  ['asiri ozguven', 'Aşırı Özgüven'],
  ['tereddüt', 'Tereddüt'],
  ['tereddut', 'Tereddüt'],
]);

export function computeCostOfMistakesAndTilt(
  trades: any[],
  resolveRFn: (trade: any) => number | null
): CostOfMistakesAndTiltResult {
  const closed = (Array.isArray(trades) ? trades : [])
    .filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN')
    .slice()
    .sort((a, b) => safeTradeTimestamp(a.datetime || a.createdAt) - safeTradeTimestamp(b.datetime || b.createdAt));

  let actualNetPnl = 0;
  let mistakeCount = 0;
  let mistakeNetPnl = 0;
  let mistakeNetR = 0;
  const tagMap = new Map<string, MistakeTagBreakdownRow>();

  for (const t of closed) {
    const pnl = getSignedTradePnl(t);
    actualNetPnl += pnl;
    const r = resolveRFn(t);
    const rVal = r !== null && Number.isFinite(r) ? r : 0;

    const tags = normalizeTradeTags(t.tags);
    const matchedMistakes: string[] = [];
    for (const tg of tags) {
      const canonical = MISTAKE_TAGS_NORMALIZED.get(tg.toLowerCase());
      if (canonical && !matchedMistakes.includes(canonical)) {
        matchedMistakes.push(canonical);
      }
    }
    const lowDisc =
      t.disciplineScore !== null &&
      t.disciplineScore !== undefined &&
      Number.isFinite(Number(t.disciplineScore)) &&
      Number(t.disciplineScore) < 50;

    if (matchedMistakes.length > 0 || lowDisc) {
      mistakeCount++;
      mistakeNetPnl += pnl;
      mistakeNetR += rVal;
      const bucketTags = matchedMistakes.length > 0 ? matchedMistakes : ['Düşük Disiplin (<%50)'];
      for (const bt of bucketTags) {
        let row = tagMap.get(bt);
        if (!row) {
          row = { tag: bt, count: 0, netPnl: 0, netR: 0 };
          tagMap.set(bt, row);
        }
        row.count++;
        row.netPnl = Number((row.netPnl + pnl).toFixed(2));
        row.netR = Number((row.netR + rVal).toFixed(2));
      }
    }
  }

  // Tiltmeter on most recent 5 trades
  const recent = closed.slice(-5);
  let recentConsecLosses = 0;
  for (let i = closed.length - 1; i >= 0; i--) {
    if (closed[i]?.result === 'Loss') recentConsecLosses++;
    else break;
  }
  const recentMistakes = recent.filter((t) => {
    const tgs = normalizeTradeTags(t.tags);
    const hasMistakeTag = tgs.some((tg) => MISTAKE_TAGS_NORMALIZED.has(tg.toLowerCase()));
    const lowD = t.disciplineScore !== null && Number.isFinite(Number(t.disciplineScore)) && Number(t.disciplineScore) < 50;
    return hasMistakeTag || lowD;
  }).length;

  let sameDayBurstLosses = 0;
  if (closed.length > 0) {
    const lastDay = String(closed[closed.length - 1]?.datetime || closed[closed.length - 1]?.createdAt || '').slice(0, 10);
    if (lastDay) {
      sameDayBurstLosses = closed.filter(
        (t) => String(t.datetime || t.createdAt || '').slice(0, 10) === lastDay && t.result === 'Loss'
      ).length;
    }
  }

  const rawScore = Math.min(100, recentConsecLosses * 18 + recentMistakes * 22 + Math.max(0, sameDayBurstLosses - 1) * 15);
  const tiltLevel: CostOfMistakesAndTiltResult['tiltLevel'] =
    rawScore >= 60 ? 'tilt' : rawScore >= 30 ? 'elevated' : 'calm';
  const tiltLabel =
    tiltLevel === 'tilt' ? 'TİLT ALARMI' : tiltLevel === 'elevated' ? 'Yükselen Risk' : 'Sakin & Disiplinli';
  const tiltAdvice =
    tiltLevel === 'tilt'
      ? `Son seride ${recentConsecLosses} kayıp / ${recentMistakes} kural dışı işlem tespit edildi. Grafik kapatıp mola vermeniz önerilir.`
      : tiltLevel === 'elevated'
      ? 'Son işlemlerde kayıp veya kural sapması arttı; sonraki işlemde lotu yarıya düşürmeyi değerlendirin.'
      : 'Son işlemlerde psikolojik kontrol ve kural uyumu dengeli görünüyor.';

  const perTag = Array.from(tagMap.values()).sort((a, b) => a.netPnl - b.netPnl || b.count - a.count);
  const costAbsUsd = mistakeNetPnl < 0 ? Number(Math.abs(mistakeNetPnl).toFixed(2)) : 0;
  const errorFreeNetPnl = Number((actualNetPnl - mistakeNetPnl).toFixed(2));

  return {
    closedCount: closed.length,
    mistakeCount,
    mistakeNetPnl: Number(mistakeNetPnl.toFixed(2)),
    mistakeNetR: Number(mistakeNetR.toFixed(2)),
    actualNetPnl: Number(actualNetPnl.toFixed(2)),
    errorFreeNetPnl,
    costAbsUsd,
    perTag,
    tiltScore: rawScore,
    tiltLevel,
    tiltLabel,
    tiltAdvice,
    recentConsecLosses,
  };
}

export interface ComparisonMetricsSummary {
  count: number;
  wins: number;
  losses: number;
  winRate: number;
  avgR: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  netPnl: number;
  returnPct: number;
}

export interface StrategyDriftRow {
  strategy: string;
  liveCount: number;
  btCount: number;
  liveWinRate: number;
  btWinRate: number;
  driftWinRatePp: number;
  liveAvgR: number | null;
  btAvgR: number | null;
  liveNetPnl: number;
  btNetPnl: number;
}

export interface BacktestVsLiveComparison {
  live: ComparisonMetricsSummary;
  backtest: ComparisonMetricsSummary;
  driftWinRatePp: number;
  driftAvgR: number | null;
  driftNetPnl: number;
  strategyRows: StrategyDriftRow[];
}

function summarizeGroup(
  trades: any[],
  balance: number,
  resolveRFn: (t: any) => number | null
): ComparisonMetricsSummary {
  const closed = trades.filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN');
  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLossAbs = 0;
  let netPnl = 0;
  const rVals: number[] = [];

  for (const t of closed) {
    const p = getSignedTradePnl(t);
    netPnl += p;
    if (t.result === 'Win') wins++;
    else if (t.result === 'Loss') losses++;
    if (p > 0) grossWin += p;
    else if (p < 0) grossLossAbs += Math.abs(p);

    const r = resolveRFn(t);
    if (r !== null && Number.isFinite(r)) rVals.push(r);
  }

  const dec = wins + losses;
  const winRate = dec > 0 ? Number(((wins / dec) * 100).toFixed(1)) : 0;
  const avgR = rVals.length > 0 ? Number((rVals.reduce((a, b) => a + b, 0) / rVals.length).toFixed(2)) : null;
  const profitFactor = grossLossAbs > 0 ? Number((grossWin / grossLossAbs).toFixed(2)) : grossWin > 0 ? null : 0;
  const safeBal = balance > 0 ? balance : 10000;
  return {
    count: closed.length,
    wins,
    losses,
    winRate,
    avgR,
    expectancyR: avgR,
    profitFactor,
    netPnl: Number(netPnl.toFixed(2)),
    returnPct: Number(((netPnl / safeBal) * 100).toFixed(2)),
  };
}

export function computeBacktestVsLiveComparison(
  liveTrades: any[],
  backtestTrades: any[],
  liveBalance: number,
  backtestBalance: number,
  resolveRFn: (t: any) => number | null
): BacktestVsLiveComparison {
  const liveArr = Array.isArray(liveTrades) ? liveTrades : [];
  const btArr = Array.isArray(backtestTrades) ? backtestTrades : [];
  const live = summarizeGroup(liveArr, liveBalance, resolveRFn);
  const backtest = summarizeGroup(btArr, backtestBalance, resolveRFn);

  const stratNames = new Set<string>();
  liveArr.forEach((t) => {
    if (t && t.result !== 'Open') stratNames.add(t.strategy || 'Varsayılan Setup');
  });
  btArr.forEach((t) => {
    if (t && t.result !== 'Open') stratNames.add(t.strategy || 'Varsayılan Setup');
  });

  const strategyRows: StrategyDriftRow[] = Array.from(stratNames).map((strategy) => {
    const lGroup = liveArr.filter((t) => (t.strategy || 'Varsayılan Setup') === strategy);
    const bGroup = btArr.filter((t) => (t.strategy || 'Varsayılan Setup') === strategy);
    const lSum = summarizeGroup(lGroup, liveBalance, resolveRFn);
    const bSum = summarizeGroup(bGroup, backtestBalance, resolveRFn);
    return {
      strategy,
      liveCount: lSum.count,
      btCount: bSum.count,
      liveWinRate: lSum.winRate,
      btWinRate: bSum.winRate,
      driftWinRatePp: Number((lSum.winRate - bSum.winRate).toFixed(1)),
      liveAvgR: lSum.avgR,
      btAvgR: bSum.avgR,
      liveNetPnl: lSum.netPnl,
      btNetPnl: bSum.netPnl,
    };
  });

  strategyRows.sort((a, b) => b.liveCount + b.btCount - (a.liveCount + a.btCount));

  return {
    live,
    backtest,
    driftWinRatePp: Number((live.winRate - backtest.winRate).toFixed(1)),
    driftAvgR:
      live.avgR !== null && backtest.avgR !== null ? Number((live.avgR - backtest.avgR).toFixed(2)) : null,
    driftNetPnl: Number((live.netPnl - backtest.netPnl).toFixed(2)),
    strategyRows,
  };
}

export interface WhatIfRrScenario {
  label: string;
  targetR: number | null;
  sampleCount: number;
  netR: number;
  netPnl: number;
  deltaR: number;
  deltaPnl: number;
  winRate: number;
}

export interface WhatIfRrSimulationResult {
  sampleCount: number;
  baseline: WhatIfRrScenario;
  scenarios: WhatIfRrScenario[];
}

export function computeWhatIfRrSimulation(
  trades: any[],
  resolveRFn: (t: any) => number | null,
  options: { targetRs?: number[]; enforceOneRLossCap?: boolean; defaultRiskUsd?: number } = {}
): WhatIfRrSimulationResult {
  const closed = (Array.isArray(trades) ? trades : []).filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN');
  const targetRs =
    Array.isArray(options.targetRs) && options.targetRs.length > 0 ? options.targetRs : [1.5, 2.0, 2.5, 3.0];
  const enforceCap = Boolean(options.enforceOneRLossCap);
  const fallbackRiskUsd = Number(options.defaultRiskUsd) > 0 ? Number(options.defaultRiskUsd) : 100;

  interface TradeUnit {
    actualR: number;
    actualPnl: number;
    riskUsd: number;
    plannedTpR: number | null;
    isEarlyExit: boolean;
  }

  const units: TradeUnit[] = [];
  for (const t of closed) {
    const r = resolveRFn(t);
    if (r === null || !Number.isFinite(r)) continue;
    const pnl = getSignedTradePnl(t);
    const explicitRisk = Number(t.riskAmount);
    const derivedRisk = Math.abs(r) > 0.05 && Math.abs(pnl) > 0 ? Math.abs(pnl) / Math.abs(r) : fallbackRiskUsd;
    const riskUsd = Number.isFinite(explicitRisk) && explicitRisk > 0 ? explicitRisk : derivedRisk;

    let plannedTpR: number | null = null;
    const en = Number(t.entryPrice);
    const sl = Number(t.stopLoss);
    const tp = Number(t.takeProfit);
    if (Number.isFinite(en) && Number.isFinite(sl) && Number.isFinite(tp) && Math.abs(en - sl) > 0) {
      const riskDist = Math.abs(en - sl);
      const tpDist = t.direction === 'Short' ? en - tp : tp - en;
      if (tpDist > 0) plannedTpR = tpDist / riskDist;
    }

    const tags = normalizeTradeTags(t.tags).map((x) => x.toLowerCase());
    units.push({
      actualR: r,
      actualPnl: pnl,
      riskUsd,
      plannedTpR,
      isEarlyExit: tags.includes('erken çıkış') || tags.includes('erken cikis'),
    });
  }

  const actualNetR = Number(units.reduce((s, u) => s + u.actualR, 0).toFixed(2));
  const actualNetPnl = Number(units.reduce((s, u) => s + u.actualPnl, 0).toFixed(2));
  const baseWins = units.filter((u) => u.actualR > 0).length;
  const baseDec = units.filter((u) => u.actualR !== 0).length;

  const baseline: WhatIfRrScenario = {
    label: 'Gerçekleşen',
    targetR: null,
    sampleCount: units.length,
    netR: actualNetR,
    netPnl: actualNetPnl,
    deltaR: 0,
    deltaPnl: 0,
    winRate: baseDec > 0 ? Number(((baseWins / baseDec) * 100).toFixed(1)) : 0,
  };

  const scenarios: WhatIfRrScenario[] = targetRs.map((tr) => {
    let simR = 0;
    let simPnl = 0;
    let wins = 0;
    let dec = 0;

    for (const u of units) {
      let nextR = u.actualR;
      if (u.actualR > tr) {
        nextR = tr;
      } else if (u.actualR > 0 && u.actualR < tr && u.isEarlyExit && u.plannedTpR !== null && u.plannedTpR >= tr) {
        nextR = tr;
      } else if (enforceCap && u.actualR < -1) {
        nextR = -1;
      }
      simR += nextR;
      simPnl += nextR * u.riskUsd;
      if (nextR > 0) {
        wins++;
        dec++;
      } else if (nextR < 0) {
        dec++;
      }
    }

    const netR = Number(simR.toFixed(2));
    const netPnl = Number(simPnl.toFixed(2));
    return {
      label: `${tr}R Hedef`,
      targetR: tr,
      sampleCount: units.length,
      netR,
      netPnl,
      deltaR: Number((netR - actualNetR).toFixed(2)),
      deltaPnl: Number((netPnl - actualNetPnl).toFixed(2)),
      winRate: dec > 0 ? Number(((wins / dec) * 100).toFixed(1)) : 0,
    };
  });

  return {
    sampleCount: units.length,
    baseline,
    scenarios,
  };
}

