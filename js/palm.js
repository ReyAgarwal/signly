/**
 * palm.js
 * -------
 * The palm's own set of directions. If we measure a hand using the PICTURE's
 * directions (left, up, closer), tilting your hand changes every number. Measured
 * from the PALM's point of view ("2 palms up, a bit toward the thumb"), the numbers
 * describe only the handshape.
 *
 * Used by features.js (recognizing) and measure.js (coaching). Pure math.
 */

import { subtractPoints } from './landmarks.js';

/**
 * Dot product of two 3D vectors.
 * @param {number[]} a - [x, y, z].
 * @param {number[]} b - [x, y, z].
 * @returns {number} a · b.
 */
export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Cross product: a vector at right angles to both inputs.
 * @param {number[]} a - [x, y, z].
 * @param {number[]} b - [x, y, z].
 * @returns {number[]} a × b.
 */
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Makes a vector 1 unit long.
 * @param {number[]} v - [x, y, z].
 * @returns {number[]} The unit vector (or zeros if v is all zeros).
 */
function unit(v) {
  const size = Math.sqrt(dot(v, v));
  if (size === 0) {
    return [0, 0, 0];
  }
  return [v[0] / size, v[1] / size, v[2] / size];
}

/**
 * Builds the palm's own set of directions ("palm frame").
 * @param {number[][]} points - 21 normalized points.
 * @returns {{across:number[], up:number[], facing:number[]}}
 *   across = from pinky knuckle toward index knuckle, up = toward the fingers,
 *   facing = straight out of the palm. All 1 unit long and at right angles.
 */
export function palmFrame(points) {
  const across = unit(subtractPoints(points[5], points[17]));
  const wristToMiddle = subtractPoints(points[9], points[0]);
  // The cross product of two directions IN the palm points straight OUT of it.
  const facing = unit(cross(across, wristToMiddle));
  // Crossing "facing" with "across" gives an "up" that is exactly at right
  // angles to both, even if the wrist-to-middle line was a little tilted.
  const up = cross(facing, across);
  return { across, up, facing };
}
