import { computeDisciplineScoreFromChecklist, extractStrategyChecklistRules, createDefaultFilterCriteria } from '../analytics-pro.ts';
import { navigateToLanding } from '../app-router.ts';
import { DEFAULT_DISCIPLINE_RULES, normalizeDailyPlan, type DailyPlanRecord } from '../journal-extras.ts';
import { DEFAULT_ACCOUNT_ID, normalizeAccountProfile, type PropAccountProfile } from '../prop-accounts.ts';

export interface DemoDataset {
  accounts: PropAccountProfile[];
  activeAccountId: string;
  strategies: Array<{
    id: string;
    name: string;
    timeframe: string;
    desc: string;
    entryRules: string;
    riskRules: string;
    managementRules: string;
    exitRules: string;
    exampleTradeIds: string[];
  }>;
  trades: Array<Record<string, unknown>>;
  backtestTrades: Array<Record<string, unknown>>;
  dailyPlans: Record<string, DailyPlanRecord>;
}

const DEMO_PAIRS: ReadonlyArray<{ pair: string; base: number; step: number }> = [
  { pair: 'XAUUSD', base: 2742.5, step: 4.8 },
  { pair: 'EURUSD', base: 1.0842, step: 0.0022 },
  { pair: 'NAS100', base: 20840, step: 42 },
  { pair: 'GBPUSD', base: 1.269, step: 0.0026 },
];

const DEMO_SESSIONS: ReadonlyArray<string> = ['London', 'Overlap', 'New York', 'Asia'];
const DEMO_TIMEFRAMES: ReadonlyArray<string> = ['M5', 'M15', 'M15', 'H1'];

export function generateDemoDataset(referenceDate: Date = new Date()): DemoDataset {
  const challengeId = DEFAULT_ACCOUNT_ID;
  const fundedId = 'demo_acc_funded';

  const accounts: PropAccountProfile[] = [
    normalizeAccountProfile({
      id: challengeId,
      name: 'Demo FTMO 100K Challenge',
      firm: 'FTMO Demo',
      type: 'Challenge',
      startingBalance: 100000,
      dailyMaxLossPct: 5,
      maxDrawdownPct: 10,
      drawdownMode: 'static',
      profitTargetPct: 10,
      consistencyThresholdPct: 40,
      minTradingDays: 4,
      challengeFee: 540,
    }),
    normalizeAccountProfile({
      id: fundedId,
      name: 'Demo FundedNext 50K',
      firm: 'FundedNext Demo',
      type: 'Funded',
      startingBalance: 50000,
      dailyMaxLossPct: 5,
      maxDrawdownPct: 8,
      drawdownMode: 'eod_trailing',
      profitTargetPct: 0,
      consistencyThresholdPct: 35,
      minTradingDays: 3,
      challengeFee: 0,
    }),
  ];

  const strategies = [
    {
      id: 'demo_strat_sb',
      name: 'ICT Silver Bullet',
      timeframe: 'M15 / M5',
      desc: 'NY ve Londra killzone pencerelerinde likidite temizliği sonrası oluşan FVG içine dönüş modeli.',
      entryRules: 'HTF likidite seviyesi temizlendi\nYer değiştirme (Displacement) ile FVG oluştu\nYapı kırılımı (BOS/MSS) onaylandı',
      riskRules: 'Tek işlemde maks %0.5 risk\nYüksek etkili haberden 15 dk önce yeni giriş yok',
      managementRules: '+1R görülünce stop başabaşa çekilir\nİlk kilit swing likiditesinde %50 kısmi kapanış',
      exitRules: 'Karşıt likidite havuzunda tam kapanış\nSeans bitiminde açık pozisyon bırakılmaz',
      exampleTradeIds: [] as string[],
    },
    {
      id: 'demo_strat_sweep',
      name: 'London Sweep & BOS',
      timeframe: 'H1 / M15',
      desc: 'Asya yüksek/düşük seviyelerinin Londra açılışında manipüle edilmesi sonrası trend yönlü dönüş.',
      entryRules: 'Asya High veya Low sweep edildi\nM15 ters yönde güçlü engulf / MSS geldi',
      riskRules: 'Sabit %0.5 veya %1.0 risk\nGünlük ardışık 2 stop sonrası dur',
      managementRules: '1.5R üzerinde stop girişin +0.2R önüne taşınır',
      exitRules: 'NY seans açılışı veya 2.5R hedef',
      exampleTradeIds: [] as string[],
    },
    {
      id: 'demo_strat_orb',
      name: 'NY Opening Range Break',
      timeframe: 'M5',
      desc: '16:30 açılış aralığı kırılımı sonrası retest ve hacimli devam setupı.',
      entryRules: 'İlk 15 dk açılış bandı kırıldı\nKırılan banda sağlıklı retest verildi',
      riskRules: 'Maksimum %0.5 risk\nSpread genişse giriş yapma',
      managementRules: '2R hedefte %75 kapat, kalanı trail et',
      exitRules: 'Yapı bozulduğunda manuel çıkış',
      exampleTradeIds: [] as string[],
    },
  ];

  const baseAnchor = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate(), 14, 0, 0));
  const trades: Array<Record<string, unknown>> = [];

  for (let i = 0; i < 60; i++) {
    const dayOffset = 52 - Math.floor((i * 52) / 60);
    const dt = new Date(baseAnchor.getTime() - dayOffset * 86400_000);
    const hourSlots = [9, 10, 14, 15, 16, 19];
    const hh = hourSlots[i % hourSlots.length];
    const mm = (i * 15) % 60;
    dt.setUTCHours(hh, mm, 0, 0);
    const datetime = dt.toISOString().slice(0, 16);

    const pairMeta = DEMO_PAIRS[i % DEMO_PAIRS.length];
    const direction = i % 3 === 0 ? 'Short' : 'Long';
    const strat = strategies[i % strategies.length];
    const session = DEMO_SESSIONS[i % DEMO_SESSIONS.length];
    const tf = DEMO_TIMEFRAMES[i % DEMO_TIMEFRAMES.length];
    const accountId = i % 4 === 3 ? fundedId : challengeId;
    const isChallenge = accountId === challengeId;
    const riskPct = isChallenge ? 0.5 : 0.75;
    const riskDollars = isChallenge ? 500 : 375;

    // Realistic ~58% win rate, ~10% BE, ~32% loss with mistake correlation on losses
    let result: 'Win' | 'Loss' | 'BE';
    const mod = i % 10;
    if (mod === 4) result = 'BE';
    else if (mod === 2 || mod === 6 || mod === 9) result = 'Loss';
    else result = 'Win';

    const rMult = result === 'Win'
      ? Number((1.6 + ((i % 4) * 0.45)).toFixed(2))
      : result === 'Loss'
        ? (i % 9 === 0 ? -1.25 : -1)
        : 0;
    const pnl = Math.round(riskDollars * rMult * 100) / 100;

    const entryPrice = pairMeta.base;
    const stopLoss = direction === 'Long'
      ? Number((entryPrice - pairMeta.step).toFixed(4))
      : Number((entryPrice + pairMeta.step).toFixed(4));
    const exitPrice = direction === 'Long'
      ? Number((entryPrice + pairMeta.step * rMult).toFixed(4))
      : Number((entryPrice - pairMeta.step * rMult).toFixed(4));

    const templateRules = extractStrategyChecklistRules(strat);
    const ruleChecklist = templateRules.map((r, rIdx) => {
      const checked = result === 'Loss' && (i % 2 === 0 || rIdx >= templateRules.length - 2)
        ? false
        : true;
      return {
        id: r.id,
        group: r.group,
        text: r.text,
        checked,
      };
    });
    const disciplineScore = computeDisciplineScoreFromChecklist(ruleChecklist);

    const tags: string[] = [];
    if (i % 3 === 0) tags.push('FVG');
    else if (i % 3 === 1) tags.push('Likidite Sweep');
    else tags.push('Order Block');
    if (i % 2 === 0) tags.push('BOS');

    if (result === 'Win') {
      tags.push(i % 2 === 0 ? 'Sakin' : 'Odaklı');
    } else if (result === 'Loss') {
      if (i % 9 === 0) tags.push('FOMO', 'Aşırı Risk');
      else if (i % 6 === 0) tags.push('Sabırsız');
      else tags.push('Tereddüt');
    } else {
      tags.push('Erken Çıkış');
    }

    const tradeId = `demo_tr_${String(i + 1).padStart(3, '0')}`;
    if (result === 'Win' && strat.exampleTradeIds.length < 2 && rMult >= 2.0) {
      strat.exampleTradeIds.push(tradeId);
    }

    const durationMinutes = 18 + ((i * 17) % 240);
    trades.push({
      id: tradeId,
      accountId,
      pair: pairMeta.pair,
      direction,
      datetime,
      timeframe: tf,
      session,
      strategy: strat.name,
      entryPrice,
      exitPrice,
      stopLoss,
      riskPct,
      risk: riskPct,
      pnl,
      rMultiple: rMult,
      result,
      commission: 7,
      swap: 0,
      tags,
      ruleChecklist,
      disciplineScore,
      durationMinutes,
      notes: result === 'Win'
        ? 'Planlanan HTF likidite temizliği sonrası kural setine tam uyum ile hedef alındı.'
        : result === 'Loss'
          ? 'Yapı tam olgunlaşmadan erken giriş nedeniyle stop gerçekleşti.'
          : '+1R sonrası fiyat başabaş koruma seviyesine geri döndü.',
      psychology: result === 'Win' ? 'Planlı, sakin ve sabırlı yürütme.' : 'Aceleci tetikleme gözlendi.',
      source: 'demo',
      createdAt: dt.toISOString(),
      updatedAt: dt.toISOString(),
    });
  }

  // Ensure every strategy has at least 1 A+ example if available
  for (const s of strategies) {
    if (s.exampleTradeIds.length === 0) {
      const match = trades.find((t) => t.strategy === s.name && t.result === 'Win');
      if (match) s.exampleTradeIds.push(String(match.id));
    }
  }

  const backtestTrades: Array<Record<string, unknown>> = [];
  for (let b = 0; b < 12; b++) {
    const dt = new Date(baseAnchor.getTime() - (b * 2 + 1) * 86400_000);
    const pairMeta = DEMO_PAIRS[b % DEMO_PAIRS.length];
    const strat = strategies[b % strategies.length];
    const direction = b % 2 === 0 ? 'Long' : 'Short';
    const dirSign = direction === 'Long' ? 1 : -1;
    const result = b % 3 === 2 ? 'Loss' : 'Win';
    const rMult = result === 'Win' ? 2.2 : -1;
    const pnl = Math.round(500 * rMult);
    backtestTrades.push({
      id: `demo_bt_${b + 1}`,
      accountId: challengeId,
      pair: pairMeta.pair,
      direction,
      datetime: dt.toISOString().slice(0, 16),
      timeframe: 'M15',
      session: 'New York',
      strategy: strat.name,
      entryPrice: pairMeta.base,
      exitPrice: Number((pairMeta.base + dirSign * pairMeta.step * rMult).toFixed(4)),
      stopLoss: Number((pairMeta.base - dirSign * pairMeta.step).toFixed(4)),
      riskPct: 0.5,
      pnl,
      rMultiple: rMult,
      result,
      tags: ['FVG', 'BOS', result === 'Win' ? 'Sakin' : 'Sabırsız'],
      notes: 'Simülasyon Replay üzerinde test edilen örnek setup.',
      source: 'demo-backtest',
      createdAt: dt.toISOString(),
      updatedAt: dt.toISOString(),
    });
  }

  const dailyPlans: Record<string, DailyPlanRecord> = {};
  for (let d = 0; d < 10; d++) {
    const dayDt = new Date(baseAnchor.getTime() - d * 3 * 86400_000);
    const key = dayDt.toISOString().slice(0, 10);
    dailyPlans[key] = normalizeDailyPlan(
      {
        dateKey: key,
        bias: d % 3 === 1 ? 'Bearish' : 'Bullish',
        keyLevels: d % 2 === 0 ? 'PDH Likiditesi · NY Open FVG' : 'London Low Sweep · H1 OB',
        notes: 'Yalnızca A+ kurulumlarda tetik çekilecek.',
        maxTrades: 3,
        rating: d % 4 === 0 ? 5 : 4,
        checkedRules: DEFAULT_DISCIPLINE_RULES.slice(0, d % 2 === 0 ? 5 : 4).map((r) => r.id),
        dailyMaxRiskPct: 1.5,
        preSessionRules: ['FVG oluşmadan giriş yok', 'Haberden 15 dk önce bekle', 'Maks 3 işlem'],
        moodPre: 4,
        reviewActualVsPlan: 'Seans planına büyük ölçüde sadık kalındı, günlük risk limiti aşılmadı.',
        reviewEmotionTags: d % 3 === 0 ? ['Sakin', 'Odaklı'] : ['Sakin'],
        reviewLesson: 'Likidite süpürülmeden erken onay aramamak performansı artırıyor.',
        reviewTomorrowGoal: 'İlk 15 dakika fiyatın yönünü izlemeden işlem açma.',
        reviewCompleted: true,
      },
      key
    );
  }

  return {
    accounts,
    activeAccountId: challengeId,
    strategies,
    trades,
    backtestTrades,
    dailyPlans,
  };
}

export function isDemoModeActive(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__);
}

let savedLiveSnapshot: Record<string, unknown> | null = null;
let rawStorageSetItem: ((key: string, value: string) => void) | null = null;
let rawStorageRemoveItem: ((key: string) => void) | null = null;

function installLocalStorageWriteGuard(): void {
  if (typeof window === 'undefined' || rawStorageSetItem) return;
  const proto = window.Storage?.prototype;
  if (!proto) return;
  rawStorageSetItem = proto.setItem;
  rawStorageRemoveItem = proto.removeItem;

  proto.setItem = function guardedSetItem(this: Storage, key: string, value: string): void {
    if (isDemoModeActive() && this === window.localStorage) {
      return;
    }
    return rawStorageSetItem!.call(this, key, value);
  };
  proto.removeItem = function guardedRemoveItem(this: Storage, key: string): void {
    if (isDemoModeActive() && this === window.localStorage) {
      return;
    }
    return rawStorageRemoveItem!.call(this, key);
  };
}

function uninstallLocalStorageWriteGuard(): void {
  if (typeof window === 'undefined' || !rawStorageSetItem) return;
  const proto = window.Storage?.prototype;
  if (!proto) return;
  proto.setItem = rawStorageSetItem;
  if (rawStorageRemoveItem) proto.removeItem = rawStorageRemoveItem;
  rawStorageSetItem = null;
  rawStorageRemoveItem = null;
}

export function syncDemoBannerUi(active: boolean, onExit: () => void): void {
  let banner = document.getElementById('pjDemoBanner');
  if (active) {
    if (!banner) {
      const main = document.querySelector('main.main-content');
      if (!main) return;
      banner = document.createElement('div');
      banner.id = 'pjDemoBanner';
      banner.className = 'pj-demo-banner active';
      banner.setAttribute('role', 'status');

      const txt = document.createElement('span');
      txt.textContent = 'Demo modundasın — örnek 60 işlem yüklü ve yaptığın değişiklikler cihazına veya buluta kaydedilmez.';

      const exitBtn = document.createElement('button');
      exitBtn.type = 'button';
      exitBtn.id = 'pjDemoExitBtn';
      exitBtn.className = 'btn-primary';
      exitBtn.style.cssText = 'padding:6px 14px;font-size:0.78rem;';
      exitBtn.textContent = 'Demodan Çık';
      exitBtn.addEventListener('click', onExit);

      banner.append(txt, exitBtn);
      main.prepend(banner);
    } else {
      banner.classList.add('active');
    }
  } else if (banner) {
    banner.remove();
  }
}

export interface DemoHostBridge {
  appState: any;
  stopFirestoreListeners: () => void;
  restoreFirestoreListeners: (uid: string) => void;
  onAfterStateChange: () => void;
  onExitDemo?: () => void;
  switchTab: (tab: string) => void;
}

export function enterDemoMode(host: DemoHostBridge, targetTab: string = 'overview'): void {
  const win = window as unknown as { __PJ_DEMO__?: boolean };
  if (win.__PJ_DEMO__) {
    syncDemoBannerUi(true, () => exitDemoMode(host));
    return;
  }

  const s = host.appState;
  savedLiveSnapshot = {
    user: s.user || null,
    trades: JSON.parse(JSON.stringify(s.trades || [])),
    backtestTrades: JSON.parse(JSON.stringify(s.backtestTrades || [])),
    strategies: JSON.parse(JSON.stringify(s.strategies || [])),
    accounts: JSON.parse(JSON.stringify(s.accounts || [])),
    activeAccountId: s.activeAccountId,
    dailyPlans: JSON.parse(JSON.stringify(s.dailyPlans || {})),
    settings: JSON.parse(JSON.stringify(s.settings || {})),
    favorites: [...(s.favorites || [])],
    indicatorPresets: JSON.parse(JSON.stringify(s.indicatorPresets || [])),
    filters: JSON.parse(JSON.stringify(s.filters || createDefaultFilterCriteria())),
  };

  host.stopFirestoreListeners();
  installLocalStorageWriteGuard();
  win.__PJ_DEMO__ = true;

  const demo = generateDemoDataset();
  s.user = null;
  s.accounts = demo.accounts;
  s.activeAccountId = demo.activeAccountId;
  s.strategies = demo.strategies;
  s.trades = demo.trades;
  s.backtestTrades = demo.backtestTrades;
  s.dailyPlans = demo.dailyPlans;
  s.filters = createDefaultFilterCriteria();
  s.settings = {
    ...s.settings,
    currency: '$',
    defaultRisk: 0.5,
    mainAccountBalance: 100000,
    backtestAccountBalance: 100000,
    goals: {
      monthlyPnlTarget: 5000,
      dailyMaxTrades: 3,
      disciplineTargetPct: 80,
    },
  };

  syncDemoBannerUi(true, () => exitDemoMode(host));
  host.onAfterStateChange();
  host.switchTab(targetTab || 'overview');
}

export function exitDemoMode(host: DemoHostBridge, shouldNavigateLanding = true): void {
  const win = window as unknown as { __PJ_DEMO__?: boolean };
  if (!win.__PJ_DEMO__) return;

  win.__PJ_DEMO__ = false;
  uninstallLocalStorageWriteGuard();
  syncDemoBannerUi(false, () => {});

  const s = host.appState;
  if (savedLiveSnapshot) {
    s.user = savedLiveSnapshot.user || null;
    s.trades = savedLiveSnapshot.trades || [];
    s.backtestTrades = savedLiveSnapshot.backtestTrades || [];
    s.strategies = savedLiveSnapshot.strategies || [];
    s.accounts = savedLiveSnapshot.accounts || [];
    s.activeAccountId = savedLiveSnapshot.activeAccountId || DEFAULT_ACCOUNT_ID;
    s.dailyPlans = savedLiveSnapshot.dailyPlans || {};
    s.settings = savedLiveSnapshot.settings || s.settings;
    s.favorites = savedLiveSnapshot.favorites || s.favorites;
    s.indicatorPresets = savedLiveSnapshot.indicatorPresets || [];
    s.filters = savedLiveSnapshot.filters || createDefaultFilterCriteria();
    savedLiveSnapshot = null;
  }

  if (s.user && s.user.uid) {
    host.restoreFirestoreListeners((s.user as { uid: string }).uid);
  }

  host.onExitDemo?.();
  host.onAfterStateChange();
  if (shouldNavigateLanding) {
    navigateToLanding();
  }
}
