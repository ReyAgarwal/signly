/**
 * bends.js
 * --------
 * Measures how bent each finger is, in degrees.
 *
 * A straight finger is about 0 degrees. A tightly curled finger is about 180-250
 * degrees (it bends at three joints, and we add them up).
 *
 * features.js uses this to recognize letters, and measure.js uses it to coach.
 * This file is pure math, so it can be unit tested in Node.
 */

import { FINGERS, FINGER_NAMES, WRIST, subtractPoints } from './landmarks.js';

/**
 * Measures the length of a 3D arrow (vector).
 * @param {number[]} vector - [x, y, z].
 * @returns {number} Its length.
 */
export function vectorLength(vector) {
  return Math.sqrt(vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2]);
}

/**
 * Finds the angle between two arrows, in degrees.
 * @param {number[]} u - First arrow [x, y, z].
 * @param {number[]} v - Second arrow [x, y, z].
 * @returns {number} Angle from 0 (same direction) to 180 (opposite directions).
 */
export function angleBetweenVectors(u, v) {
  // The "dot product" formula from geometry: u · v = |u| |v| cos(angle).
  // So cos(angle) = (u · v) / (|u| |v|), and angle = arccos of that.
  const dotProduct = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const lengths = vectorLength(u) * vectorLength(v);

  // An arrow of length 0 has no direction, so there's no angle to measure.
  if (lengths === 0) {
    return 0;
  }

  // Tiny rounding errors can make the cosine 1.0000001, and arccos of a
  // number above 1 is "not a number". Clamping to [-1, 1] prevents that.
  let cosine = dotProduct / lengths;
  cosine = Math.max(-1, Math.min(1, cosine));

  const radians = Math.acos(cosine);
  return radians * (180 / Math.PI);
}

/**
 * Measures how much a joint is bent.
 * @param {number[]} before - The point before the joint (closer to the wrist).
 * @param {number[]} joint - The joint itself (a knuckle).
 * @param {number[]} after - The point after the joint (closer to the fingertip).
 * @returns {number} Bend in degrees: 0 = perfectly straight, 90 = an L shape.
 */
export function jointBend(before, joint, after) {
  // Arrow 1 points along the bone coming INTO the joint.
  // Arrow 2 points along the bone going OUT of the joint.
  // If the finger is straight, both arrows point the same way: angle 0.
  // If the finger bends into an L, the arrows are at 90 degrees.
  const incomingBone = subtractPoints(joint, before);
  const outgoingBone = subtractPoints(after, joint);
  return angleBetweenVectors(incomingBone, outgoingBone);
}

/**
 * Measures the total bend of one finger by adding up its three joints.
 * @param {number[][]} points - 21 hand points as [x, y, z].
 * @param {string} fingerName - "thumb", "index", "middle", "ring", or "pinky".
 * @returns {number} Total bend in degrees (0 = straight finger).
 */
export function fingerBend(points, fingerName) {
  // The chain is: wrist -> base -> joint -> joint -> tip.
  // That gives 3 joints in the middle of the chain, and we add up their bends.
  const chain = [WRIST, ...FINGERS[fingerName]];
  let totalBend = 0;
  for (let i = 1; i < chain.length - 1; i++) {
    const before = points[chain[i - 1]];
    const joint = points[chain[i]];
    const after = points[chain[i + 1]];
    totalBend += jointBend(before, joint, after);
  }
  return totalBend;
}

/**
 * Measures the bend of all five fingers.
 * @param {number[][]} points - 21 hand points as [x, y, z].
 * @returns {{thumb:number, index:number, middle:number, ring:number, pinky:number}}
 *   Bend in degrees for each finger.
 */
export function allFingerBends(points) {
  const bends = {};
  for (const fingerName of FINGER_NAMES) {
    bends[fingerName] = fingerBend(points, fingerName);
  }
  return bends;
}
