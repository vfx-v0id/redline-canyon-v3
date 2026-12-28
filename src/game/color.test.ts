import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CUSTOM_PAINT_HEX,
  hexToHsv,
  hsvToHex,
  isValidHexColor,
  normalizeHexColor,
} from './color.ts';

test('normalizeHexColor expands shorthand and safely falls back on invalid values', () => {
  assert.equal(normalizeHexColor('#f0A'), '#ff00aa');
  assert.equal(normalizeHexColor('12abCD'), '#12abcd');
  assert.equal(normalizeHexColor('not-a-hex'), DEFAULT_CUSTOM_PAINT_HEX);
  assert.equal(isValidHexColor('#00ffcc'), true);
  assert.equal(isValidHexColor('#12345'), false);
});

test('hsvToHex and hexToHsv round-trip saturated hues, neutrals, and custom colors accurately', () => {
  assert.equal(hsvToHex({ h: 0, s: 1, v: 1 }), '#ff0000');
  assert.equal(hsvToHex({ h: 120, s: 1, v: 1 }), '#00ff00');
  assert.equal(hsvToHex({ h: 240, s: 1, v: 1 }), '#0000ff');
  assert.equal(hsvToHex({ h: 180, s: 0, v: 1 }), '#ffffff');
  assert.equal(hsvToHex({ h: 45, s: 0, v: 0 }), '#000000');

  const round = hsvToHex(hexToHsv('#00d4ff'));
  assert.equal(round, '#00d4ff');

  const orange = hsvToHex(hexToHsv('#ff6a1a'));
  assert.equal(orange, '#ff6a1a');
});
