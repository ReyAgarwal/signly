/**
 * evaluate-coaching.mjs
 * ---------------------
 * Tests the ADVICE, not the recognition: when someone makes the wrong letter,
 * does the coach name the right thing to fix?
 *
 * We can't film mistakes for every pair, but we have something close: a real
 * signer's correct S is exactly what a wrong A looks like when the thumb is in
 * front. So for each mix-up, we take real hands of the WRONG letter, pretend the
 * user was asked for the RIGHT one, and check which part the coach blames.
 *
 * It also checks the opposite: when a real signer makes the letter CORRECTLY but
 * the coach misreads it, how often does it still blame something?
 *
 * And it checks EVERY wrong letter, not only the common mix-ups: how often does the coach have
 * nothing to say about a hand that's clearly wrong?
 *
 * To be fair, the signer being tested is always left out of the coach's data.
 *
 * Run with: node tools/evaluate-coaching.mjs   (about 20 seconds)
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseReferenceFile } from '../js/reference.js';
import { featuresToPoints } from '../js/landmarks.js';
import { allFingerBends } from '../js/bends.js';
import { recognitionNumbers } from '../js/features.js';
import { buildKnowledge, classify, MIN_CONFIDENCE } from '../js/classifier.js';
import { measureHand } from '../js/measure.js';
import { buildLetterRanges, findCorrection } from '../js/coaching.js';
import { MISS_CONFIDENCE } from '../js/progress.js';
import { STATIC_LETTERS } from '../js/letters.js';

/**
 * The 15 most common mix-ups from docs/BASELINE.md, as [letter wanted, letter seen,
 * parts that are correct to mention]. The parts come from how the letters are
 * defined (js/letters.js), not from what the coach happens to say.
 */
export const COMMON_MIXUPS = [
  ['P', 'X', ['middle', 'index', 'direction']],
  ['R', 'U', ['crossing']],
  ['M', 'N', ['ring', 'thumb']],
  ['Q', 'P', ['direction', 'middle']],
  ['A', 'T', ['thumb']],
  ['P', 'Q', ['direction', 'middle', 'index']],
  ['X', 'P', ['index', 'middle', 'direction']],
  ['N', 'M', ['ring', 'thumb']],
  ['X', 'D', ['index']],
  ['U', 'R', ['crossing']],
  ['P', 'D', ['direction', 'middle']],
  ['W', 'B', ['pinky', 'spread', 'thumb']],
  ['D', 'O', ['index']],
  ['S', 'N', ['thumb', 'index', 'middle']],
  ['T', 'N', ['thumb', 'middle']],
];

/**
 * The hint the app gave before coaching.js: whichever finger's total bend was
 * furthest from average, if it was off by 30 degrees or more. Kept for comparison.
 * @param {Object<string, number>} bends - The user's bend per finger.
 * @param {Object<string, number>} average - The target letter's average bends.
 * @returns {string|null} The finger it would blame.
 */
function oldHint(bends, average) {
  let worst = null;
  for (const finger of Object.keys(bends)) {
    const off = Math.abs(bends[finger] - average[finger]);
    if (off >= 30 && (worst === null || off > Math.abs(bends[worst] - average[worst]))) {
      worst = finger;
    }
  }
  return worst;
}

/**
 * Averages each finger's bend over many hands of each letter.
 * @param {Array<{letter:string, bends:Object}>} hands - Prepared hands.
 * @returns {Object<string, Object<string, number>>} letter -> finger -> average degrees.
 */
function averageBendsByLetter(hands) {
  const averages = {};
  for (const letter of new Set(hands.map((hand) => hand.letter))) {
    const same = hands.filter((hand) => hand.letter === letter);
    averages[letter] = {};
    for (const finger of Object.keys(same[0].bends)) {
      averages[letter][finger] = same.reduce((sum, hand) => sum + hand.bends[finger], 0) / same.length;
    }
  }
  return averages;
}

/**
 * Runs the whole check.
 * @returns {{pairs:Array<Object>, misread:{total:number, oldBlamed:number, newBlamed:number},
 *   silent:Object<string, {total:number, quiet:number}>}} The counts. silent.DM = wanted D, made M.
 */
export function evaluateCoaching() {
  const file = fileURLToPath(new URL('../data/reference-hands.json', import.meta.url));
  const samples = parseReferenceFile(JSON.parse(readFileSync(file, 'utf8'))).samples;
  const hands = samples.map((sample) => {
    const points = featuresToPoints(sample.features);
    return { ...sample, points, bends: allFingerBends(points), numbers: recognitionNumbers(points) };
  });
  const pairs = COMMON_MIXUPS.map(([target, seen, parts]) => ({ target, seen, parts, total: 0, oldRight: 0, newRight: 0, quiet: 0, said: {} }));
  const misread = { total: 0, oldBlamed: 0, newBlamed: 0 };
  const silent = {};

  for (const group of new Set(hands.map((hand) => hand.group))) {
    const others = hands.filter((hand) => hand.group !== group);
    const ranges = buildLetterRanges(others);
    const averages = averageBendsByLetter(others);
    const knowledge = buildKnowledge(others.map((hand) => ({ letter: hand.letter, group: hand.group, features: hand.numbers })));
    const mine = hands.filter((hand) => hand.group === group);

    for (const pair of pairs) {
      for (const hand of mine.filter((one) => one.letter === pair.seen)) {
        const fix = findCorrection({ points: hand.points }, pair.target, pair.seen, ranges, true);
        const old = oldHint(hand.bends, averages[pair.target]);
        pair.total += 1;
        pair.oldRight += pair.parts.includes(old) ? 1 : 0;
        pair.newRight += fix && pair.parts.includes(fix.part) ? 1 : 0;
        pair.quiet += fix ? 0 : 1;
        const words = fix ? fix.part : 'nothing';
        pair.said[words] = (pair.said[words] ?? 0) + 1;
      }
    }
    for (const hand of mine) {
      const guess = classify(hand.numbers, knowledge);
      for (const target of STATIC_LETTERS.filter((letter) => letter !== hand.letter && letter !== guess.letter)) {
        const seen = guess.confidence >= MIN_CONFIDENCE ? guess.letter : null;
        const fix = findCorrection({ points: hand.points }, target, seen, ranges, guess.confidence >= MISS_CONFIDENCE);
        const name = target + hand.letter;
        silent[name] = silent[name] ?? { total: 0, quiet: 0 };
        silent[name].total += 1;
        silent[name].quiet += fix ? 0 : 1;
      }
      if (guess.letter === hand.letter) {
        continue;
      }
      misread.total += 1;
      misread.oldBlamed += oldHint(hand.bends, averages[hand.letter]) ? 1 : 0;
      // Like the app (liveCoach.js), don't use a guess that has too few votes.
      const seen = guess.confidence >= MIN_CONFIDENCE ? guess.letter : null;
      misread.newBlamed += findCorrection({ points: hand.points }, hand.letter, seen, ranges, guess.confidence >= MISS_CONFIDENCE) ? 1 : 0;
    }
  }
  return { pairs, misread, silent };
}

/**
 * Writes a share as a percent.
 * @param {number} part - How many.
 * @param {number} whole - Out of how many.
 * @returns {string} For example "87%".
 */
function percent(part, whole) {
  return Math.round((part / whole) * 100) + '%';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pairs, misread, silent } = evaluateCoaching();
  console.log('Does the coach blame the right part?  (real hands of the wrong letter, signer left out)\n');
  console.log('Wanted  Seen   Hands   Old hint   New coach   Says nothing');
  for (const pair of pairs) {
    console.log('  ' + pair.target + '      ' + pair.seen + '   ' + String(pair.total).padStart(6)
      + percent(pair.oldRight, pair.total).padStart(11) + percent(pair.newRight, pair.total).padStart(12)
      + percent(pair.quiet, pair.total).padStart(15) + (process.argv.includes('--details') ? '   ' + JSON.stringify(pair.said) : ''));
  }
  const mean = (key) => Math.round(pairs.reduce((sum, pair) => sum + pair[key] / pair.total, 0) / pairs.length * 100) + '%';
  console.log('\nAverage over the 15 pairs:  old hint ' + mean('oldRight') + ', new coach ' + mean('newRight'));
  console.log('\nCorrect signs that the coach misread (' + misread.total + ' hands): it blamed something in '
    + percent(misread.oldBlamed, misread.total) + ' (old hint) and ' + percent(misread.newBlamed, misread.total) + ' (new coach).');
  const all = Object.values(silent);
  const add = (key) => all.reduce((sum, one) => sum + one[key], 0);
  console.log('\nEvery wrong letter (' + all.length + ' combinations): the coach had nothing to say about '
    + (100 * add('quiet') / add('total')).toFixed(1) + '% of the hands. Combinations where it was mostly silent: '
    + all.filter((one) => one.quiet > one.total / 2).length + '.');
}
