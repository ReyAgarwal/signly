/**
 * learn-mode.test.js
 * ------------------
 * Runs the Learn screen on a pretend page (tests/helpers/fakePage.js) and
 * checks what gets recorded and what the hint says.
 * Run with: node --test
 */

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePage, makeFakeApp, FAKE_HAND } from './helpers/fakePage.js';
import { createLearnMode } from '../js/modes/learnMode.js';

/**
 * Opens Learn with a pretend clock, so no test has to really wait.
 * @param {Object} t - The test's context (cleans up the clock afterward).
 * @param {Object} settings - Settings to change.
 * @returns {{find:function, app:Object, learn:Object, sign:function}} sign(letter, ms) shows a letter for some time.
 */
function openLearn(t, settings = {}) {
  let now = 1000;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => now);
  const find = installFakePage();
  const app = makeFakeApp();
  Object.assign(app.settings, settings);
  const learn = createLearnMode(app);
  learn.enter();
  const sign = (letter, ms, hand = FAKE_HAND) => {
    app.sees = letter;
    for (let passed = 0; passed < ms; passed += 33) {
      now += 33;
      t.mock.timers.tick(33);
      learn.onFrame(letter ? hand : null, now);
    }
  };
  return { find, app, learn, sign };
}

test('after a correct sign, nothing else is recorded until the next letter shows', (t) => {
  const { app, sign } = openLearn(t);
  sign('A', 2600); // get ready (1.5 s), then hold A until it locks
  assert.deepEqual(app.attempts, [{ letter: 'A', correct: true, mode: 'learn' }]);
  sign('S', 1000); // the hand relaxes into another shape before Learn moves on
  assert.equal(app.attempts.length, 1, 'the shape made while waiting must not count');
});

test('before the user does anything, the hint is neutral, not an error', (t) => {
  const { find } = openLearn(t);
  assert.match(find('learn-hint').textContent, /hold it steady/);
  assert.equal(find('learn-hint').className, 'hint');
});

test('a correction is marked "fix" and a correct sign is marked "good"', (t) => {
  const { find, sign } = openLearn(t);
  sign('S', 500);
  assert.equal(find('learn-hint').className, 'hint fix');
  sign('A', 500);
  assert.equal(find('learn-hint').className, 'hint good');
  sign(null, 300);
  assert.equal(find('learn-hint').className, 'hint', '"Show your hand" is not a mistake');
});

test('a wrong sign only counts as a miss if the hand is still and the coach is confident', (t) => {
  const { app, sign } = openLearn(t);
  sign('S', 2600, { ...FAKE_HAND, isStill: false });
  assert.deepEqual(app.attempts, [], 'the hand was still moving');
  app.confidence = 0.6;
  sign('B', 1500);
  assert.deepEqual(app.attempts, [], 'the coach was not very sure');
  app.confidence = 1;
  sign('S', 1500);
  assert.deepEqual(app.attempts, [{ letter: 'A', correct: false, mode: 'learn' }]);
});

test('"I think I got it right" appears after a miss and erases it', (t) => {
  const { find, app, sign } = openLearn(t);
  assert.equal(find('learn-dispute').hidden, true);
  sign('S', 2600);
  assert.equal(app.attempts.length, 1);
  assert.equal(find('learn-dispute').hidden, false);
  find('learn-dispute').click();
  assert.equal(app.attempts.length, 0);
  assert.equal(find('learn-dispute').hidden, true);
});
