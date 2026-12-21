import {
  computePlaybookDisciplineStats,
  computeTagAttributionStats,
} from '../analytics-pro.ts';
import {
  computeDrawdownSeries,
  computeSessionPerformanceStats,
  getNormalizedSignedPnl,
} from '../journal-extras.ts';
import type { PropAccountEvaluation, PropAccountProfile } from '../prop-accounts.ts';

export const COACH_CONSENT_SUMMARY =
  'Gizlilik gereği AI Koç varsayılan olarak kapalıdır ve onay tercihiniz yalnızca bu cihazda tutulur. Etkinleştirdiğinizde her analiz isteğinde yalnızca seçili aralıktaki hesaplanan performans özetleri (prop kuralları, strateji/seans/parite/etiket/disiplin toplu verileri) ile son 60 işlemin temel alanları (görseller hariç, notlar en fazla 200 karakter) sunucuya iletilir.';

export const COACH_SETTINGS_DESC =
  'Varsayılan olarak kapalıdır ve onay tercihiniz yalnızca bu cihazda saklanır (buluta senkronlanmaz). Açıldığında yalnızca analiz istediğiniz anda seçili aralıktaki hesaplanan özet metrikler ve son 60 işlemin temel alanları (görseller hariç, notlar maks. 200 karakter) işlenir.';

export const COACH_DATA_LIMITS = {
  maxRecentTrades: 60,
  maxBreakdownRows: 8,
  maxNotesChars: 200,
  maxQuestionChars: 500,
} as const;

export interface CoachAggregateSegmentRow {
  name: string;
  count: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  avgR?: number | null;
}

export interface CoachPropRulesSummary {
  accountName: string;
  accountType: string;
  overallStatus: string;
  dailyLossLimitUsd: number;
  dailyLossUsedUsd: number;
  dailyLossUsedPctOfLimit: number;
  maxDrawdownLimitUsd: number;
  drawdownUsedUsd: number;
  drawdownUsedPctOfLimit: number;
  profitTargetAmountUsd: number;
  profitTargetProgressPct: number;
  consistencyStatus: string;
  bestDaySharePct: number;
  minTradingDaysRemaining: number;
}

export interface CoachDisciplineSummary {
  scoredCount: number;
  avgScore: number | null;
  highGroup: {
    count: number;
    winRate: number;
    netPnl: number;
    avgR: number | null;
  };
  lowGroup: {
    count: number;
    winRate: number;
    netPnl: number;
    avgR: number | null;
  };
}

export interface CoachEnrichedSummary {
  totalTrades: number;
  winRate: string | number;
  netPnl: number;
  profitFactor: string | number;
  avgRR: string | number;
  expectancy: number;
  currency: string;
  propAccountName?: string;
  propHealthLabel?: string;
  dateRangeLabel?: string;
  analyzedRange: {
    dateRangeLabel: string;
    closedCount: number;
    recentSampleCount: number;
    minDate: string;
    maxDate: string;
  };
  activeFilters: {
    pair: string;
    strategy: string;
    tag: string;
  };
  streaksAndDrawdown: {
    maxDrawdownUsd: number;
    maxDrawdownPct: number;
    maxWinStreak: number;
    maxLossStreak: number;
  };
  propRules?: CoachPropRulesSummary;
  strategyBreakdown: CoachAggregateSegmentRow[];
  sessionBreakdown: CoachAggregateSegmentRow[];
  pairBreakdown: CoachAggregateSegmentRow[];
  tagBreakdown: CoachAggregateSegmentRow[];
  disciplineStats: CoachDisciplineSummary;
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function extractTradeIsoDate(trade: any): string {
  const raw = String(trade?.datetime || trade?.createdAt || '').trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

function defaultResolveR(trade: any, startingBalance = 10000): number | null {
  if (!trade) return null;
  const rRaw = trade.rMultiple;
  if (rRaw !== null && rRaw !== undefined && rRaw !== '' && Number.isFinite(Number(rRaw))) {
    return Number(rRaw);
  }
  const pnl = getNormalizedSignedPnl(trade);
  const riskPct = Number(trade.riskPct ?? trade.risk);
  const bal = Number(trade.accountBalanceSnapshot) || startingBalance;
  if (Number.isFinite(bal) && bal > 0 && Number.isFinite(riskPct) && riskPct > 0) {
    const riskAmt = bal * (riskPct / 100);
    if (riskAmt > 0) return Number((pnl / riskAmt).toFixed(2));
  }
  return null;
}

function computeGroupBreakdown(
  closedTrades: any[],
  keyFn: (t: any) => string,
  resolveRFn: (t: any) => number | null
): CoachAggregateSegmentRow[] {
  const map = new Map<
    string,
    { name: string; count: number; wins: number; losses: number; netPnl: number; rSum: number; rCnt: number }
  >();

  for (const t of closedTrades) {
    const name = String(keyFn(t) || '').trim() || 'Belirsiz';
    let row = map.get(name);
    if (!row) {
      row = { name, count: 0, wins: 0, losses: 0, netPnl: 0, rSum: 0, rCnt: 0 };
      map.set(name, row);
    }
    row.count += 1;
    row.netPnl = round2(row.netPnl + getNormalizedSignedPnl(t));
    if (t.result === 'Win') row.wins += 1;
    else if (t.result === 'Loss') row.losses += 1;
    const r = resolveRFn(t);
    if (r !== null && Number.isFinite(r)) {
      row.rSum += r;
      row.rCnt += 1;
    }
  }

  return Array.from(map.values())
    .map((r) => {
      const dec = r.wins + r.losses;
      return {
        name: r.name.slice(0, 48),
        count: r.count,
        wins: r.wins,
        losses: r.losses,
        winRate: dec > 0 ? Number(((r.wins / dec) * 100).toFixed(1)) : 0,
        netPnl: r.netPnl,
        avgR: r.rCnt > 0 ? round2(r.rSum / r.rCnt) : null,
      };
    })
    .sort((a, b) => Math.abs(b.netPnl) - Math.abs(a.netPnl) || b.count - a.count)
    .slice(0, COACH_DATA_LIMITS.maxBreakdownRows);
}

export function buildCoachEnrichedSummary(input: {
  filteredTrades: ReadonlyArray<Record<string, any>>;
  summary: Record<string, any>;
  currency?: string;
  startingBalance?: number;
  dateRangeLabel?: string;
  propAccount?: PropAccountProfile | null;
  propEvaluation?: PropAccountEvaluation | null;
  propHealthLabel?: string;
  activeFilters?: { pair?: string; strategy?: string; tag?: string };
  resolveRFn?: (t: any) => number | null;
}): CoachEnrichedSummary {
  const closed = (Array.isArray(input.filteredTrades) ? input.filteredTrades : []).filter(
    (t) => t && t.result !== 'Open' && t.status !== 'OPEN'
  );
  const startBal = Number(input.startingBalance) > 0 ? Number(input.startingBalance) : 10000;
  const resolveRFn = input.resolveRFn || ((t: any) => defaultResolveR(t, startBal));

  const dates = closed.map(extractTradeIsoDate).filter(Boolean).sort();
  const minDate = dates[0] || '';
  const maxDate = dates[dates.length - 1] || '';

  const ddSeries = computeDrawdownSeries(closed, startBal);
  const s = input.summary || {};

  const strategyBreakdown = computeGroupBreakdown(
    closed,
    (t) => t.strategy || 'Varsayılan Setup',
    resolveRFn
  );

  const pairBreakdown = computeGroupBreakdown(
    closed,
    (t) => String(t.pair || '').trim().toUpperCase() || 'Belirsiz',
    resolveRFn
  );

  const sessionBreakdown = computeSessionPerformanceStats(closed)
    .filter((row) => row.count > 0)
    .map((row) => ({
      name: row.session,
      count: row.count,
      wins: row.wins,
      losses: row.losses,
      winRate: row.winRate,
      netPnl: round2(row.netPnl),
    }));

  const tagBreakdown = computeTagAttributionStats(closed)
    .slice(0, COACH_DATA_LIMITS.maxBreakdownRows)
    .map((row) => ({
      name: row.tag.slice(0, 32),
      count: row.count,
      wins: row.wins,
      losses: row.losses,
      winRate: row.winRate,
      netPnl: round2(row.netPnl),
    }));

  const discRaw = computePlaybookDisciplineStats(closed, resolveRFn);
  const highB = discRaw.buckets.find((b) => b.key === 'high');
  const medB = discRaw.buckets.find((b) => b.key === 'medium');
  const lowB = discRaw.buckets.find((b) => b.key === 'low');

  const lowCount = (medB?.count || 0) + (lowB?.count || 0);
  const lowWins = (medB?.wins || 0) + (lowB?.wins || 0);
  const lowLosses = (medB?.losses || 0) + (lowB?.losses || 0);
  const lowDec = lowWins + lowLosses;
  const lowPnl = round2((medB?.netPnl || 0) + (lowB?.netPnl || 0));
  const lowAvgRParts = [medB, lowB].filter((b) => b && b.count > 0 && b.avgR !== null);
  const lowAvgR =
    lowAvgRParts.length > 0 && lowCount > 0
      ? round2(
          lowAvgRParts.reduce((acc, b) => acc + Number(b!.avgR || 0) * b!.count, 0) /
            lowAvgRParts.reduce((acc, b) => acc + b!.count, 0)
        )
      : null;

  const disciplineStats: CoachDisciplineSummary = {
    scoredCount: discRaw.scoredCount,
    avgScore: discRaw.avgDisciplineScore,
    highGroup: {
      count: highB?.count || 0,
      winRate: highB?.winRate || 0,
      netPnl: round2(highB?.netPnl || 0),
      avgR: highB?.avgR ?? null,
    },
    lowGroup: {
      count: lowCount,
      winRate: lowDec > 0 ? Number(((lowWins / lowDec) * 100).toFixed(1)) : 0,
      netPnl: lowPnl,
      avgR: lowAvgR,
    },
  };

  let propRules: CoachPropRulesSummary | undefined;
  if (input.propAccount && input.propEvaluation) {
    const ev = input.propEvaluation;
    propRules = {
      accountName: String(input.propAccount.name || '').slice(0, 80),
      accountType: String(input.propAccount.type || '').slice(0, 24),
      overallStatus: ev.overallStatus,
      dailyLossLimitUsd: ev.dailyLossLimit,
      dailyLossUsedUsd: ev.dailyLossUsed,
      dailyLossUsedPctOfLimit: ev.dailyLossUsedPctOfLimit,
      maxDrawdownLimitUsd: ev.maxDrawdownLimit,
      drawdownUsedUsd: ev.drawdownUsed,
      drawdownUsedPctOfLimit: ev.drawdownUsedPctOfLimit,
      profitTargetAmountUsd: ev.profitTargetAmount,
      profitTargetProgressPct: ev.profitTargetProgressPct,
      consistencyStatus: ev.consistencyStatus,
      bestDaySharePct: ev.bestDaySharePct,
      minTradingDaysRemaining: ev.minTradingDaysRemaining,
    };
  }

  const rangeLabel = String(input.dateRangeLabel || 'Tüm Zamanlar').slice(0, 60);

  return {
    totalTrades: Number(s.totalTrades) || closed.length,
    winRate: typeof s.winRate === 'number' || typeof s.winRate === 'string' ? s.winRate : '0',
    netPnl: round2(Number(s.netPnl) || 0),
    profitFactor:
      typeof s.profitFactor === 'number' || typeof s.profitFactor === 'string' ? s.profitFactor : '0',
    avgRR: typeof s.avgRR === 'number' || typeof s.avgRR === 'string' ? s.avgRR : '0',
    expectancy: round2(Number(s.expectancy) || 0),
    currency: String(input.currency || '$').slice(0, 4),
    propAccountName: input.propAccount
      ? `${input.propAccount.name} (${input.propAccount.type})`.slice(0, 80)
      : undefined,
    propHealthLabel: input.propHealthLabel ? String(input.propHealthLabel).slice(0, 120) : undefined,
    dateRangeLabel: rangeLabel,
    analyzedRange: {
      dateRangeLabel: rangeLabel,
      closedCount: closed.length,
      recentSampleCount: Math.min(closed.length, COACH_DATA_LIMITS.maxRecentTrades),
      minDate,
      maxDate,
    },
    activeFilters: {
      pair: String(input.activeFilters?.pair || 'ALL').slice(0, 24),
      strategy: String(input.activeFilters?.strategy || 'ALL').slice(0, 48),
      tag: String(input.activeFilters?.tag || 'ALL').slice(0, 32),
    },
    streaksAndDrawdown: {
      maxDrawdownUsd: ddSeries.maxDdUsd,
      maxDrawdownPct: ddSeries.maxDdPct,
      maxWinStreak: Number(s.consecutiveWins) || 0,
      maxLossStreak: Number(s.consecutiveLosses) || 0,
    },
    propRules,
    strategyBreakdown,
    sessionBreakdown,
    pairBreakdown,
    tagBreakdown,
    disciplineStats,
  };
}
