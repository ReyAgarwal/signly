/**
 * classifier.js
 * -------------
 * Recognizes which letter a hand is making using k-Nearest Neighbors (k-NN).
 * We wrote it ourselves; no machine learning library is used.
 *
 * The idea in one sentence: "You are probably the same letter as the real
 * signers' hands you look the MOST like."
 *
 *   1. FIRST LOOK. Measure the distance from the live hand to EVERY real hand
 *      (distance = how different two hands are, 0 = identical). The 9 closest are
 *      the "nearest neighbors", and each votes for its own letter. Closer
 *      neighbors get bigger votes.
 *   2. SECOND LOOK. Letters like M and N are almost the same, so most of the
 *      numbers just get in the way. We take the top two letters and compare again,
 *      counting each number by how well it tells THOSE TWO apart.
 *   3. IS IT A LETTER AT ALL? k-NN always finds a "nearest" letter, even for a
 *      random hand. So if the nearest real hand is more than twice as far away as
 *      real signers usually are from each other, we say "that's not a letter I know."
 *
 * This file also has the Accuracy Test: hide some people's hands, try to
 * recognize them using only everyone else's, and count the mistakes.
 *
 * This file is pure math, so it can be unit tested in Node.
 */

import { FEATURE_LENGTH } from './features.js';

/** How many neighbors get a vote. */
export const DEFAULT_K = 9;

/** A guess needs at least this share of the votes, or the coach isn't sure enough to accept it. */
export const MIN_CONFIDENCE = 0.5;

/** The first look uses only the first 86 numbers (see features.js), and they all count the same. */
const FIRST_LOOK = new Float32Array(FEATURE_LENGTH).fill(1);

/** The nearest real hand may be at most this many times the usual distance away. */
const DISTANCE_LIMIT = 2;

/** Checking this many hands per letter is enough to learn the usual distance (and it's quick). */
const HANDS_TO_CHECK = 40;

/** Keeps us from dividing by zero when two hands are identical. */
const TINY_DISTANCE = 0.001;

/** Even a number that never varies counts as varying this much, so it can't take over the second look. */
const SMALLEST_SPREAD = 0.05;

/**
 * Measures how different two lists of numbers are, SQUARED (Euclidean distance).
 *
 * Same idea as the distance formula from geometry class, sqrt(dx^2 + dy^2), but with
 * 86 directions instead of 2. We skip the square root, because we mostly just need to
 * know which hand is CLOSER, and squaring doesn't change the order.
 * @param {ArrayLike<number>} a - The live hand's numbers.
 * @param {ArrayLike<number>} b - A real hand's numbers.
 * @param {ArrayLike<number>} importance - How much each number counts. Its length is how many
 *   numbers get used.
 * @param {number} giveUpAt - Stop early once the total passes this (it's already too far to matter).
 * @returns {number} The squared distance (or something bigger than giveUpAt).
 */
export function squaredDistance(a, b, importance, giveUpAt = Infinity) {
  let total = 0;
  for (let i = 0; i < importance.length; i++) {
    const difference = (a[i] - b[i]) * importance[i];
    total += difference * difference;
    if (total > giveUpAt) {
      break;
    }
  }
  return total;
}

/**
 * Finds the k samples closest to a live hand.
 *
 * Sorting all 6,000 distances would waste time, since we only need the best 9. So we
 * keep a short list and only change it when a closer hand comes along.
 * @param {ArrayLike<number>} features - The live hand's numbers.
 * @param {Array<{letter:string, features:ArrayLike<number>}>} samples - The hands to compare with.
 * @param {number} k - How many neighbors to return.
 * @param {ArrayLike<number>} importance - How much each number counts (see squaredDistance).
 * @returns {Array<{letter:string, distance:number}>} Closest first.
 */
export function findNearestNeighbors(features, samples, k, importance = FIRST_LOOK) {
  const nearest = [];
  let farthestKept = Infinity;
  for (const sample of samples) {
    const squared = squaredDistance(features, sample.features, importance, farthestKept);
    if (squared >= farthestKept) {
      continue;
    }
    // Slide it into place, so the list stays in order.
    let position = nearest.length;
    while (position > 0 && nearest[position - 1].squared > squared) {
      position -= 1;
    }
    nearest.splice(position, 0, { letter: sample.letter, squared });
    if (nearest.length > k) {
      nearest.pop();
    }
    if (nearest.length === k) {
      farthestKept = nearest[k - 1].squared;
    }
  }
  return nearest.map(({ letter, squared }) => ({ letter, distance: Math.sqrt(squared) }));
}

/**
 * Lets the neighbors vote. A neighbor's vote is 1 / distance squared, so a hand twice
 * as close gets four times the vote.
 * @param {Array<{letter:string, distance:number}>} neighbors - From findNearestNeighbors.
 * @returns {Array<{letter:string, share:number}>} Each letter's share of the vote (they add
 *   up to 1), biggest first.
 */
export function countVotes(neighbors) {
  const totals = new Map();
  let everyVote = 0;
  for (const { letter, distance } of neighbors) {
    const vote = 1 / (distance * distance + TINY_DISTANCE);
    totals.set(letter, (totals.get(letter) ?? 0) + vote);
    everyVote += vote;
  }
  return [...totals]
    .map(([letter, total]) => ({ letter, share: total / everyVote }))
    .sort((first, second) => second.share - first.share);
}

// ---------- What the coach works out ahead of time ----------

/**
 * Finds the average and the spread of every number, over a letter's hands.
 * @param {Array<{features:ArrayLike<number>}>} samples - One letter's hands.
 * @returns {{mean:number[], variance:number[]}} The variance is the average squared
 *   distance from the mean: small = everyone does this the same way.
 */
function describeLetter(samples) {
  const length = samples[0].features.length;
  const mean = new Array(length).fill(0);
  const variance = new Array(length).fill(0);
  for (const { features } of samples) {
    for (let i = 0; i < length; i++) {
      mean[i] += features[i] / samples.length;
    }
  }
  for (const { features } of samples) {
    for (let i = 0; i < length; i++) {
      variance[i] += (features[i] - mean[i]) ** 2 / samples.length;
    }
  }
  return { mean, variance };
}

/**
 * Finds how far a letter's hands usually are from the nearest hand of a DIFFERENT group.
 * That's about how far a new person's correct sign should be.
 * @param {Array<{group:string, features:ArrayLike<number>}>} samples - One letter's hands.
 * @returns {number} The middle distance, or Infinity if there's only one group (then we can't tell).
 */
function usualDistance(samples) {
  const distances = [];
  const step = Math.max(1, Math.floor(samples.length / HANDS_TO_CHECK));
  for (let i = 0; i < samples.length; i += step) {
    const others = samples.filter((sample) => sample.group !== samples[i].group);
    if (others.length > 0) {
      distances.push(findNearestNeighbors(samples[i].features, others, 1)[0].distance);
    }
  }
  distances.sort((first, second) => first - second);
  return distances.length > 0 ? distances[Math.floor(distances.length / 2)] : Infinity;
}

/**
 * Prepares the hands for classify(): everything that only needs to be worked out once.
 * @param {Array<{letter:string, group?:string, features:ArrayLike<number>}>} samples - The hands.
 * @returns {{samples:Array<Object>, letters:Map<string, Object>}} The knowledge. For each letter:
 *   its samples, the mean and variance of every number, and maxDistance.
 */
export function buildKnowledge(samples) {
  const letters = new Map();
  for (const [letter, letterSamples] of groupByLetter(samples)) {
    letters.set(letter, {
      samples: letterSamples,
      ...describeLetter(letterSamples),
      maxDistance: usualDistance(letterSamples) * DISTANCE_LIMIT,
    });
  }
  return { samples, letters };
}

// ---------- Recognizing a hand ----------

/**
 * Compares a hand with just two letters, counting each number by how well it tells
 * them apart: (the gap between the two letters) / (how much real signers vary).
 * @param {ArrayLike<number>} features - The live hand's numbers.
 * @param {Object} first - One letter's knowledge (see buildKnowledge).
 * @param {Object} second - The other letter's knowledge.
 * @param {number} k - How many neighbors vote.
 * @returns {Array<{letter:string, share:number}>} The two letters' votes, winner first.
 */
function secondLook(features, first, second, k) {
  const importance = first.mean.map((mean, i) => {
    const gap = Math.abs(mean - second.mean[i]);
    const spread = Math.sqrt((first.variance[i] + second.variance[i]) / 2);
    return gap / (spread + SMALLEST_SPREAD);
  });
  return countVotes(findNearestNeighbors(features, [...first.samples, ...second.samples], k, importance));
}

/**
 * Recognizes the letter one live hand is making.
 * @param {ArrayLike<number>} features - The live hand's numbers (recognitionNumbers in features.js).
 * @param {{samples:Array, letters:Map}} knowledge - From buildKnowledge.
 * @param {number} k - How many neighbors vote.
 * @param {boolean} useSecondLook - False skips the second look (only tools/tune.mjs does,
 *   to measure how much it helps).
 * @returns {{letter:string, confidence:number, votes:Array<{letter:string, share:number}>,
 *   known:boolean, accepted:boolean}|null}
 *   letter = the best guess, confidence = its share of the vote (0 to 1),
 *   known = close enough to real hands to be a letter at all,
 *   accepted = known AND confident. Null if there's nothing to compare with.
 */
export function classify(features, knowledge, k = DEFAULT_K, useSecondLook = true) {
  if (knowledge.samples.length === 0) {
    return null;
  }
  let votes = countVotes(findNearestNeighbors(features, knowledge.samples, k));

  if (useSecondLook && votes.length > 1) {
    const [first, second, ...others] = votes;
    const closer = secondLook(features, knowledge.letters.get(first.letter), knowledge.letters.get(second.letter), k);
    const together = first.share + second.share;
    // The final share is the average of the two looks.
    const combine = ({ letter, share }) => {
      const again = closer.find((vote) => vote.letter === letter)?.share ?? 0;
      return { letter, share: (share + again * together) / 2 };
    };
    votes = [combine(first), combine(second), ...others].sort((a, b) => b.share - a.share);
  }

  const { letter, share } = votes[0];
  const { samples, maxDistance } = knowledge.letters.get(letter);
  const nearest = findNearestNeighbors(features, samples, 1)[0].distance;
  const known = nearest <= maxDistance;
  return { letter, confidence: share, votes, known, accepted: known && share >= MIN_CONFIDENCE };
}

/**
 * Groups samples by letter, keeping them in the order they were recorded.
 * @param {Array<{letter:string}>} samples - Recorded samples.
 * @returns {Map<string, Array>} letter -> list of that letter's samples.
 */
export function groupByLetter(samples) {
  const groups = new Map();
  for (const sample of samples) {
    if (!groups.has(sample.letter)) {
      groups.set(sample.letter, []);
    }
    groups.get(sample.letter).push(sample);
  }
  return groups;
}

/**
 * Adds one result to a confusion table.
 * @param {Object<string, Object<string, number>>} confusion - actual -> predicted -> count.
 * @param {string} actual - The letter the sample really is.
 * @param {string} predicted - The letter k-NN guessed.
 * @returns {void}
 */
function addToConfusion(confusion, actual, predicted) {
  if (!confusion[actual]) {
    confusion[actual] = {};
  }
  const previous = confusion[actual][predicted] ?? 0;
  confusion[actual][predicted] = previous + 1;
}

/**
 * Lists the mistakes from a confusion table, most common first.
 * @param {Object<string, Object<string, number>>} confusion - actual -> predicted -> count.
 * @returns {Array<{actual:string, predicted:string, count:number}>} Only wrong guesses.
 */
export function listConfusions(confusion) {
  const mistakes = [];
  for (const actual of Object.keys(confusion)) {
    for (const predicted of Object.keys(confusion[actual])) {
      if (actual !== predicted) {
        mistakes.push({ actual, predicted, count: confusion[actual][predicted] });
      }
    }
  }
  mistakes.sort((first, second) => second.count - first.count);
  return mistakes;
}

/**
 * Picks up to `limit` samples of each letter, evenly spread out.
 * @param {Array<{letter:string}>} samples - Samples to choose from.
 * @param {number} limit - Max per letter (Infinity = keep all).
 * @returns {Array<Object>} The chosen samples.
 */
function pickPerLetter(samples, limit) {
  const chosen = [];
  for (const letterSamples of groupByLetter(samples).values()) {
    const count = Math.min(limit, letterSamples.length);
    for (let i = 0; i < count; i++) {
      chosen.push(letterSamples[Math.floor((i * letterSamples.length) / count)]);
    }
  }
  return chosen;
}

/**
 * The FAIR accuracy test ("leave one group out"). For each group in the data: hide
 * ALL of its hands, use every other group's hands, and count how many of the hidden
 * ones are recognized. Dataset 1's three groups are three different people, so there
 * it shows how well the coach works for someone new. Dataset 2's groups are three sets
 * of recordings that may share a person, so its scores may be a bit too high for that.
 * @param {Array<{letter:string, group:string, features:number[]}>} samples - Samples with a person/group label.
 * @param {{k?:number, testPerLetterPerGroup?:number}} options
 *   testPerLetterPerGroup = test only this many signs per letter per person (faster).
 * @returns {{total:number, correct:number, accuracy:number,
 *   perLetter:Object<string,{total:number, correct:number}>,
 *   perGroup:Object<string,{total:number, correct:number}>,
 *   confusion:Object<string,Object<string,number>>,
 *   topConfusions:Array<{actual:string, predicted:string, count:number}>}}
 */
export function evaluateUnseenPeople(samples, options = {}) {
  const k = options.k ?? DEFAULT_K;
  const limit = options.testPerLetterPerGroup ?? Infinity;
  const groups = [...new Set(samples.map((sample) => sample.group))];

  const perLetter = {};
  const perGroup = {};
  const confusion = {};
  let correct = 0;
  let total = 0;

  for (const group of groups) {
    const knowledge = buildKnowledge(samples.filter((sample) => sample.group !== group));
    const test = pickPerLetter(samples.filter((sample) => sample.group === group), limit);
    perGroup[group] = { total: 0, correct: 0 };

    for (const sample of test) {
      const guess = classify(sample.features, knowledge, k);
      const predicted = guess ? guess.letter : '?';
      const isRight = predicted === sample.letter;

      perLetter[sample.letter] = perLetter[sample.letter] ?? { total: 0, correct: 0 };
      perLetter[sample.letter].total += 1;
      perGroup[group].total += 1;
      total += 1;
      if (isRight) {
        perLetter[sample.letter].correct += 1;
        perGroup[group].correct += 1;
        correct += 1;
      }
      addToConfusion(confusion, sample.letter, predicted);
    }
  }

  return {
    total,
    correct,
    accuracy: total > 0 ? correct / total : 0,
    perLetter,
    perGroup,
    confusion,
    topConfusions: listConfusions(confusion),
  };
}
