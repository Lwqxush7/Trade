import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultDashboardLayout,
  moveDashboardWidget,
  normalizeDashboardLayout,
  setDashboardWidgetSize,
  toggleDashboardWidgetVisibility,
} from './overview-layout.ts';

test('normalizeDashboardLayout returns default widgets when empty or legacy', () => {
  const def = getDefaultDashboardLayout();
  assert.deepEqual(normalizeDashboardLayout(undefined), def);
  const partial = normalizeDashboardLayout([{ id: 'kpis', visible: false }]);
  assert.equal(partial[0].id, 'kpis');
  assert.equal(partial[0].visible, false);
  assert.equal(partial.length, def.length);
});

test('moveDashboardWidget swaps cleanly and respects bounds', () => {
  const def = getDefaultDashboardLayout();
  const movedUpTop = moveDashboardWidget(def, def[0].id, 'up');
  assert.equal(movedUpTop[0].id, def[0].id);

  const movedDown = moveDashboardWidget(def, def[0].id, 'down');
  assert.equal(movedDown[1].id, def[0].id);
  assert.equal(movedDown[0].id, def[1].id);
});

test('toggleDashboardWidgetVisibility flips visibility', () => {
  const def = getDefaultDashboardLayout();
  const hidden = toggleDashboardWidgetVisibility(def, 'propScore', false);
  const target = hidden.find((x) => x.id === 'propScore');
  assert.equal(target?.visible, false);
});

test('setDashboardWidgetSize updates widget size and preserves defaults', () => {
  const def = getDefaultDashboardLayout();
  const resized = setDashboardWidgetSize(def, 'kpis', 'compact');
  assert.equal(resized.find((x) => x.id === 'kpis')?.size, 'compact');
  const legacyNorm = normalizeDashboardLayout([{ id: 'kpis', visible: true }]);
  assert.equal(legacyNorm.find((x) => x.id === 'kpis')?.size, 'normal');
});
