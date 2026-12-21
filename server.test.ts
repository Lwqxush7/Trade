import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePair,
  normalizeTimeframe,
  normalizeDirection,
  normalizeResult,
  normalizeSession,
  normalizeDate,
  normalizeTime,
  toFiniteNumber,
  sanitizeTradeNotes,
  normalizeUncertainFields,
  reconcileExtractedExitPrice,
  parseGeminiErrorInfo,
  isTransientGeminiError,
  formatFriendlyGeminiError,
  formatFriendlyAiError,
  formatFriendlyCoachError,
  runWithModelFallback,
  MODEL_ATTEMPTS,
  COACH_MODEL_ATTEMPTS,
  COACH_SERVER_BUDGET_MS,
  applyHtmlNoCacheHeaders,
  computeServedAppVersion,
  SlidingWindowRateLimiter,
  extractClientIp,
  buildTradeImageAnalysisParts,
  sanitizeCoachPayload,
  sanitizeDayContext,
  sanitizeWeekContext,
  sanitizeTradeContext,
  getCoachSystemInstruction,
  COACH_MODE_MAX_TOKENS,
  VALID_COACH_MODES,
} from './server.ts';

test('normalizePair strips exchange prefixes, slashes, and futures suffix', () => {
  assert.equal(normalizePair('NASDAQ:NAS100'), 'NAS100');
  assert.equal(normalizePair('OANDA:XAUUSD.P'), 'XAUUSD');
  assert.equal(normalizePair('EUR/USD'), 'EURUSD');
  assert.equal(normalizePair(' eurusd '), 'EURUSD');
  assert.equal(normalizePair(''), null);
});

test('normalizeTimeframe maps TradingView intervals and aliases', () => {
  assert.equal(normalizeTimeframe('1m'), 'M1');
  assert.equal(normalizeTimeframe('1'), 'M1');
  assert.equal(normalizeTimeframe('15dk'), 'M15');
  assert.equal(normalizeTimeframe('60'), 'H1');
  assert.equal(normalizeTimeframe('4h'), 'H4');
  assert.equal(normalizeTimeframe('M1'), 'M1');
});

test('normalizeTime and normalizeDate extract bottom axis values cleanly', () => {
  assert.equal(normalizeTime('16:54'), '16:54');
  assert.equal(normalizeTime('9:05 UTC'), '09:05');
  assert.equal(normalizeTime('4:54 PM'), '16:54');
  assert.equal(normalizeTime('12:10 AM'), '00:10');
  assert.equal(normalizeTime('25:99'), null);
  assert.equal(normalizeDate('2026-11-11'), '2026-11-11');
  assert.equal(normalizeDate('2026-11-11T16:54'), '2026-11-11');
  assert.equal(normalizeDate('11.11.2026 16:54'), '2026-11-11');
  assert.equal(normalizeDate('2026-9-4'), '2026-09-04');
  assert.equal(normalizeDate('11-11'), null);
});

test('normalizeSession infers session from clock when explicit session is absent', () => {
  assert.equal(normalizeSession(null, '04:30'), 'Asia');
  assert.equal(normalizeSession(null, '10:15'), 'London');
  assert.equal(normalizeSession(null, '14:45'), 'Overlap');
  assert.equal(normalizeSession(null, '18:20'), 'New York');
  assert.equal(normalizeSession('London Open', '18:20'), 'London');
});

test('normalizeDirection, normalizeResult, and toFiniteNumber handle standard and comma-decimal values', () => {
  assert.equal(normalizeDirection('sell'), 'Short');
  assert.equal(normalizeDirection('Long'), 'Long');
  assert.equal(normalizeResult('tp'), 'Win');
  assert.equal(normalizeResult('Loss'), 'Loss');
  assert.equal(toFiniteNumber('$+1,240.50'), 1240.5);
  assert.equal(toFiniteNumber('$450.25'), 450.25);
  assert.equal(toFiniteNumber('3936,80'), 3936.8);
  assert.equal(toFiniteNumber('1.240,50'), 1240.5);
  assert.equal(toFiniteNumber('-150'), -150);
});

test('sanitizeTradeNotes removes "kullanıcı" mentions and background metadata recap', () => {
  const input =
    'Kullanıcı, NAS100 paritesinde M1 zaman diliminde 1:2.32 risk-kazanç oranına sahip bir Short pozisyon kurmuş. Likidite alımı sonrası FVG bölgesinden tepkiyle işleme girildi.';
  const cleaned = sanitizeTradeNotes(input);
  assert.equal(/kullanıcı/i.test(cleaned), false);
  assert.equal(/paritesinde/i.test(cleaned), false);
  assert.equal(/risk[- ]?kazanç/i.test(cleaned), false);
  assert.equal(cleaned, 'Likidite alımı sonrası FVG bölgesinden tepkiyle işleme girildi.');
});

test('sanitizeTradeNotes keeps clean technical notes intact', () => {
  const clean = 'Üst likidite süpürülüp market yapısı aşağı kırıldıktan sonra FVG içinde Short giriş yapıldı. Son swing tepesi üzeri stop belirlendi.';
  assert.equal(sanitizeTradeNotes(clean), clean);
});

test('normalizeUncertainFields maps date/time/riskPct aliases and filters invalid keys', () => {
  assert.deepEqual(
    normalizeUncertainFields(['date', 'time', 'riskPct', 'entry', 'unknownField', 'PAIR']),
    ['datetime', 'risk', 'entry', 'pair']
  );
  assert.deepEqual(normalizeUncertainFields(null), []);
});

test('parseGeminiErrorInfo and formatFriendlyGeminiError extract nested 503 JSON cleanly', () => {
  const raw503 = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
  );
  const parsed = parseGeminiErrorInfo(raw503);
  assert.equal(parsed.status, 503);
  assert.equal(parsed.statusText, 'UNAVAILABLE');
  assert.equal(isTransientGeminiError(raw503), true);

  const friendly = formatFriendlyGeminiError(raw503);
  assert.equal(friendly.status, 503);
  assert.equal(friendly.error.includes('Tekrar Dene'), true);
  assert.equal(friendly.error.startsWith('{'), false);

  const coach503 = formatFriendlyAiError(raw503, 'coach');
  assert.equal(coach503.status, 503);
  assert.equal(coach503.error.includes('Tekrar Dene'), false);

  const coach413 = formatFriendlyAiError(Object.assign(new Error('too big'), { status: 413 }), 'coach');
  assert.equal(coach413.status, 413);
  assert.ok(coach413.error.includes('200 KB'));

  const coach429 = formatFriendlyAiError(Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }), 'coach');
  assert.equal(coach429.status, 429);
  assert.ok(coach429.error.includes('koçluk isteği'));

  const coach401 = formatFriendlyAiError(Object.assign(new Error('PERMISSION_DENIED'), { status: 401 }), 'coach');
  assert.equal(coach401.status, 401);
  assert.ok(coach401.error.includes('Secrets'));
});

test('MODEL_ATTEMPTS preserves 4-model priority chain with short timeouts', () => {
  assert.deepEqual(
    MODEL_ATTEMPTS.map((m) => m.model),
    ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
  );
  assert.equal((MODEL_ATTEMPTS[0].timeoutMs ?? 0) <= 10_000, true);
});

test('COACH_MODEL_ATTEMPTS and formatFriendlyCoachError enforce 55s budget and never expose image-only copy', () => {
  assert.equal(COACH_SERVER_BUDGET_MS, 55_000);
  assert.deepEqual(
    COACH_MODEL_ATTEMPTS.map((m) => m.model),
    ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
  );
  assert.equal(COACH_MODEL_ATTEMPTS[0].timeoutMs, 24_000);
  assert.equal(COACH_MODEL_ATTEMPTS[1].timeoutMs, 18_000);
  assert.equal(COACH_MODEL_ATTEMPTS[2].timeoutMs, 14_000);
  assert.equal(COACH_MODEL_ATTEMPTS[3].timeoutMs, undefined);

  const cases = [
    formatFriendlyCoachError(Object.assign(new Error('TIMEOUT'), { status: 504 })),
    formatFriendlyCoachError(Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }), 18),
    formatFriendlyCoachError(Object.assign(new Error('UNAVAILABLE'), { status: 503 })),
    formatFriendlyCoachError(Object.assign(new Error('PERMISSION_DENIED'), { status: 403 })),
    formatFriendlyCoachError(Object.assign(new Error('too big'), { status: 413 })),
    formatFriendlyCoachError(Object.assign(new Error('unexpected failure'), { status: 500 })),
  ];
  for (const res of cases) {
    assert.equal(/görsel|elle tamamla/i.test(res.error), false);
    assert.equal(res.error.startsWith('{'), false);
    assert.ok(res.error.length > 10);
  }
  assert.equal(cases[0].status, 504);
  assert.equal(cases[0].error, 'Koç yanıtı zamanında hazırlanamadı, lütfen tekrar deneyin.');
  assert.equal(cases[1].status, 429);
  assert.ok(cases[1].error.includes('18 saniye'));
});

test('runWithModelFallback retries transient 503 errors and falls back to 3.8-flash then lite models', async () => {
  const calledModels: string[] = [];
  const noopSleep = async () => {};
  const err503 = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
  );

  const out = await runWithModelFallback(
    async (attempt) => {
      calledModels.push(attempt.model);
      if (calledModels.length < 3) {
        throw err503;
      }
      return { text: '{"pair":"NAS100"}' };
    },
    MODEL_ATTEMPTS,
    noopSleep
  );

  assert.deepEqual(calledModels, [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(out.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(out.attemptCount, 3);
});

test('runWithModelFallback stops immediately on non-transient 403 error', async () => {
  let calls = 0;
  const noopSleep = async () => {};
  const err403 = Object.assign(new Error('PERMISSION_DENIED: invalid key'), { status: 403 });

  await assert.rejects(
    () =>
      runWithModelFallback(
        async () => {
          calls++;
          throw err403;
        },
        MODEL_ATTEMPTS,
        noopSleep
      ),
    /PERMISSION_DENIED/
  );
  assert.equal(calls, 1);
});

test('runWithModelFallback retries same model without thinkingLevel on 400 thinking error before falling through', async () => {
  const trace: Array<{ model: string; thinkingLevel: unknown }> = [];
  const noopSleep = async () => {};

  const out = await runWithModelFallback(
    async (attempt) => {
      trace.push({ model: attempt.model, thinkingLevel: attempt.thinkingLevel });
      if (attempt.model === 'gemini-4-hydrogen') {
        throw Object.assign(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'), { status: 503 });
      }
      if (attempt.model === 'gemini-3.8-flash' && attempt.thinkingLevel !== null) {
        throw Object.assign(
          new Error('{"error":{"code":400,"message":"thinkingLevel is not supported","status":"INVALID_ARGUMENT"}}'),
          { status: 400 }
        );
      }
      return { text: '{"pair":"XAUUSD"}' };
    },
    MODEL_ATTEMPTS,
    noopSleep
  );

  assert.deepEqual(
    trace.map((t) => `${t.model}:${t.thinkingLevel ? 'think' : 'none'}`),
    ['gemini-4-hydrogen:think', 'gemini-3.8-flash:think', 'gemini-3.8-flash:none']
  );
  assert.equal(out.modelUsed, 'gemini-3.8-flash');
});

test('runWithModelFallback falls through 404 NOT_FOUND across models down to 3.1-flash-lite', async () => {
  const calledModels: string[] = [];
  const noopSleep = async () => {};

  const out = await runWithModelFallback(
    async (attempt) => {
      calledModels.push(attempt.model);
      if (attempt.model !== 'gemini-3.1-flash-lite') {
        throw Object.assign(new Error('{"error":{"code":404,"status":"NOT_FOUND"}}'), { status: 404 });
      }
      return { text: '{"pair":"XAUUSD"}' };
    },
    MODEL_ATTEMPTS,
    noopSleep
  );

  assert.deepEqual(calledModels, [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ]);
  assert.equal(out.modelUsed, 'gemini-3.1-flash-lite');
});

test('runWithModelFallback throws last transient error once all attempts exhaust', async () => {
  let calls = 0;
  const noopSleep = async () => {};
  const err503 = new Error('{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}');

  await assert.rejects(
    () =>
      runWithModelFallback(
        async () => {
          calls++;
          throw err503;
        },
        MODEL_ATTEMPTS,
        noopSleep
      ),
    /high demand/
  );
  assert.equal(calls, MODEL_ATTEMPTS.length);
});

test('runWithModelFallback times out stalled primary model and succeeds on fallback', async () => {
  const calledModels: string[] = [];
  const noopSleep = async () => {};
  const fastAttempts = [
    { model: 'gemini-4-hydrogen', thinkingLevel: null, delayMs: 0, timeoutMs: 40 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: null, delayMs: 0, timeoutMs: 500 },
  ];

  const out = await runWithModelFallback(
    async (attempt, signal) => {
      calledModels.push(attempt.model);
      if (attempt.model === 'gemini-4-hydrogen') {
        await new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      }
      return { text: '{"pair":"XAUUSD"}' };
    },
    fastAttempts,
    noopSleep,
    { totalBudgetMs: 3000 }
  );

  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
  assert.equal(out.modelUsed, 'gemini-3.1-flash-lite');
});

test('reconcileExtractedExitPrice snaps trailing candle price beyond TP to TP level for Short and Long', () => {
  // Short screenshot case: Sell Giriş 3936.80, SL 3956.54, TP 3897.32, live trailing badge 3890.12
  const shortSnapped = reconcileExtractedExitPrice({
    direction: 'Short',
    entry: 3936.8,
    exit: 3890.12,
    sl: 3956.54,
    tp: 3897.32,
    result: 'Win',
  });
  assert.equal(shortSnapped.exit, 3897.32);
  assert.equal(shortSnapped.result, 'Win');

  // Long crossed above TP
  const longSnapped = reconcileExtractedExitPrice({
    direction: 'Long',
    entry: 2500.0,
    exit: 2545.5,
    sl: 2490.0,
    tp: 2530.0,
    result: null,
  });
  assert.equal(longSnapped.exit, 2530.0);
  assert.equal(longSnapped.result, 'Win');
});

test('reconcileExtractedExitPrice snaps crossed SL to SL and preserves manual exit between entry and TP', () => {
  const slSnapped = reconcileExtractedExitPrice({
    direction: 'Short',
    entry: 3936.8,
    exit: 3960.0,
    sl: 3956.54,
    tp: 3897.32,
    result: 'Loss',
  });
  assert.equal(slSnapped.exit, 3956.54);
  assert.equal(slSnapped.result, 'Loss');

  // Partial profit closed before reaching TP must stay as-is
  const manualEarly = reconcileExtractedExitPrice({
    direction: 'Short',
    entry: 3936.8,
    exit: 3915.0,
    sl: 3956.54,
    tp: 3897.32,
    result: 'Win',
  });
  assert.equal(manualEarly.exit, 3915.0);
  assert.equal(manualEarly.result, 'Win');
});

test('reconcileExtractedExitPrice overrides hallucinated SL/Loss when lastPrice reached TP (NAS100 Short & Long)', () => {
  const nas100Fixed = reconcileExtractedExitPrice({
    direction: 'Short',
    entry: 26432.0,
    exit: 26527.45,
    sl: 26527.45,
    tp: 26050.2,
    lastPrice: 26049.5,
    result: 'Loss',
  });
  assert.equal(nas100Fixed.exit, 26050.2);
  assert.equal(nas100Fixed.result, 'Win');

  const longFixed = reconcileExtractedExitPrice({
    direction: 'Long',
    entry: 2500.0,
    exit: 2490.0,
    sl: 2490.0,
    tp: 2530.0,
    lastPrice: 2531.2,
    result: 'Loss',
  });
  assert.equal(longFixed.exit, 2530.0);
  assert.equal(longFixed.result, 'Win');
});

test('runWithModelFallback grants final attempt full remaining budget and records attemptDiagnostics on failure', async () => {
  const noopSleep = async () => {};
  const attempts = [
    { model: 'gemini-4-hydrogen', thinkingLevel: null, delayMs: 0, timeoutMs: 25 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: null, delayMs: 0, timeoutMs: 25 },
  ];

  // Final attempt takes 70ms (> its 25ms timeoutMs hint) and succeeds within 1500ms totalBudgetMs
  const okOut = await runWithModelFallback(
    async (attempt) => {
      if (attempt.model === 'gemini-4-hydrogen') {
        throw Object.assign(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'), { status: 503 });
      }
      await new Promise((r) => setTimeout(r, 70));
      return { text: '{"pair":"NAS100"}' };
    },
    attempts,
    noopSleep,
    { totalBudgetMs: 1500 }
  );
  assert.equal(okOut.modelUsed, 'gemini-3.1-flash-lite');

  // When all attempts fail, attemptDiagnostics captures each model status cleanly
  let caught: unknown = null;
  try {
    await runWithModelFallback(
      async () => {
        throw Object.assign(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'), { status: 503 });
      },
      attempts,
      noopSleep,
      { totalBudgetMs: 1500 }
    );
  } catch (e) {
    caught = e;
  }
  const diags = (caught as { attemptDiagnostics?: Array<{ model: string; status: number }> })?.attemptDiagnostics;
  assert.equal(Array.isArray(diags), true);
  assert.deepEqual(
    diags?.map((d) => `${d.model}:${d.status}`),
    ['gemini-4-hydrogen:503', 'gemini-3.1-flash-lite:503']
  );
});

test('index.html remote endpoint resolver and HTTP response classifier handle github.io static hosting correctly', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const startIdx = html.indexOf('const STORAGE_KEY_REMOTE_API_BASE =');
  const endIdx = html.indexOf('async function analyzeTradeImageAndPopulate(');
  assert.equal(startIdx > 0 && endIdx > startIdx, true);

  const snippet = html.slice(startIdx, endIdx);
  const windowStub = { location: { hostname: 'lwqxush7.github.io', protocol: 'https:', origin: 'https://lwqxush7.github.io', search: '' } };
  const localStorageStub = { getItem: () => '', setItem: () => {} };
  const factory = new Function(
    'window',
    'localStorage',
    `${snippet}; return { DEFAULT_REMOTE_API_ORIGIN, normalizeApiOrigin, isAiStudioProxyHost, isStaticHostingEnvironment, isKnownStaticOnlyHost, resolveAnalyzeTradeImageEndpoints, classifyAnalyzeHttpResponse };`
  );
  const helpers = factory(windowStub, localStorageStub);

  assert.equal(helpers.DEFAULT_REMOTE_API_ORIGIN, '');
  assert.equal(helpers.normalizeApiOrigin('localhost:3000'), 'http://localhost:3000');
  assert.equal(helpers.normalizeApiOrigin('my-service.a.run.app/api'), 'https://my-service.a.run.app');
  assert.equal(helpers.isAiStudioProxyHost('https://ais-pre-dk4d62bdrcjnotll6grql7-883475312505.europe-west2.run.app'), true);
  assert.equal(helpers.isAiStudioProxyHost('https://ais-dev-dk4d62bdrcjnotll6grql7-883475312505.europe-west2.run.app'), true);
  assert.equal(helpers.isAiStudioProxyHost('https://prop-journal-xyz.a.run.app'), false);
  assert.equal(helpers.isStaticHostingEnvironment({ hostname: 'lwqxush7.github.io', protocol: 'https:' }), true);
  assert.equal(helpers.isKnownStaticOnlyHost({ hostname: 'lwqxush7.github.io', protocol: 'https:' }), true);
  assert.equal(helpers.isStaticHostingEnvironment({ hostname: 'localhost', protocol: 'http:' }), false);

  // On GitHub Pages without custom storedOrigin, no broken CORS call is fired automatically
  assert.deepEqual(
    helpers.resolveAnalyzeTradeImageEndpoints({
      location: { hostname: 'lwqxush7.github.io', protocol: 'https:', origin: 'https://lwqxush7.github.io' },
      storedOrigin: '',
    }),
    []
  );

  // Once a custom backend (e.g. Cloud Run Deploy or localhost:3000) is connected, GitHub Pages calls it cleanly
  assert.deepEqual(
    helpers.resolveAnalyzeTradeImageEndpoints({
      location: { hostname: 'lwqxush7.github.io', protocol: 'https:', origin: 'https://lwqxush7.github.io' },
      storedOrigin: 'my-api.example.com/',
    }),
    ['https://my-api.example.com/api/analyze-trade-image']
  );

  // Non-static host (e.g. localhost or AI Studio Run app) queries only local relative /api/analyze-trade-image unless custom storedOrigin is set
  assert.deepEqual(
    helpers.resolveAnalyzeTradeImageEndpoints({
      location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost:3000' },
      storedOrigin: '',
    }),
    ['/api/analyze-trade-image']
  );

  // Response classifier distinguishes HTML 200/404 fallback vs real JSON API errors vs valid extracted data
  assert.equal(helpers.classifyAnalyzeHttpResponse(200, 'text/html; charset=utf-8', {}).kind, 'non_json_endpoint');
  assert.equal(helpers.classifyAnalyzeHttpResponse(404, 'text/html', {}).kind, 'non_json_endpoint');
  assert.equal(helpers.classifyAnalyzeHttpResponse(503, 'application/json', { error: 'Yoğun' }).kind, 'api_json_error');
  assert.equal(helpers.classifyAnalyzeHttpResponse(200, 'application/json', { extracted: { pair: 'NAS100' } }).kind, 'success');
});

test('applyHtmlNoCacheHeaders sets strict no-store cache headers for index.html and version endpoint', () => {
  const headers: Record<string, string> = {};
  const mockRes: { setHeader(name: string, value: string): unknown } = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
      return mockRes;
    },
  };
  applyHtmlNoCacheHeaders(mockRes as unknown as Parameters<typeof applyHtmlNoCacheHeaders>[0]);
  assert.equal(headers['cache-control'], 'no-store, no-cache, must-revalidate, proxy-revalidate');
  assert.equal(headers['pragma'], 'no-cache');
  assert.equal(headers['expires'], '0');
});

test('computeServedAppVersion returns deterministic 12-char hex hash that updates when HTML changes', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpFile = path.join(os.tmpdir(), `pj-ver-test-${Date.now()}.html`);
  try {
    fs.writeFileSync(tmpFile, '<html><body>v1</body></html>', 'utf8');
    const v1 = computeServedAppVersion(tmpFile);
    const v1Again = computeServedAppVersion(tmpFile);
    assert.match(v1, /^[a-f0-9]{12}$/);
    assert.equal(v1, v1Again);

    fs.writeFileSync(tmpFile, '<html><body>v2</body></html>', 'utf8');
    const v2 = computeServedAppVersion(tmpFile);
    assert.match(v2, /^[a-f0-9]{12}$/);
    assert.notEqual(v2, v1);

    assert.equal(computeServedAppVersion(path.join(os.tmpdir(), 'does-not-exist-pj.html')), 'dev');
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('SlidingWindowRateLimiter enforces per-IP limits and expires old hits across window', () => {
  const limiter = new SlidingWindowRateLimiter(3, 1000);
  assert.equal(limiter.check('1.2.3.4', 100).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 200).allowed, true);
  const third = limiter.check('1.2.3.4', 300);
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.check('1.2.3.4', 400);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Separate IP stays unaffected
  assert.equal(limiter.check('5.6.7.8', 400).allowed, true);

  // After window elapses beyond oldest timestamp (100 + 1000 = 1100), requests succeed again
  const recovered = limiter.check('1.2.3.4', 1150);
  assert.equal(recovered.allowed, true);

  assert.equal(
    extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' } } as any),
    '203.0.113.5'
  );
  assert.equal(extractClientIp({ ip: '127.0.0.1', headers: {} } as any), '127.0.0.1');
});

test('buildTradeImageAnalysisParts handles single-image and dual-image HTF+LTF payloads', () => {
  const dummyB64 = 'A'.repeat(48);
  const dummySecondary = `data:image/jpeg;base64,${'B'.repeat(48)}`;

  const single = buildTradeImageAnalysisParts({
    primaryBase64: `data:image/png;base64,${dummyB64}`,
    primaryMime: 'image/png',
  });
  assert.equal(single.length, 2);
  assert.deepEqual(single[0], { inlineData: { mimeType: 'image/png', data: dummyB64 } });
  assert.equal('text' in single[1] && single[1].text.includes('parite·timeframe'), true);

  const dual = buildTradeImageAnalysisParts({
    primaryBase64: dummyB64,
    primaryMime: 'image/webp',
    secondaryBase64: dummySecondary,
    secondaryMime: 'image/jpeg',
  });
  assert.equal(dual.length, 3);
  assert.deepEqual(dual[0], { inlineData: { mimeType: 'image/webp', data: dummyB64 } });
  assert.deepEqual(dual[1], { inlineData: { mimeType: 'image/jpeg', data: 'B'.repeat(48) } });
  assert.equal('text' in dual[2] && dual[2].text.includes('HTF'), true);
});

test('sanitizeCoachPayload validates mode, rejects unknown modes, and defaults questions for structured insight modes', () => {
  const unknownMode = sanitizeCoachPayload({
    consent: true,
    mode: 'predict_prices',
    question: 'Ne olur?',
    summary: {},
    recentTrades: [],
  });
  assert.equal(unknownMode.ok, false);
  if (!unknownMode.ok) {
    assert.ok(unknownMode.error.includes('Geçersiz analiz modu'));
  }

  // chat still requires explicit question
  const emptyChat = sanitizeCoachPayload({ consent: true, mode: 'chat', question: '   ', summary: {}, recentTrades: [] });
  assert.equal(emptyChat.ok, false);

  // insight modes allow empty question (server supplies default Turkish prompt)
  for (const mode of ['plan', 'review', 'weekly', 'trade'] as const) {
    const res = sanitizeCoachPayload({
      consent: true,
      mode,
      question: '',
      summary: { totalTrades: 3 },
      recentTrades: [],
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.mode, mode);
      assert.ok(res.data.question.length > 10);
    }
  }

  assert.deepEqual(VALID_COACH_MODES, ['chat', 'plan', 'review', 'weekly', 'trade']);
  assert.equal(COACH_MODE_MAX_TOKENS.plan, 600);
  assert.equal(COACH_MODE_MAX_TOKENS.review, 700);
  assert.equal(COACH_MODE_MAX_TOKENS.weekly, 900);
  assert.equal(COACH_MODE_MAX_TOKENS.trade, 500);
});

test('sanitizeDayContext, sanitizeWeekContext, and sanitizeTradeContext enforce strict limits and drop images/unknown keys', () => {
  const manyTrades = Array.from({ length: 28 }, (_, i) => ({
    pair: 'XAUUSD',
    direction: 'Long',
    result: 'Win',
    pnl: 100 + i,
    notes: 'x'.repeat(250),
    imageBase64: 'SHOULD_NOT_PASS',
  }));
  const day = sanitizeDayContext({
    dateKey: '2026-12-09',
    plan: { bias: 'Bullish', keyLevels: 'PDH 2750', notes: 'n'.repeat(500), rogue: 'drop' },
    trades: manyTrades,
    rogueDayField: 123,
  });
  assert.ok(day);
  assert.equal(day.trades.length, 20);
  assert.equal(day.plan?.notes.length, 400);
  assert.equal('rogueDayField' in (day as any), false);
  assert.equal('imageBase64' in (day.trades[0] as any), false);

  const week = sanitizeWeekContext({
    weekStartKey: '2026-12-07',
    weekEndKey: '2026-12-13',
    weekRangeLabel: '07 Ara – 13 Ara',
    currency: '$',
    current: { closedCount: 5, wins: 3, losses: 2, breakevens: 0, netPnl: 650, avgR: 1.1 },
    previous: { closedCount: 4, wins: 2, losses: 2, breakevens: 0, netPnl: 210, avgR: 0.4 },
    extraWeekStuff: 'ignored',
  });
  assert.ok(week);
  assert.equal(week.current.netPnl, 650);
  assert.equal(week.previous?.netPnl, 210);
  assert.equal('extraWeekStuff' in (week as any), false);

  const trade = sanitizeTradeContext({
    pair: 'NAS100',
    direction: 'Short',
    result: 'Win',
    pnl: 420.5,
    notes: 'a'.repeat(480),
    psychology: 'b'.repeat(480),
    images: [{ dataUrl: 'data:image/png;base64,ABC' }],
    secretToken: 'drop-me',
  });
  assert.ok(trade);
  assert.equal(trade.notes.length, 400);
  assert.equal(trade.psychology.length, 400);
  assert.equal('images' in (trade as any), false);
  assert.equal('secretToken' in (trade as any), false);
});

test('getCoachSystemInstruction provides distinct Turkish instructions per mode without investment advice', () => {
  for (const mode of VALID_COACH_MODES) {
    const prompt = getCoachSystemInstruction(mode);
    assert.ok(prompt.includes('uydurma'));
    assert.ok(prompt.includes('yatırım tavsiyesi') || prompt.includes('Yatırım tavsiyesi'));
  }
  assert.ok(getCoachSystemInstruction('plan').includes('gunBaglami'));
  assert.ok(getCoachSystemInstruction('review').includes('gunBaglami'));
  assert.ok(getCoachSystemInstruction('weekly').includes('haftaBaglami'));
  assert.ok(getCoachSystemInstruction('trade').includes('islemBaglami'));
});

test('server.ts enforces 200 KB coach payload limit and no "Görsel" word in coach error formatter', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('./server.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('200 * 1024'));
  const coachErrStart = src.indexOf('export function formatFriendlyCoachError');
  const coachErrEnd = src.indexOf('export function formatFriendlyGeminiError');
  assert.ok(coachErrStart > 0 && coachErrEnd > coachErrStart);
  const coachErrBlock = src.slice(coachErrStart, coachErrEnd);
  assert.equal(/görsel/i.test(coachErrBlock), false);
});


