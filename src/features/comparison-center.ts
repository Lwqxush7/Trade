import { computeDrawdownSeries, getNormalizedSignedPnl, safeDateTimestamp } from '../journal-extras.ts';
import { formatReportCurrency, resolveTradeHoldMinutes } from './reports-center.ts';

export type ComparisonMode = 'period' | 'strategy' | 'account' | 'pair' | 'session' | 'pool';

export interface ComparisonMetrics {
  label: string;
  tradeCount: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  profitFactor: number | null;
  expectancy: number;
  avgR: number | null;
  maxDrawdownUsd: number;
  lowSampleWarning: boolean;
}

export interface ComparisonOption {
  id: string;
  label: string;
}

export interface ComparisonDelta {
  netPnlDiff: number;
  winRateDiff: number;
  expectancyDiff: number;
  avgRDiff: number | null;
  profitFactorDiff: number | null;
}

export interface ComparisonResult {
  mode: ComparisonMode;
  sideA: ComparisonMetrics;
  sideB: ComparisonMetrics;
  delta: ComparisonDelta;
}

export function computeGroupMetrics(
  label: string,
  trades: ReadonlyArray<Record<string, unknown>>,
  resolveR: (t: Record<string, unknown>) => number | null
): ComparisonMetrics {
  const closed = (Array.isArray(trades) ? trades : []).filter(
    (t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN'
  );

  let wins = 0;
  let losses = 0;
  let netPnl = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let rSum = 0;
  let rCnt = 0;

  for (const t of closed) {
    const pnl = getNormalizedSignedPnl(t);
    netPnl += pnl;
    if (pnl > 0) grossWin += pnl;
    else if (pnl < 0) grossLoss += Math.abs(pnl);

    if (t.result === 'Win') wins += 1;
    else if (t.result === 'Loss') losses += 1;

    const r = resolveR(t);
    if (r !== null && Number.isFinite(r)) {
      rSum += r;
      rCnt += 1;
    }
  }

  const dec = wins + losses;
  const winRate = dec > 0 ? Number(((wins / dec) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? null : 0;
  const expectancy = closed.length > 0 ? Number((netPnl / closed.length).toFixed(2)) : 0;
  const avgR = rCnt > 0 ? Number((rSum / rCnt).toFixed(2)) : null;
  const dd = computeDrawdownSeries(closed as any[], 10000);

  return {
    label,
    tradeCount: closed.length,
    wins,
    losses,
    winRate,
    netPnl: Number(netPnl.toFixed(2)),
    profitFactor,
    expectancy,
    avgR,
    maxDrawdownUsd: dd.maxDdUsd,
    lowSampleWarning: closed.length > 0 && closed.length < 5,
  };
}

export function listComparisonOptions(
  mode: ComparisonMode,
  input: {
    trades: ReadonlyArray<Record<string, unknown>>;
    backtestTrades: ReadonlyArray<Record<string, unknown>>;
    accounts?: ReadonlyArray<Record<string, unknown>>;
    strategies?: ReadonlyArray<Record<string, unknown>>;
  }
): ComparisonOption[] {
  const trades = Array.isArray(input.trades) ? input.trades : [];
  if (mode === 'period') {
    return [
      { id: '7d_cur', label: 'Son 7 Gün' },
      { id: '7d_prev', label: 'Önceki 7 Gün' },
      { id: '30d_cur', label: 'Son 30 Gün' },
      { id: '30d_prev', label: 'Önceki 30 Gün' },
      { id: 'month_cur', label: 'Bu Ay' },
      { id: 'month_prev', label: 'Geçen Ay' },
    ];
  }
  if (mode === 'pool') {
    return [
      { id: 'live', label: 'Canlı İşlemler' },
      { id: 'backtest', label: 'Backtest İşlemleri' },
    ];
  }
  if (mode === 'session') {
    return ['Asia', 'London', 'Overlap', 'New York'].map((s) => ({ id: s, label: s }));
  }
  if (mode === 'account') {
    const opts = new Map<string, string>();
    for (const a of Array.isArray(input.accounts) ? input.accounts : []) {
      if (a?.id) opts.set(String(a.id), String(a.name || a.firm || a.id));
    }
    for (const t of trades) {
      const aid = String(t?.accountId || 'acc_default_main');
      if (!opts.has(aid)) opts.set(aid, aid === 'acc_default_main' ? 'Ana Hesap' : aid);
    }
    return Array.from(opts.entries()).map(([id, label]) => ({ id, label }));
  }
  if (mode === 'strategy') {
    const names = new Set<string>();
    for (const s of Array.isArray(input.strategies) ? input.strategies : []) {
      if (s?.name) names.add(String(s.name).trim());
    }
    for (const t of trades) {
      const nm = String(t?.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup';
      names.add(nm);
    }
    return Array.from(names).map((n) => ({ id: n, label: n }));
  }
  // 'pair'
  const pairs = new Set<string>();
  for (const t of trades) {
    const p = String(t?.pair || '').trim().toUpperCase();
    if (p) pairs.add(p);
  }
  return Array.from(pairs)
    .sort()
    .map((p) => ({ id: p, label: p }));
}

function sliceTradesForOption(
  mode: ComparisonMode,
  optionId: string,
  input: {
    trades: ReadonlyArray<Record<string, unknown>>;
    backtestTrades: ReadonlyArray<Record<string, unknown>>;
    nowDate?: Date;
  }
): Record<string, unknown>[] {
  const trades = Array.isArray(input.trades) ? input.trades : [];
  const bt = Array.isArray(input.backtestTrades) ? input.backtestTrades : [];

  if (mode === 'pool') {
    return (optionId === 'backtest' ? bt : trades).slice();
  }
  if (mode === 'account') {
    return trades.filter((t) => String(t?.accountId || 'acc_default_main') === optionId);
  }
  if (mode === 'strategy') {
    return trades.filter((t) => (String(t?.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup') === optionId);
  }
  if (mode === 'pair') {
    return trades.filter((t) => String(t?.pair || '').trim().toUpperCase() === optionId);
  }
  if (mode === 'session') {
    return trades.filter((t) => String(t?.session || 'New York') === optionId);
  }

  // 'period'
  const now = input.nowDate ? new Date(input.nowDate) : new Date();
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  let minTs = 0;
  let maxTs = endToday;

  if (optionId === '7d_cur') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    s.setHours(0, 0, 0, 0);
    minTs = s.getTime();
  } else if (optionId === '7d_prev') {
    const s = new Date(now);
    s.setDate(s.getDate() - 13);
    s.setHours(0, 0, 0, 0);
    const e = new Date(now);
    e.setDate(e.getDate() - 7);
    e.setHours(23, 59, 59, 999);
    minTs = s.getTime();
    maxTs = e.getTime();
  } else if (optionId === '30d_cur') {
    const s = new Date(now);
    s.setDate(s.getDate() - 29);
    s.setHours(0, 0, 0, 0);
    minTs = s.getTime();
  } else if (optionId === '30d_prev') {
    const s = new Date(now);
    s.setDate(s.getDate() - 59);
    s.setHours(0, 0, 0, 0);
    const e = new Date(now);
    e.setDate(e.getDate() - 30);
    e.setHours(23, 59, 59, 999);
    minTs = s.getTime();
    maxTs = e.getTime();
  } else if (optionId === 'month_cur') {
    minTs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
  } else if (optionId === 'month_prev') {
    minTs = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
    maxTs = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime();
  }

  return trades.filter((t) => {
    const ts = safeDateTimestamp(t?.datetime || t?.createdAt);
    return ts >= minTs && ts <= maxTs;
  });
}

export function computeComparisonReport(input: {
  mode: ComparisonMode;
  optionAId: string;
  optionBId: string;
  optionALabel?: string;
  optionBLabel?: string;
  trades: ReadonlyArray<Record<string, unknown>>;
  backtestTrades: ReadonlyArray<Record<string, unknown>>;
  resolveR: (t: Record<string, unknown>) => number | null;
  nowDate?: Date;
}): ComparisonResult {
  const tradesA = sliceTradesForOption(input.mode, input.optionAId, input);
  const tradesB = sliceTradesForOption(input.mode, input.optionBId, input);
  const sideA = computeGroupMetrics(input.optionALabel || input.optionAId, tradesA, input.resolveR);
  const sideB = computeGroupMetrics(input.optionBLabel || input.optionBId, tradesB, input.resolveR);

  return {
    mode: input.mode,
    sideA,
    sideB,
    delta: {
      netPnlDiff: Number((sideA.netPnl - sideB.netPnl).toFixed(2)),
      winRateDiff: Number((sideA.winRate - sideB.winRate).toFixed(1)),
      expectancyDiff: Number((sideA.expectancy - sideB.expectancy).toFixed(2)),
      avgRDiff:
        sideA.avgR !== null && sideB.avgR !== null
          ? Number((sideA.avgR - sideB.avgR).toFixed(2))
          : null,
      profitFactorDiff:
        sideA.profitFactor !== null && sideB.profitFactor !== null
          ? Number((sideA.profitFactor - sideB.profitFactor).toFixed(2))
          : null,
    },
  };
}

export interface BehavioralComboRow {
  comboLabel: string;
  count: number;
  winRate: number;
  netPnl: number;
  lowSample: boolean;
}

export interface BehavioralPatternReport {
  totalClosed: number;
  sufficientSample: boolean;
  sampleWarning: string | null;
  bestCombo: BehavioralComboRow | null;
  worstCombo: BehavioralComboRow | null;
  strategyConsistencyPct: number | null;
  durationCorrelation: number | null;
  durationCorrelationLabel: string;
  riskScalingSummary: {
    highRiskCount: number;
    normalRiskCount: number;
    highRiskWinRate: number;
    normalRiskWinRate: number;
    highRiskAvgPnl: number;
    normalRiskAvgPnl: number;
    summaryText: string;
  } | null;
  postConsecutiveLossImpact: {
    occurrences: number;
    winRateAfterStreak: number;
    baselineWinRate: number;
    avgPnlAfterStreak: number;
    baselineAvgPnl: number;
    lowSample: boolean;
    summaryText: string;
  };
}

export function computeBehavioralPatternReport(
  trades: ReadonlyArray<Record<string, unknown>>,
  _resolveR?: (t: Record<string, unknown>) => number | null
): BehavioralPatternReport {
  const closed = (Array.isArray(trades) ? trades : [])
    .filter((t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN')
    .slice()
    .sort((a, b) => safeDateTimestamp(a.datetime || a.createdAt) - safeDateTimestamp(b.datetime || b.createdAt));

  const totalClosed = closed.length;
  const sufficientSample = totalClosed >= 5;
  const sampleWarning =
    totalClosed === 0
      ? 'Henüz kapanmış işlem bulunmuyor.'
      : totalClosed < 5
        ? `Örneklem uyarısı: Yalnızca ${totalClosed} kapanmış işlem var (güvenilir örüntü çıkarımı için en az 5 işlem önerilir).`
        : null;

  if (totalClosed === 0) {
    return {
      totalClosed: 0,
      sufficientSample: false,
      sampleWarning,
      bestCombo: null,
      worstCombo: null,
      strategyConsistencyPct: null,
      durationCorrelation: null,
      durationCorrelationLabel: 'Süre verisi yetersiz',
      riskScalingSummary: null,
      postConsecutiveLossImpact: {
        occurrences: 0,
        winRateAfterStreak: 0,
        baselineWinRate: 0,
        avgPnlAfterStreak: 0,
        baselineAvgPnl: 0,
        lowSample: true,
        summaryText: 'Kapanmış işlem bulunmadığından seri kayıp etkisi hesaplanamadı.',
      },
    };
  }

  // 1. Condition Combination (Pair × Session × Direction)
  const comboMap = new Map<string, { label: string; count: number; wins: number; losses: number; netPnl: number }>();
  for (const t of closed) {
    const pair = String(t.pair || '—').toUpperCase();
    const sess = String(t.session || 'New York');
    const dir = t.direction === 'Short' ? 'Short' : 'Long';
    const key = `${pair}|${sess}|${dir}`;
    const label = `${pair} · ${sess} · ${dir}`;
    let b = comboMap.get(key);
    if (!b) {
      b = { label, count: 0, wins: 0, losses: 0, netPnl: 0 };
      comboMap.set(key, b);
    }
    b.count += 1;
    b.netPnl += getNormalizedSignedPnl(t);
    if (t.result === 'Win') b.wins += 1;
    else if (t.result === 'Loss') b.losses += 1;
  }

  const combos: BehavioralComboRow[] = Array.from(comboMap.values()).map((c) => {
    const dec = c.wins + c.losses;
    return {
      comboLabel: c.label,
      count: c.count,
      winRate: dec > 0 ? Number(((c.wins / dec) * 100).toFixed(1)) : 0,
      netPnl: Number(c.netPnl.toFixed(2)),
      lowSample: c.count < 5,
    };
  });
  const reliableCombos = combos.filter((c) => c.count >= 2);
  const poolCombos = reliableCombos.length > 0 ? reliableCombos : combos;
  const sortedByPnl = [...poolCombos].sort((a, b) => b.netPnl - a.netPnl || b.winRate - a.winRate);
  const bestCombo = sortedByPnl[0] || null;
  const worstCombo = sortedByPnl[sortedByPnl.length - 1] || null;

  // 2. Strategy Consistency Score
  const discScores: number[] = [];
  let taggedWithKnownStrategy = 0;
  for (const t of closed) {
    const s = String(t.strategy || '').trim();
    if (s && s !== 'Varsayılan Setup') taggedWithKnownStrategy += 1;
    const dScore = Number(t.disciplineScore);
    if (Number.isFinite(dScore)) discScores.push(dScore);
  }
  const stratCoverage = (taggedWithKnownStrategy / totalClosed) * 100;
  const avgDisc = discScores.length > 0 ? discScores.reduce((a, b) => a + b, 0) / discScores.length : null;
  const strategyConsistencyPct =
    avgDisc !== null
      ? Math.round(avgDisc * 0.65 + stratCoverage * 0.35)
      : Math.round(stratCoverage);

  // 3. Hold Duration vs P/L Correlation
  const durPairs: Array<{ dur: number; pnl: number }> = [];
  for (const t of closed) {
    const min = resolveTradeHoldMinutes(t);
    if (min !== null && Number.isFinite(min)) {
      durPairs.push({ dur: min, pnl: getNormalizedSignedPnl(t) });
    }
  }
  let durationCorrelation: number | null = null;
  let durationCorrelationLabel = 'Süre kaydı yetersiz (giriş/çıkış saati veya süre gerekir)';
  if (durPairs.length >= 4) {
    const n = durPairs.length;
    const meanX = durPairs.reduce((s, p) => s + p.dur, 0) / n;
    const meanY = durPairs.reduce((s, p) => s + p.pnl, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (const p of durPairs) {
      const dx = p.dur - meanX;
      const dy = p.pnl - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    const denom = Math.sqrt(denX * denY);
    if (denom > 0) {
      durationCorrelation = Number((num / denom).toFixed(2));
      if (durationCorrelation >= 0.25) {
        durationCorrelationLabel = `Pozitif ilişki (r=${durationCorrelation}): Daha uzun tutulan işlemlerde P/L artma eğiliminde.`;
      } else if (durationCorrelation <= -0.25) {
        durationCorrelationLabel = `Negatif ilişki (r=${durationCorrelation}): İşlem süresi uzadıkça P/L düşme eğiliminde.`;
      } else {
        durationCorrelationLabel = `Zayıf/nötr ilişki (r=${durationCorrelation}): Tutma süresi tek başına P/L'i belirlemiyor.`;
      }
    }
  }

  // 4. Risk Scaling Effect
  const withRisk = closed
    .map((t) => ({ risk: Number(t.riskPct ?? t.risk), pnl: getNormalizedSignedPnl(t), res: t.result }))
    .filter((x) => Number.isFinite(x.risk) && x.risk > 0);
  let riskScalingSummary: BehavioralPatternReport['riskScalingSummary'] = null;
  if (withRisk.length >= 4) {
    const sortedRisks = withRisk.map((x) => x.risk).sort((a, b) => a - b);
    const medianRisk = sortedRisks[Math.floor(sortedRisks.length / 2)];
    const high = withRisk.filter((x) => x.risk > medianRisk * 1.15);
    const norm = withRisk.filter((x) => x.risk <= medianRisk * 1.15);
    if (high.length >= 1 && norm.length >= 1) {
      const wr = (arr: typeof high) => {
        const w = arr.filter((x) => x.res === 'Win').length;
        const l = arr.filter((x) => x.res === 'Loss').length;
        return w + l > 0 ? Number(((w / (w + l)) * 100).toFixed(1)) : 0;
      };
      const avg = (arr: typeof high) =>
        Number((arr.reduce((s, x) => s + x.pnl, 0) / arr.length).toFixed(2));
      const hWr = wr(high);
      const nWr = wr(norm);
      const hAvg = avg(high);
      const nAvg = avg(norm);
      riskScalingSummary = {
        highRiskCount: high.length,
        normalRiskCount: norm.length,
        highRiskWinRate: hWr,
        normalRiskWinRate: nWr,
        highRiskAvgPnl: hAvg,
        normalRiskAvgPnl: nAvg,
        summaryText:
          hAvg < nAvg
            ? `Ortalamadan yüksek risk (%>${(medianRisk * 1.15).toFixed(2)}) açılan ${high.length} işlemde ort. P/L daha düşük.`
            : `Yüksek risk ölçeklenen ${high.length} işlemde ort. P/L standart riskten daha yüksek (${high.length < 5 ? 'düşük örneklem' : 'tutarlı'}).`,
      };
    }
  }

  // 5. Post-Consecutive-Loss Performance Impact (>= 2 consecutive losses before trade)
  let streak = 0;
  const afterStreakTrades: Record<string, unknown>[] = [];
  let baseWins = 0;
  let baseLosses = 0;
  let basePnl = 0;

  for (const t of closed) {
    if (streak >= 2) {
      afterStreakTrades.push(t);
    }
    const pnl = getNormalizedSignedPnl(t);
    basePnl += pnl;
    if (t.result === 'Win') {
      baseWins += 1;
      streak = 0;
    } else if (t.result === 'Loss') {
      baseLosses += 1;
      streak += 1;
    }
  }

  const baseDec = baseWins + baseLosses;
  const baselineWinRate = baseDec > 0 ? Number(((baseWins / baseDec) * 100).toFixed(1)) : 0;
  const baselineAvgPnl = Number((basePnl / totalClosed).toFixed(2));

  let afterWins = 0;
  let afterLosses = 0;
  let afterPnl = 0;
  for (const t of afterStreakTrades) {
    afterPnl += getNormalizedSignedPnl(t);
    if (t.result === 'Win') afterWins += 1;
    else if (t.result === 'Loss') afterLosses += 1;
  }
  const afterDec = afterWins + afterLosses;
  const winRateAfterStreak = afterDec > 0 ? Number(((afterWins / afterDec) * 100).toFixed(1)) : 0;
  const avgPnlAfterStreak =
    afterStreakTrades.length > 0 ? Number((afterPnl / afterStreakTrades.length).toFixed(2)) : 0;
  const lowSampleStreak = afterStreakTrades.length < 5;

  let streakSummary = 'Henüz ardışık 2+ kayıp sonrası açılmış işlem bulunmuyor.';
  if (afterStreakTrades.length > 0) {
    const diff = Number((winRateAfterStreak - baselineWinRate).toFixed(1));
    streakSummary = `2+ art arda kayıp sonrası açılan ${afterStreakTrades.length} işlemde Win Rate %${winRateAfterStreak} (genel bazdan ${diff >= 0 ? '+' : ''}${diff} puan)${lowSampleStreak ? ' · düşük örneklem' : ''}.`;
  }

  return {
    totalClosed,
    sufficientSample,
    sampleWarning,
    bestCombo,
    worstCombo,
    strategyConsistencyPct,
    durationCorrelation,
    durationCorrelationLabel,
    riskScalingSummary,
    postConsecutiveLossImpact: {
      occurrences: afterStreakTrades.length,
      winRateAfterStreak,
      baselineWinRate,
      avgPnlAfterStreak,
      baselineAvgPnl,
      lowSample: lowSampleStreak,
      summaryText: streakSummary,
    },
  };
}

let comparisonModeState: ComparisonMode = 'period';
let comparisonOptAState = '7d_cur';
let comparisonOptBState = '7d_prev';
let comparisonChartRef: { destroy: () => void } | null = null;

export function renderComparisonAndBehavioralSection(input: {
  host: HTMLElement | null;
  trades: ReadonlyArray<Record<string, unknown>>;
  backtestTrades: ReadonlyArray<Record<string, unknown>>;
  accounts?: ReadonlyArray<Record<string, unknown>>;
  strategies?: ReadonlyArray<Record<string, unknown>>;
  currency: string;
  resolveR: (t: Record<string, unknown>) => number | null;
}): void {
  if (!input.host) return;
  input.host.replaceChildren();

  const wrap = document.createElement('div');
  wrap.className = 'pj-nextgen-analytics-stack';

  // --- CARD A: COMPARISON CENTER ---
  const compCard = document.createElement('div');
  compCard.id = 'pjComparisonCenterCard';
  compCard.className = 'glass-surface pj-comp-card';

  const compHead = document.createElement('div');
  compHead.className = 'pj-card-head';
  const compTitleWrap = document.createElement('div');
  compTitleWrap.className = 'pj-card-title-row';
  const compTitle = document.createElement('h3');
  compTitle.className = 'pj-card-title';
  compTitle.textContent = 'Karşılaştırma Merkezi (A vs B)';
  const compBadge = document.createElement('span');
  compBadge.className = 'pj-badge-rule';
  compBadge.textContent = 'Kural tabanlı';
  compTitleWrap.append(compTitle, compBadge);
  compHead.appendChild(compTitleWrap);

  const modes: Array<{ id: ComparisonMode; label: string }> = [
    { id: 'period', label: 'Dönem vs Dönem' },
    { id: 'strategy', label: 'Strateji' },
    { id: 'account', label: 'Hesap' },
    { id: 'pair', label: 'Parite' },
    { id: 'session', label: 'Seans' },
    { id: 'pool', label: 'Backtest vs Canlı' },
  ];

  const modeBar = document.createElement('div');
  modeBar.className = 'pj-dq-filter-bar';
  for (const m of modes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pj-dq-filter-btn ${comparisonModeState === m.id ? 'active' : ''}`;
    b.textContent = m.label;
    b.addEventListener('click', () => {
      comparisonModeState = m.id;
      const opts = listComparisonOptions(m.id, input);
      comparisonOptAState = opts[0]?.id || '';
      comparisonOptBState = opts[1]?.id || opts[0]?.id || '';
      renderComparisonAndBehavioralSection(input);
    });
    modeBar.appendChild(b);
  }

  const options = listComparisonOptions(comparisonModeState, input);
  if (!options.some((o) => o.id === comparisonOptAState)) comparisonOptAState = options[0]?.id || '';
  if (!options.some((o) => o.id === comparisonOptBState)) comparisonOptBState = options[1]?.id || options[0]?.id || '';

  compCard.append(compHead, modeBar);

  if (options.length < 2) {
    const empty = document.createElement('p');
    empty.className = 'pj-risk-empty';
    empty.textContent = 'Bu boyutta karşılaştırma yapabilmek için en az 2 farklı seçenek (kayıt/hesap/parite) gerekir.';
    compCard.appendChild(empty);
  } else {
    const selectors = document.createElement('div');
    selectors.className = 'pj-comp-selectors';

    const buildSel = (labelTxt: string, val: string, onChange: (v: string) => void) => {
      const box = document.createElement('div');
      box.className = 'pj-comp-sel-box';
      const lbl = document.createElement('label');
      lbl.textContent = labelTxt;
      const sel = document.createElement('select');
      sel.className = 'input-glass';
      for (const o of options) {
        const optEl = document.createElement('option');
        optEl.value = o.id;
        optEl.textContent = o.label;
        optEl.selected = o.id === val;
        sel.appendChild(optEl);
      }
      sel.addEventListener('change', () => onChange(sel.value));
      box.append(lbl, sel);
      return box;
    };

    const selA = buildSel('Taraf A', comparisonOptAState, (v) => {
      comparisonOptAState = v;
      renderComparisonAndBehavioralSection(input);
    });
    const selB = buildSel('Taraf B', comparisonOptBState, (v) => {
      comparisonOptBState = v;
      renderComparisonAndBehavioralSection(input);
    });
    selectors.append(selA, selB);
    compCard.appendChild(selectors);

    const optALabel = options.find((o) => o.id === comparisonOptAState)?.label || comparisonOptAState;
    const optBLabel = options.find((o) => o.id === comparisonOptBState)?.label || comparisonOptBState;
    const res = computeComparisonReport({
      mode: comparisonModeState,
      optionAId: comparisonOptAState,
      optionBId: comparisonOptBState,
      optionALabel: optALabel,
      optionBLabel: optBLabel,
      trades: input.trades,
      backtestTrades: input.backtestTrades,
      resolveR: input.resolveR,
    });

    const tableWrap = document.createElement('div');
    tableWrap.className = 'data-table-responsive';
    const tbl = document.createElement('table');
    tbl.className = 'data-table pj-comp-table';
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    ['Metrik', `A: ${res.sideA.label}`, `B: ${res.sideB.label}`, 'Fark (A - B)'].forEach((h) => {
      const th = document.createElement('th');
      th.textContent = h;
      htr.appendChild(th);
    });
    thead.appendChild(htr);

    const tbody = document.createElement('tbody');
    const rows: Array<[string, string, string, string]> = [
      ['Kapanmış İşlem', String(res.sideA.tradeCount), String(res.sideB.tradeCount), `${res.sideA.tradeCount - res.sideB.tradeCount >= 0 ? '+' : ''}${res.sideA.tradeCount - res.sideB.tradeCount}`],
      ['Net P/L', formatReportCurrency(res.sideA.netPnl, input.currency, true), formatReportCurrency(res.sideB.netPnl, input.currency, true), formatReportCurrency(res.delta.netPnlDiff, input.currency, true)],
      ['Win Rate', `%${res.sideA.winRate}`, `%${res.sideB.winRate}`, `${res.delta.winRateDiff >= 0 ? '+' : ''}${res.delta.winRateDiff} puan`],
      ['Beklenti (Expectancy)', formatReportCurrency(res.sideA.expectancy, input.currency, true), formatReportCurrency(res.sideB.expectancy, input.currency, true), formatReportCurrency(res.delta.expectancyDiff, input.currency, true)],
      ['Profit Factor', res.sideA.profitFactor !== null ? String(res.sideA.profitFactor) : '∞', res.sideB.profitFactor !== null ? String(res.sideB.profitFactor) : '∞', res.delta.profitFactorDiff !== null ? `${res.delta.profitFactorDiff >= 0 ? '+' : ''}${res.delta.profitFactorDiff}` : '—'],
      ['Ortalama R', res.sideA.avgR !== null ? `${res.sideA.avgR}R` : '—', res.sideB.avgR !== null ? `${res.sideB.avgR}R` : '—', res.delta.avgRDiff !== null ? `${res.delta.avgRDiff >= 0 ? '+' : ''}${res.delta.avgRDiff}R` : '—'],
      ['Maks. Drawdown', formatReportCurrency(-res.sideA.maxDrawdownUsd, input.currency, false), formatReportCurrency(-res.sideB.maxDrawdownUsd, input.currency, false), formatReportCurrency(res.sideB.maxDrawdownUsd - res.sideA.maxDrawdownUsd, input.currency, true)],
    ];

    for (const r of rows) {
      const tr = document.createElement('tr');
      r.forEach((cell, idx) => {
        const td = document.createElement('td');
        if (idx > 0) td.className = 'pj-tabular';
        if (idx === 0) td.style.fontWeight = '700';
        td.textContent = cell;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    tbl.append(thead, tbody);
    tableWrap.appendChild(tbl);
    compCard.appendChild(tableWrap);

    if (res.sideA.lowSampleWarning || res.sideB.lowSampleWarning) {
      const warn = document.createElement('div');
      warn.className = 'pj-beh-sample-warn';
      warn.textContent = 'Not: 5’ten az işlemli taraflar küçük örneklem nedeniyle istatistiksel sapma içerebilir.';
      compCard.appendChild(warn);
    }

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'pj-comp-chart-wrap';
    const canvas = document.createElement('canvas');
    canvas.id = 'pjComparisonBarChart';
    canvasWrap.appendChild(canvas);
    compCard.appendChild(canvasWrap);

    const ChartCtor = (window as unknown as { Chart?: any }).Chart;
    if (comparisonChartRef) {
      try {
        comparisonChartRef.destroy();
      } catch {
        // ignore
      }
      comparisonChartRef = null;
    }
    if (ChartCtor) {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      const txtCol = isLight ? '#625D70' : '#B8B2C8';
      const gridCol = isLight ? 'rgba(44, 35, 65, 0.08)' : 'rgba(235, 230, 255, 0.08)';
      comparisonChartRef = new ChartCtor(canvas, {
        type: 'bar',
        data: {
          labels: ['Win Rate (%)', 'Expectancy ($)', 'Ort. R (x10)'],
          datasets: [
            {
              label: `A: ${res.sideA.label}`,
              data: [res.sideA.winRate, res.sideA.expectancy, (res.sideA.avgR || 0) * 10],
              backgroundColor: 'rgba(139, 108, 246, 0.82)',
              borderRadius: 6,
            },
            {
              label: `B: ${res.sideB.label}`,
              data: [res.sideB.winRate, res.sideB.expectancy, (res.sideB.avgR || 0) * 10],
              backgroundColor: 'rgba(88, 201, 186, 0.78)',
              borderRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          scales: {
            x: { ticks: { color: txtCol }, grid: { display: false } },
            y: { ticks: { color: txtCol }, grid: { color: gridCol } },
          },
          plugins: { legend: { labels: { color: txtCol } } },
        },
      });
    }
  }

  // --- CARD B: BEHAVIORAL PATTERN ANALYSIS ---
  const behCard = document.createElement('div');
  behCard.id = 'pjBehavioralPatternsCard';
  behCard.className = 'glass-surface pj-comp-card';

  const behHead = document.createElement('div');
  behHead.className = 'pj-card-head';
  const behTitleWrap = document.createElement('div');
  behTitleWrap.className = 'pj-card-title-row';
  const behTitle = document.createElement('h3');
  behTitle.className = 'pj-card-title';
  behTitle.textContent = 'Davranışsal Örüntü Analizi';
  const behBadge = document.createElement('span');
  behBadge.className = 'pj-badge-rule';
  behBadge.textContent = 'Kural tabanlı';
  behTitleWrap.append(behTitle, behBadge);
  behHead.appendChild(behTitleWrap);
  behCard.appendChild(behHead);

  const beh = computeBehavioralPatternReport(input.trades, input.resolveR);
  if (beh.sampleWarning) {
    const warn = document.createElement('div');
    warn.className = 'pj-beh-sample-warn';
    warn.textContent = beh.sampleWarning;
    behCard.appendChild(warn);
  }

  if (beh.totalClosed > 0) {
    const grid = document.createElement('div');
    grid.className = 'pj-beh-grid';

    const addBehBox = (titleTxt: string, mainTxt: string, subTxt: string, tone = '') => {
      const box = document.createElement('div');
      box.className = 'pj-beh-box';
      const k = document.createElement('span');
      k.className = 'pj-beh-k';
      k.textContent = titleTxt;
      const v = document.createElement('strong');
      v.className = `pj-beh-v ${tone}`;
      v.textContent = mainTxt;
      const s = document.createElement('p');
      s.className = 'pj-beh-sub';
      s.textContent = subTxt;
      box.append(k, v, s);
      grid.appendChild(box);
    };

    if (beh.bestCombo) {
      addBehBox(
        'En İyi Koşul Kombinasyonu',
        beh.bestCombo.comboLabel,
        `${beh.bestCombo.count} işlem · %${beh.bestCombo.winRate} WR · ${formatReportCurrency(beh.bestCombo.netPnl, input.currency, true)}${beh.bestCombo.lowSample ? ' (düşük örneklem)' : ''}`,
        'is-green'
      );
    }
    if (beh.worstCombo && beh.worstCombo.comboLabel !== beh.bestCombo?.comboLabel) {
      addBehBox(
        'En Maliyetli Koşul Kombinasyonu',
        beh.worstCombo.comboLabel,
        `${beh.worstCombo.count} işlem · %${beh.worstCombo.winRate} WR · ${formatReportCurrency(beh.worstCombo.netPnl, input.currency, true)}${beh.worstCombo.lowSample ? ' (düşük örneklem)' : ''}`,
        beh.worstCombo.netPnl < 0 ? 'is-danger' : ''
      );
    }
    addBehBox(
      'Strateji Tutarlılık Skoru',
      beh.strategyConsistencyPct !== null ? `%${beh.strategyConsistencyPct}` : '—',
      'Kural listesi uyumu ve tanımlı strateji kullanım oranına göre hesaplanır.'
    );
    addBehBox(
      'İşlem Süresi vs P/L İlişkisi',
      beh.durationCorrelation !== null ? `r = ${beh.durationCorrelation}` : 'Veri Yok',
      beh.durationCorrelationLabel
    );
    addBehBox(
      'Risk Ölçekleme Etkisi',
      beh.riskScalingSummary ? `%${beh.riskScalingSummary.highRiskWinRate} vs %${beh.riskScalingSummary.normalRiskWinRate}` : 'Veri Yok',
      beh.riskScalingSummary ? beh.riskScalingSummary.summaryText : 'Medyan üstü/altı karşılaştırması için en az 4 risk % kayıtlı işlem gerekir.'
    );
    addBehBox(
      'Ardışık Kayıp Sonrası Performans',
      beh.postConsecutiveLossImpact.occurrences > 0
        ? `%${beh.postConsecutiveLossImpact.winRateAfterStreak} WR`
        : 'Kayıt Yok',
      beh.postConsecutiveLossImpact.summaryText,
      beh.postConsecutiveLossImpact.occurrences > 0 &&
        beh.postConsecutiveLossImpact.winRateAfterStreak < beh.postConsecutiveLossImpact.baselineWinRate
        ? 'is-warn'
        : ''
    );

    behCard.appendChild(grid);
  }

  wrap.append(compCard, behCard);
  input.host.appendChild(wrap);
}
