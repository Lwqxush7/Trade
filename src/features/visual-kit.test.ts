import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrawdownGaugeSvg,
  buildMiniEquitySvg,
  buildPriceLadderSvg,
  buildProgressRingSvg,
  buildSparklineSvg,
  buildStrategySchematicSvg,
  computeHeatmapIntensityLevel,
  detectStrategyArchetype,
  escapeHtmlText,
} from './visual-kit.ts';

test('escapeHtmlText escapes dangerous HTML characters', () => {
  assert.equal(escapeHtmlText(`<script>"x'&`), '&lt;script&gt;&quot;x&#39;&amp;');
});

test('buildSparklineSvg handles empty, single, and multi-point series', () => {
  const emptySvg = buildSparklineSvg([]);
  assert.ok(emptySvg.includes('<svg') && emptySvg.includes('<line'));

  const singleSvg = buildSparklineSvg([120]);
  assert.ok(singleSvg.includes('<polyline') && singleSvg.includes('<circle'));

  const multiSvg = buildSparklineSvg([100, 140, 120, 190], { ariaLabel: 'Trend' });
  assert.ok(multiSvg.includes('aria-label="Trend"') && multiSvg.includes('#43C99A'));

  const downSvg = buildSparklineSvg([200, 150, 90]);
  assert.ok(downSvg.includes('#E87586'));
});

test('buildProgressRingSvg clamps pct and includes label', () => {
  const svg = buildProgressRingSvg(140, { label: '100%', sublabel: 'Hedef' });
  assert.ok(svg.includes('stroke-dashoffset="0.00"') && svg.includes('Hedef'));
});

test('buildMiniEquitySvg renders baseline and handles empty series', () => {
  const empty = buildMiniEquitySvg([]);
  assert.ok(empty.includes('<line'));
  const up = buildMiniEquitySvg([50, -10, 120]);
  assert.ok(up.includes('#43C99A') && up.includes('<polyline'));
  const down = buildMiniEquitySvg([50, -120]);
  assert.ok(down.includes('#E87586'));
});

test('buildDrawdownGaugeSvg outputs accessible arc gauge', () => {
  const svg = buildDrawdownGaugeSvg(64.2, { status: 'warn', label: 'DD' });
  assert.ok(svg.includes('64%') && svg.includes('#DDB16B') && svg.includes('DD'));
});

test('buildPriceLadderSvg renders entry/sl/tp and returns empty for insufficient levels', () => {
  assert.equal(buildPriceLadderSvg({ entryPrice: 1.1 }), '');
  const svg = buildPriceLadderSvg({
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.115,
    exitPrice: 1.112,
  });
  assert.ok(svg.includes('Entry 1.1') && svg.includes('SL 1.095') && svg.includes('TP 1.115'));
});

test('detectStrategyArchetype & buildStrategySchematicSvg select appropriate visual diagrams', () => {
  assert.equal(detectStrategyArchetype('London Liquidity Sweep'), 'sweep');
  assert.equal(detectStrategyArchetype('NY BOS + FVG'), 'fvg');
  assert.equal(detectStrategyArchetype('ORB Breakout Retest'), 'breakout');
  assert.equal(detectStrategyArchetype('VWAP Mean Reversion'), 'mean');
  assert.equal(detectStrategyArchetype('Trend Continuation'), 'trend');
  assert.ok(buildStrategySchematicSvg('Liquidity Sweep').includes('<svg'));
});

test('computeHeatmapIntensityLevel maps magnitude ratios to 0..4', () => {
  assert.equal(computeHeatmapIntensityLevel(0, 500), 0);
  assert.equal(computeHeatmapIntensityLevel(40, 500), 1);
  assert.equal(computeHeatmapIntensityLevel(150, 500), 2);
  assert.equal(computeHeatmapIntensityLevel(300, 500), 3);
  assert.equal(computeHeatmapIntensityLevel(-480, 500), 4);
});
