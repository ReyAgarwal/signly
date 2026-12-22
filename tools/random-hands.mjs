/**
 * random-hands.mjs
 * ----------------
 * Makes random hand poses with our 3D diagram hand: every finger bends a random
 * amount and the hand faces a random way. Almost none of them are letters, so the
 * coach shouldn't accept them. Used by evaluate.mjs and the tests.
 *
 * The "random" numbers come from a fixed recipe, so every run gives the same poses
 * and the results can be repeated.
 */

import { buildHand } from '../js/handModel.js';
import { normalizeHand } from '../js/landmarks.js';

/**
 * Makes a random number source that always gives the same numbers in the same order.
 * @param {number} seed - Where to start.
 * @returns {function(number, number):number} Gives a number between the two inputs.
 */
function makeRandom(seed) {
  let state = seed;
  return (low, high) => {
    // A classic recipe (a "linear congruential generator"): multiply, add, keep the remainder.
    state = (state * 1103515245 + 12345) % 2147483648;
    return low + (high - low) * (state / 2147483648);
  };
}

/**
 * Makes random hands.
 * @param {number} count - How many.
 * @param {number} seed - Change this to get different hands.
 * @returns {Array<number[][]>} Hands of 21 normalized points.
 */
export function makeRandomHands(count, seed = 7) {
  const between = makeRandom(seed);
  const finger = () => ({ spread: between(-15, 15), flex: [between(0, 90), between(0, 100), between(0, 60)] });
  const hands = [];
  for (let i = 0; i < count; i++) {
    const { landmarks } = buildHand({
      view: [['x', between(-60, 60)], ['y', between(-90, 90)], ['z', between(-90, 90)]],
      fingers: { index: finger(), middle: finger(), ring: finger(), pinky: finger() },
      thumb: {
        base: [between(-1, 0.3), between(0.1, 1), between(0, 1)],
        middle: [between(-1, 1), between(0, 1), between(-0.2, 1)],
        tip: [between(-1, 1), between(-0.2, 1), between(-0.2, 1)],
      },
    });
    // The camera's y grows down and its z grows away, the opposite of the diagrams.
    hands.push(normalizeHand(landmarks.map(([x, y, z]) => ({ x: 0.5 - x * 0.05, y: 0.6 - y * 0.05, z: -z * 0.05 }))));
  }
  return hands;
}
