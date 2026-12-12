import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PALETTES,
  contrastRatio,
  getPaletteTheme,
  rgb01ToHex,
} from './paletteTheme.ts';

test('palettes.json loads all 14 palettes with 9 paired slots and exact dark/light flags', () => {
  assert.equal(PALETTES.length, 14);
  const lightNames = PALETTES.filter((p) => !p.isDark).map((p) => p.name);
  assert.deepEqual(lightNames, ['Sky', 'Glitch', 'Crystals']);

  for (const p of PALETTES) {
    assert.equal(p.hues.length, 9, `${p.name} must have 9 foreground hues`);
    assert.equal(p.backgroundHues.length, 9, `${p.name} must have 9 background hues`);
    for (const hex of [...p.hues, ...p.backgroundHues]) {
      assert.match(hex, /^#[0-9A-Fa-f]{6}$/, `Invalid hex ${hex} in ${p.name}`);
    }
  }
});

test('all 14 resolved palette themes maintain accessible UI, Wormhole, and Catastrophe Lab contrast', () => {
  for (const p of PALETTES) {
    const theme = getPaletteTheme(p.id);
    const panelBg = theme.cssVars['--theme-panel'];
    const primaryText = theme.cssVars['--color-slate-100'];
    const secondaryText = theme.cssVars['--color-slate-300'];
    const cyanText = theme.cssVars['--color-cyan-200'];
    const fuchsiaText = theme.cssVars['--color-fuchsia-200'];
    const amberText = theme.cssVars['--color-amber-200'];

    assert.ok(
      contrastRatio(primaryText, panelBg) >= 7.0,
      `${p.name}: primary text contrast ${contrastRatio(primaryText, panelBg).toFixed(2)} < 7.0`
    );
    assert.ok(
      contrastRatio(secondaryText, panelBg) >= 4.5,
      `${p.name}: secondary text contrast ${contrastRatio(secondaryText, panelBg).toFixed(2)} < 4.5`
    );
    assert.ok(
      contrastRatio(cyanText, panelBg) >= 6.5,
      `${p.name}: cyan-200 text contrast ${contrastRatio(cyanText, panelBg).toFixed(2)} < 6.5`
    );
    assert.ok(
      contrastRatio(fuchsiaText, panelBg) >= 6.5,
      `${p.name}: fuchsia-200 text contrast ${contrastRatio(fuchsiaText, panelBg).toFixed(2)} < 6.5`
    );
    assert.ok(
      contrastRatio(amberText, panelBg) >= 6.5,
      `${p.name}: amber-200 text contrast ${contrastRatio(amberText, panelBg).toFixed(2)} < 6.5`
    );

    // Wormhole sky grid lines must contrast clearly against skyBgHex
    for (const pair of theme.wormhole.universeGridPairs) {
      assert.ok(
        contrastRatio(pair.verticalColor, theme.wormhole.skyBgHex) >= 4.0,
        `${p.name}: universe vertical grid contrast too low`
      );
      assert.ok(
        contrastRatio(pair.horizontalColor, theme.wormhole.skyBgHex) >= 3.4,
        `${p.name}: universe horizontal grid contrast too low`
      );
    }

    // Catastrophe Lab arrows, creases, and door rims must contrast clearly against flatSheet
    const flatHex = rgb01ToHex(theme.catastrophe.flatSheet);
    assert.ok(
      contrastRatio(rgb01ToHex(theme.catastrophe.arrowFlat), flatHex) >= 4.2,
      `${p.name}: arrowFlat contrast too low`
    );
    assert.ok(
      contrastRatio(rgb01ToHex(theme.catastrophe.foldGlow), flatHex) >= 4.2,
      `${p.name}: foldGlow contrast too low`
    );
    assert.ok(
      contrastRatio(rgb01ToHex(theme.catastrophe.doorRim), flatHex) >= 4.2,
      `${p.name}: doorRim contrast too low`
    );
    assert.equal(theme.catastrophe.isoRimRgb.length, 7);
    assert.equal(theme.catastrophe.regimes.length, 6);
    assert.equal(theme.catastrophe.overlay2d.regimeParticles.length, 6);
  }
});
