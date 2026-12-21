import { buildProgressRingSvg, buildSparklineSvg, escapeHtmlText, PJ_PALETTE } from './visual-kit.ts';

export type AnalyticsVisualPeriod = 'all' | '90d' | '30d' | '7d';

export interface AnalyticsTradeLike {
  id?: string;
  date?: string;
  datetime?: string;
  createdAt?: string;
  timestamp?: number;
  entryTime?: string;
  openTime?: string;
  closeTime?: string;
  exitTime?: string;
  durationMinutes?: number;
  holdMinutes?: number;
  result?: string;
  status?: string;
  pnl?: number;
  rMultiple?: number;
  rr?: number;
}

export interface DurationBucketItem {
  key: string;
  label: string;
  count: number;
  wins: number;
  winRate: number;
  netPnl: number;
  avgR: number | null;
  barPct: number;
}

export interface RiskRDistributionBucket {
  key: string;
  label: string;
  count: number;
  pct: number;
  netPnl: number;
  tone: 'pos' | 'neg' | 'flat';
}

export interface RollingTrendMetrics {
  sampleCount: number;
  expectancySeries: number[];
  winRateSeries: number[];
  currentWinRate: number;
  latestExpectancy: number;
}

function isClosedTrade(t: AnalyticsTradeLike): boolean {
  return Boolean(t) && t.result !== 'Open' && t.status !== 'OPEN';
}

function getSignedPnl(t: AnalyticsTradeLike): number {
  const raw = Number(t.pnl);
  const abs = Number.isFinite(raw) ? Math.abs(raw) : 0;
  if (t.result === 'Loss') return -abs;
  if (t.result === 'Win') return abs;
  return Number.isFinite(raw) ? raw : 0;
}

function getTradeTs(t: AnalyticsTradeLike): number {
  if (typeof t.timestamp === 'number' && Number.isFinite(t.timestamp) && t.timestamp > 0) {
    return t.timestamp;
  }
  const str = t.datetime || t.createdAt || (t.date ? `${t.date}T12:00:00Z` : '');
  if (str) {
    const parsed = Date.parse(String(str));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function resolveHoldMinutes(t: AnalyticsTradeLike): number | null {
  if (!t) return null;
  const openRaw = t.entryTime || t.openTime || t.datetime;
  const closeRaw = t.closeTime || t.exitTime;
  if (openRaw && closeRaw) {
    const a = Date.parse(String(openRaw));
    const b = Date.parse(String(closeRaw));
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      return Math.round((b - a) / 60000);
    }
  }
  const explicit = Number(t.durationMinutes ?? t.holdMinutes);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  return null;
}

export function filterTradesByPeriod<T extends AnalyticsTradeLike>(
  trades: ReadonlyArray<T>,
  period: AnalyticsVisualPeriod,
  nowMs: number = Date.now()
): T[] {
  const list = Array.isArray(trades) ? trades : [];
  if (period === 'all') return [...list];
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const cutoff = nowMs - days * 86400000;
  return list.filter((t) => {
    const ts = getTradeTs(t);
    return ts === 0 || ts >= cutoff;
  });
}

export function computeHoldingDurationBuckets(
  trades: ReadonlyArray<AnalyticsTradeLike>,
  resolveR?: (t: AnalyticsTradeLike) => number | null
): DurationBucketItem[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const defs = [
    { key: 'lt15', label: '< 15 dk', match: (m: number | null) => m !== null && m < 15 },
    { key: '15_60', label: '15–60 dk', match: (m: number | null) => m !== null && m >= 15 && m < 60 },
    { key: '1_4h', label: '1–4 saat', match: (m: number | null) => m !== null && m >= 60 && m <= 240 },
    { key: 'gt4h', label: '> 4 saat', match: (m: number | null) => m !== null && m > 240 },
    { key: 'unknown', label: 'Süre Kayıtsız', match: (m: number | null) => m === null },
  ];

  const stats = defs.map((d) => ({
    key: d.key,
    label: d.label,
    match: d.match,
    count: 0,
    wins: 0,
    losses: 0,
    netPnl: 0,
    rSum: 0,
    rCnt: 0,
  }));

  for (const t of closed) {
    const mins = resolveHoldMinutes(t);
    const b = stats.find((x) => x.match(mins)) || stats[stats.length - 1];
    b.count++;
    if (t.result === 'Win') b.wins++;
    else if (t.result === 'Loss') b.losses++;
    b.netPnl += getSignedPnl(t);
    const r = resolveR ? resolveR(t) : Number(t.rMultiple ?? t.rr);
    if (typeof r === 'number' && Number.isFinite(r)) {
      b.rSum += r;
      b.rCnt++;
    }
  }

  const active = stats.filter((s) => s.key !== 'unknown' || s.count > 0);
  const maxAbs = active.reduce((mx, s) => Math.max(mx, Math.abs(s.netPnl)), 0);

  return active.map((s) => {
    const decided = s.wins + s.losses;
    return {
      key: s.key,
      label: s.label,
      count: s.count,
      wins: s.wins,
      winRate: decided > 0 ? Math.round((s.wins / decided) * 100) : 0,
      netPnl: Number(s.netPnl.toFixed(2)),
      avgR: s.rCnt > 0 ? Number((s.rSum / s.rCnt).toFixed(2)) : null,
      barPct: maxAbs > 0 && s.count > 0 ? Math.max(8, Math.round((Math.abs(s.netPnl) / maxAbs) * 100)) : 0,
    };
  });
}

export function computeRiskBucketMatrix(
  trades: ReadonlyArray<AnalyticsTradeLike>,
  resolveR?: (t: AnalyticsTradeLike) => number | null
): RiskRDistributionBucket[] {
  const closed = (Array.isArray(trades) ? trades : []).filter(isClosedTrade);
  const buckets = [
    { key: 'r_le_neg15', label: '≤ -1.5R', tone: 'neg' as const, match: (r: number) => r <= -1.5, count: 0, netPnl: 0 },
    { key: 'r_neg15_05', label: '-1.5..-0.5R', tone: 'neg' as const, match: (r: number) => r > -1.5 && r < -0.5, count: 0, netPnl: 0 },
    { key: 'r_be', label: '-0.5..+0.5R', tone: 'flat' as const, match: (r: number) => r >= -0.5 && r < 0.5, count: 0, netPnl: 0 },
    { key: 'r_pos05_15', label: '+0.5..+1.5R', tone: 'pos' as const, match: (r: number) => r >= 0.5 && r < 1.5, count: 0, netPnl: 0 },
    { key: 'r_pos15_3', label: '+1.5..+3R', tone: 'pos' as const, match: (r: number) => r >= 1.5 && r < 3, count: 0, netPnl: 0 },
    { key: 'r_ge_3', label: '≥ +3.0R', tone: 'pos' as const, match: (r: number) => r >= 3, count: 0, netPnl: 0 },
  ];

  let totalMatched = 0;
  for (const t of closed) {
    const r = resolveR ? resolveR(t) : Number(t.rMultiple ?? t.rr);
    if (typeof r !== 'number' || !Number.isFinite(r)) continue;
    const hit = buckets.find((b) => b.match(r));
    if (hit) {
      hit.count++;
      hit.netPnl += getSignedPnl(t);
      totalMatched++;
    }
  }

  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    count: b.count,
    pct: totalMatched > 0 ? Math.round((b.count / totalMatched) * 100) : 0,
    netPnl: Number(b.netPnl.toFixed(2)),
    tone: b.tone,
  }));
}

export function computeRollingTrendSeries(
  trades: ReadonlyArray<AnalyticsTradeLike>,
  windowSize = 10
): RollingTrendMetrics {
  const closed = [...(Array.isArray(trades) ? trades : [])]
    .filter(isClosedTrade)
    .sort((a, b) => getTradeTs(a) - getTradeTs(b));

  const w = Math.max(3, windowSize);
  const expectancySeries: number[] = [];
  const winRateSeries: number[] = [];

  for (let i = 0; i < closed.length; i++) {
    const start = Math.max(0, i - w + 1);
    const slice = closed.slice(start, i + 1);
    const pnlSum = slice.reduce((acc, t) => acc + getSignedPnl(t), 0);
    const wins = slice.filter((t) => t.result === 'Win').length;
    const losses = slice.filter((t) => t.result === 'Loss').length;
    const dec = wins + losses;
    expectancySeries.push(Number((pnlSum / slice.length).toFixed(2)));
    winRateSeries.push(dec > 0 ? Math.round((wins / dec) * 100) : 0);
  }

  return {
    sampleCount: closed.length,
    expectancySeries: expectancySeries.slice(-24),
    winRateSeries: winRateSeries.slice(-24),
    currentWinRate: winRateSeries[winRateSeries.length - 1] ?? 0,
    latestExpectancy: expectancySeries[expectancySeries.length - 1] ?? 0,
  };
}

function fmtMoney(val: number, currency = '$'): string {
  const sign = val < 0 ? '-' : val > 0 ? '+' : '';
  return `${sign}${currency}${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function renderAnalyticsVisualHighlights(
  host: HTMLElement | null,
  input: {
    trades: ReadonlyArray<AnalyticsTradeLike>;
    currency: string;
    period: AnalyticsVisualPeriod;
    onChangePeriod: (next: AnalyticsVisualPeriod) => void;
    resolveR?: (t: AnalyticsTradeLike) => number | null;
  }
): void {
  if (!host) return;
  const scoped = filterTradesByPeriod(input.trades, input.period);
  const durations = computeHoldingDurationBuckets(scoped, input.resolveR);
  const rBuckets = computeRiskBucketMatrix(scoped, input.resolveR);
  const rolling = computeRollingTrendSeries(scoped, 10);

  const periods: Array<{ id: AnalyticsVisualPeriod; label: string }> = [
    { id: '7d', label: '7 Gün' },
    { id: '30d', label: '30 Gün' },
    { id: '90d', label: '90 Gün' },
    { id: 'all', label: 'Tümü' },
  ];

  const durHtml = durations
    .map((d) => {
      const cls = d.netPnl > 0 ? 'is-pos' : d.netPnl < 0 ? 'is-neg' : 'is-flat';
      return `<div class="pj-ov-bar-row">
        <span class="pj-ov-bar-lbl">${escapeHtmlText(d.label)}</span>
        <div class="pj-ov-bar-track"><div class="pj-ov-bar-fill ${cls}" style="width:${d.barPct}%;"></div></div>
        <span class="pj-ov-bar-val ${cls}">${d.count > 0 ? fmtMoney(d.netPnl, input.currency) : '-'}</span>
        <span class="pj-ov-bar-sub">%${d.winRate} (${d.count})</span>
      </div>`;
    })
    .join('');

  const rBarsHtml = rBuckets
    .map((b) => {
      const cls = b.tone === 'pos' ? 'is-pos' : b.tone === 'neg' ? 'is-neg' : 'is-flat';
      return `<div class="pj-an-r-row">
        <span class="pj-an-r-lbl">${escapeHtmlText(b.label)}</span>
        <div class="pj-ov-bar-track"><div class="pj-ov-bar-fill ${cls}" style="width:${Math.max(b.count > 0 ? 8 : 0, b.pct)}%;"></div></div>
        <span class="pj-an-r-cnt">${b.count} (%${b.pct})</span>
        <span class="pj-an-r-pnl ${cls}">${b.count > 0 ? fmtMoney(b.netPnl, input.currency) : '-'}</span>
      </div>`;
    })
    .join('');

  const expColor = rolling.latestExpectancy >= 0 ? PJ_PALETTE.positive : PJ_PALETTE.negative;
  const expFill = rolling.latestExpectancy >= 0 ? PJ_PALETTE.positiveSoft : PJ_PALETTE.negativeSoft;

  host.innerHTML = `
    <div class="glass-surface pj-an-toolbar-card">
      <div>
        <h3 class="chart-title" style="margin:0;">Görsel Performans Özeti &amp; Hareketli Trend</h3>
        <span class="pj-ov-vis-sub">Tutma süresi, gerçekleşen R spektrumu ve son 10 işlem hareketli beklentisi (${rolling.sampleCount} kapanmış işlem)</span>
      </div>
      <div class="pj-seg-pills" role="group" aria-label="Analiz Dönemi">
        ${periods
          .map(
            (p) =>
              `<button type="button" class="pj-seg-btn${p.id === input.period ? ' active' : ''}" data-pj-an-period="${p.id}">${p.label}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="pj-an-visual-grid">
      <div class="glass-surface pj-ov-vis-card">
        <div class="pj-ov-vis-head">
          <div>
            <h4>Tutma Süresi Dağılımı</h4>
            <span class="pj-ov-vis-sub">İşlem süresine göre kâr/zarar verimliliği</span>
          </div>
        </div>
        <div class="pj-ov-bars-col">${durHtml}</div>
      </div>

      <div class="glass-surface pj-ov-vis-card">
        <div class="pj-ov-vis-head">
          <div>
            <h4>Gerçekleşen R-Çarpanı Spektrumu</h4>
            <span class="pj-ov-vis-sub">Kayıp kesme disiplini ve yüksek R kuyruğu</span>
          </div>
        </div>
        <div class="pj-ov-bars-col">${rBarsHtml}</div>
      </div>

      <div class="glass-surface pj-ov-vis-card">
        <div class="pj-ov-vis-head">
          <div>
            <h4>Hareketli 10-İşlem Trendi</h4>
            <span class="pj-ov-vis-sub">Son pencere beklentisi ve kazanma oranı</span>
          </div>
          ${buildProgressRingSvg(rolling.currentWinRate, {
            size: 54,
            strokeWidth: 5,
            color: rolling.currentWinRate >= 50 ? PJ_PALETTE.positive : PJ_PALETTE.warning,
            label: `${rolling.currentWinRate}%`,
            sublabel: 'WR',
          })}
        </div>
        <div class="pj-an-spark-block">
          <div class="pj-an-spark-row">
            <span>Beklenti / İşlem</span>
            <strong class="${rolling.latestExpectancy >= 0 ? 'neon-green' : 'danger'}">${fmtMoney(rolling.latestExpectancy, input.currency)}</strong>
          </div>
          ${buildSparklineSvg(rolling.expectancySeries, {
            width: 280,
            height: 44,
            strokeColor: expColor,
            fillColor: expFill,
            ariaLabel: 'Hareketli beklenti eğrisi',
          })}
        </div>
        <div class="pj-an-spark-block">
          <div class="pj-an-spark-row">
            <span>Hareketli Win Rate (%)</span>
            <strong class="neon-cyan">%${rolling.currentWinRate}</strong>
          </div>
          ${buildSparklineSvg(rolling.winRateSeries, {
            width: 280,
            height: 38,
            strokeColor: PJ_PALETTE.violetPrimary,
            fillColor: 'rgba(139, 108, 246, 0.16)',
            ariaLabel: 'Hareketli kazanma oranı',
          })}
        </div>
      </div>
    </div>
  `;

  host.querySelectorAll('[data-pj-an-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-pj-an-period') as AnalyticsVisualPeriod;
      if (p === '7d' || p === '30d' || p === '90d' || p === 'all') {
        input.onChangePeriod(p);
      }
    });
  });
}
