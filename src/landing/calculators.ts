export type DrawdownCalcMode = 'static' | 'trailing' | 'eod_trailing';

export interface PositionSizeInput {
  balance: number;
  riskPct: number;
  stopDistance: number;
  valuePerUnitPerLot: number;
}

export interface PositionSizeResult {
  valid: boolean;
  error?: string;
  riskAmount: number;
  lots: number;
  miniLots: number;
  microLots: number;
}

export function calculatePositionLotSize(input: PositionSizeInput): PositionSizeResult {
  const balance = Number(input.balance);
  const riskPct = Number(input.riskPct);
  const stopDistance = Number(input.stopDistance);
  const valuePerUnitPerLot = Number(input.valuePerUnitPerLot);

  if (!Number.isFinite(balance) || balance <= 0) {
    return { valid: false, error: 'Hesap bakiyesi 0’dan büyük olmalıdır.', riskAmount: 0, lots: 0, miniLots: 0, microLots: 0 };
  }
  if (!Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 100) {
    return { valid: false, error: 'Risk yüzdesi %0.01 ile %100 arasında olmalıdır.', riskAmount: 0, lots: 0, miniLots: 0, microLots: 0 };
  }
  if (!Number.isFinite(stopDistance) || stopDistance <= 0) {
    return { valid: false, error: 'Stop mesafesi 0’dan büyük olmalıdır.', riskAmount: 0, lots: 0, miniLots: 0, microLots: 0 };
  }
  if (!Number.isFinite(valuePerUnitPerLot) || valuePerUnitPerLot <= 0) {
    return { valid: false, error: 'Birim değer 0’dan büyük olmalıdır.', riskAmount: 0, lots: 0, miniLots: 0, microLots: 0 };
  }

  const riskAmount = Number(((balance * riskPct) / 100).toFixed(2));
  const rawLots = riskAmount / (stopDistance * valuePerUnitPerLot);
  const lots = Math.max(0, Number(rawLots.toFixed(2)));
  return {
    valid: true,
    riskAmount,
    lots,
    miniLots: Number((lots * 10).toFixed(1)),
    microLots: Number((lots * 100).toFixed(0)),
  };
}

export interface ExpectancyCalcInput {
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  tradeCount: number;
}

export interface ExpectancyCalcResult {
  valid: boolean;
  error?: string;
  expectancyR: number;
  breakevenWinRatePct: number;
  projectedNetR: number;
  edgePositive: boolean;
  profitFactorEstimate: number;
}

export function calculateRiskRewardExpectancy(input: ExpectancyCalcInput): ExpectancyCalcResult {
  const winRatePct = Number(input.winRatePct);
  const avgWinR = Number(input.avgWinR);
  const avgLossR = Math.abs(Number(input.avgLossR));
  const tradeCount = Math.round(Number(input.tradeCount));

  if (!Number.isFinite(winRatePct) || winRatePct < 0 || winRatePct > 100) {
    return { valid: false, error: 'Win Rate %0 ile %100 arasında olmalıdır.', expectancyR: 0, breakevenWinRatePct: 0, projectedNetR: 0, edgePositive: false, profitFactorEstimate: 0 };
  }
  if (!Number.isFinite(avgWinR) || avgWinR <= 0) {
    return { valid: false, error: 'Ortalama kazanç (R) 0’dan büyük olmalıdır.', expectancyR: 0, breakevenWinRatePct: 0, projectedNetR: 0, edgePositive: false, profitFactorEstimate: 0 };
  }
  if (!Number.isFinite(avgLossR) || avgLossR <= 0) {
    return { valid: false, error: 'Ortalama kayıp (R) 0’dan büyük olmalıdır.', expectancyR: 0, breakevenWinRatePct: 0, projectedNetR: 0, edgePositive: false, profitFactorEstimate: 0 };
  }
  if (!Number.isFinite(tradeCount) || tradeCount < 1 || tradeCount > 10000) {
    return { valid: false, error: 'İşlem sayısı 1 ile 10.000 arasında olmalıdır.', expectancyR: 0, breakevenWinRatePct: 0, projectedNetR: 0, edgePositive: false, profitFactorEstimate: 0 };
  }

  const w = winRatePct / 100;
  const l = 1 - w;
  const expectancyR = Number((w * avgWinR - l * avgLossR).toFixed(3));
  const breakevenWinRatePct = Number(((avgLossR / (avgWinR + avgLossR)) * 100).toFixed(1));
  const projectedNetR = Number((expectancyR * tradeCount).toFixed(2));
  const grossWin = w * avgWinR;
  const grossLoss = l * avgLossR;
  const profitFactorEstimate = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : 99;

  return {
    valid: true,
    expectancyR,
    breakevenWinRatePct,
    projectedNetR,
    edgePositive: expectancyR > 0,
    profitFactorEstimate,
  };
}

export interface PropBufferCalcInput {
  startBalance: number;
  currentBalance: number;
  highWaterMark: number;
  maxDdPct: number;
  dailyLossPct: number;
  todayPnl: number;
  mode: DrawdownCalcMode;
}

export interface PropBufferCalcResult {
  valid: boolean;
  error?: string;
  breachFloor: number;
  remainingTotalBuffer: number;
  remainingDailyBuffer: number;
  totalUsedPct: number;
  dailyUsedPct: number;
  status: 'ok' | 'warn' | 'breach';
}

export function calculatePropDrawdownBuffer(input: PropBufferCalcInput): PropBufferCalcResult {
  const start = Number(input.startBalance);
  const current = Number(input.currentBalance);
  const hwm = Math.max(start, Number(input.highWaterMark));
  const maxDdPct = Number(input.maxDdPct);
  const dailyLossPct = Number(input.dailyLossPct);
  const todayPnl = Number(input.todayPnl);

  if (!Number.isFinite(start) || start <= 0 || !Number.isFinite(current) || current < 0) {
    return { valid: false, error: 'Bakiyeler geçerli pozitif değerler olmalıdır.', breachFloor: 0, remainingTotalBuffer: 0, remainingDailyBuffer: 0, totalUsedPct: 0, dailyUsedPct: 0, status: 'ok' };
  }
  if (!Number.isFinite(maxDdPct) || maxDdPct <= 0 || maxDdPct >= 100) {
    return { valid: false, error: 'Maks. Drawdown %1–99 arasında olmalıdır.', breachFloor: 0, remainingTotalBuffer: 0, remainingDailyBuffer: 0, totalUsedPct: 0, dailyUsedPct: 0, status: 'ok' };
  }
  if (!Number.isFinite(dailyLossPct) || dailyLossPct <= 0 || dailyLossPct >= 100) {
    return { valid: false, error: 'Günlük kayıp limiti %1–99 arasında olmalıdır.', breachFloor: 0, remainingTotalBuffer: 0, remainingDailyBuffer: 0, totalUsedPct: 0, dailyUsedPct: 0, status: 'ok' };
  }

  const maxDdLimitUsd = start * (maxDdPct / 100);
  const dailyLimitUsd = start * (dailyLossPct / 100);

  let breachFloor: number;
  if (input.mode === 'static') {
    breachFloor = start - maxDdLimitUsd;
  } else if (input.mode === 'trailing') {
    breachFloor = Math.min(start, hwm - maxDdLimitUsd);
  } else {
    // EOD trailing capped at starting balance once locked in
    breachFloor = Math.min(start, hwm - maxDdLimitUsd);
  }

  const remainingTotalBuffer = Number((current - breachFloor).toFixed(2));
  const totalDrawdownUsd = Math.max(0, (input.mode === 'static' ? start : hwm) - current);
  const totalUsedPct = Number(Math.min(100, Math.max(0, (totalDrawdownUsd / maxDdLimitUsd) * 100)).toFixed(1));

  const todayLossUsd = todayPnl < 0 ? Math.abs(todayPnl) : 0;
  const remainingDailyBuffer = Number((dailyLimitUsd - todayLossUsd).toFixed(2));
  const dailyUsedPct = Number(Math.min(100, Math.max(0, (todayLossUsd / dailyLimitUsd) * 100)).toFixed(1));

  let status: 'ok' | 'warn' | 'breach' = 'ok';
  if (remainingTotalBuffer <= 0 || remainingDailyBuffer <= 0) {
    status = 'breach';
  } else if (totalUsedPct >= 75 || dailyUsedPct >= 75) {
    status = 'warn';
  }

  return {
    valid: true,
    breachFloor: Number(breachFloor.toFixed(2)),
    remainingTotalBuffer,
    remainingDailyBuffer,
    totalUsedPct,
    dailyUsedPct,
    status,
  };
}
