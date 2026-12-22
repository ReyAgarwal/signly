/**
 * evaluate.test.js
 * ----------------
 * Checks the counting in the accuracy report (tools/evaluate.mjs), using tiny
 * made-up results where we can work out the right answer by hand.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessEveryHand, summarize, falseAcceptRate, topConfusions, average, loadSamples } from '../tools/evaluate.mjs';
import { makeRandomHands } from '../tools/random-hands.mjs';
import { buildKnowledge, classify } from '../js/classifier.js';
import { recognitionNumbers } from '../js/features.js';

const RESULTS = [
  { actual: 'A', guess: 'A', sure: true },
  { actual: 'A', guess: 'A', sure: false },
  { actual: 'A', guess: 'S', sure: true },
  { actual: 'S', guess: 'A', sure: true },
  { actual: 'S', guess: 'A', sure: false },
];

test('summarize splits results into right, sure, and not sure', () => {
  assert.deepEqual(summarize(RESULTS), {
    total: 5, right: 2 / 5, sureAndRight: 1 / 5, sureAndWrong: 2 / 5, notSure: 2 / 5,
  });
});

test('a false accept only counts sure guesses on OTHER letters\' hands', () => {
  // Two hands are really S. Both looked like A, but only one guess was sure.
  assert.equal(falseAcceptRate(RESULTS, 'A'), 1 / 2);
  // Three hands are really A. One was surely called S.
  assert.equal(falseAcceptRate(RESULTS, 'S'), 1 / 3);
});

test('topConfusions lists mistakes only, most common first', () => {
  assert.deepEqual(topConfusions(RESULTS), [
    { actual: 'S', predicted: 'A', count: 2 },
    { actual: 'A', predicted: 'S', count: 1 },
  ]);
});

test('average is a plain average, so every group counts the same', () => {
  assert.ok(Math.abs(average([0.9, 0.5, 0.7]) - 0.7) < 1e-12);
});

test('hands hidden together never help recognize each other', () => {
  // The only C signs come from x1 and x2. Hiding x1 alone still leaves x2's C...
  const numbers = (value) => new Array(86).fill(value);
  const samples = [
    { group: 'x1', letter: 'C', features: numbers(9) },
    { group: 'x2', letter: 'C', features: numbers(9) },
    { group: 'y1', letter: 'A', features: numbers(0) },
  ];
  const alone = guessEveryHand(samples).find((r) => r.group === 'x1');
  assert.equal(alone.guess, 'C');
  // ...but hiding everything that starts with "x" leaves no C to match.
  const together = guessEveryHand(samples, (group) => group[0]).find((r) => r.group === 'x1');
  assert.equal(together.guess, 'A');
});

test('most random hand poses are not accepted as a letter', () => {
  const samples = loadSamples();
  const knowledge = buildKnowledge(samples);
  const accepted = makeRandomHands(200).filter((points) => classify(recognitionNumbers(points), knowledge).accepted);
  assert.ok(accepted.length / 200 < 0.2, accepted.length + ' of 200 were accepted');
});
