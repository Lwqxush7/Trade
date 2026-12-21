export type PropAccountType = 'Challenge' | 'Funded' | 'Personal';
export type PropDrawdownMode = 'static' | 'trailing' | 'eod_trailing';
export type RuleHealthStatus = 'ok' | 'warn' | 'breach';

export interface PropPayoutEntry {
  id: string;
  date: string;
  amount: number;
  note?: string;
}

export interface PropAccountProfile {
  id: string;
  name: string;
  firm: string;
  type: PropAccountType;
  startingBalance: number;
  dailyMaxLossPct: number;
  maxDrawdownPct: number;
  drawdownMode: PropDrawdownMode;
  profitTargetPct: number;
  consistencyThresholdPct: number;
  minTradingDays: number;
  challengeFee: number;
  resetCost: number;
  payouts: PropPayoutEntry[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PropAccountEvaluation {
  accountId: string;
  tradeCount: number;
  startingBalance: number;
  currentBalance: number;
  highWaterMark: number;
  netPnl: number;
  netReturnPct: number;
  todayPnl: number;
  dailyLossUsed: number;
  dailyLossLimit: number;
  dailyLossUsedPctOfLimit: number;
  dailyRemaining: number;
  dailyStatus: RuleHealthStatus;
  drawdownFloor: number;
  maxDrawdownLimit: number;
  drawdownUsed: number;
  drawdownUsedPctOfLimit: number;
  drawdownRemaining: number;
  drawdownStatus: RuleHealthStatus;
  profitTargetAmount: number;
  profitTargetProgressPct: number;
  profitTargetPassed: boolean;
  bestDayDate: string | null;
  bestDayPnl: number;
  bestDaySharePct: number;
  consistencyStatus: 'ok' | 'warn';
  tradingDaysCount: number;
  profitableDaysCount: number;
  minTradingDays: number;
  minTradingDaysRemaining: number;
  totalInvested: number;
  totalPayouts: number;
  netPropRoi: number;
  roiPct: number;
  overallStatus: RuleHealthStatus;
}

export const DEFAULT_ACCOUNT_ID = 'acc_default_main';

export function createDefaultAccounts(mainBalance?: number | null): PropAccountProfile[] {
  const bal = Number.isFinite(Number(mainBalance)) && Number(mainBalance) > 0 ? Number(mainBalance) : 10000;
  return [
    {
      id: DEFAULT_ACCOUNT_ID,
      name: 'Ana Hesap',
      firm: 'Prop / Kişisel',
      type: 'Funded',
      startingBalance: bal,
      dailyMaxLossPct: 5,
      maxDrawdownPct: 10,
      drawdownMode: 'trailing',
      profitTargetPct: 10,
      consistencyThresholdPct: 40,
      minTradingDays: 0,
      challengeFee: 0,
      resetCost: 0,
      payouts: [],
    },
  ];
}

export function normalizeAccountProfile(raw: any): PropAccountProfile {
  const num = (v: unknown, def: number, min = 0, max = 1e9) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  };
  const rawType = String(raw?.type || 'Challenge');
  const type: PropAccountType =
    rawType === 'Funded' || rawType === 'Personal' || rawType === 'Challenge' ? rawType : 'Challenge';
  const rawMode = String(raw?.drawdownMode || 'trailing');
  const drawdownMode: PropDrawdownMode =
    rawMode === 'static' ? 'static' : rawMode === 'eod_trailing' ? 'eod_trailing' : 'trailing';

  const payouts: PropPayoutEntry[] = Array.isArray(raw?.payouts)
    ? raw.payouts
        .map((p: any, idx: number) => ({
          id: String(p?.id || `pay_${idx}_${Date.now()}`),
          date: String(p?.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
          amount: Math.max(0, Number(p?.amount) || 0),
          note: p?.note ? String(p.note).trim() : undefined,
        }))
        .filter((p: PropPayoutEntry) => p.amount > 0)
    : [];

  return {
    id: String(raw?.id || `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    name: String(raw?.name || 'Prop Hesap').trim() || 'Prop Hesap',
    firm: String(raw?.firm || '').trim(),
    type,
    startingBalance: num(raw?.startingBalance, 10000, 1),
    dailyMaxLossPct: num(raw?.dailyMaxLossPct, 5, 0.1, 100),
    maxDrawdownPct: num(raw?.maxDrawdownPct, 10, 0.1, 100),
    drawdownMode,
    profitTargetPct: num(raw?.profitTargetPct, 10, 0, 500),
    consistencyThresholdPct: num(raw?.consistencyThresholdPct, 40, 5, 100),
    minTradingDays: Math.round(num(raw?.minTradingDays, 0, 0, 365)),
    challengeFee: Number(num(raw?.challengeFee, 0, 0, 1e7).toFixed(2)),
    resetCost: Number(num(raw?.resetCost, 0, 0, 1e7).toFixed(2)),
    payouts,
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

function getEffectiveSignedPnl(trade: any): number {
  let pnl = parseFloat(trade?.pnl) || 0;
  if (trade?.result === 'Loss') pnl = -Math.abs(pnl);
  else if (trade?.result === 'Win') pnl = Math.abs(pnl);
  else if (trade?.result === 'BE') pnl = 0;
  return pnl;
}

function extractDateDayKey(trade: any): string {
  const raw = String(trade?.datetime || trade?.createdAt || '');
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(raw);
  if (Number.isFinite(d.getTime())) {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${y}-${mo}-${da}`;
  }
  return '';
}

export function evaluatePropAccountStatus(
  account: PropAccountProfile,
  allTrades: any[],
  referenceDateKey?: string
): PropAccountEvaluation {
  const closed = (Array.isArray(allTrades) ? allTrades : []).filter((t) => {
    if (!t || t.result === 'Open' || t.status === 'OPEN') return false;
    const tAcc = t.accountId || DEFAULT_ACCOUNT_ID;
    return tAcc === account.id;
  });

  const sorted = [...closed].sort((a, b) => {
    const ta = Date.parse(String(a?.datetime || a?.createdAt || '')) || 0;
    const tb = Date.parse(String(b?.datetime || b?.createdAt || '')) || 0;
    return ta - tb;
  });

  const startBal = account.startingBalance > 0 ? account.startingBalance : 10000;
  let runningBalance = startBal;
  let intradayHwm = startBal;
  let eodHwm = startBal;
  let currentDayKey = '';
  let netPnl = 0;

  const dailyTotals = new Map<string, number>();

  for (const t of sorted) {
    const dayKey = extractDateDayKey(t);
    if (dayKey && currentDayKey && dayKey !== currentDayKey) {
      if (runningBalance > eodHwm) {
        eodHwm = runningBalance;
      }
    }
    if (dayKey) {
      currentDayKey = dayKey;
    }

    const pnl = getEffectiveSignedPnl(t);
    netPnl += pnl;
    runningBalance += pnl;
    if (runningBalance > intradayHwm) {
      intradayHwm = runningBalance;
    }
    if (dayKey) {
      dailyTotals.set(dayKey, (dailyTotals.get(dayKey) || 0) + pnl);
    }
  }

  // Final closed-day EOD snapshot if last recorded day is strictly before today's reference date
  const now = new Date();
  const defaultTodayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const targetDayKey = referenceDateKey || defaultTodayKey;
  if (currentDayKey && currentDayKey < targetDayKey && runningBalance > eodHwm) {
    eodHwm = runningBalance;
  }

  const highWaterMark = account.drawdownMode === 'eod_trailing' ? eodHwm : intradayHwm;

  const todayPnl = dailyTotals.get(targetDayKey) || 0;
  const dailyLossLimit = Number((startBal * (account.dailyMaxLossPct / 100)).toFixed(2));
  const dailyLossUsed = Math.max(0, Number((-todayPnl).toFixed(2)));
  const dailyLossUsedPctOfLimit =
    dailyLossLimit > 0 ? Math.min(200, (dailyLossUsed / dailyLossLimit) * 100) : 0;
  const dailyRemaining = Math.max(0, Number((dailyLossLimit - dailyLossUsed).toFixed(2)));

  let dailyStatus: RuleHealthStatus = 'ok';
  if (dailyLossLimit > 0 && dailyLossUsed >= dailyLossLimit) dailyStatus = 'breach';
  else if (dailyLossLimit > 0 && dailyLossUsed >= dailyLossLimit * 0.75) dailyStatus = 'warn';

  const ddAnchor = account.drawdownMode === 'static' ? startBal : highWaterMark;
  const maxDrawdownLimit = Number((ddAnchor * (account.maxDrawdownPct / 100)).toFixed(2));
  const drawdownFloor = Number((ddAnchor - maxDrawdownLimit).toFixed(2));
  const drawdownUsed = Math.max(0, Number((ddAnchor - runningBalance).toFixed(2)));
  const drawdownUsedPctOfLimit =
    maxDrawdownLimit > 0 ? Math.min(200, (drawdownUsed / maxDrawdownLimit) * 100) : 0;
  const drawdownRemaining = Math.max(0, Number((runningBalance - drawdownFloor).toFixed(2)));

  let drawdownStatus: RuleHealthStatus = 'ok';
  if (maxDrawdownLimit > 0 && drawdownUsed >= maxDrawdownLimit) drawdownStatus = 'breach';
  else if (maxDrawdownLimit > 0 && drawdownUsed >= maxDrawdownLimit * 0.75) drawdownStatus = 'warn';

  const profitTargetAmount = Number((startBal * (account.profitTargetPct / 100)).toFixed(2));
  const profitTargetProgressPct =
    profitTargetAmount > 0 ? Math.max(0, (netPnl / profitTargetAmount) * 100) : 0;
  const profitTargetPassed = profitTargetAmount > 0 && netPnl >= profitTargetAmount;

  let bestDayDate: string | null = null;
  let bestDayPnl = 0;
  let totalPositiveDayPnl = 0;
  let profitableDaysCount = 0;
  for (const [day, val] of dailyTotals.entries()) {
    if (val > 0) {
      totalPositiveDayPnl += val;
      profitableDaysCount++;
    }
    if (val > bestDayPnl) {
      bestDayPnl = val;
      bestDayDate = day;
    }
  }

  let bestDaySharePct = 0;
  if (bestDayPnl > 0 && netPnl > 0) {
    const denom = Math.max(netPnl, totalPositiveDayPnl, bestDayPnl);
    bestDaySharePct = Math.min(100, (bestDayPnl / denom) * 100);
  }
  const consistencyStatus: 'ok' | 'warn' =
    netPnl > 0 &&
    (dailyTotals.size >= 2 || profitTargetPassed) &&
    bestDaySharePct > account.consistencyThresholdPct
      ? 'warn'
      : 'ok';

  const tradingDaysCount = dailyTotals.size;
  const minTradingDays = Math.max(0, Math.round(Number(account.minTradingDays) || 0));
  const minTradingDaysRemaining = Math.max(0, minTradingDays - tradingDaysCount);

  const totalInvested = Number(((Number(account.challengeFee) || 0) + (Number(account.resetCost) || 0)).toFixed(2));
  const totalPayouts = Number(
    (Array.isArray(account.payouts) ? account.payouts : []).reduce((acc, p) => acc + Math.max(0, Number(p?.amount) || 0), 0).toFixed(2)
  );
  const netPropRoi = Number((totalPayouts - totalInvested).toFixed(2));
  const roiPct = totalInvested > 0 ? Number(((netPropRoi / totalInvested) * 100).toFixed(1)) : 0;

  let overallStatus: RuleHealthStatus = 'ok';
  if (dailyStatus === 'breach' || drawdownStatus === 'breach') {
    overallStatus = 'breach';
  } else if (dailyStatus === 'warn' || drawdownStatus === 'warn' || consistencyStatus === 'warn') {
    overallStatus = 'warn';
  }

  return {
    accountId: account.id,
    tradeCount: sorted.length,
    startingBalance: startBal,
    currentBalance: Number(runningBalance.toFixed(2)),
    highWaterMark: Number(highWaterMark.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    netReturnPct: Number(((netPnl / startBal) * 100).toFixed(2)),
    todayPnl: Number(todayPnl.toFixed(2)),
    dailyLossUsed,
    dailyLossLimit,
    dailyLossUsedPctOfLimit: Number(dailyLossUsedPctOfLimit.toFixed(1)),
    dailyRemaining,
    dailyStatus,
    drawdownFloor,
    maxDrawdownLimit,
    drawdownUsed,
    drawdownUsedPctOfLimit: Number(drawdownUsedPctOfLimit.toFixed(1)),
    drawdownRemaining,
    drawdownStatus,
    profitTargetAmount,
    profitTargetProgressPct: Number(profitTargetProgressPct.toFixed(1)),
    profitTargetPassed,
    bestDayDate,
    bestDayPnl: Number(bestDayPnl.toFixed(2)),
    bestDaySharePct: Number(bestDaySharePct.toFixed(1)),
    consistencyStatus,
    tradingDaysCount,
    profitableDaysCount,
    minTradingDays,
    minTradingDaysRemaining,
    totalInvested,
    totalPayouts,
    netPropRoi,
    roiPct,
    overallStatus,
  };
}
