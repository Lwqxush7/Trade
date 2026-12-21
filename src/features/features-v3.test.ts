import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHashRoute } from '../app-router.ts';
import { computeOnboardingSteps } from './onboarding-guide.ts';
import {
  buildReportCsv,
  buildReportInsightText,
  computeBehaviorReport,
  computeDirectionAndDurationReport,
  computeInstrumentReport,
  computeRiskReport,
  computeStrategyReport,
  computeTagReport,
  computeTimeBreakdownReport,
  formatReportCurrency,
  resolveTradeHoldMinutes,
} from './reports-center.ts';
import { computeStrategyPlaybookSummary } from './playbook-workflow.ts';
import { normalizeDailyPlan } from '../journal-extras.ts';
import {
  findNearestCandleIndex,
  normalizeReplayPair,
  normalizeReplayTf,
  parseTradeDatetimeToSec,
  resolveTradeReplayTarget,
} from './replay-bridge.ts';
import {
  buildCoachFollowupPrompts,
  buildCoachRequestPayload,
  buildContextCoachPrompts,
  CLIENT_COACH_TIMEOUT_MS,
  extractLessonExcerpt,
  extractSseFrames,
  parseCoachHttpBody,
  parseSafeCoachBlocks,
} from './coach-client.ts';
import { generateDemoDataset } from './demo-mode.ts';
import { formatSafeTradeCsvCell } from '../broker-csv-import.ts';
import { sanitizeCoachPayload } from '../../server.ts';

const basicResolveR = (t: any): number | null => {
  if (t?.rMultiple !== undefined && t?.rMultiple !== null && Number.isFinite(Number(t.rMultiple))) {
    return Number(t.rMultiple);
  }
  return null;
};

// 1. Router resolution tests
test('resolveHashRoute resolves landing, app, demo, and PWA states accurately', () => {
  const fresh = resolveHashRoute('', {});
  assert.equal(fresh.mode, 'landing');
  assert.equal(fresh.demo, false);

  const explicitLanding = resolveHashRoute('#/', { hasEnteredApp: true, isStandalonePwa: true });
  assert.equal(explicitLanding.mode, 'landing');
  assert.equal(explicitLanding.explicitLanding, true);

  const pwa = resolveHashRoute('', { isStandalonePwa: true });
  assert.equal(pwa.mode, 'app');
  assert.equal(pwa.shouldRewriteHash, true);

  const returningUser = resolveHashRoute('', { hasEnteredApp: true });
  assert.equal(returningUser.mode, 'app');

  const signedInUser = resolveHashRoute('', { hasSignedInUser: true });
  assert.equal(signedInUser.mode, 'app');

  const appReports = resolveHashRoute('#/app/reports', {});
  assert.equal(appReports.mode, 'app');
  assert.equal(appReports.demo, false);
  assert.equal(appReports.tab, 'reports');

  const demoRoot = resolveHashRoute('#/demo', {});
  assert.equal(demoRoot.mode, 'app');
  assert.equal(demoRoot.demo, true);
  assert.equal(demoRoot.tab, 'overview');

  const demoReports = resolveHashRoute('#/demo/reports', {});
  assert.equal(demoReports.mode, 'app');
  assert.equal(demoReports.demo, true);
  assert.equal(demoReports.tab, 'reports');

  const invalidTab = resolveHashRoute('#/app/nonexistent-tab', {});
  assert.equal(invalidTab.tab, 'overview');
});

// 2. Onboarding steps tests
test('computeOnboardingSteps tracks completion across 4 steps', () => {
  const emptySteps = computeOnboardingSteps({
    tradesCount: 0,
    accounts: [{ id: 'default' }],
    strategies: [{ entryRules: '' }],
    hasBalance: false,
    dailyPlansCount: 0,
  });
  assert.equal(emptySteps.length, 4);
  assert.equal(emptySteps.every((s) => s.done === false), true);

  const completedSteps = computeOnboardingSteps({
    tradesCount: 3,
    accounts: [{ id: 'default', startingBalance: 100000 }],
    strategies: [{ riskRules: 'Max %0.5 risk' }],
    hasBalance: true,
    dailyPlansCount: 1,
  });
  assert.equal(completedSteps.every((s) => s.done === true), true);
});

// 3. Reports Center tests (all 7 categories + CSV neutralization + Insight)
test('Reports Center computes all 7 report dimensions cleanly', () => {
  const trades = [
    {
      id: 't1',
      pair: 'XAUUSD',
      direction: 'Long',
      datetime: '2026-05-04T09:15',
      entryTime: '2026-05-04T09:15:00Z',
      exitTime: '2026-05-04T09:45:00Z',
      session: 'London',
      strategy: 'Silver Bullet',
      pnl: 1000,
      rMultiple: 2.0,
      result: 'Win',
      tags: ['FVG', 'Sakin'],
      disciplineScore: 100,
    },
    {
      id: 't2',
      pair: 'EURUSD',
      direction: 'Short',
      datetime: '2026-05-05T15:00',
      durationMinutes: 120,
      session: 'New York',
      strategy: 'London Sweep',
      pnl: -500,
      rMultiple: -1.0,
      result: 'Loss',
      tags: ['FOMO', 'Erken Giriş'],
      disciplineScore: 40,
    },
    {
      id: 't3',
      pair: 'XAUUSD',
      direction: 'Long',
      datetime: '2026-05-05T15:30',
      durationMinutes: 300,
      session: 'New York',
      strategy: 'Silver Bullet',
      pnl: 0,
      rMultiple: 0,
      result: 'BE',
      tags: [],
      disciplineScore: 80,
    },
    {
      id: 'open_tr',
      pair: 'NAS100',
      direction: 'Long',
      datetime: '2026-05-06T10:00',
      pnl: 200,
      result: 'Open',
    },
  ];

  const timeWeekday = computeTimeBreakdownReport(trades, 'weekday', basicResolveR);
  assert.equal(timeWeekday.totalClosed, 3);
  assert.equal(timeWeekday.rows.length, 7);

  const timeHour = computeTimeBreakdownReport(trades, 'hour', basicResolveR);
  assert.equal(timeHour.totalClosed, 3);
  assert.ok(timeHour.rows.some((r) => r.label.startsWith('09:00')));

  const timeSession = computeTimeBreakdownReport(trades, 'session', basicResolveR);
  assert.equal(timeSession.rows.find((r) => r.label === 'London')?.netPnl, 1000);
  assert.equal(timeSession.rows.find((r) => r.label === 'New York')?.netPnl, -500);

  const timeMonth = computeTimeBreakdownReport(trades, 'month', basicResolveR);
  assert.equal(timeMonth.rows[0].label, '2026-05');

  const inst = computeInstrumentReport(trades, basicResolveR);
  assert.equal(inst.bestSegment?.label, 'XAUUSD');
  assert.equal(inst.weakestSegment?.label, 'EURUSD');

  const strat = computeStrategyReport(trades, basicResolveR);
  assert.equal(strat.rows.find((r) => r.label === 'Silver Bullet')?.extra, 'Disiplin %90');

  const tags = computeTagReport(trades, basicResolveR);
  assert.ok(tags.rows.some((r) => r.label === 'FOMO' && r.netPnl === -500));
  assert.ok(tags.rows.some((r) => r.label === 'Etiketsiz İşlemler' && r.count === 1));

  const risk = computeRiskReport(trades, basicResolveR);
  assert.equal(risk.rows.find((r) => r.label.includes('+1.5R .. +2.5R'))?.count, 1);
  assert.equal(risk.rows.find((r) => r.label.includes('-1.5R .. -0.5R'))?.count, 1);

  const beh = computeBehaviorReport(trades, basicResolveR);
  assert.equal(beh.totalClosed, 3);
  assert.equal(beh.totalNetPnl, 500);
  assert.equal(tags.totalClosed, 3);
  assert.ok(beh.rows.some((r) => r.label === 'Yüksek Disiplin (>= %80)' && r.count === 2));
  assert.ok(beh.rows.some((r) => r.label === 'Düşük Disiplin (< %80)' && r.count === 1));

  assert.equal(resolveTradeHoldMinutes(trades[0]), 30);
  assert.equal(resolveTradeHoldMinutes(trades[1]), 120);

  const dir = computeDirectionAndDurationReport(trades, basicResolveR);
  assert.ok(dir.rows.some((r) => r.label === 'Long İşlemler' && r.count === 2));
  assert.ok(dir.rows.some((r) => r.label === 'Short İşlemler' && r.count === 1));
  assert.ok(dir.rows.some((r) => r.label === 'Tutma: > 4 saat' && r.count === 1));

  const insight = buildReportInsightText('instrument', inst, '$');
  assert.ok(insight.includes('XAUUSD'));
  assert.ok(insight.includes('EURUSD'));

  // Formula-injection neutralization and UTF-8 BOM check in CSV export
  const csv = buildReportCsv({
    ...inst,
    rows: [{ label: '=HYPERLINK("bad")', count: 1, wins: 1, losses: 0, be: 0, winRate: 100, netPnl: 100, avgR: 1, profitFactor: null, extra: '+cmd' }],
  });
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("\'=HYPERLINK") || csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+cmd"));
});

// 4. Playbook 4-group summary & extended Daily Plan normalization
test('computeStrategyPlaybookSummary & normalizeDailyPlan handle 4 rule groups and daily workflow fields', () => {
  const strat = {
    id: 's1',
    name: 'ICT Silver Bullet',
    entryRules: 'Sweep\nFVG',
    riskRules: 'Max %0.5',
    managementRules: 'BE at 1R',
    exitRules: 'Draw on liquidity',
    exampleTradeIds: ['tr1', 'tr1', 'tr2'],
  };
  const trades = [
    {
      id: 'tr1',
      strategy: 'ICT Silver Bullet',
      result: 'Win',
      ruleChecklist: [
        { text: 'Sweep', checked: true },
        { text: 'Max %0.5', checked: true },
      ],
    },
    {
      id: 'tr2',
      strategy: 'ICT Silver Bullet',
      result: 'Loss',
      ruleChecklist: [
        { text: 'Sweep', checked: false },
        { text: 'Max %0.5', checked: true },
      ],
    },
  ];
  const summary = computeStrategyPlaybookSummary(strat, trades);
  assert.equal(summary.rulesCount, 5);
  assert.equal(summary.scoredTradesCount, 2);
  assert.equal(summary.avgDisciplineScore, 75);
  assert.equal(summary.mostViolatedRule, 'Sweep');
  assert.equal(summary.mostViolatedCount, 1);
  assert.deepEqual(summary.exampleTradeIds, ['tr1', 'tr2']);

  const plan = normalizeDailyPlan(
    {
      bias: 'Bullish',
      dailyMaxRiskPct: '1.5',
      moodPre: '4',
      preSessionRules: ['FVG bekle', 'Haber öncesi çık', 'Maks 3 işlem', 'Fazla satır kesilir'],
      reviewActualVsPlan: 'Plana uyuldu',
      reviewEmotionTags: ['Sakin', 'Odaklı'],
      reviewLesson: 'Sabır kazandırdı',
      reviewTomorrowGoal: 'A+ setup bekle',
    },
    '2026-05-05'
  );
  assert.equal(plan.dailyMaxRiskPct, 1.5);
  assert.equal(plan.moodPre, 4);
  assert.equal(plan.preSessionRules?.length, 3);
  assert.equal(plan.reviewCompleted, true);
});

// 5. Replay Bridge tests
test('Replay Bridge handles pair normalization, candle lookup, and missing/mismatched CSV gracefully', () => {
  assert.equal(normalizeReplayPair('OANDA:XAU/USD.P'), 'XAUUSD');
  assert.equal(normalizeReplayTf('15m'), 'M15');
  assert.equal(normalizeReplayTf('240'), 'H4');

  const sec = parseTradeDatetimeToSec('2026-05-04T14:30');
  assert.equal(sec, Math.floor(Date.UTC(2026, 4, 4, 14, 30, 0) / 1000));

  const candles = [
    { time: Math.floor(Date.UTC(2026, 4, 4, 14, 0, 0) / 1000), open: 100, high: 102, low: 99, close: 101 },
    { time: Math.floor(Date.UTC(2026, 4, 4, 14, 15, 0) / 1000), open: 101, high: 104, low: 100, close: 103 },
    { time: Math.floor(Date.UTC(2026, 4, 4, 14, 30, 0) / 1000), open: 103, high: 105, low: 102, close: 104 },
  ];
  assert.equal(findNearestCandleIndex(candles, sec!), 2);

  const byTf = new Map<string, typeof candles>([['M15', candles]]);
  const okRes = resolveTradeReplayTarget(
    { pair: 'XAUUSD', direction: 'Long', datetime: '2026-05-04T14:30', timeframe: 'M15', entryPrice: 103, stopLoss: 100, takeProfit: 109 },
    byTf,
    candles,
    'XAUUSD',
    'M15'
  );
  assert.equal(okRes.status, 'ok');
  assert.equal(okRes.index, 2);
  assert.equal(okRes.preview.direction, 'Buy');

  const mismatchRes = resolveTradeReplayTarget(
    { pair: 'EURUSD', direction: 'Short', datetime: '2026-05-04T14:30' },
    byTf,
    candles,
    'XAUUSD',
    'M15'
  );
  assert.equal(mismatchRes.status, 'pair_mismatch');
  assert.equal(mismatchRes.preview.direction, 'Sell');

  const noDataRes = resolveTradeReplayTarget(
    { pair: 'NAS100', direction: 'Long', datetime: '2026-05-04T14:30' },
    new Map(),
    [],
    '',
    'M15'
  );
  assert.equal(noDataRes.status, 'no_data');
});

// 6. AI Coach client & server payload sanitization tests
test('AI Coach client and server payload guards enforce consent, caps, and safe markdown block parsing', () => {
  const manyTrades = Array.from({ length: 85 }, (_, i) => ({
    id: `t_${i}`,
    pair: 'XAUUSD',
    direction: 'Long',
    result: 'Win',
    pnl: 100 + i,
    notes: 'A'.repeat(350),
    imageData: 'data:image/png;base64,SHOULD_BE_STRIPPED',
    secondaryImageData: 'data:image/png;base64,SHOULD_ALSO_BE_STRIPPED',
  }));

  const clientPayload = buildCoachRequestPayload(
    {
      trades: manyTrades,
      summary: { totalTrades: 85, winRate: 60, netPnl: 5000, profitFactor: 2.1, avgRR: 1.8, expectancy: 58.8 },
      currency: '$',
    },
    '  En sık hatam ne?  ',
    true
  );
  assert.equal(clientPayload.recentTrades.length, 60);
  assert.equal(clientPayload.recentTrades[0].notes.length, 200);
  assert.equal('imageData' in clientPayload.recentTrades[0], false);

  const rejectedConsent = sanitizeCoachPayload({ ...clientPayload, consent: false });
  assert.equal(rejectedConsent.ok, false);

  const rejectedEmptyQuestion = sanitizeCoachPayload({ ...clientPayload, question: '   ' });
  assert.equal(rejectedEmptyQuestion.ok, false);

  const accepted = sanitizeCoachPayload(clientPayload);
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.equal(accepted.data.recentTrades.length, 60);
    assert.equal(accepted.data.recentTrades[0].notes.length, 200);
  }

  const blocks = parseSafeCoachBlocks('### Ana Bulgu\n- FOMO etiketli işlemler zarar yazıyor\n- <script>alert(1)</script> güvenli metin\nSonuç cümlesi');
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'list');
  assert.equal(blocks[2].type, 'paragraph');
});

// 7. Demo Dataset generator determinism & completeness
test('generateDemoDataset creates ~60 trades, 2 prop accounts, 3 strategies, and 10 daily plans', () => {
  const demo = generateDemoDataset(new Date('2026-06-01T12:00:00Z'));
  assert.equal(demo.trades.length, 60);
  assert.equal(demo.accounts.length, 2);
  assert.equal(demo.strategies.length, 3);
  assert.equal(demo.backtestTrades.length, 12);
  assert.equal(Object.keys(demo.dailyPlans).length, 10);
  assert.equal(demo.strategies.every((s) => s.exampleTradeIds.length > 0), true);
  assert.equal(demo.trades.every((t) => Array.isArray(t.ruleChecklist) && typeof t.disciplineScore === 'number'), true);

  // Verify aligned PropAccount field names for FundedNext 50K
  const fundedAcc = demo.accounts.find((a) => String(a.name).includes('FundedNext'));
  assert.ok(fundedAcc);
  assert.equal(fundedAcc.type, 'Funded');
  assert.equal(fundedAcc.firm, 'FundedNext Demo');
  assert.equal(fundedAcc.dailyMaxLossPct, 5);
  assert.equal(fundedAcc.maxDrawdownPct, 8);
  assert.equal(fundedAcc.consistencyThresholdPct, 35);
});

// 8. Stage 1-3 regressions: dynamic Coach prompts, SSE frames, currency grouping, and trade CSV neutralization
test('AI Coach dynamic prompts, SSE parser, currency formatter, and CSV formula guard work accurately', () => {
  const starterPrompts = buildContextCoachPrompts({ closedCount: 0, hasPropAccount: false, dateRangeLabel: 'Tüm Zamanlar' });
  assert.equal(starterPrompts.length, 3);
  assert.ok(starterPrompts[0].includes('İlk işlem'));

  const propPrompts = buildContextCoachPrompts({ closedCount: 18, hasPropAccount: true, dateRangeLabel: 'Son 7 Gün' });
  assert.equal(propPrompts.length, 4);
  assert.ok(propPrompts[0].startsWith('Son 7 Gün içinde'));
  assert.ok(propPrompts.some((p) => p.includes('Prop hesap')));

  const chunked = extractSseFrames('event: chunk\ndata: {"text":"Merhaba"}\n\nevent: done\ndata: {"advice":"');
  assert.equal(chunked.frames.length, 1);
  assert.equal(chunked.frames[0].event, 'chunk');
  assert.equal(chunked.remainder, 'event: done\ndata: {"advice":"');

  const payload = buildCoachRequestPayload(
    {
      trades: [],
      summary: { totalTrades: 0, winRate: '0', netPnl: 0, profitFactor: '0', avgRR: '0', expectancy: 0 },
      propAccountName: 'Demo FTMO 100K',
      propHealthLabel: 'KURALLARA UYGUN · Günlük DD %12 · Maks DD %18 · Ekstra Detay',
      dateRangeLabel: 'Son 30 Gün',
    },
    'Durumum nedir?',
    true
  );
  const checked = sanitizeCoachPayload(payload);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.data.summary.dateRangeLabel, 'Son 30 Gün');
    assert.ok(String(checked.data.summary.propHealthLabel).includes('KURALLARA UYGUN'));
  }

  assert.equal(formatReportCurrency(29000, '$', false), '$29,000.00');
  assert.equal(formatReportCurrency(1250.5, '$', true), '+$1,250.50');
  assert.equal(formatReportCurrency(-320, '€', true), '-€320.00');
  assert.equal(formatReportCurrency(Number.NaN, '$', false), '$0.00');

  assert.equal(formatSafeTradeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(formatSafeTradeCsvCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(formatSafeTradeCsvCell('@malicious'), "'@malicious");
  assert.equal(formatSafeTradeCsvCell(-50.25, true), '-50.25');
  assert.equal(formatSafeTradeCsvCell('-50.25', true), '-50.25');
  assert.equal(formatSafeTradeCsvCell('-=1+1', true), "'-=1+1");
  assert.equal(formatSafeTradeCsvCell('a, "b"'), '"a, ""b"""');

  assert.equal(CLIENT_COACH_TIMEOUT_MS, 60_000);
  const htmlRes = parseCoachHttpBody('<!doctype html><html><body>502 Bad Gateway</body></html>', 'text/html');
  assert.equal(htmlRes.isJson, false);
  assert.equal(htmlRes.isHtml, true);
  const jsonRes = parseCoachHttpBody('{"advice":"Disiplin puani kritik."}', 'application/json');
  assert.equal(jsonRes.isJson, true);
  assert.equal(jsonRes.isHtml, false);
  assert.equal(jsonRes.data?.advice, 'Disiplin puani kritik.');

  const ddFollowups = buildCoachFollowupPrompts('Günlük drawdown limitine %80 yaklaştın.');
  assert.equal(ddFollowups.length, 2);
  assert.ok(ddFollowups[0].toLowerCase().includes('drawdown'));

  const excerpt = extractLessonExcerpt('## Başlık\n**FOMO** ile `erken giriş` yapma.\n- Kuralına sadık kal.', 60);
  assert.ok(!excerpt.includes('**'));
  assert.ok(!excerpt.includes('##'));
  assert.ok(excerpt.length <= 60);
});

