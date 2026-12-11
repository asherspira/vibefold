import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARROWHEAD_LAYER_META,
  ARROWHEAD_STYLES,
  DEFAULT_CATASTROPHE_ARROWHEADS,
  getArrowheadMeta,
  getArrowheadShaftTrim,
  getArrowheadSvgGeometry,
  type ArrowheadStyleId,
} from './catastropheArrowheads.ts';

test('catalogs all 14 STIXGeneral delimiter arrowhead styles with unique ids and keys', () => {
  assert.equal(ARROWHEAD_STYLES.length, 14);
  const ids = new Set(ARROWHEAD_STYLES.map((s) => s.id));
  const keys = new Set(ARROWHEAD_STYLES.map((s) => s.key));
  assert.equal(ids.size, 14);
  assert.equal(keys.size, 14);

  for (let i = 0; i < 14; i++) {
    assert.equal(ARROWHEAD_STYLES[i].id, i);
    const meta = getArrowheadMeta(i as ArrowheadStyleId);
    assert.equal(meta.id, i);
    assert.ok(meta.shaftTrimRatio >= 0 && meta.shaftTrimRatio <= 1);
    const geom = getArrowheadSvgGeometry(i as ArrowheadStyleId);
    assert.ok(geom.strokePath.length > 0);
    assert.ok(geom.shaftX2 <= 23 && geom.shaftX2 >= 14);
  }
});

test('assigns distinct default arrowhead shapes to base infinity vectors vs local forces', () => {
  const d = DEFAULT_CATASTROPHE_ARROWHEADS;
  assert.notEqual(d.baseFlat, d.forceField);
  assert.notEqual(d.baseFlat, d.probeResult);
  assert.notEqual(d.baseFolded, d.forceField);
  assert.notEqual(d.baseOtherWorld, d.forceField);
  assert.notEqual(d.baseFlat, d.baseFolded);
  assert.notEqual(d.baseFlat, d.baseOtherWorld);
  assert.notEqual(d.forceField, d.paintedTarget);

  for (const layer of ARROWHEAD_LAYER_META) {
    const id = d[layer.key];
    assert.equal(getArrowheadMeta(id).id, id);
  }
});

test('trims shaft appropriately for hollow and closed delimiter arrowheads', () => {
  // Open single-stroke shapes meet the tip directly
  assert.equal(getArrowheadShaftTrim(3, 10), 0); // Angle Chevron
  assert.equal(getArrowheadShaftTrim(0, 10), 0); // Paren Arc
  // Hollow closed shapes stop at their back bar
  assert.equal(getArrowheadShaftTrim(11, 10), 10); // D-Lens
  assert.equal(getArrowheadShaftTrim(12, 10), 10); // Hollow Triangle
  // Double/bevel/solid shapes stop at their inner bar
  assert.ok(getArrowheadShaftTrim(4, 10) > 4 && getArrowheadShaftTrim(4, 10) < 6);
  assert.ok(getArrowheadShaftTrim(13, 10) > 4 && getArrowheadShaftTrim(13, 10) < 6);
});
