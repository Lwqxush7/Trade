import {
  buildDrawdownGaugeSvg,
  buildMiniEquitySvg,
  buildProgressRingSvg,
  buildSparklineSvg,
  buildStrategySchematicSvg,
  escapeHtmlText,
} from '../features/visual-kit.ts';

export interface HeroScenarioSpec {
  id: 'overview' | 'journal' | 'analytics' | 'prop' | 'backtest' | 'coach';
  label: string;
  title: string;
  meta: string;
  equityTotal: string;
  equityPoints: number[];
  kpis: Array<{
    label: string;
    value: string;
    tone: 'green' | 'cyan' | 'warn';
    spark: number[];
  }>;
  extraHtml: string;
}

export function buildHeroScenarioVisuals(): Record<HeroScenarioSpec['id'], HeroScenarioSpec> {
  return {
    overview: {
      id: 'overview',
      label: 'Genel Bakış',
      title: 'Prop Journal · Genel Bakış',
      meta: 'Örnek Senaryo · Kural tabanlı',
      equityTotal: '+$6,480',
      equityPoints: [420, 310, 890, 1450, 1280, 2340, 3190, 2940, 4120, 5260, 6480],
      kpis: [
        { label: 'Prop Skoru', value: '84 / 100', tone: 'green', spark: [62, 68, 71, 74, 79, 84] },
        { label: 'Profit Factor', value: '2.14', tone: 'cyan', spark: [1.4, 1.65, 1.8, 1.92, 2.04, 2.14] },
        { label: 'Expectancy', value: '+0.62 R', tone: 'green', spark: [0.18, 0.31, 0.28, 0.44, 0.56, 0.62] },
      ],
      extraHtml: `
        <div class="lp-hero-split-strip">
          <div class="lp-hero-ring-card">
            ${buildProgressRingSvg(62, { size: 58, strokeWidth: 5.5, color: '#43C99A', label: '62%', sublabel: 'Win' })}
            <div>
              <span class="lp-preview-kpi-label">Kazanma / Kayıp</span>
              <strong class="lp-mono" style="font-size:0.86rem;">28W · 17L · 3BE</strong>
              <span style="display:block;font-size:0.71rem;color:var(--text-muted);">En iyi seans: New York</span>
            </div>
          </div>
          <div class="lp-hero-mini-bars">
            <div class="lp-mini-bar-row"><span>NY Sweep</span><div class="lp-mini-track"><i style="width:82%;background:#43C99A;"></i></div><b class="lp-mono">+$3,840</b></div>
            <div class="lp-mini-bar-row"><span>LDN BOS</span><div class="lp-mini-track"><i style="width:64%;background:#9276E8;"></i></div><b class="lp-mono">+$2,640</b></div>
          </div>
        </div>
      `,
    },
    journal: {
      id: 'journal',
      label: 'Günlük',
      title: 'İşlem Günlüğü & Kalite Puanı',
      meta: 'Örnek Senaryo · 11 Broker CSV + Kalite',
      equityTotal: '+12.4 R',
      equityPoints: [1.1, 2.4, 1.8, 3.6, 5.2, 4.9, 7.1, 9.4, 10.8, 12.4],
      kpis: [
        { label: 'Disiplin Ort.', value: '%86', tone: 'green', spark: [71, 74, 79, 82, 85, 86] },
        { label: 'Kayıtlı İşlem', value: '48', tone: 'cyan', spark: [12, 19, 27, 34, 41, 48] },
        { label: 'Ort. Risk', value: '%0.92', tone: 'green', spark: [1.2, 1.1, 1.0, 0.98, 0.95, 0.92] },
      ],
      extraHtml: `
        <div class="lp-feat-mini-table">
          <div class="lp-feat-tr is-head"><span>Parite</span><span>Seans · Kalite</span><span>R</span><span>Net P/L</span></div>
          <div class="lp-feat-tr"><strong>XAUUSD · Short</strong><span>NY · %94</span><span class="is-green">+2.61R</span><strong class="is-green">+$1,305</strong></div>
          <div class="lp-feat-tr"><strong>NAS100 · Long</strong><span>NY · %88</span><span class="is-green">+1.85R</span><strong class="is-green">+$925</strong></div>
          <div class="lp-feat-tr"><strong>EURUSD · Short</strong><span>LDN · %62</span><span class="is-bad">-1.00R</span><strong class="is-bad">-$500</strong></div>
        </div>
      `,
    },
    analytics: {
      id: 'analytics',
      label: 'Analiz',
      title: 'Performans & Isı Haritası',
      meta: 'Örnek Senaryo · Seans & Etiket',
      equityTotal: 'SQN 2.84',
      equityPoints: [240, 520, 410, 890, 1290, 1140, 1780, 2240, 2610],
      kpis: [
        { label: 'Sharpe / Sortino', value: '1.92 / 2.65', tone: 'cyan', spark: [1.1, 1.3, 1.5, 1.68, 1.8, 1.92] },
        { label: 'Recovery Factor', value: '4.18', tone: 'green', spark: [1.8, 2.2, 2.7, 3.2, 3.8, 4.18] },
        { label: 'Hata Maliyeti', value: '-1.2 R', tone: 'warn', spark: [-2.8, -2.1, -1.9, -1.5, -1.4, -1.2] },
      ],
      extraHtml: `
        <div class="lp-mini-heatmap-grid" aria-hidden="true">
          ${[
            { d: 'Pzt', v: '+$640', lv: 3, pos: true },
            { d: 'Sal', v: '+$920', lv: 4, pos: true },
            { d: 'Çar', v: '-$280', lv: 2, pos: false },
            { d: 'Per', v: '+$490', lv: 2, pos: true },
            { d: 'Cum', v: '+$1.1k', lv: 4, pos: true },
          ]
            .map(
              (c) => `
            <div class="lp-mini-hm-cell ${c.pos ? 'is-pos' : 'is-neg'} lv-${c.lv}">
              <span>${c.d}</span>
              <strong class="lp-mono">${c.v}</strong>
            </div>
          `
            )
            .join('')}
        </div>
      `,
    },
    prop: {
      id: 'prop',
      label: 'Prop Risk',
      title: 'Challenge & Drawdown Takibi',
      meta: 'Örnek Senaryo · EOD Trailing',
      equityTotal: '$106,480',
      equityPoints: [1000, 1450, 1120, 2240, 2980, 2600, 4120, 5200, 6480],
      kpis: [
        { label: 'Günlük Limit', value: '%18.4 kul.', tone: 'cyan', spark: [8, 14, 10, 22, 16, 18.4] },
        { label: 'Maks. DD', value: '%24.0 kul.', tone: 'green', spark: [12, 18, 29, 25, 21, 24] },
        { label: 'Hedef İlerleme', value: '%64.8', tone: 'green', spark: [12, 24, 31, 44, 55, 64.8] },
      ],
      extraHtml: `
        <div class="lp-hero-gauges-row">
          <div class="lp-hero-gauge-item">
            ${buildDrawdownGaugeSvg(18.4, { size: 84, status: 'ok', label: 'Günlük' })}
            <span>Kalan: $4,080</span>
          </div>
          <div class="lp-hero-gauge-item">
            ${buildDrawdownGaugeSvg(24, { size: 84, status: 'ok', label: 'Maks DD' })}
            <span>Taban: $96,480</span>
          </div>
          <div class="lp-hero-gauge-item">
            ${buildProgressRingSvg(65, { size: 62, strokeWidth: 6, color: '#9276E8', label: '%65', sublabel: 'Hedef' })}
            <span>+$3,520 kaldı</span>
          </div>
        </div>
      `,
    },
    backtest: {
      id: 'backtest',
      label: 'Backtest',
      title: 'İzole Backtest & Replay Lab',
      meta: 'Örnek Senaryo · 64 Test İşlemi',
      equityTotal: '+18.6 R',
      equityPoints: [180, 120, 410, 690, 580, 960, 1280, 1650, 1920],
      kpis: [
        { label: 'Backtest WR', value: '%67.2', tone: 'green', spark: [54, 58, 61, 63, 65, 67.2] },
        { label: 'Backtest PF', value: '2.38', tone: 'cyan', spark: [1.6, 1.82, 1.95, 2.1, 2.24, 2.38] },
        { label: 'Canlı Sapma', value: '-5.2%', tone: 'warn', spark: [2.1, 3.4, 4.0, 4.6, 5.0, 5.2] },
      ],
      extraHtml: `
        <div class="lp-hero-split-strip">
          ${buildStrategySchematicSvg('FVG + BOS Replay')}
          <div class="lp-hero-mini-bars">
            <div class="lp-mini-bar-row"><span>Backtest WR</span><div class="lp-mini-track"><i style="width:67%;background:#9276E8;"></i></div><b class="lp-mono">%67</b></div>
            <div class="lp-mini-bar-row"><span>Canlı WR</span><div class="lp-mini-track"><i style="width:62%;background:#43C99A;"></i></div><b class="lp-mono">%62</b></div>
          </div>
        </div>
      `,
    },
    coach: {
      id: 'coach',
      label: 'AI Koç',
      title: 'AI Performans Koçu & Playbook',
      meta: 'Örnek Senaryo · İsteğe Bağlı Özet',
      equityTotal: 'Uyum %88',
      equityPoints: [68, 72, 71, 76, 80, 79, 84, 86, 88],
      kpis: [
        { label: 'Playbook Uyum', value: '%88', tone: 'green', spark: [72, 76, 80, 83, 86, 88] },
        { label: 'FOMO Kaybı', value: '-$210', tone: 'warn', spark: [-640, -520, -410, -320, -250, -210] },
        { label: 'A+ Setup WR', value: '%74', tone: 'cyan', spark: [60, 64, 67, 70, 72, 74] },
      ],
      extraHtml: `
        <div class="lp-feat-coach-snippet">
          <div class="lp-feat-coach-q">“Haftalık inceleme: Hangi kuralı korumak net kârımı en çok artırır?”</div>
          <div class="lp-feat-coach-a">NY ilk 90 dakikada açılan A+ işlemlerde ortalama +1.4R; 17:00 sonrası plansız girişleri kestiğinde haftalık DD %38 azalıyor.</div>
        </div>
      `,
    },
  };
}

export interface FeatureBentoCardSpec {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  span?: 'wide' | 'normal';
  demoTab: string;
  visualHtml: string;
}

export function buildLandingFeatureCards(): FeatureBentoCardSpec[] {
  return [
    {
      id: 'feat-journal',
      tag: 'Kayıt & CSV',
      title: 'İşlem Günlüğü',
      subtitle: '11 broker formatından CSV aktar, partial TP, komisyon ve kural checklistini tek satırda gör.',
      span: 'wide',
      demoTab: 'journal',
      visualHtml: `
        <div class="lp-feat-mini-table">
          <div class="lp-feat-tr is-head"><span>Parite</span><span>Setup</span><span>R</span><span>Net P/L</span></div>
          <div class="lp-feat-tr"><strong>XAUUSD · Short</strong><span>NY Sweep</span><span class="is-green">+2.61R</span><strong class="is-green">+$1,305</strong></div>
          <div class="lp-feat-tr"><strong>NAS100 · Long</strong><span>ORB Retest</span><span class="is-green">+1.85R</span><strong class="is-green">+$925</strong></div>
          <div class="lp-feat-tr"><strong>EURUSD · Short</strong><span>LDN BOS</span><span class="is-bad">-1.00R</span><strong class="is-bad">-$500</strong></div>
        </div>
      `,
    },
    {
      id: 'feat-analytics',
      tag: 'Dağılım & SQN',
      title: 'Gelişmiş Analiz',
      subtitle: 'Saat, seans, tutma süresi ve R-dağılımı ile kazancının kaynağını ayırt et.',
      demoTab: 'analytics',
      visualHtml: `
        <div class="lp-feat-bars-viz">
          <div class="lp-mini-bar-row"><span>+2R..+3R</span><div class="lp-mini-track"><i style="width:76%;background:#43C99A;"></i></div><b class="lp-mono">14</b></div>
          <div class="lp-mini-bar-row"><span>+1R..+2R</span><div class="lp-mini-track"><i style="width:58%;background:#58C3B5;"></i></div><b class="lp-mono">11</b></div>
          <div class="lp-mini-bar-row"><span>-1R Stop</span><div class="lp-mini-track"><i style="width:42%;background:#E87586;"></i></div><b class="lp-mono">9</b></div>
        </div>
      `,
    },
    {
      id: 'feat-prop',
      tag: 'Kural tabanlı',
      title: 'Prop Risk Yönetimi',
      subtitle: 'Static, Trailing HWM ve EOD Trailing tabanlarını anlık izle; ihlal gelmeden uyarı al.',
      demoTab: 'overview',
      visualHtml: `
        <div class="lp-feat-gauge-pair">
          ${buildDrawdownGaugeSvg(24, { size: 78, status: 'ok', label: 'Günlük' })}
          ${buildDrawdownGaugeSvg(42, { size: 78, status: 'ok', label: 'Maks DD' })}
        </div>
      `,
    },
    {
      id: 'feat-backtest',
      tag: 'İzole Defter',
      title: 'Backtesting',
      subtitle: 'Geçmiş test sonuçlarını canlı hesaptan tamamen izole tut, strateji bazlı kıyasla.',
      demoTab: 'backtest',
      visualHtml: `
        <div class="lp-feat-equity-box">
          ${buildMiniEquitySvg([180, 120, 410, 690, 580, 960, 1280, 1650], { width: 230, height: 56 })}
          <div class="lp-feat-meta-row"><span>64 Test İşlemi</span><strong class="is-cyan">PF 2.38</strong></div>
        </div>
      `,
    },
    {
      id: 'feat-replay',
      tag: 'Çoklu TF',
      title: 'Grafik Replay',
      subtitle: 'Kendi OHLCV CSV mumlarınla 1x–10x mum tekrarında sürüklenebilir SL/TP ile test et.',
      demoTab: 'chart',
      visualHtml: `
        <svg viewBox="0 0 230 68" class="lp-feat-replay-svg" aria-hidden="true">
          <line x1="12" y1="20" x2="218" y2="20" stroke="rgba(67,201,154,0.5)" stroke-dasharray="4 3" stroke-width="1.2"/>
          <line x1="12" y1="52" x2="218" y2="52" stroke="rgba(239,113,133,0.5)" stroke-dasharray="4 3" stroke-width="1.2"/>
          <rect x="26" y="34" width="7" height="16" rx="1.5" fill="#E87586"/>
          <rect x="44" y="38" width="7" height="12" rx="1.5" fill="#43C99A"/>
          <rect x="62" y="31" width="7" height="15" rx="1.5" fill="#43C99A"/>
          <rect x="80" y="35" width="7" height="14" rx="1.5" fill="#E87586"/>
          <rect x="98" y="25" width="7" height="18" rx="1.5" fill="#43C99A"/>
          <rect x="116" y="19" width="7" height="14" rx="1.5" fill="#43C99A"/>
          <circle cx="101.5" cy="36" r="4" fill="#9276E8"/>
          <rect x="148" y="22" width="60" height="22" rx="6" fill="rgba(146,118,232,0.14)" stroke="rgba(146,118,232,0.45)"/>
          <text x="178" y="36" text-anchor="middle" fill="#B8A9EB" font-size="9" font-weight="800" font-family="JetBrains Mono, monospace">TP +2.4R</text>
        </svg>
      `,
    },
    {
      id: 'feat-coach',
      tag: 'AI · İsteğe Bağlı',
      title: 'AI Performans Koçu',
      subtitle: 'Görseller hariç seçili aralıktaki işlemlerini özetler; planına ve gün sonu dersine bağlar.',
      demoTab: 'overview',
      visualHtml: `
        <div class="lp-feat-coach-snippet">
          <div class="lp-feat-coach-q">“NY kapanışında neden kayıp artıyor?”</div>
          <div class="lp-feat-coach-a">İlk 2 işlem +%1.8R; 17:00 sonrası açılan işlemlerin %67’si plansız etiketli.</div>
        </div>
      `,
    },
    {
      id: 'feat-playbook',
      tag: 'Kural Takibi',
      title: 'Strateji Playbook',
      subtitle: 'Giriş, risk, çıkış ve yönetim kurallarını checkliste çevir; en sık ihlal edilen kuralı gör.',
      demoTab: 'strategy',
      visualHtml: `
        <div class="lp-feat-playbook-box">
          ${buildStrategySchematicSvg('Liquidity Sweep')}
          <div class="lp-feat-meta-row"><span>Uyum %88</span><strong class="is-green">4/5 Kural</strong></div>
        </div>
      `,
    },
    {
      id: 'feat-gallery',
      tag: 'Öncesi / Sonrası',
      title: 'İşlem Galerisi',
      subtitle: 'WebP sıkıştırmalı işlem ekran görüntülerini yan yana karşılaştır, A+ arşivi oluştur.',
      demoTab: 'gallery',
      visualHtml: `
        <div class="lp-feat-gallery-pair">
          <div class="lp-feat-gal-tile">
            <span>Giriş · M15</span>
            ${buildSparklineSvg([12, 16, 14, 21, 19], { width: 92, height: 28, strokeColor: '#9276E8' })}
          </div>
          <div class="lp-feat-gal-tile">
            <span>Çıkış · +2.4R</span>
            ${buildSparklineSvg([14, 18, 22, 27, 34], { width: 92, height: 28, strokeColor: '#43C99A' })}
          </div>
        </div>
      `,
    },
    {
      id: 'feat-reports',
      tag: '7 Boyut + Drift',
      title: 'Raporlar Merkezi',
      subtitle: 'Hata maliyeti, tag attribution, backtest vs canlı drift ve yazdırılabilir PDF raporları.',
      demoTab: 'reports',
      visualHtml: `
        <div class="lp-feat-bars-viz">
          <div class="lp-mini-bar-row"><span>Canlı WR</span><div class="lp-mini-track"><i style="width:62%;background:#43C99A;"></i></div><b class="lp-mono">%62</b></div>
          <div class="lp-mini-bar-row"><span>Backtest</span><div class="lp-mini-track"><i style="width:67%;background:#9276E8;"></i></div><b class="lp-mono">%67</b></div>
        </div>
      `,
    },
    {
      id: 'feat-calendar',
      tag: 'Ay & Hafta',
      title: 'İşlem Takvimi',
      subtitle: 'Günlük P/L yoğunluk haritası, haftalık toplam sütunu ve plan/inceleme işaretçileri.',
      demoTab: 'calendar',
      visualHtml: `
        <div class="lp-mini-heatmap-grid">
          <div class="lp-mini-hm-cell is-pos lv-2"><span>12</span><b class="lp-mono">+1.2R</b></div>
          <div class="lp-mini-hm-cell is-pos lv-4"><span>13</span><b class="lp-mono">+2.8R</b></div>
          <div class="lp-mini-hm-cell is-neg lv-1"><span>14</span><b class="lp-mono">-0.8R</b></div>
          <div class="lp-mini-hm-cell is-pos lv-3"><span>15</span><b class="lp-mono">+1.9R</b></div>
        </div>
      `,
    },
  ];
}

export interface WorkflowStepSpec {
  step: string;
  title: string;
  desc: string;
  visualHtml: string;
}

export function buildLandingWorkflowSteps(): WorkflowStepSpec[] {
  return [
    {
      step: '01',
      title: 'CSV veya Görsel Aktar',
      desc: 'Broker CSV dosyanı yükle ya da işlem formunda ekran görüntüsünden alanları otomatik doldur.',
      visualHtml: `<div class="lp-wf-chip-row"><span>MT5.csv</span><span>TradingView</span><span>WebP</span></div>`,
    },
    {
      step: '02',
      title: 'Prop Kurallarını Bağla',
      desc: 'Static, Trailing HWM veya EOD Trailing hesap limitlerini ve günlük risk eşiklerini tanımla.',
      visualHtml: `<div class="lp-wf-bar-wrap"><div class="lp-mini-track"><i style="width:24%;background:#43C99A;"></i></div><span class="lp-mono">%24 DD</span></div>`,
    },
    {
      step: '03',
      title: 'Analiz & Replay ile Test Et',
      desc: 'Hata maliyetini, R dağılımını ve mum tekrarındaki strateji sapmasını ölç.',
      visualHtml: buildSparklineSvg([10, 14, 12, 18, 22, 28], { width: 140, height: 28 }),
    },
    {
      step: '04',
      title: 'AI Koç & Raporla Geliş',
      desc: 'İsteğe bağlı AI Koç özetini günün dersine ekle; haftalık disiplin skorunu yukarı taşı.',
      visualHtml: `<div class="lp-wf-chip-row"><span class="is-accent">AI · İsteğe Bağlı</span><span>+0.62 R</span></div>`,
    },
  ];
}

export function buildTourVisualMarkup(chapId: string): string {
  switch (chapId) {
    case 'tour-journal':
      return `
        <div class="lp-tour-viz-box">
          ${buildSparklineSvg([100, 140, 130, 185, 220, 268], { width: 320, height: 52, ariaLabel: 'Örnek Kurulum Performansı' })}
          <div class="lp-tour-viz-caption"><span>XAUUSD · M15 Short</span><strong class="is-green">+2.61 R · Checklist 4/5</strong></div>
        </div>
      `;
    case 'tour-prop':
      return `
        <div class="lp-tour-viz-box is-row">
          ${buildDrawdownGaugeSvg(24, { size: 92, status: 'ok', label: 'Günlük' })}
          ${buildDrawdownGaugeSvg(38, { size: 92, status: 'ok', label: 'Maks DD' })}
          ${buildProgressRingSvg(82, { size: 74, strokeWidth: 6, color: '#43C99A', label: '82', sublabel: 'Skor' })}
        </div>
      `;
    case 'tour-playbook':
      return `
        <div class="lp-tour-viz-box">
          ${buildStrategySchematicSvg('Fair Value Gap + BOS')}
          <div class="lp-tour-viz-caption"><span>Playbook Disiplini</span><strong class="is-cyan">%88 Uyum · 2/3 Maks İşlem</strong></div>
        </div>
      `;
    case 'tour-replay':
      return `
        <div class="lp-tour-viz-box">
          ${buildMiniEquitySvg([120, -60, 210, 340, 290, 510, 740], { width: 320, height: 58 })}
          <div class="lp-tour-viz-caption"><span>M15 + H4 Çoklu TF Replay</span><strong class="is-cyan">1.25 Lot · %1.0 Risk</strong></div>
        </div>
      `;
    default:
      return `
        <div class="lp-tour-viz-box">
          <div class="lp-mini-bar-row"><span>Planlı İşlemler</span><div class="lp-mini-track"><i style="width:78%;background:#43C99A;"></i></div><b class="lp-mono">+$2,140</b></div>
          <div class="lp-mini-bar-row"><span>FOMO / İntikam</span><div class="lp-mini-track"><i style="width:28%;background:#E87586;"></i></div><b class="lp-mono">-$420</b></div>
        </div>
      `;
  }
}

export function sanitizeLandingHtmlPreview(raw: string): string {
  return escapeHtmlText(raw);
}
