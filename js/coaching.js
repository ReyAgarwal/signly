/**
 * coaching.js
 * -----------
 * Decides the ONE thing to tell the user to fix. This is the heart of Signly.
 *
 * How it works:
 *   1. BEFORE ANYONE SIGNS: measure all ~6,000 real signers' hands (measure.js) and
 *      remember, for each letter, the range most of them fall in. For example,
 *      "in an A, the thumb tip is 0.1 to 0.4 palms out to the side."
 *   2. CAN I SEE IT? If the hand is cut off, tiny, or edge-on, say that. Blaming a
 *      finger would be a guess.
 *   3. DO I KNOW THIS MIX-UP? If k-NN sees a specific wrong letter, look up the fix
 *      in PAIR_FIXES (target A, seen S: "Move your thumb from the front to the side").
 *      Only use it if the measurement agrees.
 *   4. OTHERWISE, check the measurements that matter for the letter (LETTER_CHECKS)
 *      and pick the one that's furthest outside the real signers' range.
 *   5. STILL NOTHING, BUT IT'S CLEARLY ANOTHER LETTER? Compare the hand with a typical hand
 *      of both letters, and name the biggest difference.
 *   6. NOTHING AT ALL? Say so honestly instead of making something up.
 *
 * Pure logic, so it can be unit tested in Node.
 */

import { WRIST, MIDDLE_KNUCKLE, featuresToPoints, distance3d } from './landmarks.js';
import { measureHand } from './measure.js';
import { MEASURE_INFO, LETTER_CHECKS, PAIR_FIXES, HIDDEN_THUMB_LETTERS, FIST_LETTERS } from './coachRules.js';

/** A letter's range goes from the 10th to the 90th percentile, so one odd sample can't stretch it. */
const RANGE_EDGE = 0.1;

/**
 * How far outside the range a measurement must be before we mention it, as a
 * share of the range's width. 1 means "off by as much as real signers differ from
 * each other." With a smaller number, the coach blames more signs that are fine.
 */
export const MIN_SEVERITY = 1;

/** The first check for a letter counts this much more than the last one. */
const FIRST_CHECK_BONUS = 0.5;

/** If the palm is less than this tall in the picture (0 to 1), the hand is too far away to read. */
const MIN_PALM_IN_PICTURE = 0.08;

/** A palm facing less than this toward the camera is edge-on, so fingers hide each other. */
const EDGE_ON_PALM = 0.3;

/** If most real signers face the camera at least this much for a letter, an edge-on hand is a problem. */
const FACES_CAMERA = 0.5;

// ---------- Learning the normal ranges from the real signers ----------

/**
 * Finds the value a certain share of the way through a sorted list.
 * @param {number[]} sorted - Numbers from smallest to largest.
 * @param {number} share - 0 = smallest, 0.5 = middle, 1 = largest.
 * @returns {number} The value there.
 */
function valueAt(sorted, share) {
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

/**
 * Finds the normal range of every measurement for every letter.
 * @param {Array<{letter:string, features:number[]}>} samples - The real signers' hands.
 * @returns {Object<string, Object<string, {low:number, middle:number, high:number}>>}
 *   For example ranges.A.thumbAcross = { low: 0.11, middle: 0.26, high: 0.43 }.
 */
export function buildLetterRanges(samples) {
  const measuresByLetter = {};
  for (const sample of samples) {
    measuresByLetter[sample.letter] = measuresByLetter[sample.letter] ?? [];
    measuresByLetter[sample.letter].push(measureHand(featuresToPoints(sample.features)));
  }

  const ranges = {};
  for (const [letter, hands] of Object.entries(measuresByLetter)) {
    ranges[letter] = {};
    for (const measure of Object.keys(MEASURE_INFO)) {
      const sorted = hands.map((hand) => hand[measure]).sort((first, second) => first - second);
      ranges[letter][measure] = {
        low: valueAt(sorted, RANGE_EDGE),
        middle: valueAt(sorted, 0.5),
        high: valueAt(sorted, 1 - RANGE_EDGE),
      };
    }
  }
  return ranges;
}

// ---------- Making a correction ----------

/**
 * Builds the correction the screens use.
 * @param {string} target - The letter the user is trying to make.
 * @param {string} measure - Which measurement is off, e.g. "thumbAcross".
 * @param {boolean} tooLow - True if the user's number is too small, false if too big.
 * @param {{message?:string, arrow?:string}} custom - Replaces the general message or arrow.
 * @param {number} severity - How far off it is (bigger = worse).
 * @returns {{part:string, problem:string, severity:number, message:string,
 *   fingers:string[], arrow:string|null, sure:boolean}}
 *   fingers = which ones to draw in red, arrow = "up", "down", "sideways", or "turn",
 *   sure = false when the camera can't really see the part.
 */
function makeCorrection(target, measure, tooLow, custom, severity) {
  const info = MEASURE_INFO[measure];
  const general = tooLow ? info.low : info.high;
  let message = custom.message ?? general.message;

  // M, N, and T tuck the thumb out of sight, so MediaPipe is guessing where it is.
  const sure = !(info.part === 'thumb' && HIDDEN_THUMB_LETTERS.includes(target));
  if (!sure) {
    message = 'I can\'t see a tucked thumb well, so check yours. ' + message;
  }
  return {
    part: info.part,
    problem: general.problem,
    severity,
    message,
    fingers: sure ? info.fingers : [],
    arrow: general.arrow ? (custom.arrow ?? general.arrow) : null,
    sure,
  };
}

/**
 * Measures how far outside the normal range a number is.
 * @param {number} value - The user's measurement.
 * @param {{low:number, high:number}} range - The real signers' range.
 * @returns {number} 0 inside the range. Outside, the distance past the edge divided by the
 *   range's width (negative = too low). So 1 means "off by as much as real signers differ."
 */
export function outsideRange(value, range) {
  const width = Math.max(range.high - range.low, 0.0001);
  if (value < range.low) {
    return (value - range.low) / width;
  }
  if (value > range.high) {
    return (value - range.high) / width;
  }
  return 0;
}

/**
 * Checks whether the picture is good enough to coach from.
 * @param {Array<{x:number, y:number}>} landmarks - MediaPipe's points (0 to 1 across the picture).
 * @param {number} aspectRatio - The picture's width divided by its height.
 * @returns {Object|null} A correction about the picture, or null if it's fine.
 */
export function findViewProblem(landmarks, aspectRatio = 1) {
  const problem = (name, message) => ({
    part: 'view', problem: name, severity: Infinity, message, fingers: [], arrow: null, sure: false,
  });
  if (landmarks.some((point) => point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) {
    return problem('cut-off', 'Part of your hand is outside the picture. Move it toward the middle.');
  }
  const wrist = landmarks[WRIST];
  const knuckle = landmarks[MIDDLE_KNUCKLE];
  // Use depth too, so a palm tipped toward the camera (as in P) doesn't look "too far away."
  const palm = distance3d(
    [wrist.x * aspectRatio, wrist.y, (wrist.z ?? 0) * aspectRatio],
    [knuckle.x * aspectRatio, knuckle.y, (knuckle.z ?? 0) * aspectRatio],
  );
  if (palm < MIN_PALM_IN_PICTURE) {
    return problem('too-far', 'Your hand is too far away for me to read. Move it closer.');
  }
  return null;
}

/**
 * Looks up the fix for a known mix-up, and checks that the hand really needs it.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @param {string|null} seen - The letter the coach sees.
 * @param {Object} ranges - From buildLetterRanges.
 * @returns {Object|null} The correction, or null if this pair has no fix that applies.
 */
export function findPairFix(hand, target, seen, ranges) {
  const fixes = PAIR_FIXES[target]?.[seen] ?? [];
  for (const fix of fixes) {
    const right = ranges[target][fix.measure];
    const wrong = ranges[seen]?.[fix.measure];
    if (!wrong) {
      continue;
    }
    // Is the user's number closer to a typical WRONG letter than to a typical right one?
    const toRight = Math.abs(hand[fix.measure] - right.middle);
    const toWrong = Math.abs(hand[fix.measure] - wrong.middle);
    if (toWrong < toRight) {
      const tooLow = wrong.middle < right.middle;
      return makeCorrection(target, fix.measure, tooLow, fix, toRight);
    }
  }
  return null;
}

/** A finger whose joints bend less than this in total (degrees) counts as straight. */
const STRAIGHT_FINGER = 60;

/**
 * Checks whether a finger is (nearly) straight.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} finger - For example "index".
 * @returns {boolean} True if it is.
 */
function isStraight(hand, finger) {
  return hand['knuckle_' + finger] + hand['hook_' + finger] < STRAIGHT_FINGER;
}

/**
 * Checks whether a measurement makes sense for this hand. A curled finger points back
 * at the palm, so its "gap" to the next finger is nonsense. The curl is the real problem.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} measure - Which measurement.
 * @returns {boolean} True if it can be trusted.
 */
function isMeaningful(hand, measure) {
  const { part, fingers } = MEASURE_INFO[measure];
  if (part !== 'spread' && part !== 'crossing') {
    return true;
  }
  return fingers.every((finger) => isStraight(hand, finger));
}

/** With this many fingers straight, it isn't a fist yet. */
const OPEN_FINGERS_LIMIT = 3;

/**
 * Checks for an open hand where a fist belongs. "Move your thumb to the side of your
 * fist" makes no sense until there IS a fist, so this comes before thumb advice.
 * It also beats telling the user to curl one finger, then the next, then the next.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @returns {Object|null} The correction, or null if the letter isn't a fist or the fingers are curled.
 */
export function findOpenHand(hand, target) {
  const fingers = ['index', 'middle', 'ring', 'pinky'];
  const straight = fingers.filter((finger) => isStraight(hand, finger));
  if (!FIST_LETTERS.includes(target) || straight.length < OPEN_FINGERS_LIMIT) {
    return null;
  }
  return {
    part: 'fist', problem: 'open-hand', severity: straight.length,
    message: 'Curl all four fingers down.', fingers, arrow: null, sure: true,
  };
}

/**
 * Checks everything that matters for a letter and picks the worst problem.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @param {Object} ranges - From buildLetterRanges.
 * @returns {Object|null} The correction, or null if nothing is far enough off.
 */
export function findWorstProblem(hand, target, ranges) {
  const checks = LETTER_CHECKS[target];
  let worst = null;
  let worstScore = 0;
  checks.forEach((entry, position) => {
    const check = typeof entry === 'string' ? { measure: entry } : entry;
    const off = outsideRange(hand[check.measure], ranges[target][check.measure]);
    if (Math.abs(off) < MIN_SEVERITY || !isMeaningful(hand, check.measure)) {
      return;
    }
    // Checks near the top of the list matter most, so they count a bit extra.
    const importance = 1 + FIRST_CHECK_BONUS * (1 - position / checks.length);
    const score = Math.abs(off) * importance;
    if (score > worstScore) {
      worstScore = score;
      const custom = { message: off < 0 ? check.low : check.high, arrow: check.arrow };
      worst = makeCorrection(target, check.measure, off < 0, custom, Math.abs(off));
    }
  });
  return worst;
}

/** A difference between two letters must be at least this big to mention (a share of the range's width). */
const MIN_DIFFERENCE = 0.25;

/**
 * Finds the biggest difference between the letter the user wants and the one they made.
 * Some letters vary a lot between real signers, so even a clearly wrong hand can be inside
 * the normal range. But if k-NN is sure it's another letter, something must be different.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @param {string} seen - The letter the coach is sure it sees.
 * @param {Object} ranges - From buildLetterRanges.
 * @returns {Object|null} The correction, or null if no measurement looks more like the wrong letter.
 */
export function findMainDifference(hand, target, seen, ranges) {
  let best = null;
  let biggest = MIN_DIFFERENCE;
  for (const entry of LETTER_CHECKS[target]) {
    const check = typeof entry === 'string' ? { measure: entry } : entry;
    const right = ranges[target][check.measure];
    const wrong = ranges[seen]?.[check.measure];
    if (!wrong || !isMeaningful(hand, check.measure)) {
      continue;
    }
    // How much closer is this hand to a typical WRONG letter than to a typical right one?
    const toRight = Math.abs(hand[check.measure] - right.middle);
    const toWrong = Math.abs(hand[check.measure] - wrong.middle);
    const difference = (toRight - toWrong) / Math.max(right.high - right.low, 0.0001);
    if (difference > biggest) {
      biggest = difference;
      const tooLow = wrong.middle < right.middle;
      const custom = { message: tooLow ? check.low : check.high, arrow: check.arrow };
      best = makeCorrection(target, check.measure, tooLow, custom, difference);
    }
  }
  return best;
}

/**
 * Checks for a palm that's edge-on in a letter where it should face the camera.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @param {Object} ranges - From buildLetterRanges.
 * @returns {Object|null} The correction, or null.
 */
function findEdgeOnPalm(hand, target, ranges) {
  const shouldFaceCamera = ranges[target].palmForward.low >= FACES_CAMERA;
  if (!shouldFaceCamera || hand.palmForward >= EDGE_ON_PALM) {
    return null;
  }
  return makeCorrection(target, 'palmForward', true, {}, Infinity);
}

/**
 * Decides the one thing to tell the user.
 * @param {{points:number[][], landmarks?:Array<Object>, aspectRatio?:number}} hand
 *   points = normalized points, landmarks = MediaPipe's original points.
 * @param {string} target - The letter the user is trying to make.
 * @param {string|null} seen - The letter the coach sees (null if it isn't sure).
 * @param {Object} ranges - From buildLetterRanges.
 * @param {boolean} isSure - True if the coach is very sure about the letter it sees.
 * @returns {Object|null} The correction (see makeCorrection), or null if nothing measurable is wrong.
 */
export function findCorrection(hand, target, seen, ranges, isSure = false) {
  if (!ranges[target]) {
    return null;
  }
  const viewProblem = hand.landmarks?.length ? findViewProblem(hand.landmarks, hand.aspectRatio) : null;
  if (viewProblem) {
    return viewProblem;
  }
  const measures = measureHand(hand.points);
  const pairFix = findPairFix(measures, target, seen, ranges);
  // An H (sideways) where a U belongs is also edge-on, but "point up" is the better advice.
  if (pairFix?.part === 'direction') {
    return pairFix;
  }
  return findEdgeOnPalm(measures, target, ranges)
    ?? findOpenHand(measures, target)
    ?? pairFix
    ?? findWorstProblem(measures, target, ranges)
    ?? (isSure ? findMainDifference(measures, target, seen, ranges) : null);
}

/**
 * Writes the sentence the user sees.
 * @param {Object|null} correction - From findCorrection.
 * @param {string} target - The letter the user is trying to make.
 * @param {string|null} seen - The letter the coach sees.
 * @returns {string} The sentence.
 */
export function correctionMessage(correction, target, seen) {
  if (correction) {
    return correction.message;
  }
  if (seen && seen !== target) {
    return 'Close! I can\'t tell your ' + target + ' from ' + withArticle(seen) + ' yet. Compare your hand with the picture, or turn it a little.';
  }
  return 'Close! Hold it steady and match the picture.';
}

/**
 * Puts "a" or "an" in front of a letter, the way it sounds when you say it.
 * @param {string} letter - e.g. "S".
 * @returns {string} For example "an S" or "a T".
 */
function withArticle(letter) {
  return ('AEFHILMNORSX'.includes(letter) ? 'an ' : 'a ') + letter;
}
