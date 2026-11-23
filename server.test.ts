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
  runWithModelFallback,
  MODEL_ATTEMPTS,
} from './server.ts';

test('normalizePair strips exchange prefixes and futures suffix', () => {
  assert.equal(normalizePair('NASDAQ:NAS100'), 'NAS100');
  assert.equal(normalizePair('OANDA:XAUUSD.P'), 'XAUUSD');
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
});

test('MODEL_ATTEMPTS preserves 4-model priority chain with short timeouts', () => {
  assert.deepEqual(
    MODEL_ATTEMPTS.map((m) => m.model),
    ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
  );
  assert.equal((MODEL_ATTEMPTS[0].timeoutMs ?? 0) <= 10_000, true);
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
