/**
 * reading.test.js
 * ---------------
 * Tests for reading whole fingerspelled words (js/reading.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playbackSteps, checkReading, pickReadingWord, READING_WORDS } from '../js/reading.js';
import { STATIC_LETTERS } from '../js/letters.js';

test('a word plays letter by letter, and takes longer at a slower speed', () => {
  const steps = playbackSteps('CAT', 1000);
  assert.deepEqual(steps.filter((s) => s.letter).map((s) => s.letter), ['C', 'A', 'T']);
  const total = (list) => list.reduce((sum, step) => sum + step.ms, 0);
  assert.equal(total(steps), 3000);
  assert.equal(total(playbackSteps('CAT', 500)), 1500);
});

test('double letters have a pause between them, so you can tell there are two', () => {
  const steps = playbackSteps('BOOK', 1000).map((step) => step.letter);
  assert.deepEqual(steps, ['B', null, 'O', null, 'O', null, 'K', null]);
});

test('answers ignore capitals and spaces', () => {
  assert.equal(checkReading(' cat ', 'CAT').correct, true);
  assert.equal(checkReading('car', 'CAT').correct, false);
});

test('a wrong answer says which letters were read right', () => {
  assert.deepEqual(checkReading('CUT', 'CAT').letters, [
    { letter: 'C', right: true }, { letter: 'A', right: false }, { letter: 'T', right: true },
  ]);
  assert.deepEqual(checkReading('CA', 'CAT').letters.map((l) => l.right), [true, true, false]);
});

test('every reading word uses only letters that are held still', () => {
  assert.ok(READING_WORDS.length > 50);
  for (const word of READING_WORDS) {
    assert.ok([...word].every((letter) => STATIC_LETTERS.includes(letter)), word);
  }
});

test('words fit the chosen length, and never repeat right away', () => {
  for (let i = 0; i < 50; i++) {
    const word = pickReadingWord('short', 'CAT');
    assert.ok(word.length <= 4 && word.length >= 3 && word !== 'CAT', word);
    assert.ok(pickReadingWord('long', null).length >= 5);
  }
});
