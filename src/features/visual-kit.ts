export const PJ_PALETTE = {
  violetPrimary: '#9276E8',
  violetDeep: '#7055C9',
  violetSoft: '#B8A9EB',
  tealMuted: '#58C3B5',
  positive: '#43C99A',
  positiveSoft: 'rgba(67, 201, 154, 0.16)',
  negative: '#E87586',
  negativeSoft: 'rgba(232, 117, 134, 0.16)',
  warning: '#DDB16B',
  slateTrack: 'rgba(135, 130, 149, 0.22)',
  surfaceInk: '#171521',
} as const;

export function escapeHtmlText(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SparklineOptions {
  width?: number;
  height?: number;
  strokeColor?: string;
  fillColor?: string;
  strokeWidth?: number;
  showEndDot?: boolean;
  ariaLabel?: string;
}

export function buildSparklineSvg(
  values: ReadonlyArray<number>,
  opts?: SparklineOptions
): string {
  const width = Math.max(40, opts?.width ?? 108);
  const height = Math.max(16, opts?.height ?? 32);
  const strokeWidth = opts?.strokeWidth ?? 2;
  const clean = (Array.isArray(values) ? values : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));

  if (clean.length === 0) {
    const mid = (height / 2).toFixed(1);
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="pj-sparkline-svg" aria-hidden="true"><line x1="2" y1="${mid}" x2="${width - 2}" y2="${mid}" stroke="${PJ_PALETTE.slateTrack}" stroke-width="1.4" stroke-dasharray="3 3"/></svg>`;
  }

  const ptsSource = clean.length === 1 ? [clean[0], clean[0]] : clean;
  const min = Math.min(...ptsSource);
  const max = Math.max(...ptsSource);
  const span = max - min || 1;
  const padX = 3;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = ptsSource.map((v, i) => {
    const x = padX + (i / (ptsSource.length - 1)) * innerW;
    const y = padY + (1 - (v - min) / span) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const last = coords[coords.length - 1];
  const trendPositive = ptsSource[ptsSource.length - 1] >= ptsSource[0];
  const stroke = opts?.strokeColor || (trendPositive ? PJ_PALETTE.positive : PJ_PALETTE.negative);
  const fill =
    opts?.fillColor ||
    (trendPositive ? PJ_PALETTE.positiveSoft : PJ_PALETTE.negativeSoft);

  const linePoints = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const areaPath = `M ${coords[0][0]} ${height - padY} L ${coords
    .map(([x, y]) => `${x} ${y}`)
    .join(' L ')} L ${last[0]} ${height - padY} Z`;

  const dot =
    opts?.showEndDot !== false
      ? `<circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${escapeHtmlText(stroke)}" />`
      : '';

  const aria = opts?.ariaLabel
    ? `role="img" aria-label="${escapeHtmlText(opts.ariaLabel)}"`
    : 'aria-hidden="true"';

  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="pj-sparkline-svg" ${aria}><path d="${areaPath}" fill="${escapeHtmlText(fill)}" /><polyline points="${linePoints}" fill="none" stroke="${escapeHtmlText(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />${dot}</svg>`;
}

export interface ProgressRingOptions {
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  label?: string;
  sublabel?: string;
}

export function buildProgressRingSvg(
  pct: number,
  opts?: ProgressRingOptions
): string {
  const size = Math.max(44, opts?.size ?? 72);
  const strokeWidth = Math.max(4, opts?.strokeWidth ?? 6);
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const color = opts?.color || PJ_PALETTE.violetPrimary;
  const track = opts?.trackColor || PJ_PALETTE.slateTrack;
  const center = size / 2;
  const label = opts?.label ?? `${Math.round(clamped)}%`;
  const sub = opts?.sublabel
    ? `<text x="${center}" y="${center + 11}" text-anchor="middle" fill="var(--text-muted, #878196)" font-size="8.5" font-weight="700">${escapeHtmlText(opts.sublabel)}</text>`
    : '';
  const mainY = opts?.sublabel ? center - 2 : center + 4;

  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="pj-ring-svg" role="img" aria-label="${escapeHtmlText(label)}">
    <circle cx="${center}" cy="${center}" r="${r.toFixed(2)}" fill="none" stroke="${escapeHtmlText(track)}" stroke-width="${strokeWidth}" />
    <circle cx="${center}" cy="${center}" r="${r.toFixed(2)}" fill="none" stroke="${escapeHtmlText(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 ${center} ${center})" />
    <text x="${center}" y="${mainY}" text-anchor="middle" fill="var(--text-main, #F4F1FA)" font-size="${size >= 68 ? 13 : 11}" font-weight="800" font-family="JetBrains Mono, monospace">${escapeHtmlText(label)}</text>
    ${sub}
  </svg>`;
}

export interface MiniEquityOptions {
  width?: number;
  height?: number;
  positiveColor?: string;
  negativeColor?: string;
  showZeroLine?: boolean;
}

export function buildMiniEquitySvg(
  cumulativeValues: ReadonlyArray<number>,
  opts?: MiniEquityOptions
): string {
  const width = Math.max(80, opts?.width ?? 220);
  const height = Math.max(32, opts?.height ?? 64);
  const posColor = opts?.positiveColor || PJ_PALETTE.positive;
  const negColor = opts?.negativeColor || PJ_PALETTE.negative;
  const clean = (Array.isArray(cumulativeValues) ? cumulativeValues : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));

  if (clean.length === 0) {
    return `<svg viewBox="0 0 ${width} ${height}" class="pj-mini-equity-svg" aria-hidden="true"><line x1="6" y1="${height / 2}" x2="${width - 6}" y2="${height / 2}" stroke="${PJ_PALETTE.slateTrack}" stroke-width="1.5" stroke-dasharray="4 4"/></svg>`;
  }

  const series = [0, ...clean];
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const padX = 5;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const pts = series.map((v, i) => {
    const x = padX + (i / (series.length - 1)) * innerW;
    const y = padY + (1 - (v - min) / span) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const endVal = series[series.length - 1];
  const stroke = endVal >= 0 ? posColor : negColor;
  const fill = endVal >= 0 ? 'rgba(67, 201, 154, 0.14)' : 'rgba(239, 113, 133, 0.14)';
  const zeroY = Number((padY + (1 - (0 - min) / span) * innerH).toFixed(1));
  const zeroLine =
    opts?.showZeroLine !== false
      ? `<line x1="${padX}" y1="${zeroY}" x2="${width - padX}" y2="${zeroY}" stroke="${PJ_PALETTE.slateTrack}" stroke-width="1" stroke-dasharray="3 3"/>`
      : '';

  const poly = pts.map(([x, y]) => `${x},${y}`).join(' ');
  const area = `M ${pts[0][0]} ${zeroY} L ${pts
    .map(([x, y]) => `${x} ${y}`)
    .join(' L ')} L ${pts[pts.length - 1][0]} ${zeroY} Z`;
  const last = pts[pts.length - 1];

  return `<svg viewBox="0 0 ${width} ${height}" class="pj-mini-equity-svg" preserveAspectRatio="none" aria-hidden="true">${zeroLine}<path d="${area}" fill="${fill}" /><polyline points="${poly}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /><circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${stroke}" /></svg>`;
}

export function buildDrawdownGaugeSvg(
  usedPct: number,
  opts?: { size?: number; status?: 'ok' | 'warn' | 'breach'; label?: string }
): string {
  const size = Math.max(76, opts?.size ?? 96);
  const clamped = Number.isFinite(usedPct) ? Math.max(0, Math.min(100, usedPct)) : 0;
  const status =
    opts?.status || (clamped >= 100 ? 'breach' : clamped >= 75 ? 'warn' : 'ok');
  const color =
    status === 'breach' ? PJ_PALETTE.negative : status === 'warn' ? PJ_PALETTE.warning : PJ_PALETTE.positive;
  const r = size * 0.36;
  const cx = size / 2;
  const cy = size * 0.54;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clamped / 100);
  const startX = cx - r;
  const endX = cx + r;
  const d = `M ${startX.toFixed(1)} ${cy.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${endX.toFixed(1)} ${cy.toFixed(1)}`;
  const pctText = `${Math.round(clamped)}%`;
  const capLabel = opts?.label ? escapeHtmlText(opts.label) : '';
  const vh = Math.round(size * 0.8);

  return `<svg viewBox="0 0 ${size} ${vh}" width="${size}" height="${vh}" class="pj-gauge-svg" role="img" aria-label="${pctText}">
    <path d="${d}" fill="none" stroke="${PJ_PALETTE.slateTrack}" stroke-width="7.5" stroke-linecap="round" />
    <path d="${d}" fill="none" stroke="${color}" stroke-width="7.5" stroke-linecap="round" stroke-dasharray="${arcLen.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" />
    <text x="${cx}" y="${(cy - 4).toFixed(1)}" text-anchor="middle" fill="var(--text-main, #F4F1FA)" font-size="13.5" font-weight="800" font-family="JetBrains Mono, monospace">${pctText}</text>
    ${capLabel ? `<text x="${cx}" y="${(cy + 12).toFixed(1)}" text-anchor="middle" fill="var(--text-muted, #878196)" font-size="8.5" font-weight="700">${capLabel}</text>` : ''}
  </svg>`;
}

export function buildPriceLadderSvg(input: {
  direction?: string;
  entryPrice?: number | string | null;
  exitPrice?: number | string | null;
  stopLoss?: number | string | null;
  takeProfit?: number | string | null;
}): string {
  const e = Number(input.entryPrice);
  const ex = Number(input.exitPrice);
  const sl = Number(input.stopLoss);
  const tp = Number(input.takeProfit);
  const points: { label: string; price: number; color: string }[] = [];
  if (Number.isFinite(sl) && sl > 0) points.push({ label: 'SL', price: sl, color: PJ_PALETTE.negative });
  if (Number.isFinite(e) && e > 0) points.push({ label: 'Entry', price: e, color: PJ_PALETTE.violetSoft });
  if (Number.isFinite(ex) && ex > 0) points.push({ label: 'Exit', price: ex, color: PJ_PALETTE.warning });
  if (Number.isFinite(tp) && tp > 0) points.push({ label: 'TP', price: tp, color: PJ_PALETTE.positive });

  if (points.length < 2) return '';

  const minP = Math.min(...points.map((p) => p.price));
  const maxP = Math.max(...points.map((p) => p.price));
  const span = maxP - minP || 1;
  const w = 440;
  const padX = 36;
  const innerW = w - padX * 2;

  const mapX = (p: number) =>
    Number((padX + ((p - minP) / span) * innerW).toFixed(1));

  const slPt = points.find((p) => p.label === 'SL');
  const ePt = points.find((p) => p.label === 'Entry');
  const exPt = points.find((p) => p.label === 'Exit');
  const tpPt = points.find((p) => p.label === 'TP');

  const riskSpan =
    slPt && ePt
      ? `<rect x="${Math.min(mapX(slPt.price), mapX(ePt.price))}" y="27" width="${Math.max(4, Math.abs(mapX(ePt.price) - mapX(slPt.price)))}" height="6" rx="3" fill="rgba(239,113,133,0.42)" />`
      : '';
  const rewardTarget = tpPt || exPt;
  const rewardSpan =
    rewardTarget && ePt
      ? `<rect x="${Math.min(mapX(rewardTarget.price), mapX(ePt.price))}" y="27" width="${Math.max(4, Math.abs(mapX(rewardTarget.price) - mapX(ePt.price)))}" height="6" rx="3" fill="rgba(67,201,154,0.42)" />`
      : '';

  const sortedByX = [...points]
    .map((p) => ({ ...p, x: mapX(p.price) }))
    .sort((a, b) => a.x - b.x);

  const markers = sortedByX
    .map((p, idx) => {
      const topY = idx % 2 === 0 ? 15 : 49;
      return `<g>
        <line x1="${p.x}" y1="22" x2="${p.x}" y2="38" stroke="${p.color}" stroke-width="2" />
        <circle cx="${p.x}" cy="30" r="4.5" fill="${p.color}" stroke="${PJ_PALETTE.surfaceInk}" stroke-width="1.5" />
        <text x="${p.x}" y="${topY}" text-anchor="middle" fill="${p.color}" font-size="9.5" font-weight="800" font-family="JetBrains Mono, monospace">${escapeHtmlText(p.label)} ${p.price}</text>
      </g>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${w} 60" class="pj-price-ladder-svg" role="img" aria-label="Fiyat Seviye Merdiveni">
    <rect x="${padX}" y="28" width="${innerW}" height="4" rx="2" fill="${PJ_PALETTE.slateTrack}" />
    ${riskSpan}${rewardSpan}${markers}
  </svg>`;
}

export type StrategyArchetype = 'sweep' | 'fvg' | 'breakout' | 'mean' | 'trend';

export function detectStrategyArchetype(nameOrDesc: string): StrategyArchetype {
  const txt = String(nameOrDesc || '').toLowerCase();
  if (/sweep|likid|liquidity|stop.?hunt|turtle/.test(txt)) return 'sweep';
  if (/fvg|imbalance|bos|choch|order.?block|smc|ict/.test(txt)) return 'fvg';
  if (/break|kırılım|orb|opening|range/.test(txt)) return 'breakout';
  if (/vwap|mean|revers|dönüş|rsi|bb/.test(txt)) return 'mean';
  return 'trend';
}

export function buildStrategySchematicSvg(nameOrDesc: string): string {
  const kind = detectStrategyArchetype(nameOrDesc);
  if (kind === 'sweep') {
    return `<svg viewBox="0 0 180 56" class="pj-strat-schematic" aria-hidden="true">
      <line x1="8" y1="22" x2="172" y2="22" stroke="rgba(239,113,133,0.55)" stroke-width="1.2" stroke-dasharray="4 3"/>
      <polyline points="12,34 42,24 68,36 96,12 124,30 166,46" fill="none" stroke="${PJ_PALETTE.tealMuted}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="96" cy="12" r="3.5" fill="${PJ_PALETTE.negative}"/>
      <circle cx="124" cy="30" r="3" fill="${PJ_PALETTE.positive}"/>
    </svg>`;
  }
  if (kind === 'fvg') {
    return `<svg viewBox="0 0 180 56" class="pj-strat-schematic" aria-hidden="true">
      <rect x="64" y="21" width="76" height="12" rx="2" fill="rgba(139,108,246,0.22)" stroke="rgba(182,163,255,0.45)" stroke-width="1"/>
      <polyline points="12,44 48,28 74,14 98,27 128,17 166,8" fill="none" stroke="${PJ_PALETTE.positive}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="98" cy="27" r="3.5" fill="${PJ_PALETTE.violetSoft}"/>
    </svg>`;
  }
  if (kind === 'breakout') {
    return `<svg viewBox="0 0 180 56" class="pj-strat-schematic" aria-hidden="true">
      <line x1="10" y1="28" x2="170" y2="28" stroke="rgba(139,108,246,0.55)" stroke-width="1.2" stroke-dasharray="4 3"/>
      <polyline points="12,42 36,30 58,40 82,30 108,16 128,28 166,10" fill="none" stroke="${PJ_PALETTE.violetPrimary}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="128" cy="28" r="3.5" fill="${PJ_PALETTE.positive}"/>
    </svg>`;
  }
  if (kind === 'mean') {
    return `<svg viewBox="0 0 180 56" class="pj-strat-schematic" aria-hidden="true">
      <line x1="10" y1="28" x2="170" y2="28" stroke="rgba(182,163,255,0.55)" stroke-width="1.3" stroke-dasharray="4 3"/>
      <path d="M 12 28 C 36 8, 60 8, 86 28 C 110 48, 136 46, 166 24" fill="none" stroke="${PJ_PALETTE.violetSoft}" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="86" cy="28" r="3" fill="${PJ_PALETTE.tealMuted}"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 180 56" class="pj-strat-schematic" aria-hidden="true">
    <polyline points="12,46 46,32 68,38 106,20 126,26 168,8" fill="none" stroke="${PJ_PALETTE.positive}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="68" cy="38" r="3" fill="${PJ_PALETTE.violetPrimary}"/>
    <circle cx="126" cy="26" r="3" fill="${PJ_PALETTE.positive}"/>
  </svg>`;
}

export function computeHeatmapIntensityLevel(pnl: number, maxAbs: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(pnl) || pnl === 0 || !Number.isFinite(maxAbs) || maxAbs <= 0) return 0;
  const ratio = Math.min(1, Math.abs(pnl) / maxAbs);
  if (ratio >= 0.72) return 4;
  if (ratio >= 0.45) return 3;
  if (ratio >= 0.2) return 2;
  return 1;
}
