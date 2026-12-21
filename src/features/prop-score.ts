import { getNormalizedSignedPnl } from '../journal-extras.ts';

export interface PropScoreAxisSpec {
  id: 'winRate' | 'profitFactor' | 'avgWinLossRatio' | 'maxDrawdownInv' | 'consistency' | 'discipline';
  label: string;
  shortLabel: string;
  weight: number;
  formulaText: string;
}

export const PROP_SCORE_AXES: readonly PropScoreAxisSpec[] = [
  {
    id: 'winRate',
    label: 'Kazanma Oranı',
    shortLabel: 'Win Rate',
    weight: 0.15,
    formulaText: 'BE hariç Kazanma Oranı (%) / 65 × 100 (0–100 sınırlandırılır; ≥%65 = 100).',
  },
  {
    id: 'profitFactor',
    label: 'Profit Factor',
    shortLabel: 'Profit Factor',
    weight: 0.2,
    formulaText: 'min(Brüt Kâr / Brüt Zarar, 3.0) / 3.0 × 100 (kayıp yoksa 100; kâr yoksa 0).',
  },
  {
    id: 'avgWinLossRatio',
    label: 'Ort. Kazanç / Ort. Zarar',
    shortLabel: 'Ort. K/Z',
    weight: 0.15,
    formulaText: 'min(Ort. Kazanç / Ort. Zarar, 3.0) / 3.0 × 100 (3.0+ oran = 100).',
  },
  {
    id: 'maxDrawdownInv',
    label: 'Maks. Drawdown (Ters)',
    shortLabel: 'Düşük DD',
    weight: 0.2,
    formulaText: 'max(0, 100 − (Maks. Drawdown % / 15) × 100) (%0 DD = 100, ≥%15 DD = 0).',
  },
  {
    id: 'consistency',
    label: 'Tutarlılık',
    shortLabel: 'Tutarlılık',
    weight: 0.15,
    formulaText: 'Net kâr pozitifse: 100 − max(0, En İyi Gün Payı % − 25) × 1.4 (tek gün yoğunlaşması arttıkça düşer).',
  },
  {
    id: 'discipline',
    label: 'Disiplin',
    shortLabel: 'Disiplin',
    weight: 0.15,
    formulaText: 'Kapalı işlemlerdeki Playbook checklist tamamlanma ortalaması % (checklist yoksa nötr 50).',
  },
] as const;

export const PROP_SCORE_MIN_TRADES = 10;

export type PropScoreAxisValues = Record<PropScoreAxisSpec['id'], number>;

export type PropScoreResult =
  | {
      sufficient: false;
      closedCount: number;
      minRequired: number;
      reason: string;
    }
  | {
      sufficient: true;
      closedCount: number;
      totalScore: number;
      tierLabel: 'Güçlü' | 'İyi' | 'Gelişiyor' | 'Zayıf';
      tierTone: 'ok' | 'warn' | 'breach';
      axes: PropScoreAxisValues;
      rawStats: {
        winRatePct: number;
        profitFactor: number;
        avgWinLossRatio: number;
        maxDrawdownPct: number;
        bestDaySharePct: number;
        avgDisciplinePct: number;
        hasChecklistData: boolean;
      };
    };

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function computePropScore(
  trades: ReadonlyArray<Record<string, unknown>>,
  opts?: { startingBalance?: number | null }
): PropScoreResult {
  const closed = (Array.isArray(trades) ? trades : []).filter(
    (t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN'
  );

  if (closed.length < PROP_SCORE_MIN_TRADES) {
    return {
      sufficient: false,
      closedCount: closed.length,
      minRequired: PROP_SCORE_MIN_TRADES,
      reason: `Prop Skoru hesaplamak için en az ${PROP_SCORE_MIN_TRADES} kapalı işlem gerekir (şu an ${closed.length} işlem var).`,
    };
  }

  const startBal =
    opts?.startingBalance !== undefined &&
    opts?.startingBalance !== null &&
    Number(opts.startingBalance) > 0
      ? Number(opts.startingBalance)
      : 10000;

  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let netPnl = 0;
  let discSum = 0;
  let discCount = 0;

  const dailyTotals = new Map<string, number>();

  const sorted = [...closed].sort((a, b) => {
    const ta = Date.parse(String(a.datetime || a.createdAt || '')) || 0;
    const tb = Date.parse(String(b.datetime || b.createdAt || '')) || 0;
    return ta - tb;
  });

  let equity = startBal;
  let peak = startBal;
  let maxDdPct = 0;

  for (const t of sorted) {
    const pnl = getNormalizedSignedPnl(t);
    netPnl += pnl;
    if (t.result === 'Win' || (t.result !== 'Loss' && t.result !== 'BE' && pnl > 0)) {
      wins += 1;
      grossWin += Math.abs(pnl);
    } else if (t.result === 'Loss' || (t.result !== 'Win' && t.result !== 'BE' && pnl < 0)) {
      losses += 1;
      grossLoss += Math.abs(pnl);
    }

    equity += pnl;
    if (equity > peak) peak = equity;
    const ddPct = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (ddPct > maxDdPct) maxDdPct = ddPct;

    const dKey = String(t.datetime || t.createdAt || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dKey)) {
      dailyTotals.set(dKey, (dailyTotals.get(dKey) || 0) + pnl);
    }

    if (typeof t.disciplineScore === 'number' && Number.isFinite(t.disciplineScore)) {
      discSum += Math.max(0, Math.min(100, t.disciplineScore));
      discCount += 1;
    } else if (Array.isArray(t.ruleChecklist) && t.ruleChecklist.length > 0) {
      const checked = t.ruleChecklist.filter(
        (x: unknown) => Boolean(x && typeof x === 'object' && (x as { checked?: unknown }).checked)
      ).length;
      discSum += (checked / t.ruleChecklist.length) * 100;
      discCount += 1;
    }
  }

  const decided = wins + losses;
  const winRatePct = decided > 0 ? (wins / decided) * 100 : 0;
  const profitFactor =
    grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 3.0 : 0;
  const avgWin = wins > 0 ? grossWin / wins : 0;
  const avgLoss = losses > 0 ? grossLoss / losses : 0;
  const avgWinLossRatio =
    avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 3.0 : 0;

  let bestDayPnl = 0;
  let totalPosDayPnl = 0;
  for (const v of dailyTotals.values()) {
    if (v > 0) {
      totalPosDayPnl += v;
      if (v > bestDayPnl) bestDayPnl = v;
    }
  }
  const bestDaySharePct =
    netPnl > 0 && bestDayPnl > 0
      ? Math.min(100, (bestDayPnl / Math.max(netPnl, totalPosDayPnl, bestDayPnl)) * 100)
      : 100;

  const hasChecklistData = discCount > 0;
  const avgDisciplinePct = hasChecklistData ? discSum / discCount : 50;

  const axes: PropScoreAxisValues = {
    winRate: clampScore((winRatePct / 65) * 100),
    profitFactor: clampScore((Math.min(profitFactor, 3.0) / 3.0) * 100),
    avgWinLossRatio: clampScore((Math.min(avgWinLossRatio, 3.0) / 3.0) * 100),
    maxDrawdownInv: clampScore(100 - (maxDdPct / 15) * 100),
    consistency:
      netPnl <= 0
        ? clampScore((winRatePct / 100) * 35)
        : clampScore(100 - Math.max(0, bestDaySharePct - 25) * 1.4),
    discipline: clampScore(avgDisciplinePct),
  };

  let weighted = 0;
  for (const spec of PROP_SCORE_AXES) {
    weighted += axes[spec.id] * spec.weight;
  }
  const totalScore = clampScore(weighted);

  let tierLabel: 'Güçlü' | 'İyi' | 'Gelişiyor' | 'Zayıf' = 'Zayıf';
  let tierTone: 'ok' | 'warn' | 'breach' = 'breach';
  if (totalScore >= 75) {
    tierLabel = 'Güçlü';
    tierTone = 'ok';
  } else if (totalScore >= 55) {
    tierLabel = 'İyi';
    tierTone = 'ok';
  } else if (totalScore >= 40) {
    tierLabel = 'Gelişiyor';
    tierTone = 'warn';
  }

  return {
    sufficient: true,
    closedCount: closed.length,
    totalScore,
    tierLabel,
    tierTone,
    axes,
    rawStats: {
      winRatePct: Number(winRatePct.toFixed(1)),
      profitFactor: Number(Math.min(profitFactor, 99.99).toFixed(2)),
      avgWinLossRatio: Number(Math.min(avgWinLossRatio, 99.99).toFixed(2)),
      maxDrawdownPct: Number(maxDdPct.toFixed(1)),
      bestDaySharePct: Number(bestDaySharePct.toFixed(1)),
      avgDisciplinePct: Number(avgDisciplinePct.toFixed(0)),
      hasChecklistData,
    },
  };
}

function buildRadarSvg(axes: PropScoreAxisValues): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 280 230');
  svg.setAttribute('class', 'pj-radar-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Prop Skoru 6 Eksen Radar Grafiği');

  const cx = 140;
  const cy = 115;
  const rMax = 76;
  const n = PROP_SCORE_AXES.length;

  const pointAt = (idx: number, ratio: number): [number, number] => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    return [
      Number((cx + Math.cos(angle) * rMax * ratio).toFixed(1)),
      Number((cy + Math.sin(angle) * rMax * ratio).toFixed(1)),
    ];
  };

  for (const ring of [0.25, 0.5, 0.75, 1]) {
    const poly = document.createElementNS(ns, 'polygon');
    const pts = PROP_SCORE_AXES.map((_, i) => pointAt(i, ring).join(',')).join(' ');
    poly.setAttribute('points', pts);
    poly.setAttribute('fill', ring === 1 ? 'rgba(56,189,248,0.03)' : 'none');
    poly.setAttribute('stroke', 'rgba(148,163,184,0.22)');
    poly.setAttribute('stroke-width', '1');
    svg.appendChild(poly);
  }

  for (let i = 0; i < n; i++) {
    const [x2, y2] = pointAt(i, 1);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', String(cx));
    line.setAttribute('y1', String(cy));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.setAttribute('stroke', 'rgba(148,163,184,0.2)');
    line.setAttribute('stroke-width', '1');
    svg.appendChild(line);
  }

  const dataPts = PROP_SCORE_AXES.map((spec, i) => pointAt(i, axes[spec.id] / 100));
  const dataPoly = document.createElementNS(ns, 'polygon');
  dataPoly.setAttribute('points', dataPts.map((p) => p.join(',')).join(' '));
  dataPoly.setAttribute('fill', 'rgba(34,211,238,0.22)');
  dataPoly.setAttribute('stroke', '#22d3ee');
  dataPoly.setAttribute('stroke-width', '2');
  svg.appendChild(dataPoly);

  PROP_SCORE_AXES.forEach((spec, i) => {
    const [dx, dy] = dataPts[i];
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', String(dx));
    dot.setAttribute('cy', String(dy));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', '#10b981');
    dot.setAttribute('stroke', '#0f172a');
    dot.setAttribute('stroke-width', '1.2');
    svg.appendChild(dot);

    const [lx, ly] = pointAt(i, 1.24);
    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', String(lx));
    lbl.setAttribute('y', String(ly));
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('dominant-baseline', 'middle');
    lbl.setAttribute('fill', 'currentColor');
    lbl.setAttribute('font-size', '9.5');
    lbl.setAttribute('font-weight', '700');
    lbl.textContent = `${spec.shortLabel} (${axes[spec.id]})`;
    svg.appendChild(lbl);
  });

  return svg;
}

export function renderPropScoreCard(
  container: HTMLElement | null,
  input: {
    trades: ReadonlyArray<Record<string, unknown>>;
    startingBalance?: number | null;
  }
): PropScoreResult {
  const result = computePropScore(input.trades, { startingBalance: input.startingBalance });
  if (!container) return result;

  container.className = 'glass-surface pj-prop-score-card';
  container.replaceChildren();

  const head = document.createElement('div');
  head.className = 'pj-card-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'pj-card-title-row';
  const title = document.createElement('h3');
  title.className = 'pj-card-title';
  title.textContent = 'Prop Skoru';
  const badge = document.createElement('span');
  badge.className = 'pj-badge-rule';
  badge.textContent = 'Kural tabanlı';
  titleWrap.append(title, badge);

  const infoBtn = document.createElement('button');
  infoBtn.type = 'button';
  infoBtn.className = 'global-filter-reset-btn pj-formula-toggle-btn';
  infoBtn.style.cssText = 'padding:5px 10px;font-size:0.75rem;';
  infoBtn.textContent = 'Nasıl hesaplanır?';
  infoBtn.setAttribute('aria-expanded', 'false');

  head.append(titleWrap, infoBtn);
  container.appendChild(head);

  const formulaPanel = document.createElement('div');
  formulaPanel.className = 'pj-formula-box';
  formulaPanel.hidden = true;
  const fIntro = document.createElement('p');
  fIntro.className = 'pj-formula-intro';
  fIntro.textContent =
    'Prop Skoru tamamen yerel verilerinizden 6 ağırlıklı eksenle (0–100) hesaplanır; dış servise veri gönderilmez.';
  const fList = document.createElement('ul');
  fList.className = 'pj-formula-list';
  for (const spec of PROP_SCORE_AXES) {
    const li = document.createElement('li');
    const strong = document.createElement('strong');
    strong.textContent = `${spec.label} (%${Math.round(spec.weight * 100)}): `;
    li.append(strong, document.createTextNode(spec.formulaText));
    fList.appendChild(li);
  }
  formulaPanel.append(fIntro, fList);

  infoBtn.addEventListener('click', () => {
    const nextHidden = !formulaPanel.hidden;
    formulaPanel.hidden = nextHidden;
    infoBtn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
  });

  if (!result.sufficient) {
    const empty = document.createElement('div');
    empty.className = 'pj-score-insufficient';
    const headline = document.createElement('div');
    headline.className = 'pj-score-insuff-title';
    headline.textContent = `Veri yetersiz (${result.closedCount}/${result.minRequired})`;
    const sub = document.createElement('p');
    sub.className = 'pj-score-insuff-sub';
    sub.textContent = result.reason;
    empty.append(headline, sub);
    container.append(empty, formulaPanel);
    return result;
  }

  const grid = document.createElement('div');
  grid.className = 'pj-score-grid';

  const leftCol = document.createElement('div');
  leftCol.className = 'pj-score-summary';

  const dial = document.createElement('div');
  dial.className = `pj-score-dial ${result.tierTone}`;
  const numEl = document.createElement('span');
  numEl.className = 'pj-score-num pj-tabular';
  numEl.textContent = String(result.totalScore);
  const ofEl = document.createElement('span');
  ofEl.className = 'pj-score-of';
  ofEl.textContent = '/ 100';
  dial.append(numEl, ofEl);

  const tierBadge = document.createElement('div');
  tierBadge.className = `prop-health-badge ${result.tierTone}`;
  tierBadge.textContent = `${result.tierLabel} · ${result.closedCount} kapalı işlem`;

  const barsWrap = document.createElement('div');
  barsWrap.className = 'pj-score-bars';
  for (const spec of PROP_SCORE_AXES) {
    const row = document.createElement('div');
    row.className = 'pj-score-bar-row';
    const lbl = document.createElement('div');
    lbl.className = 'pj-score-bar-head';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = spec.label;
    const valSpan = document.createElement('span');
    valSpan.className = 'pj-tabular';
    valSpan.textContent = `${result.axes[spec.id]}/100`;
    lbl.append(nameSpan, valSpan);

    const track = document.createElement('div');
    track.className = 'pj-score-bar-track';
    const fill = document.createElement('div');
    fill.className = 'pj-score-bar-fill';
    fill.style.width = `${result.axes[spec.id]}%`;
    track.appendChild(fill);
    row.append(lbl, track);
    barsWrap.appendChild(row);
  }

  leftCol.append(dial, tierBadge, barsWrap);

  const rightCol = document.createElement('div');
  rightCol.className = 'pj-score-radar-wrap';
  rightCol.appendChild(buildRadarSvg(result.axes));

  grid.append(leftCol, rightCol);
  container.append(grid, formulaPanel);
  return result;
}
