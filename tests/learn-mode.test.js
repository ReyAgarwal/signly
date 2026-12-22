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
import { studyAll } from '../js/levels.js';
import { STATIC_LETTERS } from '../js/letters.js';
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
  assert.match(find('learn-hint').className, /^hint fix/); // "hint fix list" when there are several fixes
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

/** A letter that's solid, and one that's half learned. */
const SOLID = { level: 'solid', withPicture: 2, onYourOwn: 3 };
const HALF = { level: 'learning', withPicture: 2, onYourOwn: 0 };

test('the picture goes away once a letter is partly learned, and comes back after a miss', (t) => {
  const { find, app, learn, sign } = openLearn(t);
  const figure = find('learn-diagram').parentElement;
  assert.equal(figure.classList.contains('from-memory'), false, 'a new letter shows the picture');
  app.study.A = HALF;
  learn.enter();
  assert.equal(figure.classList.contains('from-memory'), true);
  assert.equal(find('learn-steps').hidden, false, 'the steps stay');
  sign('S', 2600);
  assert.equal(figure.classList.contains('from-memory'), false);
});

test('a solid letter shows only the letter, until you ask for the picture', (t) => {
  const { find, app, learn } = openLearn(t);
  app.study.A = SOLID;
  learn.enter();
  assert.equal(find('learn-steps').hidden, true);
  find('learn-show-picture').click();
  assert.equal(find('learn-steps').hidden, false);
  assert.equal(find('learn-diagram').parentElement.classList.contains('from-memory'), false);
});

test('attempts remember whether the picture was showing', (t) => {
  const { app, learn, sign } = openLearn(t);
  sign('A', 2600);
  assert.equal(app.helped, true);
  app.study.A = HALF;
  learn.enter();
  learn.selectLetter('A');
  learn.enter();
  sign('A', 2600);
  assert.equal(app.helped, false);
});

test('daily practice runs through its letters and then shows a summary', (t) => {
  const { find, learn, sign } = openLearn(t, { autoAdvance: false });
  learn.startDaily();
  learn.enter();
  assert.match(find('learn-set-label').textContent, /1 to review, 1 new/);
  for (let i = 0; i < 6; i++) {
    sign(find('learn-letter').textContent, 4200);
    sign(null, 100);
  }
  assert.equal(find('learn-summary').hidden, false);
  assert.match(find('learn-summary-title').textContent, /today's practice/i);
});

test('daily practice stops after 5 minutes, even if it is not finished', (t) => {
  const { find, learn, sign } = openLearn(t);
  learn.startDaily();
  learn.enter();
  sign(null, 5 * 60 * 1000);
  sign(find('learn-letter').textContent, 4200);
  assert.equal(find('learn-summary').hidden, false);
});

/**
 * Makes the pretend app work out levels from what was really signed, like main.js does.
 * @param {Object} app - From openLearn.
 * @returns {Array<Object>} The attempts, filled in as they're recorded.
 */
function useRealLevels(app) {
  const saved = [];
  app.recordAttempt = (letter, correct, mode, helped) => {
    saved.push({ letter, correct, mode, helped, time: new Date(2026, 2, 1, 15, saved.length).getTime() });
  };
  app.studyLetters = () => studyAll(saved, STATIC_LETTERS);
  return saved;
}

test('you stay on a letter until its hand is full: 2 signs with the picture, 3 without', (t) => {
  const { find, app, sign } = openLearn(t);
  useRealLevels(app);
  const figure = find('learn-diagram').parentElement;
  const pictureShown = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(find('learn-letter').textContent, 'A', 'moved on after only ' + i + ' signs');
    pictureShown.push(!figure.classList.contains('from-memory'));
    sign('A', 2600);
    sign(null, 1000); // relax
  }
  assert.deepEqual(pictureShown, [true, true, false, false, false]);
  sign(null, 1500);
  assert.notEqual(find('learn-letter').textContent, 'A', 'the hand is full, so it moves on');
});

test('after a correct sign on the same letter, a relaxing hand is not a miss', (t) => {
  const { find, app, sign } = openLearn(t);
  const saved = useRealLevels(app);
  sign('A', 2600);
  assert.equal(find('learn-letter').textContent, 'A', 'still on the same letter');
  sign('S', 1000);
  assert.deepEqual(saved.map((attempt) => attempt.correct), [true]);
  sign(null, 1000);
  sign('S', 1500);
  assert.deepEqual(saved.map((attempt) => attempt.correct), [true, false], 'after that, a wrong sign counts again');
});
