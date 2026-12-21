export interface PerfSample {
  name: string;
  durationMs: number;
  at: number;
  detail?: string;
}

export interface PerfSnapshot {
  initialLoadMs: number | null;
  fcpMs: number | null;
  longTaskCount: number;
  longTaskMaxMs: number;
  routeSwitches: Record<string, { lastMs: number; avgMs: number; count: number }>;
  renders: Record<string, { lastMs: number; maxMs: number; count: number }>;
  chartInit: { lastMs: number; totalMs: number; count: number };
  analyticsCalc: { lastMs: number; maxMs: number; count: number };
  csvParse: { lastMs: number; lastRows: number; count: number };
  firebaseOps: { reads: number; writes: number; batchedWrites: number; errors: number; lastSyncMs: number };
  cache: { hits: number; misses: number; hitRatePct: number };
  networkErrors: number;
  memoryMb: { used: number; total: number } | null;
  recentSamples: PerfSample[];
}

const DEV_PERF_KEY = 'pj_dev_perf_ui';
const MAX_SAMPLES = 40;

class PerformanceMonitorEngine {
  private initialLoadMs: number | null = null;
  private fcpMs: number | null = null;
  private longTaskCount = 0;
  private longTaskMaxMs = 0;
  private routeStats = new Map<string, { lastMs: number; totalMs: number; count: number }>();
  private renderStats = new Map<string, { lastMs: number; maxMs: number; count: number }>();
  private chartInit = { lastMs: 0, totalMs: 0, count: 0 };
  private analyticsCalc = { lastMs: 0, maxMs: 0, count: 0 };
  private csvParse = { lastMs: 0, lastRows: 0, count: 0 };
  private firebaseOps = { reads: 0, writes: 0, batchedWrites: 0, errors: 0, lastSyncMs: 0 };
  private cacheHits = 0;
  private cacheMisses = 0;
  private networkErrors = 0;
  private recentSamples: PerfSample[] = [];
  private observerStarted = false;
  private panelEl: HTMLElement | null = null;
  private overlayEnabled = false;
  private benchmarkHook: (() => unknown) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const qs = new URLSearchParams(window.location.search || '');
        const fromUrl = qs.get('perf') === '1';
        const fromStorage =
          typeof localStorage !== 'undefined' && localStorage.getItem(DEV_PERF_KEY) === '1';
        this.overlayEnabled = fromUrl || fromStorage;
      } catch {
        this.overlayEnabled = false;
      }
    }
  }

  public startObservers(): void {
    if (this.observerStarted || typeof window === 'undefined') return;
    this.observerStarted = true;

    try {
      const navEntries = performance.getEntriesByType?.('navigation') as PerformanceNavigationTiming[] | undefined;
      if (navEntries && navEntries.length > 0 && navEntries[0].loadEventEnd > 0) {
        this.initialLoadMs = Number(navEntries[0].loadEventEnd.toFixed(1));
      } else {
        window.addEventListener(
          'load',
          () => {
            try {
              const nav = performance.getEntriesByType?.('navigation') as PerformanceNavigationTiming[] | undefined;
              if (nav && nav[0]) {
                this.initialLoadMs = Number(
                  (nav[0].loadEventEnd || nav[0].domContentLoadedEventEnd || performance.now()).toFixed(1)
                );
              }
            } catch {
              // ignore
            }
          },
          { once: true }
        );
      }
    } catch {
      // ignore
    }

    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const ltObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            this.longTaskCount += 1;
            const dur = Number(entry.duration.toFixed(1));
            if (dur > this.longTaskMaxMs) this.longTaskMaxMs = dur;
            this.pushSample('longtask', dur);
          }
        });
        ltObs.observe({ entryTypes: ['longtask'] });
      } catch {
        // Browser may not support longtask observer
      }

      try {
        const paintObs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.name === 'first-contentful-paint') {
              this.fcpMs = Number(entry.startTime.toFixed(1));
            }
          }
        });
        paintObs.observe({ entryTypes: ['paint'] });
      } catch {
        // ignore
      }
    }

    if (this.overlayEnabled) {
      this.mountDevOverlay();
    }
  }

  public isDevModeEnabled(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const qs = new URLSearchParams(window.location.search || '');
      if (qs.get('perf') === '1') return true;
      if (typeof localStorage !== 'undefined' && localStorage.getItem(DEV_PERF_KEY) === '1') return true;
    } catch {
      // ignore
    }
    return this.overlayEnabled;
  }

  public setDevOverlayEnabled(enabled: boolean): void {
    this.overlayEnabled = Boolean(enabled);
    if (typeof localStorage !== 'undefined') {
      try {
        if (this.overlayEnabled) localStorage.setItem(DEV_PERF_KEY, '1');
        else localStorage.removeItem(DEV_PERF_KEY);
      } catch {
        // ignore
      }
    }
    if (this.overlayEnabled) {
      this.mountDevOverlay();
      this.refreshDevOverlay();
    } else if (this.panelEl) {
      this.panelEl.remove();
      this.panelEl = null;
    }
  }

  private pushSample(name: string, durationMs: number, detail?: string): void {
    this.recentSamples.push({
      name,
      durationMs: Number(durationMs.toFixed(2)),
      at: Date.now(),
      detail,
    });
    if (this.recentSamples.length > MAX_SAMPLES) {
      this.recentSamples.shift();
    }
    if (this.overlayEnabled) {
      this.refreshDevOverlay();
    }
  }

  public recordRouteSwitch(tab: string, durationMs: number): void {
    const cleanTab = String(tab || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '');
    const dur = Math.max(0, Number(durationMs) || 0);
    const prev = this.routeStats.get(cleanTab) || { lastMs: 0, totalMs: 0, count: 0 };
    prev.lastMs = Number(dur.toFixed(2));
    prev.totalMs += dur;
    prev.count += 1;
    this.routeStats.set(cleanTab, prev);
    this.pushSample(`route:${cleanTab}`, dur);
  }

  public recordRender(component: string, durationMs: number, detail?: string): void {
    const clean = String(component || 'view').replace(/[^a-zA-Z0-9_-]/g, '');
    const dur = Math.max(0, Number(durationMs) || 0);
    const prev = this.renderStats.get(clean) || { lastMs: 0, maxMs: 0, count: 0 };
    prev.lastMs = Number(dur.toFixed(2));
    if (dur > prev.maxMs) prev.maxMs = prev.lastMs;
    prev.count += 1;
    this.renderStats.set(clean, prev);
    this.pushSample(`render:${clean}`, dur, detail);
  }

  public recordChartInit(durationMs: number, detail?: string): void {
    const dur = Math.max(0, Number(durationMs) || 0);
    this.chartInit.lastMs = Number(dur.toFixed(2));
    this.chartInit.totalMs = Number((this.chartInit.totalMs + dur).toFixed(2));
    this.chartInit.count += 1;
    this.pushSample('chart:init', dur, detail);
  }

  public recordAnalyticsCalc(durationMs: number, detail?: string): void {
    const dur = Math.max(0, Number(durationMs) || 0);
    this.analyticsCalc.lastMs = Number(dur.toFixed(2));
    if (dur > this.analyticsCalc.maxMs) this.analyticsCalc.maxMs = this.analyticsCalc.lastMs;
    this.analyticsCalc.count += 1;
    this.pushSample('analytics:calc', dur, detail);
  }

  public recordCsvParse(durationMs: number, rowCount: number): void {
    const dur = Math.max(0, Number(durationMs) || 0);
    this.csvParse.lastMs = Number(dur.toFixed(2));
    this.csvParse.lastRows = Math.max(0, Math.round(rowCount || 0));
    this.csvParse.count += 1;
    this.pushSample('csv:parse', dur, `${this.csvParse.lastRows} rows`);
  }

  public recordFirebaseOp(kind: 'read' | 'write' | 'batch' | 'error', count = 1, durationMs = 0): void {
    const n = Math.max(1, Math.round(count || 1));
    if (kind === 'read') this.firebaseOps.reads += n;
    else if (kind === 'write') this.firebaseOps.writes += n;
    else if (kind === 'batch') this.firebaseOps.batchedWrites += n;
    else if (kind === 'error') this.firebaseOps.errors += n;
    if (durationMs > 0) {
      this.firebaseOps.lastSyncMs = Number(durationMs.toFixed(2));
    }
  }

  public recordCacheHit(): void {
    this.cacheHits += 1;
  }

  public recordCacheMiss(): void {
    this.cacheMisses += 1;
  }

  public recordFailedRequest(): void {
    this.networkErrors += 1;
  }

  public registerBenchmarkHook(fn: () => unknown): void {
    this.benchmarkHook = fn;
  }

  public runRegisteredBenchmark(): unknown {
    return this.benchmarkHook ? this.benchmarkHook() : null;
  }

  public getSnapshot(): PerfSnapshot {
    const routeSwitches: PerfSnapshot['routeSwitches'] = {};
    for (const [k, v] of this.routeStats.entries()) {
      routeSwitches[k] = {
        lastMs: v.lastMs,
        avgMs: v.count > 0 ? Number((v.totalMs / v.count).toFixed(2)) : 0,
        count: v.count,
      };
    }

    const renders: PerfSnapshot['renders'] = {};
    for (const [k, v] of this.renderStats.entries()) {
      renders[k] = { ...v };
    }

    const totalCache = this.cacheHits + this.cacheMisses;
    let memoryMb: { used: number; total: number } | null = null;
    if (typeof performance !== 'undefined') {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
      if (mem && Number.isFinite(mem.usedJSHeapSize)) {
        memoryMb = {
          used: Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(1)),
          total: Number((mem.totalJSHeapSize / (1024 * 1024)).toFixed(1)),
        };
      }
    }

    return {
      initialLoadMs: this.initialLoadMs,
      fcpMs: this.fcpMs,
      longTaskCount: this.longTaskCount,
      longTaskMaxMs: this.longTaskMaxMs,
      routeSwitches,
      renders,
      chartInit: { ...this.chartInit },
      analyticsCalc: { ...this.analyticsCalc },
      csvParse: { ...this.csvParse },
      firebaseOps: { ...this.firebaseOps },
      cache: {
        hits: this.cacheHits,
        misses: this.cacheMisses,
        hitRatePct: totalCache > 0 ? Number(((this.cacheHits / totalCache) * 100).toFixed(1)) : 0,
      },
      networkErrors: this.networkErrors,
      memoryMb,
      recentSamples: this.recentSamples.slice(-15),
    };
  }

  public reset(): void {
    this.longTaskCount = 0;
    this.longTaskMaxMs = 0;
    this.routeStats.clear();
    this.renderStats.clear();
    this.chartInit = { lastMs: 0, totalMs: 0, count: 0 };
    this.analyticsCalc = { lastMs: 0, maxMs: 0, count: 0 };
    this.csvParse = { lastMs: 0, lastRows: 0, count: 0 };
    this.firebaseOps = { reads: 0, writes: 0, batchedWrites: 0, errors: 0, lastSyncMs: 0 };
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.networkErrors = 0;
    this.recentSamples = [];
    if (this.overlayEnabled) this.refreshDevOverlay();
  }

  public mountDevOverlay(): void {
    if (typeof document === 'undefined' || !this.overlayEnabled) return;
    if (!document.body) {
      window.addEventListener('DOMContentLoaded', () => this.mountDevOverlay(), { once: true });
      return;
    }
    if (this.panelEl && document.contains(this.panelEl)) {
      this.refreshDevOverlay();
      return;
    }

    const panel = document.createElement('aside');
    panel.id = 'pjDevPerfOverlay';
    panel.className = 'pj-perf-overlay';
    panel.setAttribute('aria-label', 'Geliştirici Performans İzleyici');
    document.body.appendChild(panel);
    this.panelEl = panel;
    this.refreshDevOverlay();
  }

  public refreshDevOverlay(): void {
    if (!this.panelEl || !this.overlayEnabled) return;
    const snap = this.getSnapshot();
    const lines = [
      `Yükleme: ${snap.initialLoadMs ?? '—'} ms · FCP: ${snap.fcpMs ?? '—'} ms`,
      `Long Tasks: ${snap.longTaskCount} (max ${snap.longTaskMaxMs} ms)`,
      `Analitik: ${snap.analyticsCalc.lastMs} ms (max ${snap.analyticsCalc.maxMs} ms)`,
      `Grafik: ${snap.chartInit.lastMs} ms · Cache: ${snap.cache.hits}/${snap.cache.hits + snap.cache.misses} (%${snap.cache.hitRatePct})`,
      `Sync R/W/B: ${snap.firebaseOps.reads}/${snap.firebaseOps.writes}/${snap.firebaseOps.batchedWrites} · Hata: ${snap.networkErrors}`,
      snap.memoryMb ? `Bellek: ${snap.memoryMb.used} MB / ${snap.memoryMb.total} MB` : 'Bellek API yok',
    ];

    this.panelEl.replaceChildren();
    const head = document.createElement('div');
    head.className = 'pj-perf-overlay-head';
    const title = document.createElement('strong');
    title.textContent = 'Dev Performance Monitor';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = 'Kapat';
    closeBtn.addEventListener('click', () => this.setDevOverlayEnabled(false));
    head.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'pj-perf-overlay-body';
    for (const ln of lines) {
      const div = document.createElement('div');
      div.textContent = ln;
      body.appendChild(div);
    }
    this.panelEl.append(head, body);
  }
}

export const perfMonitor = new PerformanceMonitorEngine();

export function installGlobalPerfBridge(): void {
  if (typeof window === 'undefined') return;
  perfMonitor.startObservers();
  (window as unknown as Record<string, unknown>).__pjPerf = {
    getSnapshot: () => perfMonitor.getSnapshot(),
    reset: () => perfMonitor.reset(),
    setDevOverlay: (enabled: boolean) => perfMonitor.setDevOverlayEnabled(enabled),
    isDevMode: () => perfMonitor.isDevModeEnabled(),
    runBenchmark: () => perfMonitor.runRegisteredBenchmark(),
  };
}
