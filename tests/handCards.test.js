/**
 * handCards.test.js
 * -----------------
 * Tests for the pieces made of hands and fingers (js/handCards.js), on a pretend page.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePage } from './helpers/fakePage.js';
import { cardLetters, renderStages, makeLetterBars, MAX_WORD_CARDS } from '../js/handCards.js';

test('word cards keep only letters, in capitals, and stop at the most that fit', () => {
  assert.deepEqual(cardLetters('Ana-3 m!'), ['A', 'N', 'A', 'M']);
  assert.deepEqual(cardLetters('123 ?'), []);
  assert.equal(cardLetters('abcdefghijklmnopqrstuvwxyz').length, MAX_WORD_CARDS);
});

test('one bar is colored in for each correct sign', () => {
  installFakePage();
  const bars = makeLetterBars({ level: 'learning', withPicture: 2, onYourOwn: 1 });
  assert.deepEqual(bars.children.map((bar) => bar.className),
    ['finger-0 on', 'finger-1 on', 'finger-2 on', 'finger-3', 'finger-4']);
});

test('the stage list marks what is done and where you are', () => {
  const find = installFakePage();
  const list = find('stages');
  renderStages(list, { level: 'learning', withPicture: 2, onYourOwn: 1 });
  assert.deepEqual(list.children.map((item) => item.className), ['stage done', 'stage', 'stage']);
  assert.deepEqual(list.children.map((item) => item.getAttribute('aria-current')), [null, 'step', null]);
  assert.deepEqual(list.children.map((item) => item.children[2].textContent), ['Done', '1 of 3', '0 of 1']);
});
