/**
 * measure.js
 * ----------
 * Measures the things a tutor would look at on a hand: how bent each finger is,
 * where the thumb sits, how far apart the fingers are, whether two fingers cross,
 * and which way the hand points and faces.
 *
 * k-NN (classifier.js) can say "that's an S, not an A", but not WHY. These
 * measurements are what coaching.js uses to explain the difference.
 *
 * Everything is measured from the palm's own point of view (see palmFrame in
 * features.js), so tilting the whole hand doesn't change the finger and thumb
 * numbers. Distances are in palms (wrist to middle knuckle = 1).
 *
 * Pure math, so it can be unit tested in Node.
 */

import { FINGERS, subtractPoints, distance3d } from './landmarks.js';
import { jointBend, vectorLength } from './bends.js';
import { palmFrame, dot } from './features.js';

/** The four fingers that aren't the thumb. */
export const LONG_FINGERS = ['index', 'middle', 'ring', 'pinky'];

/** Landmark number of the thumb's tip. */
const THUMB_TIP = 4;

/**
 * Measures how bent one finger is, in two parts, because letters differ in where
 * a finger bends: an X bends only at the upper joints, while a flat drape
 * (M and N) bends mostly at the knuckle.
 * @param {number[][]} points - 21 normalized points.
 * @param {string} finger - "index", "middle", "ring", or "pinky".
 * @returns {{knuckle:number, hook:number}} Degrees at the big knuckle, and at the two joints above it together.
 */
function measureBend(points, finger) {
  const [knuckle, middleJoint, topJoint, tip] = FINGERS[finger].map((i) => points[i]);
  return {
    knuckle: jointBend(points[0], knuckle, middleJoint),
    hook: jointBend(knuckle, middleJoint, topJoint) + jointBend(middleJoint, topJoint, tip),
  };
}

/**
 * Measures the gap between two neighboring fingers, as an angle seen from the palm.
 * @param {number[][]} points - 21 normalized points.
 * @param {{across:number[], up:number[]}} frame - From palmFrame().
 * @param {string} first - The finger closer to the thumb.
 * @param {string} second - The finger closer to the pinky.
 * @returns {number} Degrees: bigger = spread apart, 0 = parallel, negative = leaning into each other.
 */
function measureSpread(points, frame, first, second) {
  // How far a finger leans toward the thumb side: 0 = straight up from the palm.
  const lean = (finger) => {
    const [knuckle, , , tip] = FINGERS[finger].map((i) => points[i]);
    const direction = subtractPoints(tip, knuckle);
    return Math.atan2(dot(direction, frame.across), dot(direction, frame.up)) * (180 / Math.PI);
  };
  const difference = lean(first) - lean(second);
  // Keep the answer between -180 and 180, so 350 degrees one way reads as 10 the other way.
  return ((difference + 540) % 360) - 180;
}

/**
 * Measures how much a finger points up in the camera's picture.
 * @param {number[][]} points - 21 normalized points.
 * @param {string} finger - "index", "middle", "ring", or "pinky".
 * @returns {number} 1 = at the ceiling, 0 = sideways, -1 = at the floor.
 */
function upness(points, finger) {
  const direction = subtractPoints(points[FINGERS[finger][3]], points[FINGERS[finger][0]]);
  const length = vectorLength(direction);
  return length === 0 ? 0 : -direction[1] / length;
}

/**
 * Measures everything coaching.js needs about one hand.
 * @param {number[][]} points - 21 normalized points from normalizeHand().
 * @returns {Object<string, number>} One number per measurement:
 *   knuckle_index ... hook_pinky  bend in degrees
 *   thumbAcross    how far the thumb tip is toward the thumb side (+) or the pinky side (-),
 *                  measured from the index knuckle
 *   thumbUp        how far the thumb tip is above (+) or below (-) the index knuckle
 *   thumbFront     how far the thumb tip is in front of the palm
 *   touch_index ... touch_pinky   distance from the thumb tip to each fingertip
 *   spread_index_middle, spread_middle_ring, spread_ring_pinky   gaps in degrees
 *   crossing       how far the index tip is on its normal side of the middle tip (negative = crossed)
 *   handUp, indexUp, middleUp     which way the hand and those two fingers point:
 *                  1 = at the ceiling, 0 = sideways, -1 = at the floor
 *   palmForward    1 = the palm faces the camera, -1 = the back of the hand does
 *   palmDown       1 = the palm faces the floor
 */
export function measureHand(points) {
  const frame = palmFrame(points);
  const measures = {};
  for (const finger of LONG_FINGERS) {
    const bend = measureBend(points, finger);
    measures['knuckle_' + finger] = bend.knuckle;
    measures['hook_' + finger] = bend.hook;
    measures['touch_' + finger] = distance3d(points[THUMB_TIP], points[FINGERS[finger][3]]);
  }

  const thumbFromIndex = subtractPoints(points[THUMB_TIP], points[FINGERS.index[0]]);
  measures.thumbAcross = dot(thumbFromIndex, frame.across);
  measures.thumbUp = dot(thumbFromIndex, frame.up);
  measures.thumbFront = dot(thumbFromIndex, frame.facing);

  measures.spread_index_middle = measureSpread(points, frame, 'index', 'middle');
  measures.spread_middle_ring = measureSpread(points, frame, 'middle', 'ring');
  measures.spread_ring_pinky = measureSpread(points, frame, 'ring', 'pinky');
  measures.crossing = dot(subtractPoints(points[FINGERS.index[3]], points[FINGERS.middle[3]]), frame.across);

  // In the camera's picture y grows DOWN and z grows AWAY, so the minus signs
  // turn those into "up" and "toward the camera".
  measures.handUp = -frame.up[1];
  measures.indexUp = upness(points, 'index');
  measures.middleUp = upness(points, 'middle');
  measures.palmForward = -frame.facing[2];
  measures.palmDown = frame.facing[1];
  return measures;
}
