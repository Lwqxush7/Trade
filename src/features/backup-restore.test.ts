import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeByIdList, validateBackupJsonText } from './backup-restore.ts';

test('validateBackupJsonText rejects invalid JSON or wrong schema without throwing', () => {
  const badJson = validateBackupJsonText('{not json');
  assert.equal(badJson.ok, false);

  const emptyObj = validateBackupJsonText('{}');
  assert.equal(emptyObj.ok, false);

  const badVer = validateBackupJsonText(JSON.stringify({ version: '9.0', trades: [] }));
  assert.equal(badVer.ok, false);
  if (!badVer.ok) {
    assert.match(badVer.error, /Desteklenmeyen/i);
  }

  const badTradesType = validateBackupJsonText(JSON.stringify({ version: '3.1', trades: 'oops' }));
  assert.equal(badTradesType.ok, false);
});

test('validateBackupJsonText parses valid 3.1 backup and returns accurate counts', () => {
  const sample = JSON.stringify({
    version: '3.1',
    exportedAt: '2026-12-09T10:00:00Z',
    trades: [{ id: 't1', pair: 'EURUSD' }, { id: 't2', pair: 'XAUUSD' }],
    strategies: [{ id: 's1', name: 'OB' }],
    dailyPlans: { '2026-12-09': { bias: 'Bullish' }, badKey: {} },
    settings: { currency: '$' },
  });
  const res = validateBackupJsonText(sample);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.summary.version, '3.1');
    assert.equal(res.summary.tradesCount, 2);
    assert.equal(res.summary.strategiesCount, 1);
    assert.equal(res.summary.dailyPlansCount, 1);
    assert.equal(res.summary.hasSettings, true);
  }
});

test('mergeByIdList supports merge and replace modes cleanly', () => {
  const existing = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }];
  const incoming = [{ id: 'b', v: 20 }, { id: 'c', v: 3 }];

  const merged = mergeByIdList(existing, incoming, 'merge');
  assert.deepEqual(merged, [
    { id: 'a', v: 1 },
    { id: 'b', v: 20 },
    { id: 'c', v: 3 },
  ]);

  const replaced = mergeByIdList(existing, incoming, 'replace');
  assert.deepEqual(replaced, incoming);
});
