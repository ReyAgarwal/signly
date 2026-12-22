/**
 * bends.test.js
 * -------------
 * Tests for angles and finger bends (js/bends.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  angleBetweenVectors, jointBend, fingerBend, allFingerBends,
} from '../js/bends.js';
import { normalizeHand, toPoints } from '../js/landmarks.js';
import { makeFakeHand } from './helpers/fakeHand.js';

/**
 * Checks a number is within a tolerance of the expected value.
 * @param {number} actual - What we got.
 * @param {number} expected - What we wanted.
 * @param {number} tolerance - Allowed difference.
 * @returns {void}
 */
function assertNear(actual, expected, tolerance = 0.01) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);
}

test('angleBetweenVectors: same direction is 0, perpendicular is 90, opposite is 180', () => {
  assertNear(angleBetweenVectors([1, 0, 0], [5, 0, 0]), 0);
  assertNear(angleBetweenVectors([1, 0, 0], [0, 2, 0]), 90);
  assertNear(angleBetweenVectors([1, 0, 0], [-1, 0, 0]), 180);
  assertNear(angleBetweenVectors([1, 0, 0], [1, 1, 0]), 45);
});

test('angleBetweenVectors returns 0 (not NaN) for a zero-length arrow', () => {
  assert.equal(angleBetweenVectors([0, 0, 0], [1, 0, 0]), 0);
});

test('jointBend is 0 for a straight line and 90 for an L shape', () => {
  assertNear(jointBend([0, 0, 0], [1, 0, 0], [2, 0, 0]), 0);
  assertNear(jointBend([0, 0, 0], [1, 0, 0], [1, 1, 0]), 90);
});

test('fingerBend is about 0 for every finger of a flat, straight hand', () => {
  const points = toPoints(makeFakeHand());
  const bends = allFingerBends(points);
  for (const finger of Object.keys(bends)) {
    assertNear(bends[finger], 0, 0.5);
  }
});

test('fingerBend adds up all three joints (3 joints x 60 degrees = 180)', () => {
  const points = toPoints(makeFakeHand({ bends: { index: 60 } }));
  assertNear(fingerBend(points, 'index'), 180, 0.5);
  assertNear(fingerBend(points, 'middle'), 0, 0.5);
});

test('finger bends do not change when the hand is moved, resized, or mirrored', () => {
  const bends = { index: 50, pinky: 20 };
  const original = allFingerBends(toPoints(makeFakeHand({ bends })));
  const normalized = allFingerBends(normalizeHand(
    makeFakeHand({ bends, wrist: [0.2, 0.3], size: 0.4, mirror: true }),
    { handedness: 'Left' },
  ));
  for (const finger of Object.keys(original)) {
    assertNear(normalized[finger], original[finger], 0.5);
  }
});
