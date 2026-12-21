import {
  PROP_SIM_DEFAULT_ITERATIONS,
  PROP_SIM_DISCLAIMER,
  PROP_SIM_MIN_TRADES,
  runPropChallengeSimulationChunked,
  type PropChallengeSimResult,
} from './prop-challenge-sim.ts';
import type { PropAccountProfile } from '../prop-accounts.ts';
import {
  ALL_FAVORITE_KPI_OPTIONS,
  BUILT_IN_OVERVIEW_PRESETS,
  moveDashboardWidget,
  normalizeDashboardLayout,
  normalizeFavoriteKpis,
  normalizeSavedOverviewPresets,
  setDashboardWidgetSize,
  toggleDashboardWidgetVisibility,
  type DashboardWidgetLayoutItem,
  type DashboardWidgetSize,
  type SavedOverviewPreset,
} from './overview-layout.ts';
import {
  DEFAULT_RISK_GUARD_SETTINGS,
  normalizeRiskGuardSettings,
  type RiskGuardSettings,
} from './risk-guard.ts';
import type { BackupRestoreMode, BackupValidationResult } from './backup-restore.ts';
import {
  JOURNAL_OPTIONAL_COLUMNS,
  normalizeJournalColumns,
  type JournalColumnsPrefs,
  type SavedJournalView,
} from './journal-tools.ts';

/* =====================================================================
   2.3 CHALLENGE PASS PROBABILITY PANEL
   ===================================================================== */
let activeSimRunToken = 0;

export function mountPropChallengeSimPanel(
  hostCard: HTMLElement | null,
  input: {
    account: PropAccountProfile;
    trades: ReadonlyArray<Record<string, unknown>>;
    scope: 'journal' | 'backtest';
  }
): void {
  if (!hostCard) return;
  let wrap = document.getElementById('pjPropSimPanel');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'pjPropSimPanel';
    wrap.className = 'pj-prop-sim-panel';
    hostCard.appendChild(wrap);
  }

  const scopedTrades = (Array.isArray(input.trades) ? input.trades : []).filter(
    (t) =>
      t &&
      typeof t === 'object' &&
      t.result !== 'Open' &&
      t.status !== 'OPEN' &&
      ((t.accountId as string) || 'acc_default_main') === input.account.id
  );
  const effectiveTrades = scopedTrades.length >= PROP_SIM_MIN_TRADES
    ? scopedTrades
    : (Array.isArray(input.trades) ? input.trades : []).filter(
        (t) => t && typeof t === 'object' && t.result !== 'Open' && t.status !== 'OPEN'
      );

  wrap.replaceChildren();

  const head = document.createElement('div');
  head.className = 'pj-prop-sim-head';

  const left = document.createElement('div');
  left.className = 'pj-card-title-row';
  const title = document.createElement('strong');
  title.style.fontSize = '0.88rem';
  title.textContent = 'Challenge Geçme Olasılığı (Bootstrap Simülasyon)';
  const ruleBadge = document.createElement('span');
  ruleBadge.className = 'pj-badge-rule';
  ruleBadge.textContent = 'Kural tabanlı';
  left.append(title, ruleBadge);

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.id = 'pjPropSimRunBtn';
  runBtn.className = 'global-filter-reset-btn';
  runBtn.style.cssText = 'padding:5px 12px;font-size:0.76rem;';
  runBtn.textContent = `Simüle Et (${PROP_SIM_DEFAULT_ITERATIONS} Koşu)`;

  head.append(left, runBtn);
  wrap.appendChild(head);

  const body = document.createElement('div');
  body.id = 'pjPropSimBody';
  body.className = 'pj-prop-sim-body';
  wrap.appendChild(body);

  const renderInsufficient = (count: number) => {
    body.replaceChildren();
    const p = document.createElement('p');
    p.className = 'pj-prop-sim-note';
    p.textContent = `En az ${PROP_SIM_MIN_TRADES} kapalı işlem gerekir (şu an ${count} kapalı işlem var). Geçmiş işlem sayınız arttıkça simülasyon etkinleşir.`;
    body.appendChild(p);
  };

  if (effectiveTrades.length < PROP_SIM_MIN_TRADES) {
    runBtn.disabled = true;
    renderInsufficient(effectiveTrades.length);
    return;
  }

  const renderResult = (res: PropChallengeSimResult) => {
    body.replaceChildren();
    if (!res.sufficient) {
      renderInsufficient(res.closedCount);
      return;
    }

    const metricsGrid = document.createElement('div');
    metricsGrid.className = 'pj-prop-sim-grid';

    const items: Array<{ label: string; val: string; tone?: string }> = [
      {
        label: 'Geçme Olasılığı',
        val: `%${res.passProbPct.toFixed(1)}`,
        tone: res.passProbPct >= 55 ? 'is-green' : res.passProbPct >= 30 ? 'is-cyan' : 'is-warn',
      },
      {
        label: 'Günlük Kayıp İhlali',
        val: `%${res.dailyBreachProbPct.toFixed(1)}`,
        tone: res.dailyBreachProbPct >= 25 ? 'is-danger' : 'is-neutral',
      },
      {
        label: 'Maks. DD İhlali',
        val: `%${res.maxDdBreachProbPct.toFixed(1)}`,
        tone: res.maxDdBreachProbPct >= 25 ? 'is-danger' : 'is-neutral',
      },
      {
        label: 'Ort. Geçme Süresi',
        val: res.avgDaysToPass !== null ? `${res.avgDaysToPass} gün` : '—',
      },
    ];

    for (const item of items) {
      const box = document.createElement('div');
      box.className = 'pj-prop-sim-box';
      const k = document.createElement('span');
      k.className = 'pj-prop-sim-k';
      k.textContent = item.label;
      const v = document.createElement('strong');
      v.className = `pj-prop-sim-v pj-tabular ${item.tone || ''}`;
      v.textContent = item.val;
      box.append(k, v);
      metricsGrid.appendChild(box);
    }

    const foot = document.createElement('div');
    foot.className = 'pj-prop-sim-foot';
    foot.textContent = `${res.iterations} deterministik bootstrap koşusu (günlük ~${res.tradesPerDay} işlem · tutarlılık uyarısı oranı %${res.consistencyWarnPct}). ${PROP_SIM_DISCLAIMER}`;

    body.append(metricsGrid, foot);
  };

  const hint = document.createElement('p');
  hint.className = 'pj-prop-sim-note';
  hint.textContent = `${effectiveTrades.length} kapalı işlem üzerinden hesaplanır (${input.account.name}). ${PROP_SIM_DISCLAIMER}`;
  body.appendChild(hint);

  runBtn.addEventListener('click', async () => {
    const token = ++activeSimRunToken;
    runBtn.disabled = true;
    body.replaceChildren();
    const prog = document.createElement('div');
    prog.className = 'pj-prop-sim-progress';
    prog.textContent = 'Simülasyon çalışıyor: %0';
    body.appendChild(prog);

    try {
      const res = await runPropChallengeSimulationChunked(
        {
          trades: effectiveTrades,
          account: input.account,
          iterations: PROP_SIM_DEFAULT_ITERATIONS,
          seed: 20261209,
        },
        {
          chunkSize: 250,
          onProgress: (pct) => {
            if (token === activeSimRunToken) {
              prog.textContent = `Simülasyon çalışıyor: %${pct}`;
            }
          },
        }
      );
      if (token !== activeSimRunToken) return;
      renderResult(res);
    } catch {
      if (token === activeSimRunToken) {
        body.replaceChildren();
        const err = document.createElement('p');
        err.className = 'pj-prop-sim-note';
        err.textContent = 'Simülasyon tamamlanamadı. Lütfen tekrar deneyin.';
        body.appendChild(err);
      }
    } finally {
      if (token === activeSimRunToken) {
        runBtn.disabled = false;
      }
    }
  });
}

/* =====================================================================
   2.4 OVERVIEW LAYOUT CUSTOMIZER TOOLBAR
   ===================================================================== */
let customizerPanelOpen = false;

export function mountOverviewCustomizer(
  secOverview: HTMLElement | null,
  input: {
    layout: DashboardWidgetLayoutItem[];
    savedPresets?: SavedOverviewPreset[];
    favoriteKpis?: string[];
    isDemoMode: boolean;
    onUpdateLayout: (next: DashboardWidgetLayoutItem[]) => void;
    onResetLayout: () => void;
    onUpdatePresets?: (next: SavedOverviewPreset[]) => void;
    onUpdateFavoriteKpis?: (next: string[]) => void;
  }
): void {
  if (!secOverview) return;
  let toolbar = document.getElementById('pjOverviewCustomizerBar');
  if (!toolbar) {
    toolbar = document.createElement('div');
    toolbar.id = 'pjOverviewCustomizerBar';
    toolbar.className = 'pj-overview-customizer-bar';
    const filterBar = document.getElementById('overviewFilterBar');
    if (filterBar && filterBar.nextSibling) {
      secOverview.insertBefore(toolbar, filterBar.nextSibling);
    } else {
      secOverview.prepend(toolbar);
    }
  }

  toolbar.replaceChildren();

  const row = document.createElement('div');
  row.className = 'pj-overview-customizer-row';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'pjOverviewEditLayoutBtn';
  toggleBtn.className = 'global-filter-reset-btn';
  toggleBtn.style.cssText = 'padding:6px 12px;font-size:0.78rem;';
  toggleBtn.setAttribute('aria-expanded', customizerPanelOpen ? 'true' : 'false');
  toggleBtn.textContent = customizerPanelOpen ? 'Düzenlemeyi Kapat' : 'Görünümü Düzenle';

  row.appendChild(toggleBtn);
  toolbar.appendChild(row);

  const panel = document.createElement('div');
  panel.id = 'pjOverviewCustomizerPanel';
  panel.className = 'glass-surface pj-overview-customizer-panel';
  panel.hidden = !customizerPanelOpen;

  const pHead = document.createElement('div');
  pHead.className = 'pj-overview-cust-head';
  const pTitle = document.createElement('strong');
  pTitle.textContent = input.isDemoMode
    ? 'Genel Bakış Bileşenleri (Demo: yalnızca bu oturumda)'
    : 'Genel Bakış Bileşenleri (Göster / Gizle ve Sırala)';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.id = 'pjOverviewResetLayoutBtn';
  resetBtn.className = 'pj-coach-clear-btn';
  resetBtn.textContent = 'Sıfırla';
  resetBtn.addEventListener('click', () => {
    input.onResetLayout();
  });
  pHead.append(pTitle, resetBtn);

  const list = document.createElement('div');
  list.className = 'pj-overview-cust-list';

  const currentLayout = normalizeDashboardLayout(input.layout);
  currentLayout.forEach((item, idx) => {
    const itemRow = document.createElement('div');
    itemRow.className = 'pj-overview-cust-item';

    const label = document.createElement('label');
    label.className = 'pj-overview-cust-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = item.visible;
    cb.addEventListener('change', () => {
      input.onUpdateLayout(toggleDashboardWidgetVisibility(currentLayout, item.id, cb.checked));
    });
    const txt = document.createElement('span');
    txt.textContent = item.label;
    label.append(cb, txt);

    const arrows = document.createElement('div');
    arrows.className = 'pj-overview-cust-arrows';

    const sizeWrap = document.createElement('div');
    sizeWrap.className = 'pj-overview-size-pills';
    const sizes: Array<{ key: DashboardWidgetSize; label: string }> = [
      { key: 'compact', label: 'Kompakt' },
      { key: 'normal', label: 'Normal' },
      { key: 'wide', label: 'Geniş' },
    ];
    const activeSize = item.size || 'normal';
    for (const sz of sizes) {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = `pj-overview-size-btn${activeSize === sz.key ? ' active' : ''}`;
      sb.textContent = sz.label;
      sb.addEventListener('click', () => {
        input.onUpdateLayout(setDashboardWidgetSize(currentLayout, item.id, sz.key));
      });
      sizeWrap.appendChild(sb);
    }

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'pj-coach-clear-btn';
    upBtn.textContent = '↑ Yukarı';
    upBtn.disabled = idx === 0;
    upBtn.setAttribute('aria-label', `${item.label} yukarı taşı`);
    upBtn.addEventListener('click', () => {
      input.onUpdateLayout(moveDashboardWidget(currentLayout, item.id, 'up'));
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'pj-coach-clear-btn';
    downBtn.textContent = '↓ Aşağı';
    downBtn.disabled = idx === currentLayout.length - 1;
    downBtn.setAttribute('aria-label', `${item.label} aşağı taşı`);
    downBtn.addEventListener('click', () => {
      input.onUpdateLayout(moveDashboardWidget(currentLayout, item.id, 'down'));
    });

    arrows.append(sizeWrap, upBtn, downBtn);
    itemRow.append(label, arrows);
    list.appendChild(itemRow);
  });

  panel.append(pHead, list);

  // Named presets & Favorite KPIs row
  const extraSection = document.createElement('div');
  extraSection.className = 'pj-overview-cust-extras';

  const presetLabel = document.createElement('div');
  presetLabel.className = 'pj-overview-cust-subhead';
  presetLabel.textContent = 'Hazır ve Kayıtlı Düzen Profilleri';
  const presetRow = document.createElement('div');
  presetRow.className = 'pj-overview-preset-row';

  const userPresets = normalizeSavedOverviewPresets(input.savedPresets);
  for (const pr of BUILT_IN_OVERVIEW_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pj-saved-view-apply pj-overview-preset-btn';
    b.textContent = pr.name;
    b.addEventListener('click', () => {
      input.onUpdateLayout(normalizeDashboardLayout(pr.layout));
      if (pr.favoriteKpis && input.onUpdateFavoriteKpis) {
        input.onUpdateFavoriteKpis(normalizeFavoriteKpis(pr.favoriteKpis));
      }
    });
    presetRow.appendChild(b);
  }
  for (const up of userPresets) {
    const pill = document.createElement('span');
    pill.className = 'pj-saved-view-pill';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pj-saved-view-apply';
    b.textContent = up.name;
    b.addEventListener('click', () => {
      input.onUpdateLayout(normalizeDashboardLayout(up.layout));
      if (up.favoriteKpis && input.onUpdateFavoriteKpis) {
        input.onUpdateFavoriteKpis(normalizeFavoriteKpis(up.favoriteKpis));
      }
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'pj-saved-view-del';
    del.textContent = '×';
    del.title = 'Profili sil';
    del.addEventListener('click', () => {
      input.onUpdatePresets?.(userPresets.filter((x) => x.id !== up.id));
    });
    pill.append(b, del);
    presetRow.appendChild(pill);
  }

  if (input.onUpdatePresets) {
    const saveWrap = document.createElement('span');
    saveWrap.className = 'pj-save-view-inline';
    const pInput = document.createElement('input');
    pInput.type = 'text';
    pInput.className = 'input-glass';
    pInput.placeholder = 'Yeni düzen adı...';
    pInput.style.cssText = 'width:130px;padding:4px 8px;font-size:0.74rem;min-height:28px;';
    const pSave = document.createElement('button');
    pSave.type = 'button';
    pSave.className = 'global-filter-reset-btn';
    pSave.style.cssText = 'padding:4px 9px;font-size:0.74rem;';
    pSave.textContent = '+ Profili Kaydet';
    pSave.addEventListener('click', () => {
      const nm = pInput.value.trim();
      if (!nm) {
        pInput.focus();
        return;
      }
      const nextPreset: SavedOverviewPreset = {
        id: `ovp_${Date.now()}`,
        name: nm.slice(0, 40),
        layout: currentLayout,
        favoriteKpis: normalizeFavoriteKpis(input.favoriteKpis),
      };
      pInput.value = '';
      input.onUpdatePresets?.([...userPresets, nextPreset]);
    });
    saveWrap.append(pInput, pSave);
    presetRow.appendChild(saveWrap);
  }

  extraSection.append(presetLabel, presetRow);

  if (input.onUpdateFavoriteKpis) {
    const kpiHead = document.createElement('div');
    kpiHead.className = 'pj-overview-cust-subhead';
    kpiHead.style.marginTop = '10px';
    kpiHead.textContent = 'Öne Çıkan (Favori) KPI Rozetleri';
    const kpiWrap = document.createElement('div');
    kpiWrap.className = 'pj-overview-preset-row';
    const favs = new Set(normalizeFavoriteKpis(input.favoriteKpis));
    for (const opt of ALL_FAVORITE_KPI_OPTIONS) {
      const lbl = document.createElement('label');
      lbl.className = 'pj-fav-kpi-toggle';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = favs.has(opt.id);
      cb.addEventListener('change', () => {
        const next = new Set(favs);
        if (cb.checked) next.add(opt.id);
        else next.delete(opt.id);
        if (next.size === 0) next.add('netPnl');
        input.onUpdateFavoriteKpis?.(Array.from(next));
      });
      const sp = document.createElement('span');
      sp.textContent = opt.label;
      lbl.append(cb, sp);
      kpiWrap.appendChild(lbl);
    }
    extraSection.append(kpiHead, kpiWrap);
  }

  panel.appendChild(extraSection);
  toolbar.appendChild(panel);

  toggleBtn.addEventListener('click', () => {
    customizerPanelOpen = !customizerPanelOpen;
    panel.hidden = !customizerPanelOpen;
    toggleBtn.setAttribute('aria-expanded', customizerPanelOpen ? 'true' : 'false');
    toggleBtn.textContent = customizerPanelOpen ? 'Düzenlemeyi Kapat' : 'Görünümü Düzenle';
  });
}

/* =====================================================================
   2.2 RISK GUARD SETTINGS CARD
   ===================================================================== */
export function mountRiskGuardSettingsCard(
  settingsStackContainer: HTMLElement | null,
  input: {
    settings: RiskGuardSettings;
    isDemoMode: boolean;
    onSave: (next: RiskGuardSettings) => void;
  }
): void {
  if (!settingsStackContainer) return;
  let card = document.getElementById('pjRiskGuardSettingsCard');
  if (!card) {
    card = document.createElement('div');
    card.id = 'pjRiskGuardSettingsCard';
    card.className = 'glass-surface';
    card.style.padding = '24px';
    const propCard = document.getElementById('propAccountsSettingsCard');
    if (propCard && propCard.parentElement === settingsStackContainer) {
      settingsStackContainer.insertBefore(card, propCard);
    } else {
      settingsStackContainer.appendChild(card);
    }
  }

  const cfg = normalizeRiskGuardSettings(input.settings);
  card.replaceChildren();

  const head = document.createElement('div');
  head.className = 'pj-card-head';
  const tw = document.createElement('div');
  tw.className = 'pj-card-title-row';
  const h3 = document.createElement('h3');
  h3.style.cssText = 'font-size:1.1rem;font-weight:800;margin:0;';
  h3.textContent = 'Risk Koruyucu Eşikleri';
  const badge = document.createElement('span');
  badge.className = 'pj-badge-rule';
  badge.textContent = 'Kural tabanlı';
  tw.append(h3, badge);

  const toggleLbl = document.createElement('label');
  toggleLbl.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:700;cursor:pointer;';
  const enabledCb = document.createElement('input');
  enabledCb.type = 'checkbox';
  enabledCb.id = 'settingRgEnabled';
  enabledCb.checked = cfg.enabled;
  enabledCb.style.cssText = 'accent-color:var(--color-accent-purple);width:17px;height:17px;';
  const enTxt = document.createElement('span');
  enTxt.textContent = 'Uyarılar Etkin';
  toggleLbl.append(enabledCb, enTxt);

  head.append(tw, toggleLbl);

  const desc = document.createElement('p');
  desc.style.cssText = 'font-size:0.8rem;color:var(--text-secondary);margin:8px 0 14px;';
  desc.textContent = input.isDemoMode
    ? 'Demo modundasınız: eşik değişiklikleri yalnızca geçici bellekte uygulanır.'
    : 'Aşağıdaki kural eşikleri cihazınızda ve hesabınızda saklanır; eşik aşıldığında günlük bazda bildirim verilir.';

  const grid = document.createElement('div');
  grid.className = 'form-row two-col';

  const mkNumField = (id: string, label: string, val: number, min: number, max: number) => {
    const fg = document.createElement('div');
    fg.className = 'form-group';
    const l = document.createElement('label');
    l.className = 'form-label';
    l.htmlFor = id;
    l.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.id = id;
    inp.className = 'input-glass';
    inp.min = String(min);
    inp.max = String(max);
    inp.value = String(val);
    fg.append(l, inp);
    return { fg, inp };
  };

  const dailyInp = mkNumField('settingRgDailyPct', 'Günlük Kayıp Uyarı Eşiği (%)', cfg.dailyLossWarnPct, 25, 100);
  const ddInp = mkNumField('settingRgDdPct', 'Maks. Drawdown Uyarı Eşiği (%)', cfg.maxDdWarnPct, 25, 100);
  const streakInp = mkNumField('settingRgStreak', 'Art Arda Kayıp Eşiği (N İşlem)', cfg.consecutiveLossTrigger, 2, 10);
  const eodInp = mkNumField('settingRgEodHour', 'Gün Sonu İnceleme Saati (0–23)', cfg.endOfDayHour, 12, 23);

  grid.append(dailyInp.fg, ddInp.fg, streakInp.fg, eodInp.fg);

  const checksRow = document.createElement('div');
  checksRow.style.cssText = 'display:flex;gap:16px;flex-wrap:wrap;margin:12px 0;';

  const mkCheck = (id: string, text: string, checked: boolean) => {
    const lbl = document.createElement('label');
    lbl.style.cssText = 'display:flex;align-items:center;gap:7px;font-size:0.82rem;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = id;
    cb.checked = checked;
    const sp = document.createElement('span');
    sp.textContent = text;
    lbl.append(cb, sp);
    return { lbl, cb };
  };

  const planChk = mkCheck('settingRgPlanWarn', 'Plan yazılmadıysa uyar', cfg.warnMissingPlan);
  const revChk = mkCheck('settingRgReviewWarn', 'Gün sonu incelemesi eksikse uyar', cfg.warnMissingReview);
  checksRow.append(planChk.lbl, revChk.lbl);

  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;';
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.id = 'saveRiskGuardSettingsBtn';
  saveBtn.className = 'btn-primary';
  saveBtn.textContent = 'Risk Eşikleri Kaydet';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'global-filter-reset-btn';
  resetBtn.textContent = 'Varsayılana Dön';

  saveBtn.addEventListener('click', () => {
    input.onSave(
      normalizeRiskGuardSettings({
        enabled: enabledCb.checked,
        dailyLossWarnPct: Number(dailyInp.inp.value),
        maxDdWarnPct: Number(ddInp.inp.value),
        consecutiveLossTrigger: Number(streakInp.inp.value),
        endOfDayHour: Number(eodInp.inp.value),
        warnMissingPlan: planChk.cb.checked,
        warnMissingReview: revChk.cb.checked,
      })
    );
  });

  resetBtn.addEventListener('click', () => {
    input.onSave({ ...DEFAULT_RISK_GUARD_SETTINGS });
  });

  btnRow.append(saveBtn, resetBtn);
  card.append(head, desc, grid, checksRow, btnRow);
}

/* =====================================================================
   2.8 BACKUP RESTORE PREVIEW MODAL
   ===================================================================== */
export function openBackupRestorePreviewModal(
  validated: Extract<BackupValidationResult, { ok: true }>,
  onConfirm: (mode: BackupRestoreMode) => void
): void {
  let bd = document.getElementById('pjBackupPreviewBackdrop');
  if (!bd) {
    bd = document.createElement('div');
    bd.id = 'pjBackupPreviewBackdrop';
    bd.className = 'modal-backdrop';
    document.body.appendChild(bd);
  }
  bd.replaceChildren();

  const dialog = document.createElement('div');
  dialog.className = 'glass-surface modal-content-panel';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.style.maxWidth = '540px';

  const head = document.createElement('div');
  head.className = 'modal-header';
  const title = document.createElement('h3');
  title.style.cssText = 'font-size:1.1rem;font-weight:800;margin:0;';
  title.textContent = 'Yedek Önizleme & Geri Yükleme Onayı';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => bd?.classList.remove('active'));
  head.append(title, closeBtn);

  const s = validated.summary;
  const infoBox = document.createElement('div');
  infoBox.className = 'pj-backup-summary-box';
  const lines: Array<[string, string]> = [
    ['Şema Sürümü', `v${s.version}`],
    ['Dışa Aktarım Tarihi', s.exportedAt ? new Date(s.exportedAt).toLocaleString('tr-TR') : 'Bilinmiyor'],
    ['Canlı İşlemler', `${s.tradesCount} adet`],
    ['Backtest İşlemleri', `${s.backtestCount} adet`],
    ['Stratejiler', `${s.strategiesCount} adet`],
    ['Prop Hesapları', `${s.accountsCount} adet`],
    ['Günlük Planlar', `${s.dailyPlansCount} gün`],
  ];
  for (const [k, v] of lines) {
    const row = document.createElement('div');
    row.className = 'pj-backup-summary-row';
    const kEl = document.createElement('span');
    kEl.textContent = k;
    const vEl = document.createElement('strong');
    vEl.textContent = v;
    row.append(kEl, vEl);
    infoBox.appendChild(row);
  }

  const modeGroup = document.createElement('div');
  modeGroup.className = 'pj-backup-mode-group';

  const mkMode = (val: BackupRestoreMode, labelText: string, descText: string, checked: boolean) => {
    const lbl = document.createElement('label');
    lbl.className = 'pj-backup-mode-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'pjBackupRestoreMode';
    radio.value = val;
    radio.checked = checked;
    const txtWrap = document.createElement('div');
    const st = document.createElement('strong');
    st.textContent = labelText;
    const p = document.createElement('div');
    p.style.cssText = 'font-size:0.75rem;color:var(--text-secondary);margin-top:2px;';
    p.textContent = descText;
    txtWrap.append(st, p);
    lbl.append(radio, txtWrap);
    return { lbl, radio };
  };

  const mergeOpt = mkMode(
    'merge',
    'Mevcut Verilerle Birleştir (Önerilen)',
    'Mevcut kayıtlar korunur; aynı ID varsa yedekteki ile güncellenir, yeniler eklenir.',
    true
  );
  const replaceOpt = mkMode(
    'replace',
    'Mevcut Verilerin Üzerine Yaz (Değiştir)',
    'Yedekte bulunan listeler mevcut kayıtların yerine geçer.',
    false
  );
  modeGroup.append(mergeOpt.lbl, replaceOpt.lbl);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;margin-top:16px;';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'global-filter-reset-btn';
  cancelBtn.textContent = 'Vazgeç';
  cancelBtn.addEventListener('click', () => bd?.classList.remove('active'));

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.id = 'pjBackupConfirmApplyBtn';
  confirmBtn.className = 'btn-primary neon-green';
  confirmBtn.textContent = 'Onayla ve Geri Yükle';
  confirmBtn.addEventListener('click', () => {
    const chosen: BackupRestoreMode = replaceOpt.radio.checked ? 'replace' : 'merge';
    bd?.classList.remove('active');
    onConfirm(chosen);
  });

  actions.append(cancelBtn, confirmBtn);
  dialog.append(head, infoBox, modeGroup, actions);
  bd.appendChild(dialog);
  bd.classList.add('active');
  setTimeout(() => confirmBtn.focus(), 15);
}

/* =====================================================================
   2.7 JOURNAL SAVED VIEWS + COLUMN SELECTOR TOOLBAR
   ===================================================================== */
export function mountJournalToolbarExtras(
  filterBarHost: HTMLElement | null,
  input: {
    views: SavedJournalView[];
    columns: JournalColumnsPrefs;
    isDemoMode: boolean;
    onApplyView: (view: SavedJournalView) => void;
    onSaveCurrentView: (name: string) => void;
    onDeleteView: (id: string) => void;
    onUpdateColumns: (next: JournalColumnsPrefs) => void;
  }
): void {
  if (!filterBarHost) return;
  let row = document.getElementById('pjJournalExtrasRow');
  if (!row) {
    row = document.createElement('div');
    row.id = 'pjJournalExtrasRow';
    row.className = 'pj-journal-extras-row';
    filterBarHost.insertAdjacentElement('afterend', row);
  }
  const normalizedColsCheck = normalizeJournalColumns(input.columns);
  const sig = JSON.stringify({ views: input.views, cols: normalizedColsCheck, demo: input.isDemoMode });
  if (row.dataset.pjSig === sig && row.childElementCount > 0) {
    return;
  }
  row.dataset.pjSig = sig;
  const prevDraftName = (document.getElementById('pjSaveViewNameInput') as HTMLInputElement | null)?.value || '';
  const wasNameFocused = document.activeElement?.id === 'pjSaveViewNameInput';
  row.replaceChildren();

  // Saved Views
  const viewsGroup = document.createElement('div');
  viewsGroup.className = 'pj-journal-views-group';

  const vLabel = document.createElement('span');
  vLabel.className = 'pj-journal-extras-label';
  vLabel.textContent = 'Kayıtlı Görünümler:';
  viewsGroup.appendChild(vLabel);

  if (input.views.length === 0) {
    const none = document.createElement('span');
    none.className = 'pj-journal-extras-muted';
    none.textContent = 'Henüz yok';
    viewsGroup.appendChild(none);
  } else {
    for (const v of input.views) {
      const pill = document.createElement('span');
      pill.className = 'pj-saved-view-pill';
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'pj-saved-view-apply';
      applyBtn.textContent = v.name;
      applyBtn.addEventListener('click', () => input.onApplyView(v));
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pj-saved-view-del';
      delBtn.title = 'Görünümü Sil';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => input.onDeleteView(v.id));
      pill.append(applyBtn, delBtn);
      viewsGroup.appendChild(pill);
    }
  }

  const saveForm = document.createElement('span');
  saveForm.className = 'pj-save-view-inline';
  const nameInp = document.createElement('input');
  nameInp.type = 'text';
  nameInp.id = 'pjSaveViewNameInput';
  nameInp.className = 'input-glass';
  nameInp.placeholder = 'Görünüm adı...';
  nameInp.value = prevDraftName;
  nameInp.style.cssText = 'width:130px;padding:4px 8px;font-size:0.75rem;min-height:28px;';
  if (wasNameFocused) setTimeout(() => nameInp.focus(), 0);
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.id = 'pjSaveViewBtn';
  saveBtn.className = 'global-filter-reset-btn';
  saveBtn.style.cssText = 'padding:4px 9px;font-size:0.74rem;';
  saveBtn.textContent = '+ Görünümü Kaydet';
  saveBtn.addEventListener('click', () => {
    const nm = nameInp.value.trim();
    if (!nm) {
      nameInp.focus();
      return;
    }
    nameInp.value = '';
    input.onSaveCurrentView(nm);
  });
  saveForm.append(nameInp, saveBtn);
  viewsGroup.appendChild(saveForm);

  // Column selector
  const colWrap = document.createElement('div');
  colWrap.className = 'pj-col-picker-wrap';
  const colBtn = document.createElement('button');
  colBtn.type = 'button';
  colBtn.id = 'pjJournalColsBtn';
  colBtn.className = 'global-filter-reset-btn';
  colBtn.style.cssText = 'padding:4px 10px;font-size:0.74rem;';
  colBtn.textContent = 'Kolonlar ▾';

  const colPop = document.createElement('div');
  colPop.id = 'pjJournalColsPopover';
  colPop.className = 'glass-surface pj-col-picker-popover';
  colPop.hidden = true;

  const normalizedCols = normalizeJournalColumns(input.columns);
  for (const col of JOURNAL_OPTIONAL_COLUMNS) {
    const lbl = document.createElement('label');
    lbl.className = 'pj-col-picker-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = normalizedCols[col.id];
    cb.addEventListener('change', () => {
      input.onUpdateColumns({ ...normalizedCols, [col.id]: cb.checked });
    });
    const sp = document.createElement('span');
    sp.textContent = col.label;
    lbl.append(cb, sp);
    colPop.appendChild(lbl);
  }

  colBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    colPop.hidden = !colPop.hidden;
  });

  colWrap.append(colBtn, colPop);
  row.append(viewsGroup, colWrap);
}
