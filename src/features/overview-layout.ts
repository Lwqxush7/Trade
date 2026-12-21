export type DashboardWidgetId =
  | 'propTracker'
  | 'riskGuard'
  | 'propScore'
  | 'kpis'
  | 'chartsPrimary'
  | 'chartsSecondary'
  | 'weeklyGoals'
  | 'visualInsights';

export type DashboardWidgetSize = 'compact' | 'normal' | 'wide';

export interface DashboardWidgetLayoutItem {
  id: DashboardWidgetId;
  label: string;
  visible: boolean;
  size?: DashboardWidgetSize;
}

export const DEFAULT_DASHBOARD_WIDGETS: readonly { id: DashboardWidgetId; label: string }[] = [
  { id: 'propTracker', label: 'Prop Firm & Risk Takibi' },
  { id: 'riskGuard', label: 'Dikkat · Risk Koruyucu' },
  { id: 'propScore', label: 'Prop Skoru (6 Eksen)' },
  { id: 'kpis', label: 'Ana Performans Kartları (KPI)' },
  { id: 'chartsPrimary', label: 'Equity Curve & Sonuç Dağılımı' },
  { id: 'chartsSecondary', label: 'Long/Short, Aylık & En İyi/Kötü' },
  { id: 'visualInsights', label: 'Görsel İçgörü Kartları (Heatmap & Seanslar)' },
  { id: 'weeklyGoals', label: 'Bu Haftanın Özeti & Hedefler' },
] as const;

function normalizeWidgetSize(raw: unknown): DashboardWidgetSize {
  return raw === 'compact' || raw === 'wide' || raw === 'normal' ? raw : 'normal';
}

export function getDefaultDashboardLayout(): DashboardWidgetLayoutItem[] {
  return DEFAULT_DASHBOARD_WIDGETS.map((w) => ({
    id: w.id,
    label: w.label,
    visible: true,
    size: 'normal',
  }));
}

export function normalizeDashboardLayout(raw: unknown): DashboardWidgetLayoutItem[] {
  const defMap = new Map(DEFAULT_DASHBOARD_WIDGETS.map((w) => [w.id, w.label]));
  if (!Array.isArray(raw) || raw.length === 0) {
    return getDefaultDashboardLayout();
  }

  const seen = new Set<DashboardWidgetId>();
  const out: DashboardWidgetLayoutItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawId = rec.id as DashboardWidgetId;
    const label = defMap.get(rawId);
    if (!label || seen.has(rawId)) continue;
    seen.add(rawId);
    out.push({
      id: rawId,
      label,
      visible: rec.visible !== false,
      size: normalizeWidgetSize(rec.size),
    });
  }

  // Append any newly introduced widgets in default position if missing from old saved settings
  for (const w of DEFAULT_DASHBOARD_WIDGETS) {
    if (!seen.has(w.id)) {
      out.push({ id: w.id, label: w.label, visible: true, size: 'normal' });
    }
  }
  return out;
}

export function moveDashboardWidget(
  layout: ReadonlyArray<DashboardWidgetLayoutItem>,
  id: DashboardWidgetId,
  direction: 'up' | 'down'
): DashboardWidgetLayoutItem[] {
  const next = layout.map((x) => ({ ...x }));
  const idx = next.findIndex((x) => x.id === id);
  if (idx < 0) return next;
  const swapWith = direction === 'up' ? idx - 1 : idx + 1;
  if (swapWith < 0 || swapWith >= next.length) return next;
  const tmp = next[idx];
  next[idx] = next[swapWith];
  next[swapWith] = tmp;
  return next;
}

export function toggleDashboardWidgetVisibility(
  layout: ReadonlyArray<DashboardWidgetLayoutItem>,
  id: DashboardWidgetId,
  visible?: boolean
): DashboardWidgetLayoutItem[] {
  return layout.map((x) =>
    x.id === id ? { ...x, visible: visible !== undefined ? visible : !x.visible } : { ...x }
  );
}

export function setDashboardWidgetSize(
  layout: ReadonlyArray<DashboardWidgetLayoutItem>,
  id: DashboardWidgetId,
  size: DashboardWidgetSize
): DashboardWidgetLayoutItem[] {
  const safeSize = normalizeWidgetSize(size);
  return layout.map((x) => (x.id === id ? { ...x, size: safeSize } : { ...x }));
}

export function applyOverviewDashboardLayout(
  secOverview: HTMLElement | null,
  rawLayout: unknown
): DashboardWidgetLayoutItem[] {
  const layout = normalizeDashboardLayout(rawLayout);
  if (!secOverview) return layout;

  const widgetSelectorMap: Record<DashboardWidgetId, string> = {
    propTracker: '#propAccountTrackerCard',
    riskGuard: '#pjRiskGuardCard',
    propScore: '#pjPropScoreCard',
    kpis: '.stats-grid',
    chartsPrimary: '.dashboard-charts-grid',
    chartsSecondary: '.dashboard-secondary-grid',
    visualInsights: '#pjOverviewVisualGrid',
    weeklyGoals: '#pjOverviewWidgetsGrid',
  };

  layout.forEach((item, idx) => {
    const el = secOverview.querySelector(widgetSelectorMap[item.id]) as HTMLElement | null;
    if (!el) return;
    const sz = normalizeWidgetSize(item.size);
    el.style.order = String(idx + 1);
    el.hidden = !item.visible;
    el.classList.toggle('pj-widget-hidden', !item.visible);
    el.classList.remove('pj-widget-size-compact', 'pj-widget-size-normal', 'pj-widget-size-wide');
    el.classList.add(`pj-widget-size-${sz}`);
    el.dataset.pjSize = sz;
  });

  return layout;
}

export interface SavedOverviewPreset {
  id: string;
  name: string;
  layout: DashboardWidgetLayoutItem[];
  favoriteKpis?: string[];
}

export const BUILT_IN_OVERVIEW_PRESETS: ReadonlyArray<SavedOverviewPreset> = [
  {
    id: 'preset_prop_focus',
    name: 'Prop Risk Odağı',
    layout: [
      { id: 'propTracker', label: 'Prop Firm & Risk Takibi', visible: true },
      { id: 'riskGuard', label: 'Dikkat · Risk Koruyucu', visible: true },
      { id: 'kpis', label: 'Ana Performans Kartları (KPI)', visible: true },
      { id: 'propScore', label: 'Prop Skoru (6 Eksen)', visible: true },
      { id: 'chartsPrimary', label: 'Equity Curve & Sonuç Dağılımı', visible: true },
      { id: 'weeklyGoals', label: 'Bu Haftanın Özeti & Hedefler', visible: true },
      { id: 'chartsSecondary', label: 'Long/Short, Aylık & En İyi/Kötü', visible: false },
    ],
    favoriteKpis: ['netPnl', 'winRate', 'profitFactor', 'maxDd'],
  },
  {
    id: 'preset_compact',
    name: 'Hızlı Özet (Kompakt)',
    layout: [
      { id: 'kpis', label: 'Ana Performans Kartları (KPI)', visible: true },
      { id: 'chartsPrimary', label: 'Equity Curve & Sonuç Dağılımı', visible: true },
      { id: 'weeklyGoals', label: 'Bu Haftanın Özeti & Hedefler', visible: true },
      { id: 'propTracker', label: 'Prop Firm & Risk Takibi', visible: false },
      { id: 'riskGuard', label: 'Dikkat · Risk Koruyucu', visible: false },
      { id: 'propScore', label: 'Prop Skoru (6 Eksen)', visible: false },
      { id: 'chartsSecondary', label: 'Long/Short, Aylık & En İyi/Kötü', visible: false },
    ],
    favoriteKpis: ['netPnl', 'winRate', 'avgR'],
  },
];

export const ALL_FAVORITE_KPI_OPTIONS: readonly { id: string; label: string }[] = [
  { id: 'netPnl', label: 'Net P/L ($)' },
  { id: 'winRate', label: 'Win Rate (%)' },
  { id: 'profitFactor', label: 'Profit Factor' },
  { id: 'avgR', label: 'Ortalama R' },
  { id: 'maxDd', label: 'Maks. Drawdown' },
  { id: 'expectancy', label: 'Expectancy ($)' },
] as const;

export function normalizeFavoriteKpis(raw: unknown): string[] {
  const validIds = new Set(ALL_FAVORITE_KPI_OPTIONS.map((k) => k.id));
  if (!Array.isArray(raw)) return ['netPnl', 'winRate', 'profitFactor', 'avgR'];
  const out: string[] = [];
  for (const x of raw) {
    const id = String(x || '');
    if (validIds.has(id) && !out.includes(id)) out.push(id);
  }
  return out.length > 0 ? out : ['netPnl', 'winRate', 'profitFactor', 'avgR'];
}

export function normalizeSavedOverviewPresets(raw: unknown): SavedOverviewPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedOverviewPreset[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = String(rec.id || '').trim();
    const name = String(rec.name || '').trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: name.slice(0, 40),
      layout: normalizeDashboardLayout(rec.layout),
      favoriteKpis: Array.isArray(rec.favoriteKpis) ? normalizeFavoriteKpis(rec.favoriteKpis) : undefined,
    });
  }
  return out;
}

