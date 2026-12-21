import { Chart, registerables } from 'chart.js';
import * as LWC from 'lightweight-charts';

Chart.register(...registerables);

type AnyRecord = Record<string, any>;

function mapWatermarkOptions(wm: AnyRecord | undefined) {
  if (!wm || typeof wm !== 'object') {
    return { visible: false, lines: [] };
  }
  const hasText = typeof wm.text === 'string' && wm.text.trim().length > 0;
  return {
    visible: wm.visible !== false && hasText,
    horzAlign: wm.horzAlign || 'center',
    vertAlign: wm.vertAlign || 'center',
    lines: hasText
      ? [
          {
            text: String(wm.text),
            color: wm.color || 'rgba(255, 255, 255, 0.08)',
            fontSize: Number(wm.fontSize) || 44,
            fontStyle: wm.fontStyle || 'bold',
            fontFamily: wm.fontFamily || 'Plus Jakarta Sans, system-ui, sans-serif',
          },
        ]
      : [],
  };
}

function wrapV5Series(rawSeries: any) {
  if (!rawSeries) return rawSeries;
  let markersPlugin: any = null;
  if (typeof rawSeries.setMarkers !== 'function') {
    rawSeries.setMarkers = (markers: any[]) => {
      const list = Array.isArray(markers) ? markers : [];
      if (!markersPlugin) {
        markersPlugin = LWC.createSeriesMarkers(rawSeries, list);
      } else {
        markersPlugin.setMarkers(list);
      }
      return markersPlugin;
    };
  }
  return rawSeries;
}

function createV4CompatChart(container: string | HTMLElement, options: AnyRecord = {}) {
  const { watermark, ...restOptions } = options || {};
  const chart = LWC.createChart(container, restOptions as any) as AnyRecord;
  let watermarkPlugin: any = null;

  const syncWatermark = (wmOpts: AnyRecord | undefined) => {
    if (wmOpts === undefined) return;
    const mapped = mapWatermarkOptions(wmOpts);
    try {
      const panes = typeof chart.panes === 'function' ? chart.panes() : [];
      const firstPane = panes[0];
      if (!firstPane) return;
      if (!watermarkPlugin) {
        watermarkPlugin = LWC.createTextWatermark(firstPane, mapped as any);
      } else {
        watermarkPlugin.applyOptions(mapped as any);
      }
    } catch {
      // Ignore watermark errors if chart is disposed
    }
  };

  if (watermark) {
    syncWatermark(watermark);
  }

  const origApplyOptions = chart.applyOptions.bind(chart);
  chart.applyOptions = (nextOpts: AnyRecord = {}) => {
    const { watermark: nextWm, ...rest } = nextOpts || {};
    if (Object.keys(rest).length > 0) {
      origApplyOptions(rest);
    }
    if (nextWm !== undefined) {
      syncWatermark(nextWm);
    }
  };

  if (typeof chart.addCandlestickSeries !== 'function') {
    chart.addCandlestickSeries = (seriesOpts: AnyRecord = {}) =>
      wrapV5Series(chart.addSeries(LWC.CandlestickSeries, seriesOpts));
  }
  if (typeof chart.addLineSeries !== 'function') {
    chart.addLineSeries = (seriesOpts: AnyRecord = {}) =>
      wrapV5Series(chart.addSeries(LWC.LineSeries, seriesOpts));
  }
  if (typeof chart.addHistogramSeries !== 'function') {
    chart.addHistogramSeries = (seriesOpts: AnyRecord = {}) =>
      wrapV5Series(chart.addSeries(LWC.HistogramSeries, seriesOpts));
  }
  if (typeof chart.addAreaSeries !== 'function') {
    chart.addAreaSeries = (seriesOpts: AnyRecord = {}) =>
      wrapV5Series(chart.addSeries(LWC.AreaSeries, seriesOpts));
  }
  if (typeof chart.addBarSeries !== 'function') {
    chart.addBarSeries = (seriesOpts: AnyRecord = {}) =>
      wrapV5Series(chart.addSeries(LWC.BarSeries, seriesOpts));
  }

  return chart;
}

export const LightweightChartsCompat: AnyRecord = {
  ...LWC,
  createChart: createV4CompatChart,
};

if (typeof window !== 'undefined') {
  (window as AnyRecord).Chart = Chart;
  (window as AnyRecord).LightweightCharts = LightweightChartsCompat;
}

export { Chart, LightweightChartsCompat as LightweightCharts };
