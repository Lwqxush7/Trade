import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INSIGHT_SESSION_PREFIX,
  computeInsightDataHash,
  buildInsightCacheKey,
  buildDayContextPayload,
  buildTradeContextPayload,
  requestInsight,
  clearAllInsightCache,
  type StorageLike,
} from './ai-insights.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

test('computeInsightDataHash & buildInsightCacheKey produce deterministic keys sensitive to payload changes', () => {
  const h1 = computeInsightDataHash({ a: 1, b: 'XAUUSD' });
  const h2 = computeInsightDataHash({ b: 'XAUUSD', a: 1 });
  const h3 = computeInsightDataHash({ a: 2, b: 'XAUUSD' });
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  const key = buildInsightCacheKey('weekly', '2026-12-07', h1);
  assert.ok(key.startsWith(`${INSIGHT_SESSION_PREFIX}weekly_2026-12-07_`));
  assert.equal(key.endsWith(h1), true);
});

test('requestInsight blocks network calls when consent (getCoachEnabled) is false', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = 0;
  globalThis.fetch = (async () => {
    fetchCalled += 1;
    throw new Error('Must not fetch without consent');
  }) as typeof fetch;

  try {
    const mem = createMemoryStorage();
    const out = await requestInsight({
      mode: 'plan',
      scopeKey: '2026-12-09',
      context: { dateKey: '2026-12-09' },
      getCoachEnabled: () => false,
      storage: mem,
    });
    assert.equal(out.ok, false);
    if (!out.ok) {
      assert.equal(out.consentRequired, true);
    }
    assert.equal(fetchCalled, 0);
    assert.equal(mem.store.size, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('requestInsight caches successful results in sessionStorage and supports forceRefresh + clearAllInsightCache', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({
        advice: `### Özet\n- Yanıt #${fetchCount}`,
        modelUsed: 'gemini-test',
        elapsedMs: 120,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }) as typeof fetch;

  try {
    const mem = createMemoryStorage();
    mem.setItem('unrelated_session_key', 'keep-me');

    const first = await requestInsight({
      mode: 'weekly',
      scopeKey: '2026-12-07',
      context: { netPnl: 500, closedCount: 4 },
      getCoachEnabled: () => true,
      storage: mem,
    });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.fromCache, false);
      assert.ok(first.text.includes('Yanıt #1'));
    }
    assert.equal(fetchCount, 1);

    // Second call with identical data reads from cache (no fetch)
    const second = await requestInsight({
      mode: 'weekly',
      scopeKey: '2026-12-07',
      context: { netPnl: 500, closedCount: 4 },
      getCoachEnabled: () => true,
      storage: mem,
    });
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.equal(second.fromCache, true);
      assert.ok(second.text.includes('Yanıt #1'));
    }
    assert.equal(fetchCount, 1);

    // forceRefresh triggers new fetch and updates cache
    const refreshed = await requestInsight({
      mode: 'weekly',
      scopeKey: '2026-12-07',
      context: { netPnl: 500, closedCount: 4 },
      getCoachEnabled: () => true,
      forceRefresh: true,
      storage: mem,
    });
    assert.equal(refreshed.ok, true);
    if (refreshed.ok) {
      assert.equal(refreshed.fromCache, false);
      assert.ok(refreshed.text.includes('Yanıt #2'));
    }
    assert.equal(fetchCount, 2);

    // clearAllInsightCache removes only pj_ai_insight_v1_* keys
    clearAllInsightCache(mem);
    assert.equal(mem.getItem('unrelated_session_key'), 'keep-me');
    assert.equal(mem.store.size, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('buildDayContextPayload caps day trades at 20 and buildTradeContextPayload excludes images and caps notes at 400 chars', () => {
  const trades = Array.from({ length: 25 }, (_, i) => ({
    id: `t_${i}`,
    pair: 'EURUSD',
    direction: 'Long',
    result: 'Win',
    pnl: 100,
    datetime: '2026-12-09T10:00',
  }));
  const dayCtx = buildDayContextPayload({
    dateKey: '2026-12-09',
    plan: { bias: 'Bullish', keyLevels: '1.0850' },
    allTrades: trades,
  });
  assert.equal((dayCtx.trades as unknown[]).length, 20);

  const tradeCtx = buildTradeContextPayload({
    pair: 'XAUUSD',
    direction: 'Long',
    result: 'Win',
    pnl: 320,
    notes: 'n'.repeat(550),
    psychology: 'p'.repeat(550),
    images: [{ id: 'img1', dataUrl: 'data:image/png;base64,AAA' }],
    ruleChecklist: [
      { text: 'HTF teyidi', checked: true },
      { text: 'Haber öncesi bekle', checked: false },
    ],
  });
  assert.equal((tradeCtx.notes as string).length, 400);
  assert.equal((tradeCtx.psychology as string).length, 400);
  assert.equal('images' in tradeCtx, false);
  assert.deepEqual((tradeCtx.checklist as any).failedRules, ['Haber öncesi bekle']);
});
