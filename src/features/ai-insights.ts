import { COACH_CONSENT_SUMMARY } from './coach-context.ts';
import {
  executeCoachStreamRequest,
  extractLessonExcerpt,
  renderCoachAnswerSafely,
  type CoachMode,
} from './coach-client.ts';
import { computeWeeklyDigest, getMonSunWeekBounds } from './overview-goals.ts';
import { getNormalizedSignedPnl, normalizeDailyPlan } from '../journal-extras.ts';

export type InsightMode = Exclude<CoachMode, 'chat'>;

export const INSIGHT_SESSION_PREFIX = 'pj_ai_insight_v1_';
export const AI_INSIGHT_DISCLAIMER = 'AI hata yapabilir; yatırım tavsiyesi değildir.';

export interface CachedInsightRecord {
  text: string;
  modelUsed?: string;
  createdAt: number;
  cacheKey: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  length?: number;
}

export type InsightRequestOutcome =
  | {
      ok: true;
      text: string;
      fromCache: boolean;
      cacheKey: string;
      modelUsed?: string;
    }
  | {
      ok: false;
      consentRequired?: boolean;
      fromCache: false;
      cacheKey: string;
      error: string;
      cancelled?: boolean;
    };

function stableStringify(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function computeInsightDataHash(data: unknown): string {
  const str = stableStringify(data);
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function buildInsightCacheKey(
  mode: InsightMode,
  scopeKey: string,
  dataHash: string
): string {
  const cleanScope = String(scopeKey || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  const cleanHash = String(dataHash || '0')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 16);
  return `${INSIGHT_SESSION_PREFIX}${mode}_${cleanScope || 'default'}_${cleanHash || '0'}`;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    // sessionStorage inaccessible
  }
  return null;
}

export function readCachedInsight(
  cacheKey: string,
  storage: StorageLike | null = getDefaultSessionStorage()
): CachedInsightRecord | null {
  if (!storage || !cacheKey) return null;
  try {
    const raw = storage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.text === 'string' && parsed.text.trim()) {
      return {
        text: parsed.text,
        modelUsed: typeof parsed.modelUsed === 'string' ? parsed.modelUsed : undefined,
        createdAt: Number(parsed.createdAt) || Date.now(),
        cacheKey,
      };
    }
  } catch {
    // Corrupt sessionStorage entry ignored
  }
  return null;
}

export function writeCachedInsight(
  cacheKey: string,
  record: CachedInsightRecord,
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  if (!storage || !cacheKey || !record.text.trim()) return;
  try {
    storage.setItem(cacheKey, JSON.stringify(record));
  } catch {
    // Quota or storage error ignored
  }
}

export function clearAllInsightCache(
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  if (!storage || typeof storage.length !== 'number' || typeof storage.key !== 'function') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(INSIGHT_SESSION_PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      storage.removeItem?.(k);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export function buildDayContextPayload(input: {
  dateKey: string;
  plan?: Record<string, unknown> | null;
  allTrades: ReadonlyArray<Record<string, unknown>>;
  propAccount?: { name?: string; type?: string } | null;
  propEval?: {
    overallStatus?: string;
    dailyLossUsedPctOfLimit?: number;
    drawdownUsedPctOfLimit?: number;
    profitTargetProgressPct?: number;
    minTradingDaysRemaining?: number;
  } | null;
  goals?: Record<string, unknown> | null;
  resolveRFn?: (t: Record<string, unknown>) => number | null;
}): Record<string, unknown> {
  const dateKey = String(input.dateKey || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const plan = normalizeDailyPlan(input.plan || { dateKey }, dateKey);

  const dayTrades = (input.allTrades || [])
    .filter((t) => t && typeof t === 'object' && String(t.datetime || '').slice(0, 10) === dateKey)
    .slice(0, 20)
    .map((t) => ({
      pair: String(t.pair || '').slice(0, 20),
      direction: String(t.direction || '').slice(0, 12),
      result: String(t.result || '').slice(0, 12),
      pnl: Math.round(getNormalizedSignedPnl(t) * 100) / 100,
      rMultiple: input.resolveRFn ? input.resolveRFn(t) : (t.rMultiple ?? null),
      strategy: String(t.strategy || '').slice(0, 48),
      tags: Array.isArray(t.tags) ? t.tags.slice(0, 8) : [],
      session: String(t.session || '').slice(0, 24),
      datetime: String(t.datetime || '').slice(0, 24),
      disciplineScore: t.disciplineScore ?? null,
      notes: String(t.notes || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    }));

  return {
    dateKey,
    plan: {
      bias: plan.bias,
      keyLevels: plan.keyLevels,
      notes: plan.notes,
      maxTrades: plan.maxTrades,
      dailyMaxRiskPct: plan.dailyMaxRiskPct,
      moodPre: plan.moodPre,
      preSessionRules: plan.preSessionRules,
      checkedRulesCount: Array.isArray(plan.checkedRules) ? plan.checkedRules.length : 0,
      reviewActualVsPlan: plan.reviewActualVsPlan,
      reviewEmotionTags: plan.reviewEmotionTags,
      reviewLesson: plan.reviewLesson,
      reviewTomorrowGoal: plan.reviewTomorrowGoal,
      reviewCompleted: plan.reviewCompleted,
    },
    trades: dayTrades,
    ...(input.propAccount && input.propEval
      ? {
          propStatus: {
            accountName: String(input.propAccount.name || '').slice(0, 80),
            accountType: String(input.propAccount.type || '').slice(0, 24),
            overallStatus: String(input.propEval.overallStatus || ''),
            dailyLossUsedPct: Number(input.propEval.dailyLossUsedPctOfLimit) || 0,
            drawdownUsedPct: Number(input.propEval.drawdownUsedPctOfLimit) || 0,
            profitTargetProgressPct: Number(input.propEval.profitTargetProgressPct) || 0,
            minTradingDaysRemaining: Number(input.propEval.minTradingDaysRemaining) || 0,
          },
        }
      : {}),
    ...(input.goals ? { goals: input.goals } : {}),
  };
}

export function buildWeekContextPayload(input: {
  trades: ReadonlyArray<Record<string, unknown>>;
  currency: string;
  referenceDate?: Date;
  resolveRFn?: (t: Record<string, unknown>) => number | null;
}): Record<string, unknown> {
  const ref = input.referenceDate || new Date();
  const bounds = getMonSunWeekBounds(ref);
  const current = computeWeeklyDigest(input.trades, {
    referenceDate: ref,
    resolveRFn: input.resolveRFn,
  });

  const prevRef = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 7);
  const prev = computeWeeklyDigest(input.trades, {
    referenceDate: prevRef,
    resolveRFn: input.resolveRFn,
  });

  const weekTrades = (input.trades || []).filter((t) => {
    if (!t || typeof t !== 'object') return false;
    if (t.result === 'Open' || t.status === 'OPEN') return false;
    const dKey = String(t.datetime || '').slice(0, 10);
    return dKey.length === 10 && dKey >= bounds.weekStartKey && dKey <= bounds.weekEndKey;
  });

  const groupRows = (keyFn: (t: Record<string, unknown>) => string[], limit: number) => {
    const map = new Map<string, { name: string; count: number; wins: number; losses: number; netPnl: number }>();
    for (const t of weekTrades) {
      for (const rawName of keyFn(t)) {
        const name = rawName.trim() || 'Belirsiz';
        let row = map.get(name);
        if (!row) {
          row = { name, count: 0, wins: 0, losses: 0, netPnl: 0 };
          map.set(name, row);
        }
        row.count += 1;
        row.netPnl = Math.round((row.netPnl + getNormalizedSignedPnl(t)) * 100) / 100;
        if (t.result === 'Win') row.wins += 1;
        else if (t.result === 'Loss') row.losses += 1;
      }
    }
    return Array.from(map.values())
      .map((r) => ({
        name: r.name.slice(0, 48),
        count: r.count,
        winRate: r.wins + r.losses > 0 ? Math.round((r.wins / (r.wins + r.losses)) * 1000) / 10 : 0,
        netPnl: r.netPnl,
      }))
      .sort((a, b) => Math.abs(b.netPnl) - Math.abs(a.netPnl) || b.count - a.count)
      .slice(0, limit);
  };

  const decCurr = current.wins + current.losses;
  const decPrev = prev.wins + prev.losses;

  return {
    weekStartKey: bounds.weekStartKey,
    weekEndKey: bounds.weekEndKey,
    weekRangeLabel: bounds.weekRangeLabel,
    currency: String(input.currency || '$').slice(0, 4),
    current: {
      closedCount: current.closedCount,
      wins: current.wins,
      losses: current.losses,
      breakevens: current.breakevens,
      winRate: decCurr > 0 ? Math.round((current.wins / decCurr) * 1000) / 10 : 0,
      netPnl: current.netPnl,
      avgR: current.avgR,
      avgDisciplinePct: current.avgDisciplinePct,
      bestTrade: current.bestTrade,
      worstTrade: current.worstTrade,
    },
    ...(prev.closedCount > 0
      ? {
          previous: {
            closedCount: prev.closedCount,
            wins: prev.wins,
            losses: prev.losses,
            breakevens: prev.breakevens,
            winRate: decPrev > 0 ? Math.round((prev.wins / decPrev) * 1000) / 10 : 0,
            netPnl: prev.netPnl,
            avgR: prev.avgR,
            avgDisciplinePct: prev.avgDisciplinePct,
            bestTrade: prev.bestTrade,
            worstTrade: prev.worstTrade,
          },
        }
      : {}),
    strategyBreakdown: groupRows((t) => [String(t.strategy || 'Varsayılan Setup')], 6),
    sessionBreakdown: groupRows((t) => [String(t.session || 'Belirsiz')], 4),
    tagBreakdown: groupRows(
      (t) => (Array.isArray(t.tags) ? t.tags.map((x) => String(x || '')) : []),
      6
    ),
  };
}

export function buildTradeContextPayload(
  trade: Record<string, unknown>,
  opts?: { currency?: string; rMultiple?: number | null }
): Record<string, unknown> {
  const checklistRaw = Array.isArray(trade.ruleChecklist) ? trade.ruleChecklist : [];
  let checklist: Record<string, unknown> | undefined;
  if (checklistRaw.length > 0) {
    const checkedCount = checklistRaw.filter((x) => x && typeof x === 'object' && x.checked).length;
    const failedRules = checklistRaw
      .filter((x) => x && typeof x === 'object' && !x.checked && x.text)
      .map((x) => String(x.text || '').trim().slice(0, 100))
      .slice(0, 8);
    checklist = {
      checkedCount,
      totalCount: checklistRaw.length,
      disciplineScore:
        trade.disciplineScore !== null &&
        trade.disciplineScore !== undefined &&
        Number.isFinite(Number(trade.disciplineScore))
          ? Math.round(Number(trade.disciplineScore))
          : Math.round((checkedCount / checklistRaw.length) * 100),
      failedRules,
    };
  }

  return {
    pair: String(trade.pair || '').trim().slice(0, 20),
    direction: String(trade.direction || '').trim().slice(0, 12),
    result: String(trade.result || '').trim().slice(0, 12),
    datetime: String(trade.datetime || '').trim().slice(0, 24),
    timeframe: String(trade.timeframe || '').trim().slice(0, 12),
    session: String(trade.session || '').trim().slice(0, 24),
    strategy: String(trade.strategy || '').trim().slice(0, 60),
    currency: String(opts?.currency || '$').slice(0, 4),
    entryPrice:
      trade.entryPrice !== undefined && trade.entryPrice !== null && Number.isFinite(Number(trade.entryPrice))
        ? Number(trade.entryPrice)
        : null,
    exitPrice:
      trade.exitPrice !== undefined && trade.exitPrice !== null && Number.isFinite(Number(trade.exitPrice))
        ? Number(trade.exitPrice)
        : null,
    stopLoss:
      trade.stopLoss !== undefined && trade.stopLoss !== null && Number.isFinite(Number(trade.stopLoss))
        ? Number(trade.stopLoss)
        : null,
    pnl: Math.round(getNormalizedSignedPnl(trade) * 100) / 100,
    rMultiple: opts?.rMultiple !== undefined ? opts.rMultiple : (trade.rMultiple ?? null),
    riskPct:
      (trade.riskPct ?? trade.risk) !== undefined &&
      (trade.riskPct ?? trade.risk) !== null &&
      Number.isFinite(Number(trade.riskPct ?? trade.risk))
        ? Number(trade.riskPct ?? trade.risk)
        : null,
    durationMinutes:
      trade.durationMinutes !== undefined &&
      trade.durationMinutes !== null &&
      Number.isFinite(Number(trade.durationMinutes))
        ? Math.round(Number(trade.durationMinutes))
        : null,
    tags: Array.isArray(trade.tags) ? trade.tags.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 12) : [],
    ...(checklist ? { checklist } : {}),
    notes: String(trade.notes || '').replace(/\s+/g, ' ').trim().slice(0, 400),
    psychology: String(trade.psychology || '').replace(/\s+/g, ' ').trim().slice(0, 400),
  };
}

export async function requestInsight(opts: {
  mode: InsightMode;
  scopeKey: string;
  context: Record<string, unknown>;
  question?: string;
  getCoachEnabled: () => boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  onChunk?: (delta: string, accumulated: string) => void;
  storage?: StorageLike | null;
  search?: string;
}): Promise<InsightRequestOutcome> {
  const dataHash = computeInsightDataHash(opts.context);
  const cacheKey = buildInsightCacheKey(opts.mode, opts.scopeKey, dataHash);

  if (!opts.getCoachEnabled()) {
    return {
      ok: false,
      consentRequired: true,
      fromCache: false,
      cacheKey,
      error: COACH_CONSENT_SUMMARY,
    };
  }

  const storage = opts.storage !== undefined ? opts.storage : getDefaultSessionStorage();
  if (!opts.forceRefresh) {
    const cached = readCachedInsight(cacheKey, storage);
    if (cached) {
      return {
        ok: true,
        text: cached.text,
        fromCache: true,
        cacheKey,
        modelUsed: cached.modelUsed,
      };
    }
  }

  const contextFieldMap: Record<InsightMode, 'dayContext' | 'weekContext' | 'tradeContext'> = {
    plan: 'dayContext',
    review: 'dayContext',
    weekly: 'weekContext',
    trade: 'tradeContext',
  };

  const body: Record<string, unknown> = {
    consent: true,
    mode: opts.mode,
    question: (opts.question || '').trim().slice(0, 500),
    summary: {
      totalTrades: 0,
      winRate: '0',
      netPnl: 0,
      profitFactor: '0',
      avgRR: '0',
      expectancy: 0,
      currency: String(opts.context.currency || '$').slice(0, 4),
    },
    recentTrades: [],
    [contextFieldMap[opts.mode]]: opts.context,
  };

  const res = await executeCoachStreamRequest({
    payload: body,
    signal: opts.signal,
    onChunk: opts.onChunk,
    search: opts.search,
  });

  if (!res.ok) {
    return {
      ok: false,
      fromCache: false,
      cacheKey,
      error: res.error,
      cancelled: res.cancelled,
    };
  }

  writeCachedInsight(
    cacheKey,
    {
      text: res.text,
      modelUsed: res.modelUsed,
      createdAt: Date.now(),
      cacheKey,
    },
    storage
  );

  return {
    ok: true,
    text: res.text,
    fromCache: false,
    cacheKey,
    modelUsed: res.modelUsed,
  };
}

export interface InsightMountOptions {
  container: HTMLElement;
  mode: InsightMode;
  buttonLabel: string;
  actionLabel?: string;
  getCoachEnabled: () => boolean;
  enableCoachOptIn: () => void;
  buildRequest: () => {
    scopeKey: string;
    context: Record<string, unknown>;
    question?: string;
  };
  onApplyAction?: (excerpt: string, fullText: string) => { ok: boolean; message?: string } | void;
  autoShowCached?: boolean;
}

export function mountInsightBox(options: InsightMountOptions): {
  refreshFromCache: () => void;
} {
  const { container } = options;
  container.replaceChildren();

  const root = document.createElement('div');
  root.className = 'pj-insight-wrap';
  root.dataset.insightMode = options.mode;

  const triggerRow = document.createElement('div');
  triggerRow.className = 'pj-insight-trigger-row';

  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'pj-ai-trigger-btn';
  const btnTxt = document.createElement('span');
  btnTxt.textContent = options.buttonLabel;
  const aiBadge = document.createElement('span');
  aiBadge.className = 'pj-badge-ai';
  aiBadge.textContent = 'AI';
  triggerBtn.append(btnTxt, aiBadge);

  triggerRow.appendChild(triggerBtn);

  const panel = document.createElement('div');
  panel.className = 'pj-insight-card';
  panel.hidden = true;

  root.append(triggerRow, panel);
  container.appendChild(root);

  let activeController: AbortController | null = null;
  let elapsedTimer: number | null = null;
  let elapsedSeconds = 0;

  const stopTimer = () => {
    if (elapsedTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  };

  const renderConsentPrompt = () => {
    panel.hidden = false;
    panel.replaceChildren();

    const head = document.createElement('div');
    head.className = 'pj-insight-head';
    const title = document.createElement('strong');
    title.textContent = 'AI Özelliği Onayı Gerekli';
    const badge = document.createElement('span');
    badge.className = 'pj-badge-ai';
    badge.textContent = 'AI';
    head.append(title, badge);

    const p = document.createElement('p');
    p.className = 'pj-insight-consent-text';
    p.textContent = COACH_CONSENT_SUMMARY;

    const btnRow = document.createElement('div');
    btnRow.className = 'pj-insight-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn-primary neon-green';
    confirmBtn.style.cssText = 'padding:7px 13px;font-size:0.78rem;';
    confirmBtn.textContent = "Onayla ve AI'ı Etkinleştir";

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'global-filter-reset-btn';
    closeBtn.style.cssText = 'padding:6px 11px;font-size:0.76rem;';
    closeBtn.textContent = 'Kapat';

    confirmBtn.addEventListener('click', () => {
      options.enableCoachOptIn();
      void runAnalysis(false);
    });
    closeBtn.addEventListener('click', () => {
      panel.hidden = true;
    });

    btnRow.append(confirmBtn, closeBtn);
    panel.append(head, p, btnRow);
  };

  const renderLoading = (streamText = '') => {
    panel.hidden = false;
    panel.replaceChildren();

    const row = document.createElement('div');
    row.className = 'pj-coach-thinking';
    const dot = document.createElement('span');
    dot.className = 'pj-coach-dots';
    dot.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.textContent = 'AI analiz hazırlıyor...';
    const timer = document.createElement('span');
    timer.className = 'pj-coach-timer pj-tabular';
    timer.textContent = `${elapsedSeconds} sn`;
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'pj-coach-clear-btn';
    cancelBtn.textContent = 'İptal';
    cancelBtn.addEventListener('click', () => {
      activeController?.abort();
    });
    row.append(dot, txt, timer, cancelBtn);
    panel.appendChild(row);

    if (streamText.trim()) {
      const body = document.createElement('div');
      body.className = 'pj-insight-body';
      renderCoachAnswerSafely(body, streamText);
      panel.appendChild(body);
    }
  };

  const renderError = (errorText: string, forceRefresh: boolean) => {
    panel.hidden = false;
    panel.replaceChildren();
    const box = document.createElement('div');
    box.className = 'pj-insight-error';
    const p = document.createElement('p');
    p.textContent = errorText;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'pj-coach-retry-btn';
    retryBtn.textContent = 'Tekrar Dene';
    retryBtn.addEventListener('click', () => {
      void runAnalysis(forceRefresh);
    });
    box.append(p, retryBtn);
    panel.appendChild(box);
  };

  const renderResult = (text: string, fromCache: boolean) => {
    panel.hidden = false;
    panel.replaceChildren();

    const head = document.createElement('div');
    head.className = 'pj-insight-head';
    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
    const badge = document.createElement('span');
    badge.className = 'pj-badge-ai';
    badge.textContent = 'AI';
    const tag = document.createElement('span');
    tag.className = 'pj-insight-cache-tag';
    tag.textContent = fromCache ? 'Önbellekten (bu oturum)' : 'Az önce üretildi';
    left.append(badge, tag);

    const headBtns = document.createElement('div');
    headBtns.style.cssText = 'display:flex;align-items:center;gap:6px;';
    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'pj-coach-clear-btn';
    refreshBtn.textContent = 'Yenile';
    refreshBtn.addEventListener('click', () => {
      void runAnalysis(true);
    });
    headBtns.appendChild(refreshBtn);
    head.append(left, headBtns);

    const body = document.createElement('div');
    body.className = 'pj-insight-body';
    renderCoachAnswerSafely(body, text);

    const actions = document.createElement('div');
    actions.className = 'pj-insight-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'pj-coach-clear-btn';
    copyBtn.textContent = 'Kopyala';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard?.writeText(text);
        copyBtn.textContent = 'Kopyalandı';
        window.setTimeout(() => {
          copyBtn.textContent = 'Kopyala';
        }, 1600);
      } catch {
        copyBtn.textContent = 'Kopyalanamadı';
      }
    });
    actions.appendChild(copyBtn);

    if (options.actionLabel && options.onApplyAction) {
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'pj-coach-lesson-btn';
      applyBtn.textContent = options.actionLabel;
      const statusSpan = document.createElement('span');
      statusSpan.className = 'pj-coach-lesson-status';
      applyBtn.addEventListener('click', () => {
        try {
          const excerpt = extractLessonExcerpt(text, 320);
          const outcome = options.onApplyAction?.(excerpt, text);
          if (outcome && outcome.ok === false) {
            statusSpan.textContent = outcome.message || 'Eklenemedi.';
          } else {
            applyBtn.disabled = true;
            statusSpan.textContent = (outcome && outcome.message) || 'Eklendi.';
          }
        } catch {
          statusSpan.textContent = 'Ekleme sırasında hata oluştu.';
        }
      });
      actions.append(applyBtn, statusSpan);
    }

    const disclaimer = document.createElement('div');
    disclaimer.className = 'pj-insight-disclaimer';
    disclaimer.textContent = AI_INSIGHT_DISCLAIMER;

    panel.append(head, body, actions, disclaimer);
  };

  const runAnalysis = async (forceRefresh: boolean) => {
    if (!options.getCoachEnabled()) {
      renderConsentPrompt();
      return;
    }

    if (activeController) {
      activeController.abort();
    }
    const controller = new AbortController();
    activeController = controller;
    triggerBtn.disabled = true;
    elapsedSeconds = 0;
    stopTimer();
    if (typeof window !== 'undefined') {
      elapsedTimer = window.setInterval(() => {
        elapsedSeconds += 1;
        if (controller === activeController) {
          const tEl = panel.querySelector('.pj-coach-timer');
          if (tEl) tEl.textContent = `${elapsedSeconds} sn`;
        }
      }, 1000);
    }

    try {
      const req = options.buildRequest();
      const cacheKey = buildInsightCacheKey(
        options.mode,
        req.scopeKey,
        computeInsightDataHash(req.context)
      );
      if (!forceRefresh) {
        const hit = readCachedInsight(cacheKey);
        if (hit) {
          stopTimer();
          triggerBtn.disabled = false;
          renderResult(hit.text, true);
          return;
        }
      }

      renderLoading('');
      const result = await requestInsight({
        mode: options.mode,
        scopeKey: req.scopeKey,
        context: req.context,
        question: req.question,
        getCoachEnabled: options.getCoachEnabled,
        forceRefresh,
        signal: controller.signal,
        onChunk: (_delta, acc) => {
          if (controller === activeController) {
            renderLoading(acc);
          }
        },
      });

      if (controller !== activeController) return;
      if (!result.ok) {
        if (result.consentRequired) {
          renderConsentPrompt();
        } else {
          renderError(result.error, forceRefresh);
        }
      } else {
        renderResult(result.text, result.fromCache);
      }
    } catch {
      if (controller === activeController) {
        renderError('Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.', forceRefresh);
      }
    } finally {
      stopTimer();
      if (activeController === controller) {
        activeController = null;
        triggerBtn.disabled = false;
      }
    }
  };

  triggerBtn.addEventListener('click', () => {
    void runAnalysis(false);
  });

  const refreshFromCache = () => {
    if (!options.getCoachEnabled()) return;
    try {
      const req = options.buildRequest();
      const key = buildInsightCacheKey(
        options.mode,
        req.scopeKey,
        computeInsightDataHash(req.context)
      );
      const hit = readCachedInsight(key);
      if (hit) {
        renderResult(hit.text, true);
      }
    } catch {
      // Ignore cache read error
    }
  };

  if (options.autoShowCached) {
    refreshFromCache();
  }

  return { refreshFromCache };
}
