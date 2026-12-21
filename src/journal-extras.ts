export interface DrawdownSeriesResult {
  labels: string[];
  ddUsd: number[];
  ddPct: number[];
  maxDdUsd: number;
  maxDdPct: number;
}

export interface RDistributionResult {
  labels: string[];
  counts: number[];
  colors: string[];
  totalWithR: number;
}

export interface SessionPerfRow {
  session: string;
  count: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
}

export interface WeekSummary {
  weekNumber: number;
  netPnl: number;
  totalR: number;
  rCount: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
}

export interface PositionSizeInput {
  balance: number;
  riskPct: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number | null;
  pipSize?: number;
  valuePerPipPerLot?: number;
  direction?: 'Long' | 'Short' | 'Auto' | null;
}

export interface PositionSizeResult {
  valid: boolean;
  riskAmount: number;
  slDistancePrice: number;
  slDistancePips: number;
  lotSize: number;
  potentialReward: number | null;
  rrRatio: number | null;
  direction: 'Long' | 'Short' | null;
  error?: string | null;
}

export interface DailyDisciplineRule {
  id: string;
  label: string;
}

export interface DailyPlanRecord {
  dateKey: string;
  bias: 'Bullish' | 'Bearish' | 'Range';
  keyLevels: string;
  notes: string;
  rating: number;
  maxTrades?: number | null;
  checkedRules: string[];
  dailyMaxRiskPct?: number | null;
  preSessionRules?: string[];
  moodPre?: number | null;
  reviewActualVsPlan?: string;
  reviewEmotionTags?: string[];
  reviewLesson?: string;
  reviewTomorrowGoal?: string;
  reviewCompleted?: boolean;
  updatedAt: string;
}

export const DEFAULT_DISCIPLINE_RULES: readonly DailyDisciplineRule[] = [
  { id: 'htf_bias', label: 'HTF piyasa yapısı ve yön belirlendi' },
  { id: 'news_check', label: 'Ekonomik takvim & yüksek etkili haberler kontrol edildi' },
  { id: 'risk_cap', label: 'Günlük maksimum kayıp / işlem risk limitine uyuldu' },
  { id: 'no_revenge', label: 'FOMO veya intikam işlemi açılmadı' },
  { id: 'setup_valid', label: 'Sadece tanımlı A+ setup kurallarıyla işlem alındı' },
];

export function safeDateTimestamp(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) ? ts : 0;
}

export function getNormalizedSignedPnl(trade: any): number {
  if (!trade) return 0;
  let pnl = parseFloat(trade.pnl);
  if (!Number.isFinite(pnl)) pnl = 0;
  const res = String(trade.result || '');
  if (res === 'Loss') return -Math.abs(pnl);
  if (res === 'Win') return Math.abs(pnl);
  if (res === 'BE' || res === 'Open') return 0;
  return pnl;
}

export function computeDrawdownSeries(trades: any[], startingBalance = 10000): DrawdownSeriesResult {
  const baseBal = Number.isFinite(Number(startingBalance)) && Number(startingBalance) > 0 ? Number(startingBalance) : 10000;
  const closed = (Array.isArray(trades) ? trades : [])
    .filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN')
    .slice()
    .sort((a, b) => safeDateTimestamp(a.datetime || a.createdAt) - safeDateTimestamp(b.datetime || b.createdAt));

  const labels: string[] = ['Başlangıç'];
  const ddUsd: number[] = [0];
  const ddPct: number[] = [0];

  let equity = baseBal;
  let peak = baseBal;
  let maxDdUsd = 0;
  let maxDdPct = 0;

  closed.forEach((t, idx) => {
    equity += getNormalizedSignedPnl(t);
    if (equity > peak) peak = equity;
    const curDd = Math.max(0, peak - equity);
    const curPct = peak > 0 ? (curDd / peak) * 100 : 0;
    if (curDd > maxDdUsd) maxDdUsd = curDd;
    if (curPct > maxDdPct) maxDdPct = curPct;

    labels.push(`#${idx + 1} ${String(t.pair || '').toUpperCase()}`);
    ddUsd.push(Number((-curDd).toFixed(2)));
    ddPct.push(Number((-curPct).toFixed(2)));
  });

  return {
    labels,
    ddUsd,
    ddPct,
    maxDdUsd: Number(maxDdUsd.toFixed(2)),
    maxDdPct: Number(maxDdPct.toFixed(2)),
  };
}

export function computeRDistributionBuckets(
  trades: any[],
  resolveRFn: (trade: any) => number | null
): RDistributionResult {
  const buckets = [
    { label: '< -1.5R', min: -Infinity, max: -1.5, color: 'rgba(244, 63, 94, 0.85)', count: 0 },
    { label: '-1.5R .. -0.5R', min: -1.5, max: -0.5, color: 'rgba(251, 113, 133, 0.78)', count: 0 },
    { label: '-0.5R .. +0.5R', min: -0.5, max: 0.5, color: 'rgba(148, 163, 184, 0.65)', count: 0 },
    { label: '+0.5R .. +1.5R', min: 0.5, max: 1.5, color: 'rgba(88, 201, 186, 0.78)', count: 0 },
    { label: '+1.5R .. +2.5R', min: 1.5, max: 2.5, color: 'rgba(52, 211, 153, 0.8)', count: 0 },
    { label: '+2.5R .. +4R', min: 2.5, max: 4.0, color: 'rgba(16, 185, 129, 0.88)', count: 0 },
    { label: '> +4R', min: 4.0, max: Infinity, color: 'rgba(167, 139, 250, 0.88)', count: 0 },
  ];

  let totalWithR = 0;
  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const r = resolveRFn(t);
    if (r === null || !Number.isFinite(r)) continue;
    totalWithR++;
    const idx = buckets.findIndex((b, i) =>
      i === buckets.length - 1 ? r >= b.min : r >= b.min && r < b.max
    );
    if (idx >= 0) buckets[idx].count++;
  }

  return {
    labels: buckets.map((b) => b.label),
    counts: buckets.map((b) => b.count),
    colors: buckets.map((b) => b.color),
    totalWithR,
  };
}

export function computeSessionPerformanceStats(trades: any[]): SessionPerfRow[] {
  const sessions = ['Asia', 'London', 'Overlap', 'New York'];
  const map = new Map<string, SessionPerfRow>();
  sessions.forEach((s) =>
    map.set(s, { session: s, count: 0, wins: 0, losses: 0, winRate: 0, netPnl: 0 })
  );

  for (const t of Array.isArray(trades) ? trades : []) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const sess = map.has(t.session) ? t.session : 'New York';
    const row = map.get(sess)!;
    row.count += 1;
    row.netPnl = Number((row.netPnl + getNormalizedSignedPnl(t)).toFixed(2));
    if (t.result === 'Win') row.wins += 1;
    else if (t.result === 'Loss') row.losses += 1;
  }

  return Array.from(map.values()).map((r) => {
    const dec = r.wins + r.losses;
    return {
      ...r,
      winRate: dec > 0 ? Number(((r.wins / dec) * 100).toFixed(1)) : 0,
    };
  });
}

export function computeWeeklyCalendarSummaries(
  tradesByDayMap: Map<string, any[]>,
  year: number,
  month: number,
  resolveRFn: (trade: any) => number | null
): WeekSummary[] {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  let leading = firstDay.getDay() - 1;
  if (leading === -1) leading = 6;
  const totalDays = lastDay.getDate();
  const totalSlots = Math.ceil((leading + totalDays) / 7) * 7;
  const weekCount = Math.max(1, Math.floor(totalSlots / 7));

  const weeks: WeekSummary[] = Array.from({ length: weekCount }, (_, idx) => ({
    weekNumber: idx + 1,
    netPnl: 0,
    totalR: 0,
    rCount: 0,
    tradeCount: 0,
    winCount: 0,
    lossCount: 0,
  }));

  for (let d = 1; d <= totalDays; d++) {
    const slotIdx = leading + (d - 1);
    const weekIdx = Math.floor(slotIdx / 7);
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayTrades = tradesByDayMap.get(key) || [];
    const w = weeks[weekIdx];
    if (!w) continue;
    for (const t of dayTrades) {
      if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
      const p = getNormalizedSignedPnl(t);
      w.netPnl = Number((w.netPnl + p).toFixed(2));
      w.tradeCount += 1;
      if (t.result === 'Win') w.winCount += 1;
      else if (t.result === 'Loss') w.lossCount += 1;
      const r = resolveRFn(t);
      if (r !== null && Number.isFinite(r)) {
        w.totalR = Number((w.totalR + r).toFixed(2));
        w.rCount += 1;
      }
    }
  }

  return weeks;
}

export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const balance = Number(input.balance);
  const riskPct = Number(input.riskPct);
  const entry = Number(input.entryPrice);
  const sl = Number(input.stopLoss);
  const tp = input.takeProfit !== null && input.takeProfit !== undefined ? Number(input.takeProfit) : null;
  const pipSize = Number.isFinite(Number(input.pipSize)) && Number(input.pipSize) > 0 ? Number(input.pipSize) : 0.0001;
  const valuePerPipPerLot =
    Number.isFinite(Number(input.valuePerPipPerLot)) && Number(input.valuePerPipPerLot) > 0
      ? Number(input.valuePerPipPerLot)
      : 10;
  const explicitDir = input.direction === 'Long' || input.direction === 'Short' ? input.direction : null;

  if (
    !Number.isFinite(balance) ||
    balance <= 0 ||
    !Number.isFinite(riskPct) ||
    riskPct <= 0 ||
    !Number.isFinite(entry) ||
    !Number.isFinite(sl) ||
    Math.abs(entry - sl) <= 1e-12
  ) {
    return {
      valid: false,
      riskAmount: 0,
      slDistancePrice: 0,
      slDistancePips: 0,
      lotSize: 0,
      potentialReward: null,
      rrRatio: null,
      direction: explicitDir,
      error: Math.abs(entry - sl) <= 1e-12 && Number.isFinite(entry) && Number.isFinite(sl)
        ? 'Stop Loss giriş fiyatıyla aynı olamaz.'
        : null,
    };
  }

  if (explicitDir === 'Long' && sl >= entry) {
    return {
      valid: false,
      riskAmount: 0,
      slDistancePrice: 0,
      slDistancePips: 0,
      lotSize: 0,
      potentialReward: null,
      rrRatio: null,
      direction: 'Long',
      error: 'Long işlemde Stop Loss, giriş fiyatının altında olmalıdır.',
    };
  }
  if (explicitDir === 'Short' && sl <= entry) {
    return {
      valid: false,
      riskAmount: 0,
      slDistancePrice: 0,
      slDistancePips: 0,
      lotSize: 0,
      potentialReward: null,
      rrRatio: null,
      direction: 'Short',
      error: 'Short işlemde Stop Loss, giriş fiyatının üstünde olmalıdır.',
    };
  }

  const direction: 'Long' | 'Short' = explicitDir || (entry > sl ? 'Long' : 'Short');
  const riskAmount = Number((balance * (riskPct / 100)).toFixed(2));
  const slDistancePrice = Math.abs(entry - sl);
  const slDistancePips = slDistancePrice / pipSize;
  const rawLots = slDistancePips > 0 ? riskAmount / (slDistancePips * valuePerPipPerLot) : 0;
  const lotSize = Number(Math.max(0.001, rawLots).toFixed(2));

  let rrRatio: number | null = null;
  let potentialReward: number | null = null;
  if (tp !== null && Number.isFinite(tp)) {
    const tpDiff = direction === 'Long' ? tp - entry : entry - tp;
    if (slDistancePrice > 0 && tpDiff > 0) {
      rrRatio = Number((tpDiff / slDistancePrice).toFixed(2));
      potentialReward = Number((riskAmount * rrRatio).toFixed(2));
    }
  }

  return {
    valid: true,
    riskAmount,
    slDistancePrice: Number(slDistancePrice.toFixed(6)),
    slDistancePips: Number(slDistancePips.toFixed(2)),
    lotSize,
    potentialReward,
    rrRatio,
    direction,
    error: null,
  };
}

export function normalizeDailyPlan(raw: any, fallbackDateKey = ''): DailyPlanRecord {
  const dateKey = String(raw?.dateKey || fallbackDateKey || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const rawBias = String(raw?.bias || 'Bullish');
  const bias: DailyPlanRecord['bias'] =
    rawBias === 'Bearish' || rawBias === 'Range' || rawBias === 'Bullish' ? rawBias : 'Bullish';
  const ratingNum = Number(raw?.rating);
  const rating = Number.isFinite(ratingNum) ? Math.max(0, Math.min(5, Math.round(ratingNum))) : 0;
  const validIds = new Set(DEFAULT_DISCIPLINE_RULES.map((r) => r.id));
  const checkedRules: string[] = Array.isArray(raw?.checkedRules)
    ? Array.from(
        new Set<string>(
          (raw.checkedRules as unknown[]).map((x: unknown) => String(x)).filter((id: string) => validIds.has(id))
        )
      )
    : [];

  const maxTradesNum = raw?.maxTrades !== null && raw?.maxTrades !== undefined && raw?.maxTrades !== '' ? Number(raw.maxTrades) : NaN;
  const maxTrades = Number.isFinite(maxTradesNum) && maxTradesNum >= 1 ? Math.round(maxTradesNum) : null;

  const riskRaw = raw?.dailyMaxRiskPct !== null && raw?.dailyMaxRiskPct !== undefined && raw?.dailyMaxRiskPct !== '' ? Number(raw.dailyMaxRiskPct) : NaN;
  const dailyMaxRiskPct = Number.isFinite(riskRaw) && riskRaw > 0 && riskRaw <= 100 ? Number(riskRaw.toFixed(2)) : null;

  const moodRaw = raw?.moodPre !== null && raw?.moodPre !== undefined && raw?.moodPre !== '' ? Number(raw.moodPre) : NaN;
  const moodPre = Number.isFinite(moodRaw) && moodRaw >= 1 ? Math.max(1, Math.min(5, Math.round(moodRaw))) : null;

  const preSessionRules: string[] = Array.isArray(raw?.preSessionRules)
    ? (raw.preSessionRules as unknown[]).map((x: unknown) => String(x || '').trim()).filter(Boolean).slice(0, 3)
    : [];

  const reviewEmotionTags: string[] = Array.isArray(raw?.reviewEmotionTags)
    ? Array.from(
        new Set<string>(
          (raw.reviewEmotionTags as unknown[]).map((x: unknown) => String(x || '').trim()).filter(Boolean)
        )
      ).slice(0, 12)
    : [];

  const reviewActualVsPlan = String(raw?.reviewActualVsPlan || '').trim().slice(0, 600);
  const reviewLesson = String(raw?.reviewLesson || '').trim().slice(0, 400);
  const reviewTomorrowGoal = String(raw?.reviewTomorrowGoal || '').trim().slice(0, 400);
  const reviewCompleted = Boolean(
    raw?.reviewCompleted ||
    reviewActualVsPlan ||
    reviewLesson ||
    reviewTomorrowGoal ||
    reviewEmotionTags.length > 0
  );

  return {
    dateKey,
    bias,
    keyLevels: String(raw?.keyLevels || '').trim(),
    notes: String(raw?.notes || '').trim(),
    rating,
    maxTrades,
    checkedRules,
    dailyMaxRiskPct,
    preSessionRules,
    moodPre,
    reviewActualVsPlan,
    reviewEmotionTags,
    reviewLesson,
    reviewTomorrowGoal,
    reviewCompleted,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function computePlanDisciplineScore(plan: DailyPlanRecord | null | undefined): number {
  if (!plan || !Array.isArray(plan.checkedRules) || DEFAULT_DISCIPLINE_RULES.length === 0) return 0;
  return Math.round((plan.checkedRules.length / DEFAULT_DISCIPLINE_RULES.length) * 100);
}

const PRESET_CONTRACT_SIZES: Record<string, number> = {
  fx: 100000,
  jpy: 100000,
  gold: 100,
  index: 1,
  crypto: 1,
};

export function getPresetContractSize(preset: string): number {
  const key = String(preset || 'fx').toLowerCase().trim();
  return PRESET_CONTRACT_SIZES[key] ?? 100000;
}

export function cascadeStrategyRename(
  trades: any[],
  oldName: string,
  newName: string,
  updatedAt = new Date().toISOString()
): { updatedCount: number; updatedIds: string[] } {
  const prev = String(oldName || '').trim();
  const next = String(newName || '').trim();
  if (!prev || !next || prev === next || !Array.isArray(trades)) {
    return { updatedCount: 0, updatedIds: [] };
  }
  const updatedIds: string[] = [];
  for (const t of trades) {
    if (!t || typeof t !== 'object') continue;
    if (String(t.strategy || '').trim() === prev) {
      t.strategy = next;
      t.updatedAt = updatedAt;
      if (t.id) updatedIds.push(String(t.id));
    }
  }
  return { updatedCount: updatedIds.length, updatedIds };
}

export function reassignDeletedAccountTrades(
  trades: any[],
  deletedAccountId: string,
  fallbackAccountId: string,
  updatedAt = new Date().toISOString()
): { updatedCount: number; updatedIds: string[] } {
  const delId = String(deletedAccountId || '').trim();
  const fbId = String(fallbackAccountId || '').trim();
  if (!delId || !fbId || delId === fbId || !Array.isArray(trades)) {
    return { updatedCount: 0, updatedIds: [] };
  }
  const updatedIds: string[] = [];
  for (const t of trades) {
    if (!t || typeof t !== 'object') continue;
    if (String(t.accountId || '').trim() === delId) {
      t.accountId = fbId;
      t.updatedAt = updatedAt;
      if (t.id) updatedIds.push(String(t.id));
    }
  }
  return { updatedCount: updatedIds.length, updatedIds };
}

export function shouldEngageVerticalPan(
  dx: number,
  dy: number,
  alreadyManualPriceRange = false
): boolean {
  const absX = Math.abs(Number(dx) || 0);
  const absY = Math.abs(Number(dy) || 0);
  if (alreadyManualPriceRange) {
    return absY >= 4 && absY >= absX * 0.6;
  }
  return absY >= 12 && absY > absX * 1.35;
}

export function extractBacktestCalendarDateKey(trade: any): string {
  if (!trade || typeof trade !== 'object') return '';
  const raw = trade.createdAt || trade.updatedAt || trade.datetime || '';
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str) return '';
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  const ymd = str.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, '0')}-${String(Number(ymd[3])).padStart(2, '0')}`;
  }
  const dmy = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${String(Number(dmy[2])).padStart(2, '0')}-${String(Number(dmy[1])).padStart(2, '0')}`;
  }
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return '';
}
