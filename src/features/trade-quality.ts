import type { DailyPlanRecord } from '../journal-extras.ts';

export type QualityCriterionStatus = 'pass' | 'warn' | 'fail' | 'missing';

export interface TradeQualityCriterion {
  id: string;
  label: string;
  status: QualityCriterionStatus;
  detail: string;
  weight: number;
  earned: number;
}

export interface TradeQualityReport {
  scorePct: number | null;
  gradeLabel: 'Yüksek Disiplin' | 'Orta Uyum' | 'Geliştirilmeli' | 'Yetersiz Veri';
  evaluatedCount: number;
  totalCriteria: number;
  criteria: TradeQualityCriterion[];
  missingFields: string[];
}

export interface TradeQualityContext {
  dailyPlan?: DailyPlanRecord | Record<string, unknown> | null;
  resolvedRMultiple?: number | null;
  checkDailyPlanPresence?: boolean;
}

const NEGATIVE_BEHAVIOR_PATTERNS = [
  /fomo/i,
  /revenge/i,
  /intikam/i,
  /erken\s*(giriş|çıkış)/i,
  /plan\s*dışı/i,
  /overtrad/i,
  /aşırı\s*işlem/i,
  /tilt/i,
  /stop.*oyna/i,
  /acele/i,
  /panik/i,
];

const POSITIVE_BEHAVIOR_PATTERNS = [
  /sakin/i,
  /plan\s*uyumu/i,
  /disiplin/i,
  /sabır/i,
  /odak/i,
  /a\+\s*setup/i,
  /kural/i,
];

function toFiniteOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function evaluateTradeQuality(
  trade: Record<string, unknown> | null | undefined,
  ctx: TradeQualityContext = {}
): TradeQualityReport {
  if (!trade || typeof trade !== 'object') {
    return {
      scorePct: null,
      gradeLabel: 'Yetersiz Veri',
      evaluatedCount: 0,
      totalCriteria: 6,
      criteria: [],
      missingFields: ['İşlem verisi bulunamadı'],
    };
  }

  const criteria: TradeQualityCriterion[] = [];
  const missingFields: string[] = [];

  const direction = String(trade.direction || 'Long') === 'Short' ? 'Short' : 'Long';
  const entry = toFiniteOrNull(trade.entryPrice);
  const exit = toFiniteOrNull(trade.exitPrice);
  const sl = toFiniteOrNull(trade.stopLoss);
  const tp = toFiniteOrNull(trade.takeProfit ?? trade.tp);

  // 1. Stop Loss & Directional Integrity (Weight 25)
  if (sl === null || sl <= 0) {
    criteria.push({
      id: 'sl_presence',
      label: 'Stop Loss & Yön Tutarlılığı',
      status: 'missing',
      detail: 'Stop Loss girilmemiş; risk sınırı doğrulanamıyor.',
      weight: 25,
      earned: 0,
    });
    missingFields.push('Stop Loss fiyatı');
  } else if (entry !== null && entry > 0) {
    const validSlSide = direction === 'Long' ? sl < entry : sl > entry;
    if (validSlSide) {
      criteria.push({
        id: 'sl_presence',
        label: 'Stop Loss & Yön Tutarlılığı',
        status: 'pass',
        detail: `${direction} yönde geçerli Stop Loss tanımlı (${sl}).`,
        weight: 25,
        earned: 25,
      });
    } else {
      criteria.push({
        id: 'sl_presence',
        label: 'Stop Loss & Yön Tutarlılığı',
        status: 'fail',
        detail: `${direction} işlemde Stop Loss (${sl}) giriş fiyatının (${entry}) ters tarafında.`,
        weight: 25,
        earned: 0,
      });
    }
  } else {
    criteria.push({
      id: 'sl_presence',
      label: 'Stop Loss & Yön Tutarlılığı',
      status: 'warn',
      detail: `Stop Loss (${sl}) var, ancak Giriş fiyatı girilmediği için yön tutarlılığı tam kontrol edilemedi.`,
      weight: 25,
      earned: 18,
    });
    missingFields.push('Giriş fiyatı (SL yön kontrolü için)');
  }

  // 2. Risk % Discipline (Weight 20)
  const riskPct = toFiniteOrNull(trade.riskPct ?? trade.risk);
  if (riskPct === null || riskPct <= 0) {
    criteria.push({
      id: 'risk_pct',
      label: 'İşlem Başı Risk Yönetimi',
      status: 'missing',
      detail: 'İşlem risk yüzdesi girilmemiş.',
      weight: 20,
      earned: 0,
    });
    missingFields.push('Risk (%) oranı');
  } else if (riskPct <= 2.0) {
    criteria.push({
      id: 'risk_pct',
      label: 'İşlem Başı Risk Yönetimi',
      status: 'pass',
      detail: `Risk %${riskPct.toFixed(2)} ile prop standartlarına (%2 altı) uygun.`,
      weight: 20,
      earned: 20,
    });
  } else if (riskPct <= 3.5) {
    criteria.push({
      id: 'risk_pct',
      label: 'İşlem Başı Risk Yönetimi',
      status: 'warn',
      detail: `Risk %${riskPct.toFixed(2)} yüksek (%2 önerilen sınırın üstünde).`,
      weight: 20,
      earned: 10,
    });
  } else {
    criteria.push({
      id: 'risk_pct',
      label: 'İşlem Başı Risk Yönetimi',
      status: 'fail',
      detail: `Risk %${riskPct.toFixed(2)} aşırı yüksek; tek işlemde yüksek drawdown riski.`,
      weight: 20,
      earned: 0,
    });
  }

  // 3. Risk:Reward Ratio (Planned or Realized) (Weight 20)
  let rrToEval: number | null = null;
  let rrSource = '';
  if (entry !== null && sl !== null && tp !== null && entry !== sl) {
    const riskDist = direction === 'Long' ? entry - sl : sl - entry;
    const rewardDist = direction === 'Long' ? tp - entry : entry - tp;
    if (riskDist > 0 && rewardDist > 0) {
      rrToEval = Number((rewardDist / riskDist).toFixed(2));
      rrSource = 'Planlanan TP/SL';
    }
  }
  if (rrToEval === null && entry !== null && sl !== null && exit !== null && entry !== sl) {
    const riskDist = direction === 'Long' ? entry - sl : sl - entry;
    const rewardDist = direction === 'Long' ? exit - entry : entry - exit;
    if (riskDist > 0) {
      rrToEval = Number((Math.abs(rewardDist) / riskDist).toFixed(2));
      rrSource = 'Gerçekleşen Mesafe';
    }
  }
  if (rrToEval === null) {
    const fallbackR = toFiniteOrNull(ctx.resolvedRMultiple ?? trade.rMultiple);
    if (fallbackR !== null && fallbackR !== 0) {
      rrToEval = Number(Math.abs(fallbackR).toFixed(2));
      rrSource = 'R Çarpanı';
    }
  }

  if (rrToEval === null) {
    criteria.push({
      id: 'rr_ratio',
      label: 'Risk : Ödül (R:R) Oranı',
      status: 'missing',
      detail: 'Take Profit, Çıkış/SL veya R çarpanı verisi yok; R:R hesaplanamadı.',
      weight: 20,
      earned: 0,
    });
    missingFields.push('Take Profit veya Çıkış + SL fiyatları');
  } else if (rrToEval >= 1.5) {
    criteria.push({
      id: 'rr_ratio',
      label: 'Risk : Ödül (R:R) Oranı',
      status: 'pass',
      detail: `${rrSource}: ${rrToEval.toFixed(2)}R — sağlıklı ödül/risk dengesi (>= 1.5R).`,
      weight: 20,
      earned: 20,
    });
  } else if (rrToEval >= 1.0) {
    criteria.push({
      id: 'rr_ratio',
      label: 'Risk : Ödül (R:R) Oranı',
      status: 'warn',
      detail: `${rrSource}: ${rrToEval.toFixed(2)}R — kabul edilebilir fakat 1.5R altında.`,
      weight: 20,
      earned: 12,
    });
  } else {
    criteria.push({
      id: 'rr_ratio',
      label: 'Risk : Ödül (R:R) Oranı',
      status: 'fail',
      detail: `${rrSource}: ${rrToEval.toFixed(2)}R — 1R altında asimetrik düşük hedef.`,
      weight: 20,
      earned: 4,
    });
  }

  // 4. Playbook Checklist Adherence (Weight 15)
  const checklist = Array.isArray(trade.ruleChecklist) ? trade.ruleChecklist : [];
  if (checklist.length === 0) {
    criteria.push({
      id: 'playbook_checklist',
      label: 'Playbook Kural Kontrolü',
      status: 'missing',
      detail: 'İşlem için Playbook kontrol listesi işaretlenmemiş.',
      weight: 15,
      earned: 0,
    });
    missingFields.push('Playbook kural listesi');
  } else {
    const checked = checklist.filter((item: any) => Boolean(item?.checked)).length;
    const pct = Math.round((checked / checklist.length) * 100);
    if (pct >= 80) {
      criteria.push({
        id: 'playbook_checklist',
        label: 'Playbook Kural Kontrolü',
        status: 'pass',
        detail: `${checked}/${checklist.length} kural onaylandı (%${pct} uyum).`,
        weight: 15,
        earned: 15,
      });
    } else if (pct >= 50) {
      criteria.push({
        id: 'playbook_checklist',
        label: 'Playbook Kural Kontrolü',
        status: 'warn',
        detail: `${checked}/${checklist.length} kural onaylandı (%${pct} kısmi uyum).`,
        weight: 15,
        earned: 8,
      });
    } else {
      criteria.push({
        id: 'playbook_checklist',
        label: 'Playbook Kural Kontrolü',
        status: 'fail',
        detail: `${checked}/${checklist.length} kural onaylandı (%${pct} düşük kural uyumu).`,
        weight: 15,
        earned: 2,
      });
    }
  }

  // 5. Behavior Tags & Psychology Notes (Weight 10)
  const tags = Array.isArray(trade.tags) ? trade.tags.map((t) => String(t || '').trim()).filter(Boolean) : [];
  const psych = String(trade.psychology || '').trim();
  const behaviorBlob = [...tags, psych].filter(Boolean).join(' | ');
  if (!behaviorBlob) {
    criteria.push({
      id: 'behavior_tags',
      label: 'Psikoloji & Davranış Disiplini',
      status: 'missing',
      detail: 'Etiket veya psikoloji notu girilmemiş.',
      weight: 10,
      earned: 0,
    });
    missingFields.push('İşlem etiketleri veya psikoloji notu');
  } else {
    const badHits = tags.filter((tg) => NEGATIVE_BEHAVIOR_PATTERNS.some((re) => re.test(tg)));
    const psychBad = NEGATIVE_BEHAVIOR_PATTERNS.some((re) => re.test(psych));
    if (badHits.length > 0 || psychBad) {
      criteria.push({
        id: 'behavior_tags',
        label: 'Psikoloji & Davranış Disiplini',
        status: 'fail',
        detail: `Dürtüsel davranış sinyali: ${badHits.length > 0 ? badHits.join(', ') : 'Psikoloji notunda hata kaydı'}.`,
        weight: 10,
        earned: 0,
      });
    } else {
      const hasExplicitPositive = POSITIVE_BEHAVIOR_PATTERNS.some((re) => re.test(behaviorBlob));
      criteria.push({
        id: 'behavior_tags',
        label: 'Psikoloji & Davranış Disiplini',
        status: 'pass',
        detail: hasExplicitPositive
          ? 'Pozitif davranış / disiplin kaydı mevcut, hata etiketi yok.'
          : 'Kayıtlı psikoloji/etiket verisinde hata sinyali tespit edilmedi.',
        weight: 10,
        earned: 10,
      });
    }
  }

  // 6. Daily Plan Presence (Weight 10)
  if (!ctx.checkDailyPlanPresence) {
    criteria.push({
      id: 'daily_plan',
      label: 'Günlük Seans Planı',
      status: 'missing',
      detail: 'Günlük plan bağlamı verilmedi.',
      weight: 10,
      earned: 0,
    });
  } else {
    const plan = ctx.dailyPlan && typeof ctx.dailyPlan === 'object' ? (ctx.dailyPlan as Record<string, unknown>) : null;
    const hasPlan = Boolean(
      plan &&
        ((typeof plan.keyLevels === 'string' && plan.keyLevels.trim().length > 0) ||
          (typeof plan.notes === 'string' && plan.notes.trim().length > 0) ||
          (Array.isArray(plan.checkedRules) && plan.checkedRules.length > 0))
    );
    if (hasPlan) {
      criteria.push({
        id: 'daily_plan',
        label: 'Günlük Seans Planı',
        status: 'pass',
        detail: 'İşlem günü için hazırlanmış seans planı mevcut.',
        weight: 10,
        earned: 10,
      });
    } else {
      criteria.push({
        id: 'daily_plan',
        label: 'Günlük Seans Planı',
        status: 'warn',
        detail: 'İşlem gününe ait günlük plan kaydı bulunmuyor.',
        weight: 10,
        earned: 3,
      });
    }
  }

  const evaluated = criteria.filter((c) => c.status !== 'missing');
  if (evaluated.length === 0) {
    return {
      scorePct: null,
      gradeLabel: 'Yetersiz Veri',
      evaluatedCount: 0,
      totalCriteria: criteria.length,
      criteria,
      missingFields,
    };
  }

  const maxWeight = evaluated.reduce((s, c) => s + c.weight, 0);
  const earnedWeight = evaluated.reduce((s, c) => s + c.earned, 0);
  const scorePct = maxWeight > 0 ? Math.round((earnedWeight / maxWeight) * 100) : null;

  let gradeLabel: TradeQualityReport['gradeLabel'] = 'Yetersiz Veri';
  if (scorePct !== null) {
    if (scorePct >= 80) gradeLabel = 'Yüksek Disiplin';
    else if (scorePct >= 55) gradeLabel = 'Orta Uyum';
    else gradeLabel = 'Geliştirilmeli';
  }

  return {
    scorePct,
    gradeLabel,
    evaluatedCount: evaluated.length,
    totalCriteria: criteria.length,
    criteria,
    missingFields,
  };
}

export function renderTradeQualityCard(
  container: HTMLElement | null,
  trade: Record<string, unknown> | null | undefined,
  ctx: TradeQualityContext = {}
): TradeQualityReport {
  const report = evaluateTradeQuality(trade, ctx);
  if (!container) return report;

  container.replaceChildren();

  const card = document.createElement('div');
  card.className = 'pj-quality-card';

  const head = document.createElement('div');
  head.className = 'pj-quality-head';

  const left = document.createElement('div');
  left.className = 'pj-card-title-row';
  const title = document.createElement('strong');
  title.style.fontSize = '0.86rem';
  title.textContent = 'İşlem Kalite & Disiplin Analizi';
  const ruleBadge = document.createElement('span');
  ruleBadge.className = 'pj-badge-rule';
  ruleBadge.textContent = 'Kural tabanlı';
  left.append(title, ruleBadge);

  const scoreWrap = document.createElement('div');
  scoreWrap.className = 'pj-quality-score-wrap';
  const scorePill = document.createElement('span');
  const toneClass =
    report.scorePct === null
      ? 'is-muted'
      : report.scorePct >= 80
        ? 'is-green'
        : report.scorePct >= 55
          ? 'is-warn'
          : 'is-danger';
  scorePill.className = `pj-quality-score-pill pj-tabular ${toneClass}`;
  scorePill.textContent =
    report.scorePct !== null
      ? `%${report.scorePct} · ${report.gradeLabel}`
      : 'Yetersiz Veri';
  scoreWrap.appendChild(scorePill);

  head.append(left, scoreWrap);
  card.appendChild(head);

  const sub = document.createElement('p');
  sub.className = 'pj-quality-sub';
  sub.textContent =
    report.evaluatedCount > 0
      ? `Yalnızca mevcut ${report.evaluatedCount}/${report.totalCriteria} kriter alanından hesaplandı; eksik alanlar için puan uydurulmaz.`
      : 'Skor üretmek için SL, Risk %, R:R veya Playbook alanlarından en az biri dolu olmalıdır.';
  card.appendChild(sub);

  const list = document.createElement('div');
  list.className = 'pj-quality-list';

  for (const c of report.criteria) {
    const row = document.createElement('div');
    row.className = `pj-quality-item is-${c.status}`;

    const icon = document.createElement('span');
    icon.className = 'pj-quality-icon';
    icon.textContent =
      c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : c.status === 'fail' ? '✕' : '—';

    const content = document.createElement('div');
    content.className = 'pj-quality-item-body';
    const lbl = document.createElement('strong');
    lbl.textContent = c.label;
    const det = document.createElement('span');
    det.textContent = c.detail;
    content.append(lbl, det);

    row.append(icon, content);
    list.appendChild(row);
  }
  card.appendChild(list);

  // Dimension summary pills (Entry/Exit, SL/TP, Risk, Strategy, Psychology, Review)
  const notesPresent = typeof trade?.notes === 'string' && trade.notes.trim().length > 0;
  const imgPresent = Boolean(trade?.imgId || trade?.screenshot || trade?.screenshotName);
  const exitPresent = toFiniteOrNull(trade?.exitPrice) !== null;
  const tpPresent = toFiniteOrNull(trade?.takeProfit ?? trade?.tp) !== null;
  const postTradeOk = notesPresent || imgPresent || Boolean(trade?.lesson);
  const stratPresent = typeof trade?.strategy === 'string' && trade.strategy.trim() !== '' && trade.strategy !== 'Varsayılan Setup';

  const dimGrid = document.createElement('div');
  dimGrid.className = 'pj-quality-dims';
  const dimItems = [
    { name: 'Giriş/Çıkış', ok: toFiniteOrNull(trade?.entryPrice) !== null && exitPresent },
    { name: 'SL / TP', ok: toFiniteOrNull(trade?.stopLoss) !== null && tpPresent },
    { name: 'Strateji', ok: stratPresent },
    { name: 'İnceleme & Not', ok: postTradeOk },
  ];
  for (const dm of dimItems) {
    const pill = document.createElement('span');
    pill.className = `pj-quality-dim-pill ${dm.ok ? 'is-ok' : 'is-miss'}`;
    pill.textContent = `${dm.ok ? '✓' : '·'} ${dm.name}`;
    dimGrid.appendChild(pill);
  }
  card.appendChild(dimGrid);

  if (report.missingFields.length > 0) {
    const miss = document.createElement('div');
    miss.className = 'pj-quality-missing';
    miss.textContent = `Eksik veriler: ${report.missingFields.join(', ')}`;
    card.appendChild(miss);
  }

  container.appendChild(card);
  return report;
}
