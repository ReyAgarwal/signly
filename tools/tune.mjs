/**
 * tune.mjs
 * --------
 * Is our accuracy score honest, or did we just pick the settings that happen to
 * work best on these exact people?
 *
 * If you try 8 settings on a group and report the best score, you've cheated a little:
 * the group helped choose the settings. NESTED VALIDATION fixes that:
 *
 *   For each group (the "final exam"):
 *     1. Put it away. Nobody looks at it.
 *     2. Using only the other 5 groups, try every setting. (Hide each of the 5 in turn.)
 *     3. Take the setting that won, and only now test it on the group we put away.
 *
 * The average of those final exams is a fair score. If it's close to the score from
 * evaluate.mjs, choosing the settings didn't inflate it by much.
 *
 * What this can't fix: the idea of a second look, and the 86 numbers themselves, were also
 * chosen by people who had seen this data.
 *
 * Run with: node tools/tune.mjs   (about 30 seconds)
 */

import { buildKnowledge, classify } from '../js/classifier.js';
import { average, loadSamples } from './evaluate.mjs';

/** Every setting to try: how many neighbors vote, and whether to take a second look. */
const SETTINGS = [];
for (const useSecondLook of [false, true]) {
  for (const k of [3, 5, 9, 15]) {
    SETTINGS.push({ k, useSecondLook });
  }
}

/** When comparing settings, this many hands per letter per group is enough. */
const HANDS_PER_LETTER = 4;

/**
 * Describes a setting in words.
 * @param {{k:number, useSecondLook:boolean}} setting - The setting.
 * @returns {string} For example "k = 9, second look".
 */
const describe = ({ k, useSecondLook }) => 'k = ' + k + (useSecondLook ? ', second look' : ', one look');

/**
 * Finds the share of hands recognized correctly.
 * @param {Array<Object>} hands - Hands to test.
 * @param {Object} knowledge - From buildKnowledge.
 * @param {{k:number, useSecondLook:boolean}} setting - The setting.
 * @returns {number} 0 to 1.
 */
function score(hands, knowledge, { k, useSecondLook }) {
  return hands.filter((hand) => classify(hand.features, knowledge, k, useSecondLook).letter === hand.letter).length / hands.length;
}

/**
 * Takes a few evenly spread hands of each letter.
 * @param {Array<Object>} hands - One group's hands.
 * @returns {Array<Object>} The smaller list.
 */
function pickSome(hands) {
  const byLetter = Object.groupBy(hands, (hand) => hand.letter);
  return Object.values(byLetter).flatMap((same) => {
    const step = Math.max(1, Math.floor(same.length / HANDS_PER_LETTER));
    return same.filter((_, i) => i % step === 0).slice(0, HANDS_PER_LETTER);
  });
}

const samples = loadSamples();
const groups = [...new Set(samples.map((sample) => sample.group))].sort();
const finalScores = [];
const oldScores = [];

console.log('NESTED VALIDATION\n');
console.log('put away          setting chosen without it     score on it');
for (const exam of groups) {
  const others = groups.filter((group) => group !== exam);
  const innerScores = SETTINGS.map(() => []);
  for (const inner of others) {
    const knowledge = buildKnowledge(samples.filter((s) => s.group !== exam && s.group !== inner));
    const hands = pickSome(samples.filter((s) => s.group === inner));
    SETTINGS.forEach((setting, i) => innerScores[i].push(score(hands, knowledge, setting)));
  }
  const averages = innerScores.map(average);
  const chosen = SETTINGS[averages.indexOf(Math.max(...averages))];

  const knowledge = buildKnowledge(samples.filter((s) => s.group !== exam));
  const examHands = samples.filter((s) => s.group === exam);
  finalScores.push(score(examHands, knowledge, chosen));
  oldScores.push(score(examHands, knowledge, { k: 5, useSecondLook: false }));
  console.log(exam.padEnd(18) + describe(chosen).padEnd(30) + (finalScores.at(-1) * 100).toFixed(1) + '%');
}
console.log('\nfair average:                                   ' + (average(finalScores) * 100).toFixed(1) + '%');
console.log('same test, 5 neighbors and only one look:       ' + (average(oldScores) * 100).toFixed(1) + '%');
