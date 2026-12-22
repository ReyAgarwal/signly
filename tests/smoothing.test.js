/**
 * smoothing.test.js
 * -----------------
 * Tests for the majority vote and hold-to-lock logic (js/smoothing.js).
 * We pretend frames arrive every 33 ms (about 30 frames per second).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { majorityVote, LetterSmoother, HintSmoother } from '../js/smoothing.js';

const FRAME_MS = 33;

/**
 * Finds when a held letter locks in on a camera that sends pictures at some speed.
 * @param {number} frameMs - Time between pictures.
 * @returns {number} The time it locked, in milliseconds.
 */
function lockTime(frameMs) {
  const smoother = new LetterSmoother();
  for (let now = 0; now < 3000; now += frameMs) {
    if (smoother.update('B', now).lockedLetter) {
      return now;
    }
  }
  return Infinity;
}

/**
 * Feeds a list of guesses into a smoother, one frame at a time.
 * @param {LetterSmoother} smoother - The smoother to feed.
 * @param {Array<string|null>} guesses - One guess per frame.
 * @param {number} startMs - Time of the first frame.
 * @returns {{results:Array<Object>, endMs:number}} Every frame's result and the next frame time.
 */
function feed(smoother, guesses, startMs = 0) {
  const results = [];
  let now = startMs;
  for (const guess of guesses) {
    results.push(smoother.update(guess, now));
    now += FRAME_MS;
  }
  return { results, endMs: now };
}

/**
 * Makes a list with the same value repeated.
 * @param {*} value - The value.
 * @param {number} count - How many times.
 * @returns {Array} The list.
 */
function repeat(value, count) {
  return new Array(count).fill(value);
}

test('majorityVote finds the most common label', () => {
  assert.deepEqual(majorityVote(['A', 'B', 'A', 'A', 'C']), { label: 'A', count: 3 });
  assert.deepEqual(majorityVote([null, null, 'B']), { label: null, count: 2 });
  assert.deepEqual(majorityVote([]), { label: null, count: 0 });
});

test('a letter is not stable until enough of the window agrees', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const { results } = feed(smoother, repeat('B', 8));
  // 60% of 330 ms is 198 ms. Frame 6 is at 165 ms (too soon), frame 7 is at 198 ms.
  assert.equal(results[5].stableLetter, null);
  assert.equal(results[6].stableLetter, 'B');
});

test('a letter locks in only after being held for the hold time', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const { results } = feed(smoother, repeat('B', 40));
  const lockFrames = results
    .map((result, index) => (result.lockedLetter ? index : -1))
    .filter((index) => index >= 0);

  // Exactly one lock, even though B was held for 40 frames.
  assert.equal(lockFrames.length, 1);
  // B becomes stable at 198 ms, so it locks at 198 + 500 = 698 ms or just after.
  const lockTimeMs = lockFrames[0] * FRAME_MS;
  assert.ok(lockTimeMs >= 698, `locked too early at ${lockTimeMs} ms`);
  assert.ok(lockTimeMs <= 698 + FRAME_MS, `locked too late at ${lockTimeMs} ms`);
  assert.equal(results[lockFrames[0]].lockedLetter, 'B');
});

test('holdProgress goes from 0 up to 1 while holding', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const { results } = feed(smoother, repeat('A', 30));
  assert.equal(results[0].holdProgress, 0);
  assert.ok(results[12].holdProgress > 0 && results[12].holdProgress < 1);
  assert.equal(results[29].holdProgress, 1);
});

test('one wobbly frame does not break the hold', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const guesses = [...repeat('C', 10), 'O', ...repeat('C', 20)];
  const { results } = feed(smoother, guesses);
  const locks = results.filter((result) => result.lockedLetter === 'C');
  assert.equal(locks.length, 1);
  assert.equal(results[10].stableLetter, 'C');
});

test('switching letters restarts the hold timer and can lock the new letter', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const { results } = feed(smoother, [...repeat('A', 30), ...repeat('B', 30)]);
  const locked = results.map((result) => result.lockedLetter).filter((letter) => letter !== null);
  assert.deepEqual(locked, ['A', 'B']);
});

test('no hand (null) never locks', () => {
  const smoother = new LetterSmoother();
  const { results } = feed(smoother, repeat(null, 50));
  assert.equal(results.some((result) => result.lockedLetter !== null), false);
  assert.equal(results[49].stableLetter, null);
});

test('reset() lets the same letter lock again (needed for double letters like "BOOK")', () => {
  const smoother = new LetterSmoother({ windowMs: 330, minAgreement: 0.6, holdMs: 500 });
  const first = feed(smoother, repeat('O', 30));
  assert.equal(first.results.filter((r) => r.lockedLetter === 'O').length, 1);

  smoother.reset();
  const second = feed(smoother, repeat('O', 30), first.endMs);
  assert.equal(second.results.filter((r) => r.lockedLetter === 'O').length, 1);
});

test('a slow camera locks in at about the same time as a fast one', () => {
  // Times can only fall on a picture, so allow being off by up to two pictures.
  assert.ok(Math.abs(lockTime(33) - lockTime(100)) <= 200, lockTime(33) + ' vs ' + lockTime(100));
  assert.ok(Math.abs(lockTime(33) - lockTime(160)) <= 320, lockTime(33) + ' vs ' + lockTime(160));
});

const THUMB = { message: 'Move your thumb.' };
const RING = { message: 'Curl your ring finger.' };

test('a hint must win enough of the last 0.4 seconds to be shown', () => {
  const smoother = new HintSmoother();
  for (let i = 0; i < 6; i++) {
    smoother.update([THUMB], i * FRAME_MS);
  }
  assert.deepEqual(smoother.update([RING], 6 * FRAME_MS), [THUMB], 'one odd frame must not change the hint');
  assert.deepEqual(smoother.update([RING], 2000), [RING], 'old hints are forgotten');
  assert.deepEqual(smoother.update([], 4000), [], 'nothing to fix, nothing to show');
});

test('two mistakes are shown together, and a borderline one does not flicker or swap places', () => {
  const smoother = new HintSmoother();
  const shown = [];
  for (let i = 0; i < 40; i++) {
    // The ring finger is right on the edge: the coach only notices it in every other frame.
    shown.push(smoother.update(i % 2 === 0 ? [RING, THUMB] : [THUMB], i * FRAME_MS));
  }
  assert.ok(shown.every((hints) => hints.length === 2 && hints[0] === RING), 'both stay, in the same order');
});
