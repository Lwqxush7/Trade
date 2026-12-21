export const VALID_APP_TABS = [
  'overview',
  'journal',
  'calendar',
  'analytics',
  'reports',
  'strategy',
  'gallery',
  'backtest',
  'chart',
  'settings',
] as const;

export type AppTabId = (typeof VALID_APP_TABS)[number];

export interface RouteState {
  mode: 'landing' | 'app';
  demo: boolean;
  tab: AppTabId;
  explicitLanding: boolean;
  shouldRewriteHash: boolean;
}

export interface RouteResolveContext {
  isStandalonePwa?: boolean;
  hasEnteredApp?: boolean;
  hasSignedInUser?: boolean;
}

const VALID_TAB_SET = new Set<string>(VALID_APP_TABS);

export function normalizeAppTab(raw: unknown): AppTabId {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_TAB_SET.has(s) ? (s as AppTabId) : 'overview';
}

export function resolveHashRoute(
  rawHash: string,
  ctx: RouteResolveContext = {}
): RouteState {
  const hash = String(rawHash || '').trim();

  if (hash === '#/demo' || hash.startsWith('#/demo/')) {
    const rest = hash.startsWith('#/demo/') ? hash.slice('#/demo/'.length).split(/[/?#]/)[0] : 'overview';
    return {
      mode: 'app',
      demo: true,
      tab: normalizeAppTab(rest),
      explicitLanding: false,
      shouldRewriteHash: false,
    };
  }

  if (hash === '#/app' || hash === '#/app/') {
    return {
      mode: 'app',
      demo: false,
      tab: 'overview',
      explicitLanding: false,
      shouldRewriteHash: hash === '#/app',
    };
  }

  if (hash.startsWith('#/app/')) {
    const seg = hash.slice('#/app/'.length).split(/[/?#]/)[0];
    return {
      mode: 'app',
      demo: false,
      tab: normalizeAppTab(seg),
      explicitLanding: false,
      shouldRewriteHash: false,
    };
  }

  if (hash === '#/' || hash.startsWith('#/?') || hash.startsWith('#/#')) {
    return {
      mode: 'landing',
      demo: false,
      tab: 'overview',
      explicitLanding: true,
      shouldRewriteHash: false,
    };
  }

  // Empty or unrecognized hash: check standalone PWA / returning user / logged-in hint
  if (ctx.isStandalonePwa || ctx.hasEnteredApp || ctx.hasSignedInUser) {
    return {
      mode: 'app',
      demo: false,
      tab: 'overview',
      explicitLanding: false,
      shouldRewriteHash: true,
    };
  }

  return {
    mode: 'landing',
    demo: false,
    tab: 'overview',
    explicitLanding: false,
    shouldRewriteHash: false,
  };
}

export function detectRuntimeContext(): RouteResolveContext {
  if (typeof window === 'undefined') return {};
  let isStandalonePwa = false;
  try {
    isStandalonePwa =
      Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      Boolean((window.navigator as { standalone?: boolean }).standalone === true);
  } catch {
    isStandalonePwa = false;
  }

  let hasEnteredApp = false;
  let hasSignedInUser = false;
  try {
    hasEnteredApp = window.localStorage.getItem('pj_entered_app') === '1';
    if (!hasEnteredApp) {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i) || '';
        if (k.startsWith('firebase:authUser:') && window.localStorage.getItem(k)) {
          hasSignedInUser = true;
          break;
        }
      }
    }
  } catch {
    hasEnteredApp = false;
  }

  const runtimeUser = Boolean((window as unknown as { __PJ_AUTH_USER__?: unknown }).__PJ_AUTH_USER__);
  return {
    isStandalonePwa,
    hasEnteredApp,
    hasSignedInUser: hasSignedInUser || runtimeUser,
  };
}

export function applyViewModeClasses(mode: 'landing' | 'app'): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const body = document.body;
  if (mode === 'landing') {
    html.classList.add('pj-mode-landing');
    html.classList.remove('pj-mode-app');
    if (body) {
      body.classList.add('is-landing');
      body.classList.remove('is-app');
    }
  } else {
    html.classList.add('pj-mode-app');
    html.classList.remove('pj-mode-landing');
    if (body) {
      body.classList.add('is-app');
      body.classList.remove('is-landing');
    }
  }
}

export function markAppEnteredFlag(): void {
  if (typeof window === 'undefined') return;
  if ((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__) return;
  try {
    window.localStorage.setItem('pj_entered_app', '1');
  } catch {
    // ignore storage quota errors
  }
}

export function navigateToAppTab(tab: AppTabId = 'overview'): void {
  if (typeof window === 'undefined') return;
  const safeTab = normalizeAppTab(tab);
  markAppEnteredFlag();
  const demo = Boolean((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__);
  const targetHash = demo ? `#/demo/${safeTab}` : `#/app/${safeTab}`;
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  } else {
    applyRouteFromLocation();
  }
}

export function navigateToLanding(): void {
  if (typeof window === 'undefined') return;
  if (window.location.hash !== '#/') {
    window.location.hash = '#/';
  } else {
    applyRouteFromLocation();
  }
}

export function navigateToDemo(tab?: AppTabId | string): void {
  if (typeof window === 'undefined') return;
  const targetHash = tab && tab !== 'overview' ? `#/demo/${normalizeAppTab(tab)}` : '#/demo';
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  } else {
    applyRouteFromLocation();
  }
}

let routerInitialized = false;
let suppressNextHashSwitch = false;
let loginRedirectPending = false;

let landingLoadPromise: Promise<void> | null = null;
function ensureLandingLoaded(): void {
  if (typeof window === 'undefined') return;
  if (!landingLoadPromise) {
    landingLoadPromise = import('./landing/landing.ts')
      .then((mod: { renderLandingPage?: () => void }) => {
        if (typeof mod?.renderLandingPage === 'function') {
          mod.renderLandingPage();
        }
      })
      .catch(() => {
        landingLoadPromise = null;
      });
  }
}

export function applyRouteFromLocation(): RouteState {
  const ctx = detectRuntimeContext();
  const route = resolveHashRoute(window.location.hash, ctx);

  if (route.shouldRewriteHash) {
    const nextHash = `#/app/${route.tab}`;
    if (window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, '', nextHash);
      } catch {
        suppressNextHashSwitch = true;
        window.location.hash = nextHash;
      }
    }
  }

  const demoCtrl = (window as unknown as {
    __pjDemo?: { enter: (tab?: string) => void; exit: (navigateLanding?: boolean) => void; isActive: () => boolean };
  }).__pjDemo;

  if (route.demo && demoCtrl && !demoCtrl.isActive()) {
    demoCtrl.enter(route.tab);
  } else if (!route.demo && demoCtrl && demoCtrl.isActive()) {
    demoCtrl.exit(false);
  }

  applyViewModeClasses(route.mode);

  if (route.mode === 'app') {
    if (!route.demo) markAppEnteredFlag();
    window.dispatchEvent(new CustomEvent('pj:route-app', { detail: route }));
    const switchTabFn = (window as unknown as { switchTab?: (tab: string) => void }).switchTab;
    if (typeof switchTabFn === 'function') {
      suppressNextHashSwitch = true;
      try {
        switchTabFn(route.tab);
      } finally {
        suppressNextHashSwitch = false;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else {
    ensureLandingLoaded();
    window.scrollTo({ top: 0, behavior: 'auto' });
    window.dispatchEvent(new CustomEvent('pj:route-landing'));
  }

  return route;
}

export function initAppRouter(): void {
  if (typeof window === 'undefined' || routerInitialized) return;
  routerInitialized = true;

  // Hook into window.switchTab so clicking sidebar / mobile nav updates the URL hash cleanly
  const wrapSwitchTab = () => {
    const w = window as unknown as {
      switchTab?: ((tab: string) => void) & { __pjWrapped?: boolean };
    };
    if (typeof w.switchTab === 'function' && !w.switchTab.__pjWrapped) {
      const orig = w.switchTab;
      const wrapped = function (tab: string) {
        orig(tab);
        if (!suppressNextHashSwitch) {
          const safeTab = normalizeAppTab(tab);
          const demo = Boolean((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__);
          const targetHash = demo ? `#/demo/${safeTab}` : `#/app/${safeTab}`;
          if (window.location.hash !== targetHash) {
            try {
              window.history.pushState(null, '', targetHash);
            } catch {
              window.location.hash = targetHash;
            }
          }
        }
      };
      (wrapped as { __pjWrapped?: boolean }).__pjWrapped = true;
      w.switchTab = wrapped;
    }
  };

  wrapSwitchTab();

  window.addEventListener('hashchange', () => {
    if (suppressNextHashSwitch) {
      suppressNextHashSwitch = false;
      return;
    }
    applyRouteFromLocation();
  });

  window.addEventListener('pj:login-request', () => {
    loginRedirectPending = true;
    const signInBtn = document.getElementById('googleSignInBtn') as HTMLButtonElement | null;
    if (signInBtn) {
      signInBtn.click();
    }
  });

  window.addEventListener('pj:auth-changed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ user: { displayName?: string; email?: string } | null }>).detail;
    (window as unknown as { __PJ_AUTH_USER__?: unknown }).__PJ_AUTH_USER__ = detail?.user || null;
    if (detail?.user) {
      markAppEnteredFlag();
      if (loginRedirectPending || document.documentElement.classList.contains('pj-mode-landing')) {
        loginRedirectPending = false;
        navigateToAppTab('overview');
      }
    } else {
      loginRedirectPending = false;
    }
  });

  const homeBtn = document.getElementById('sidebarHomeBtn');
  if (homeBtn) {
    homeBtn.addEventListener('click', () => {
      const sidebar = document.getElementById('appSidebar');
      const overlay = document.getElementById('sidebarMobileOverlay');
      sidebar?.classList.remove('mobile-open');
      overlay?.classList.remove('active');
      navigateToLanding();
    });
  }

  // Run initial route resolution on DOM ready / load and after async app bootstrap
  const runInitial = () => {
    wrapSwitchTab();
    applyRouteFromLocation();
  };

  window.addEventListener('pj:app-ready', runInitial);

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', runInitial);
  } else {
    runInitial();
  }
}

initAppRouter();
