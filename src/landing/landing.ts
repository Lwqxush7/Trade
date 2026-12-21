import './landing.css';
import {
  navigateToAppTab,
  navigateToDemo,
  detectRuntimeContext,
} from '../app-router.ts';
import {
  AI_MODE_SHOWCASE,
  LANDING_FAQ_ITEMS,
  SUPPORTED_PLATFORMS,
  TOUR_CHAPTERS,
  TRADER_PROFILES,
} from './landing-data.ts';
import {
  buildHeroScenarioVisuals,
  buildLandingFeatureCards,
  buildLandingWorkflowSteps,
} from './landing-visuals.ts';
import { bindLandingInteractions } from './landing-interactive.ts';

let landingRendered = false;

function getCurrentTheme(): 'dark' | 'light' {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function syncThemeIcons(root: HTMLElement): void {
  const theme = getCurrentTheme();
  const btn = root.querySelector('#lpThemeToggleBtn') as HTMLButtonElement | null;
  if (!btn) return;
  btn.setAttribute('aria-label', theme === 'light' ? 'Koyu Temaya Geç' : 'Açık Temaya Geç');
  btn.title = theme === 'light' ? 'Koyu Temaya Geç' : 'Açık Temaya Geç';
  btn.innerHTML =
    theme === 'light'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>';
}

function toggleThemeFromLanding(root: HTMLElement): void {
  const nextTheme: 'dark' | 'light' = getCurrentTheme() === 'dark' ? 'light' : 'dark';
  const appToggleBtn = document.getElementById('themeToggleBtn') as HTMLButtonElement | null;
  if (appToggleBtn) {
    appToggleBtn.click();
  } else {
    document.documentElement.setAttribute('data-theme', nextTheme);
    try {
      const raw = window.localStorage.getItem('pj_settings_data');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed.theme = nextTheme;
      window.localStorage.setItem('pj_settings_data', JSON.stringify(parsed));
    } catch {
      // ignore
    }
  }
  syncThemeIcons(root);
}

function updatePrimaryCtaLabel(root: HTMLElement): void {
  const ctx = detectRuntimeContext();
  const isReturning = Boolean(ctx.hasEnteredApp || ctx.hasSignedInUser);
  const topAuthBtn = root.querySelector('#lpTopAuthBtn') as HTMLButtonElement | null;
  const topCtaBtn = root.querySelector('#lpTopStartBtn') as HTMLButtonElement | null;
  if (topAuthBtn) {
    topAuthBtn.textContent = ctx.hasSignedInUser ? 'Hesabım' : 'Giriş Yap';
  }
  if (topCtaBtn) {
    topCtaBtn.textContent = isReturning ? 'Panele Dön' : 'Ücretsiz Başla';
  }
}

export function renderLandingPage(): void {
  const root = document.getElementById('landing-root');
  if (!root || landingRendered) {
    if (root) {
      syncThemeIcons(root);
      updatePrimaryCtaLabel(root);
    }
    return;
  }
  landingRendered = true;

  const platformCount = SUPPORTED_PLATFORMS.length;
  const featureCards = buildLandingFeatureCards();
  const workflowSteps = buildLandingWorkflowSteps();
  const heroTabs = Object.values(buildHeroScenarioVisuals());

  root.innerHTML = `
    <!-- 1. STICKY TOPBAR (3-Zone Single-Line Contract) -->
    <header class="lp-topbar">
      <div class="lp-container lp-topbar-inner">
        <a href="#/" class="lp-brand" id="lpBrandLink">
          <span class="lp-brand-mark" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline>
              <polyline points="16 7 22 7 22 13"></polyline>
            </svg>
          </span>
          <span>PROP JOURNAL</span>
        </a>

        <nav class="lp-nav-links" aria-label="Ana Sayfa Bölümleri">
          <a href="#ozellikler" class="lp-nav-link" data-lp-scroll="lp-sec-features">Özellikler</a>
          <a href="#ai-koc" class="lp-nav-link" data-lp-scroll="lp-sec-ai">AI Koç</a>
          <a href="#moduller" class="lp-nav-link" data-lp-scroll="lp-sec-tour">Modüller</a>
          <a href="#hesaplayicilar" class="lp-nav-link" data-lp-scroll="lp-sec-calcs">Araçlar</a>
          <a href="#sss" class="lp-nav-link" data-lp-scroll="lp-sec-faq">SSS</a>
        </nav>

        <div class="lp-topbar-actions">
          <button type="button" class="lp-icon-btn" id="lpThemeToggleBtn" title="Tema Değiştir" aria-label="Tema Değiştir"></button>
          <button type="button" class="lp-btn lp-btn-ghost lp-top-demo-btn" id="lpTopDemoBtn">Demo'yu Dene</button>
          <button type="button" class="lp-btn lp-btn-ghost" id="lpTopAuthBtn">Giriş Yap</button>
          <button type="button" class="lp-btn lp-btn-primary" id="lpTopStartBtn">Ücretsiz Başla</button>
          <button type="button" class="lp-icon-btn lp-hamburger-btn" id="lpHamburgerBtn" aria-label="Menüyü Aç" aria-expanded="false" aria-controls="lpMobileDrawer">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>
    </header>

    <div class="lp-mobile-drawer" id="lpMobileDrawer" role="dialog" aria-label="Mobil Menü" hidden>
      <a href="#ozellikler" class="lp-nav-link" data-lp-scroll="lp-sec-features">Özellikler</a>
      <a href="#ai-koc" class="lp-nav-link" data-lp-scroll="lp-sec-ai">AI Koç</a>
      <a href="#moduller" class="lp-nav-link" data-lp-scroll="lp-sec-tour">Modüller</a>
      <a href="#hesaplayicilar" class="lp-nav-link" data-lp-scroll="lp-sec-calcs">Araçlar</a>
      <a href="#sss" class="lp-nav-link" data-lp-scroll="lp-sec-faq">SSS</a>
      <button type="button" class="lp-btn lp-btn-secondary" id="lpMobileDemoBtn">Demo'yu Dene</button>
      <button type="button" class="lp-btn lp-btn-secondary" id="lpMobileLoginBtn">Google ile Giriş Yap</button>
      <button type="button" class="lp-btn lp-btn-primary" id="lpMobileStartBtn">Ücretsiz Başla</button>
    </div>

    <main>
      <!-- 2. AI-FIRST HERO SPLIT + 2-LAYER ANIMATED DASHBOARD & AI COACH PREVIEW -->
      <section class="lp-hero" id="lp-sec-hero">
        <div class="lp-container lp-hero-grid">
          <div class="lp-reveal is-visible">
            <p class="lp-eyebrow">AI Performans Koçu · Kural Tabanlı Risk Takibi · Grafik Replay</p>
            <h1 class="lp-hero-title">
              Her işlemi kaydet. Her stratejiyi ölç.
              <span class="lp-hero-title-accent">Performansını gerçekten anla.</span>
            </h1>
            <p class="lp-hero-desc">
              ${platformCount} broker ve platform formatından CSV aktar; günlük kayıp, trailing drawdown ve tutarlılık limitlerini gerçek zamanlı izle. İsteğe bağlı AI Koç ile seans öncesi planını, gün sonu incelemeni ve haftalık performansını yalnızca kendi verilerinle yorumla.
            </p>
            <div class="lp-hero-cta-row">
              <button type="button" class="lp-btn lp-btn-primary lp-btn-lg" id="lpHeroStartBtn">
                Ücretsiz Başla
              </button>
              <button type="button" class="lp-btn lp-btn-secondary lp-btn-lg" id="lpHeroDemoBtn">
                Demo'yu İncele
              </button>
            </div>
            <div class="lp-product-highlights" aria-label="Temel özellikler">
              <div><strong>İşlem günlüğü</strong><span>CSV ve manuel kayıt</span></div>
              <div><strong>Risk takibi</strong><span>Limit ve düşüş görünümü</span></div>
              <div><strong>Analiz</strong><span>Seans ve strateji kırılımı</span></div>
            </div>
            <div class="lp-hero-subnote">
              <span>Hesap açmadan tarayıcıda başla</span>
              <span aria-hidden="true">·</span>
              <button type="button" class="lp-link-inline" id="lpHeroGoogleBtn">Google ile Giriş Yap</button>
            </div>
          </div>

          <div class="lp-hero-stage lp-reveal is-visible" aria-label="Prop Journal Panel ve AI Koç Önizlemesi">
            <!-- Base Layer: Live Interactive Dashboard Preview -->
            <div class="lp-hero-visual lp-spotlight-card">
              <div class="lp-preview-chrome">
                <div>
                  <span class="lp-preview-title" id="lpHeroChromeTitle">Prop Journal · Genel Bakış</span>
                  <span class="lp-preview-meta" id="lpHeroChromeMeta" style="display:block;">Örnek Senaryo · Kural tabanlı</span>
                </div>
                <div class="lp-hero-tab-pills" role="tablist" aria-label="Önizleme Görünümü">
                  ${heroTabs
                    .map(
                      (t, i) => `
                    <button type="button" class="lp-hero-tab-btn ${i === 0 ? 'is-active' : ''}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" data-lp-hero-tab="${t.id}">${t.label}</button>
                  `
                    )
                    .join('')}
                </div>
              </div>
              <div class="lp-preview-kpis" id="lpHeroKpisGrid"></div>
              <div class="lp-preview-chart-box">
                <div class="lp-preview-chart-head">
                  <span>Kümülatif Büyüme Eğrisi (Örnek Senaryo)</span>
                  <strong id="lpHeroEquityTotal">+$6,480</strong>
                </div>
                <div id="lpHeroEquitySvgHost"></div>
              </div>
              <div id="lpHeroExtraHost"></div>
            </div>

            <!-- Overlapping Layer: 2-Turn AI Coach Card -->
            <div class="lp-hero-ai-overlay">
              <div class="lp-ai-overlay-head">
                <span class="lp-ai-overlay-title">AI Performans Koçu · Örnek Diyalog</span>
                <button type="button" class="lp-mini-btn" id="lpHeroAiReplayBtn">Soruyu Göster</button>
              </div>
              <div class="lp-ai-turn-user">
                “Son 3 kaybımın ortak noktası nedir ve prop limitimi nasıl etkiledi?”
              </div>
              <div class="lp-ai-turn-coach is-visible" id="lpHeroAiTurn2">
                <ul class="lp-ai-mini-list">
                  <li>3 kaybın 2’si NY kapanışında plansız açılmış; ortak etiket: Erken Giriş.</li>
                  <li>Günlük kayıp limitinin %18.4’ü kullanıldı; boyut küçültme henüz şart değil.</li>
                </ul>
                <div class="lp-ai-overlay-foot">
                  <span>AI · Görselsiz özet · Onay cihazınızda</span>
                  <span aria-hidden="true">·</span>
                  <span>Yatırım tavsiyesi değildir</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 3. PLATFORM COMPATIBILITY STRIP (Exact Code Count) -->
      <section class="lp-platforms" aria-label="Desteklenen Broker ve Platform Formatları">
        <div class="lp-container lp-reveal">
          <div class="lp-platforms-head">
            <span class="lp-platforms-label">${platformCount} Desteklenen Platform ve CSV/JSON İçe Aktarım Formatı</span>
            <span class="lp-platforms-sub">Otomatik sütun algılama · Formül korumalı dışa aktarım</span>
          </div>
          <div class="lp-platforms-grid">
            ${SUPPORTED_PLATFORMS.map((p) => `<span class="lp-platform-item">${p}</span>`).join('')}
          </div>
        </div>
      </section>

      <!-- 3b. 10 VISUAL PRODUCT MODULE BENTO GRID -->
      <section class="lp-section" id="lp-sec-features">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">10 Entegre Çalışma Modülü</p>
            <h2 class="lp-section-title">Her Aşama İçin Özel Tasarlanmış Görsel Araçlar</h2>
            <p class="lp-section-lead">
              Tekdüze formlar yerine işlemleri, risk limitlerini, mum tekrarını ve hata maliyetini anlık görselleştiren modüler çalışma alanı.
            </p>
          </div>
          <div class="lp-bento-grid">
            ${featureCards
              .map(
                (c) => `
              <article class="lp-bento-card lp-spotlight-card ${c.span === 'wide' ? 'is-wide' : ''}">
                <div class="lp-bento-head">
                  <div>
                    <span class="lp-bento-tag">${c.tag}</span>
                    <h3>${c.title}</h3>
                  </div>
                  <button type="button" class="lp-mini-btn" data-lp-demo-tab="${c.demoTab}">Demo'da Aç</button>
                </div>
                <p class="lp-bento-desc">${c.subtitle}</p>
                <div class="lp-bento-viz">${c.visualHtml}</div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>
      </section>

      <!-- 3c. 4-STEP VISUAL WORKFLOW -->
      <section class="lp-section" id="lp-sec-workflow">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Nasıl Çalışır?</p>
            <h2 class="lp-section-title">4 Adımda Dağınık Veriden Sistematik Performansa</h2>
          </div>
          <div class="lp-workflow-grid">
            ${workflowSteps
              .map(
                (st) => `
              <div class="lp-workflow-card lp-spotlight-card">
                <div class="lp-workflow-top">
                  <span class="lp-mono lp-workflow-num">${st.step}</span>
                  <h3>${st.title}</h3>
                </div>
                <p>${st.desc}</p>
                <div class="lp-workflow-viz">${st.visualHtml}</div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </section>

      <!-- 4. AI MODES VS RULE-BASED HONESTY SHOWCASE -->
      <section class="lp-section" id="lp-sec-ai">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Şeffaf Mimari · AI ve Kural Tabanlı Ayrımı</p>
            <h2 class="lp-section-title">Yapay Zekâ Neyi Yapar, Yerel Motor Neyi Hesaplar?</h2>
            <p class="lp-section-lead">
              Sunucuya veri gönderen 4 AI modu yalnızca sizin “Bu cihazda” açık onayınızla ve ekran görüntüleri hariç metin özetleriyle çalışır. Skorlar, uyarılar ve simülasyonlar ise onay gerektirmeden tamamen cihazınızda hesaplanır.
            </p>
          </div>

          <div class="lp-ai-showcase-layout">
            <div>
              <div class="lp-tabs-bar" role="tablist" aria-label="AI Koç Modları">
                ${AI_MODE_SHOWCASE.map(
                  (m, idx) => `
                  <button
                    type="button"
                    class="lp-tab-btn"
                    role="tab"
                    aria-selected="${idx === 0 ? 'true' : 'false'}"
                    data-lp-ai-mode="${m.id}"
                  >${m.label}</button>
                `
                ).join('')}
              </div>

              <div class="lp-ai-preview-card lp-spotlight-card">
                <div class="lp-ai-card-meta">
                  <span>AI Modu</span>
                  <span aria-hidden="true">·</span>
                  <span>İsteğe bağlı onay gerektirir</span>
                </div>
                <h3 id="lpAiPreviewTitle" class="lp-ai-preview-heading"></h3>
                <p id="lpAiPreviewScope" class="lp-ai-preview-scope"></p>
                <div class="lp-ai-prompt-box" id="lpAiPreviewPrompt"></div>
                <ul class="lp-list" id="lpAiPreviewBullets"></ul>
                <div class="lp-ai-card-foot">
                  <span class="lp-ai-legal-note">AI hata yapabilir; al-sat sinyali veya yatırım tavsiyesi vermez.</span>
                  <span class="lp-ai-action-chip" id="lpAiPreviewActionLabel">Derse Ekle</span>
                </div>
              </div>
            </div>

            <aside class="lp-rule-side-card lp-spotlight-card">
              <div class="lp-ai-card-meta">
                <span>Kural tabanlı</span>
                <span aria-hidden="true">·</span>
                <span>%100 Cihazda · Onay Gerektirmez</span>
              </div>
              <h3>Yerel Disiplin ve Risk Motoru</h3>
              <p>Aşağıdaki hesaplamalar ağ isteği olmadan deterministik kod ile tarayıcınızda çalışır:</p>
              <ul class="lp-list">
                <li><span class="lp-list-mark is-good">✓</span><span><strong>Prop Skoru (0–100):</strong> 6 eksenli radar grafiği ve şeffaf formül dökümü</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span><strong>Risk Koruyucu:</strong> Günlük %80 kayıp, maks. DD, N ardışık kayıp ve eksik inceleme uyarısı</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span><strong>Bootstrap Simülasyon:</strong> Tohumlu 2000 koşuda geçme ve ihlal olasılıkları</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span><strong>Akıllı Etiket Önerisi:</strong> Seans, R:R &lt; 1 ve plansız gün için otomatik etiket</span></li>
              </ul>
            </aside>
          </div>
        </div>
      </section>

      <!-- 5. SCROLL-SYNCED 5-MODULE STICKY TOUR -->
      <section class="lp-section" id="lp-sec-tour">
        <div class="lp-container">
          <div class="lp-section-head">
            <p class="lp-eyebrow">İş Akışı Turu</p>
            <h2 class="lp-section-title">Seans Öncesi Plandan Hafta Sonu Analizine Tek Döngü</h2>
            <p class="lp-section-lead">Sayfayı kaydırırken veya başlığa tıklayarak çalışma alanındaki 5 temel modülün nasıl birleştiğini inceleyin.</p>
          </div>

          <div class="lp-tour-grid">
            <div class="lp-tour-chapters">
              ${TOUR_CHAPTERS.map(
                (chap, idx) => `
                <article class="lp-tour-step ${idx === 0 ? 'is-active' : ''}" data-lp-tour-id="${chap.id}" tabindex="0">
                  <div class="lp-tour-step-meta">
                    <span class="lp-mono">${chap.indexLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>${chap.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>${chap.engineType}</span>
                  </div>
                  <h3>${chap.title}</h3>
                  <p>${chap.summary}</p>
                  <ul class="lp-list">
                    ${chap.points.map((pt) => `<li><span class="lp-list-mark is-good">✓</span><span>${pt}</span></li>`).join('')}
                  </ul>
                </article>
              `
              ).join('')}
            </div>

            <div class="lp-tour-sticky-col">
              <div class="lp-tour-preview-card lp-spotlight-card">
                <div class="lp-preview-chrome">
                  <span class="lp-preview-title" id="lpTourStickyTitle"></span>
                  <span class="lp-preview-meta" id="lpTourStickyMeta"></span>
                </div>
                <div id="lpTourStickyVisual"></div>
                <div id="lpTourStickyRows"></div>
                <div style="margin-top:14px;display:flex;justify-content:flex-end;">
                  <button type="button" class="lp-mini-btn" data-lp-demo-tab="overview">Canlı Demo'da Gör →</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 6. INTERACTIVE PROP CHALLENGE SIMULATOR (Backed by Stage 2.3 Engine) -->
      <section class="lp-section" id="lp-sec-sim">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Etkileşimli Simülatör · Kural tabanlı</p>
            <h2 class="lp-section-title">Strateji Metriklerinle Prop Challenge Geçme Olasılığını Test Et</h2>
            <p class="lp-section-lead">Kendi işlem istatistiklerini gir; Prop Journal’ın içinde çalışan deterministik bootstrap motoruyla geçme ve limit ihlali ihtimallerini gör.</p>
          </div>

          <div class="lp-sim-layout lp-spotlight-card">
            <div class="lp-sim-controls">
              <div class="lp-range-group">
                <div class="lp-range-head">
                  <label for="lpSimWinRate">Kazanma Oranı (Win Rate)</label>
                  <strong class="lp-mono" id="lpSimWinRateVal">%52</strong>
                </div>
                <input type="range" id="lpSimWinRate" min="25" max="80" step="1" value="52">
              </div>

              <div class="lp-range-group">
                <div class="lp-range-head">
                  <label for="lpSimAvgR">Ortalama Kazanç Çarpanı (R)</label>
                  <strong class="lp-mono" id="lpSimAvgRVal">1.8R</strong>
                </div>
                <input type="range" id="lpSimAvgR" min="0.8" max="4.0" step="0.1" value="1.8">
              </div>

              <div class="lp-range-group">
                <div class="lp-range-head">
                  <label for="lpSimRiskPct">İşlem Başı Risk (%)</label>
                  <strong class="lp-mono" id="lpSimRiskPctVal">%1.0</strong>
                </div>
                <input type="range" id="lpSimRiskPct" min="0.3" max="2.5" step="0.1" value="1.0">
              </div>

              <div class="lp-sim-select-row">
                <label class="lp-field">
                  <span>Hedef (%)</span>
                  <input type="number" id="lpSimTargetPct" class="lp-input" min="3" max="20" step="1" value="10">
                </label>
                <label class="lp-field">
                  <span>Günlük Limit (%)</span>
                  <input type="number" id="lpSimDailyPct" class="lp-input" min="2" max="10" step="0.5" value="5">
                </label>
                <label class="lp-field">
                  <span>Maks. DD (%)</span>
                  <input type="number" id="lpSimMaxDdPct" class="lp-input" min="4" max="20" step="1" value="10">
                </label>
                <label class="lp-field">
                  <span>Drawdown Modu</span>
                  <select id="lpSimDdMode" class="lp-input">
                    <option value="static">Sabit (Static)</option>
                    <option value="trailing">Trailing HWM</option>
                    <option value="eod_trailing">EOD Trailing</option>
                  </select>
                </label>
              </div>
            </div>

            <div class="lp-sim-results">
              <div class="lp-sim-kpi-grid">
                <div class="lp-preview-kpi">
                  <span class="lp-preview-kpi-label">Geçme Olasılığı</span>
                  <span class="lp-preview-kpi-val is-green" id="lpSimOutPass">—</span>
                </div>
                <div class="lp-preview-kpi">
                  <span class="lp-preview-kpi-label">Günlük İhlal Riski</span>
                  <span class="lp-preview-kpi-val is-warn" id="lpSimOutDaily">—</span>
                </div>
                <div class="lp-preview-kpi">
                  <span class="lp-preview-kpi-label">Maks. DD İhlal Riski</span>
                  <span class="lp-preview-kpi-val is-warn" id="lpSimOutMaxDd">—</span>
                </div>
                <div class="lp-preview-kpi">
                  <span class="lp-preview-kpi-label">Ort. Geçme Süresi</span>
                  <span class="lp-preview-kpi-val is-cyan" id="lpSimOutDays">—</span>
                </div>
              </div>
              <p class="lp-sim-disclaimer" id="lpSimDisclaimer"></p>
            </div>
          </div>
        </div>
      </section>

      <!-- 7. 3 TRADER PROFILE TABS -->
      <section class="lp-section" id="lp-sec-traders">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Kullanım Senaryoları</p>
            <h2 class="lp-section-title">Hangi Aşamada Olursan Ol Rutinine Uyum Sağlar</h2>
          </div>

          <div class="lp-tabs-bar" role="tablist" aria-label="Trader Profilleri">
            ${TRADER_PROFILES.map(
              (prof, idx) => `
              <button
                type="button"
                class="lp-tab-btn"
                role="tab"
                id="lp-trader-tab-${prof.id}"
                aria-selected="${idx === 0 ? 'true' : 'false'}"
                aria-controls="lp-trader-panel-${prof.id}"
                tabindex="${idx === 0 ? '0' : '-1'}"
                data-lp-trader="${prof.id}"
              >${prof.label}</button>
            `
            ).join('')}
          </div>

          ${TRADER_PROFILES.map(
            (prof, idx) => `
            <div
              class="lp-tab-panel"
              role="tabpanel"
              id="lp-trader-panel-${prof.id}"
              aria-labelledby="lp-trader-tab-${prof.id}"
              ${idx === 0 ? '' : 'hidden'}
            >
              <div class="lp-tab-info">
                <h3>${prof.headline}</h3>
                <p>${prof.description}</p>
                <ul class="lp-list">
                  ${prof.routineSteps.map((s) => `<li><span class="lp-list-mark is-good">✓</span><span>${s}</span></li>`).join('')}
                </ul>
              </div>
              <div class="lp-tab-visual">
                ${prof.focusMetrics
                  .map(
                    (m) => `
                  <div class="lp-profile-metric">
                    <strong>${m.label}</strong>
                    <span>${m.detail}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
          ).join('')}
        </div>
      </section>

      <!-- 8. 3 PURE INTERACTIVE CALCULATORS -->
      <section class="lp-section" id="lp-sec-calcs">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Ücretsiz Hesaplayıcılar · Kural tabanlı</p>
            <h2 class="lp-section-title">İşleme Girmeden Önce Sayıları Doğrula</h2>
            <p class="lp-section-lead">Pozisyon lot büyüklüğü, strateji beklentisi ve prop drawdown güvenlik tamponunu anında hesapla.</p>
          </div>

          <div class="lp-tabs-bar" role="tablist" aria-label="Hesaplayıcı Araçları">
            <button type="button" class="lp-tab-btn" role="tab" aria-selected="true" data-lp-calc-tab="lot">Pozisyon Lot Boyutu</button>
            <button type="button" class="lp-tab-btn" role="tab" aria-selected="false" data-lp-calc-tab="exp">Expectancy &amp; Başabaş</button>
            <button type="button" class="lp-tab-btn" role="tab" aria-selected="false" data-lp-calc-tab="dd">Drawdown Tamponu</button>
          </div>

          <div class="lp-calc-card lp-spotlight-card">
            <div class="lp-calc-panel" id="lp-calc-panel-lot" role="tabpanel">
              <div class="lp-calc-inputs">
                <label class="lp-field"><span>Bakiye ($)</span><input type="number" id="lpC1Bal" class="lp-input" value="100000" min="1"></label>
                <label class="lp-field"><span>Risk (%)</span><input type="number" id="lpC1Risk" class="lp-input" value="1" min="0.01" max="100" step="0.1"></label>
                <label class="lp-field"><span>Stop Mesafesi (Pip/Puan)</span><input type="number" id="lpC1Stop" class="lp-input" value="20" min="0.1" step="0.5"></label>
                <label class="lp-field"><span>1 Lot Birim Değer ($)</span><input type="number" id="lpC1PipVal" class="lp-input" value="10" min="0.1" step="0.5"></label>
              </div>
              <div class="lp-calc-err" id="lpC1Err" hidden></div>
              <div class="lp-calc-outputs">
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Maks. Risk Tutarı</span><span class="lp-preview-kpi-val is-warn" id="lpC1OutRisk">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Önerilen Lot</span><span class="lp-preview-kpi-val is-green" id="lpC1OutLots">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Birim Dağılımı</span><span class="lp-preview-kpi-val is-cyan" id="lpC1OutMicro">—</span></div>
              </div>
            </div>

            <div class="lp-calc-panel" id="lp-calc-panel-exp" role="tabpanel" hidden>
              <div class="lp-calc-inputs">
                <label class="lp-field"><span>Win Rate (%)</span><input type="number" id="lpC2Wr" class="lp-input" value="50" min="0" max="100" step="1"></label>
                <label class="lp-field"><span>Ort. Kazanç (R)</span><input type="number" id="lpC2WinR" class="lp-input" value="2.0" min="0.1" step="0.1"></label>
                <label class="lp-field"><span>Ort. Kayıp (R)</span><input type="number" id="lpC2LossR" class="lp-input" value="1.0" min="0.1" step="0.1"></label>
                <label class="lp-field"><span>Örneklem (İşlem)</span><input type="number" id="lpC2Count" class="lp-input" value="100" min="1" max="10000" step="1"></label>
              </div>
              <div class="lp-calc-err" id="lpC2Err" hidden></div>
              <div class="lp-calc-outputs">
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Expectancy (R)</span><span class="lp-preview-kpi-val is-green" id="lpC2OutExp">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Başabaş Win Rate</span><span class="lp-preview-kpi-val is-cyan" id="lpC2OutBe">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Tahmini Net Getiri</span><span class="lp-preview-kpi-val" id="lpC2OutNet">—</span></div>
              </div>
            </div>

            <div class="lp-calc-panel" id="lp-calc-panel-dd" role="tabpanel" hidden>
              <div class="lp-calc-inputs">
                <label class="lp-field"><span>Başlangıç Bakiyesi ($)</span><input type="number" id="lpC3Start" class="lp-input" value="100000" min="100"></label>
                <label class="lp-field"><span>Güncel Bakiye ($)</span><input type="number" id="lpC3Cur" class="lp-input" value="102400" min="0"></label>
                <label class="lp-field"><span>Zirve (HWM) ($)</span><input type="number" id="lpC3Hwm" class="lp-input" value="104000" min="100"></label>
                <label class="lp-field"><span>Mod</span>
                  <select id="lpC3Mode" class="lp-input">
                    <option value="static">Sabit (Static)</option>
                    <option value="trailing">Trailing HWM</option>
                    <option value="eod_trailing">EOD Trailing</option>
                  </select>
                </label>
                <label class="lp-field"><span>Maks. DD (%)</span><input type="number" id="lpC3MaxDd" class="lp-input" value="10" min="1" max="99"></label>
                <label class="lp-field"><span>Günlük Limit (%)</span><input type="number" id="lpC3Daily" class="lp-input" value="5" min="1" max="99"></label>
                <label class="lp-field"><span>Bugünkü P/L ($)</span><input type="number" id="lpC3Today" class="lp-input" value="-800"></label>
              </div>
              <div class="lp-calc-err" id="lpC3Err" hidden></div>
              <div class="lp-calc-outputs">
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">İhlal Tabanı</span><span class="lp-preview-kpi-val is-warn" id="lpC3OutFloor">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Kalan Toplam Alan</span><span class="lp-preview-kpi-val is-green" id="lpC3OutTotal">—</span></div>
                <div class="lp-preview-kpi"><span class="lp-preview-kpi-label">Kalan Günlük Alan</span><span class="lp-preview-kpi-val is-cyan" id="lpC3OutDaily">—</span></div>
              </div>
            </div>
          </div>

          <!-- Deep-Dive Drawdown Mode Switcher -->
          <div class="lp-deep-card" style="margin-top:20px;">
            <div class="lp-deep-head">
              <div>
                <h3>Static, Trailing HWM ve EOD Trailing Farkı</h3>
                <p>Prop hesabının drawdown kuralı, aynı kâr zirvesinde farklı güvenlik alanları oluşturur:</p>
              </div>
              <div class="lp-dd-switcher" role="group" aria-label="Drawdown Modu Önizleme">
                <button type="button" class="lp-dd-btn is-active" data-lp-dd="static">Sabit (Static)</button>
                <button type="button" class="lp-dd-btn" data-lp-dd="trailing">Trailing HWM</button>
                <button type="button" class="lp-dd-btn" data-lp-dd="eod_trailing">EOD Trailing</button>
              </div>
            </div>
            <div class="lp-tab-visual" id="lpDdPreviewBox"></div>
          </div>
        </div>
      </section>

      <!-- 9. FAIR COMPARISON (Excel / Notion vs Prop Journal) -->
      <section class="lp-section" id="lp-sec-problem">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Çalışma Düzeni Karşılaştırması</p>
            <h2 class="lp-section-title">Dağınık E-Tablolar Yerine Özel Amaçlı Trading Alanı</h2>
            <p class="lp-section-lead">
              Genel amaçlı tablolar temel kayıt tutar; ancak çoklu hesap drawdown tabanları, grafik replay ve hata maliyeti analizini otomatikleştirmek için ek formül bakımı ister.
            </p>
          </div>
          <div class="lp-compare-grid">
            <div class="lp-compare-col">
              <span class="lp-compare-badge">Manuel E-Tablo / Genel Notlar</span>
              <h3>Parçalı Klasörler ve Manuel Formüller</h3>
              <ul class="lp-list">
                <li><span class="lp-list-mark is-bad">✕</span><span>Broker CSV formatları değiştiğinde sütun eşlemeyi elle güncellemek gerekir.</span></li>
                <li><span class="lp-list-mark is-bad">✕</span><span>Trailing HWM ve EOD tabanı için ayrı günlük formül takibi gerekir.</span></li>
                <li><span class="lp-list-mark is-bad">✕</span><span>Grafik görselleri ayrı klasörde kalır; mum tekrarında doğrudan işlemlere bağlanmaz.</span></li>
                <li><span class="lp-list-mark is-bad">✕</span><span>Hatalı davranışların (FOMO / intikam) toplam P/L’ye maliyeti ayrı gruplanmaz.</span></li>
              </ul>
            </div>
            <div class="lp-compare-col is-solution">
              <span class="lp-compare-badge">Prop Journal Çalışma Alanı</span>
              <h3>Tek Panelde Kayıt, Risk ve AI Değerlendirmesi</h3>
              <ul class="lp-list">
                <li><span class="lp-list-mark is-good">✓</span><span>${platformCount} platform için hazır CSV/JSON içe aktarım ve şema doğrulamalı JSON yedekleme.</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span>Static, Trailing HWM ve EOD Trailing kuralları hesap profiline yerleşik çalışır.</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span>Kayıtlı işlemden tek tıkla “Replay’de Aç” ile grafik üzerinde aynı saate geçiş.</span></li>
                <li><span class="lp-list-mark is-good">✓</span><span>İsteğe bağlı AI Koç ve yerel Kural tabanlı Risk Koruyucu tek çatı altında birleşir.</span></li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <!-- 10. DATA ARCHITECTURE, AI OPT-IN & HONEST LIMITS -->
      <section class="lp-section" id="lp-sec-security">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Veri Güvenliği ve Şeffaf AI Sınırları</p>
            <h2 class="lp-section-title">Yerel Öncelikli Depolama, Açık AI İzni</h2>
          </div>
          <div class="lp-security-grid">
            <div class="lp-step-card">
              <h3>Cihaz İçi Depolama</h3>
              <p>Giriş yapmadan LocalStorage ve IndexedDB üzerinden kayıt tutabilirsiniz; grafik görselleri istemcide WebP olarak küçültülür.</p>
            </div>
            <div class="lp-step-card">
              <h3>Kullanıcı UID İzolasyonu</h3>
              <p>Google ile giriş yapmayı seçtiğinizde verileriniz Firebase Authentication ve Firestore kurallarıyla yalnızca sizin UID alanınıza senkronlanır.</p>
            </div>
            <div class="lp-step-card">
              <h3>Varsayılan Kapalı AI</h3>
              <p>AI Koç izni bu cihazda varsayılan olarak kapalıdır. Yalnızca açık onayınızla ve ekran görüntüleri hariç seçili özet verilerle yanıt üretilir; al-sat sinyali verilmez.</p>
            </div>
          </div>
        </div>
      </section>

      <!-- 11. FAQ -->
      <section class="lp-section" id="lp-sec-faq">
        <div class="lp-container lp-reveal">
          <div class="lp-section-head">
            <p class="lp-eyebrow">Sıkça Sorulan Sorular</p>
            <h2 class="lp-section-title">Merak Edilenler</h2>
          </div>
          <div class="lp-faq-list" id="lpFaqList">
            ${LANDING_FAQ_ITEMS.map(
              (item, idx) => `
              <div class="lp-faq-item">
                <button
                  type="button"
                  class="lp-faq-trigger"
                  aria-expanded="${idx === 0 ? 'true' : 'false'}"
                  aria-controls="lp-faq-ans-${idx}"
                >
                  <span>${item.q}</span>
                  <span aria-hidden="true" style="font-size:1.1rem;font-weight:700;">${idx === 0 ? '−' : '+'}</span>
                </button>
                <div class="lp-faq-answer" id="lp-faq-ans-${idx}" ${idx === 0 ? '' : 'hidden'}>
                  ${item.a}
                </div>
              </div>
            `
            ).join('')}
          </div>
        </div>
      </section>

      <!-- 12. CLOSING CTA -->
      <section class="lp-section" style="padding-top:24px;border-top:none;">
        <div class="lp-container lp-reveal">
          <div class="lp-closing-cta lp-spotlight-card">
            <h2>Bir Sonraki İşlem Gününü Verilerle Yönet</h2>
            <p>İlk işlemlerini aktar, prop hesap limitlerini tanımla ya da 60 örnek işlem içeren Demo Modu’nu hemen incele.</p>
            <div class="lp-closing-cta-actions">
              <button type="button" class="lp-btn lp-btn-primary lp-btn-lg" id="lpClosingStartBtn">Ücretsiz Başla</button>
              <button type="button" class="lp-btn lp-btn-secondary lp-btn-lg" id="lpClosingDemoBtn">Demo'yu İncele</button>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="lp-footer">
      <div class="lp-container lp-footer-inner">
        <div class="lp-brand">
          <span class="lp-brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline>
              <polyline points="16 7 22 7 22 13"></polyline>
            </svg>
          </span>
          <span>PROP JOURNAL</span>
        </div>
        <div class="lp-footer-links">
          <a href="#ai-koc" class="lp-nav-link" data-lp-scroll="lp-sec-ai">AI Koç</a>
          <a href="#moduller" class="lp-nav-link" data-lp-scroll="lp-sec-tour">Modüller</a>
          <a href="#simulator" class="lp-nav-link" data-lp-scroll="lp-sec-sim">Simülatör</a>
          <a href="#sss" class="lp-nav-link" data-lp-scroll="lp-sec-faq">SSS</a>
          <a href="#/app/overview" class="lp-nav-link" id="lpFooterAppLink">Uygulamaya Geç</a>
        </div>
      </div>
    </footer>

    <!-- Sticky Mobile Bottom CTA (hidden on desktop & hidden when footer is visible) -->
    <div class="lp-mobile-sticky-cta" id="lpMobileStickyCta" aria-hidden="true">
      <span class="lp-mobile-sticky-text">Prop Journal · Hemen Başla</span>
      <button type="button" class="lp-btn lp-btn-primary" id="lpStickyMobileStartBtn" style="padding:10px 16px;font-size:0.82rem;">Paneli Aç</button>
    </div>
  `;

  bindLandingInteractions(root, {
    enterApp: () => navigateToAppTab('overview'),
    enterDemo: (tab) => navigateToDemo((tab as 'overview' | 'journal' | 'calendar' | 'analytics' | 'reports' | 'strategy' | 'gallery' | 'backtest' | 'chart' | 'settings') || 'overview'),
    requestLogin: () => window.dispatchEvent(new CustomEvent('pj:login-request')),
    onToggleTheme: () => toggleThemeFromLanding(root),
    getSignedIn: () => Boolean(detectRuntimeContext().hasSignedInUser),
  });

  syncThemeIcons(root);
  updatePrimaryCtaLabel(root);
}

window.addEventListener('pj:route-landing', () => {
  renderLandingPage();
});

window.addEventListener('pj:auth-changed', () => {
  const root = document.getElementById('landing-root');
  if (root) updatePrimaryCtaLabel(root);
});

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', renderLandingPage);
} else {
  renderLandingPage();
}
