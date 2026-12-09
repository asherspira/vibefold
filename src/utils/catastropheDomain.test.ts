import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBlankAxisDomains,
  DEFAULT_CALIBRATION_SPAN,
  formatAxisDelta,
  formatAxisValue,
  inferAxisDecimals,
  realToSim,
  screenToSim,
  simDeltaToReal,
  simToReal,
  simToScreen,
  type AxisDomain,
} from './catastropheDomain.ts';

const CASH_RATE: AxisDomain = {
  label: 'Cash Rate',
  unit: '%',
  min: 0.25,
  max: 7.5,
  decimals: 2,
};

const CREDIT_FLOW: AxisDomain = {
  label: 'Credit Flow (Inv / FHB)',
  unit: '$B/mo',
  min: 5.0,
  max: 40.0,
  decimals: 1,
};

test('simToReal linearly maps [-orthoScale, +orthoScale] to [min, max]', () => {
  assert.ok(Math.abs(simToReal(-4, 4, CASH_RATE) - 0.25) < 1e-9);
  assert.ok(Math.abs(simToReal(0, 4, CASH_RATE) - 3.875) < 1e-9);
  assert.ok(Math.abs(simToReal(4, 4, CASH_RATE) - 7.5) < 1e-9);

  // Zoomed-in view: [-2, +2] within a 4.0 calibration span maps to the inner 50%
  assert.ok(Math.abs(simToReal(-2, DEFAULT_CALIBRATION_SPAN, CREDIT_FLOW) - 13.75) < 1e-9);
  assert.ok(Math.abs(simToReal(2, DEFAULT_CALIBRATION_SPAN, CREDIT_FLOW) - 31.25) < 1e-9);

  // Inverse round-trip
  const sim = realToSim(4.35, DEFAULT_CALIBRATION_SPAN, CASH_RATE);
  assert.ok(Math.abs(simToReal(sim, DEFAULT_CALIBRATION_SPAN, CASH_RATE) - 4.35) < 1e-9);
});

test('simDeltaToReal scales displacements proportionally to domain span', () => {
  // Full simulation width (2 * orthoScale = 8) equals full real-world span (7.25%)
  assert.ok(Math.abs(simDeltaToReal(8, 4, CASH_RATE) - 7.25) < 1e-9);
  assert.ok(Math.abs(simDeltaToReal(-4, 4, CREDIT_FLOW) - -17.5) < 1e-9);
  assert.equal(simDeltaToReal(0, 4, CASH_RATE), 0);
});

test('formatAxisValue and formatAxisDelta handle currency prefixes, tight units, and word units', () => {
  assert.equal(formatAxisValue(0.25, CASH_RATE), '0.25%');
  assert.equal(formatAxisValue(3.875, CASH_RATE), '3.88%');
  assert.equal(formatAxisValue(7.5, CASH_RATE), '7.50%');
  assert.equal(formatAxisDelta(0.42, CASH_RATE), '+0.42%');
  assert.equal(formatAxisDelta(-0.42, CASH_RATE), '-0.42%');

  assert.equal(formatAxisValue(18.4, CREDIT_FLOW), '$18.4B/mo');
  assert.equal(formatAxisValue(-2.5, CREDIT_FLOW), '-$2.5B/mo');
  assert.equal(formatAxisDelta(1.8, CREDIT_FLOW), '+$1.8B/mo');
  assert.equal(formatAxisDelta(-1.8, CREDIT_FLOW), '-$1.8B/mo');

  const temp: AxisDomain = { label: 'Temperature', unit: '°C', min: 0, max: 400, decimals: 0 };
  const pressure: AxisDomain = { label: 'Pressure', unit: 'atm', min: 0, max: 250, decimals: 0 };
  const abstract: AxisDomain = { label: 'Control α', unit: '', min: -4, max: 4, decimals: 2 };

  assert.equal(formatAxisValue(200, temp), '200°C');
  assert.equal(formatAxisValue(125, pressure), '125 atm');
  assert.equal(formatAxisValue(-0.0001, abstract), '0.00');
  assert.equal(formatAxisDelta(0, abstract), '+0.00');

  assert.equal(inferAxisDecimals(0.25, 7.5), 2);
  assert.equal(inferAxisDecimals(5, 40), 1);
  assert.equal(inferAxisDecimals(0, 400), 0);
});

test('simToScreen and screenToSim round-trip cleanly with pan and zoom, and createBlankAxisDomains is 1:1', () => {
  const viewport = {
    width: 1200,
    height: 800,
    orthoScale: 4,
    controlCenter: [1.0, -0.5] as const,
  };
  // Origin at controlCenter maps to exact canvas center
  const [cxPx, cyPx] = simToScreen(1.0, -0.5, viewport);
  assert.ok(Math.abs(cxPx - 600) < 1e-9);
  assert.ok(Math.abs(cyPx - 400) < 1e-9);

  // Round-trip arbitrary point
  const [sx, sy] = simToScreen(2.5, 1.5, viewport);
  const [rx, ry] = screenToSim(sx, sy, viewport);
  assert.ok(Math.abs(rx - 2.5) < 1e-9);
  assert.ok(Math.abs(ry - 1.5) < 1e-9);

  const blank = createBlankAxisDomains();
  assert.equal(blank.x.min, -4);
  assert.equal(blank.x.max, 4);
  assert.equal(blank.y.min, -4);
  assert.equal(blank.y.max, 4);
});
