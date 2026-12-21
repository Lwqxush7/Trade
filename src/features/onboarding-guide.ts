import { navigateToDemo } from '../app-router.ts';

export interface OnboardingStepItem {
  id: 'account' | 'strategy' | 'trade' | 'plan';
  number: number;
  title: string;
  desc: string;
  actionLabel: string;
  done: boolean;
}

export interface OnboardingStateInput {
  tradesCount: number;
  accounts: Array<{ id?: string; startingBalance?: number | null }>;
  strategies: Array<{ entryRules?: string; exitRules?: string; riskRules?: string; managementRules?: string }>;
  hasBalance: boolean;
  dailyPlansCount: number;
}

const DISMISS_STORAGE_KEY = 'pj_onboarding_dismissed_v1';

export function computeOnboardingSteps(input: OnboardingStateInput): OnboardingStepItem[] {
  const accounts = Array.isArray(input.accounts) ? input.accounts : [];
  const strategies = Array.isArray(input.strategies) ? input.strategies : [];

  const accountDone = Boolean(input.hasBalance) || accounts.length > 1;
  const strategyDone = strategies.some((s) =>
    Boolean(
      (s?.entryRules && s.entryRules.trim()) ||
      (s?.exitRules && s.exitRules.trim()) ||
      (s?.riskRules && s.riskRules.trim()) ||
      (s?.managementRules && s.managementRules.trim())
    )
  );
  const tradeDone = Number(input.tradesCount || 0) > 0;
  const planDone = Number(input.dailyPlansCount || 0) > 0;

  return [
    {
      id: 'account',
      number: 1,
      title: 'Hesap ve Risk Limitlerini Belirle',
      desc: 'Başlangıç bakiyeni ve varsa prop firm günlük/maksimum drawdown limitlerini ekle.',
      actionLabel: accountDone ? 'Ayarlara Bak' : 'Hesap Ekle',
      done: accountDone,
    },
    {
      id: 'strategy',
      number: 2,
      title: 'İlk Stratejini (Playbook) Tanımla',
      desc: 'Giriş, risk ve çıkış kurallarını yazarak her işlemde disiplin puanını ölç.',
      actionLabel: strategyDone ? 'Stratejileri Gör' : 'Strateji Oluştur',
      done: strategyDone,
    },
    {
      id: 'trade',
      number: 3,
      title: 'İlk İşlemini Ekle veya CSV Aktar',
      desc: 'Manuel işlem gir, grafik görselinden AI ile doldur ya da 11 broker formatından CSV aktar.',
      actionLabel: tradeDone ? 'Günlüğe Git' : 'İşlem Ekle / CSV',
      done: tradeDone,
    },
    {
      id: 'plan',
      number: 4,
      title: 'Günü Başlat Planını Oluştur',
      desc: 'Seans öncesi HTF bias, kilit seviyeler ve günlük maks. risk kuralını kaydet.',
      actionLabel: 'Planı Aç',
      done: planDone,
    },
  ];
}

function isOnboardingDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function setOnboardingDismissed(val: boolean): void {
  if ((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__) return;
  try {
    if (val) window.localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    else window.localStorage.removeItem(DISMISS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function runOnboardingAction(stepId: OnboardingStepItem['id']): void {
  const switchTab = (window as unknown as { switchTab?: (t: string) => void }).switchTab;
  if (stepId === 'account') {
    if (typeof switchTab === 'function') switchTab('settings');
    setTimeout(() => {
      document.getElementById('propAccountsSettingsCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  } else if (stepId === 'strategy') {
    if (typeof switchTab === 'function') switchTab('strategy');
  } else if (stepId === 'trade') {
    if (typeof switchTab === 'function') switchTab('journal');
    setTimeout(() => {
      document.getElementById('journalFormCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  } else if (stepId === 'plan') {
    if (typeof switchTab === 'function') switchTab('journal');
    setTimeout(() => {
      const card = document.getElementById('dailyPlanCard');
      const body = document.getElementById('dailyPlanBody');
      if (body && (body.style.display === 'none' || !body.style.display)) {
        document.getElementById('dailyPlanToggleBtn')?.click();
      }
      card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }
}

function ensureChartEmptyOverlay(
  canvasId: string,
  overlayId: string,
  title: string,
  desc: string,
  isEmpty: boolean
): void {
  const canvas = document.getElementById(canvasId);
  const wrapper = canvas?.parentElement;
  if (!canvas || !wrapper) return;

  wrapper.style.position = 'relative';
  let overlay = document.getElementById(overlayId);
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = overlayId;
    overlay.className = 'pj-empty-state';

    const tEl = document.createElement('div');
    tEl.className = 'pj-empty-title';
    tEl.textContent = title;

    const dEl = document.createElement('div');
    dEl.className = 'pj-empty-desc';
    dEl.textContent = desc;

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.gap = '8px';
    btnRow.style.flexWrap = 'wrap';
    btnRow.style.justifyContent = 'center';
    btnRow.style.marginTop = '4px';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'pj-onb-action';
    addBtn.textContent = 'İşlem Ekle';
    addBtn.addEventListener('click', () => {
      const switchTab = (window as unknown as { switchTab?: (t: string) => void }).switchTab;
      if (typeof switchTab === 'function') switchTab('journal');
    });

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    csvBtn.className = 'pj-onb-action';
    csvBtn.textContent = 'CSV İçe Aktar';
    csvBtn.addEventListener('click', () => {
      const switchTab = (window as unknown as { switchTab?: (t: string) => void }).switchTab;
      if (typeof switchTab === 'function') switchTab('journal');
      setTimeout(() => document.getElementById('openBrokerCsvJournalBtn')?.click(), 60);
    });

    const demoBtn = document.createElement('button');
    demoBtn.type = 'button';
    demoBtn.className = 'pj-onb-action';
    demoBtn.textContent = 'Örnek Veriyle Gör';
    demoBtn.addEventListener('click', () => navigateToDemo());

    btnRow.append(addBtn, csvBtn, demoBtn);
    overlay.append(tEl, dEl, btnRow);
    wrapper.appendChild(overlay);
  }

  overlay.hidden = !isEmpty;
  canvas.style.opacity = isEmpty ? '0.16' : '1';
}

export function syncOnboardingAndEmptyStates(params: {
  allTradesCount: number;
  filteredClosedCount: number;
  accounts: Array<{ id?: string; startingBalance?: number | null }>;
  strategies: Array<{ entryRules?: string; exitRules?: string; riskRules?: string; managementRules?: string }>;
  hasBalance: boolean;
  dailyPlansCount: number;
}): void {
  const overviewSec = document.getElementById('sec-overview');
  if (!overviewSec) return;

  const isDemo = Boolean((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__);
  let card = document.getElementById('pjOnboardingCard');

  const shouldShowOnboarding = params.allTradesCount === 0 && !isDemo && !isOnboardingDismissed();

  if (shouldShowOnboarding) {
    if (!card) {
      card = document.createElement('div');
      card.id = 'pjOnboardingCard';
      card.className = 'pj-onboarding-card';
      const filterBar = document.getElementById('overviewFilterBar');
      if (filterBar && filterBar.nextSibling) {
        overviewSec.insertBefore(card, filterBar.nextSibling);
      } else {
        overviewSec.prepend(card);
      }
    }

    const steps = computeOnboardingSteps({
      tradesCount: params.allTradesCount,
      accounts: params.accounts,
      strategies: params.strategies,
      hasBalance: params.hasBalance,
      dailyPlansCount: params.dailyPlansCount,
    });
    const doneCount = steps.filter((s) => s.done).length;

    card.replaceChildren();

    const head = document.createElement('div');
    head.className = 'pj-onboarding-head';

    const titleWrap = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.style.margin = '0 0 4px 0';
    h3.style.fontSize = '1.05rem';
    h3.style.fontWeight = '800';
    h3.textContent = 'Başlangıç Rehberi (4 Adımda Hazır Ol)';
    const sub = document.createElement('p');
    sub.style.margin = '0';
    sub.style.fontSize = '0.82rem';
    sub.style.color = 'var(--text-secondary)';
    sub.textContent = `${doneCount}/4 adım tamamlandı. İlk işlemini eklediğinde tüm grafikler otomatik canlanır.`;
    titleWrap.append(h3, sub);

    const headBtns = document.createElement('div');
    headBtns.style.display = 'flex';
    headBtns.style.gap = '8px';
    headBtns.style.flexWrap = 'wrap';

    const demoExploreBtn = document.createElement('button');
    demoExploreBtn.type = 'button';
    demoExploreBtn.className = 'pj-onb-action';
    demoExploreBtn.textContent = 'Örnek Veriyle Keşfet (Demo)';
    demoExploreBtn.addEventListener('click', () => navigateToDemo());

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'pj-onb-action';
    dismissBtn.textContent = 'Rehberi Gizle';
    dismissBtn.addEventListener('click', () => {
      setOnboardingDismissed(true);
      if (card) card.remove();
    });

    headBtns.append(demoExploreBtn, dismissBtn);
    head.append(titleWrap, headBtns);

    const grid = document.createElement('div');
    grid.className = 'pj-onboarding-steps';

    steps.forEach((step) => {
      const box = document.createElement('div');
      box.className = `pj-onb-step${step.done ? ' is-done' : ''}`;

      const top = document.createElement('div');
      top.className = 'pj-onb-step-top';
      const num = document.createElement('span');
      num.className = 'pj-onb-num';
      num.textContent = `ADIM ${step.number}`;
      const status = document.createElement('span');
      status.className = 'pj-onb-status';
      status.textContent = step.done ? '✓ Tamamlandı' : 'Bekliyor';
      top.append(num, status);

      const t = document.createElement('div');
      t.className = 'pj-onb-title';
      t.textContent = step.title;

      const d = document.createElement('div');
      d.className = 'pj-onb-desc';
      d.textContent = step.desc;

      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'pj-onb-action';
      actBtn.textContent = step.actionLabel;
      actBtn.addEventListener('click', () => runOnboardingAction(step.id));

      box.append(top, t, d, actBtn);
      grid.appendChild(box);
    });

    card.append(head, grid);
  } else if (card) {
    card.remove();
  }

  const emptyCharts = params.filteredClosedCount === 0;
  ensureChartEmptyOverlay(
    'chartEquityCurve',
    'pjEmptyEquityOverlay',
    'Henüz kapatılmış işlem bulunmuyor',
    'İlk işlemini ekle, broker CSV dosyanı içe aktar veya örnek veriyi yükle.',
    emptyCharts
  );
  ensureChartEmptyOverlay(
    'chartWinLossDist',
    'pjEmptyDistOverlay',
    'Sonuç dağılımı için işlem bekleniyor',
    'Kapanan her işlem Win, Loss ve Başabaş dağılımını otomatik günceller.',
    emptyCharts
  );
}
