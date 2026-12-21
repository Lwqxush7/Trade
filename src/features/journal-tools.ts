import { deriveSessionFromHHMM } from '../pro-tools.ts';

export interface SavedJournalView {
  id: string;
  name: string;
  search: string;
  direction: string;
  result: string;
  accountId: string;
  strategy: string;
}

export type OptionalJournalColId = 'timeframe' | 'strategy' | 'account' | 'session' | 'rMultiple' | 'quality' | 'images' | 'tags';

export type JournalColumnsPrefs = Record<OptionalJournalColId, boolean>;

export const DEFAULT_JOURNAL_COLUMNS: JournalColumnsPrefs = {
  timeframe: true,
  strategy: true,
  account: true,
  session: true,
  rMultiple: true,
  quality: true,
  images: true,
  tags: false,
};

export const JOURNAL_OPTIONAL_COLUMNS: ReadonlyArray<{ id: OptionalJournalColId; label: string }> = [
  { id: 'timeframe', label: 'Timeframe' },
  { id: 'strategy', label: 'Strateji' },
  { id: 'account', label: 'Hesap' },
  { id: 'session', label: 'Seans' },
  { id: 'rMultiple', label: 'R Çarpanı' },
  { id: 'quality', label: 'İşlem Kalitesi' },
  { id: 'images', label: 'Görsel' },
  { id: 'tags', label: 'Etiketler' },
];

export function normalizeJournalColumns(raw: unknown): JournalColumnsPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_JOURNAL_COLUMNS };
  }
  const r = raw as Record<string, unknown>;
  return {
    timeframe: r.timeframe !== false,
    strategy: r.strategy !== false,
    account: r.account !== false,
    session: r.session !== false,
    rMultiple: r.rMultiple !== false,
    quality: r.quality !== false,
    images: r.images !== false,
    tags: r.tags === true,
  };
}

export type JournalViewMode = 'table' | 'compact' | 'cards';

export function normalizeJournalViewMode(raw: unknown): JournalViewMode {
  return raw === 'compact' || raw === 'cards' ? raw : 'table';
}

export function normalizeSavedJournalViews(raw: unknown): SavedJournalView[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedJournalView[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id || '').trim();
    const name = String(obj.name || '').trim().slice(0, 48);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      search: String(obj.search || '').slice(0, 80),
      direction: String(obj.direction || 'ALL'),
      result: String(obj.result || 'ALL'),
      accountId: String(obj.accountId || 'ALL'),
      strategy: String(obj.strategy || 'ALL'),
    });
  }
  return out.slice(0, 20);
}

export function formatTradeDuration(minutes: unknown): string {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '—';
  const rounded = Math.round(m);
  if (rounded < 60) return `${rounded} dk`;
  const h = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (h < 24) return rem > 0 ? `${h} sa ${rem} dk` : `${h} sa`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d} gün ${remH} sa` : `${d} gün`;
}

export function getNeighborTradeIds(
  orderedTradeIds: ReadonlyArray<string>,
  currentId: string
): { prevId: string | null; nextId: string | null; index: number; total: number } {
  const idx = orderedTradeIds.indexOf(currentId);
  if (idx < 0) {
    return { prevId: null, nextId: null, index: -1, total: orderedTradeIds.length };
  }
  return {
    prevId: idx > 0 ? orderedTradeIds[idx - 1] : null,
    nextId: idx < orderedTradeIds.length - 1 ? orderedTradeIds[idx + 1] : null,
    index: idx,
    total: orderedTradeIds.length,
  };
}

export function suggestRuleBasedTags(input: {
  datetime?: string | null;
  entryPrice?: number | string | null;
  stopLoss?: number | string | null;
  takeProfit?: number | string | null;
  direction?: string | null;
  rMultiple?: number | null;
  hasDailyPlanForDate?: boolean;
  existingTags?: ReadonlyArray<string>;
}): string[] {
  const suggestions: string[] = [];
  const existingLower = new Set(
    (Array.isArray(input.existingTags) ? input.existingTags : []).map((t) => String(t).trim().toLowerCase())
  );

  const pushUnique = (tag: string) => {
    const clean = tag.trim();
    if (!clean) return;
    if (existingLower.has(clean.toLowerCase())) return;
    if (!suggestions.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      suggestions.push(clean);
    }
  };

  // 1. Session tag from datetime
  const dt = String(input.datetime || '');
  const timeMatch = dt.match(/T(\d{2}:\d{2})/);
  if (timeMatch) {
    const sess = deriveSessionFromHHMM(timeMatch[1]);
    const sessLabelMap: Record<string, string> = {
      Asia: 'Asya Seansı',
      London: 'Londra Seansı',
      Overlap: 'Overlap Seansı',
      'New York': 'New York Seansı',
    };
    if (sessLabelMap[sess]) pushUnique(sessLabelMap[sess]);
  }

  // 2. Low R:R (< 1R) from planned TP/SL or realized R
  const entry = Number(input.entryPrice);
  const sl = Number(input.stopLoss);
  const tp = Number(input.takeProfit);
  let plannedRR: number | null = null;
  if (Number.isFinite(entry) && Number.isFinite(sl) && Number.isFinite(tp) && entry !== sl) {
    const risk = Math.abs(entry - sl);
    const reward = Math.abs(tp - entry);
    if (risk > 0 && reward > 0) {
      plannedRR = reward / risk;
    }
  }
  const effectiveR =
    plannedRR !== null
      ? plannedRR
      : input.rMultiple !== null && input.rMultiple !== undefined && Number.isFinite(input.rMultiple)
        ? Math.abs(input.rMultiple)
        : null;

  if (effectiveR !== null && effectiveR > 0 && effectiveR < 1) {
    pushUnique('Düşük R:R (<1R)');
  }

  // 3. No daily plan for trade date
  if (input.hasDailyPlanForDate === false) {
    pushUnique('Plansız Gün');
  }

  return suggestions;
}
