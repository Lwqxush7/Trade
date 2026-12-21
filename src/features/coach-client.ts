import { tryDeviceCoachReply } from './device-coach.ts';
import { buildLocalCoachReply } from './local-coach.ts';
import { COACH_CONSENT_SUMMARY, type CoachEnrichedSummary } from './coach-context.ts';
import { matchCoachTradeReferences } from './workspace-visuals.ts';

export interface CoachTradeCompact {
  pair: string;
  direction: string;
  result: string;
  pnl: number;
  rMultiple: number | null;
  strategy: string;
  tags: string[];
  session: string;
  datetime: string;
  disciplineScore: number | null;
  notes: string;
}

export type CoachMode = 'chat' | 'plan' | 'review' | 'weekly' | 'trade';

export interface CoachRequestPayload {
  consent: boolean;
  mode?: CoachMode;
  question: string;
  summary: {
    totalTrades: number;
    winRate: string | number;
    netPnl: number;
    profitFactor: string | number;
    avgRR: string | number;
    expectancy: number;
    currency: string;
    propAccountName?: string;
    propHealthLabel?: string;
    dateRangeLabel?: string;
    analyzedRange?: CoachEnrichedSummary['analyzedRange'];
    activeFilters?: CoachEnrichedSummary['activeFilters'];
    streaksAndDrawdown?: CoachEnrichedSummary['streaksAndDrawdown'];
    propRules?: CoachEnrichedSummary['propRules'];
    strategyBreakdown?: CoachEnrichedSummary['strategyBreakdown'];
    sessionBreakdown?: CoachEnrichedSummary['sessionBreakdown'];
    pairBreakdown?: CoachEnrichedSummary['pairBreakdown'];
    tagBreakdown?: CoachEnrichedSummary['tagBreakdown'];
    disciplineStats?: CoachEnrichedSummary['disciplineStats'];
  };
  recentTrades: CoachTradeCompact[];
}

export type CoachDomBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'list'; items: string[] };

export interface CoachContextMeta {
  closedCount: number;
  analyzedCount: number;
  dateRangeLabel: string;
  propAccountLabel: string;
  hasPropAccount?: boolean;
}

export const COACH_QUICK_PROMPTS: ReadonlyArray<string> = [
  'Seçili aralıktaki en büyük hatam ne?',
  'Hangi strateji + seans en kârlı?',
  'Prop hesap drawdown riskim nasıl?',
  "Disiplin puanım P&L'i nasıl etkiliyor?",
];

export type CoachAuditModeKey =
  | 'performance'
  | 'risk'
  | 'strategy'
  | 'discipline'
  | 'weekly'
  | 'pattern';

export interface CoachAuditModeDef {
  key: CoachAuditModeKey;
  label: string;
  prompt: string;
}

export const COACH_AUDIT_MODES: ReadonlyArray<CoachAuditModeDef> = [
  {
    key: 'performance',
    label: 'Performans',
    prompt: 'Genel performansımı (kazanma oranı, kâr faktörü, beklenti ve son işlemler) denetle ve ilk 3 aksiyonu yaz.',
  },
  {
    key: 'risk',
    label: 'Risk',
    prompt: 'Drawdown, ardışık kayıp ve prop günlük limit riskimi denetle; sermaye koruma için somut limit öner.',
  },
  {
    key: 'strategy',
    label: 'Strateji',
    prompt: 'Strateji + parite + seans kırılımımda en yüksek ve en düşük verimli kombinasyonları çıkar.',
  },
  {
    key: 'discipline',
    label: 'Disiplin',
    prompt: 'Disiplin puanım, kural uyumu ve duygu/hata etiketlerimin P&L üzerindeki etkisini analiz et.',
  },
  {
    key: 'weekly',
    label: 'Haftalık İnceleme',
    prompt: 'Son 7 gün ve haftalık hedeflerime göre haftalık performans incelemesi ve gelecek hafta odak planı çıkar.',
  },
  {
    key: 'pattern',
    label: 'İşlem Örüntüsü',
    prompt: 'Kayıp ve kazanç işlemlerimdeki tekrarlayan giriş/çıkış ve zamanlama örüntülerini tespit et.',
  },
];

export const COACH_HISTORY_SESSION_KEY = 'pj_coach_session_history_v1';
export const CLIENT_COACH_TIMEOUT_MS = 60_000;
const COACH_MAX_SESSION_MESSAGES = 10;
const COACH_RESPONSE_CACHE_MAX = 12;
const coachResponseCache = new Map<string, { text: string; cachedAt: number }>();

function buildCoachCacheKey(question: string, payload: CoachRequestPayload): string {
  const s = payload?.summary;
  const sig = `${s?.totalTrades || 0}|${s?.netPnl || 0}|${s?.dateRangeLabel || ''}|${s?.propAccountName || ''}|${payload?.recentTrades?.length || 0}`;
  return `${question.trim().toLowerCase()}::${sig}`;
}

export function buildContextCoachPrompts(ctx: {
  closedCount: number;
  hasPropAccount: boolean;
  dateRangeLabel?: string;
}): string[] {
  if (ctx.closedCount <= 0) {
    return [
      'İlk işlemimi günlüğe girerken hangi alanları doldurmalıyım?',
      'Prop hesap kurallarımı ve risk limitimi nasıl ayarlamalıyım?',
      'Strateji kontrol listemi nasıl oluşturmalıyım?',
    ];
  }
  const hasScopedRange = Boolean(ctx.dateRangeLabel && ctx.dateRangeLabel !== 'Tüm Zamanlar');
  const rangePrefix = hasScopedRange ? `${ctx.dateRangeLabel} içinde ` : 'Seçili aralıkta ';
  const prompts: string[] = [
    `${rangePrefix}en büyük hatam ne?`,
    `${rangePrefix}hangi strateji ve seans en kârlı?`,
  ];
  if (ctx.hasPropAccount) {
    prompts.push('Prop hesap drawdown ve günlük limit riskim nasıl?');
  }
  prompts.push(`${rangePrefix}disiplin puanım P&L'i nasıl etkiliyor?`);
  return prompts;
}

export function buildCoachFollowupPrompts(answerText: string): string[] {
  const txt = String(answerText || '');
  if (/drawdown|günlük\s*kayıp|limit|ihl[aâ]l/i.test(txt)) {
    return [
      'Drawdown baskısını azaltmak için yarın uygulayacağım tek somut kural ne olmalı?',
      'Bu hafta sadece en kârlı tek setup ve seansa odaklanırsam ne değişir?',
    ];
  }
  if (/fomo|intikam|erken\s*çıkış|hata|disiplin|sabır|tilt/i.test(txt)) {
    return [
      'Bunu yarınki seans öncesi kontrol listeme 1 kural olarak nasıl yazayım?',
      'En maliyetli tek hatamı durdurmak için seans içi hangi durdurma kuralını koymalıyım?',
    ];
  }
  return [
    'Bunu yarınki kuralıma nasıl çeviririm?',
    'Verilerimdeki en riskli tek noktaya odaklanıp somut aksiyon öner',
  ];
}

export function extractLessonExcerpt(answerText: string, maxLen = 280): string {
  const plain = String(answerText || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*•]\s+/gm, '• ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  if (plain.length <= maxLen) return plain;
  const cut = plain.slice(0, Math.max(40, maxLen - 1));
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function buildCoachRequestPayload(
  input: {
    trades: ReadonlyArray<Record<string, unknown>>;
    summary: Record<string, unknown>;
    currency?: string;
    propAccountName?: string;
    propHealthLabel?: string;
    dateRangeLabel?: string;
  },
  question: string,
  consent: boolean
): CoachRequestPayload {
  const cleanQ = String(question || '').trim().slice(0, 500);
  const sorted = [...(input.trades || [])]
    .filter((t) => t && typeof t === 'object')
    .sort((a, b) => String(b.datetime || '').localeCompare(String(a.datetime || '')))
    .slice(0, 60);

  const recentTrades: CoachTradeCompact[] = sorted.map((t) => {
    const rawTags = Array.isArray(t.tags) ? t.tags : [];
    const tags = rawTags
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .slice(0, 8);
    const rawNote = String(t.notes || '').replace(/\s+/g, ' ').trim();
    const rVal =
      t.rMultiple !== null &&
      t.rMultiple !== undefined &&
      t.rMultiple !== '' &&
      Number.isFinite(Number(t.rMultiple))
        ? Math.round(Number(t.rMultiple) * 100) / 100
        : null;
    const discVal =
      t.disciplineScore !== null &&
      t.disciplineScore !== undefined &&
      Number.isFinite(Number(t.disciplineScore))
        ? Math.round(Number(t.disciplineScore))
        : null;

    return {
      pair: String(t.pair || '').trim().slice(0, 20),
      direction: String(t.direction || '').trim().slice(0, 12),
      result: String(t.result || '').trim().slice(0, 12),
      pnl: Math.round((Number(t.pnl) || 0) * 100) / 100,
      rMultiple: rVal,
      strategy: String(t.strategy || '').trim().slice(0, 48),
      tags,
      session: String(t.session || '').trim().slice(0, 24),
      datetime: String(t.datetime || '').trim().slice(0, 24),
      disciplineScore: discVal,
      notes: rawNote.slice(0, 200),
    };
  });

  const s = (input.summary || {}) as Record<string, any>;
  const summaryOut: CoachRequestPayload['summary'] = {
    totalTrades: Number(s.totalTrades) || 0,
    winRate: typeof s.winRate === 'number' || typeof s.winRate === 'string' ? s.winRate : '0',
    netPnl: Math.round((Number(s.netPnl) || 0) * 100) / 100,
    profitFactor:
      typeof s.profitFactor === 'number' || typeof s.profitFactor === 'string'
        ? s.profitFactor
        : '0',
    avgRR: typeof s.avgRR === 'number' || typeof s.avgRR === 'string' ? s.avgRR : '0',
    expectancy: Math.round((Number(s.expectancy) || 0) * 100) / 100,
    currency: String(input.currency || s.currency || '$').slice(0, 4),
    propAccountName: input.propAccountName
      ? String(input.propAccountName).slice(0, 80)
      : (typeof s.propAccountName === 'string' ? s.propAccountName.slice(0, 80) : undefined),
    propHealthLabel: input.propHealthLabel
      ? String(input.propHealthLabel).slice(0, 120)
      : (typeof s.propHealthLabel === 'string' ? s.propHealthLabel.slice(0, 120) : undefined),
    dateRangeLabel: input.dateRangeLabel
      ? String(input.dateRangeLabel).slice(0, 60)
      : (typeof s.dateRangeLabel === 'string' ? s.dateRangeLabel.slice(0, 60) : undefined),
  };

  if (s.analyzedRange && typeof s.analyzedRange === 'object') {
    summaryOut.analyzedRange = s.analyzedRange;
  }
  if (s.activeFilters && typeof s.activeFilters === 'object') {
    summaryOut.activeFilters = s.activeFilters;
  }
  if (s.streaksAndDrawdown && typeof s.streaksAndDrawdown === 'object') {
    summaryOut.streaksAndDrawdown = s.streaksAndDrawdown;
  }
  if (s.propRules && typeof s.propRules === 'object') {
    summaryOut.propRules = s.propRules;
  }
  if (Array.isArray(s.strategyBreakdown)) {
    summaryOut.strategyBreakdown = s.strategyBreakdown.slice(0, 8);
  }
  if (Array.isArray(s.sessionBreakdown)) {
    summaryOut.sessionBreakdown = s.sessionBreakdown.slice(0, 6);
  }
  if (Array.isArray(s.pairBreakdown)) {
    summaryOut.pairBreakdown = s.pairBreakdown.slice(0, 8);
  }
  if (Array.isArray(s.tagBreakdown)) {
    summaryOut.tagBreakdown = s.tagBreakdown.slice(0, 8);
  }
  if (s.disciplineStats && typeof s.disciplineStats === 'object') {
    summaryOut.disciplineStats = s.disciplineStats;
  }

  return {
    consent: consent === true,
    question: cleanQ,
    summary: summaryOut,
    recentTrades,
  };
}

export function parseSafeCoachBlocks(text: string): CoachDomBlock[] {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: CoachDomBlock[] = [];
  let listBuf: string[] = [];

  const flushList = () => {
    if (listBuf.length > 0) {
      blocks.push({ type: 'list', items: listBuf });
      listBuf = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    const stripInlineCode = (s: string) => s.replace(/`([^`]+)`/g, '$1');
    if (/^#{1,4}\s+/.test(line)) {
      flushList();
      blocks.push({
        type: 'heading',
        text: stripInlineCode(line.replace(/^#{1,4}\s+/, '')).replace(/\*\*(.+?)\*\*/g, '$1'),
      });
    } else if (/^[-*•]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      const itemText = stripInlineCode(line.replace(/^(?:[-*•]|\d+[.)])\s+/, ''));
      if (itemText) listBuf.push(itemText);
    } else {
      flushList();
      blocks.push({ type: 'paragraph', text: stripInlineCode(line) });
    }
  }
  flushList();
  return blocks;
}

function appendInlineBoldSafely(parent: HTMLElement, rawText: string): void {
  const parts = String(rawText || '').split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      parent.appendChild(strong);
    } else {
      parent.appendChild(document.createTextNode(part));
    }
  }
}

export function renderCoachAnswerSafely(container: HTMLElement, markdownText: string): void {
  container.replaceChildren();
  const blocks = parseSafeCoachBlocks(markdownText);
  if (blocks.length === 0) {
    const p = document.createElement('p');
    p.textContent = 'Koç yanıtı boş döndü.';
    container.appendChild(p);
    return;
  }
  for (const b of blocks) {
    if (b.type === 'heading') {
      const h = document.createElement('p');
      h.className = 'pj-coach-heading';
      const strong = document.createElement('strong');
      strong.textContent = b.text;
      h.appendChild(strong);
      container.appendChild(h);
    } else if (b.type === 'list') {
      const ul = document.createElement('ul');
      for (const item of b.items) {
        const li = document.createElement('li');
        appendInlineBoldSafely(li, item);
        ul.appendChild(li);
      }
      container.appendChild(ul);
    } else {
      const p = document.createElement('p');
      appendInlineBoldSafely(p, b.text);
      container.appendChild(p);
    }
  }
}

export interface ParsedSseFrame {
  event: string;
  data: string;
}

export function extractSseFrames(buffer: string): {
  frames: ParsedSseFrame[];
  remainder: string;
} {
  const normalized = String(buffer || '').replace(/\r\n/g, '\n');
  const rawBlocks = normalized.split('\n\n');
  const remainder = rawBlocks.pop() ?? '';
  const frames: ParsedSseFrame[] = [];
  for (const block of rawBlocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim() || 'message';
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    frames.push({ event: eventName, data: dataLines.join('\n') });
  }
  return { frames, remainder };
}

export function parseCoachHttpBody(
  rawText: string,
  contentType: string
): { isJson: boolean; data: Record<string, unknown> | null; isHtml: boolean } {
  const trimmed = String(rawText || '').trim();
  const looksHtml =
    contentType.toLowerCase().includes('text/html') ||
    trimmed.startsWith('<!') ||
    /^<(html|head|body|div)\b/i.test(trimmed);
  if (!trimmed) {
    return { isJson: false, data: null, isHtml: looksHtml };
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return { isJson: true, data: parsed as Record<string, unknown>, isHtml: false };
    }
  } catch {
    // JSON parse failed
  }
  return { isJson: false, data: null, isHtml: looksHtml };
}

export interface CoachDrawerDeps {
  getCoachEnabled: () => boolean;
  enableCoachOptIn: () => void;
  buildContextPayload: (question: string) => CoachRequestPayload;
  getContextMeta?: () => CoachContextMeta;
  getReferenceTrades?: () => ReadonlyArray<any>;
  onOpenTradeDetail?: (tradeId: string) => void;
  saveToDailyLesson?: (excerpt: string) => {
    ok: boolean;
    dateKey: string;
    message: string;
    isDemo?: boolean;
  };
}

export interface CoachChatEntry {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  loading?: boolean;
  retryQuestion?: string;
  retryAfterSec?: number;
  lessonAddedDate?: string;
}

interface CoachDomRefs {
  backdrop: HTMLElement;
  drawer: HTMLElement;
  body: HTMLElement;
  consentBox: HTMLElement;
  consentBtn: HTMLButtonElement;
  activeArea: HTMLElement;
  metaStrip: HTMLElement;
  modeRow: HTMLElement;
  chipsWrap: HTMLElement;
  feedEl: HTMLElement;
  emptyHint: HTMLElement;
  foot: HTMLElement;
  qInput: HTMLTextAreaElement;
  noteHint: HTMLElement;
  clearChatBtn: HTMLButtonElement;
  cancelBtn: HTMLButtonElement;
  sendBtn: HTMLButtonElement;
}

const coachState: {
  messages: CoachChatEntry[];
  isLoading: boolean;
  activeMode: CoachAuditModeKey | null;
  activeController: AbortController | null;
  activeTimedOut: boolean;
  elapsedSeconds: number;
  elapsedTimerId: number | null;
  retryTimerId: number | null;
  retryUntilMs: number;
  lastFocusedBeforeOpen: HTMLElement | null;
  unread: boolean;
  deps: CoachDrawerDeps | null;
  dom: CoachDomRefs | null;
  globalListenersBound: boolean;
  hydratedFromSession: boolean;
} = {
  messages: [],
  isLoading: false,
  activeMode: null,
  activeController: null,
  activeTimedOut: false,
  elapsedSeconds: 0,
  elapsedTimerId: null,
  retryTimerId: null,
  retryUntilMs: 0,
  lastFocusedBeforeOpen: null,
  unread: false,
  deps: null,
  dom: null,
  globalListenersBound: false,
  hydratedFromSession: false,
};

function loadSessionCoachHistory(): void {
  if (coachState.hydratedFromSession) return;
  coachState.hydratedFromSession = true;
  if (typeof sessionStorage === 'undefined') return;
  try {
    const raw = sessionStorage.getItem(COACH_HISTORY_SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    coachState.messages = parsed
      .filter(
        (m): m is CoachChatEntry =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant' || m.role === 'error') &&
          typeof m.text === 'string'
      )
      .slice(-COACH_MAX_SESSION_MESSAGES)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        retryQuestion: typeof m.retryQuestion === 'string' ? m.retryQuestion : undefined,
      }));
  } catch {
    // Oturum geçmişi okunamazsa sessizce temiz başla
  }
}

function persistSessionCoachHistory(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const persistable = coachState.messages
      .filter((m) => !m.loading && m.text.trim().length > 0)
      .slice(-COACH_MAX_SESSION_MESSAGES)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        retryQuestion: m.retryQuestion,
      }));
    if (persistable.length === 0) {
      sessionStorage.removeItem(COACH_HISTORY_SESSION_KEY);
    } else {
      sessionStorage.setItem(COACH_HISTORY_SESSION_KEY, JSON.stringify(persistable));
    }
  } catch {
    // sessionStorage yazım hatalarını yut
  }
}

function stopElapsedTimer(): void {
  if (coachState.elapsedTimerId !== null && typeof window !== 'undefined') {
    window.clearInterval(coachState.elapsedTimerId);
    coachState.elapsedTimerId = null;
  }
}

function stopRetryTimer(): void {
  if (coachState.retryTimerId !== null && typeof window !== 'undefined') {
    window.clearInterval(coachState.retryTimerId);
    coachState.retryTimerId = null;
  }
  coachState.retryUntilMs = 0;
}

function getRetryCooldownRemainingSec(): number {
  if (!coachState.retryUntilMs) return 0;
  return Math.max(0, Math.ceil((coachState.retryUntilMs - Date.now()) / 1000));
}

function setHeaderUnread(unread: boolean): void {
  coachState.unread = unread;
  if (typeof document === 'undefined') return;
  const headerBtn = document.getElementById('pjCoachHeaderBtn');
  if (!headerBtn) return;
  headerBtn.classList.toggle('has-unread', unread);
  if (unread) {
    headerBtn.setAttribute('data-unread', 'true');
  } else {
    headerBtn.removeAttribute('data-unread');
  }
}

function scrollFeedToBottom(): void {
  const dom = coachState.dom;
  if (!dom) return;
  const scrollFn = () => {
    dom.body.scrollTop = dom.body.scrollHeight;
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(scrollFn);
  } else {
    scrollFn();
  }
}

function syncLoadingControls(): void {
  const dom = coachState.dom;
  if (!dom) return;
  const loading = coachState.isLoading;
  dom.sendBtn.disabled = loading;
  dom.sendBtn.textContent = loading ? 'Hazırlanıyor...' : 'Analiz İste';
  dom.cancelBtn.hidden = !loading;
  dom.clearChatBtn.hidden = coachState.messages.length === 0 || loading;
  dom.modeRow.querySelectorAll('button').forEach((btn) => {
    (btn as HTMLButtonElement).disabled = loading;
  });
  dom.chipsWrap.querySelectorAll('button').forEach((btn) => {
    (btn as HTMLButtonElement).disabled = loading;
  });
}

function renderContextMetaAndChips(): void {
  const dom = coachState.dom;
  const deps = coachState.deps;
  if (!dom || !deps) return;

  const meta: CoachContextMeta = deps.getContextMeta
    ? deps.getContextMeta()
    : {
        closedCount: 0,
        analyzedCount: 0,
        dateRangeLabel: 'Tüm Zamanlar',
        propAccountLabel: 'Genel Bakış',
        hasPropAccount: false,
      };

  dom.metaStrip.replaceChildren();
  const labelStrong = document.createElement('strong');
  labelStrong.textContent = 'Bu analiz neye dayanıyor: ';
  const labelText = document.createElement('span');
  if (meta.closedCount > 0) {
    labelText.textContent = `Toplu özet (${meta.closedCount} işlem) + son ${meta.analyzedCount} detay · ${meta.dateRangeLabel} · ${meta.propAccountLabel}`;
  } else {
    labelText.textContent = `Henüz kapalı işlem yok · ${meta.dateRangeLabel} · Örnek rehberlik modu`;
  }
  dom.metaStrip.append(labelStrong, labelText);

  const dynamicPrompts = buildContextCoachPrompts({
    closedCount: meta.closedCount,
    hasPropAccount: Boolean(meta.hasPropAccount),
    dateRangeLabel: meta.dateRangeLabel,
  });

  dom.modeRow.replaceChildren();
  for (const mode of COACH_AUDIT_MODES) {
    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = `pj-coach-mode-btn${coachState.activeMode === mode.key ? ' active' : ''}`;
    modeBtn.textContent = mode.label;
    modeBtn.disabled = coachState.isLoading;
    modeBtn.addEventListener('click', () => {
      if (!coachState.dom || coachState.isLoading) return;
      coachState.activeMode = mode.key;
      renderContextMetaAndChips();
      coachState.dom.qInput.value = mode.prompt;
      askCoach(mode.prompt);
    });
    dom.modeRow.appendChild(modeBtn);
  }

  dom.chipsWrap.replaceChildren();
  for (const promptText of dynamicPrompts) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'pj-coach-chip';
    chip.textContent = promptText;
    chip.disabled = coachState.isLoading;
    chip.addEventListener('click', () => {
      if (!coachState.dom) return;
      coachState.dom.qInput.value = promptText;
      askCoach(promptText);
    });
    dom.chipsWrap.appendChild(chip);
  }

  if (coachState.messages.length === 0) {
    dom.emptyHint.textContent =
      meta.closedCount > 0
        ? 'Hazır bir soru seçin veya aşağıdan kendi performans sorunuzu yazın.'
        : 'Henüz analiz edilecek kapalı işlemin yok. Yukarıdaki başlangıç sorularını sorabilir veya önce İşlem Günlüğü sekmesinden işlem ekleyebilirsin.';
  }
}

export function renderThread(): void {
  const dom = coachState.dom;
  if (!dom) return;

  syncLoadingControls();
  dom.feedEl.replaceChildren();

  if (coachState.messages.length === 0) {
    dom.feedEl.appendChild(dom.emptyHint);
    return;
  }

  const remainingCooldown = getRetryCooldownRemainingSec();
  let lastDoneAssistantId = '';
  for (let i = coachState.messages.length - 1; i >= 0; i--) {
    const m = coachState.messages[i];
    if (m.role === 'assistant' && !m.loading && m.text.trim()) {
      lastDoneAssistantId = m.id;
      break;
    }
  }

  for (const entry of coachState.messages) {
    const row = document.createElement('div');
    row.className = `pj-coach-msg pj-coach-msg-${entry.role}`;

    if (entry.role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'pj-coach-user-bubble';
      bubble.textContent = entry.text;
      row.appendChild(bubble);
    } else if (entry.role === 'error') {
      const bubble = document.createElement('div');
      bubble.className = 'pj-coach-answer pj-coach-error-bubble';
      const p = document.createElement('p');
      p.textContent = entry.text;
      bubble.appendChild(p);
      if (entry.retryQuestion) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'pj-coach-retry-btn';
        const isLastError = entry === coachState.messages[coachState.messages.length - 1];
        const secLeft = isLastError ? remainingCooldown : 0;
        retryBtn.textContent = secLeft > 0 ? `Tekrar dene (${secLeft} sn)` : 'Tekrar dene';
        retryBtn.disabled = coachState.isLoading || secLeft > 0;
        retryBtn.addEventListener('click', () => {
          if (entry.retryQuestion) askCoach(entry.retryQuestion);
        });
        bubble.appendChild(retryBtn);
      }
      row.appendChild(bubble);
    } else {
      const bubble = document.createElement('div');
      bubble.className = 'pj-coach-answer';
      if (entry.loading && !entry.text) {
        const waitBox = document.createElement('div');
        waitBox.className = 'pj-coach-thinking';
        const dotSpan = document.createElement('span');
        dotSpan.className = 'pj-coach-dots';
        dotSpan.setAttribute('aria-hidden', 'true');
        const waitText = document.createElement('span');
        waitText.textContent = 'Koç yanıtı hazırlıyor (genelde 10–25 sn)';
        const timerBadge = document.createElement('span');
        timerBadge.className = 'pj-coach-timer pj-tabular';
        timerBadge.textContent = `${coachState.elapsedSeconds} sn`;
        waitBox.append(dotSpan, waitText, timerBadge);
        bubble.appendChild(waitBox);
      } else {
        const answerBody = document.createElement('div');
        renderCoachAnswerSafely(answerBody, entry.text);
        bubble.appendChild(answerBody);
        if (entry.loading) {
          const streamingHint = document.createElement('span');
          streamingHint.className = 'pj-coach-stream-cursor pj-coach-timer';
          streamingHint.textContent = ` ··· (${coachState.elapsedSeconds} sn)`;
          bubble.appendChild(streamingHint);
        } else if (entry.text.trim()) {
          const refPool = coachState.deps?.getReferenceTrades
            ? coachState.deps.getReferenceTrades()
            : ((typeof window !== 'undefined'
                ? (window as unknown as { __pjAppBridge?: { getAllTrades?: () => any[] } }).__pjAppBridge?.getAllTrades?.()
                : []) || []);
          const matchedRefs = matchCoachTradeReferences(entry.text, refPool, 4);
          if (matchedRefs.length > 0) {
            const refsWrap = document.createElement('div');
            refsWrap.className = 'pj-coach-trade-refs';
            const refTitle = document.createElement('span');
            refTitle.className = 'pj-coach-trade-ref-lbl';
            refTitle.textContent = 'İlgili İşlemler:';
            refsWrap.appendChild(refTitle);
            for (const ref of matchedRefs) {
              const refBtn = document.createElement('button');
              refBtn.type = 'button';
              refBtn.className = 'pj-coach-trade-ref-chip';
              const sign = ref.pnl >= 0 ? '+' : '';
              refBtn.textContent = `${ref.pair}${ref.dateKey ? ` · ${ref.dateKey.slice(5)}` : ''} (${sign}$${ref.pnl.toFixed(0)})`;
              refBtn.addEventListener('click', () => {
                closeCoachDrawer();
                if (coachState.deps?.onOpenTradeDetail) {
                  coachState.deps.onOpenTradeDetail(ref.id);
                } else if (typeof window !== 'undefined') {
                  const fn = (window as unknown as { openTradeDetail?: (id: string) => void }).openTradeDetail;
                  if (typeof fn === 'function') fn(ref.id);
                }
              });
              refsWrap.appendChild(refBtn);
            }
            bubble.appendChild(refsWrap);
          }

          if (coachState.deps?.saveToDailyLesson) {
            const actionRow = document.createElement('div');
            actionRow.className = 'pj-coach-answer-actions';
            const lessonBtn = document.createElement('button');
            lessonBtn.type = 'button';
            lessonBtn.className = 'pj-coach-lesson-btn';
            const statusSpan = document.createElement('span');
            statusSpan.className = 'pj-coach-lesson-status';
            if (entry.lessonAddedDate) {
              lessonBtn.textContent = `Derse eklendi (${entry.lessonAddedDate})`;
              lessonBtn.disabled = true;
            } else {
              lessonBtn.textContent = 'Derse ekle';
            }
            lessonBtn.addEventListener('click', () => {
              if (!coachState.deps?.saveToDailyLesson) return;
              const excerpt = extractLessonExcerpt(entry.text);
              if (!excerpt) return;
              try {
                const res = coachState.deps.saveToDailyLesson(excerpt);
                if (res.ok) {
                  entry.lessonAddedDate = res.dateKey;
                  lessonBtn.textContent = `Derse eklendi (${res.dateKey})`;
                  lessonBtn.disabled = true;
                  statusSpan.textContent = res.message;
                  persistSessionCoachHistory();
                } else {
                  statusSpan.textContent = res.message || 'Ders eklenemedi.';
                }
              } catch {
                statusSpan.textContent = 'Günlük plan dersine eklenirken hata oluştu.';
              }
            });
            actionRow.append(lessonBtn, statusSpan);
            bubble.appendChild(actionRow);
          }

          if (entry.id === lastDoneAssistantId) {
            const followups = buildCoachFollowupPrompts(entry.text);
            const fRow = document.createElement('div');
            fRow.className = 'pj-coach-followup-row';
            for (const q of followups) {
              const chip = document.createElement('button');
              chip.type = 'button';
              chip.className = 'pj-coach-followup-chip';
              chip.textContent = q;
              chip.disabled = coachState.isLoading;
              chip.addEventListener('click', () => askCoach(q));
              fRow.appendChild(chip);
            }
            bubble.appendChild(fRow);
          }
        }
      }
      row.appendChild(bubble);
    }
    dom.feedEl.appendChild(row);
  }

  scrollFeedToBottom();
}

function syncBodyState(): void {
  const dom = coachState.dom;
  const deps = coachState.deps;
  if (!dom || !deps) return;
  const enabled = deps.getCoachEnabled();
  dom.consentBox.style.display = enabled ? 'none' : 'block';
  dom.activeArea.style.display = enabled ? 'flex' : 'none';
  dom.foot.style.display = enabled ? 'flex' : 'none';
  if (enabled) {
    renderContextMetaAndChips();
    renderThread();
  }
}

export function clearCoachHistory(): void {
  if (coachState.activeController) {
    coachState.activeTimedOut = false;
    coachState.activeController.abort();
    coachState.activeController = null;
  }
  stopElapsedTimer();
  stopRetryTimer();
  coachState.isLoading = false;
  coachState.elapsedSeconds = 0;
  coachState.messages = [];
  setHeaderUnread(false);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(COACH_HISTORY_SESSION_KEY);
    } catch {
      // Yut
    }
  }
  if (coachState.dom) {
    renderContextMetaAndChips();
    renderThread();
  }
}

function openCoachDrawer(): void {
  const dom = coachState.dom;
  const deps = coachState.deps;
  if (!dom || !deps) return;
  coachState.lastFocusedBeforeOpen =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setHeaderUnread(false);
  syncBodyState();
  dom.backdrop.classList.add('active');
  dom.drawer.classList.add('active');
  scrollFeedToBottom();
  window.setTimeout(() => {
    if (deps.getCoachEnabled()) {
      dom.qInput.focus();
    } else {
      dom.consentBtn.focus();
    }
  }, 10);
}

function closeCoachDrawer(): void {
  const dom = coachState.dom;
  if (!dom) return;
  dom.backdrop.classList.remove('active');
  dom.drawer.classList.remove('active');
  if (coachState.lastFocusedBeforeOpen && document.contains(coachState.lastFocusedBeforeOpen)) {
    coachState.lastFocusedBeforeOpen.focus();
    coachState.lastFocusedBeforeOpen = null;
  }
}

function startRetryCountdown(seconds: number): void {
  stopRetryTimer();
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  coachState.retryUntilMs = Date.now() + Math.ceil(seconds) * 1000;
  coachState.retryTimerId = window.setInterval(() => {
    if (getRetryCooldownRemainingSec() <= 0) {
      stopRetryTimer();
    }
    renderThread();
  }, 1000);
}

export type CoachStreamRequestResult =
  | {
      ok: true;
      text: string;
      modelUsed?: string;
      elapsedMs?: number;
    }
  | {
      ok: false;
      error: string;
      status?: number;
      retryAfterSec?: number;
      cancelled?: boolean;
      timedOut?: boolean;
    };

export async function executeCoachStreamRequest(opts: {
  payload: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  search?: string;
  onChunk?: (delta: string, accumulated: string) => void;
}): Promise<CoachStreamRequestResult> {
  const timeoutMs = opts.timeoutMs ?? CLIENT_COACH_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  if (opts.signal) {
    if (opts.signal.aborted) {
      return { ok: false, error: 'Analiz isteği iptal edildi.', cancelled: true };
    }
    opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

  try {
    const searchStr =
      opts.search !== undefined
        ? opts.search
        : typeof window !== 'undefined'
          ? window.location.search
          : '';
    const urlParams = new URLSearchParams(searchStr);
    const qs = new URLSearchParams();
    qs.set('stream', '1');
    if (urlParams.get('coachMock') === '1') qs.set('coachMock', '1');
    if (urlParams.get('coachMockError') === '1') qs.set('coachMockError', '1');
    const coachEndpoint = `/api/coach?${qs.toString()}`;

    const res = await fetch(coachEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      body: JSON.stringify(opts.payload),
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      const rawErrText = await res.text().catch(() => '');
      const parsedBody = parseCoachHttpBody(rawErrText, contentType);
      const retryAfterRaw = res.headers.get('retry-after');
      const retryAfterSec = retryAfterRaw ? parseInt(retryAfterRaw, 10) : NaN;

      let fallbackErr = 'AI Koç şu anda yanıt üretemedi. Lütfen tekrar deneyin.';
      if (parsedBody.isHtml || (!parsedBody.isJson && rawErrText.trim())) {
        fallbackErr = `Sunucudan beklenmeyen bir yanıt alındı (${res.status}). Bağlantıyı kontrol edip tekrar deneyin.`;
      } else if (res.status === 429) {
        fallbackErr =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? `Kısa sürede çok fazla koçluk isteği gönderildi. Lütfen ${retryAfterSec} saniye bekleyip tekrar deneyin.`
            : 'Kısa sürede çok fazla koçluk isteği gönderildi. Birkaç saniye bekleyip tekrar deneyin.';
      } else if (res.status === 413) {
        fallbackErr = 'Gönderilen analiz özeti boyut sınırını (200 KB) aştı. Filtre uygulayıp tekrar deneyin.';
      } else if (res.status === 503) {
        fallbackErr = 'Yapay zekâ servisi şu an geçici olarak yoğun. Birkaç saniye sonra tekrar deneyin.';
      } else if (res.status === 504 || res.status === 408) {
        fallbackErr = 'Koç yanıtı zamanında hazırlanamadı, lütfen tekrar deneyin.';
      }

      const apiErrMsg =
        parsedBody.isJson && typeof parsedBody.data?.error === 'string' && parsedBody.data.error
          ? parsedBody.data.error
          : fallbackErr;

      return {
        ok: false,
        error: apiErrMsg,
        status: res.status,
        retryAfterSec: Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec : undefined,
      };
    }

    if (contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let streamError = '';
      let doneAdvice = '';
      let modelUsed: string | undefined;
      let elapsedMs: number | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = extractSseFrames(buffer);
        buffer = parsed.remainder;
        for (const frame of parsed.frames) {
          if (!frame.data) continue;
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(frame.data) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (frame.event === 'chunk' && typeof json.text === 'string') {
            accumulated += json.text;
            opts.onChunk?.(json.text, accumulated);
          } else if (frame.event === 'done') {
            if (typeof json.advice === 'string') doneAdvice = json.advice;
            if (typeof json.modelUsed === 'string') modelUsed = json.modelUsed;
            if (typeof json.elapsedMs === 'number') elapsedMs = json.elapsedMs;
          } else if (frame.event === 'error' && typeof json.error === 'string') {
            streamError = json.error;
          }
        }
      }

      if (streamError) {
        return { ok: false, error: streamError };
      }
      const finalText = doneAdvice.trim() || accumulated.trim();
      if (!finalText) {
        return { ok: false, error: 'Koç yanıtı boş döndü. Lütfen tekrar deneyin.' };
      }
      return { ok: true, text: finalText, modelUsed, elapsedMs };
    }

    const rawOkText = await res.text().catch(() => '');
    const parsedOk = parseCoachHttpBody(rawOkText, contentType);
    if (!parsedOk.isJson || parsedOk.isHtml) {
      return {
        ok: false,
        error: 'Sunucu JSON yerine beklenmeyen bir yanıt döndürdü. Lütfen tekrar deneyin.',
      };
    }
    const advice = String(parsedOk.data?.advice || '').trim();
    if (!advice) {
      return { ok: false, error: 'Koç yanıtı boş döndü. Lütfen tekrar deneyin.' };
    }
    return {
      ok: true,
      text: advice,
      modelUsed: typeof parsedOk.data?.modelUsed === 'string' ? parsedOk.data.modelUsed : undefined,
      elapsedMs: typeof parsedOk.data?.elapsedMs === 'number' ? parsedOk.data.elapsedMs : undefined,
    };
  } catch (err: unknown) {
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') || controller.signal.aborted;
    if (isAbort && !timedOut) {
      return { ok: false, error: 'Analiz isteği iptal edildi.', cancelled: true };
    }
    if (isAbort && timedOut) {
      return {
        ok: false,
        error: 'Koç yanıtı 60 sn içinde tamamlanamadı. Kısa bir soru veya daha dar bir filtre ile tekrar deneyin.',
        timedOut: true,
      };
    }
    return {
      ok: false,
      error: 'Sunucuya bağlanılamadı. İnternet veya sunucu durumunu kontrol edip tekrar deneyin.',
    };
  } finally {
    clearTimeout(timeoutId as ReturnType<typeof setTimeout>);
    if (opts.signal) {
      opts.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function askCoach(questionText: string): Promise<void> {
  const dom = coachState.dom;
  const deps = coachState.deps;
  if (!dom || !deps) return;

  const cleanQ = questionText.trim();
  if (!cleanQ) return;
  if (coachState.isLoading) {
    dom.noteHint.textContent = 'Önceki analiz yanıtı bekleniyor...';
    return;
  }
  if (getRetryCooldownRemainingSec() > 0) {
    dom.noteHint.textContent = `Lütfen hız limiti için ${getRetryCooldownRemainingSec()} sn bekleyin...`;
    return;
  }
  if (!deps.getCoachEnabled()) {
    syncBodyState();
    return;
  }

  dom.qInput.value = '';
  dom.noteHint.textContent = window.location.hostname.endsWith('github.io')
    ? 'Yerel inceleme · Sunucuya veri gönderilmez' : 'Görseller gönderilmez · Maks. 60 işlem özeti';
  stopRetryTimer();

  const userMsg: CoachChatEntry = {
    id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    text: cleanQ,
  };
  const assistantMsg: CoachChatEntry = {
    id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    text: '',
    loading: true,
  };
  coachState.messages.push(userMsg, assistantMsg);
  coachState.isLoading = true;
  coachState.elapsedSeconds = 0;

  stopElapsedTimer();
  coachState.elapsedTimerId = window.setInterval(() => {
    coachState.elapsedSeconds += 1;
    const feed = coachState.dom?.feedEl;
    if (feed) {
      feed.querySelectorAll('.pj-coach-timer').forEach((el) => {
        if (el.classList.contains('pj-coach-stream-cursor')) {
          el.textContent = ` ··· (${coachState.elapsedSeconds} sn)`;
        } else {
          el.textContent = `${coachState.elapsedSeconds} sn`;
        }
      });
    }
  }, 1000);

  renderThread();

  const controller = new AbortController();
  coachState.activeController = controller;
  coachState.activeTimedOut = false;

  try {
    const payload = deps.buildContextPayload(cleanQ);
    const cacheKey = buildCoachCacheKey(cleanQ, payload);
    const cachedHit = coachResponseCache.get(cacheKey);
    if (window.location.hostname.endsWith('github.io')) {
      assistantMsg.loading = false;
      const deviceReply = await tryDeviceCoachReply(payload, controller.signal);
      assistantMsg.text = deviceReply
        ? '## Cihazdaki AI modeli\n' + deviceReply
        : buildLocalCoachReply(payload);
    } else if (cachedHit) {
      assistantMsg.loading = false;
      assistantMsg.text = cachedHit.text;
    } else {
      let lastChunkPaint = 0;
      const result = await executeCoachStreamRequest({
        payload,
        signal: controller.signal,
        timeoutMs: CLIENT_COACH_TIMEOUT_MS,
        onChunk: (_delta, accumulated) => {
          assistantMsg.text = accumulated;
          const now = Date.now();
          if (now - lastChunkPaint >= 90) {
            lastChunkPaint = now;
            renderThread();
          }
        },
      });

      if (result.ok) {
        assistantMsg.loading = false;
        assistantMsg.text = result.text;
        if (coachResponseCache.has(cacheKey)) coachResponseCache.delete(cacheKey);
        coachResponseCache.set(cacheKey, { text: result.text, cachedAt: Date.now() });
        if (coachResponseCache.size > COACH_RESPONSE_CACHE_MAX) {
          const oldest = coachResponseCache.keys().next().value;
          if (oldest) coachResponseCache.delete(oldest);
        }
      } else {
        assistantMsg.role = 'error';
        assistantMsg.loading = false;
        assistantMsg.text = result.error;
        assistantMsg.retryQuestion = cleanQ;
        if (result.status === 429 && result.retryAfterSec) {
          assistantMsg.retryAfterSec = result.retryAfterSec;
          startRetryCountdown(result.retryAfterSec);
        }
      }
    }
  } finally {
    stopElapsedTimer();
    if (coachState.activeController === controller) {
      coachState.activeController = null;
    }
    coachState.isLoading = false;
    persistSessionCoachHistory();
    renderThread();
    if (!coachState.dom?.drawer.classList.contains('active')) {
      setHeaderUnread(true);
    }
  }
}

export function initCoachDrawer(
  deps: CoachDrawerDeps
): { open: () => void; close: () => void; syncVisibility: () => void; clearHistory: () => void } {
  loadSessionCoachHistory();
  coachState.deps = deps;

  let backdrop = document.getElementById('pjCoachBackdrop');
  let drawer = document.getElementById('pjCoachDrawer');

  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'pjCoachBackdrop';
    backdrop.className = 'pj-coach-backdrop';
    document.body.appendChild(backdrop);
  }

  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.id = 'pjCoachDrawer';
    drawer.className = 'pj-coach-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', 'AI Performans Koçu');
    drawer.setAttribute('tabindex', '-1');
    document.body.appendChild(drawer);
  } else {
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', 'AI Performans Koçu');
    drawer.setAttribute('tabindex', '-1');
  }

  if (drawer.dataset.pjInitialized !== '1') {
    drawer.replaceChildren();

    const head = document.createElement('div');
    head.className = 'pj-coach-head';
    const headLeft = document.createElement('div');
    const title = document.createElement('h3');
    title.style.cssText = 'font-size:1.05rem;font-weight:800;margin:0;display:flex;align-items:center;gap:8px;';
    title.textContent = 'AI Performans Koçu ';
    const titleBadge = document.createElement('span');
    titleBadge.className = 'pj-badge-ai';
    titleBadge.textContent = 'AI';
    title.appendChild(titleBadge);
    const sub = document.createElement('p');
    sub.style.cssText = 'font-size:0.75rem;color:var(--text-muted);margin:3px 0 0;';
    sub.textContent = window.location.hostname.endsWith('github.io')
      ? 'Yerel inceleme · Veriler bu cihazda işlenir'
      : 'Kapsamlı işlem özetin üzerinden kişisel performans koçluğu';
    headLeft.append(title, sub);

    const headActions = document.createElement('div');
    headActions.style.cssText = 'display:flex;align-items:center;gap:6px;';
    const clearChatBtn = document.createElement('button');
    clearChatBtn.type = 'button';
    clearChatBtn.className = 'pj-coach-clear-btn';
    clearChatBtn.textContent = 'Temizle';
    clearChatBtn.setAttribute('aria-label', 'Sohbet geçmişini temizle');
    clearChatBtn.hidden = true;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'modal-close-btn';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'AI Koç panelini kapat');
    headActions.append(clearChatBtn, closeBtn);
    head.append(headLeft, headActions);

    const body = document.createElement('div');
    body.className = 'pj-coach-body';

    const consentBox = document.createElement('div');
    consentBox.id = 'pjCoachConsentBox';
    consentBox.className = 'pj-report-insight';
    const consentText = document.createElement('p');
    consentText.style.marginBottom = '10px';
    consentText.textContent = window.location.hostname.endsWith('github.io')
      ? 'Yerel inceleme seçili günlük verilerini bu tarayıcıda işler. Desteklenen cihazlarda hazır tarayıcı AI modeli kullanılır. Diğer cihazlarda kural tabanlı özet sunulur.'
      : COACH_CONSENT_SUMMARY;
    const consentBtn = document.createElement('button');
    consentBtn.type = 'button';
    consentBtn.className = 'btn-primary neon-green';
    consentBtn.style.cssText = 'padding:8px 14px;font-size:0.8rem;';
    consentBtn.textContent = window.location.hostname.endsWith('github.io')
      ? 'Yerel incelemeyi aç' : "Onayla ve AI Koç'u Etkinleştir";
    consentBox.append(consentText, consentBtn);

    const activeArea = document.createElement('div');
    activeArea.id = 'pjCoachActiveArea';
    activeArea.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

    const metaStrip = document.createElement('div');
    metaStrip.id = 'pjCoachMetaStrip';
    metaStrip.className = 'pj-coach-meta';

    const modeRow = document.createElement('div');
    modeRow.className = 'pj-coach-mode-row';
    modeRow.setAttribute('role', 'group');
    modeRow.setAttribute('aria-label', 'Hızlı Denetim Modları');

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'pj-coach-chips';

    const feedEl = document.createElement('div');
    feedEl.className = 'pj-coach-messages';
    feedEl.setAttribute('aria-live', 'polite');

    const emptyHint = document.createElement('div');
    emptyHint.className = 'pj-coach-answer';
    emptyHint.textContent = 'Hazır bir denetim modu veya soru seçin ya da aşağıdan kendi performans sorunuzu yazın.';

    const foot = document.createElement('div');
    foot.className = 'pj-coach-foot';
    const qInput = document.createElement('textarea');
    qInput.id = 'pjCoachQuestionInput';
    qInput.className = 'input-glass';
    qInput.rows = 2;
    qInput.maxLength = 500;
    qInput.setAttribute('aria-label', 'AI Koç sorunuz');
    qInput.placeholder = 'Örn: Kayıp işlemlerimde ortak hata nedir?';

    const sendRow = document.createElement('div');
    sendRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;';
    const noteHint = document.createElement('span');
    noteHint.style.cssText = 'font-size:0.71rem;color:var(--text-muted);line-height:1.35;';
    noteHint.textContent = 'Görseller gönderilmez · AI hata yapabilir; yatırım tavsiyesi değildir.';

    const btnGroup = document.createElement('div');
    btnGroup.style.cssText = 'display:flex;align-items:center;gap:6px;margin-left:auto;';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-secondary';
    cancelBtn.style.cssText = 'padding:7px 11px;font-size:0.78rem;';
    cancelBtn.textContent = 'İptal';
    cancelBtn.hidden = true;

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.id = 'pjCoachSendBtn';
    sendBtn.className = 'btn-primary';
    sendBtn.style.cssText = 'padding:8px 16px;font-size:0.82rem;';
    sendBtn.textContent = 'Analiz İste';
    btnGroup.append(cancelBtn, sendBtn);
    sendRow.append(noteHint, btnGroup);
    foot.append(qInput, sendRow);

    activeArea.append(metaStrip, modeRow, chipsWrap, feedEl);
    body.append(consentBox, activeArea);
    drawer.append(head, body, foot);
    drawer.dataset.pjInitialized = '1';

    coachState.dom = {
      backdrop,
      drawer,
      body,
      consentBox,
      consentBtn,
      activeArea,
      metaStrip,
      modeRow,
      chipsWrap,
      feedEl,
      emptyHint,
      foot,
      qInput,
      noteHint,
      clearChatBtn,
      cancelBtn,
      sendBtn,
    };

    consentBtn.addEventListener('click', () => {
      coachState.deps?.enableCoachOptIn();
      syncBodyState();
      coachState.dom?.qInput.focus();
    });

    clearChatBtn.addEventListener('click', () => {
      if (coachState.isLoading) return;
      clearCoachHistory();
    });

    cancelBtn.addEventListener('click', () => {
      if (coachState.activeController) {
        coachState.activeTimedOut = false;
        coachState.activeController.abort();
      }
    });

    sendBtn.addEventListener('click', () => askCoach(qInput.value));
    qInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        askCoach(qInput.value);
      }
    });
    closeBtn.addEventListener('click', closeCoachDrawer);
    backdrop.addEventListener('click', closeCoachDrawer);
  }

  if (!coachState.globalListenersBound && typeof document !== 'undefined') {
    coachState.globalListenersBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && coachState.dom?.drawer.classList.contains('active')) {
        closeCoachDrawer();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        renderThread();
      }
    });
  }

  syncBodyState();

  return {
    open: openCoachDrawer,
    close: closeCoachDrawer,
    syncVisibility: syncBodyState,
    clearHistory: clearCoachHistory,
  };
}
