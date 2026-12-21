import {
  BEHAVIOR_EMOTION_TAGS,
  computeDisciplineScoreFromChecklist,
  extractStrategyChecklistRules,
  normalizeTradeTags,
} from '../analytics-pro.ts';
import { normalizeDailyPlan, type DailyPlanRecord } from '../journal-extras.ts';
import { buildDayContextPayload, mountInsightBox } from './ai-insights.ts';
import { buildProgressRingSvg, buildStrategySchematicSvg, PJ_PALETTE } from './visual-kit.ts';

interface PjAppBridgeApi {
  getAllTrades?: () => any[];
  openTradeDetail?: (id: string) => void;
  getCoachEnabled?: () => boolean;
  enableCoachOptIn?: () => void;
  getDailyInsightInput?: (dateKey: string) => {
    plan?: Record<string, unknown> | null;
    allTrades: any[];
    propAccount?: { name?: string; type?: string } | null;
    propEval?: any;
    goals?: Record<string, unknown> | null;
    resolveRFn?: (t: Record<string, unknown>) => number | null;
  };
  appendToPlanNotes?: (excerpt: string) => { ok: boolean; message?: string };
  appendToDailyLesson?: (excerpt: string) => { ok: boolean; message?: string };
}

export interface StrategyPlaybookSummary {
  rulesCount: number;
  scoredTradesCount: number;
  avgDisciplineScore: number | null;
  mostViolatedRule: string | null;
  mostViolatedCount: number;
  exampleTradeIds: string[];
}

export function computeStrategyPlaybookSummary(
  strategy: {
    id?: string;
    name?: string;
    entryRules?: string;
    riskRules?: string;
    managementRules?: string;
    exitRules?: string;
    exampleTradeIds?: string[];
  } | null | undefined,
  trades: any[]
): StrategyPlaybookSummary {
  if (!strategy) {
    return {
      rulesCount: 0,
      scoredTradesCount: 0,
      avgDisciplineScore: null,
      mostViolatedRule: null,
      mostViolatedCount: 0,
      exampleTradeIds: [],
    };
  }

  const rules = extractStrategyChecklistRules(strategy);
  const sName = String(strategy.name || '').trim().toLowerCase();
  const matching = (Array.isArray(trades) ? trades : []).filter(
    (t) =>
      t &&
      t.result !== 'Open' &&
      t.status !== 'OPEN' &&
      String(t.strategy || '').trim().toLowerCase() === sName
  );

  let scoreSum = 0;
  let scoredTradesCount = 0;
  const violationCounts = new Map<string, number>();

  for (const t of matching) {
    const score =
      t.disciplineScore !== null && t.disciplineScore !== undefined && Number.isFinite(Number(t.disciplineScore))
        ? Number(t.disciplineScore)
        : computeDisciplineScoreFromChecklist(t.ruleChecklist);
    if (score !== null) {
      scoreSum += score;
      scoredTradesCount += 1;
    }
    if (Array.isArray(t.ruleChecklist)) {
      for (const item of t.ruleChecklist) {
        if (item && !item.checked && item.text) {
          const txt = String(item.text).trim();
          violationCounts.set(txt, (violationCounts.get(txt) || 0) + 1);
        }
      }
    }
  }

  let mostViolatedRule: string | null = null;
  let mostViolatedCount = 0;
  for (const [ruleTxt, cnt] of violationCounts.entries()) {
    if (cnt > mostViolatedCount) {
      mostViolatedCount = cnt;
      mostViolatedRule = ruleTxt;
    }
  }

  const exampleTradeIds = Array.isArray(strategy.exampleTradeIds)
    ? Array.from(new Set(strategy.exampleTradeIds.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];

  return {
    rulesCount: rules.length,
    scoredTradesCount,
    avgDisciplineScore: scoredTradesCount > 0 ? Math.round(scoreSum / scoredTradesCount) : null,
    mostViolatedRule,
    mostViolatedCount,
    exampleTradeIds,
  };
}

let activeWorkflowTab: 'start' | 'review' = 'start';
let currentExampleTradeIds: string[] = [];

export function getSelectedStrategyExampleIds(): string[] {
  return [...currentExampleTradeIds];
}

export function setSelectedStrategyExampleIds(ids: unknown): void {
  currentExampleTradeIds = Array.isArray(ids)
    ? Array.from(new Set(ids.map((x) => String(x || '').trim()).filter(Boolean)))
    : [];
  renderStrategyExamplePickerList();
}

function getAllCandidateTrades(): any[] {
  const api = (window as unknown as {
    __pjAppBridge?: { getAllTrades?: () => any[]; openTradeDetail?: (id: string) => void };
  }).__pjAppBridge;
  return api?.getAllTrades ? api.getAllTrades() : [];
}

function renderStrategyExamplePickerList(): void {
  const wrap = document.getElementById('stratExampleTradesPicker');
  if (!wrap) return;
  const trades = getAllCandidateTrades().filter((t) => t && t.id).slice(0, 30);

  wrap.replaceChildren();
  if (trades.length === 0) {
    const empty = document.createElement('span');
    empty.style.fontSize = '0.75rem';
    empty.style.color = 'var(--text-muted)';
    empty.textContent = 'Henüz A+ örnek olarak bağlanacak işlem bulunmuyor.';
    wrap.appendChild(empty);
    return;
  }

  trades.forEach((t) => {
    const id = String(t.id);
    const active = currentExampleTradeIds.includes(id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pj-example-chip';
    btn.style.borderColor = active ? 'var(--color-neon-green)' : 'var(--glass-border)';
    btn.style.background = active ? PJ_PALETTE.positiveSoft : 'var(--glass-inset)';
    const pair = String(t.pair || '—').toUpperCase();
    const res = String(t.result || '');
    btn.textContent = `${active ? '✓ ' : ''}${pair} (${res})`;
    btn.addEventListener('click', () => {
      if (currentExampleTradeIds.includes(id)) {
        currentExampleTradeIds = currentExampleTradeIds.filter((x) => x !== id);
      } else {
        currentExampleTradeIds = [...currentExampleTradeIds, id].slice(0, 8);
      }
      renderStrategyExamplePickerList();
    });
    wrap.appendChild(btn);
  });
}

export function injectPlaybookFormFields(): void {
  const form = document.getElementById('strategyForm');
  const exitTextarea = document.getElementById('strat-exit');
  if (!form || !exitTextarea) return;

  if (!document.getElementById('strat-risk')) {
    const exitGroup = exitTextarea.closest('.form-group');
    if (exitGroup && exitGroup.parentElement === form) {
      const riskGroup = document.createElement('div');
      riskGroup.className = 'form-group';
      const riskLbl = document.createElement('label');
      riskLbl.className = 'form-label';
      riskLbl.setAttribute('for', 'strat-risk');
      riskLbl.textContent = 'Risk Kuralları';
      const riskTa = document.createElement('textarea');
      riskTa.id = 'strat-risk';
      riskTa.className = 'input-glass';
      riskTa.placeholder = 'Her satıra 1 risk kuralı: Maks %0.5 risk, haber öncesi stop vb.';
      riskGroup.append(riskLbl, riskTa);

      const mgmtGroup = document.createElement('div');
      mgmtGroup.className = 'form-group';
      const mgmtLbl = document.createElement('label');
      mgmtLbl.className = 'form-label';
      mgmtLbl.setAttribute('for', 'strat-mgmt');
      mgmtLbl.textContent = 'Pozisyon Yönetimi Kuralları';
      const mgmtTa = document.createElement('textarea');
      mgmtTa.id = 'strat-mgmt';
      mgmtTa.className = 'input-glass';
      mgmtTa.placeholder = '1R sonrası BE taşıma, partials alma, trail kuralı...';
      mgmtGroup.append(mgmtLbl, mgmtTa);

      form.insertBefore(riskGroup, exitGroup);
      form.insertBefore(mgmtGroup, exitGroup);

      const exGroup = document.createElement('div');
      exGroup.className = 'form-group';
      const exLbl = document.createElement('label');
      exLbl.className = 'form-label';
      exLbl.textContent = 'A+ Örnek İşlemler (Günlük / Galeri)';
      const exWrap = document.createElement('div');
      exWrap.id = 'stratExampleTradesPicker';
      exWrap.className = 'pj-example-chips';
      exGroup.append(exLbl, exWrap);
      exitGroup.after(exGroup);
    }
  }
}

export function decorateStrategyCards(strategies: any[], allTrades: any[], mainTrades?: any[]): void {
  const grid = document.getElementById('strategyCardsGrid');
  if (!grid) return;
  const cards = grid.querySelectorAll('.strategy-card');
  cards.forEach((card, idx) => {
    const s = strategies[idx];
    if (!s) return;
    if (card.querySelector('.pj-playbook-extra-row')) return;

    const summary = computeStrategyPlaybookSummary(s, allTrades);
    const sName = String(s.name || '').trim().toLowerCase();
    const rateSource = Array.isArray(mainTrades) && mainTrades.length > 0 ? mainTrades : allTrades;
    const closedMatching = (Array.isArray(rateSource) ? rateSource : []).filter(
      (t) =>
        t &&
        t.result !== 'Open' &&
        t.status !== 'OPEN' &&
        String(t.strategy || '').trim().toLowerCase() === sName
    );
    const wins = closedMatching.filter((t) => t.result === 'Win').length;
    const losses = closedMatching.filter((t) => t.result === 'Loss').length;
    const decidable = wins + losses;
    const winRatePct = decidable > 0 ? Math.round((wins / decidable) * 100) : 0;

    // Visual strip: setup archetype schematic + discipline/win-rate progress ring
    const visualStrip = document.createElement('div');
    visualStrip.className = 'pj-strat-visual-strip';

    const schemWrap = document.createElement('div');
    schemWrap.className = 'pj-strat-schematic-box';
    schemWrap.innerHTML = buildStrategySchematicSvg(`${s.name || ''} ${s.entryRules || ''} ${s.desc || ''}`);

    const ringWrap = document.createElement('div');
    ringWrap.className = 'pj-strat-ring-box';
    const ringPct = summary.avgDisciplineScore !== null ? summary.avgDisciplineScore : winRatePct;
    const ringSub = summary.avgDisciplineScore !== null ? 'Disiplin' : 'Win %';
    const ringColor = ringPct >= 60 ? PJ_PALETTE.positive : ringPct >= 40 ? PJ_PALETTE.violetPrimary : PJ_PALETTE.warning;
    ringWrap.innerHTML = buildProgressRingSvg(ringPct, {
      size: 52,
      strokeWidth: 5,
      color: ringColor,
      sublabel: ringSub,
    });

    visualStrip.append(schemWrap, ringWrap);
    const headerEl = card.querySelector('.strategy-header');
    if (headerEl && headerEl.nextSibling) {
      card.insertBefore(visualStrip, headerEl.nextSibling);
    } else {
      card.prepend(visualStrip);
    }

    const row = document.createElement('div');
    row.className = 'pj-playbook-extra-row';

    const left = document.createElement('span');
    left.textContent =
      summary.avgDisciplineScore !== null
        ? `Playbook Disiplin: %${summary.avgDisciplineScore} (${summary.rulesCount} kural)`
        : `Playbook Kuralları: ${summary.rulesCount} madde`;

    const right = document.createElement('span');
    right.style.color = summary.mostViolatedRule ? 'var(--color-danger)' : 'var(--text-muted)';
    right.textContent = summary.mostViolatedRule
      ? `En sık ihlal: ${summary.mostViolatedRule} (${summary.mostViolatedCount}x)`
      : summary.exampleTradeIds.length > 0
      ? `${summary.exampleTradeIds.length} A+ örnek`
      : 'İhlal kaydı yok';

    row.append(left, right);
    card.appendChild(row);

    // Clickable A+ example trades on card (up to 3)
    const matchedExamples = summary.exampleTradeIds
      .map((tid) => allTrades.find((x) => x && x.id === tid))
      .filter(Boolean)
      .slice(0, 3);
    if (matchedExamples.length > 0) {
      const exRow = document.createElement('div');
      exRow.className = 'pj-example-chips pj-strat-card-examples';
      matchedExamples.forEach((tr) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'pj-example-chip';
        chip.textContent = `A+ ${String(tr.pair || '—').toUpperCase()} (${tr.result || ''})`;
        chip.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const openFn = (window as unknown as { openTradeDetail?: (id: string) => void }).openTradeDetail;
          if (typeof openFn === 'function') openFn(String(tr.id));
        });
        exRow.appendChild(chip);
      });
      card.appendChild(exRow);
    }

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'pj-onb-action';
    viewBtn.textContent = 'Playbook & Örnekleri Gör';
    viewBtn.addEventListener('click', () => {
      const fn = (window as unknown as { viewStrategyDetailsModal?: (n: string) => void }).viewStrategyDetailsModal;
      if (typeof fn === 'function') fn(s.name);
    });

    card.appendChild(viewBtn);
  });
}

export function decorateStrategyDetailModal(strategy: any, allTrades: any[]): void {
  const body = document.getElementById('strategyDetailViewBody');
  if (!body || !strategy) return;
  if (body.querySelector('.pj-strat-detail-ext')) return;

  const summary = computeStrategyPlaybookSummary(strategy, allTrades);
  const ext = document.createElement('div');
  ext.className = 'pj-strat-detail-ext';
  ext.style.display = 'flex';
  ext.style.flexDirection = 'column';
  ext.style.gap = '12px';

  if (strategy.riskRules || strategy.managementRules) {
    const two = document.createElement('div');
    two.className = 'strat-detail-rules-grid';
    [
      { label: 'Risk Kuralları', val: strategy.riskRules },
      { label: 'Yönetim Kuralları', val: strategy.managementRules },
    ].forEach((b) => {
      const col = document.createElement('div');
      const sp = document.createElement('span');
      sp.style.fontSize = '0.72rem';
      sp.style.fontWeight = '700';
      sp.style.color = 'var(--color-neon-cyan)';
      sp.style.textTransform = 'uppercase';
      sp.textContent = b.label;
      const box = document.createElement('div');
      box.style.padding = '12px 14px';
      box.style.background = 'var(--glass-inset)';
      box.style.borderRadius = 'var(--radius-sm)';
      box.style.fontSize = '0.84rem';
      box.style.lineHeight = '1.5';
      box.style.marginTop = '4px';
      box.style.border = '1px solid var(--glass-border-subtle)';
      box.textContent = b.val || 'Belirtilmemiş.';
      col.append(sp, box);
      two.appendChild(col);
    });
    ext.appendChild(two);
  }

  const statRow = document.createElement('div');
  statRow.className = 'pj-playbook-extra-row';
  const s1 = document.createElement('span');
  s1.textContent =
    summary.avgDisciplineScore !== null
      ? `Ortalama Playbook Uyumu: %${summary.avgDisciplineScore} (${summary.scoredTradesCount} işlem)`
      : 'Henüz checklist puanlı işlem yok';
  const s2 = document.createElement('span');
  s2.textContent = summary.mostViolatedRule
    ? `En Sık İhlal Edilen Kural: ${summary.mostViolatedRule}`
    : 'İhlal tespit edilmedi';
  statRow.append(s1, s2);
  ext.appendChild(statRow);

  if (summary.exampleTradeIds.length > 0) {
    const exBox = document.createElement('div');
    const lbl = document.createElement('span');
    lbl.style.fontSize = '0.72rem';
    lbl.style.fontWeight = '700';
    lbl.style.color = 'var(--text-muted)';
    lbl.style.textTransform = 'uppercase';
    lbl.textContent = 'A+ Örnek İşlemler';
    const chips = document.createElement('div');
    chips.className = 'pj-example-chips';

    summary.exampleTradeIds.forEach((tid) => {
      const tr = allTrades.find((x) => x && x.id === tid);
      if (!tr) return;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pj-example-chip';
      chip.textContent = `${String(tr.pair || '—').toUpperCase()} · ${tr.result || ''} (${tr.pnl ?? 0})`;
      chip.addEventListener('click', () => {
        document.getElementById('strategyDetailViewModalBackdrop')?.classList.remove('active');
        const openFn = (window as unknown as { openTradeDetail?: (id: string) => void }).openTradeDetail;
        if (typeof openFn === 'function') openFn(tid);
      });
      chips.appendChild(chip);
    });
    exBox.append(lbl, chips);
    ext.appendChild(exBox);
  }

  body.insertBefore(ext, body.lastElementChild);
}

let activeReviewEmotions: string[] = [];

export function initDailyWorkflowEnhancements(): void {
  const dailyBody = document.getElementById('dailyPlanBody');
  if (!dailyBody || document.getElementById('pjWorkflowTabs')) return;

  const tabs = document.createElement('div');
  tabs.id = 'pjWorkflowTabs';
  tabs.className = 'pj-workflow-tabs';
  tabs.setAttribute('role', 'tablist');

  const btnStart = document.createElement('button');
  btnStart.type = 'button';
  btnStart.className = 'pj-workflow-tab active';
  btnStart.textContent = 'Günü Başlat (Seans Öncesi)';

  const btnReview = document.createElement('button');
  btnReview.type = 'button';
  btnReview.className = 'pj-workflow-tab';
  btnReview.textContent = 'Gün Sonu İncelemesi';

  tabs.append(btnStart, btnReview);

  // Start Day extra panel
  const startExtras = document.createElement('div');
  startExtras.id = 'pjWorkflowStartExtras';
  startExtras.style.marginTop = '10px';
  startExtras.innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label" for="pjDailyMaxRiskPct">Günlük Maks. Risk (%)</label>
        <input type="number" step="0.1" min="0.1" max="50" id="pjDailyMaxRiskPct" class="input-glass" placeholder="Örn: 2.0">
      </div>
      <div class="form-group">
        <label class="form-label" for="pjDailyMoodPre">Seans Öncesi Hazırlık (1–5)</label>
        <select id="pjDailyMoodPre" class="input-glass">
          <option value="">Seçiniz</option>
          <option value="5">5 - Zirve Odak & Sakin</option>
          <option value="4">4 - Hazır & Planlı</option>
          <option value="3">3 - Normal</option>
          <option value="2">2 - Yorgun / Dikkat Dağınık</option>
          <option value="1">1 - Stresli (Düşük Risk)</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="pjDailyFocusRules">Bugünün 3 Odak Kuralı (satır satır)</label>
        <input type="text" id="pjDailyFocusRules" class="input-glass" placeholder="Kural 1; Kural 2; Kural 3">
      </div>
    </div>
    <div id="pjPlanAiSlot" style="margin-top:10px;"></div>
  `;

  // End of Day Review panel
  const reviewPanel = document.createElement('div');
  reviewPanel.id = 'pjWorkflowReviewPanel';
  reviewPanel.style.display = 'none';
  reviewPanel.style.marginTop = '10px';
  reviewPanel.innerHTML = `
    <div class="form-group" style="margin-bottom:10px;">
      <label class="form-label" for="pjReviewActualVsPlan">Plan vs Gerçekleşen Seans Özeti</label>
      <textarea id="pjReviewActualVsPlan" class="input-glass" rows="2" placeholder="Belirlenen seviyelere ve plana sadık kalındı mı?"></textarea>
    </div>
    <div class="form-group" style="margin-bottom:10px;">
      <label class="form-label">Gün Sonu Duygu &amp; Davranış Etiketleri</label>
      <div class="pj-example-chips" id="pjReviewEmotionChips"></div>
    </div>
    <div class="form-row two-col">
      <div class="form-group">
        <label class="form-label" for="pjReviewLesson">Günün Tek Dersi</label>
        <input type="text" id="pjReviewLesson" class="input-glass" placeholder="Örn: Açılış volatilitesinde ilk mumda atlama.">
      </div>
      <div class="form-group">
        <label class="form-label" for="pjReviewTomorrowGoal">Yarınki Tek Hedef</label>
        <input type="text" id="pjReviewTomorrowGoal" class="input-glass" placeholder="Örn: Sadece A+ setup bekle.">
      </div>
    </div>
    <div id="pjReviewAiSlot" style="margin-top:10px;"></div>
  `;

  const saveRow = document.getElementById('dailyPlanSaveBtn')?.parentElement;
  dailyBody.prepend(tabs);
  const firstFormRow = dailyBody.querySelector('.form-row');
  if (firstFormRow && firstFormRow.nextSibling) {
    dailyBody.insertBefore(startExtras, firstFormRow.nextSibling);
  }
  if (saveRow) {
    dailyBody.insertBefore(reviewPanel, saveRow);
  } else {
    dailyBody.appendChild(reviewPanel);
  }

  const syncTabs = () => {
    btnStart.classList.toggle('active', activeWorkflowTab === 'start');
    btnReview.classList.toggle('active', activeWorkflowTab === 'review');
    if (firstFormRow instanceof HTMLElement) firstFormRow.style.display = activeWorkflowTab === 'start' ? '' : 'none';
    const rulesWrap = document.getElementById('dailyPlanRulesWrap');
    if (rulesWrap) rulesWrap.style.display = activeWorkflowTab === 'start' ? '' : 'none';
    const notesGroup = document.getElementById('dailyPlanNotes')?.closest('.form-group') as HTMLElement | null;
    if (notesGroup) notesGroup.style.display = activeWorkflowTab === 'start' ? '' : 'none';
    startExtras.style.display = activeWorkflowTab === 'start' ? '' : 'none';
    reviewPanel.style.display = activeWorkflowTab === 'review' ? '' : 'none';
  };

  btnStart.addEventListener('click', () => {
    activeWorkflowTab = 'start';
    syncTabs();
  });
  btnReview.addEventListener('click', () => {
    activeWorkflowTab = 'review';
    syncTabs();
  });

  renderReviewEmotionChips();
  syncTabs();
}

function renderReviewEmotionChips(): void {
  const wrap = document.getElementById('pjReviewEmotionChips');
  if (!wrap) return;
  wrap.replaceChildren();
  BEHAVIOR_EMOTION_TAGS.forEach((tag) => {
    const active = activeReviewEmotions.includes(tag);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pj-example-chip';
    btn.style.borderColor = active ? 'var(--color-accent-purple)' : 'var(--glass-border)';
    btn.style.background = active ? 'rgba(139, 108, 246, 0.18)' : 'var(--glass-inset)';
    btn.textContent = `${active ? '✓ ' : ''}${tag}`;
    btn.addEventListener('click', () => {
      if (activeReviewEmotions.includes(tag)) {
        activeReviewEmotions = activeReviewEmotions.filter((x) => x !== tag);
      } else {
        activeReviewEmotions = normalizeTradeTags([...activeReviewEmotions, tag]);
      }
      renderReviewEmotionChips();
    });
    wrap.appendChild(btn);
  });
}

export function hydrateDailyWorkflowInputs(plan: DailyPlanRecord): void {
  initDailyWorkflowEnhancements();
  const maxRiskEl = document.getElementById('pjDailyMaxRiskPct') as HTMLInputElement | null;
  const moodEl = document.getElementById('pjDailyMoodPre') as HTMLSelectElement | null;
  const focusEl = document.getElementById('pjDailyFocusRules') as HTMLInputElement | null;
  const actualEl = document.getElementById('pjReviewActualVsPlan') as HTMLTextAreaElement | null;
  const lessonEl = document.getElementById('pjReviewLesson') as HTMLInputElement | null;
  const goalEl = document.getElementById('pjReviewTomorrowGoal') as HTMLInputElement | null;

  if (maxRiskEl) maxRiskEl.value = plan.dailyMaxRiskPct ? String(plan.dailyMaxRiskPct) : '';
  if (moodEl) moodEl.value = plan.moodPre ? String(plan.moodPre) : '';
  if (focusEl) focusEl.value = Array.isArray(plan.preSessionRules) ? plan.preSessionRules.join('; ') : '';
  if (actualEl) actualEl.value = plan.reviewActualVsPlan || '';
  if (lessonEl) lessonEl.value = plan.reviewLesson || '';
  if (goalEl) goalEl.value = plan.reviewTomorrowGoal || '';
  activeReviewEmotions = Array.isArray(plan.reviewEmotionTags) ? [...plan.reviewEmotionTags] : [];
  renderReviewEmotionChips();
  mountDailyPlanAiSlots(plan.dateKey);
}

function mountDailyPlanAiSlots(dateKey: string): void {
  const bridge = (window as unknown as { __pjAppBridge?: PjAppBridgeApi }).__pjAppBridge;
  if (!bridge || !bridge.getCoachEnabled || !bridge.enableCoachOptIn) return;

  const buildDailyReq = () => {
    const activeDate =
      (document.getElementById('dailyPlanDate') as HTMLInputElement | null)?.value || dateKey;
    const baseInput = bridge.getDailyInsightInput
      ? bridge.getDailyInsightInput(activeDate)
      : { allTrades: bridge.getAllTrades ? bridge.getAllTrades() : [] };
    const extras = collectDailyWorkflowExtras();
    const livePlan: Record<string, unknown> = {
      ...(baseInput.plan || {}),
      dateKey: activeDate,
      bias: (document.getElementById('dailyPlanBias') as HTMLSelectElement | null)?.value || 'Bullish',
      keyLevels: (document.getElementById('dailyPlanLevels') as HTMLInputElement | null)?.value || '',
      notes: (document.getElementById('dailyPlanNotes') as HTMLTextAreaElement | null)?.value || '',
      maxTrades: (document.getElementById('dailyPlanMaxTrades') as HTMLInputElement | null)?.value || null,
      ...extras,
    };
    return {
      scopeKey: activeDate,
      context: buildDayContextPayload({
        dateKey: activeDate,
        plan: livePlan,
        allTrades: baseInput.allTrades,
        propAccount: baseInput.propAccount,
        propEval: baseInput.propEval,
        goals: baseInput.goals,
        resolveRFn: baseInput.resolveRFn,
      }),
    };
  };

  const planSlot = document.getElementById('pjPlanAiSlot');
  if (planSlot) {
    mountInsightBox({
      container: planSlot,
      mode: 'plan',
      buttonLabel: 'AI ile Planı Güçlendir',
      actionLabel: 'Plana ekle',
      getCoachEnabled: bridge.getCoachEnabled,
      enableCoachOptIn: bridge.enableCoachOptIn,
      buildRequest: buildDailyReq,
      onApplyAction: (excerpt) => {
        if (bridge.appendToPlanNotes) {
          return bridge.appendToPlanNotes(excerpt);
        }
        const notesEl = document.getElementById('dailyPlanNotes') as HTMLTextAreaElement | null;
        if (!notesEl) return { ok: false, message: 'Plan not alanı bulunamadı.' };
        notesEl.value = notesEl.value.trim() ? `${notesEl.value.trim()}\n${excerpt}` : excerpt;
        return { ok: true, message: 'Plan notlarına eklendi.' };
      },
      autoShowCached: true,
    });
  }

  const reviewSlot = document.getElementById('pjReviewAiSlot');
  if (reviewSlot) {
    mountInsightBox({
      container: reviewSlot,
      mode: 'review',
      buttonLabel: 'AI ile Günü İncele',
      actionLabel: 'Derse ekle',
      getCoachEnabled: bridge.getCoachEnabled,
      enableCoachOptIn: bridge.enableCoachOptIn,
      buildRequest: buildDailyReq,
      onApplyAction: (excerpt) => {
        if (bridge.appendToDailyLesson) {
          return bridge.appendToDailyLesson(excerpt);
        }
        const lessonEl = document.getElementById('pjReviewLesson') as HTMLInputElement | null;
        if (!lessonEl) return { ok: false, message: 'Ders alanı bulunamadı.' };
        lessonEl.value = lessonEl.value.trim() ? `${lessonEl.value.trim()} | ${excerpt}` : excerpt;
        return { ok: true, message: 'Günün dersine eklendi.' };
      },
      autoShowCached: true,
    });
  }
}

export function collectDailyWorkflowExtras(): Partial<DailyPlanRecord> {
  const maxRiskRaw = (document.getElementById('pjDailyMaxRiskPct') as HTMLInputElement | null)?.value;
  const moodRaw = (document.getElementById('pjDailyMoodPre') as HTMLSelectElement | null)?.value;
  const focusRaw = (document.getElementById('pjDailyFocusRules') as HTMLInputElement | null)?.value || '';
  const actualRaw = (document.getElementById('pjReviewActualVsPlan') as HTMLTextAreaElement | null)?.value || '';
  const lessonRaw = (document.getElementById('pjReviewLesson') as HTMLInputElement | null)?.value || '';
  const goalRaw = (document.getElementById('pjReviewTomorrowGoal') as HTMLInputElement | null)?.value || '';

  return {
    dailyMaxRiskPct: maxRiskRaw ? Number(maxRiskRaw) : null,
    moodPre: moodRaw ? Number(moodRaw) : null,
    preSessionRules: focusRaw
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3),
    reviewActualVsPlan: actualRaw.trim(),
    reviewEmotionTags: [...activeReviewEmotions],
    reviewLesson: lessonRaw.trim(),
    reviewTomorrowGoal: goalRaw.trim(),
    reviewCompleted: Boolean(actualRaw.trim() || lessonRaw.trim() || goalRaw.trim() || activeReviewEmotions.length > 0),
  };
}

export function decorateCalendarDayMarkers(dailyPlans: Record<string, DailyPlanRecord>, year: number, month: number): void {
  const grid = document.getElementById('calendarDaysGrid');
  if (!grid || !dailyPlans) return;

  const cells = grid.querySelectorAll('.calendar-cell:not(.other-month)');
  cells.forEach((cell) => {
    const numEl = cell.querySelector('.cell-day-number');
    const dayNum = Number(numEl?.textContent || 0);
    if (!dayNum) return;
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const rawPlan = dailyPlans[dateKey];
    if (!rawPlan) return;
    const plan = normalizeDailyPlan(rawPlan, dateKey);
    if (cell.querySelector('.pj-cal-plan-markers')) return;

    const markers = document.createElement('div');
    markers.className = 'pj-cal-plan-markers';

    const planBadge = document.createElement('span');
    planBadge.className = 'pj-cal-marker';
    planBadge.textContent = 'Plan';
    markers.appendChild(planBadge);

    if (plan.reviewCompleted) {
      const revBadge = document.createElement('span');
      revBadge.className = 'pj-cal-marker is-reviewed';
      revBadge.textContent = 'İncelendi';
      markers.appendChild(revBadge);
    }

    cell.appendChild(markers);
  });
}
