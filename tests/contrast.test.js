/**
 * contrast.test.js
 * ----------------
 * Checks that text is easy to read against its background, using the real colors from
 * css/style.css. The rule (WCAG 2.1, level AA): normal text needs a contrast of
 * at least 4.5 to 1.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');

/**
 * Looks up a color variable, following var() and color-mix().
 * @param {string} text - For example "var(--ink-3)" or "#ffffff".
 * @returns {number[]} Red, green, and blue, 0 to 255.
 */
function color(text) {
  if (text.startsWith('#')) {
    return [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16));
  }
  const mix = text.match(/^color-mix\(in srgb, (.+?) (\d+)%, (.+)\)$/);
  if (mix) {
    const share = Number(mix[2]) / 100;
    const [first, second] = [color(mix[1]), color(mix[3])];
    return first.map((value, i) => value * share + second[i] * (1 - share));
  }
  const name = text.match(/^var\((--[\w-]+)\)$/)[1];
  return color(css.match(new RegExp('\\n\\s*' + name + ':\\s*([^;]+);'))[1].trim());
}

/**
 * Measures the contrast between two colors (the WCAG formula).
 * @param {number[]} first - Red, green, blue.
 * @param {number[]} second - Red, green, blue.
 * @returns {number} 1 (the same) to 21 (black on white).
 */
function contrast(first, second) {
  const brightness = (rgb) => {
    const [r, g, b] = rgb.map((value) => {
      const share = value / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [dark, light] = [brightness(first), brightness(second)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

/** Every text and background pair the app uses. */
const PAIRS = [
  ['ink', 'paper'], ['ink', 'mirror'], ['paper', 'ink'],
  ['ink-2', 'paper'], ['ink-2', 'mirror'],
  ['ink-3', 'paper'], ['ink-3', 'mirror'], ['ink-3', 'note'], ['ink-3', 'correct-soft'],
  ['correct', 'paper'], ['correct', 'mirror'], ['paper', 'good'],
  ['fix', 'paper'], ['fix', 'mirror'], ['paper', 'fix'], ['ink', 'fix-soft'],
];

test('every text color is readable on its background (at least 4.5 to 1)', () => {
  for (const [text, background] of PAIRS) {
    const ratio = contrast(color('var(--' + text + ')'), color('var(--' + background + ')'));
    assert.ok(ratio >= 4.5, text + ' on ' + background + ' is only ' + ratio.toFixed(2));
  }
});

test('the formula gives 21 for black on white', () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
});
