/**
 * challenge-mode.test.js
 * ----------------------
 * Checks the Challenge clock: it runs by itself (not on camera pictures), waits
 * for the get-ready time, and pauses while the camera is off.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePage, makeFakeApp } from './helpers/fakePage.js';
import { createChallengeMode } from '../js/modes/challengeMode.js';
import { createChallengeGame, timeLeftMs, pauseGame, resumeGame, isGameOver } from '../js/games.js';

/**
 * Starts a Medium (60 second) game with a pretend clock.
 * @param {Object} t - The test's context.
 * @returns {{find:function, app:Object, pass:function}} pass(ms) lets time go by with NO camera pictures.
 */
function startGame(t) {
  let now = 1000;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.mock.method(performance, 'now', () => now);
  const find = installFakePage();
  const app = makeFakeApp();
  app.lastFrameMs = () => (app.cameraLive ? now : app.stoppedAt);
  const challenge = createChallengeMode(app);
  challenge.enter();
  challenge.handleShortcut('start');
  const pass = (ms) => {
    for (let passed = 0; passed < ms; passed += 50) {
      now += 50;
      t.mock.timers.tick(50);
    }
  };
  const stopCamera = () => { app.cameraLive = false; app.stoppedAt = now; };
  t.after(() => challenge.exit());
  return { find, app, pass, stopCamera };
}

test('the clock does not start until the get-ready time is over', (t) => {
  const { find, pass } = startGame(t);
  pass(1500);
  assert.equal(find('challenge-timer').textContent, '60');
});

test('the clock counts down even when no camera pictures arrive', (t) => {
  const { find, pass } = startGame(t);
  pass(1500 + 10000);
  assert.equal(find('challenge-timer').textContent, '50');
});

test('the clock pauses while the camera is off, then continues', (t) => {
  const { find, app, pass, stopCamera } = startGame(t);
  pass(1500 + 10000);
  stopCamera();
  pass(30000);
  assert.equal(find('challenge-timer').textContent, '50');
  assert.match(find('challenge-feedback').textContent, /paused/i);
  app.cameraLive = true;
  pass(100 + 1500 + 5000); // notice the camera, get ready again, then 5 seconds of play
  assert.equal(find('challenge-timer').textContent, '45');
});

test('pauseGame and resumeGame leave the time left unchanged', () => {
  const game = createChallengeGame(['CAT'], 0, 60000);
  pauseGame(game, 20000);
  assert.equal(timeLeftMs(game, 500000), 40000);
  assert.equal(isGameOver(game, 500000), false);
  resumeGame(game, 500000);
  assert.equal(timeLeftMs(game, 510000), 30000);
});

test('while a game runs, the difficulty and Start are out of the way', (t) => {
  const { find, pass } = startGame(t);
  const panel = find('panel-challenge');
  assert.equal(panel.classList.contains('playing'), true);
  pass(1500 + 61000);
  assert.equal(panel.classList.contains('playing'), false, 'they come back when time is up');
});
