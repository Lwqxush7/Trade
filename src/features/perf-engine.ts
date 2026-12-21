import { perfMonitor } from './perf-monitor.ts';

export class RevisionCache<V> {
  private map = new Map<string, { rev: string; value: V }>();
  private maxEntries: number;

  constructor(maxEntries = 32) {
    this.maxEntries = Math.max(4, maxEntries);
  }

  public getOrCompute(key: string, revision: string, compute: () => V): V {
    const existing = this.map.get(key);
    if (existing && existing.rev === revision) {
      perfMonitor.recordCacheHit();
      return existing.value;
    }
    perfMonitor.recordCacheMiss();
    const value = compute();
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { rev: revision, value });
    if (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    return value;
  }

  public invalidate(prefix?: string): void {
    if (!prefix) {
      this.map.clear();
      return;
    }
    for (const k of Array.from(this.map.keys())) {
      if (k.startsWith(prefix)) this.map.delete(k);
    }
  }
}

export interface PaginationSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  pageSize = 100
): PaginationSlice<T> {
  const safeList = Array.isArray(items) ? items : [];
  const size = Math.max(10, Math.min(1000, Math.floor(Number(pageSize) || 100)));
  const totalItems = safeList.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / size));
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(requestedPage) || 1)));
  const startIndex = totalItems === 0 ? 0 : (page - 1) * size;
  const endIndex = Math.min(totalItems, startIndex + size);
  return {
    items: safeList.slice(startIndex, endIndex),
    page,
    pageSize: size,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}

const searchBlobCache = new WeakMap<object, { sig: string; blob: string }>();

export function buildTradeSearchBlob(trade: Record<string, unknown> | null | undefined): string {
  if (!trade || typeof trade !== 'object') return '';
  const tagsArr = Array.isArray(trade.tags) ? trade.tags : [];
  const sig = `${String(trade.updatedAt || '')}|${String(trade.pair || '')}|${String(trade.strategy || '')}|${String(trade.result || '')}|${String(trade.pnl || '')}|${tagsArr.length}|${String(trade.notes || '').length}`;
  const cached = searchBlobCache.get(trade);
  if (cached && cached.sig === sig) {
    return cached.blob;
  }
  const blob = [
    trade.pair,
    trade.direction,
    trade.strategy,
    trade.session,
    trade.result,
    trade.notes,
    trade.psychology,
    trade.screenshot,
    tagsArr.join(' '),
  ]
    .filter((v) => v !== null && v !== undefined && v !== '')
    .join(' ')
    .toLowerCase();
  searchBlobCache.set(trade, { sig, blob });
  return blob;
}

export type UniversalSearchKind =
  | 'trade'
  | 'backtest'
  | 'screenshot'
  | 'strategy'
  | 'account'
  | 'nav'
  | 'action';

export interface UniversalSearchEntry {
  id: string;
  kind: UniversalSearchKind;
  title: string;
  subtitle: string;
  badge: string;
  searchBlob: string;
  refId?: string;
}

export function buildUniversalSearchIndex(input: {
  trades?: ReadonlyArray<Record<string, unknown>>;
  backtestTrades?: ReadonlyArray<Record<string, unknown>>;
  strategies?: ReadonlyArray<Record<string, unknown>>;
  accounts?: ReadonlyArray<Record<string, unknown>>;
}): UniversalSearchEntry[] {
  const out: UniversalSearchEntry[] = [];

  for (const a of Array.isArray(input.accounts) ? input.accounts : []) {
    if (!a || !a.id) continue;
    const name = String(a.name || a.firm || 'Hesap');
    const firm = String(a.firm || '');
    const stage = String(a.stage || '');
    out.push({
      id: `acc:${String(a.id)}`,
      kind: 'account',
      title: name,
      subtitle: [firm, stage].filter(Boolean).join(' · ') || 'Prop / İşlem Hesabı',
      badge: 'Hesap',
      searchBlob: `${name} ${firm} ${stage} hesap`.toLowerCase(),
      refId: String(a.id),
    });
  }

  for (const s of Array.isArray(input.strategies) ? input.strategies : []) {
    if (!s || !s.name) continue;
    const name = String(s.name);
    const rules = Array.isArray(s.rules) ? s.rules.join(' ') : String(s.description || '');
    out.push({
      id: `strat:${String(s.id || name)}`,
      kind: 'strategy',
      title: name,
      subtitle: 'Strateji / Playbook',
      badge: 'Strateji',
      searchBlob: `${name} ${rules} strateji playbook`.toLowerCase(),
      refId: name,
    });
  }

  const pushTradeList = (
    list: ReadonlyArray<Record<string, unknown>> | undefined,
    kind: 'trade' | 'backtest',
    badgeLabel: string
  ) => {
    if (!Array.isArray(list)) return;
    for (const t of list) {
      if (!t || !t.id) continue;
      const pair = String(t.pair || '—').toUpperCase();
      const dir = String(t.direction || 'Long');
      const strat = String(t.strategy || 'Varsayılan Setup');
      const dt = String(t.datetime || t.createdAt || '').slice(0, 16).replace('T', ' ');
      const res = String(t.result || '');
      const pnlNum = Number(t.pnl);
      const pnlStr = Number.isFinite(pnlNum) ? `${pnlNum >= 0 ? '+' : ''}${pnlNum.toFixed(0)}$` : '';
      const blob = buildTradeSearchBlob(t);
      const idStr = String(t.id);

      out.push({
        id: `${kind}:${idStr}`,
        kind,
        title: `${pair} · ${dir} (${res || '—'}) ${pnlStr}`.trim(),
        subtitle: `${dt || 'Tarih yok'} · ${strat}`,
        badge: badgeLabel,
        searchBlob: `${blob} ${dt}`.toLowerCase(),
        refId: idStr,
      });

      const hasImg = Boolean(t.imgId || t.screenshotName || t.screenshot);
      if (hasImg) {
        const imgTitle = String(t.screenshotName || `${pair} Grafik Ekran Görüntüsü`);
        out.push({
          id: `img:${kind}:${idStr}`,
          kind: 'screenshot',
          title: imgTitle,
          subtitle: `${badgeLabel} Görseli · ${dt} · ${strat}`,
          badge: 'Görsel',
          searchBlob: `${imgTitle} ${pair} ${strat} ${String(t.notes || '')} galeri screenshot görsel`.toLowerCase(),
          refId: `${kind}:${idStr}`,
        });
      }
    }
  };

  pushTradeList(input.trades, 'trade', 'İşlem');
  pushTradeList(input.backtestTrades, 'backtest', 'Backtest');
  return out;
}

export function queryUniversalSearch(
  index: ReadonlyArray<UniversalSearchEntry>,
  query: string,
  limit = 28
): UniversalSearchEntry[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return index.slice(0, limit);

  const terms = q.split(/\s+/).filter(Boolean);
  const matches: UniversalSearchEntry[] = [];
  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    let ok = true;
    for (let j = 0; j < terms.length; j++) {
      if (!entry.searchBlob.includes(terms[j])) {
        ok = false;
        break;
      }
    }
    if (ok) {
      matches.push(entry);
      if (matches.length >= limit) break;
    }
  }
  return matches;
}

export function debounceFn<T extends (...args: any[]) => void>(
  fn: T,
  waitMs = 120
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };
}
