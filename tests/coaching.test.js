/**
 * coaching.test.js
 * ----------------
 * Tests the coach's advice: for every common mix-up, a hand making the wrong
 * letter must get the right correction. The hands come from our own diagrams (or, for
 * M and N, a typical real signer), and the normal ranges come from the real signers.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseReferenceFile } from '../js/reference.js';
import {
  buildLetterRanges, findCorrection, findCorrections, keepCompatible, describeCorrections,
  correctionMessage, outsideRange, findViewProblem, findProblems,
} from '../js/coaching.js';
import { MEASURE_INFO, LETTER_CHECKS, PAIR_FIXES } from '../js/coachRules.js';
import { measureHand } from '../js/measure.js';
import { STATIC_LETTERS } from '../js/letters.js';
import { LETTER_POSES } from '../js/handPoses.js';
import { featuresToPoints } from '../js/landmarks.js';
import { placeArrow } from '../js/draw.js';
import { diagramHand, poseToCamera } from './helpers/diagramHand.js';

const file = new URL('../data/reference-hands.json', import.meta.url);
const samples = parseReferenceFile(JSON.parse(readFileSync(file, 'utf8'))).samples;
const ranges = buildLetterRanges(samples);

/** In these fists the thumb is hidden or squeezed in, and our drawings can't match what MediaPipe reports. */
const DRAWN_THUMB_IS_A_GUESS = ['M', 'N'];

/**
 * Finds the most typical real hand of a letter: the one whose measurements are
 * closest to the middle of the normal ranges.
 * @param {string} letter - The letter.
 * @returns {number[][]} 21 normalized points.
 */
function typicalRealHand(letter) {
  let best = null;
  let bestScore = Infinity;
  for (const sample of samples.filter((one) => one.letter === letter)) {
    const points = featuresToPoints(sample.features);
    const measures = measureHand(points);
    let score = 0;
    for (const [measure, range] of Object.entries(ranges[letter])) {
      score += Math.abs(measures[measure] - range.middle) / (range.high - range.low);
    }
    if (score < bestScore) {
      bestScore = score;
      best = points;
    }
  }
  return best;
}

/**
 * What the coach says when someone wants one letter but makes another one perfectly.
 * @param {string} target - The letter they want.
 * @param {string} made - The letter they make.
 * @returns {Object|null} The correction.
 */
function adviceFor(target, made) {
  const points = DRAWN_THUMB_IS_A_GUESS.includes(made) ? typicalRealHand(made) : diagramHand(made);
  return findCorrection({ points }, target, made, ranges);
}

// [letter wanted, letter made, part to fix, words the advice must include]
const EXPECTED = [
  // The 15 most common mix-ups in docs/BASELINE.md:
  ['P', 'X', 'middle', /straighten your middle finger/i],
  ['R', 'U', 'crossing', /cross your fingers/i],
  ['M', 'N', 'ring', /ring finger over your thumb/i],
  ['Q', 'P', 'direction', /index finger points down/i],
  ['A', 'T', 'thumb', /side of your fist/i],
  ['P', 'Q', 'direction', /raise your index finger/i],
  ['X', 'P', 'middle', /curl your middle finger/i],
  ['N', 'M', 'ring', /only two fingers/i],
  ['X', 'D', 'index', /hook/i],
  ['U', 'R', 'crossing', /uncross/i],
  ['P', 'D', 'direction', /bend your wrist down/i],
  ['W', 'B', 'pinky', /fold your pinky down/i],
  ['D', 'O', 'index', /straighten your index finger/i],
  ['S', 'N', 'thumb', /across the front/i],
  ['T', 'N', 'thumb', /between your index and middle/i],
  // The other direction, and more classic beginner mistakes:
  ['A', 'S', 'thumb', /from the front of your fist to the side/i],
  ['S', 'A', 'thumb', /to the front/i],
  ['T', 'A', 'thumb', /tuck your thumb under your index/i],
  ['D', 'X', 'index', /straighten your index finger/i],
  ['B', 'W', 'pinky', /raise your pinky/i],
  ['O', 'C', 'thumb', /close the gap/i],
  ['C', 'O', 'thumb', /open a gap/i],
  ['V', 'U', 'spread', /apart/i],
  ['U', 'V', 'spread', /together/i],
  ['H', 'U', 'direction', /sideways, not up/i],
  ['U', 'H', 'direction', /point up, not sideways/i],
  ['G', 'H', 'middle', /curl your middle finger/i],
  ['I', 'Y', 'thumb', /fold your thumb in/i],
  ['Y', 'I', 'thumb', /out to the side/i],
  ['K', 'V', 'thumb', /touch your middle finger/i],
  ['F', 'B', 'thumb', /make a circle/i],
];

for (const [target, made, part, words] of EXPECTED) {
  test('wanted ' + target + ', made ' + made + ': the advice is about the ' + part, () => {
    const correction = adviceFor(target, made);
    assert.ok(correction, 'the coach said nothing');
    assert.equal(correction.part, part, correction.message);
    assert.match(correction.message, words);
  });
}

test('a pair fix is not used when that part is already right', () => {
  // A perfect A that k-NN misreads as S: the thumb is already on the side.
  const correction = findCorrection({ points: diagramHand('A') }, 'A', 'S', ranges);
  assert.notEqual(correction?.part, 'thumb');
});

test('the coach finds a single bent finger without knowing what letter it looks like', () => {
  const fingers = { ...LETTER_POSES.B.fingers, ring: { spread: 2, flex: [70, 85, 45] } };
  const correction = findCorrection({ points: diagramHand('B', { fingers }) }, 'B', null, ranges);
  assert.equal(correction.part, 'ring');
  assert.deepEqual(correction.fingers, ['ring']);
});

test('direction mistakes get an arrow and no red finger', () => {
  const correction = adviceFor('H', 'U');
  assert.equal(correction.arrow, 'sideways');
  assert.deepEqual(correction.fingers, []);
});

test('a palm that is edge-on is corrected before any finger', () => {
  const correction = findCorrection({ points: diagramHand('A', { view: [['y', -85]] }) }, 'A', null, ranges);
  assert.equal(correction.part, 'direction');
  assert.equal(correction.arrow, 'turn');
});

test('the coach admits it cannot see a tucked thumb, and does not mark it red', () => {
  const correction = adviceFor('N', 'A');
  assert.equal(correction.part, 'thumb');
  assert.equal(correction.sure, false);
  assert.match(correction.message, /can't see a tucked thumb/);
  assert.deepEqual(correction.fingers, []);
});

test('a hand that is cut off or far away gets advice about the picture, not a finger', () => {
  const landmarks = poseToCamera(LETTER_POSES.B);
  assert.equal(findViewProblem(landmarks), null);
  assert.equal(findViewProblem(landmarks.map((p) => ({ ...p, x: p.x + 0.45 }))).problem, 'cut-off');
  const tiny = landmarks.map((p) => ({ x: 0.5 + p.x * 0.1, y: 0.5 + p.y * 0.1, z: p.z * 0.1 }));
  assert.equal(findViewProblem(tiny).problem, 'too-far');
  const correction = findCorrection({ points: diagramHand('S'), landmarks: tiny }, 'A', 'S', ranges);
  assert.equal(correction.part, 'view');
});

test('when nothing measurable is wrong, the coach says so instead of guessing', () => {
  assert.match(correctionMessage([], 'M', 'N'), /can't tell your M from an N/);
  assert.match(correctionMessage([], 'P', 'T'), /from a T/);
  assert.match(correctionMessage([], 'M', null), /Close/);
});

test('outsideRange is 0 inside the range and counts range-widths outside it', () => {
  const range = { low: 10, middle: 15, high: 20 };
  assert.equal(outsideRange(12, range), 0);
  assert.equal(outsideRange(30, range), 1);
  assert.equal(outsideRange(5, range), -0.5);
});

test('a finger is not blamed for being off by less than real signers differ from each other', () => {
  const hand = measureHand(diagramHand('B'));
  // Give every measurement a range the hand is inside, then move one edge past the hand.
  const pretend = Object.fromEntries(Object.entries(hand).map(([name, value]) => [name, { low: value - 1, middle: value, high: value + 1 }]));
  const measure = LETTER_CHECKS.B.map((check) => check.measure ?? check).find((name) => name.startsWith('hook_'));
  const rangeEndingBelow = (widths) => ({ low: hand[measure] - 10 * (widths + 1), middle: 0, high: hand[measure] - 10 * widths });
  assert.equal(findProblems(hand, 'B', { B: { ...pretend, [measure]: rangeEndingBelow(0.9) } }).length, 0);
  assert.equal(findProblems(hand, 'B', { B: { ...pretend, [measure]: rangeEndingBelow(1.1) } }).length, 1);
});

test('the coach is never mostly silent about a letter it clearly sees is wrong', () => {
  const byLetter = Object.groupBy(samples, (sample) => sample.letter);
  const silent = [];
  for (const target of STATIC_LETTERS) {
    for (const made of STATIC_LETTERS.filter((letter) => letter !== target)) {
      const hands = byLetter[made].filter((_, i) => i % 12 === 0);
      const quiet = hands.filter((hand) => !findCorrection({ points: featuresToPoints(hand.features) }, target, made, ranges, true));
      if (quiet.length > hands.length / 2) {
        silent.push(target + ' made as ' + made);
      }
    }
  }
  assert.deepEqual(silent, []);
});

test('the worst problem comes first', () => {
  // A B with a slightly bent index and a completely curled pinky.
  const fingers = {
    ...LETTER_POSES.B.fingers, index: { spread: -2, flex: [15, 20, 15] }, pinky: { spread: 5, flex: [75, 85, 45] },
  };
  const [correction] = findProblems(measureHand(diagramHand('B', { fingers })), 'B', ranges);
  assert.equal(correction.part, 'pinky');
});

/** A finger curled into the palm, as in a fist. */
const CURLED = { spread: 0, flex: [75, 85, 45] };

/**
 * What the coach shows for a letter when some of the fingers are wrong.
 * @param {string} letter - The letter wanted.
 * @param {Object} wrongFingers - The poses to change, e.g. { ring: CURLED }.
 * @returns {{sentences:string[], fingers:string[], arrow:string|null, sure:boolean}} See describeCorrections.
 */
function shownFor(letter, wrongFingers) {
  const fingers = { ...LETTER_POSES[letter].fingers, ...wrongFingers };
  return describeCorrections(findCorrections({ points: diagramHand(letter, { fingers }) }, letter, null, ranges));
}

test('two wrong fingers are both red, and share one sentence', () => {
  const shown = shownFor('B', { index: CURLED, ring: CURLED });
  assert.deepEqual([...shown.fingers].sort(), ['index', 'ring']);
  assert.deepEqual(shown.sentences, ['Straighten your index and ring fingers.']);
});

test('different mistakes get their own numbered lines, and every red finger is mentioned', () => {
  // A V with the middle finger curled and the pinky up.
  const shown = shownFor('V', { middle: CURLED, pinky: { spread: 8, flex: [0, 0, 0] } });
  assert.deepEqual([...shown.fingers].sort(), ['middle', 'pinky']);
  assert.equal(shown.sentences.length, 2);
  for (const finger of shown.fingers) {
    assert.ok(shown.sentences.some((sentence) => sentence.includes(finger)), finger);
  }
  assert.match(correctionMessage(shown.sentences, 'V', null), /^1\. .+\n2\. .+$/);
});

test('a finger that almost no real signer holds that way is wrong, even where real signers vary a lot', () => {
  const shown = shownFor('V', { pinky: { spread: 8, flex: [0, 0, 0] } });
  assert.deepEqual(shown.fingers, ['pinky']);
  assert.match(shown.sentences[0], /curl your pinky/i);
});

test('a thumb folded across the palm is wrong in L and Y, along with the fingers', () => {
  const thumb = LETTER_POSES.B.thumb;
  for (const letter of ['L', 'Y']) {
    const points = diagramHand(letter, { fingers: LETTER_POSES.B.fingers, thumb });
    const shown = describeCorrections(findCorrections({ points }, letter, 'B', ranges, true));
    assert.ok(shown.fingers.includes('thumb') && shown.fingers.includes('ring'), letter + ': ' + shown.fingers);
  }
});

test('a curled index finger is told to straighten, not to point up', () => {
  const shown = shownFor('U', { index: CURLED, ring: { spread: 3, flex: [0, 0, 0] } });
  assert.deepEqual([...shown.fingers].sort(), ['index', 'ring']);
  assert.equal(shown.arrow, null);
});

test('one wrong finger still turns only that finger red', () => {
  assert.deepEqual(shownFor('B', { ring: CURLED }).fingers, ['ring']);
});

test('no finger gets two instructions, and turning the hand always comes on its own', () => {
  const fix = (part, fingers) => ({ part, fingers, problem: part, message: part, arrow: null, sure: true });
  const thumbTouch = fix('thumb', ['thumb', 'index']);
  const index = fix('index', ['index']);
  const pinky = fix('pinky', ['pinky']);
  const turn = fix('direction', []);
  assert.deepEqual(keepCompatible([index, thumbTouch, pinky]), [index, pinky]);
  assert.deepEqual(keepCompatible([turn, index, pinky]), [turn]);
  assert.deepEqual(keepCompatible([index, turn, pinky]), [index, pinky]);
});

test('there are never more than three sentences, and a finger without a sentence is not red', () => {
  const parts = ['thumb', 'index', 'middle', 'ring'];
  const shown = describeCorrections(parts.map((part) => ({ part, fingers: [part], problem: part, message: 'Move your ' + part + '.', arrow: null, sure: true })));
  assert.equal(shown.sentences.length, 3);
  assert.deepEqual(shown.fingers, ['thumb', 'index', 'middle']);
});

test('every rule uses a real measurement and a letter the coach knows', () => {
  const measures = Object.keys(measureHand(diagramHand('A')));
  assert.deepEqual(Object.keys(LETTER_CHECKS).sort(), [...STATIC_LETTERS].sort());
  for (const checks of Object.values(LETTER_CHECKS)) {
    for (const check of checks) {
      assert.ok(MEASURE_INFO[check.measure ?? check], JSON.stringify(check));
    }
  }
  for (const [target, bySeen] of Object.entries(PAIR_FIXES)) {
    for (const [seen, fixes] of Object.entries(bySeen)) {
      assert.ok(STATIC_LETTERS.includes(target) && STATIC_LETTERS.includes(seen) && target !== seen, target + seen);
      for (const fix of fixes) {
        assert.ok(measures.includes(fix.measure) && MEASURE_INFO[fix.measure], target + seen + ' uses ' + fix.measure);
        assert.ok(fix.message.length <= 110, target + seen + ': too long to read while signing');
      }
    }
  }
});

test('the video arrow points up, down, or toward the other hand', () => {
  const pixels = poseToCamera(LETTER_POSES.B).map((p) => [p.x * 640, p.y * 480]);
  const picture = { width: 640, height: 480 };
  const up = placeArrow(pixels, 'up', false, picture);
  assert.ok(up.to[1] < up.from[1]);
  assert.ok(placeArrow(pixels, 'sideways', false, picture).to[0] > up.from[0]);
  assert.ok(placeArrow(pixels, 'sideways', true, picture).to[0] < up.from[0], 'mirrored for a left hand');
});

test('the video arrow stays inside the picture, even for a hand near the edge', () => {
  const pixels = poseToCamera(LETTER_POSES.B).map((p) => [p.x * 640 + 280, p.y * 480]);
  const { to } = placeArrow(pixels, 'sideways', false, { width: 640, height: 480 });
  assert.ok(to[0] < 640 * 0.9, String(to[0]));
});

test('an open hand where a fist belongs: curl the fingers first, before any thumb advice', () => {
  for (const letter of ['A', 'E', 'M', 'N', 'S', 'T']) {
    const correction = findCorrection({ points: diagramHand('B') }, letter, 'B', ranges);
    assert.equal(correction.message, 'Curl all four fingers down.', letter);
    assert.deepEqual(correction.fingers, ['index', 'middle', 'ring', 'pinky']);
  }
});

test('real signers making a correct fist are almost never told to curl all four fingers', () => {
  for (const letter of ['A', 'E', 'M', 'N', 'S', 'T']) {
    const hands = samples.filter((sample) => sample.letter === letter);
    const told = hands.filter((sample) => {
      const correction = findCorrection({ points: featuresToPoints(sample.features) }, letter, null, ranges);
      return correction?.problem === 'open-hand';
    });
    assert.ok(told.length / hands.length < 0.05, letter + ': ' + told.length + ' of ' + hands.length);
  }
});
