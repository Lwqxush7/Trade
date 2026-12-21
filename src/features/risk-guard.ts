import type { PropAccountEvaluation } from '../prop-accounts.ts';
import type { UserGoalsConfig } from './overview-goals.ts';

export interface RiskGuardSettings {
  enabled: boolean;
  dailyLossWarnPct: number;
  maxDdWarnPct: number;
  consecutiveLossTrigger: number;
  endOfDayHour: number;
  warnMissingPlan: boolean;
  warnMissingReview: boolean;
}

export const DEFAULT_RISK_GUARD_SETTINGS: RiskGuardSettings = {
  enabled: true,
  dailyLossWarnPct: 80,
  maxDdWarnPct: 80,
  consecutiveLossTrigger: 3,
  endOfDayHour: 17,
  warnMissingPlan: true,
  warnMissingReview: true,
};

export function normalizeRiskGuardSettings(raw: unknown): RiskGuardSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_RISK_GUARD_SETTINGS };
  }
  const r = raw as Record<string, unknown>;
  const clampNum = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  return {
    enabled: r.enabled !== false,
    dailyLossWarnPct: clampNum(r.dailyLossWarnPct, DEFAULT_RISK_GUARD_SETTINGS.dailyLossWarnPct, 25, 100),
    maxDdWarnPct: clampNum(r.maxDdWarnPct, DEFAULT_RISK_GUARD_SETTINGS.maxDdWarnPct, 25, 100),
    consecutiveLossTrigger: clampNum(r.consecutiveLossTrigger, DEFAULT_RISK_GUARD_SETTINGS.consecutiveLossTrigger, 2, 10),
    endOfDayHour: clampNum(r.endOfDayHour, DEFAULT_RISK_GUARD_SETTINGS.endOfDayHour, 12, 23),
    warnMissingPlan: r.warnMissingPlan !== false,
    warnMissingReview: r.warnMissingReview !== false,
  };
}

export type RiskGuardSeverity = 'warn' | 'critical';

export interface RiskGuardAlert {
  id: string;
  conditionKey: string;
  severity: RiskGuardSeverity;
  title: string;
  message: string;
  actionType: 'none' | 'settings' | 'journal_plan' | 'journal_review';
  actionLabel?: string;
}

export interface RiskGuardEvaluation {
  enabled: boolean;
  dateKey: string;
  alerts: RiskGuardAlert[];
  highestSeverity: 'none' | 'warn' | 'critical';
}

function getLocalTodayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeTrailingConsecutiveLosses(
  trades: ReadonlyArray<Record<string, unknown>>
): number {
  const closed = (Array.isArray(trades) ? trades : [])
    .filter((t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN')
    .sort((a, b) => {
      const ta = Date.parse(String(a.datetime || a.createdAt || '')) || 0;
      const tb = Date.parse(String(b.datetime || b.createdAt || '')) || 0;
      return tb - ta;
    });

  let streak = 0;
  for (const t of closed) {
    if (t.result === 'Loss') {
      streak += 1;
    } else if (t.result === 'Win') {
      break;
    } else if (t.result === 'BE') {
      break;
    } else {
      const pnl = Number(t.pnl) || 0;
      if (pnl < 0) streak += 1;
      else break;
    }
  }
  return streak;
}

export function evaluateRiskGuardAlerts(input: {
  trades: ReadonlyArray<Record<string, unknown>>;
  propEval?: PropAccountEvaluation | null;
  goals?: Partial<UserGoalsConfig> | null;
  todayPlan?: Record<string, unknown> | null;
  settings?: Partial<RiskGuardSettings> | null;
  now?: Date;
  dateKey?: string;
}): RiskGuardEvaluation {
  const now = input.now || new Date();
  const dateKey = input.dateKey || getLocalTodayKey(now);
  const cfg = normalizeRiskGuardSettings(input.settings);

  if (!cfg.enabled) {
    return { enabled: false, dateKey, alerts: [], highestSeverity: 'none' };
  }

  const alerts: RiskGuardAlert[] = [];
  const allTrades = Array.isArray(input.trades) ? input.trades : [];

  // 1. Prop Daily Loss Limit >= threshold
  if (input.propEval) {
    const ev = input.propEval;
    if (ev.dailyStatus === 'breach' || ev.dailyLossUsedPctOfLimit >= 100) {
      alerts.push({
        id: 'daily_loss_breach',
        conditionKey: `daily_loss_breach:${dateKey}`,
        severity: 'critical',
        title: 'Günlük Kayıp Limiti Aşıldı',
        message: `Günlük kayıp limitinin %${Math.round(ev.dailyLossUsedPctOfLimit)} kadarı kullanıldı. Yeni işlem açmayı durdurmanız önerilir.`,
        actionType: 'settings',
        actionLabel: 'Prop Kurallarını Gör',
      });
    } else if (ev.dailyLossUsedPctOfLimit >= cfg.dailyLossWarnPct) {
      alerts.push({
        id: 'daily_loss_warn',
        conditionKey: `daily_loss_warn:${dateKey}`,
        severity: 'critical',
        title: 'Günlük Kayıp Limiti Yaklaşıyor',
        message: `Günlük kayıp limitinizin %${Math.round(ev.dailyLossUsedPctOfLimit)} seviyesine ulaştınız (eşik: %${cfg.dailyLossWarnPct}).`,
        actionType: 'settings',
        actionLabel: 'Risk Ayarları',
      });
    }

    // 2. Max Drawdown approaching
    if (ev.drawdownStatus === 'breach' || ev.drawdownUsedPctOfLimit >= 100) {
      alerts.push({
        id: 'max_dd_breach',
        conditionKey: `max_dd_breach:${dateKey}`,
        severity: 'critical',
        title: 'Maksimum Drawdown Limiti Aşıldı',
        message: `Toplam drawdown limitinin %${Math.round(ev.drawdownUsedPctOfLimit)} seviyesine ulaşıldı.`,
        actionType: 'settings',
        actionLabel: 'Prop Hesabını İncele',
      });
    } else if (ev.drawdownUsedPctOfLimit >= cfg.maxDdWarnPct) {
      alerts.push({
        id: 'max_dd_warn',
        conditionKey: `max_dd_warn:${dateKey}`,
        severity: 'warn',
        title: 'Maks. Drawdown Eşiğine Yaklaşıldı',
        message: `Maksimum drawdown limitinin %${Math.round(ev.drawdownUsedPctOfLimit)} kadarı kullanıldı (eşik: %${cfg.maxDdWarnPct}).`,
        actionType: 'settings',
        actionLabel: 'Limitleri Kontrol Et',
      });
    }
  }

  // 3. Daily Max Trades exceeded (from settings.goals)
  const todayTrades = allTrades.filter(
    (t) => t && typeof t === 'object' && String(t.datetime || t.createdAt || '').slice(0, 10) === dateKey
  );
  const dailyMax = Number(input.goals?.dailyMaxTrades);
  if (Number.isFinite(dailyMax) && dailyMax > 0 && todayTrades.length > dailyMax) {
    alerts.push({
      id: 'daily_max_trades',
      conditionKey: `daily_max_trades:${dateKey}:${dailyMax}`,
      severity: 'warn',
      title: 'Günlük Maks. İşlem Hedefi Aşıldı',
      message: `Bugün ${todayTrades.length} işlem açıldı (hedef sınır: ${dailyMax}). Aşırı işlem riskine dikkat edin.`,
      actionType: 'journal_review',
      actionLabel: 'Günlüğü Aç',
    });
  }

  // 4. Consecutive N losses
  const streak = computeTrailingConsecutiveLosses(allTrades);
  if (streak >= cfg.consecutiveLossTrigger) {
    alerts.push({
      id: 'consecutive_losses',
      conditionKey: `consec_loss:${dateKey}:${streak}`,
      severity: 'critical',
      title: `Art Arda ${streak} Kayıp İşlem`,
      message: `Son ${streak} kapalı işleminiz kayıpla sonuçlandı (uyarı eşiği: ${cfg.consecutiveLossTrigger}). Kısa bir mola ve kural kontrolü önerilir.`,
      actionType: 'journal_review',
      actionLabel: 'Son İşlemleri İncele',
    });
  }

  // 5. Missing plan / End-of-day missing review
  const plan = input.todayPlan && typeof input.todayPlan === 'object' ? input.todayPlan : null;
  const hasPlanContent = Boolean(
    plan &&
      ((typeof plan.keyLevels === 'string' && plan.keyLevels.trim().length > 0) ||
        (typeof plan.notes === 'string' && plan.notes.trim().length > 0) ||
        (Array.isArray(plan.checkedRules) && plan.checkedRules.length > 0))
  );
  const hasReviewDone = Boolean(
    plan &&
      (plan.reviewCompleted === true ||
        (typeof plan.reviewLesson === 'string' && plan.reviewLesson.trim().length > 0) ||
        (typeof plan.reviewActualVsPlan === 'string' && plan.reviewActualVsPlan.trim().length > 0))
  );

  if (cfg.warnMissingPlan && !hasPlanContent && (todayTrades.length > 0 || now.getHours() >= 9)) {
    alerts.push({
      id: 'missing_plan',
      conditionKey: `missing_plan:${dateKey}`,
      severity: 'warn',
      title: 'Bugün İçin Günlük Plan Yazılmadı',
      message: `${dateKey} tarihli seans planınız veya kilit seviyeleriniz henüz doldurulmamış.`,
      actionType: 'journal_plan',
      actionLabel: 'Planı Yaz',
    });
  }

  if (cfg.warnMissingReview && now.getHours() >= cfg.endOfDayHour && !hasReviewDone && todayTrades.length > 0) {
    alerts.push({
      id: 'missing_review',
      conditionKey: `missing_review:${dateKey}`,
      severity: 'warn',
      title: 'Gün Sonu İncelemesi Bekliyor',
      message: `Bugün ${todayTrades.length} işlem kaydınız var; gün sonu değerlendirmesi ve tek dersiniz henüz kaydedilmedi.`,
      actionType: 'journal_review',
      actionLabel: 'Günü İncele',
    });
  }

  let highestSeverity: 'none' | 'warn' | 'critical' = 'none';
  for (const a of alerts) {
    if (a.severity === 'critical') {
      highestSeverity = 'critical';
      break;
    }
    highestSeverity = 'warn';
  }

  return { enabled: true, dateKey, alerts, highestSeverity };
}

const STORAGE_KEY_RISK_SNOOZE = 'pj_risk_guard_snooze_v1';
const STORAGE_KEY_RISK_TOASTED = 'pj_risk_guard_toasted_v1';

const memorySnoozed = new Set<string>();
const memoryToasted = new Set<string>();

function readSetFromStorage(key: string, demoMode: boolean, memFallback: Set<string>): Set<string> {
  if (demoMode) return memFallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeSetToStorage(key: string, set: Set<string>, demoMode: boolean, memFallback: Set<string>): void {
  if (demoMode) {
    memFallback.clear();
    for (const v of set) memFallback.add(v);
    return;
  }
  try {
    const arr = Array.from(set).slice(-60);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // Ignore quota errors
  }
}

export function isRiskAlertSnoozed(conditionKey: string, demoMode: boolean): boolean {
  return readSetFromStorage(STORAGE_KEY_RISK_SNOOZE, demoMode, memorySnoozed).has(conditionKey);
}

export function snoozeRiskAlert(conditionKey: string, demoMode: boolean): void {
  const s = readSetFromStorage(STORAGE_KEY_RISK_SNOOZE, demoMode, memorySnoozed);
  s.add(conditionKey);
  writeSetToStorage(STORAGE_KEY_RISK_SNOOZE, s, demoMode, memorySnoozed);
}

export function clearDemoRiskGuardMemory(): void {
  memorySnoozed.clear();
  memoryToasted.clear();
}

export function shouldFireDailyRiskToast(conditionKey: string, demoMode: boolean): boolean {
  const snoozed = readSetFromStorage(STORAGE_KEY_RISK_SNOOZE, demoMode, memorySnoozed);
  if (snoozed.has(conditionKey)) return false;
  const toasted = readSetFromStorage(STORAGE_KEY_RISK_TOASTED, demoMode, memoryToasted);
  if (toasted.has(conditionKey)) return false;
  toasted.add(conditionKey);
  writeSetToStorage(STORAGE_KEY_RISK_TOASTED, toasted, demoMode, memoryToasted);
  return true;
}

export function renderRiskGuardCard(
  container: HTMLElement | null,
  evaluation: RiskGuardEvaluation,
  opts: {
    isDemoMode: boolean;
    onAction: (actionType: RiskGuardAlert['actionType']) => void;
    onSnooze: (conditionKey: string) => void;
    onOpenSettings: () => void;
  }
): { visibleAlerts: RiskGuardAlert[] } {
  const visibleAlerts = evaluation.alerts.filter(
    (a) => !isRiskAlertSnoozed(a.conditionKey, opts.isDemoMode)
  );

  // Sync header notification dot if present
  const headerDot = document.getElementById('pjRiskNotifDot');
  const headerBtn = document.getElementById('pjRiskNotifBtn');
  if (headerDot) {
    headerDot.hidden = visibleAlerts.length === 0;
    headerDot.classList.toggle('critical', visibleAlerts.some((a) => a.severity === 'critical'));
  }
  if (headerBtn) {
    headerBtn.title =
      visibleAlerts.length > 0
        ? `Risk Koruyucu: ${visibleAlerts.length} aktif uyarı`
        : 'Risk Koruyucu: Aktif uyarı yok';
    headerBtn.setAttribute('aria-label', headerBtn.title);
  }

  if (!container) return { visibleAlerts };

  container.className = 'glass-surface pj-risk-guard-card';
  container.replaceChildren();

  const head = document.createElement('div');
  head.className = 'pj-card-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'pj-card-title-row';
  const title = document.createElement('h3');
  title.className = 'pj-card-title';
  title.textContent = 'Dikkat · Risk Koruyucu';
  const ruleBadge = document.createElement('span');
  ruleBadge.className = 'pj-badge-rule';
  ruleBadge.textContent = 'Kural tabanlı';
  titleWrap.append(title, ruleBadge);

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'global-filter-reset-btn';
  settingsBtn.style.cssText = 'padding:5px 10px;font-size:0.74rem;';
  settingsBtn.textContent = 'Eşikleri Düzenle';
  settingsBtn.addEventListener('click', opts.onOpenSettings);

  head.append(titleWrap, settingsBtn);
  container.appendChild(head);

  if (!evaluation.enabled) {
    const offMsg = document.createElement('p');
    offMsg.className = 'pj-risk-empty';
    offMsg.textContent = 'Risk Koruyucu şu an Ayarlar bölümünden devre dışı bırakılmış.';
    container.appendChild(offMsg);
    return { visibleAlerts: [] };
  }

  if (visibleAlerts.length === 0) {
    const okBox = document.createElement('div');
    okBox.className = 'pj-risk-ok-box';
    const dot = document.createElement('span');
    dot.className = 'pj-risk-ok-dot';
    const txt = document.createElement('span');
    txt.textContent =
      evaluation.alerts.length > 0
        ? 'Bugünkü aktif uyarılar geçici olarak ertelendi. Risk eşikleri izleniyor.'
        : 'Şu an aktif risk uyarısı bulunmuyor. Günlük limitler ve plan kuralları normal aralıkta.';
    okBox.append(dot, txt);
    container.appendChild(okBox);
    return { visibleAlerts };
  }

  const list = document.createElement('div');
  list.className = 'pj-risk-alert-list';

  for (const alert of visibleAlerts) {
    const row = document.createElement('div');
    row.className = `pj-risk-alert-item ${alert.severity}`;

    const info = document.createElement('div');
    info.className = 'pj-risk-alert-info';

    const top = document.createElement('div');
    top.className = 'pj-risk-alert-top';
    const sevPill = document.createElement('span');
    sevPill.className = `pj-risk-sev-pill ${alert.severity}`;
    sevPill.textContent = alert.severity === 'critical' ? 'KRİTİK' : 'DİKKAT';
    const h = document.createElement('strong');
    h.textContent = alert.title;
    top.append(sevPill, h);

    const msg = document.createElement('p');
    msg.className = 'pj-risk-alert-msg';
    msg.textContent = alert.message;
    info.append(top, msg);

    const btns = document.createElement('div');
    btns.className = 'pj-risk-alert-actions';
    if (alert.actionType !== 'none' && alert.actionLabel) {
      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'global-filter-reset-btn';
      actBtn.style.cssText = 'padding:5px 10px;font-size:0.74rem;';
      actBtn.textContent = alert.actionLabel;
      actBtn.addEventListener('click', () => opts.onAction(alert.actionType));
      btns.appendChild(actBtn);
    }

    const snoozeBtn = document.createElement('button');
    snoozeBtn.type = 'button';
    snoozeBtn.className = 'pj-coach-clear-btn';
    snoozeBtn.textContent = 'Ertele';
    snoozeBtn.addEventListener('click', () => opts.onSnooze(alert.conditionKey));
    btns.appendChild(snoozeBtn);

    row.append(info, btns);
    list.appendChild(row);
  }

  container.appendChild(list);
  return { visibleAlerts };
}
