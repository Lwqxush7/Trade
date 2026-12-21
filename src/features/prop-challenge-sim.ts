import { getNormalizedSignedPnl } from '../journal-extras.ts';
import type { PropAccountProfile } from '../prop-accounts.ts';

export const PROP_SIM_MIN_TRADES = 20;
export const PROP_SIM_DEFAULT_ITERATIONS = 2000;
export const PROP_SIM_DISCLAIMER = 'Geçmiş verine dayalı simülasyon; garanti değildir.';

export interface PropChallengeSimInput {
  trades?: ReadonlyArray<Record<string, unknown>>;
  /** Optional explicit trade return % sequence (used by standalone landing calculator / tests) */
  tradeReturnPcts?: ReadonlyArray<number>;
  account?: Partial<PropAccountProfile> | null;
  iterations?: number;
  maxSimulatedDays?: number;
  tradesPerDay?: number;
  seed?: number;
}

export type PropChallengeSimResult =
  | {
      sufficient: false;
      closedCount: number;
      minRequired: number;
      reason: string;
    }
  | {
      sufficient: true;
      closedCount: number;
      iterations: number;
      seed: number;
      tradesPerDay: number;
      passProbPct: number;
      dailyBreachProbPct: number;
      maxDdBreachProbPct: number;
      consistencyWarnPct: number;
      timeoutProbPct: number;
      avgDaysToPass: number | null;
      medianDaysToOutcome: number;
    };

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

export function preparePropSimReturns(
  trades: ReadonlyArray<Record<string, unknown>>,
  startingBalance: number
): { returnsPct: number[]; avgTradesPerDay: number; closedCount: number } {
  const closed = (Array.isArray(trades) ? trades : []).filter(
    (t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN'
  );
  const startBal = startingBalance > 0 ? startingBalance : 10000;
  const returnsPct: number[] = [];
  const days = new Map<string, number>();

  for (const t of closed) {
    const pnl = getNormalizedSignedPnl(t);
    const pct = (pnl / startBal) * 100;
    if (Number.isFinite(pct)) {
      returnsPct.push(Math.max(-50, Math.min(100, pct)));
    }
    const dk = String(t.datetime || t.createdAt || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
      days.set(dk, (days.get(dk) || 0) + 1);
    }
  }

  const avgTradesPerDay =
    days.size > 0
      ? Math.max(1, Math.min(8, Math.round(closed.length / days.size)))
      : 2;

  return { returnsPct, avgTradesPerDay, closedCount: closed.length };
}

interface SimConfig {
  returnsPct: number[];
  startingBalance: number;
  profitTargetPct: number;
  dailyMaxLossPct: number;
  maxDrawdownPct: number;
  drawdownMode: 'static' | 'trailing' | 'eod_trailing';
  minTradingDays: number;
  consistencyThresholdPct: number;
  tradesPerDay: number;
  maxSimulatedDays: number;
  iterations: number;
  seed: number;
}

function resolveSimConfig(input: PropChallengeSimInput): SimConfig | { insufficient: PropChallengeSimResult } {
  const acc = input.account || {};
  const startingBalance = Number(acc.startingBalance) > 0 ? Number(acc.startingBalance) : 10000;
  const seed = Number.isFinite(Number(input.seed)) ? Math.round(Number(input.seed)) : 20261209;
  const iterations = Math.max(100, Math.min(5000, Math.round(Number(input.iterations) || PROP_SIM_DEFAULT_ITERATIONS)));
  const maxSimulatedDays = Math.max(10, Math.min(250, Math.round(Number(input.maxSimulatedDays) || 90)));

  let returnsPct: number[] = [];
  let closedCount = 0;
  let derivedTradesPerDay = 2;

  if (Array.isArray(input.tradeReturnPcts) && input.tradeReturnPcts.length > 0) {
    returnsPct = input.tradeReturnPcts.filter((x) => Number.isFinite(x));
    closedCount = returnsPct.length;
  } else {
    const prep = preparePropSimReturns(input.trades || [], startingBalance);
    returnsPct = prep.returnsPct;
    closedCount = prep.closedCount;
    derivedTradesPerDay = prep.avgTradesPerDay;
  }

  if (closedCount < PROP_SIM_MIN_TRADES || returnsPct.length < PROP_SIM_MIN_TRADES) {
    return {
      insufficient: {
        sufficient: false,
        closedCount,
        minRequired: PROP_SIM_MIN_TRADES,
        reason: `Challenge simülasyonu için en az ${PROP_SIM_MIN_TRADES} kapalı işlem gerekir (şu an ${closedCount} işlem).`,
      },
    };
  }

  const tradesPerDay =
    Number(input.tradesPerDay) > 0
      ? Math.max(1, Math.min(12, Math.round(Number(input.tradesPerDay))))
      : derivedTradesPerDay;

  const ddModeRaw = String(acc.drawdownMode || 'trailing');
  const drawdownMode: 'static' | 'trailing' | 'eod_trailing' =
    ddModeRaw === 'static' ? 'static' : ddModeRaw === 'eod_trailing' ? 'eod_trailing' : 'trailing';

  return {
    returnsPct,
    startingBalance,
    profitTargetPct: Math.max(0.5, Number(acc.profitTargetPct) > 0 ? Number(acc.profitTargetPct) : 10),
    dailyMaxLossPct: Math.max(0.2, Number(acc.dailyMaxLossPct) > 0 ? Number(acc.dailyMaxLossPct) : 5),
    maxDrawdownPct: Math.max(0.5, Number(acc.maxDrawdownPct) > 0 ? Number(acc.maxDrawdownPct) : 10),
    drawdownMode,
    minTradingDays: Math.max(0, Math.round(Number(acc.minTradingDays) || 0)),
    consistencyThresholdPct: Math.max(10, Math.min(100, Number(acc.consistencyThresholdPct) || 40)),
    tradesPerDay,
    maxSimulatedDays,
    iterations,
    seed,
  };
}

function simulateSingleChallengePath(
  cfg: SimConfig,
  rand: () => number
): {
  outcome: 'pass' | 'daily_breach' | 'max_dd_breach' | 'timeout';
  days: number;
  consistencyWarn: boolean;
} {
  const startBal = cfg.startingBalance;
  const targetBal = startBal * (1 + cfg.profitTargetPct / 100);
  const dailyLossLimitAbs = startBal * (cfg.dailyMaxLossPct / 100);

  let equity = startBal;
  let intradayHwm = startBal;
  let eodHwm = startBal;
  let bestDayPnl = 0;
  let totalPosDayPnl = 0;
  let consistencyEverWarned = false;
  const sampleLen = cfg.returnsPct.length;

  for (let day = 1; day <= cfg.maxSimulatedDays; day++) {
    let dayPnl = 0;
    for (let t = 0; t < cfg.tradesPerDay; t++) {
      const idx = Math.floor(rand() * sampleLen);
      const retPct = cfg.returnsPct[idx];
      const pnl = startBal * (retPct / 100);
      equity += pnl;
      dayPnl += pnl;

      if (equity > intradayHwm) intradayHwm = equity;

      if (dayPnl <= -dailyLossLimitAbs) {
        return { outcome: 'daily_breach', days: day, consistencyWarn: consistencyEverWarned };
      }

      const ddAnchor =
        cfg.drawdownMode === 'static'
          ? startBal
          : cfg.drawdownMode === 'eod_trailing'
            ? eodHwm
            : intradayHwm;
      const maxDdAbs = ddAnchor * (cfg.maxDrawdownPct / 100);
      if (ddAnchor - equity >= maxDdAbs || equity <= 0) {
        return { outcome: 'max_dd_breach', days: day, consistencyWarn: consistencyEverWarned };
      }
    }

    if (dayPnl > 0) {
      totalPosDayPnl += dayPnl;
      if (dayPnl > bestDayPnl) bestDayPnl = dayPnl;
    }
    if (cfg.drawdownMode === 'eod_trailing' && equity > eodHwm) {
      eodHwm = equity;
    }

    const netProfit = equity - startBal;
    const sharePct =
      netProfit > 0 && bestDayPnl > 0
        ? (bestDayPnl / Math.max(netProfit, totalPosDayPnl, bestDayPnl)) * 100
        : 0;
    if (day >= 2 && netProfit > 0 && sharePct > cfg.consistencyThresholdPct) {
      consistencyEverWarned = true;
    }

    const targetReached = equity >= targetBal;
    const minDaysOk = day >= cfg.minTradingDays;
    const consistencyOk = cfg.consistencyThresholdPct >= 100 || day < 2 || sharePct <= cfg.consistencyThresholdPct;

    if (targetReached && minDaysOk && consistencyOk) {
      return { outcome: 'pass', days: day, consistencyWarn: consistencyEverWarned };
    }
  }

  return { outcome: 'timeout', days: cfg.maxSimulatedDays, consistencyWarn: consistencyEverWarned };
}

function finalizeChallengeStats(
  cfg: SimConfig,
  passCount: number,
  dailyBreachCount: number,
  maxDdBreachCount: number,
  consistencyWarnCount: number,
  timeoutCount: number,
  passDays: number[],
  outcomeDays: number[]
): PropChallengeSimResult {
  const avgDaysToPass =
    passDays.length > 0
      ? Number((passDays.reduce((a, b) => a + b, 0) / passDays.length).toFixed(1))
      : null;
  const sortedOutcome = outcomeDays.slice().sort((a, b) => a - b);
  const medianDaysToOutcome =
    sortedOutcome.length > 0
      ? sortedOutcome[Math.floor((sortedOutcome.length - 1) * 0.5)]
      : cfg.maxSimulatedDays;

  const pct = (c: number) => Number(((c / cfg.iterations) * 100).toFixed(1));
  return {
    sufficient: true,
    closedCount: cfg.returnsPct.length,
    iterations: cfg.iterations,
    seed: cfg.seed,
    tradesPerDay: cfg.tradesPerDay,
    passProbPct: pct(passCount),
    dailyBreachProbPct: pct(dailyBreachCount),
    maxDdBreachProbPct: pct(maxDdBreachCount),
    consistencyWarnPct: pct(consistencyWarnCount),
    timeoutProbPct: pct(timeoutCount),
    avgDaysToPass,
    medianDaysToOutcome,
  };
}

export function runPropChallengeSimulation(input: PropChallengeSimInput = {}): PropChallengeSimResult {
  const resolved = resolveSimConfig(input);
  if ('insufficient' in resolved) return resolved.insufficient;

  const rand = createMulberry32(resolved.seed);
  let passCount = 0;
  let dailyBreachCount = 0;
  let maxDdBreachCount = 0;
  let consistencyWarnCount = 0;
  let timeoutCount = 0;
  const passDays: number[] = [];
  const outcomeDays: number[] = [];

  for (let i = 0; i < resolved.iterations; i++) {
    const res = simulateSingleChallengePath(resolved, rand);
    outcomeDays.push(res.days);
    if (res.consistencyWarn) consistencyWarnCount += 1;
    if (res.outcome === 'pass') {
      passCount += 1;
      passDays.push(res.days);
    } else if (res.outcome === 'daily_breach') {
      dailyBreachCount += 1;
    } else if (res.outcome === 'max_dd_breach') {
      maxDdBreachCount += 1;
    } else {
      timeoutCount += 1;
    }
  }

  return finalizeChallengeStats(
    resolved,
    passCount,
    dailyBreachCount,
    maxDdBreachCount,
    consistencyWarnCount,
    timeoutCount,
    passDays,
    outcomeDays
  );
}

export async function runPropChallengeSimulationChunked(
  input: PropChallengeSimInput = {},
  opts?: { chunkSize?: number; onProgress?: (pct: number) => void; signal?: AbortSignal }
): Promise<PropChallengeSimResult> {
  const resolved = resolveSimConfig(input);
  if ('insufficient' in resolved) return resolved.insufficient;

  const chunkSize = Math.max(50, Math.min(500, Number(opts?.chunkSize) || 250));
  const rand = createMulberry32(resolved.seed);
  let passCount = 0;
  let dailyBreachCount = 0;
  let maxDdBreachCount = 0;
  let consistencyWarnCount = 0;
  let timeoutCount = 0;
  const passDays: number[] = [];
  const outcomeDays: number[] = [];

  for (let start = 0; start < resolved.iterations; start += chunkSize) {
    if (opts?.signal?.aborted) {
      throw new Error('Simülasyon iptal edildi.');
    }
    const end = Math.min(resolved.iterations, start + chunkSize);
    for (let i = start; i < end; i++) {
      const res = simulateSingleChallengePath(resolved, rand);
      outcomeDays.push(res.days);
      if (res.consistencyWarn) consistencyWarnCount += 1;
      if (res.outcome === 'pass') {
        passCount += 1;
        passDays.push(res.days);
      } else if (res.outcome === 'daily_breach') {
        dailyBreachCount += 1;
      } else if (res.outcome === 'max_dd_breach') {
        maxDdBreachCount += 1;
      } else {
        timeoutCount += 1;
      }
    }
    opts?.onProgress?.(Math.round((end / resolved.iterations) * 100));
    if (end < resolved.iterations) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  return finalizeChallengeStats(
    resolved,
    passCount,
    dailyBreachCount,
    maxDdBreachCount,
    consistencyWarnCount,
    timeoutCount,
    passDays,
    outcomeDays
  );
}
