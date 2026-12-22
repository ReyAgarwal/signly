/**
 * classifier.test.js
 * ------------------
 * Tests for k-nearest neighbors (js/classifier.js), using made-up hands where
 * only the first 2 numbers matter, so the answers are easy to check.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  squaredDistance, findNearestNeighbors, countVotes, classify, buildKnowledge, listConfusions,
} from '../js/classifier.js';

/**
 * Makes a sample with simple features.
 * @param {string} letter - The label.
 * @param {number[]} features - The numbers.
 * @param {number} time - When it was "recorded".
 * @returns {{letter:string, features:number[], time:number}} A sample.
 */
function sample(letter, features, time = 0) {
  return { letter, features, time };
}

// Two clear groups: "A" samples near (0, 0) and "B" samples near (10, 10).
const twoGroups = [
  sample('A', [0, 0]), sample('A', [1, 0]), sample('A', [0, 1]),
  sample('B', [10, 10]), sample('B', [9, 10]), sample('B', [10, 9]),
];

/** Every number counts the same, for lists of 2 numbers. */
const EQUAL = [1, 1];

test('squaredDistance uses the Pythagorean theorem (3-4-5 triangle)', () => {
  assert.equal(squaredDistance([0, 0], [3, 4], EQUAL), 25);
  assert.equal(squaredDistance([1, 2], [1, 2], EQUAL), 0);
});

test('squaredDistance: a number that counts for nothing is ignored, and one that counts double is stretched', () => {
  assert.equal(squaredDistance([0, 0], [3, 4], [1, 0]), 9);
  assert.equal(squaredDistance([0, 0], [3, 4], [2, 1]), 36 + 16);
});

test('findNearestNeighbors returns the k closest samples, closest first', () => {
  const neighbors = findNearestNeighbors([0.2, 0.1], twoGroups, 2, EQUAL);
  assert.deepEqual(neighbors.map((n) => n.letter), ['A', 'A']);
  assert.ok(neighbors[0].distance <= neighbors[1].distance);
});

test('findNearestNeighbors gives the same answer as sorting every distance', () => {
  const samples = Array.from({ length: 200 }, (_, i) => sample('A', [(i * 37) % 101, (i * 53) % 97]));
  const sorted = samples.map((s) => Math.sqrt(squaredDistance([40, 40], s.features, EQUAL))).sort((a, b) => a - b);
  assert.deepEqual(findNearestNeighbors([40, 40], samples, 7, EQUAL).map((n) => n.distance), sorted.slice(0, 7));
});

test('a neighbor twice as close gets four times the vote', () => {
  const votes = countVotes([{ letter: 'X', distance: 1 }, { letter: 'Y', distance: 2 }]);
  assert.equal(votes[0].letter, 'X');
  assert.ok(Math.abs(votes[0].share - 0.8) < 0.001);
  assert.ok(Math.abs(votes[1].share - 0.2) < 0.001);
});

/**
 * Makes an 86-number sample from its first two numbers (the rest are 0), because
 * classify's first look uses 86.
 * @param {string} letter - The label.
 * @param {number} x - First number.
 * @param {number} y - Second number.
 * @param {string} group - Whose hand it is.
 * @returns {Object} The sample.
 */
function hand(letter, x, y, group = 'p1') {
  return { letter, group, features: [x, y, ...new Array(84).fill(0)] };
}

/** Two people sign A near (0, 0) and B near (10, 10). */
const people = [];
for (const [group, shift] of [['p1', 0], ['p2', 0.5]]) {
  for (let i = 0; i < 5; i++) {
    people.push(hand('A', shift + i * 0.1, 0, group), hand('B', 10 + shift, 10 + i * 0.1, group));
  }
}

test('classify picks the letter of the nearby group, with full confidence', () => {
  const guess = classify(hand('?', 0.3, 0.1).features, buildKnowledge(people), 5);
  assert.equal(guess.letter, 'A');
  assert.ok(guess.confidence > 0.99);
  assert.equal(guess.accepted, true);
});

test('classify rejects a hand that is nothing like any letter', () => {
  const guess = classify(hand('?', -30, 40).features, buildKnowledge(people), 5);
  assert.equal(guess.known, false);
  assert.equal(guess.accepted, false);
});

test('the second look decides by the number that tells the two letters apart', () => {
  // M and N differ only in the second number. The first one is noisy for both, and
  // in the first look that noise makes some N's the closest neighbors of this M.
  const samples = [];
  for (let i = 0; i < 10; i++) {
    samples.push(hand('M', i * 2, 0, 'p' + (i % 2)), hand('N', i * 2 + 1, 1.5, 'p' + (i % 2)));
  }
  const knowledge = buildKnowledge(samples);
  const live = hand('?', 9.2, 0.1).features;
  assert.equal(findNearestNeighbors(live, samples, 1)[0].letter, 'M');
  assert.ok(countVotes(findNearestNeighbors(live, samples, 9)).find((v) => v.letter === 'N').share > 0.2);
  const guess = classify(live, knowledge, 9);
  assert.equal(guess.letter, 'M');
  assert.ok(guess.confidence > countVotes(findNearestNeighbors(live, samples, 9))[0].share);
});

test('classify still works with one sample, and returns null with none', () => {
  assert.equal(classify(hand('?', 0, 0).features, buildKnowledge([hand('C', 1, 1)]), 5).letter, 'C');
  assert.equal(classify(hand('?', 0, 0).features, buildKnowledge([])), null);
});

test('listConfusions ignores correct answers and sorts mistakes by count', () => {
  const mistakes = listConfusions({ A: { A: 9, S: 1 }, M: { N: 3, M: 2 } });
  assert.deepEqual(mistakes, [
    { actual: 'M', predicted: 'N', count: 3 },
    { actual: 'A', predicted: 'S', count: 1 },
  ]);
});
