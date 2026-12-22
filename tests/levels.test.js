/**
 * levels.test.js
 * --------------
 * Tests for letter levels, fading help, reviews, and the daily plan (js/levels.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studyLetter, helpFor, planDaily, studyAll, stageProgress, learnedFingers, STAGES } from '../js/levels.js';
import { LEARNING_ORDER, STATIC_LETTERS } from '../js/letters.js';

/**
 * Makes attempts at one letter on one day.
 * @param {string} letter - The letter.
 * @param {number} day - Day of March 2026.
 * @param {string} results - One character per try: "P" = correct with the picture showing,
 *   "C" = correct without it, "x" = a miss.
 * @returns {Array<Object>} The attempts.
 */
function tries(letter, day, results) {
  return [...results].map((result, i) => ({
    letter, correct: result !== 'x', helped: result === 'P', mode: 'learn', time: new Date(2026, 2, day, 15, i).getTime(),
  }));
}

/** @returns {number} A time on a day of March 2026. */
const on = (day) => new Date(2026, 2, day, 18).getTime();

test('levels go from new to learning to solid to mastered', () => {
  assert.equal(studyLetter([]).level, 'new');
  assert.equal(studyLetter(tries('B', 1, 'P')).level, 'learning');
  assert.equal(studyLetter(tries('B', 1, 'PPCC')).level, 'learning');
  assert.equal(studyLetter(tries('B', 1, 'PPCCC')).level, 'solid');
  assert.equal(studyLetter([...tries('B', 1, 'CCC'), ...tries('B', 2, 'C')]).level, 'mastered');
});

test('each correct sign colors in one finger, and a full hand means the letter is solid', () => {
  const fingers = (results) => learnedFingers(studyLetter(tries('B', 1, results)));
  assert.deepEqual(fingers(''), []);
  assert.deepEqual(fingers('P'), ['thumb']);
  assert.deepEqual(fingers('PP'), ['thumb', 'index']);
  assert.deepEqual(fingers('PPPP'), ['thumb', 'index'], 'copying more never colors in more');
  assert.deepEqual(fingers('PPC'), ['thumb', 'index', 'middle']);
  assert.equal(fingers('PPCCC').length, 5);
  assert.equal(studyLetter(tries('B', 1, 'PPCCC')).level, 'solid');
  assert.equal(fingers('CCC').length, 5, 'learned in Challenge, with no picture');
  assert.deepEqual(fingers('PPCxx'), [], 'two misses in a row start the hand over');
});

test('the stages go: copy it, remember it, keep it, done', () => {
  const stage = (attempts) => stageProgress(studyLetter(attempts)).current;
  assert.equal(STAGES[stage([])].name, 'Copy it');
  assert.equal(STAGES[stage(tries('B', 1, 'PP'))].name, 'Remember it');
  assert.equal(STAGES[stage(tries('B', 1, 'PPCCC'))].name, 'Keep it');
  assert.equal(stage([...tries('B', 1, 'PPCCC'), ...tries('B', 2, 'C')]), STAGES.length);
});

test('the stage always matches the help that is showing', () => {
  const helpInStage = ['picture', 'steps', 'letter', 'letter'];
  for (const results of ['', 'P', 'C', 'PP', 'PPC', 'PPCC', 'PPCCC', 'CCC', 'PPxC', 'PPCxx', 'CP']) {
    const study = studyLetter(tries('B', 1, results));
    assert.equal(helpFor(study), helpInStage[stageProgress(study).current], results);
  }
});

test('signing with the picture showing never makes a letter solid', () => {
  assert.equal(studyLetter(tries('B', 1, 'PPPPPPPPPP')).level, 'learning');
});

test('attempts saved by older versions count as having had the picture', () => {
  const old = tries('B', 1, 'CCCC').map(({ helped, ...rest }) => rest);
  assert.equal(studyLetter(old).level, 'learning');
});

test('practicing more on the same day does not make a letter mastered', () => {
  assert.equal(studyLetter(tries('B', 1, 'CCCCCCCC')).level, 'solid');
});

test('one slip is forgiven, but two misses in a row send a letter back to learning', () => {
  const solid = tries('B', 1, 'CCC');
  assert.equal(studyLetter([...solid, ...tries('B', 2, 'x')]).level, 'solid');
  assert.equal(studyLetter([...solid, ...tries('B', 2, 'xx')]).level, 'learning');
  assert.equal(studyLetter([...solid, ...tries('B', 2, 'xxPPCCC')]).level, 'solid', 'and it can be earned back');
});

test('help fades: picture, then steps, then only the letter', () => {
  assert.equal(helpFor(studyLetter([])), 'picture');
  assert.equal(helpFor(studyLetter(tries('B', 1, 'P'))), 'picture');
  assert.equal(helpFor(studyLetter(tries('B', 1, 'PP'))), 'steps');
  assert.equal(helpFor(studyLetter(tries('B', 1, 'PPCCC'))), 'letter');
  assert.equal(helpFor(studyLetter(tries('B', 1, 'PPCCCxx'))), 'picture', 'forgotten letters get the picture back');
});

test('reviews get further apart: 1 day, then 3, then 7', () => {
  const first = tries('B', 1, 'CCC');
  assert.equal(studyLetter(first).dueDay, '2026-03-02');
  const second = [...first, ...tries('B', 2, 'C')];
  assert.equal(studyLetter(second).dueDay, '2026-03-05');
  assert.equal(studyLetter([...second, ...tries('B', 3, 'C')]).dueDay, '2026-03-05', 'early practice does not move the review');
  assert.equal(studyLetter([...second, ...tries('B', 5, 'C')]).dueDay, '2026-03-12');
});

test('a brand-new user starts with the first three letters', () => {
  const plan = planDaily([], LEARNING_ORDER, on(1));
  assert.deepEqual(plan.letters, LEARNING_ORDER.slice(0, 3));
  assert.equal(plan.fresh.length, 3);
});

test('the daily plan mixes due letters, weak letters, and one new letter', () => {
  const attempts = [
    ...tries('B', 1, 'CCC'), // due on day 2
    ...tries('L', 5, 'CCC'), // solid today, due tomorrow
    ...tries('W', 5, 'Px'), // weak
    ...tries('Y', 1, 'CCC'), ...tries('Y', 2, 'C'), ...tries('Y', 5, 'C'), // not due until day 12
  ];
  const plan = planDaily(attempts, LEARNING_ORDER, on(5));
  assert.deepEqual(plan.due, ['B']);
  assert.deepEqual(plan.weak, ['W']);
  assert.equal(plan.fresh.length, 1);
  assert.deepEqual([...plan.letters].sort(), ['B', 'W', plan.fresh[0]].sort());
});

test('the daily plan never gets too long, and never repeats a letter', () => {
  const attempts = STATIC_LETTERS.flatMap((letter) => tries(letter, 1, 'Px'));
  const plan = planDaily(attempts, LEARNING_ORDER, on(9));
  assert.ok(plan.letters.length <= 8);
  assert.equal(new Set(plan.letters).size, plan.letters.length);
});

test('when nothing is due, weak, or new, the plan still has letters to keep fresh', () => {
  const attempts = STATIC_LETTERS.flatMap((letter) => tries(letter, 1, 'CCC'));
  assert.ok(planDaily(attempts, LEARNING_ORDER, on(1)).letters.length >= 3);
});

test('studyAll sorts the attempts by letter', () => {
  const all = studyAll([...tries('B', 1, 'CCC'), ...tries('L', 1, 'P')]);
  assert.equal(all.B.level, 'solid');
  assert.equal(all.L.level, 'learning');
  assert.equal(all.A.level, 'new');
});

test('the learning order has every letter once', () => {
  assert.deepEqual([...LEARNING_ORDER].sort(), STATIC_LETTERS);
});
