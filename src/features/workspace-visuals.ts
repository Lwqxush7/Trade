import { getNormalizedSignedPnl } from '../journal-extras.ts';
import {
  buildMiniEquitySvg,
  buildProgressRingSvg,
  escapeHtmlText,
  PJ_PALETTE,
} from './visual-kit.ts';

export type JournalSessionFilter = 'ALL' | 'London' | 'NY' | 'Asia' | 'Overlap';

export function normalizeSessionBucket(raw: unknown): 'London' | 'NY' | 'Asia' | 'Overlap' | 'Diğer' {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'Diğer';
  if (s.includes('overlap')) return 'Overlap';
  if (s === 'ny' || s.includes('new york') || s.includes('newyork')) return 'NY';
  if (s.includes('london') || s.includes('londra')) return 'London';
  if (s.includes('asia') || s.includes('asya') || s.includes('tokyo') || s.includes('sydney')) return 'Asia';
  return 'Diğer';
}

export interface JournalSummaryStats {
  totalTrades: number;
  wins: number;
  losses: number;
  be: number;
  netPnl: number;
  winRatePct: number;
  avgR: number | null;
}

export function computeJournalSummaryStats(
  trades: ReadonlyArray<any>,
  resolveRFn?: (t: any) => number | null
): JournalSummaryStats {
  const list = Array.isArray(trades) ? trades : [];
  let wins = 0;
  let losses = 0;
  let be = 0;
  let netPnl = 0;
  let rSum = 0;
  let rCount = 0;

  for (const t of list) {
    if (!t || t.result === 'Open' || t.status === 'OPEN') continue;
    const p = getNormalizedSignedPnl(t);
    netPnl += p;
    if (t.result === 'Win') wins++;
    else if (t.result === 'Loss') losses++;
    else be++;

    if (resolveRFn) {
      const rVal = resolveRFn(t);
      if (rVal !== null && Number.isFinite(rVal)) {
        rSum += rVal;
        rCount++;
      }
    } else if (t.rMultiple !== null && t.rMultiple !== undefined && Number.isFinite(Number(t.rMultiple))) {
      rSum += Number(t.rMultiple);
      rCount++;
    }
  }

  const decidable = wins + losses;
  return {
    totalTrades: list.length,
    wins,
    losses,
    be,
    netPnl: Math.round(netPnl * 100) / 100,
    winRatePct: decidable > 0 ? Math.round((wins / decidable) * 1000) / 10 : 0,
    avgR: rCount > 0 ? Math.round((rSum / rCount) * 100) / 100 : null,
  };
}

export interface TradeNetBreakdown {
  hasCosts: boolean;
  grossPnl: number;
  commission: number;
  swap: number;
  netPnl: number;
}

export function computeTradeNetBreakdown(trade: any): TradeNetBreakdown {
  if (!trade) {
    return { hasCosts: false, grossPnl: 0, commission: 0, swap: 0, netPnl: 0 };
  }
  const netPnl = Math.round(getNormalizedSignedPnl(trade) * 100) / 100;
  const commission = Math.round(Math.abs(Number(trade.commission) || 0) * 100) / 100;
  const swap = Math.round((Number(trade.swap) || 0) * 100) / 100;
  const hasExplicitGross =
    trade.grossPnl !== null &&
    trade.grossPnl !== undefined &&
    trade.grossPnl !== '' &&
    Number.isFinite(Number(trade.grossPnl));
  const grossPnl = hasExplicitGross
    ? Math.round(Number(trade.grossPnl) * 100) / 100
    : Math.round((netPnl + commission - swap) * 100) / 100;
  const hasCosts = commission > 0 || swap !== 0;
  return { hasCosts, grossPnl, commission, swap, netPnl };
}

export interface WeekDaySlot {
  dateKey: string;
  dayNumber: number;
  monthIndex: number;
  year: number;
  weekdayLabel: string;
  isToday: boolean;
}

const WEEKDAY_SHORT_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

export function getWeekDaysForDate(anchorDate: Date, todayRef = new Date()): WeekDaySlot[] {
  const base = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
  const jsDay = base.getDay(); // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() + mondayOffset);
  const todayKey = `${todayRef.getFullYear()}-${String(todayRef.getMonth() + 1).padStart(2, '0')}-${String(todayRef.getDate()).padStart(2, '0')}`;

  const out: WeekDaySlot[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const y = d.getFullYear();
    const m = d.getMonth();
    const dayNum = d.getDate();
    const dateKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    out.push({
      dateKey,
      dayNumber: dayNum,
      monthIndex: m,
      year: y,
      weekdayLabel: WEEKDAY_SHORT_TR[i],
      isToday: dateKey === todayKey,
    });
  }
  return out;
}

export interface BacktestSessionGroup {
  key: string;
  strategy: string;
  pair: string;
  count: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: string;
  netPnl: number;
  equitySeries: number[];
}

export function buildBacktestSessionGroups(
  backtestTrades: ReadonlyArray<any>,
  maxCards = 6
): BacktestSessionGroup[] {
  const closed = (Array.isArray(backtestTrades) ? backtestTrades : [])
    .filter((t) => t && t.result !== 'Open' && t.status !== 'OPEN')
    .slice()
    .sort((a, b) =>
      String(a.datetime || a.createdAt || '').localeCompare(String(b.datetime || b.createdAt || ''))
    );

  const buckets = new Map<string, { strategy: string; pair: string; items: any[] }>();
  for (const t of closed) {
    const strategy = String(t.strategy || 'Varsayılan Setup').trim() || 'Varsayılan Setup';
    const pair = String(t.pair || '—').trim().toUpperCase() || '—';
    const key = `${strategy}::${pair}`;
    if (!buckets.has(key)) buckets.set(key, { strategy, pair, items: [] });
    buckets.get(key)!.items.push(t);
  }

  const groups: BacktestSessionGroup[] = [];
  for (const [key, g] of buckets.entries()) {
    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;
    let running = 0;
    const equitySeries: number[] = [];

    for (const t of g.items) {
      const p = getNormalizedSignedPnl(t);
      running += p;
      equitySeries.push(Math.round(running * 100) / 100);
      if (t.result === 'Win') {
        wins++;
        if (p > 0) grossWin += p;
      } else if (t.result === 'Loss') {
        losses++;
        if (p < 0) grossLoss += Math.abs(p);
      }
    }

    const decidable = wins + losses;
    const pf =
      grossLoss > 0
        ? (grossWin / grossLoss).toFixed(2)
        : grossWin > 0
          ? '∞'
          : '0.00';

    groups.push({
      key,
      strategy: g.strategy,
      pair: g.pair,
      count: g.items.length,
      wins,
      losses,
      winRatePct: decidable > 0 ? Math.round((wins / decidable) * 100) : 0,
      profitFactor: pf,
      netPnl: Math.round(running * 100) / 100,
      equitySeries,
    });
  }

  return groups
    .sort((a, b) => b.count - a.count || Math.abs(b.netPnl) - Math.abs(a.netPnl))
    .slice(0, maxCards);
}

export interface MatchedCoachTradeRef {
  id: string;
  pair: string;
  result: string;
  pnl: number;
  dateKey: string;
}

export function matchCoachTradeReferences(
  answerText: string,
  trades: ReadonlyArray<any>,
  maxRefs = 4
): MatchedCoachTradeRef[] {
  const txt = String(answerText || '').toUpperCase();
  if (!txt.trim() || !Array.isArray(trades) || trades.length === 0) return [];

  const scored: Array<{ score: number; ts: number; ref: MatchedCoachTradeRef }> = [];
  const seenIds = new Set<string>();

  for (const t of trades) {
    if (!t || !t.id || !t.pair) continue;
    const id = String(t.id);
    if (seenIds.has(id)) continue;
    const pair = String(t.pair).trim().toUpperCase();
    if (!pair || pair.length < 3) continue;

    const escapedPair = pair.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pairRx = new RegExp(`(^|[^A-Z0-9])${escapedPair}([^A-Z0-9]|$)`);
    if (!pairRx.test(txt)) continue;

    const rawDt = String(t.datetime || t.createdAt || '').trim();
    const dateKey = /^\d{4}-\d{2}-\d{2}/.test(rawDt) ? rawDt.slice(0, 10) : '';
    const dateMatched = Boolean(dateKey && txt.includes(dateKey));
    const ts = Date.parse(String(t.datetime || t.createdAt || '')) || 0;
    const pnl = Math.round(getNormalizedSignedPnl(t) * 100) / 100;

    seenIds.add(id);
    scored.push({
      score: dateMatched ? 2 : 1,
      ts,
      ref: {
        id,
        pair,
        result: String(t.result || ''),
        pnl,
        dateKey,
      },
    });
  }

  const dateMatchedPairs = new Set(
    scored.filter((x) => x.score === 2).map((x) => x.ref.pair)
  );
  const filtered = scored.filter(
    (x) => x.score === 2 || !dateMatchedPairs.has(x.ref.pair)
  );

  return filtered
    .sort((a, b) => b.score - a.score || b.ts - a.ts)
    .slice(0, maxRefs)
    .map((x) => x.ref);
}

export function renderJournalSummaryAndQuickChips(params: {
  summaryHost: HTMLElement | null;
  chipsHost: HTMLElement | null;
  filteredTrades: ReadonlyArray<any>;
  resolveRFn: (t: any) => number | null;
  formatCurrencyFn: (v: number) => string;
  activeSession: JournalSessionFilter;
  activeResult: string;
  onSessionChange: (next: JournalSessionFilter) => void;
  onResultChange: (next: string) => void;
}): void {
  const { summaryHost, chipsHost, filteredTrades, resolveRFn, formatCurrencyFn } = params;

  if (summaryHost) {
    const stats = computeJournalSummaryStats(filteredTrades, resolveRFn);
    const pnlCls = stats.netPnl > 0 ? 'is-pos' : stats.netPnl < 0 ? 'is-neg' : '';
    const rText = stats.avgR !== null ? `${stats.avgR > 0 ? '+' : ''}${stats.avgR.toFixed(2)} R` : '—';

    summaryHost.innerHTML = `
      <div class="pj-journal-sum-pill">
        <span>Toplam İşlem</span>
        <strong>${stats.totalTrades}</strong>
      </div>
      <div class="pj-journal-sum-pill">
        <span>Filtre Net P/L</span>
        <strong class="${pnlCls}">${stats.netPnl >= 0 ? '+' : ''}${escapeHtmlText(formatCurrencyFn(stats.netPnl))}</strong>
      </div>
      <div class="pj-journal-sum-pill">
        <span>Win Rate</span>
        <strong>%${stats.winRatePct.toFixed(1)} (${stats.wins}W/${stats.losses}L)</strong>
      </div>
      <div class="pj-journal-sum-pill">
        <span>Ort. R Çarpanı</span>
        <strong>${escapeHtmlText(rText)}</strong>
      </div>
    `;
  }

  if (chipsHost) {
    const sessions: Array<{ key: JournalSessionFilter; label: string }> = [
      { key: 'ALL', label: 'Tüm Seanslar' },
      { key: 'London', label: 'London' },
      { key: 'NY', label: 'New York' },
      { key: 'Asia', label: 'Asia' },
      { key: 'Overlap', label: 'Overlap' },
    ];
    const results: Array<{ key: string; label: string }> = [
      { key: 'ALL', label: 'Tümü' },
      { key: 'Win', label: 'Win' },
      { key: 'Loss', label: 'Loss' },
      { key: 'BE', label: 'BE' },
    ];

    chipsHost.innerHTML = `
      <div class="pj-chip-group" role="group" aria-label="Seans hızlı filtresi">
        <span class="pj-chip-group-lbl">Seans:</span>
        ${sessions
          .map(
            (s) =>
              `<button type="button" class="pj-quick-chip ${params.activeSession === s.key ? 'active' : ''}" data-pj-j-sess="${escapeHtmlText(s.key)}">${escapeHtmlText(s.label)}</button>`
          )
          .join('')}
      </div>
      <div class="pj-chip-group" role="group" aria-label="Sonuç hızlı filtresi">
        <span class="pj-chip-group-lbl">Sonuç:</span>
        ${results
          .map(
            (r) =>
              `<button type="button" class="pj-quick-chip ${params.activeResult === r.key ? 'active' : ''}" data-pj-j-res="${escapeHtmlText(r.key)}">${escapeHtmlText(r.label)}</button>`
          )
          .join('')}
      </div>
    `;

    chipsHost.querySelectorAll('[data-pj-j-sess]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = (btn.getAttribute('data-pj-j-sess') || 'ALL') as JournalSessionFilter;
        params.onSessionChange(next);
      });
    });
    chipsHost.querySelectorAll('[data-pj-j-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-pj-j-res') || 'ALL';
        params.onResultChange(next);
      });
    });
  }
}

export async function renderGalleryComparisonPanel(params: {
  host: HTMLElement | null;
  compareMode: boolean;
  selectedIds: string[];
  allTrades: ReadonlyArray<any>;
  getImageUrlFn: (imgObj: any, tradeId: string) => Promise<string | null>;
  getLocalImgFn?: (tradeId: string) => Promise<string | null>;
  isSafeImageSrcFn: (src: string) => boolean;
  formatCurrencyFn: (v: number) => string;
  onRemoveId: (id: string) => void;
  onClearAll: () => void;
  onCloseCompare: () => void;
  onOpenDetail: (id: string) => void;
}): Promise<void> {
  const { host, compareMode, selectedIds, allTrades } = params;
  if (!host) return;

  if (!compareMode && selectedIds.length === 0) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }

  host.hidden = false;
  const selectedTrades = selectedIds
    .map((id) => allTrades.find((t) => t && t.id === id))
    .filter(Boolean)
    .slice(0, 2);

  if (selectedTrades.length < 2) {
    host.innerHTML = `
      <div class="glass-surface pj-gal-compare-banner">
        <div>
          <strong>Yan Yana Karşılaştırma Modu (${selectedTrades.length}/2 işlem seçildi)</strong>
          <span>Aşağıdaki grafik kartlarından karşılaştırmak istediğin 2 işlemi seç.</span>
        </div>
        <div class="pj-gal-compare-banner-actions">
          ${selectedTrades.length > 0 ? '<button type="button" class="global-filter-reset-btn" id="pjGalCmpClearBtn">Seçimi Temizle</button>' : ''}
          <button type="button" class="global-filter-reset-btn" id="pjGalCmpCloseBtn">Kapat</button>
        </div>
      </div>
    `;
    host.querySelector('#pjGalCmpClearBtn')?.addEventListener('click', params.onClearAll);
    host.querySelector('#pjGalCmpCloseBtn')?.addEventListener('click', params.onCloseCompare);
    return;
  }

  const cardUrls = await Promise.all(
    selectedTrades.map(async (t) => {
      try {
        const firstImg = t.images && t.images.length > 0 ? t.images[0] : null;
        if (firstImg) {
          const url = await params.getImageUrlFn(firstImg, t.id);
          if (url && params.isSafeImageSrcFn(url)) return url;
        }
        if (t.hasScreenshot && params.getLocalImgFn) {
          const localUrl = await params.getLocalImgFn(t.id);
          if (localUrl && params.isSafeImageSrcFn(localUrl)) return localUrl;
        }
      } catch {
        // Görsel alınamazsa yer tutucu göster
      }
      return '';
    })
  );

  host.innerHTML = `
    <div class="glass-surface pj-gal-compare-panel">
      <div class="pj-gal-compare-head">
        <div>
          <h4>Yan Yana Grafik Karşılaştırması (2/2)</h4>
          <span>İki farklı kurulumun grafik yapısı, risk/ödül planı ve sonuçlarını karşılaştırın.</span>
        </div>
        <div class="pj-gal-compare-banner-actions">
          <button type="button" class="global-filter-reset-btn" id="pjGalCmpClearBtn">Seçimi Sıfırla</button>
          <button type="button" class="global-filter-reset-btn" id="pjGalCmpCloseBtn">Karşılaştırmayı Kapat</button>
        </div>
      </div>
      <div class="pj-gal-compare-cols">
        ${selectedTrades
          .map((t, idx) => {
            const url = cardUrls[idx];
            const pnlNum = getNormalizedSignedPnl(t);
            const pnlCls = pnlNum >= 0 ? 'is-pos' : 'is-neg';
            return `
              <div class="pj-gal-cmp-card">
                <div class="pj-gal-cmp-img-wrap">
                  ${url ? `<img src="${escapeHtmlText(url)}" alt="${escapeHtmlText(t.pair || 'Grafik')}">` : '<div class="pj-gal-cmp-noimg">Görsel önizlemesi alınamadı</div>'}
                </div>
                <div class="pj-gal-cmp-meta">
                  <div class="pj-gal-cmp-title">
                    <strong>${escapeHtmlText(t.pair || '—')} · ${escapeHtmlText(t.direction || '')}</strong>
                    <span class="pj-gal-cmp-pnl ${pnlCls}">${pnlNum >= 0 ? '+' : ''}${escapeHtmlText(params.formatCurrencyFn(pnlNum))} (${escapeHtmlText(t.result || '')})</span>
                  </div>
                  <div class="pj-gal-cmp-sub">
                    ${escapeHtmlText(t.strategy || 'Genel')} · ${escapeHtmlText(t.timeframe || 'M15')} · ${escapeHtmlText(String(t.datetime || '').slice(0, 16).replace('T', ' '))}
                  </div>
                  <div class="pj-gal-cmp-levels">
                    <span>Entry: <b>${escapeHtmlText(t.entryPrice ?? '—')}</b></span>
                    <span>SL: <b>${escapeHtmlText(t.stopLoss ?? '—')}</b></span>
                    <span>TP: <b>${escapeHtmlText(t.takeProfit ?? t.tp ?? '—')}</b></span>
                    <span>Exit: <b>${escapeHtmlText(t.exitPrice ?? '—')}</b></span>
                  </div>
                  <p class="pj-gal-cmp-note">${escapeHtmlText(t.notes || 'Not eklenmemiş.')}</p>
                  <div class="pj-gal-cmp-actions">
                    <button type="button" class="pj-gallery-btn" data-pj-cmp-detail="${escapeHtmlText(t.id)}">İşlem Detayı</button>
                    <button type="button" class="pj-gallery-btn" data-pj-cmp-remove="${escapeHtmlText(t.id)}">Listeden Çıkar</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;

  host.querySelector('#pjGalCmpClearBtn')?.addEventListener('click', params.onClearAll);
  host.querySelector('#pjGalCmpCloseBtn')?.addEventListener('click', params.onCloseCompare);
  host.querySelectorAll('[data-pj-cmp-detail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pj-cmp-detail');
      if (id) params.onOpenDetail(id);
    });
  });
  host.querySelectorAll('[data-pj-cmp-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pj-cmp-remove');
      if (id) params.onRemoveId(id);
    });
  });
}

export function renderBacktestSessionCards(
  container: HTMLElement | null,
  backtestTrades: ReadonlyArray<any>,
  formatCurrencyFn: (v: number) => string
): void {
  if (!container) return;
  const groups = buildBacktestSessionGroups(backtestTrades, 6);
  if (groups.length === 0) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  container.hidden = false;
  container.innerHTML = `
    <div class="pj-bt-sessions-head">
      <div>
        <h4>Backtest Senaryo &amp; Strateji Kartları</h4>
        <span>Yalnızca Backtest havuzundaki (${backtestTrades.length} işlem) test gruplarına göre özetlenir.</span>
      </div>
    </div>
    <div class="pj-bt-sessions-grid">
      ${groups
        .map((g) => {
          const pnlCls = g.netPnl >= 0 ? 'is-pos' : 'is-neg';
          const curveSvg = buildMiniEquitySvg(g.equitySeries, { width: 190, height: 48 });
          const ringSvg = buildProgressRingSvg(g.winRatePct, {
            size: 46,
            strokeWidth: 4.5,
            color: g.winRatePct >= 50 ? PJ_PALETTE.positive : PJ_PALETTE.violetPrimary,
          });
          return `
            <div class="glass-surface pj-bt-session-card">
              <div class="pj-bt-sess-top">
                <div class="pj-bt-sess-titles">
                  <strong>${escapeHtmlText(g.pair)}</strong>
                  <span>${escapeHtmlText(g.strategy)} · ${g.count} test</span>
                </div>
                <div class="pj-bt-sess-ring">${ringSvg}</div>
              </div>
              <div class="pj-bt-sess-curve">${curveSvg}</div>
              <div class="pj-bt-sess-foot">
                <span class="pj-bt-sess-pf">PF: <b>${escapeHtmlText(g.profitFactor)}</b></span>
                <strong class="pj-bt-sess-pnl ${pnlCls}">${g.netPnl >= 0 ? '+' : ''}${escapeHtmlText(formatCurrencyFn(g.netPnl))}</strong>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}
