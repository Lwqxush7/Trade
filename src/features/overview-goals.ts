import { getNormalizedSignedPnl } from '../journal-extras.ts';

export interface UserGoalsConfig {
  monthlyPnlTarget: number | null;
  dailyMaxTrades: number | null;
  disciplineTargetPct: number | null;
}

export interface WeeklyDigestSummary {
  weekStartKey: string;
  weekEndKey: string;
  weekRangeLabel: string;
  closedCount: number;
  wins: number;
  losses: number;
  breakevens: number;
  netPnl: number;
  avgR: number | null;
  rSampleCount: number;
  bestTrade: { pair: string; pnl: number; rMultiple: number | null } | null;
  worstTrade: { pair: string; pnl: number; rMultiple: number | null } | null;
  avgDisciplinePct: number | null;
  disciplineSampleCount: number;
}

export interface GoalsProgressSummary {
  monthKey: string;
  monthLabel: string;
  todayKey: string;
  monthlyNetPnl: number;
  monthlyTarget: number | null;
  monthlyProgressPct: number | null;
  todayTradeCount: number;
  dailyMaxTrades: number | null;
  dailyExceeded: boolean;
  avgDisciplinePct: number | null;
  disciplineTargetPct: number | null;
  disciplineMet: boolean;
}

const TR_MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

export function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortTrDate(dateKey: string): string {
  const parts = String(dateKey || '').split('-');
  if (parts.length !== 3) return dateKey;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) return dateKey;
  return `${String(day).padStart(2, '0')} ${TR_MONTH_SHORT[monthIdx]}`;
}

export function getMonSunWeekBounds(referenceDate: Date = new Date()): {
  weekStartKey: string;
  weekEndKey: string;
  weekRangeLabel: string;
} {
  const anchor = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const jsDay = anchor.getDay(); // 0=Sun, 1=Mon...
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  const mon = new Date(anchor);
  mon.setDate(anchor.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const weekStartKey = toLocalDateKey(mon);
  const weekEndKey = toLocalDateKey(sun);
  return {
    weekStartKey,
    weekEndKey,
    weekRangeLabel: `${formatShortTrDate(weekStartKey)} – ${formatShortTrDate(weekEndKey)}`,
  };
}

export function normalizeUserGoals(raw: unknown): UserGoalsConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const parsePosNum = (v: unknown, max: number, decimals = 2): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    const clamped = Math.min(max, n);
    return Number(clamped.toFixed(decimals));
  };

  const monthlyPnlTarget = parsePosNum(obj.monthlyPnlTarget, 100_000_000, 2);
  const rawMaxTrades = parsePosNum(obj.dailyMaxTrades, 50, 0);
  const dailyMaxTrades = rawMaxTrades !== null && rawMaxTrades >= 1 ? Math.round(rawMaxTrades) : null;
  const rawDisc = parsePosNum(obj.disciplineTargetPct, 100, 0);
  const disciplineTargetPct = rawDisc !== null && rawDisc >= 1 ? Math.round(rawDisc) : null;

  return {
    monthlyPnlTarget,
    dailyMaxTrades,
    disciplineTargetPct,
  };
}

function formatGoalMoney(val: number, currency = '$'): string {
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${num < 0 ? '-' : num > 0 ? '+' : ''}${currency}${abs}`;
}

export function computeWeeklyDigest(
  trades: ReadonlyArray<Record<string, unknown>>,
  opts?: {
    referenceDate?: Date;
    resolveRFn?: (t: Record<string, unknown>) => number | null;
  }
): WeeklyDigestSummary {
  const ref = opts?.referenceDate || new Date();
  const bounds = getMonSunWeekBounds(ref);
  const weekTrades = (trades || []).filter((t) => {
    if (!t || typeof t !== 'object') return false;
    if (t.result === 'Open' || t.status === 'OPEN') return false;
    const dKey = String(t.datetime || '').slice(0, 10);
    return dKey.length === 10 && dKey >= bounds.weekStartKey && dKey <= bounds.weekEndKey;
  });

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let netPnl = 0;
  let rSum = 0;
  let rCount = 0;
  let discSum = 0;
  let discCount = 0;

  let bestTrade: WeeklyDigestSummary['bestTrade'] = null;
  let worstTrade: WeeklyDigestSummary['worstTrade'] = null;

  for (const t of weekTrades) {
    const pnl = getNormalizedSignedPnl(t);
    netPnl += pnl;
    if (t.result === 'Win') wins++;
    else if (t.result === 'Loss') losses++;
    else breakevens++;

    let rVal: number | null = null;
    if (opts?.resolveRFn) {
      const resolved = opts.resolveRFn(t);
      if (resolved !== null && Number.isFinite(resolved)) rVal = resolved;
    } else if (t.rMultiple !== null && t.rMultiple !== undefined && t.rMultiple !== '' && Number.isFinite(Number(t.rMultiple))) {
      rVal = Number(t.rMultiple);
    }
    if (rVal !== null) {
      rSum += rVal;
      rCount++;
    }

    if (t.disciplineScore !== null && t.disciplineScore !== undefined && t.disciplineScore !== '' && Number.isFinite(Number(t.disciplineScore))) {
      discSum += Number(t.disciplineScore);
      discCount++;
    }

    const pair = String(t.pair || '-').trim().toUpperCase() || '-';
    if (!bestTrade || pnl > bestTrade.pnl) {
      bestTrade = { pair, pnl: Math.round(pnl * 100) / 100, rMultiple: rVal !== null ? Number(rVal.toFixed(2)) : null };
    }
    if (!worstTrade || pnl < worstTrade.pnl) {
      worstTrade = { pair, pnl: Math.round(pnl * 100) / 100, rMultiple: rVal !== null ? Number(rVal.toFixed(2)) : null };
    }
  }

  return {
    ...bounds,
    closedCount: weekTrades.length,
    wins,
    losses,
    breakevens,
    netPnl: Math.round(netPnl * 100) / 100,
    avgR: rCount > 0 ? Math.round((rSum / rCount) * 100) / 100 : null,
    rSampleCount: rCount,
    bestTrade: bestTrade && bestTrade.pnl > 0 ? bestTrade : null,
    worstTrade: worstTrade && worstTrade.pnl < 0 ? worstTrade : null,
    avgDisciplinePct: discCount > 0 ? Math.round(discSum / discCount) : null,
    disciplineSampleCount: discCount,
  };
}

export function computeGoalsProgress(
  trades: ReadonlyArray<Record<string, unknown>>,
  rawGoals: unknown,
  referenceDate: Date = new Date()
): GoalsProgressSummary {
  const goals = normalizeUserGoals(rawGoals);
  const todayKey = toLocalDateKey(referenceDate);
  const monthKey = todayKey.slice(0, 7);
  const monthLabel = `${TR_MONTH_SHORT[referenceDate.getMonth()]} ${referenceDate.getFullYear()}`;

  let monthlyNetPnl = 0;
  let todayTradeCount = 0;
  let monthDiscSum = 0;
  let monthDiscCount = 0;
  let allDiscSum = 0;
  let allDiscCount = 0;

  for (const t of trades || []) {
    if (!t || typeof t !== 'object') continue;
    const dKey = String(t.datetime || '').slice(0, 10);
    if (dKey === todayKey) {
      todayTradeCount++;
    }
    if (t.result === 'Open' || t.status === 'OPEN') continue;
    const pnl = getNormalizedSignedPnl(t);
    if (dKey.slice(0, 7) === monthKey) {
      monthlyNetPnl += pnl;
    }
    if (t.disciplineScore !== null && t.disciplineScore !== undefined && t.disciplineScore !== '' && Number.isFinite(Number(t.disciplineScore))) {
      const ds = Number(t.disciplineScore);
      allDiscSum += ds;
      allDiscCount++;
      if (dKey.slice(0, 7) === monthKey) {
        monthDiscSum += ds;
        monthDiscCount++;
      }
    }
  }

  monthlyNetPnl = Math.round(monthlyNetPnl * 100) / 100;
  const monthlyProgressPct =
    goals.monthlyPnlTarget !== null && goals.monthlyPnlTarget > 0
      ? Math.max(0, Math.min(100, Math.round((monthlyNetPnl / goals.monthlyPnlTarget) * 100)))
      : null;

  const avgDisciplinePct =
    monthDiscCount > 0
      ? Math.round(monthDiscSum / monthDiscCount)
      : allDiscCount > 0
      ? Math.round(allDiscSum / allDiscCount)
      : null;

  return {
    monthKey,
    monthLabel,
    todayKey,
    monthlyNetPnl,
    monthlyTarget: goals.monthlyPnlTarget,
    monthlyProgressPct,
    todayTradeCount,
    dailyMaxTrades: goals.dailyMaxTrades,
    dailyExceeded: goals.dailyMaxTrades !== null && todayTradeCount > goals.dailyMaxTrades,
    avgDisciplinePct,
    disciplineTargetPct: goals.disciplineTargetPct,
    disciplineMet:
      goals.disciplineTargetPct !== null &&
      avgDisciplinePct !== null &&
      avgDisciplinePct >= goals.disciplineTargetPct,
  };
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function renderOverviewWeeklyAndGoals(host: {
  trades: ReadonlyArray<Record<string, unknown>>;
  goals: unknown;
  currency: string;
  isDemoMode: boolean;
  resolveRFn?: (t: Record<string, unknown>) => number | null;
  onSaveGoals: (nextGoals: UserGoalsConfig) => void;
  onSwitchToJournal?: () => void;
  mountWeeklyAi?: (slot: HTMLElement, digest: WeeklyDigestSummary) => void;
}): void {
  const secOverview = document.getElementById('sec-overview');
  if (!secOverview) return;

  let grid = document.getElementById('pjOverviewWidgetsGrid');
  if (!grid) {
    grid = makeEl('div', 'pj-overview-widgets-grid');
    grid.id = 'pjOverviewWidgetsGrid';
    const flowHost = document.getElementById('pjOverviewFlow');
    (flowHost || secOverview).appendChild(grid);
  }

  const digest = computeWeeklyDigest(host.trades, { resolveRFn: host.resolveRFn });
  const goals = normalizeUserGoals(host.goals);
  const progress = computeGoalsProgress(host.trades, goals);
  const cur = host.currency || '$';

  // Preserve open inline edit state across background re-renders
  const existingEditOpen = grid.dataset.goalsEditing === '1';

  grid.replaceChildren();

  // 1. "Bu Haftanın Özeti" Card
  const weeklyCard = makeEl('article', 'glass-surface chart-container-card pj-overview-widget');
  weeklyCard.id = 'pjWeeklyDigestCard';

  const wHead = makeEl('div', 'pj-widget-head');
  const wTitleWrap = makeEl('div');
  const wTitle = makeEl('h3', 'chart-title', 'Bu Haftanın Özeti');
  wTitle.style.marginBottom = '2px';
  const wRange = makeEl('span', 'pj-widget-sub', `${digest.weekRangeLabel} (Pzt – Paz)`);
  wTitleWrap.append(wTitle, wRange);

  const wCountTag = makeEl(
    'span',
    'pj-widget-tag pj-tabular',
    digest.closedCount > 0 ? `${digest.closedCount} Kapalı İşlem` : 'Kapalı İşlem Yok'
  );
  wHead.append(wTitleWrap, wCountTag);
  weeklyCard.appendChild(wHead);

  if (digest.closedCount === 0) {
    const emptyBox = makeEl('div', 'pj-widget-empty');
    const emptyTitle = makeEl('strong', undefined, 'Bu hafta henüz kapalı işlem yok');
    const emptyDesc = makeEl(
      'p',
      undefined,
      `${digest.weekRangeLabel} haftası için İşlem Günlüğü'ne işlem eklediğinde haftalık net P/L, ortalama R ve kural uyumu burada görünür.`
    );
    emptyBox.append(emptyTitle, emptyDesc);
    if (host.onSwitchToJournal) {
      const goBtn = makeEl('button', 'pj-onb-action', 'İşlem Günlüğüne Git');
      goBtn.type = 'button';
      goBtn.addEventListener('click', host.onSwitchToJournal);
      emptyBox.appendChild(goBtn);
    }
    weeklyCard.appendChild(emptyBox);
  } else {
    const kpiGrid = makeEl('div', 'pj-weekly-kpis');

    const addCell = (label: string, value: string, toneClass = '') => {
      const box = makeEl('div', 'pj-weekly-kpi-box');
      box.append(
        makeEl('span', 'pj-weekly-kpi-k', label),
        makeEl('span', `pj-weekly-kpi-v pj-tabular ${toneClass}`.trim(), value)
      );
      kpiGrid.appendChild(box);
    };

    addCell(
      'Haftalık Net P/L',
      formatGoalMoney(digest.netPnl, cur),
      digest.netPnl >= 0 ? 'is-green' : 'is-danger'
    );
    addCell(
      'Kazanma / Kayıp / BE',
      `${digest.wins}W · ${digest.losses}L · ${digest.breakevens}BE`
    );
    addCell(
      'Ortalama R',
      digest.avgR !== null ? `${digest.avgR > 0 ? '+' : ''}${digest.avgR.toFixed(2)} R` : '—',
      digest.avgR !== null ? (digest.avgR >= 0 ? 'is-cyan' : 'is-danger') : ''
    );
    addCell(
      'Kural Uyumu',
      digest.avgDisciplinePct !== null ? `%${digest.avgDisciplinePct}` : 'Veri yok',
      digest.avgDisciplinePct !== null ? (digest.avgDisciplinePct >= 80 ? 'is-green' : 'is-warn') : ''
    );

    weeklyCard.appendChild(kpiGrid);

    const extremesRow = makeEl('div', 'pj-weekly-extremes');
    const bestEl = makeEl('div', 'pj-weekly-extreme-item');
    bestEl.append(
      makeEl('span', 'pj-weekly-kpi-k', 'Haftanın En İyisi'),
      makeEl(
        'strong',
        'pj-tabular is-green',
        digest.bestTrade
          ? `${digest.bestTrade.pair} · ${formatGoalMoney(digest.bestTrade.pnl, cur)}${digest.bestTrade.rMultiple !== null ? ` (${digest.bestTrade.rMultiple > 0 ? '+' : ''}${digest.bestTrade.rMultiple}R)` : ''}`
          : 'Henüz kârlı işlem yok'
      )
    );
    const worstEl = makeEl('div', 'pj-weekly-extreme-item');
    worstEl.append(
      makeEl('span', 'pj-weekly-kpi-k', 'Haftanın En Risklisi'),
      makeEl(
        'strong',
        'pj-tabular is-danger',
        digest.worstTrade
          ? `${digest.worstTrade.pair} · ${formatGoalMoney(digest.worstTrade.pnl, cur)}${digest.worstTrade.rMultiple !== null ? ` (${digest.worstTrade.rMultiple}R)` : ''}`
          : 'Bu hafta zarar yok'
      )
    );
    extremesRow.append(bestEl, worstEl);
    weeklyCard.appendChild(extremesRow);
  }

  if (host.mountWeeklyAi) {
    const weeklyAiSlot = makeEl('div');
    weeklyAiSlot.id = 'pjWeeklyAiSlot';
    weeklyCard.appendChild(weeklyAiSlot);
    host.mountWeeklyAi(weeklyAiSlot, digest);
  }

  // 2. "Hedefler" Card
  const goalsCard = makeEl('article', 'glass-surface chart-container-card pj-overview-widget');
  goalsCard.id = 'pjGoalsCard';

  const gHead = makeEl('div', 'pj-widget-head');
  const gTitleWrap = makeEl('div');
  const gTitle = makeEl('h3', 'chart-title', 'Hedefler');
  gTitle.style.marginBottom = '2px';
  const gSub = makeEl('span', 'pj-widget-sub', `${progress.monthLabel} · Günlük & Aylık Disiplin Sınırları`);
  gTitleWrap.append(gTitle, gSub);

  const editBtn = makeEl('button', 'global-filter-reset-btn', existingEditOpen ? 'Vazgeç' : 'Hedefleri Düzenle');
  editBtn.type = 'button';
  editBtn.id = 'pjGoalsEditToggleBtn';
  editBtn.style.cssText = 'padding:5px 11px;font-size:0.76rem;';
  gHead.append(gTitleWrap, editBtn);
  goalsCard.appendChild(gHead);

  const viewWrap = makeEl('div', 'pj-goals-list');
  viewWrap.hidden = existingEditOpen;

  const hasAnyGoal =
    goals.monthlyPnlTarget !== null ||
    goals.dailyMaxTrades !== null ||
    goals.disciplineTargetPct !== null;

  if (!hasAnyGoal) {
    const emptyG = makeEl('div', 'pj-widget-empty');
    emptyG.append(
      makeEl('strong', undefined, 'Henüz kişisel hedef tanımlanmadı'),
      makeEl(
        'p',
        undefined,
        'Aylık P/L hedefi, günlük maksimum işlem sayısı ve minimum disiplin skoru ekleyerek ilerlemeni buradan takip edebilirsin.'
      )
    );
    const setNowBtn = makeEl('button', 'pj-onb-action', 'Hedef Belirle');
    setNowBtn.type = 'button';
    setNowBtn.addEventListener('click', () => {
      if (!grid) return;
      grid.dataset.goalsEditing = '1';
      viewWrap.hidden = true;
      formEl.hidden = false;
      editBtn.textContent = 'Vazgeç';
      inpMonthly.focus();
    });
    emptyG.appendChild(setNowBtn);
    viewWrap.appendChild(emptyG);
  } else {
    // Goal row builder
    const addGoalRow = (
      title: string,
      statusText: string,
      pct: number,
      barTone: 'green' | 'cyan' | 'warn' | 'danger'
    ) => {
      const row = makeEl('div', 'pj-goal-item');
      const top = makeEl('div', 'pj-goal-top');
      top.append(
        makeEl('span', 'pj-goal-label', title),
        makeEl('span', `pj-goal-val pj-tabular is-${barTone}`, statusText)
      );
      const track = makeEl('div', 'pj-goal-track');
      const fill = makeEl('div', `pj-goal-fill is-${barTone}`);
      fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      track.appendChild(fill);
      row.append(top, track);
      viewWrap.appendChild(row);
    };

    if (goals.monthlyPnlTarget !== null) {
      const pct = progress.monthlyProgressPct ?? 0;
      const tone = progress.monthlyNetPnl >= goals.monthlyPnlTarget ? 'green' : progress.monthlyNetPnl >= 0 ? 'cyan' : 'danger';
      addGoalRow(
        'Aylık Net P/L Hedefi',
        `${formatGoalMoney(progress.monthlyNetPnl, cur)} / ${cur}${goals.monthlyPnlTarget.toLocaleString('en-US')} (%${pct})`,
        pct,
        tone
      );
    }
    if (goals.dailyMaxTrades !== null) {
      const ratioPct = Math.min(100, Math.round((progress.todayTradeCount / goals.dailyMaxTrades) * 100));
      const tone = progress.dailyExceeded ? 'danger' : progress.todayTradeCount === goals.dailyMaxTrades ? 'warn' : 'green';
      const label = progress.dailyExceeded
        ? `Bugün ${progress.todayTradeCount} / ${goals.dailyMaxTrades} (Limit Aşıldı)`
        : `Bugün ${progress.todayTradeCount} / ${goals.dailyMaxTrades} işlem`;
      addGoalRow('Günlük Maks. İşlem Sınırı', label, ratioPct, tone);
    }
    if (goals.disciplineTargetPct !== null) {
      const curDisc = progress.avgDisciplinePct ?? 0;
      const tone =
        progress.avgDisciplinePct === null
          ? 'warn'
          : curDisc >= goals.disciplineTargetPct
          ? 'green'
          : 'warn';
      addGoalRow(
        'Disiplin Skoru Hedefi',
        progress.avgDisciplinePct !== null
          ? `%${curDisc} / %${goals.disciplineTargetPct}`
          : `Veri yok (Hedef %${goals.disciplineTargetPct})`,
        curDisc,
        tone
      );
    }
  }
  goalsCard.appendChild(viewWrap);

  // Inline Goal Edit Form
  const formEl = makeEl('form', 'pj-goals-form');
  formEl.id = 'pjGoalsForm';
  formEl.hidden = !existingEditOpen;

  const makeInputRow = (
    id: string,
    label: string,
    placeholder: string,
    val: number | null,
    optsInput: { min: string; max?: string; step: string }
  ) => {
    const grp = makeEl('div', 'form-group');
    const lbl = makeEl('label', 'form-label', label);
    lbl.setAttribute('for', id);
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.id = id;
    inp.className = 'input-glass';
    inp.placeholder = placeholder;
    inp.min = optsInput.min;
    if (optsInput.max) inp.max = optsInput.max;
    inp.step = optsInput.step;
    inp.value = val !== null ? String(val) : '';
    grp.append(lbl, inp);
    return { grp, inp };
  };

  const { grp: gMonthly, inp: inpMonthly } = makeInputRow(
    'pjGoalMonthlyPnlInput',
    `Aylık Net P/L Hedefi (${cur})`,
    'Örn: 3000',
    goals.monthlyPnlTarget,
    { min: '0', step: 'any' }
  );
  const { grp: gDaily, inp: inpDaily } = makeInputRow(
    'pjGoalDailyTradesInput',
    'Günlük Maks. İşlem Sayısı',
    'Örn: 3',
    goals.dailyMaxTrades,
    { min: '1', max: '50', step: '1' }
  );
  const { grp: gDisc, inp: inpDisc } = makeInputRow(
    'pjGoalDisciplineInput',
    'Min. Disiplin Skoru (%)',
    'Örn: 80',
    goals.disciplineTargetPct,
    { min: '1', max: '100', step: '1' }
  );

  const formActions = makeEl('div', 'pj-goals-form-actions');
  const saveGoalBtn = makeEl('button', 'btn-primary', 'Hedefleri Kaydet');
  saveGoalBtn.type = 'submit';
  saveGoalBtn.id = 'pjGoalsSaveBtn';
  saveGoalBtn.style.cssText = 'padding:8px 14px;font-size:0.8rem;';

  const noteEl = makeEl(
    'span',
    'pj-widget-sub',
    host.isDemoMode ? 'Demo modunda değişiklikler bellekte tutulur, tarayıcıya kaydedilmez.' : 'Boş bırakılan alanlar takip dışı kalır.'
  );
  formActions.append(saveGoalBtn, noteEl);
  formEl.append(gMonthly, gDaily, gDisc, formActions);

  editBtn.addEventListener('click', () => {
    if (!grid) return;
    const isNowEdit = formEl.hidden;
    grid.dataset.goalsEditing = isNowEdit ? '1' : '0';
    formEl.hidden = !isNowEdit;
    viewWrap.hidden = isNowEdit;
    editBtn.textContent = isNowEdit ? 'Vazgeç' : 'Hedefleri Düzenle';
    if (isNowEdit) inpMonthly.focus();
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!grid) return;
    grid.dataset.goalsEditing = '0';
    const nextGoals = normalizeUserGoals({
      monthlyPnlTarget: inpMonthly.value.trim() || null,
      dailyMaxTrades: inpDaily.value.trim() || null,
      disciplineTargetPct: inpDisc.value.trim() || null,
    });
    host.onSaveGoals(nextGoals);
  });

  goalsCard.appendChild(formEl);
  grid.append(weeklyCard, goalsCard);
}
