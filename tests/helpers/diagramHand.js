/**
 * diagramHand.js (test helper)
 * ----------------------------
 * Turns a letter's diagram into the hand the camera would see if someone copied
 * it exactly. That gives the tests a "perfect" hand for every letter, and by
 * changing the recipe a little, a hand with one known mistake.
 */

import { buildHand } from '../../js/handModel.js';
import { LETTER_POSES } from '../../js/handPoses.js';
import { normalizeHand } from '../../js/landmarks.js';

/**
 * Turns a diagram recipe into camera points.
 * @param {Object} pose - A recipe like the ones in js/handPoses.js.
 * @returns {Array<{x:number, y:number, z:number}>} 21 points like MediaPipe's.
 */
export function poseToCamera(pose) {
  // The diagrams use y = up and z = toward the viewer. The camera uses the opposite.
  return buildHand(pose).landmarks.map(([x, y, z]) => ({ x: 0.5 - x * 0.05, y: 0.6 - y * 0.05, z: -z * 0.05 }));
}

/**
 * The normalized hand for a letter, with optional changes to its recipe.
 * @param {string} letter - The letter to make.
 * @param {Object} changes - Parts of the recipe to replace, e.g. { thumb: {...} }.
 * @returns {number[][]} 21 normalized points.
 */
export function diagramHand(letter, changes = {}) {
  return normalizeHand(poseToCamera({ ...LETTER_POSES[letter], ...changes }));
}
