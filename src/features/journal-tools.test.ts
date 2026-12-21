import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTradeDuration,
  getNeighborTradeIds,
  normalizeJournalColumns,
  normalizeSavedJournalViews,
  suggestRuleBasedTags,
} from './journal-tools.ts';

test('formatTradeDuration formats minutes cleanly in Turkish', () => {
  assert.equal(formatTradeDuration(null), '—');
  assert.equal(formatTradeDuration(25), '25 dk');
  assert.equal(formatTradeDuration(95), '1 sa 35 dk');
  assert.equal(formatTradeDuration(120), '2 sa');
});

test('getNeighborTradeIds resolves previous and next IDs cleanly', () => {
  const ids = ['t1', 't2', 't3'];
  assert.deepEqual(getNeighborTradeIds(ids, 't1'), { prevId: null, nextId: 't2', index: 0, total: 3 });
  assert.deepEqual(getNeighborTradeIds(ids, 't2'), { prevId: 't1', nextId: 't3', index: 1, total: 3 });
  assert.deepEqual(getNeighborTradeIds(ids, 't3'), { prevId: 't2', nextId: null, index: 2, total: 3 });
});

test('normalizeJournalColumns and normalizeSavedJournalViews preserve safe defaults', () => {
  const cols = normalizeJournalColumns({ strategy: false, tags: true });
  assert.equal(cols.strategy, false);
  assert.equal(cols.tags, true);
  assert.equal(cols.timeframe, true);

  const views = normalizeSavedJournalViews([
    { id: 'v1', name: 'Londra Winler', search: 'EURUSD', direction: 'Long', result: 'Win', accountId: 'ALL', strategy: 'ALL' },
    { id: '', name: 'Bad' },
  ]);
  assert.equal(views.length, 1);
  assert.equal(views[0].name, 'Londra Winler');
});

test('suggestRuleBasedTags recommends session, low RR, and missing daily plan without duplicates', () => {
  const tags = suggestRuleBasedTags({
    datetime: '2026-12-09T10:15',
    entryPrice: 100,
    stopLoss: 90,
    takeProfit: 106,
    hasDailyPlanForDate: false,
    existingTags: ['Londra Seansı'],
  });
  assert.ok(!tags.includes('Londra Seansı'));
  assert.ok(tags.includes('Düşük R:R (<1R)'));
  assert.ok(tags.includes('Plansız Gün'));
});
