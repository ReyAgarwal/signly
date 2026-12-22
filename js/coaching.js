/**
 * coaching.js
 * -----------
 * Decides what to tell the user to fix, most important first. This is the heart of Signly.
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
 *   7. IS ANYTHING ELSE WRONG TOO? Steps 2 to 6 find the most important fix. Then add every other
 *      finger that's clearly outside the real signers' range, so they all turn red together.
 *
 * Pure logic, so it can be unit tested in Node.
 */

import { WRIST, MIDDLE_KNUCKLE, featuresToPoints, distance3d } from './landmarks.js';
import { LONG_FINGERS, measureHand } from './measure.js';
import { BEND_MESSAGES, MEASURE_INFO, LETTER_CHECKS, PAIR_FIXES, HIDDEN_THUMB_LETTERS, FIST_LETTERS } from './coachRules.js';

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
 * @returns {Object<string, Object<string, {low:number, middle:number, high:number, straight?:number}>>}
 *   For example ranges.A.thumbAcross = { low: 0.11, middle: 0.26, high: 0.43 }.
 *   Each finger's "hook" also gets straight = the share of real signers who hold that finger straight.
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
    for (const finger of LONG_FINGERS) {
      ranges[letter]['hook_' + finger].straight = hands.filter((hand) => isStraight(hand, finger)).length / hands.length;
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

/**
 * Checks whether a measurement makes sense for this hand. A curled finger points back
 * at the palm, so its "gap" to the next finger, and which way it points, are nonsense.
 * The curl is the real problem.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} measure - Which measurement.
 * @returns {boolean} True if it can be trusted.
 */
function isMeaningful(hand, measure) {
  const { part, fingers } = MEASURE_INFO[measure];
  if (measure === 'indexUp' || measure === 'middleUp') {
    return isStraight(hand, measure.replace('Up', ''));
  }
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
  const straight = LONG_FINGERS.filter((finger) => isStraight(hand, finger));
  if (!FIST_LETTERS.includes(target) || straight.length < OPEN_FINGERS_LIMIT) {
    return null;
  }
  return {
    part: 'fist', problem: 'open-hand', severity: straight.length,
    message: 'Curl all four fingers down.', fingers: LONG_FINGERS, arrow: null, sure: true,
  };
}

/**
 * If fewer than this share (1 in 8) of real signers hold a finger a certain way, that way is wrong.
 * We compared a few limits (see docs/HOW_IT_WORKS.md, "More than one mistake").
 */
const RARE_SHAPE = 0.125;

/**
 * Checks for a finger that's straight when almost everyone curls it, or curled when almost everyone
 * holds it straight. For the thumb: out to the side when almost everyone folds it in, or the reverse.
 * We need this because some ranges are very wide. Real signers' pinkies in a V bend anywhere from
 * 48 to 158 degrees, so even a pinky sticking straight up is less than one range-width off.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} measure - Which measurement.
 * @param {number} off - From outsideRange (negative = too straight).
 * @param {{straight?:number}} range - The letter's range for this measurement.
 * @returns {boolean} True if very few real signers hold this finger that way.
 */
function isWrongShape(hand, measure, off, range) {
  if (measure === 'thumbAcross') {
    // 0 is right at the index knuckle: more is out to the side, less is in across the palm.
    // Only 1 in 10 signers are below "low," so if low is above 0, almost everyone's thumb is out.
    const isOut = hand.thumbAcross > 0;
    return isOut ? range.high < 0 : range.low > 0;
  }
  if (off === 0 || range.straight === undefined) {
    return false;
  }
  const straight = isStraight(hand, MEASURE_INFO[measure].part);
  return off < 0
    ? straight && range.straight < RARE_SHAPE
    : !straight && 1 - range.straight < RARE_SHAPE;
}

/**
 * Checks everything that matters for a letter and lists what's wrong.
 * @param {Object<string, number>} hand - The user's measurements.
 * @param {string} target - The letter the user is trying to make.
 * @param {Object} ranges - From buildLetterRanges.
 * @returns {Object[]} The corrections, worst first. Empty if nothing is far enough off.
 */
export function findProblems(hand, target, ranges) {
  const checks = LETTER_CHECKS[target];
  const problems = [];
  checks.forEach((entry, position) => {
    const check = typeof entry === 'string' ? { measure: entry } : entry;
    const range = ranges[target][check.measure];
    const off = outsideRange(hand[check.measure], range);
    const isWrong = Math.abs(off) >= MIN_SEVERITY || isWrongShape(hand, check.measure, off, range);
    if (!isWrong || !isMeaningful(hand, check.measure)) {
      return;
    }
    // Checks near the top of the list matter most, so they count a bit extra.
    const importance = 1 + FIRST_CHECK_BONUS * (1 - position / checks.length);
    const custom = { message: off < 0 ? check.low : check.high, arrow: check.arrow };
    const correction = makeCorrection(target, check.measure, off < 0, custom, Math.abs(off));
    problems.push({ correction, score: Math.abs(off) * importance });
  });
  problems.sort((first, second) => second.score - first.score);
  return problems.map((problem) => problem.correction);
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
 * Finds the most important thing to fix.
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
    ?? findProblems(measures, target, ranges)[0]
    ?? (isSure ? findMainDifference(measures, target, seen, ranges) : null);
}

// ---------- Fixing several things at once ----------

/**
 * Fix these on their own first. If the hand is out of the picture, still open, or pointing the
 * wrong way, the camera sees the fingers badly, so naming more fingers would be guessing.
 */
const FIX_ALONE = ['view', 'fist', 'direction'];

/** Nobody can read more than this many sentences while holding up a hand. */
const MAX_SENTENCES = 3;

/**
 * Keeps the corrections that make sense together. Each finger gets only one, because two
 * instructions for the same finger are confusing (and often the first fix solves both).
 * @param {Object[]} corrections - Most important first.
 * @returns {Object[]} The ones to show, in the same order.
 */
export function keepCompatible(corrections) {
  const kept = [];
  for (const correction of corrections) {
    const clashes = kept.some((other) => (
      other.part === correction.part
      || other.fingers.some((finger) => correction.fingers.includes(finger))
      || FIX_ALONE.includes(other.part) || FIX_ALONE.includes(correction.part)
    ));
    if (!clashes) {
      kept.push(correction);
    }
  }
  return kept;
}

/**
 * Finds everything to tell the user: the most important fix, plus any other finger that's clearly off.
 * @param {Object} hand - See findCorrection. The other inputs are the same too.
 * @param {string} target - The letter the user is trying to make.
 * @param {string|null} seen - The letter the coach sees (null if it isn't sure).
 * @param {Object} ranges - From buildLetterRanges.
 * @param {boolean} isSure - True if the coach is very sure about the letter it sees.
 * @returns {Object[]} The corrections, most important first. Empty if nothing measurable is wrong.
 */
export function findCorrections(hand, target, seen, ranges, isSure = false) {
  const first = findCorrection(hand, target, seen, ranges, isSure);
  if (!first) {
    return [];
  }
  // Only add what the coach is sure of, so a hidden thumb is never an "also."
  const others = findProblems(measureHand(hand.points), target, ranges).filter((other) => other.sure);
  return keepCompatible([first, ...others]);
}

/**
 * Turns the corrections into sentences. Fingers with the same problem share one:
 * "Straighten your index and ring fingers."
 * @param {Object[]} corrections - From findCorrections.
 * @returns {{sentences:string[], fingers:string[], arrow:string|null, sure:boolean}}
 *   fingers = every finger to draw in red. Each one is mentioned in a sentence.
 */
export function describeCorrections(corrections) {
  const groups = [];
  for (const correction of corrections) {
    // Only the general bend messages can be shared. A letter's own advice stays as it is.
    const isBend = BEND_MESSAGES[correction.problem]?.(correction.fingers) === correction.message;
    const same = isBend && groups.find((group) => group.isBend && group.problem === correction.problem);
    if (same) {
      same.fingers = LONG_FINGERS.filter((finger) => [...same.fingers, ...correction.fingers].includes(finger));
      same.message = BEND_MESSAGES[same.problem](same.fingers);
    } else if (groups.length < MAX_SENTENCES) {
      groups.push({ ...correction, isBend });
    }
  }
  return {
    sentences: groups.map((group) => group.message),
    fingers: groups.flatMap((group) => group.fingers),
    arrow: groups.find((group) => group.arrow)?.arrow ?? null,
    sure: groups.some((group) => group.sure),
  };
}

/**
 * Writes the hint the user sees.
 * @param {string[]} sentences - From describeCorrections.
 * @param {string} target - The letter the user is trying to make.
 * @param {string|null} seen - The letter the coach sees.
 * @returns {string} One sentence, or a numbered list with one fix on each line.
 */
export function correctionMessage(sentences, target, seen) {
  if (sentences.length > 1) {
    return sentences.map((sentence, i) => (i + 1) + '. ' + sentence).join('\n');
  }
  if (sentences.length === 1) {
    return sentences[0];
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
