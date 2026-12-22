/**
 * motion.test.js
 * --------------
 * Tests the J and Z movement check (js/motion.js) with made-up drawings: wobbly,
 * stretched, and tilted. These are NOT recordings of real people, so passing here
 * doesn't prove it works for them.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MotionTracker, pathDifference, resample, describePathProblem, PATH_LIMIT } from '../js/motion.js';
import { DRAWINGS, drawingHands } from './helpers/drawingHand.js';

/**
 * Makes a random number source that gives the same numbers every time.
 * @param {number} seed - Any whole number.
 * @returns {function():number} A replacement for Math.random.
 */
function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * Draws a shape the way a shaky hand might: corners off by about 7%, a small jitter,
 * stretched up to 30%, and tilted up to 20 degrees.
 * @param {number[][]} corners - The shape.
 * @param {function():number} random - Random number source.
 * @returns {number[][]} The path.
 */
function drawShakily(corners, random) {
  const wobble = (amount) => (random() + random() + random() - 1.5) * 2 * amount;
  const stretch = 0.7 + random() * 0.6;
  const tilt = (random() * 2 - 1) * 0.35;
  const off = corners.map(([x, y]) => [(x + wobble(0.07)) * stretch, y + wobble(0.07)]);
  const path = [];
  for (let i = 1; i < off.length; i++) {
    for (let t = 0; t < 1; t += 0.1) {
      const x = off[i - 1][0] + (off[i][0] - off[i - 1][0]) * t + wobble(0.015);
      const y = off[i - 1][1] + (off[i][1] - off[i - 1][1]) * t + wobble(0.015);
      path.push([x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]);
    }
  }
  return path;
}

/**
 * Finds how often shaky versions of a drawing are accepted.
 * @param {string} drawing - A name from DRAWINGS.
 * @param {'J'|'Z'} letter - What they're checked as.
 * @returns {number} 0 to 1.
 */
function acceptRate(drawing, letter) {
  const random = seededRandom(7);
  let accepted = 0;
  for (let i = 0; i < 300; i++) {
    accepted += pathDifference(drawShakily(DRAWINGS[drawing], random), letter) <= PATH_LIMIT ? 1 : 0;
  }
  return accepted / 300;
}

test('shaky J\'s and Z\'s are accepted, and other drawings almost never are', () => {
  for (const letter of ['J', 'Z']) {
    for (const drawing of Object.keys(DRAWINGS)) {
      const rate = acceptRate(drawing, letter);
      if (drawing === letter) {
        assert.ok(rate >= 0.95, letter + ' accepted only ' + rate);
      } else {
        assert.ok(rate <= 0.05, drawing + ' passed as ' + letter + ': ' + rate);
      }
    }
  }
});

test('resample makes points an equal distance apart, however unevenly it was drawn', () => {
  const uneven = [[0, 0], [0.1, 0], [0.15, 0], [3, 0]];
  assert.deepEqual(resample(uneven, 4).map((p) => Number(p[0].toFixed(6))), [0, 1, 2, 3]);
});

test('a wrong drawing gets a specific fix', () => {
  assert.match(describePathProblem(DRAWINGS['line down'], 'J'), /curve toward your thumb/);
  assert.match(describePathProblem(DRAWINGS['backward J'], 'J'), /other way/);
  assert.match(describePathProblem(DRAWINGS['line across'], 'J'), /pinky down/);
  assert.match(describePathProblem(resample(DRAWINGS['backward Z']), 'Z'), /other way/);
  assert.match(describePathProblem(resample(DRAWINGS[7]), 'Z'), /three strokes/);
});

/**
 * Shows a tracker a hand that holds the start shape, draws, and stops.
 * @param {'J'|'Z'} letter - What to look for.
 * @param {string} drawing - What gets drawn.
 * @param {Object} options - See drawingHands.
 * @returns {{states:string[], last:Object}} Every state seen, and the final answer.
 */
function perform(letter, drawing, options = {}) {
  const tracker = new MotionTracker(letter);
  const states = [];
  let last = null;
  drawingHands(options.startPose ?? letter, drawing, options.handedness).forEach((hand, frame) => {
    if (!['correct', 'wrong'].includes(last?.state)) {
      last = tracker.update(hand, frame * 33);
      states.push(last.state);
    }
  });
  return { states: [...new Set(states)], last };
}

test('the tracker goes from waiting to ready to drawing to correct', () => {
  assert.deepEqual(perform('J', 'J').states, ['waiting', 'ready', 'drawing', 'correct']);
  assert.deepEqual(perform('Z', 'Z').states, ['waiting', 'ready', 'drawing', 'correct']);
});

test('left-handed signers draw the mirror image', () => {
  assert.equal(perform('J', 'J', { handedness: 'Left' }).last.state, 'correct');
  assert.equal(perform('Z', 'Z', { handedness: 'Left' }).last.state, 'correct');
});

test('the wrong movement, or the wrong starting handshape, is not accepted', () => {
  assert.equal(perform('J', 'line down').last.state, 'wrong');
  assert.equal(perform('Z', 'line across').last.state, 'wrong');
  assert.deepEqual(perform('J', 'J', { startPose: 'B' }).states, ['waiting']);
  assert.deepEqual(perform('Z', 'Z', { startPose: 'I' }).states, ['waiting']);
});
