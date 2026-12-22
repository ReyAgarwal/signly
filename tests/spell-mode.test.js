/**
 * spell-mode.test.js
 * ------------------
 * Runs the Spell screen on a pretend page (tests/helpers/fakePage.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePage, makeFakeApp, FAKE_HAND } from './helpers/fakePage.js';
import { drawingHands } from './helpers/drawingHand.js';
import { createSpellMode } from '../js/modes/spellMode.js';

/**
 * Opens Spell with a phrase and a pretend clock.
 * @param {Object} t - The test's context.
 * @param {string} phrase - What to spell.
 * @returns {{find:function, app:Object, show:function}} show(hands) plays one hand per picture.
 */
function openSpell(t, phrase) {
  let now = 1000;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => now);
  const find = installFakePage();
  const app = makeFakeApp();
  const spell = createSpellMode(app);
  spell.startPhrase(phrase);
  const show = (hands) => {
    for (const hand of hands) {
      now += 33;
      t.mock.timers.tick(33);
      spell.onFrame(hand, now);
    }
  };
  show(new Array(35).fill(null)); // wait out the get-ready pause
  return { find, app, show };
}

test('drawing a J in Spell moves on, but is never saved as progress', (t) => {
  const { find, app, show } = openSpell(t, 'JA');
  show([...drawingHands('J', 'J'), ...new Array(10).fill(null)]); // plus the pause before moving on
  assert.equal(find('spell-current-letter').textContent, 'A');
  assert.deepEqual(app.attempts, []);
});

test('a wrong drawing says what to fix and stays on the letter', (t) => {
  const { find, show } = openSpell(t, 'JA');
  show(drawingHands('J', 'line down'));
  assert.match(find('spell-hint').textContent, /curve toward your thumb side/);
  assert.equal(find('spell-hint').className, 'hint fix');
  assert.equal(find('spell-current-letter').textContent, 'J');
});

test('Spell attempts are saved as "with the picture"', (t) => {
  const { app, show } = openSpell(t, 'AB');
  app.sees = 'A';
  show(new Array(40).fill(FAKE_HAND));
  assert.deepEqual(app.attempts, [{ letter: 'A', correct: true, mode: 'spell' }]);
  assert.equal(app.helped, true);
});

test('finishing by skipping every letter is not celebrated', (t) => {
  const { find } = openSpell(t, 'AB');
  find('success-text').textContent = '';
  find('spell-skip').click();
  find('spell-skip').click();
  assert.match(find('spell-hint').textContent, /You skipped every letter/);
  assert.equal(find('spell-hint').className, 'hint');
  assert.equal(find('success-text').textContent, '', 'no "You spelled it!"');
});
