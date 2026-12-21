import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoachEnrichedSummary,
  COACH_CONSENT_SUMMARY,
  COACH_SETTINGS_DESC,
} from './coach-context.ts';
import { buildCoachRequestPayload, buildContextCoachPrompts } from './coach-client.ts';
import { evaluatePropAccountStatus, normalizeAccountProfile } from '../prop-accounts.ts';
import { sanitizeCoachPayload } from '../../server.ts';

test('buildCoachEnrichedSummary computes prop rules, streaks, breakdowns (max 8), discipline stats, and date bounds', () => {
  const acc = normalizeAccountProfile({
    id: 'prop1',
    name: 'FTMO 100K',
    type: 'Challenge',
    startingBalance: 100000,
    dailyMaxLossPct: 5,
    maxDrawdownPct: 10,
    profitTargetPct: 10,
  });

  const pairs = ['XAUUSD', 'NAS100', 'EURUSD', 'GBPUSD', 'US30', 'BTCUSD', 'USDJPY', 'SPX500', 'AUDUSD', 'NZDUSD'];
  const trades = pairs.map((pair, idx) => ({
    id: `t_${idx}`,
    accountId: 'prop1',
    pair,
    direction: idx % 2 === 0 ? 'Long' : 'Short',
    result: idx < 7 ? 'Win' : 'Loss',
    pnl: idx < 7 ? 350 + idx * 20 : -250,
    rMultiple: idx < 7 ? 1.5 : -1.0,
    strategy: idx % 2 === 0 ? 'Silver Bullet' : 'London Sweep',
    session: idx % 2 === 0 ? 'London' : 'New York',
    tags: idx < 7 ? ['HTF Teyitli'] : ['FOMO'],
    datetime: `2026-05-${String(idx + 10).padStart(2, '0')}T10:30`,
    disciplineScore: idx < 7 ? 90 : 40,
    notes: 'Test note',
  }));

  const evaluation = evaluatePropAccountStatus(acc, trades, '2026-05-25');
  const summary = buildCoachEnrichedSummary({
    filteredTrades: trades,
    summary: {
      totalTrades: trades.length,
      winRate: 70,
      netPnl: 2170,
      profitFactor: 3.89,
      avgRR: 0.75,
      expectancy: 217,
      consecutiveWins: 7,
      consecutiveLosses: 3,
    },
    currency: '$',
    startingBalance: 100000,
    dateRangeLabel: 'Son 30 Gün',
    propAccount: acc,
    propEvaluation: evaluation,
    propHealthLabel: 'KURALLARA UYGUN',
    activeFilters: { pair: 'ALL', strategy: 'ALL', tag: 'ALL' },
  });

  assert.equal(summary.analyzedRange.closedCount, 10);
  assert.equal(summary.analyzedRange.minDate, '2026-05-10');
  assert.equal(summary.analyzedRange.maxDate, '2026-05-19');
  assert.equal(summary.pairBreakdown.length, 8);
  assert.equal(summary.strategyBreakdown.length, 2);
  assert.equal(summary.sessionBreakdown.length, 2);
  assert.equal(summary.tagBreakdown.length, 2);
  assert.equal(summary.disciplineStats.scoredCount, 10);
  assert.equal(summary.disciplineStats.highGroup.count, 7);
  assert.equal(summary.disciplineStats.lowGroup.count, 3);
  assert.equal(summary.streaksAndDrawdown.maxWinStreak, 7);
  assert.equal(summary.streaksAndDrawdown.maxLossStreak, 3);
  assert.ok(summary.propRules && summary.propRules.accountName === 'FTMO 100K');

  const reqPayload = buildCoachRequestPayload(
    {
      trades,
      summary: { ...summary, injectedUnknownField: 'MUST_BE_DROPPED' },
      currency: '$',
      propAccountName: summary.propAccountName,
      propHealthLabel: summary.propHealthLabel,
      dateRangeLabel: 'Son 30 Gün',
    },
    'Analiz et',
    true
  );

  // Inject rogue top-level & nested keys to verify sanitizeCoachPayload drops unknown fields strictly
  const dirtyPayload = {
    ...reqPayload,
    rogueTopKey: 'strip_me',
    summary: {
      ...reqPayload.summary,
      secretField: 'strip_me_too',
      pairBreakdown: [...(reqPayload.summary.pairBreakdown || []), { name: 'EXTRA9', count: 1, wins: 1, losses: 0, winRate: 100, netPnl: 10 }],
    },
  };

  const sanitized = sanitizeCoachPayload(dirtyPayload);
  assert.equal(sanitized.ok, true);
  if (sanitized.ok) {
    assert.equal('rogueTopKey' in (sanitized.data as any), false);
    assert.equal('secretField' in sanitized.data.summary, false);
    assert.equal((sanitized.data.summary.pairBreakdown as any[]).length, 8);
    assert.ok(sanitized.data.summary.propRules);
    assert.ok(sanitized.data.summary.disciplineStats);
  }
});

test('Consent copy and dynamic prompts stay consistent with local storage and date scope', () => {
  assert.ok(COACH_CONSENT_SUMMARY.includes('bu cihazda'));
  assert.ok(COACH_SETTINGS_DESC.includes('bu cihazda'));

  const scoped = buildContextCoachPrompts({
    closedCount: 12,
    hasPropAccount: true,
    dateRangeLabel: 'Bu Ay',
  });
  assert.equal(scoped.length, 4);
  assert.ok(scoped[0].startsWith('Bu Ay içinde'));
  assert.ok(scoped[1].startsWith('Bu Ay içinde'));
  assert.ok(scoped[3].startsWith('Bu Ay içinde'));
});

test('index.html strips local-only aiCoachEnabled before syncing preferences to Firestore', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const start = html.indexOf('function buildUnifiedPreferencesPayload()');
  const end = html.indexOf('async function writePreferencesPayloadToFirestore');
  assert.ok(start > 0 && end > start);
  const block = html.slice(start, end);
  assert.ok(block.includes('delete payload.aiCoachEnabled'));
});
