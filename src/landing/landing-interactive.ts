import {
  calculatePositionLotSize,
  calculatePropDrawdownBuffer,
  calculateRiskRewardExpectancy,
  type DrawdownCalcMode,
} from './calculators.ts';
import {
  AI_MODE_SHOWCASE,
  DD_MODE_LANDING_DEMOS,
  TOUR_CHAPTERS,
  TRADER_PROFILES,
} from './landing-data.ts';
import {
  buildHeroScenarioVisuals,
  buildTourVisualMarkup,
} from './landing-visuals.ts';
import { buildMiniEquitySvg, buildSparklineSvg } from '../features/visual-kit.ts';
import { runPropChallengeSimulation, PROP_SIM_DISCLAIMER } from '../features/prop-challenge-sim.ts';

function setSafeText(el: Element | null, txt: string): void {
  if (el) el.textContent = txt;
}

export function bindLandingInteractions(
  root: HTMLElement,
  opts: {
    enterApp: () => void;
    enterDemo: (tab?: string) => void;
    requestLogin: () => void;
    onToggleTheme: () => void;
    getSignedIn: () => boolean;
  }
): void {
  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Mobile drawer
  const hamburgerBtn = root.querySelector('#lpHamburgerBtn') as HTMLButtonElement | null;
  const drawer = root.querySelector('#lpMobileDrawer') as HTMLElement | null;
  function closeDrawer() {
    if (!drawer || !hamburgerBtn) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('hidden', '');
    hamburgerBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleDrawer() {
    if (!drawer || !hamburgerBtn) return;
    const isOpen = drawer.classList.contains('is-open');
    if (isOpen) {
      closeDrawer();
    } else {
      drawer.removeAttribute('hidden');
      drawer.classList.add('is-open');
      hamburgerBtn.setAttribute('aria-expanded', 'true');
      const firstFocusable = drawer.querySelector('a, button') as HTMLElement | null;
      firstFocusable?.focus();
    }
  }
  hamburgerBtn?.addEventListener('click', toggleDrawer);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && drawer?.classList.contains('is-open')) {
      closeDrawer();
      hamburgerBtn?.focus();
    }
  });

  // Top CTA + Demo + Auth
  ['#lpTopStartBtn', '#lpHeroStartBtn', '#lpAccessStartBtn', '#lpClosingStartBtn', '#lpMobileStartBtn', '#lpStickyMobileStartBtn'].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('click', () => {
      closeDrawer();
      opts.enterApp();
    });
  });

  ['#lpTopDemoBtn', '#lpHeroDemoBtn', '#lpAccessDemoBtn', '#lpClosingDemoBtn', '#lpMobileDemoBtn'].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('click', () => {
      closeDrawer();
      opts.enterDemo();
    });
  });

  root.querySelectorAll<HTMLElement>('[data-lp-demo-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      const tab = el.getAttribute('data-lp-demo-tab') || 'overview';
      closeDrawer();
      opts.enterDemo(tab);
    });
  });

  ['#lpHeroGoogleBtn', '#lpMobileLoginBtn'].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('click', () => {
      closeDrawer();
      opts.requestLogin();
    });
  });

  root.querySelector('#lpTopAuthBtn')?.addEventListener('click', () => {
    if (opts.getSignedIn()) opts.enterApp();
    else opts.requestLogin();
  });

  root.querySelector('#lpFooterAppLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    opts.enterApp();
  });

  root.querySelector('#lpThemeToggleBtn')?.addEventListener('click', opts.onToggleTheme);

  // Smooth scrolling
  root.querySelectorAll('[data-lp-scroll]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      closeDrawer();
      const targetId = el.getAttribute('data-lp-scroll');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      }
    });
  });

  // Interactive Hero Scenario Switcher
  const heroScenarios = buildHeroScenarioVisuals();
  const heroTabBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lp-hero-tab]'));
  const heroTitleEl = root.querySelector('#lpHeroChromeTitle');
  const heroMetaEl = root.querySelector('#lpHeroChromeMeta');
  const heroKpisEl = root.querySelector('#lpHeroKpisGrid');
  const heroEquityValEl = root.querySelector('#lpHeroEquityTotal');
  const heroEquitySvgEl = root.querySelector('#lpHeroEquitySvgHost');
  const heroExtraEl = root.querySelector('#lpHeroExtraHost');

  const activateHeroScenario = (id: 'overview' | 'journal' | 'analytics' | 'prop' | 'backtest' | 'coach') => {
    const sc = heroScenarios[id] || heroScenarios.overview;
    heroTabBtns.forEach((b) => {
      const act = b.getAttribute('data-lp-hero-tab') === sc.id;
      b.classList.toggle('is-active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    setSafeText(heroTitleEl, sc.title);
    setSafeText(heroMetaEl, sc.meta);
    setSafeText(heroEquityValEl, sc.equityTotal);
    if (heroKpisEl) {
      heroKpisEl.innerHTML = sc.kpis
        .map(
          (k) => `
          <div class="lp-preview-kpi">
            <div class="lp-preview-kpi-top">
              <span class="lp-preview-kpi-label">${k.label}</span>
              <span class="lp-preview-kpi-val is-${k.tone}">${k.value}</span>
            </div>
            <div class="lp-preview-kpi-spark">
              ${buildSparklineSvg(k.spark, {
                width: 96,
                height: 24,
                strokeColor: k.tone === 'green' ? '#43C99A' : k.tone === 'cyan' ? '#58C3B5' : '#DDB16B',
              })}
            </div>
          </div>
        `
        )
        .join('');
    }
    if (heroEquitySvgEl) {
      heroEquitySvgEl.innerHTML = buildMiniEquitySvg(sc.equityPoints, {
        width: 420,
        height: 98,
        positiveColor: '#43C99A',
      });
    }
    if (heroExtraEl) {
      heroExtraEl.innerHTML = sc.extraHtml;
    }
  };

  heroTabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn.getAttribute('data-lp-hero-tab') || 'overview') as 'overview' | 'journal' | 'analytics' | 'prop' | 'backtest' | 'coach';
      activateHeroScenario(id);
    });
  });
  activateHeroScenario('overview');

  // Hero 2-turn AI Coach micro-demo
  const heroTurn2El = root.querySelector('#lpHeroAiTurn2') as HTMLElement | null;
  const heroTurnBtn = root.querySelector('#lpHeroAiReplayBtn') as HTMLButtonElement | null;
  if (heroTurn2El && heroTurnBtn) {
    let showingTurn2 = true;
    const renderTurnState = (show2: boolean) => {
      showingTurn2 = show2;
      heroTurn2El.classList.toggle('is-visible', show2);
      heroTurnBtn.textContent = show2 ? 'Soruyu Göster' : 'AI Yanıtını Gör';
    };
    if (!reducedMotion) {
      renderTurnState(false);
      setTimeout(() => renderTurnState(true), 650);
    } else {
      renderTurnState(true);
    }
    heroTurnBtn.addEventListener('click', () => renderTurnState(!showingTurn2));
  }

  // Spotlight hover effect on designated cards (compositor CSS custom props)
  if (!reducedMotion) {
    root.querySelectorAll<HTMLElement>('.lp-spotlight-card').forEach((card) => {
      card.addEventListener('pointermove', (ev) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--lp-mx', `${Math.round(ev.clientX - rect.left)}px`);
        card.style.setProperty('--lp-my', `${Math.round(ev.clientY - rect.top)}px`);
      });
    });
  }

  // 4-Mode AI Preview Switcher
  const aiModeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lp-ai-mode]'));
  const aiOutTitle = root.querySelector('#lpAiPreviewTitle');
  const aiOutScope = root.querySelector('#lpAiPreviewScope');
  const aiOutPrompt = root.querySelector('#lpAiPreviewPrompt');
  const aiOutBullets = root.querySelector('#lpAiPreviewBullets');
  const aiOutAction = root.querySelector('#lpAiPreviewActionLabel');

  const activateAiMode = (modeId: string) => {
    const spec = AI_MODE_SHOWCASE.find((m) => m.id === modeId) || AI_MODE_SHOWCASE[0];
    aiModeBtns.forEach((b) => {
      const act = b.getAttribute('data-lp-ai-mode') === spec.id;
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    setSafeText(aiOutTitle, spec.headline);
    setSafeText(aiOutScope, spec.scopeSummary);
    setSafeText(aiOutPrompt, spec.userPrompt);
    setSafeText(aiOutAction, spec.actionLabel);
    if (aiOutBullets) {
      aiOutBullets.replaceChildren();
      spec.coachBullets.forEach((bullet) => {
        const li = document.createElement('li');
        const mark = document.createElement('span');
        mark.className = 'lp-list-mark is-good';
        mark.textContent = '•';
        const txt = document.createElement('span');
        txt.textContent = bullet;
        li.append(mark, txt);
        aiOutBullets.appendChild(li);
      });
    }
  };
  aiModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-lp-ai-mode');
      if (m) activateAiMode(m);
    });
  });
  activateAiMode(AI_MODE_SHOWCASE[0].id);

  // Scroll-Synced Sticky 5-Module Tour
  const tourSteps = Array.from(root.querySelectorAll<HTMLElement>('[data-lp-tour-id]'));
  const tourStickyTitle = root.querySelector('#lpTourStickyTitle');
  const tourStickyMeta = root.querySelector('#lpTourStickyMeta');
  const tourStickyRows = root.querySelector('#lpTourStickyRows');
  const tourStickyVisual = root.querySelector('#lpTourStickyVisual');

  const activateTourChapter = (chapId: string) => {
    const chap = TOUR_CHAPTERS.find((c) => c.id === chapId) || TOUR_CHAPTERS[0];
    tourSteps.forEach((s) => s.classList.toggle('is-active', s.getAttribute('data-lp-tour-id') === chap.id));
    setSafeText(tourStickyTitle, chap.previewTitle);
    setSafeText(tourStickyMeta, `${chap.indexLabel} · ${chap.engineType} · ${chap.previewBadge}`);
    if (tourStickyVisual) {
      tourStickyVisual.innerHTML = buildTourVisualMarkup(chap.id);
    }
    if (tourStickyRows) {
      tourStickyRows.replaceChildren();
      chap.previewRows.forEach((r) => {
        const row = document.createElement('div');
        row.className = 'lp-kv-row';
        const k = document.createElement('span');
        k.className = 'lp-kv-k';
        k.textContent = r.label;
        const v = document.createElement('span');
        v.className = `lp-kv-v ${r.tone === 'green' ? 'is-green' : r.tone === 'cyan' ? 'is-cyan' : r.tone === 'warn' ? 'is-warn' : ''}`;
        v.textContent = r.value;
        row.append(k, v);
        tourStickyRows.appendChild(row);
      });
    }
  };

  tourSteps.forEach((step) => {
    step.addEventListener('click', () => {
      const id = step.getAttribute('data-lp-tour-id');
      if (id) activateTourChapter(id);
    });
  });
  activateTourChapter(TOUR_CHAPTERS[0].id);

  if (tourSteps.length > 0 && typeof IntersectionObserver !== 'undefined') {
    const tourObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('data-lp-tour-id');
            if (id) activateTourChapter(id);
            break;
          }
        }
      },
      { rootMargin: '-32% 0px -48% 0px', threshold: 0.1 }
    );
    tourSteps.forEach((st) => tourObs.observe(st));
  }

  // Interactive Prop Challenge Simulator (powered by Stage 2.3 runPropChallengeSimulation)
  const simWrInp = root.querySelector('#lpSimWinRate') as HTMLInputElement | null;
  const simAvgRInp = root.querySelector('#lpSimAvgR') as HTMLInputElement | null;
  const simRiskInp = root.querySelector('#lpSimRiskPct') as HTMLInputElement | null;
  const simTargetInp = root.querySelector('#lpSimTargetPct') as HTMLInputElement | null;
  const simMaxDdInp = root.querySelector('#lpSimMaxDdPct') as HTMLInputElement | null;
  const simDailyInp = root.querySelector('#lpSimDailyPct') as HTMLInputElement | null;
  const simModeSel = root.querySelector('#lpSimDdMode') as HTMLSelectElement | null;

  const updateLandingPropSim = () => {
    const wr = Math.max(15, Math.min(85, Number(simWrInp?.value) || 52));
    const avgR = Math.max(0.5, Math.min(5, Number(simAvgRInp?.value) || 1.8));
    const risk = Math.max(0.2, Math.min(3, Number(simRiskInp?.value) || 1.0));
    const target = Math.max(2, Math.min(25, Number(simTargetInp?.value) || 10));
    const maxDd = Math.max(2, Math.min(25, Number(simMaxDdInp?.value) || 10));
    const dailyMax = Math.max(1, Math.min(15, Number(simDailyInp?.value) || 5));
    const ddMode = (simModeSel?.value || 'static') as DrawdownCalcMode;

    setSafeText(root.querySelector('#lpSimWinRateVal'), `%${wr}`);
    setSafeText(root.querySelector('#lpSimAvgRVal'), `${avgR.toFixed(1)}R`);
    setSafeText(root.querySelector('#lpSimRiskPctVal'), `%${risk.toFixed(1)}`);

    // Build deterministic 40-trade synthetic sample distribution matching inputs
    const totalSample = 40;
    const winsCount = Math.round((wr / 100) * totalSample);
    const tradeReturnPcts: number[] = [];
    for (let i = 0; i < totalSample; i++) {
      tradeReturnPcts.push(i < winsCount ? Number((risk * avgR).toFixed(3)) : -risk);
    }

    const res = runPropChallengeSimulation({
      tradeReturnPcts,
      account: {
        startingBalance: 100000,
        profitTargetPct: target,
        dailyMaxLossPct: dailyMax,
        maxDrawdownPct: maxDd,
        drawdownMode: ddMode,
        consistencyThresholdPct: 40,
        minTradingDays: 4,
      },
      iterations: 600,
      maxSimulatedDays: 90,
      tradesPerDay: 2,
      seed: 20261214,
    });

    if (res.sufficient) {
      setSafeText(root.querySelector('#lpSimOutPass'), `%${res.passProbPct.toFixed(1)}`);
      setSafeText(root.querySelector('#lpSimOutDaily'), `%${res.dailyBreachProbPct.toFixed(1)}`);
      setSafeText(root.querySelector('#lpSimOutMaxDd'), `%${res.maxDdBreachProbPct.toFixed(1)}`);
      setSafeText(
        root.querySelector('#lpSimOutDays'),
        res.avgDaysToPass !== null ? `${res.avgDaysToPass} gün` : '—'
      );
      setSafeText(
        root.querySelector('#lpSimDisclaimer'),
        `600 deterministik bootstrap koşusu (${ddMode === 'static' ? 'Sabit' : ddMode === 'trailing' ? 'Trailing HWM' : 'EOD Trailing'}). ${PROP_SIM_DISCLAIMER}`
      );
    }
  };

  [simWrInp, simAvgRInp, simRiskInp, simTargetInp, simMaxDdInp, simDailyInp, simModeSel].forEach((el) => {
    el?.addEventListener('input', updateLandingPropSim);
    el?.addEventListener('change', updateLandingPropSim);
  });
  updateLandingPropSim();

  // 3 Trader Profile Tabs
  const traderBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lp-trader]'));
  const activateTraderTab = (id: string, focusIt = false) => {
    const prof = TRADER_PROFILES.find((p) => p.id === id) || TRADER_PROFILES[0];
    traderBtns.forEach((b) => {
      const act = b.getAttribute('data-lp-trader') === prof.id;
      b.setAttribute('aria-selected', act ? 'true' : 'false');
      b.setAttribute('tabindex', act ? '0' : '-1');
      if (act && focusIt) b.focus();
      const panel = document.getElementById(`lp-trader-panel-${b.getAttribute('data-lp-trader')}`);
      if (panel) {
        if (act) panel.removeAttribute('hidden');
        else panel.setAttribute('hidden', '');
      }
    });
  };
  traderBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-lp-trader');
      if (id) activateTraderTab(id);
    });
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const nextIdx = ev.key === 'ArrowRight'
          ? (idx + 1) % traderBtns.length
          : (idx - 1 + traderBtns.length) % traderBtns.length;
        const nextId = traderBtns[nextIdx]?.getAttribute('data-lp-trader');
        if (nextId) activateTraderTab(nextId, true);
      }
    });
  });

  // 3 Interactive Calculators (src/landing/calculators.ts)
  const calcTabBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lp-calc-tab]'));
  const activateCalcTab = (tabId: string) => {
    calcTabBtns.forEach((b) => {
      const act = b.getAttribute('data-lp-calc-tab') === tabId;
      b.setAttribute('aria-selected', act ? 'true' : 'false');
      const panel = document.getElementById(`lp-calc-panel-${b.getAttribute('data-lp-calc-tab')}`);
      if (panel) {
        if (act) panel.removeAttribute('hidden');
        else panel.setAttribute('hidden', '');
      }
    });
  };
  calcTabBtns.forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.getAttribute('data-lp-calc-tab');
      if (id) activateCalcTab(id);
    });
  });

  // Calc 1: Position Lot Size
  const runCalc1 = () => {
    const res = calculatePositionLotSize({
      balance: Number((root.querySelector('#lpC1Bal') as HTMLInputElement)?.value),
      riskPct: Number((root.querySelector('#lpC1Risk') as HTMLInputElement)?.value),
      stopDistance: Number((root.querySelector('#lpC1Stop') as HTMLInputElement)?.value),
      valuePerUnitPerLot: Number((root.querySelector('#lpC1PipVal') as HTMLInputElement)?.value),
    });
    const errEl = root.querySelector('#lpC1Err') as HTMLElement | null;
    if (!res.valid) {
      if (errEl) { errEl.textContent = res.error || 'Geçersiz değer.'; errEl.hidden = false; }
      return;
    }
    if (errEl) errEl.hidden = true;
    setSafeText(root.querySelector('#lpC1OutRisk'), `$${res.riskAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    setSafeText(root.querySelector('#lpC1OutLots'), `${res.lots.toFixed(2)} Lot`);
    setSafeText(root.querySelector('#lpC1OutMicro'), `${res.miniLots} Mini / ${res.microLots} Mikro`);
  };
  ['#lpC1Bal', '#lpC1Risk', '#lpC1Stop', '#lpC1PipVal'].forEach((s) => root.querySelector(s)?.addEventListener('input', runCalc1));
  runCalc1();

  // Calc 2: Expectancy & Breakeven
  const runCalc2 = () => {
    const res = calculateRiskRewardExpectancy({
      winRatePct: Number((root.querySelector('#lpC2Wr') as HTMLInputElement)?.value),
      avgWinR: Number((root.querySelector('#lpC2WinR') as HTMLInputElement)?.value),
      avgLossR: Number((root.querySelector('#lpC2LossR') as HTMLInputElement)?.value),
      tradeCount: Number((root.querySelector('#lpC2Count') as HTMLInputElement)?.value),
    });
    const errEl = root.querySelector('#lpC2Err') as HTMLElement | null;
    if (!res.valid) {
      if (errEl) { errEl.textContent = res.error || 'Geçersiz değer.'; errEl.hidden = false; }
      return;
    }
    if (errEl) errEl.hidden = true;
    setSafeText(root.querySelector('#lpC2OutExp'), `${res.expectancyR >= 0 ? '+' : ''}${res.expectancyR.toFixed(3)} R`);
    setSafeText(root.querySelector('#lpC2OutBe'), `%${res.breakevenWinRatePct.toFixed(1)}`);
    setSafeText(root.querySelector('#lpC2OutNet'), `${res.projectedNetR >= 0 ? '+' : ''}${res.projectedNetR.toFixed(1)} R (PF ~${res.profitFactorEstimate})`);
  };
  ['#lpC2Wr', '#lpC2WinR', '#lpC2LossR', '#lpC2Count'].forEach((s) => root.querySelector(s)?.addEventListener('input', runCalc2));
  runCalc2();

  // Calc 3: Prop Drawdown Buffer
  const runCalc3 = () => {
    const res = calculatePropDrawdownBuffer({
      startBalance: Number((root.querySelector('#lpC3Start') as HTMLInputElement)?.value),
      currentBalance: Number((root.querySelector('#lpC3Cur') as HTMLInputElement)?.value),
      highWaterMark: Number((root.querySelector('#lpC3Hwm') as HTMLInputElement)?.value),
      maxDdPct: Number((root.querySelector('#lpC3MaxDd') as HTMLInputElement)?.value),
      dailyLossPct: Number((root.querySelector('#lpC3Daily') as HTMLInputElement)?.value),
      todayPnl: Number((root.querySelector('#lpC3Today') as HTMLInputElement)?.value),
      mode: ((root.querySelector('#lpC3Mode') as HTMLSelectElement)?.value || 'static') as DrawdownCalcMode,
    });
    const errEl = root.querySelector('#lpC3Err') as HTMLElement | null;
    if (!res.valid) {
      if (errEl) { errEl.textContent = res.error || 'Geçersiz değer.'; errEl.hidden = false; }
      return;
    }
    if (errEl) errEl.hidden = true;
    setSafeText(root.querySelector('#lpC3OutFloor'), `$${res.breachFloor.toLocaleString('en-US')}`);
    setSafeText(root.querySelector('#lpC3OutTotal'), `$${res.remainingTotalBuffer.toLocaleString('en-US')} (%${(100 - res.totalUsedPct).toFixed(1)} boş)`);
    setSafeText(root.querySelector('#lpC3OutDaily'), `$${res.remainingDailyBuffer.toLocaleString('en-US')} (%${res.dailyUsedPct.toFixed(1)} kul.)`);
  };
  ['#lpC3Start', '#lpC3Cur', '#lpC3Hwm', '#lpC3MaxDd', '#lpC3Daily', '#lpC3Today', '#lpC3Mode'].forEach((s) => {
    root.querySelector(s)?.addEventListener('input', runCalc3);
    root.querySelector(s)?.addEventListener('change', runCalc3);
  });
  runCalc3();

  // Drawdown Comparison mini-switcher
  const ddPreviewBox = root.querySelector('#lpDdPreviewBox') as HTMLElement | null;
  const ddBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-lp-dd]'));
  const renderDdMode = (mode: keyof typeof DD_MODE_LANDING_DEMOS) => {
    const info = DD_MODE_LANDING_DEMOS[mode] || DD_MODE_LANDING_DEMOS.static;
    ddBtns.forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-lp-dd') === mode));
    if (!ddPreviewBox) return;
    ddPreviewBox.innerHTML = `
      <div class="lp-kv-row"><span class="lp-kv-k">Seçili Mod</span><span class="lp-kv-v is-cyan">${info.label}</span></div>
      <div class="lp-kv-row"><span class="lp-kv-k">Başlangıç / Zirve</span><span class="lp-kv-v">${info.start} → ${info.peak}</span></div>
      <div class="lp-kv-row"><span class="lp-kv-k">İhlal Tabanı</span><span class="lp-kv-v is-warn">${info.floor}</span></div>
      <div class="lp-kv-row"><span class="lp-kv-k">Kalan Güvenli Alan</span><span class="lp-kv-v is-green">${info.buffer}</span></div>
      <p style="margin-top:10px;font-size:0.8rem;line-height:1.5;color:var(--text-secondary);">${info.note}</p>
    `;
  };
  ddBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      renderDdMode((btn.getAttribute('data-lp-dd') || 'static') as keyof typeof DD_MODE_LANDING_DEMOS);
    });
  });
  renderDdMode('static');

  // FAQ Accordion
  const faqTriggers = Array.from(root.querySelectorAll<HTMLButtonElement>('.lp-faq-trigger'));
  faqTriggers.forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const expanded = trigger.getAttribute('aria-expanded') === 'true';
      const ctrlId = trigger.getAttribute('aria-controls');
      const ans = ctrlId ? document.getElementById(ctrlId) : null;
      const signEl = trigger.lastElementChild;
      trigger.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      if (signEl) signEl.textContent = expanded ? '+' : '−';
      if (ans) {
        if (expanded) ans.setAttribute('hidden', '');
        else ans.removeAttribute('hidden');
      }
    });
  });

  // Scroll Reveal Animations
  const revealNodes = Array.from(root.querySelectorAll<HTMLElement>('.lp-reveal'));
  if (reducedMotion || typeof IntersectionObserver === 'undefined') {
    revealNodes.forEach((n) => n.classList.add('is-visible'));
  } else {
    const revObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revObs.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -24px 0px' }
    );
    revealNodes.forEach((n) => {
      if (!n.classList.contains('is-visible')) revObs.observe(n);
    });
  }

  // Navbar Scroll Spy
  const navLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('.lp-nav-links .lp-nav-link[data-lp-scroll]'));
  const spyTargets = navLinks
    .map((link) => {
      const id = link.getAttribute('data-lp-scroll');
      const section = id ? document.getElementById(id) : null;
      return section ? { id: id!, link, section } : null;
    })
    .filter((x): x is { id: string; link: HTMLAnchorElement; section: HTMLElement } => x !== null);

  if (spyTargets.length > 0 && typeof IntersectionObserver !== 'undefined') {
    const visMap = new Map<string, number>();
    const spyObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visMap.set(entry.target.id, entry.intersectionRatio);
          else visMap.delete(entry.target.id);
        }
        let bestId = '';
        let bestRatio = -1;
        for (const [id, ratio] of visMap.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        }
        if (bestId) {
          spyTargets.forEach((it) => {
            const match = it.id === bestId;
            it.link.classList.toggle('is-active', match);
            if (match) it.link.setAttribute('aria-current', 'location');
            else it.link.removeAttribute('aria-current');
          });
        }
      },
      { rootMargin: '-20% 0px -55% 0px', threshold: [0, 0.25, 0.6] }
    );
    spyTargets.forEach((t) => spyObs.observe(t.section));
  }

  // Mobile sticky bottom CTA: only visible after Hero scrolls out AND hides when Footer is visible
  const stickyBar = root.querySelector('#lpMobileStickyCta') as HTMLElement | null;
  const heroSec = root.querySelector('#lp-sec-hero');
  const footerSec = root.querySelector('.lp-footer');
  if (stickyBar && heroSec && footerSec && typeof IntersectionObserver !== 'undefined') {
    let heroVisible = true;
    let footerVisible = false;
    const syncStickyBar = () => {
      const show = !heroVisible && !footerVisible;
      stickyBar.classList.toggle('is-shown', show);
      stickyBar.setAttribute('aria-hidden', show ? 'false' : 'true');
    };
    const heroObs = new IntersectionObserver(
      (entries) => {
        heroVisible = entries.some((e) => e.isIntersecting);
        syncStickyBar();
      },
      { threshold: 0.15 }
    );
    const footObs = new IntersectionObserver(
      (entries) => {
        footerVisible = entries.some((e) => e.isIntersecting);
        syncStickyBar();
      },
      { threshold: 0.05 }
    );
    heroObs.observe(heroSec);
    footObs.observe(footerSec);
  }
}
