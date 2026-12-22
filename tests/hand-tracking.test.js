/**
 * hand-tracking.test.js
 * ---------------------
 * Tests for the steady left/right decision and the "is it holding still?" check
 * (js/handTracking.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HandednessTracker, MotionMeter } from '../js/handTracking.js';
import { makeFakeHand } from './helpers/fakeHand.js';

const FRAME_MS = 33;

/**
 * Feeds a list of [label, score] guesses into a tracker.
 * @param {HandednessTracker} tracker - The tracker.
 * @param {Array<Array>} guesses - One per picture.
 * @param {boolean} userIsLeftHanded - The setting.
 * @returns {string[]} The steady answer after each picture.
 */
function feed(tracker, guesses, userIsLeftHanded = false) {
  return guesses.map(([label, score], i) => tracker.update(label, score, userIsLeftHanded, i * FRAME_MS));
}

test('one flipped guess does not flip the hand', () => {
  const answers = feed(new HandednessTracker(), [...new Array(10).fill(['Right', 0.95]), ['Left', 0.9], ['Right', 0.95]]);
  assert.ok(answers.every((answer) => answer === 'Right'));
});

test('the setting decides when MediaPipe is unsure', () => {
  assert.equal(feed(new HandednessTracker(), [['Right', 0.55]], true)[0], 'Left');
  assert.equal(feed(new HandednessTracker(), [['Left', 0.55]], false)[0], 'Right');
});

test('the hand wins over a wrong setting within half a second', () => {
  const answers = feed(new HandednessTracker(), new Array(15).fill(['Left', 0.97]), false);
  assert.equal(answers.at(-1), 'Left');
});

/**
 * Shows a meter a hand that slides sideways at a steady speed for half a second.
 * @param {number} palmsPerSecond - The speed.
 * @returns {boolean} What the meter says at the end.
 */
function stillAt(palmsPerSecond) {
  const meter = new MotionMeter();
  const size = 0.2;
  let answer;
  for (let now = 0; now <= 500; now += FRAME_MS) {
    const x = 0.3 + (palmsPerSecond * size * now) / 1000;
    answer = meter.isStill(makeFakeHand({ wrist: [x, 0.8], size }), now);
  }
  return answer;
}

test('a held hand is still, and a moving hand is not', () => {
  assert.equal(stillAt(0), true);
  assert.equal(stillAt(0.2), true, 'a small drift is fine');
  assert.equal(stillAt(2), false);
});

test('the meter does not say "still" before it has watched long enough', () => {
  assert.equal(new MotionMeter().isStill(makeFakeHand(), 0), false);
});
