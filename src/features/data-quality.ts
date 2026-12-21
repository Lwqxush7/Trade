import { computeTradeDuplicateFingerprint } from '../broker-csv-import.ts';
import { safeDateTimestamp } from '../journal-extras.ts';

export type DataQualityPool = 'journal' | 'backtest';
export type DataQualitySeverity = 'critical' | 'warn' | 'info';
export type DataQualityIssueType =
  | 'orphan_account'
  | 'pnl_mismatch'
  | 'invalid_datetime'
  | 'invalid_sl_direction'
  | 'missing_prices'
  | 'missing_strategy'
  | 'invalid_lot'
  | 'partial_exit_mismatch'
  | 'duplicate_candidate';

export interface DataQualityIssue {
  id: string;
  tradeId: string;
  pool: DataQualityPool;
  pair: string;
  datetime: string;
  type: DataQualityIssueType;
  severity: DataQualitySeverity;
  title: string;
  detail: string;
  autoRepairable: boolean;
}

export interface DataQualityAuditResult {
  totalChecked: number;
  journalChecked: number;
  backtestChecked: number;
  cleanTradesCount: number;
  affectedTradesCount: number;
  issueCount: number;
  repairableCount: number;
  orphanCount: number;
  pnlMismatchCount: number;
  partialExitMismatchCount: number;
  issues: DataQualityIssue[];
}

function toFiniteNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function auditPool(
  list: ReadonlyArray<Record<string, unknown>>,
  pool: DataQualityPool,
  accountIds: Set<string>,
  strategyNamesLower: Set<string>,
  issues: DataQualityIssue[],
  affectedTradeKeys: Set<string>
): void {
  const fpMap = new Map<string, number>();

  for (const t of list) {
    if (!t || typeof t !== 'object') continue;
    const tradeId = String(t.id || '').trim();
    if (!tradeId) continue;
    const pair = String(t.pair || '—').toUpperCase();
    const datetime = String(t.datetime || t.createdAt || '');
    const poolKey = `${pool}:${tradeId}`;

    const pushIssue = (
      type: DataQualityIssueType,
      severity: DataQualitySeverity,
      title: string,
      detail: string,
      autoRepairable = false
    ) => {
      affectedTradeKeys.add(poolKey);
      issues.push({
        id: `${pool}:${tradeId}:${type}`,
        tradeId,
        pool,
        pair,
        datetime,
        type,
        severity,
        title,
        detail,
        autoRepairable,
      });
    };

    // 1. Orphaned accountId
    const accId = String(t.accountId || '').trim();
    if (accId && accountIds.size > 0 && !accountIds.has(accId)) {
      pushIssue(
        'orphan_account',
        'critical',
        'Sahipsiz Hesap Bağlantısı',
        `İşlem "${accId}" hesabına bağlı ancak bu hesap profili mevcut değil.`,
        true
      );
    }

    // 2. P/L vs Result mismatch
    const result = String(t.result || '');
    const pnl = toFiniteNumberOrNull(t.pnl);
    if (pnl === null && result !== 'Open' && t.status !== 'OPEN') {
      pushIssue(
        'pnl_mismatch',
        'critical',
        'Geçersiz P/L Değeri',
        'Kapalı işlemin kâr/zarar (P/L) sayısal değeri okunamadı.',
        false
      );
    } else if (pnl !== null) {
      if ((result === 'Loss' && pnl > 0) || (result === 'Win' && pnl < 0) || (result === 'BE' && Math.abs(pnl) > 0.01)) {
        pushIssue(
          'pnl_mismatch',
          'critical',
          'Sonuç ve P/L İşaret Uyumsuzluğu',
          `Sonuç "${result}" olarak kayıtlı, ancak ham P/L değeri ${pnl}.`,
          true
        );
      }
    }

    // 3. Invalid datetime
    if (!datetime || safeDateTimestamp(datetime) === 0) {
      pushIssue(
        'invalid_datetime',
        'warn',
        'Tarih / Saat Geçersiz',
        'İşlem tarihi eksik veya geçerli bir tarih biçiminde değil.',
        false
      );
    }

    // 4. Entry / Exit / SL validation
    const direction = String(t.direction || 'Long') === 'Short' ? 'Short' : 'Long';
    const entry = toFiniteNumberOrNull(t.entryPrice);
    const exit = toFiniteNumberOrNull(t.exitPrice);
    const sl = toFiniteNumberOrNull(t.stopLoss);
    if (entry !== null && sl !== null && sl > 0 && entry > 0) {
      const slBad = direction === 'Long' ? sl >= entry : sl <= entry;
      if (slBad) {
        pushIssue(
          'invalid_sl_direction',
          'critical',
          'Stop Loss Yön Hatası',
          `${direction} işlemde SL (${sl}) giriş fiyatının (${entry}) ters tarafında veya eşit.`,
          false
        );
      }
    }

    if (result !== 'Open' && t.status !== 'OPEN' && (entry === null || exit === null || sl === null)) {
      const missing: string[] = [];
      if (entry === null) missing.push('Giriş');
      if (exit === null) missing.push('Çıkış');
      if (sl === null) missing.push('Stop Loss');
      pushIssue(
        'missing_prices',
        'info',
        'Eksik Fiyat Bilgisi',
        `Eksik alanlar: ${missing.join(', ')} (R:R ve kalite analizini sınırlar).`,
        false
      );
    }

    // 5. Invalid lot if specified
    if (t.lot !== null && t.lot !== undefined && t.lot !== '') {
      const lotNum = Number(t.lot);
      if (!Number.isFinite(lotNum) || lotNum <= 0) {
        pushIssue(
          'invalid_lot',
          'warn',
          'Geçersiz Lot Miktarı',
          `Kayıtlı lot değeri (${String(t.lot)}) sıfır veya negatif.`,
          false
        );
      }
    }

    // 6. Missing or unmapped strategy
    const strat = String(t.strategy || '').trim();
    if (!strat || strat === 'Varsayılan Setup') {
      pushIssue(
        'missing_strategy',
        'info',
        'Strateji Etiketi Varsayılan / Eksik',
        'Strateji bazlı analiz doğruluğu için tanımlı bir strateji seçin.',
        false
      );
    } else if (strategyNamesLower.size > 0 && !strategyNamesLower.has(strat.toLowerCase())) {
      pushIssue(
        'missing_strategy',
        'warn',
        'Tanımsız Strateji Referansı',
        `"${strat}" Strateji Merkezi listesinde tanımlı değil.`,
        false
      );
    }

    // 7. Duplicate fingerprint
    if (datetime && pair && pnl !== null) {
      const fp = computeTradeDuplicateFingerprint({
        pair,
        direction,
        datetime,
        pnl,
      });
      const prevCount = fpMap.get(fp) || 0;
      fpMap.set(fp, prevCount + 1);
      if (prevCount >= 1) {
        pushIssue(
          'duplicate_candidate',
          'warn',
          'Olası Mükerrer İşlem',
          `Aynı parite (${pair}), yön, dakika ve P/L (${pnl}) ile birden fazla kayıt bulundu.`,
          false
        );
      }
    }

    // 8. Partial exit consistency check (% <= 100 and P/L sum vs trade P/L)
    if (Array.isArray(t.partialExits) && t.partialExits.length > 0) {
      let pctSum = 0;
      let pnlSum = 0;
      let hasExplicitPartialPnl = false;
      for (const pe of t.partialExits as Array<Record<string, unknown>>) {
        if (!pe || typeof pe !== 'object') continue;
        const pct = Number(pe.pct);
        if (Number.isFinite(pct)) pctSum += pct;
        if (pe.pnl !== null && pe.pnl !== undefined && pe.pnl !== '') {
          const pVal = Number(pe.pnl);
          if (Number.isFinite(pVal)) {
            pnlSum += pVal;
            hasExplicitPartialPnl = true;
          }
        }
      }
      if (pctSum > 100.01) {
        pushIssue(
          'partial_exit_mismatch',
          'warn',
          'Kısmi Çıkış Yüzde Taşması',
          `Kısmi çıkış yüzdeleri toplamı %${pctSum.toFixed(1)} ile %100 sınırını aşıyor.`,
          false
        );
      } else if (hasExplicitPartialPnl && pnl !== null && Math.abs(pnlSum - pnl) > 0.05) {
        pushIssue(
          'partial_exit_mismatch',
          'warn',
          'Kısmi Çıkış P/L Uyuşmazlığı',
          `Kısmi çıkış toplamı (${pnlSum.toFixed(2)}) ile işlem P/L değeri (${pnl.toFixed(2)}) uyuşmuyor.`,
          true
        );
      }
    }
  }
}

export function auditJournalDataQuality(input: {
  trades?: ReadonlyArray<Record<string, unknown>>;
  backtestTrades?: ReadonlyArray<Record<string, unknown>>;
  accounts?: ReadonlyArray<Record<string, unknown>>;
  strategies?: ReadonlyArray<Record<string, unknown>>;
}): DataQualityAuditResult {
  const trades = Array.isArray(input.trades) ? input.trades : [];
  const backtestTrades = Array.isArray(input.backtestTrades) ? input.backtestTrades : [];
  const accountIds = new Set(
    (Array.isArray(input.accounts) ? input.accounts : [])
      .map((a) => String(a?.id || '').trim())
      .filter(Boolean)
  );
  const strategyNamesLower = new Set(
    (Array.isArray(input.strategies) ? input.strategies : [])
      .map((s) => String(s?.name || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const issues: DataQualityIssue[] = [];
  const affectedTradeKeys = new Set<string>();

  auditPool(trades, 'journal', accountIds, strategyNamesLower, issues, affectedTradeKeys);
  auditPool(backtestTrades, 'backtest', accountIds, strategyNamesLower, issues, affectedTradeKeys);

  const sevRank: Record<DataQualitySeverity, number> = { critical: 0, warn: 1, info: 2 };
  issues.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  const totalChecked = trades.length + backtestTrades.length;
  const affectedTradesCount = affectedTradeKeys.size;
  const cleanTradesCount = Math.max(0, totalChecked - affectedTradesCount);

  return {
    totalChecked,
    journalChecked: trades.length,
    backtestChecked: backtestTrades.length,
    cleanTradesCount,
    affectedTradesCount,
    issueCount: issues.length,
    repairableCount: issues.filter((i) => i.autoRepairable).length,
    orphanCount: issues.filter((i) => i.type === 'orphan_account').length,
    pnlMismatchCount: issues.filter((i) => i.type === 'pnl_mismatch').length,
    partialExitMismatchCount: issues.filter((i) => i.type === 'partial_exit_mismatch').length,
    issues,
  };
}

export function repairOrphanedTradeAccounts(
  trades: Array<Record<string, unknown>>,
  validAccountIds: ReadonlySet<string>,
  fallbackAccountId: string,
  updatedAt = new Date().toISOString()
): string[] {
  if (!Array.isArray(trades) || !fallbackAccountId) return [];
  const updatedIds: string[] = [];
  for (const t of trades) {
    if (!t || typeof t !== 'object') continue;
    const accId = String(t.accountId || '').trim();
    if (accId && !validAccountIds.has(accId)) {
      t.accountId = fallbackAccountId;
      t.updatedAt = updatedAt;
      if (t.id) updatedIds.push(String(t.id));
    }
  }
  return updatedIds;
}

export function repairMismatchedTradePnls(
  trades: Array<Record<string, unknown>>,
  updatedAt = new Date().toISOString()
): string[] {
  if (!Array.isArray(trades)) return [];
  const updatedIds: string[] = [];
  for (const t of trades) {
    if (!t || typeof t !== 'object') continue;
    const pnl = Number(t.pnl);
    if (!Number.isFinite(pnl)) continue;
    const res = String(t.result || '');
    let nextPnl = pnl;
    if (res === 'Loss' && pnl > 0) nextPnl = -Math.abs(pnl);
    else if (res === 'Win' && pnl < 0) nextPnl = Math.abs(pnl);
    else if (res === 'BE' && Math.abs(pnl) > 0.01) nextPnl = 0;

    if (nextPnl !== pnl) {
      t.pnl = nextPnl;
      t.updatedAt = updatedAt;
      if (t.id) updatedIds.push(String(t.id));
    }
  }
  return updatedIds;
}

export function repairPartialExitTotals(
  trades: Array<Record<string, unknown>>,
  updatedAt = new Date().toISOString()
): string[] {
  if (!Array.isArray(trades)) return [];
  const updatedIds: string[] = [];
  for (const t of trades) {
    if (!t || typeof t !== 'object' || !Array.isArray(t.partialExits) || t.partialExits.length === 0) continue;
    let sum = 0;
    let hasExplicit = false;
    for (const pe of t.partialExits as Array<Record<string, unknown>>) {
      if (!pe || typeof pe !== 'object') continue;
      if (pe.pnl !== null && pe.pnl !== undefined && pe.pnl !== '') {
        const val = Number(pe.pnl);
        if (Number.isFinite(val)) {
          sum += val;
          hasExplicit = true;
        }
      }
    }
    if (!hasExplicit) continue;
    const rounded = Number(sum.toFixed(2));
    const curPnl = Number(t.pnl);
    if (!Number.isFinite(curPnl) || Math.abs(rounded - curPnl) > 0.05) {
      t.pnl = rounded;
      if (rounded > 0.01) t.result = 'Win';
      else if (rounded < -0.01) t.result = 'Loss';
      else t.result = 'BE';
      t.updatedAt = updatedAt;
      if (t.id) updatedIds.push(String(t.id));
    }
  }
  return updatedIds;
}

let activeDqFilter: 'all' | 'critical' | 'warn' | 'info' = 'all';

export function renderDataQualityCenterCard(
  container: HTMLElement | null,
  audit: DataQualityAuditResult,
  handlers: {
    onInspectTrade: (tradeId: string, pool: DataQualityPool) => void;
    onRepairOrphans: () => void;
    onRepairPnlSigns: () => void;
    onRepairPartialExits?: () => void;
  }
): void {
  if (!container) return;

  container.className = 'glass-surface pj-dq-card';
  container.replaceChildren();

  const head = document.createElement('div');
  head.className = 'pj-card-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'pj-card-title-row';
  const title = document.createElement('h3');
  title.className = 'pj-card-title';
  title.textContent = 'Veri Kalitesi & Bütünlük Merkezi';
  const badge = document.createElement('span');
  badge.className = 'pj-badge-rule';
  badge.textContent = 'Kural tabanlı';
  titleWrap.append(title, badge);

  const repairWrap = document.createElement('div');
  repairWrap.className = 'pj-dq-repair-actions';
  if (audit.orphanCount > 0) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pjDqRepairOrphansBtn';
    btn.className = 'global-filter-reset-btn';
    btn.style.cssText = 'padding:5px 11px;font-size:0.75rem;';
    btn.textContent = `Sahipsiz Hesapları Onar (${audit.orphanCount})`;
    btn.addEventListener('click', handlers.onRepairOrphans);
    repairWrap.appendChild(btn);
  }
  if (audit.pnlMismatchCount > 0) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pjDqRepairPnlBtn';
    btn.className = 'global-filter-reset-btn';
    btn.style.cssText = 'padding:5px 11px;font-size:0.75rem;';
    btn.textContent = `P/L İşaretlerini Düzelt (${audit.pnlMismatchCount})`;
    btn.addEventListener('click', handlers.onRepairPnlSigns);
    repairWrap.appendChild(btn);
  }
  if (audit.partialExitMismatchCount > 0 && typeof handlers.onRepairPartialExits === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pjDqRepairPartialsBtn';
    btn.className = 'global-filter-reset-btn';
    btn.style.cssText = 'padding:5px 11px;font-size:0.75rem;';
    btn.textContent = `Kısmi Çıkış Toplamına Eşitle (${audit.partialExitMismatchCount})`;
    btn.addEventListener('click', handlers.onRepairPartialExits);
    repairWrap.appendChild(btn);
  }

  head.append(titleWrap, repairWrap);
  container.appendChild(head);

  const summary = document.createElement('div');
  summary.className = 'pj-dq-summary-grid';
  const stats = [
    { label: 'Taranan İşlem', val: String(audit.totalChecked), tone: '' },
    { label: 'Temiz Kayıt', val: String(audit.cleanTradesCount), tone: 'is-green' },
    { label: 'Tespit Edilen Bulgu', val: String(audit.issueCount), tone: audit.issueCount > 0 ? 'is-warn' : 'is-green' },
    { label: 'Otomatik Onarılabilir', val: String(audit.repairableCount), tone: audit.repairableCount > 0 ? 'is-cyan' : '' },
  ];
  for (const s of stats) {
    const box = document.createElement('div');
    box.className = 'pj-dq-stat-box';
    const k = document.createElement('span');
    k.textContent = s.label;
    const v = document.createElement('strong');
    v.className = `pj-tabular ${s.tone}`;
    v.textContent = s.val;
    box.append(k, v);
    summary.appendChild(box);
  }
  container.appendChild(summary);

  if (audit.issues.length === 0) {
    const ok = document.createElement('div');
    ok.className = 'pj-risk-ok-box';
    const dot = document.createElement('span');
    dot.className = 'pj-risk-ok-dot';
    const txt = document.createElement('span');
    txt.textContent =
      audit.totalChecked === 0
        ? 'Henüz taranacak işlem kaydı bulunmuyor.'
        : 'Tüm canlı ve backtest işlem kayıtları bütünlük kontrollerinden geçti.';
    ok.append(dot, txt);
    container.appendChild(ok);
    return;
  }

  const filterBar = document.createElement('div');
  filterBar.className = 'pj-dq-filter-bar';
  const filters: Array<{ id: typeof activeDqFilter; label: string }> = [
    { id: 'all', label: `Tümü (${audit.issues.length})` },
    { id: 'critical', label: `Kritik (${audit.issues.filter((i) => i.severity === 'critical').length})` },
    { id: 'warn', label: `Uyarı (${audit.issues.filter((i) => i.severity === 'warn').length})` },
    { id: 'info', label: `Bilgi (${audit.issues.filter((i) => i.severity === 'info').length})` },
  ];

  const listWrap = document.createElement('div');
  listWrap.className = 'pj-dq-list';

  const paintList = () => {
    listWrap.replaceChildren();
    const visible =
      activeDqFilter === 'all'
        ? audit.issues
        : audit.issues.filter((i) => i.severity === activeDqFilter);

    if (visible.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'pj-risk-empty';
      empty.textContent = 'Bu seviyede veri kalitesi bulgusu yok.';
      listWrap.appendChild(empty);
      return;
    }

    for (const issue of visible.slice(0, 60)) {
      const row = document.createElement('div');
      row.className = `pj-dq-row is-${issue.severity}`;

      const info = document.createElement('div');
      info.className = 'pj-dq-row-info';

      const top = document.createElement('div');
      top.className = 'pj-dq-row-top';
      const sev = document.createElement('span');
      sev.className = `pj-dq-sev is-${issue.severity}`;
      sev.textContent = issue.severity === 'critical' ? 'KRİTİK' : issue.severity === 'warn' ? 'UYARI' : 'BİLGİ';
      const poolPill = document.createElement('span');
      poolPill.className = 'pj-dq-pool-pill';
      poolPill.textContent = issue.pool === 'backtest' ? 'Backtest' : 'Günlük';
      const titleEl = document.createElement('strong');
      titleEl.textContent = `${issue.pair} · ${issue.title}`;
      top.append(sev, poolPill, titleEl);

      const det = document.createElement('div');
      det.className = 'pj-dq-row-detail';
      det.textContent = `${issue.datetime ? issue.datetime.slice(0, 16).replace('T', ' ') + ' · ' : ''}${issue.detail}`;

      info.append(top, det);

      const act = document.createElement('button');
      act.type = 'button';
      act.className = 'global-filter-reset-btn';
      act.style.cssText = 'padding:4px 10px;font-size:0.74rem;flex-shrink:0;';
      act.textContent = 'Düzenle';
      act.addEventListener('click', () => handlers.onInspectTrade(issue.tradeId, issue.pool));

      row.append(info, act);
      listWrap.appendChild(row);
    }

    if (visible.length > 60) {
      const more = document.createElement('div');
      more.className = 'pj-dq-more-note';
      more.textContent = `İlk 60 bulgu gösteriliyor (toplam ${visible.length}).`;
      listWrap.appendChild(more);
    }
  };

  filters.forEach((f) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `pj-dq-filter-btn ${activeDqFilter === f.id ? 'active' : ''}`;
    pill.textContent = f.label;
    pill.addEventListener('click', () => {
      activeDqFilter = f.id;
      filterBar.querySelectorAll('.pj-dq-filter-btn').forEach((el, idx) => {
        el.classList.toggle('active', filters[idx].id === activeDqFilter);
      });
      paintList();
    });
    filterBar.appendChild(pill);
  });

  paintList();
  container.append(filterBar, listWrap);
}
