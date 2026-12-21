import './studio-layout.css';
import { createReviewDesk } from './review-desk.ts';
import './workspace-refresh.css';
import { createActivityCalendar } from './workspace-calendar.ts';
import './liquid-cards.ts';
import './liquid-glass.css';
import { renderJournalInsights } from './journal-insights.ts';
import './premium-workspace.css';
import { buildWorkspaceSeries, type WorkspaceTrade } from './workspace-series.ts';

interface Snapshot {
  trades: WorkspaceTrade[];
  metrics: { netPnl: number; winRate: number | string; profitFactor: number | string; maxDrawdown: number };
  currency: string;
  account: string;
  actions: { add: () => void; importCsv: () => void; open: (id: string) => void };
}

const icons = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  arrow: '<path d="M9 18l6-6-6-6"/>',
  pulse: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
};
function icon(name: keyof typeof icons): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, value?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (value !== undefined) el.textContent = value;
  return el;
}
function money(n: number, currency: string): string {
  return `${n < 0 ? '−' : ''}${currency}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
let snapshot: Snapshot | undefined;
let period: 'all' | '30d' | '7d' = 'all';
let root: HTMLElement | null = null;

function mount(): void {
  const filter = document.getElementById('overviewFilterBar');
  if (!filter || root?.isConnected) return;
  root = element('section', 'pw-workspace');
  root.setAttribute('aria-label', 'Performans çalışma alanı');
  filter.insertAdjacentElement('afterend', root);
  if (window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
    root.addEventListener('pointermove', (event) => {
      const panel = (event.target as Element).closest<HTMLElement>('.pw-panel');
      if (!panel) return;
      const bounds = panel.getBoundingClientRect();
      panel.style.setProperty('--glass-x', ((event.clientX - bounds.left) / bounds.width * 100) + '%');
      panel.style.setProperty('--glass-y', ((event.clientY - bounds.top) / bounds.height * 100) + '%');
    }, { passive: true });
  }
  document.getElementById('sec-overview')?.classList.add('pw-enhanced');
}

function render(): void {
  mount();
  if (!root || !snapshot) return;
  const data = snapshot;
  root.replaceChildren();
  const head = element('div', 'pw-heading');
  const intro = element('div', 'pw-intro');
  const eyebrow = element('div', 'pw-eyebrow');
  eyebrow.innerHTML = `${icon('pulse')} <span>PERFORMANS MASASI</span>`;
  intro.append(eyebrow, element('h1', 'pw-title', 'Performans masası'), element('p', 'pw-subtitle', `${data.account} · İşlem performansının özeti`));
  const actions = element('div', 'pw-actions');
  const importBtn = element('button', 'pw-button pw-secondary');
  importBtn.type = 'button'; importBtn.innerHTML = `${icon('upload')}<span>CSV aktar</span>`;
  importBtn.onclick = () => data.actions.importCsv();
  const addBtn = element('button', 'pw-button pw-primary');
  addBtn.type = 'button'; addBtn.innerHTML = `${icon('plus')}<span>İşlem ekle</span>`;
  addBtn.onclick = () => data.actions.add();
  actions.append(importBtn, addBtn); head.append(intro, actions); root.append(head);

  const summary = element('div', 'pw-summary');
  const closedCount = data.trades.filter(t => t.result !== 'Open' && t.status !== 'OPEN').length;
  const summaryItems: Array<[string, string, string]> = [
    ['Kapalı işlem', String(closedCount), 'Seçili filtreler'],
    ['Kazanma oranı', closedCount ? String(data.metrics.winRate) + '%' : '—', 'Başabaş hariç'],
    ['Kâr faktörü', closedCount ? String(data.metrics.profitFactor) : '—', 'Brüt kazanç / kayıp'],
    ['Maks. düşüş', closedCount ? money(data.metrics.maxDrawdown, data.currency) : '—', 'Kümülatif sonuç']
  ];
  for (const [label, value, caption] of summaryItems) {
    const tile = element('article', 'pw-panel pw-summary-tile');
    tile.append(element('div', 'pw-label', label), element('strong', 'pw-summary-value', value), element('span', 'pw-muted', caption));
    summary.append(tile);
  }
  root.append(summary);
  const quick = element('nav', 'wc-quick-nav');
  quick.setAttribute('aria-label', 'Çalışma alanı kısayolları');
  const switchTab = (window as unknown as { switchTab?: (tab: string) => void }).switchTab;
  for (const [label, tab] of [['Günlük','journal'],['Takvim','calendar'],['Analiz','analytics'],['Raporlar','reports']] as const) {
    const b = element('button', 'wc-quick-link', label);
    b.type = 'button'; b.onclick = () => switchTab?.(tab); quick.append(b);
  }
  const compact = element('button', 'wc-quick-link wc-mode', 'Detaylı paneller');
  compact.type = 'button';
  const section = document.getElementById('sec-overview');
  let isCompact = section?.classList.contains('pw-compact') ?? true;
  if (section && !section.dataset.wcMode) {
    isCompact = true; section.classList.add('pw-compact'); section.dataset.wcMode = '1';
  }
  const syncMode = () => {
    compact.textContent = isCompact ? 'Detaylı panelleri göster' : 'Sade görünüm';
    compact.setAttribute('aria-pressed', String(!isCompact));
  };
  syncMode();
  compact.onclick = () => {
    isCompact = !isCompact; section?.classList.toggle('pw-compact', isCompact); syncMode();
    window.dispatchEvent(new Event('resize'));
  };
  quick.append(compact); root.append(quick);
  const grid = element('div', 'pw-grid');
  const chart = element('article', 'pw-panel pw-chart-panel');
  const series = buildWorkspaceSeries(data.trades, period);
  const chartHead = element('div', 'pw-panel-head');
  const chartIntro = element('div', 'pw-chart-intro');
  const net = series.at(-1)?.value ?? 0;
  chartIntro.append(element('div', 'pw-label', 'DÖNEM NET SONUCU'), element('div', `pw-total ${net < 0 ? 'pw-negative' : 'pw-positive'}`, money(net, data.currency)));
  const tabs = element('div', 'pw-periods'); tabs.setAttribute('aria-label', 'Grafik dönemi');
  for (const [key, label] of [['all', 'Tümü'], ['30d', '30G'], ['7d', '7G']] as const) {
    const button = element('button', key === period ? 'pw-period active' : 'pw-period', label);
    button.type = 'button'; button.setAttribute('aria-pressed', String(key === period));
    button.onclick = () => { period = key; render(); root?.querySelector<HTMLButtonElement>(`.pw-period.active`)?.focus(); };
    tabs.append(button);
  }
  chartHead.append(chartIntro, tabs); chart.append(chartHead);
  const plot = element('div', 'pw-plot');
  if (series.length < 2) {
    const empty = element('div', 'pw-empty-chart');
    empty.append(element('span', '', 'Bu dönem için kapalı işlem bulunmuyor.'));
    const demo = element('button', 'pw-button pw-secondary', 'Örnek verilerle keşfet');
    demo.type = 'button'; demo.onclick = () => { window.location.hash = '#/demo'; };
    empty.append(demo); plot.append(empty);
  } else {
    const low = series.reduce((v, p) => Math.min(v, p.value), 0);
    const high = series.reduce((v, p) => Math.max(v, p.value), 0);
    const range = high - low || 1;
    const x = (i: number) => 8 + i * 692 / (series.length - 1);
    const y = (v: number) => 14 + (high - v) / range * 162;
    const points = series.map((p, i) => `${x(i).toFixed(2)},${y(p.value).toFixed(2)}`);
    const color = series[series.length - 1].value < 0 ? '#f08091' : '#51d5b1';
    const svg = element('div', 'pw-svg');
    svg.innerHTML = `<svg viewBox="0 0 708 190" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="pwArea" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${[14,54.5,95,135.5,176].map(v => `<path d="M8 ${v}H700" stroke="currentColor" stroke-opacity=".13" stroke-dasharray="3 5"/>`).join('')}<path d="M${points.join(' L')} L700 186 L8 186 Z" fill="url(#pwArea)"/><path d="M${points.join(' L')}" fill="none" stroke="${color}" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/><circle class="pw-dot" cx="700" cy="${y(series[series.length - 1].value)}" r="4" fill="${color}" stroke="#111a26" stroke-width="2"/></svg>`;
    const tooltip = element('div', 'pw-tooltip'); tooltip.hidden = true;
    plot.tabIndex = 0; plot.setAttribute('role', 'group'); plot.setAttribute('aria-label', 'Kümülatif sonuç grafiği. Ok tuşlarıyla işlemler arasında gezin.');
    let selected = series.length - 1;
    const show = (i: number) => {
      selected = Math.max(0, Math.min(series.length - 1, i));
      const p = series[selected];
      const dot = svg.querySelector('.pw-dot');
      dot?.setAttribute('cx', String(x(selected))); dot?.setAttribute('cy', String(y(p.value)));
      tooltip.textContent = `${p.label} · ${money(p.value, data.currency)}`;
      tooltip.hidden = false;
    };
    plot.onpointermove = e => { const rect = plot.getBoundingClientRect(); show(Math.round((e.clientX - rect.left) / rect.width * (series.length - 1))); };
    const reset = () => { tooltip.hidden = true; const dot = svg.querySelector('.pw-dot'); dot?.setAttribute('cx', '700'); dot?.setAttribute('cy', String(y(series[series.length - 1].value))); };
    plot.onpointerleave = reset; plot.onblur = reset;
    plot.onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(selected + (e.key === 'ArrowLeft' ? -1 : 1)); } };
    tooltip.setAttribute('aria-live', 'polite'); plot.append(svg, tooltip);
  }
  chart.append(plot);
  const foot = element('div', 'pw-chart-foot');
  foot.append(element('span', 'pw-label', 'KÜMÜLATİF KÂR / ZARAR'), element('span', 'pw-muted', `${series.length > 1 ? series.length - 1 : 0} kapalı işlem`));
  chart.append(foot);

  const recent = element('article', 'pw-panel pw-recent');
  const recentHead = element('div', 'pw-recent-head');
  recentHead.append(element('div', 'pw-label', 'İŞLEM AKIŞI'), element('h2', 'pw-section-title', 'Son işlemler'));
  recent.append(recentHead);
  const rows = element('div', 'pw-rows');
  const latest = data.trades.filter(t => t.result !== 'Open' && t.status !== 'OPEN').slice().sort((a,b) => Date.parse(b.datetime || b.date || '') - Date.parse(a.datetime || a.date || '')).slice(0, 5);
  if (!latest.length) rows.append(element('p', 'pw-empty', 'Henüz kapalı işlem yok. İlk işlemini ekleyerek başla.'));
  for (const t of latest) {
    const row = element('button', 'pw-row'); row.type = 'button'; row.disabled = !t.id;
    const pair = String(t.pair || 'İşlem');
    const mark = element('span', 'pw-mark', pair.slice(0, 2).toUpperCase());
    const desc = element('span', 'pw-row-desc');
    const dt = new Date(t.datetime || t.date || '');
    desc.append(element('strong', 'pw-pair', pair), element('small', 'pw-muted', `${t.direction || t.type || 'İşlem'} · ${Number.isFinite(dt.getTime()) ? dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) : 'Tarih yok'}`));
    const raw = Number(t.pnl) || 0;
    const pnl = t.result === 'Loss' ? -Math.abs(raw) : t.result === 'Win' ? Math.abs(raw) : t.result === 'BE' ? 0 : raw;
    row.append(mark, desc, element('span', `pw-row-pnl ${pnl < 0 ? 'pw-negative' : 'pw-positive'}`, money(pnl, data.currency)));
    if (t.id) row.onclick = () => data.actions.open(String(t.id));
    rows.append(row);
  }
  recent.append(rows); grid.append(chart, recent); const reviewLayout = element('div', 'rd-layout');
  reviewLayout.append(createActivityCalendar(data.trades, data.currency, data.actions.open), createReviewDesk(data.trades));
  root.append(grid, reviewLayout, renderJournalInsights(data.trades));
}

window.addEventListener('pj:workspace-snapshot', (event: Event) => {
  snapshot = (event as CustomEvent<Snapshot>).detail;
  render();
});
