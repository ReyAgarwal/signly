/**
 * evaluate.mjs
 * ------------
 * The full accuracy report for the coach. Every accuracy number we publish
 * should come from this script, so anyone can check it:
 *
 *     node tools/evaluate.mjs        (or: npm run evaluate)
 *
 * It uses the "leave one group out" test. A GROUP is one person or one set
 * of recordings in data/reference-hands.json. For each group, we hide all of
 * its hands and recognize them using only the other groups' hands. Unlike the
 * quick test inside the app (10 signs per letter per group), this uses EVERY hand.
 *
 * Words used in the report:
 *   right        the letter with the most votes is the correct letter
 *   sure         the letter won at least half the vote AND the hand is close enough to
 *                real hands (classifier.js calls this "accepted"). The app ignores a guess
 *                that isn't sure, so this is what a user would really see.
 *   false reject a correct sign the app would NOT accept (wrong or not sure)
 *   false accept a DIFFERENT letter's sign that the app would accept as this one
 *   macro        average the groups' scores, so a small group counts as much
 *                as a big one
 *
 * It also runs a harder test: hide a whole DATASET. Dataset 2's three groups may
 * include the same person, so hiding one of them might not hide that person.
 * Hiding all of dataset 2 does.
 *
 * It also checks hands that should NOT be accepted: random poses, and letters the
 * coach was never shown.
 *
 * One warning: some settings were chosen with this same test, so these scores may be
 * a little higher than for a truly new person. tools/tune.mjs measures how much.
 */

import { readFileSync } from 'node:fs';
import { parseReferenceFile } from '../js/reference.js';
import { featuresToPoints } from '../js/landmarks.js';
import { recognitionNumbers } from '../js/features.js';
import { buildKnowledge, classify, evaluateUnseenPeople, listConfusions } from '../js/classifier.js';
import { makeRandomHands } from './random-hands.mjs';

/** How many random poses to try. */
const RANDOM_HANDS = 1000;

/** In the hidden-letter test, check every 4th hand (it's slow, because the coach is rebuilt each time). */
const HIDDEN_LETTER_STEP = 4;

/**
 * Finds which dataset a group belongs to.
 * @param {string} group - For example "ds1-person2".
 * @returns {string} "ds1" or "ds2".
 */
const datasetOf = (group) => group.slice(0, 3);

/** How many mix-ups to list. */
const CONFUSIONS_TO_SHOW = 15;

/**
 * Loads the real signers' hands as k-NN samples.
 * @returns {Array<{letter:string, group:string, features:number[]}>} The samples.
 */
export function loadSamples() {
  const file = JSON.parse(readFileSync(new URL('../data/reference-hands.json', import.meta.url), 'utf8'));
  return parseReferenceFile(file).samples.map((sample) => ({
    letter: sample.letter,
    group: sample.group,
    features: recognitionNumbers(featuresToPoints(sample.features)),
  }));
}

/**
 * Recognizes every hand using only the OTHER groups' hands.
 * @param {Array<{letter:string, group:string, features:number[]}>} samples - All samples.
 * @param {function(string):string} hideTogether - Turns a group's name into the name of
 *   the set that gets hidden with it. Normally each group is hidden by itself.
 * @returns {Array<{group:string, actual:string, guess:string, sure:boolean}>} One result per hand.
 */
export function guessEveryHand(samples, hideTogether = (group) => group) {
  const results = [];
  for (const hiddenSet of new Set(samples.map((sample) => hideTogether(sample.group)))) {
    const others = buildKnowledge(samples.filter((sample) => hideTogether(sample.group) !== hiddenSet));
    for (const sample of samples.filter((s) => hideTogether(s.group) === hiddenSet)) {
      const guess = classify(sample.features, others);
      results.push({ group: sample.group, actual: sample.letter, guess: guess.letter, sure: guess.accepted });
    }
  }
  return results;
}

/**
 * Counts how one set of results went.
 * @param {Array<{actual:string, guess:string, sure:boolean}>} results - Some results.
 * @returns {{total:number, right:number, sureAndRight:number, sureAndWrong:number, notSure:number}}
 *   How many hands, and the FRACTION (0 to 1) with each outcome.
 */
export function summarize(results) {
  const fraction = (test) => results.filter(test).length / results.length;
  return {
    total: results.length,
    right: fraction((r) => r.guess === r.actual),
    sureAndRight: fraction((r) => r.sure && r.guess === r.actual),
    sureAndWrong: fraction((r) => r.sure && r.guess !== r.actual),
    notSure: fraction((r) => !r.sure),
  };
}

/**
 * Of all the hands that are NOT this letter, how many would the app accept as it?
 * @param {Array<{actual:string, guess:string, sure:boolean}>} results - All results.
 * @param {string} letter - The letter.
 * @returns {number} The fraction, 0 to 1.
 */
export function falseAcceptRate(results, letter) {
  const otherLetters = results.filter((r) => r.actual !== letter);
  return otherLetters.filter((r) => r.sure && r.guess === letter).length / otherLetters.length;
}

/**
 * Averages a list of numbers.
 * @param {number[]} numbers - The numbers.
 * @returns {number} Their average.
 */
export function average(numbers) {
  return numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
}

/**
 * How many random hand poses would the app accept as some letter?
 * @param {Array<Object>} samples - All samples.
 * @returns {number} The fraction, 0 to 1.
 */
function randomAcceptRate(samples) {
  const knowledge = buildKnowledge(samples);
  const hands = makeRandomHands(RANDOM_HANDS);
  return hands.filter((points) => classify(recognitionNumbers(points), knowledge).accepted).length / hands.length;
}

/**
 * Takes one letter at a time away from the coach. How often does it accept that
 * letter's hands as some OTHER letter? (The signer is left out too.) This is a hard
 * test, because most letters have a look-alike.
 * @param {Array<Object>} samples - All samples.
 * @returns {number} The fraction, 0 to 1.
 */
function hiddenLetterAcceptRate(samples) {
  let accepted = 0;
  let total = 0;
  for (const letter of new Set(samples.map((sample) => sample.letter))) {
    for (const group of new Set(samples.map((sample) => sample.group))) {
      const knowledge = buildKnowledge(samples.filter((s) => s.letter !== letter && s.group !== group));
      const hands = samples.filter((s) => s.letter === letter && s.group === group);
      for (let i = 0; i < hands.length; i += HIDDEN_LETTER_STEP) {
        accepted += classify(hands[i].features, knowledge).accepted ? 1 : 0;
        total += 1;
      }
    }
  }
  return accepted / total;
}

/**
 * Lists the most common mix-ups.
 * @param {Array<{actual:string, guess:string}>} results - All results.
 * @returns {Array<{actual:string, predicted:string, count:number}>} Most common first.
 */
export function topConfusions(results) {
  const table = {};
  for (const { actual, guess } of results) {
    table[actual] = table[actual] ?? {};
    table[actual][guess] = (table[actual][guess] ?? 0) + 1;
  }
  return listConfusions(table).slice(0, CONFUSIONS_TO_SHOW);
}

/**
 * Writes a fraction as a percent, lined up on the right.
 * @param {number} fraction - 0 to 1.
 * @returns {string} For example " 76.3%".
 */
function percent(fraction) {
  return ((fraction * 100).toFixed(1) + '%').padStart(6);
}

/**
 * Prints one row of a table that uses summarize()'s columns.
 * @param {string} name - The row's name.
 * @param {Object} s - From summarize().
 * @returns {void}
 */
function printRow(name, s) {
  console.log(name.padEnd(16) + String(s.total).padStart(6) + '   ' + percent(s.right) + '       '
    + percent(s.sureAndRight) + '       ' + percent(s.sureAndWrong) + '   ' + percent(s.notSure));
}

/**
 * Runs the whole test and prints the report.
 * @returns {void}
 */
function main() {
  const samples = loadSamples();
  const results = guessEveryHand(samples);
  const groups = [...new Set(results.map((r) => r.group))].sort();
  const letters = [...new Set(results.map((r) => r.actual))].sort();
  const groupScores = groups.map((group) => summarize(results.filter((r) => r.group === group)));

  console.log('ACCURACY BY GROUP (every hand, leave one group out)\n');
  console.log('group            hands    right   sure+right   sure+wrong  not sure');
  groups.forEach((group, i) => printRow(group, groupScores[i]));
  printRow('all hands', summarize(results));

  console.log('\nAVERAGES OF "RIGHT"\n');
  console.log('macro, all ' + groups.length + ' groups     ' + percent(average(groupScores.map((s) => s.right))));
  for (const dataset of ['ds1', 'ds2']) {
    const scores = groupScores.filter((_, i) => datasetOf(groups[i]) === dataset);
    console.log('macro, ' + dataset + ' (' + scores.length + ' groups)   ' + percent(average(scores.map((s) => s.right))));
  }
  const quick = evaluateUnseenPeople(samples, { testPerLetterPerGroup: 10 });
  console.log('the app\'s quick test   ' + percent(quick.accuracy) + '  (' + quick.total + ' hands, at most 10 per letter per group)');

  console.log('\nHARDER TEST: HIDE A WHOLE DATASET\n');
  console.log('hidden           hands    right   sure+right   sure+wrong  not sure');
  const harder = guessEveryHand(samples, datasetOf);
  for (const dataset of ['ds1', 'ds2']) {
    printRow('all of ' + dataset, summarize(harder.filter((r) => datasetOf(r.group) === dataset)));
  }

  console.log('\nACCURACY BY LETTER\n');
  console.log('letter  hands    right   false reject   false accept');
  for (const letter of letters) {
    const s = summarize(results.filter((r) => r.actual === letter));
    console.log(letter.padEnd(6) + String(s.total).padStart(7) + '   ' + percent(s.right) + '         '
      + percent(1 - s.sureAndRight) + '         ' + percent(falseAcceptRate(results, letter)));
  }

  console.log('\nHANDS THAT SHOULD NOT BE ACCEPTED\n');
  console.log('random poses accepted as a letter:             ' + percent(randomAcceptRate(samples)));
  console.log('letters it was never shown, accepted as another:' + percent(hiddenLetterAcceptRate(samples)));

  console.log('\nTOP ' + CONFUSIONS_TO_SHOW + ' MIX-UPS\n');
  console.log('signed -> guessed   times   share of that letter\'s hands');
  for (const { actual, predicted, count } of topConfusions(results)) {
    const handsOfLetter = results.filter((r) => r.actual === actual).length;
    console.log('   ' + actual + '   ->   ' + predicted + String(count).padStart(12) + '   ' + percent(count / handsOfLetter));
  }
}

// Only run the report when this file is started directly (not when a test imports it).
if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  main();
}
