/**
 * drawingHand.js (test helper)
 * ----------------------------
 * Makes a pretend hand that draws something in the air, one camera picture at a time,
 * for testing the J and Z movement check (js/motion.js).
 */

import { resample } from '../../js/motion.js';
import { normalizeHand } from '../../js/landmarks.js';
import { LETTER_POSES, MOTION_POSES } from '../../js/handPoses.js';
import { poseToCamera } from './diagramHand.js';

/** Corners of each drawing, as the signer sees it: x goes right, y goes down. */
export const DRAWINGS = {
  J: [[1, 0], [1, 0.75], [0.93, 0.92], [0.75, 1], [0.5, 1], [0.3, 0.9], [0.22, 0.72]],
  Z: [[0, 0], [1, 0], [0, 1], [1, 1]],
  'line down': [[0, 0], [0, 1]],
  'line across': [[0, 0], [1, 0]],
  L: [[0, 0], [0, 1], [0.6, 1]],
  C: [[1, 0], [0.3, 0.05], [0, 0.5], [0.3, 0.95], [1, 1]],
  S: [[1, 0], [0.3, 0], [0, 0.25], [0.5, 0.5], [1, 0.75], [0.7, 1], [0, 1]],
  U: [[0, 0], [0, 0.8], [0.5, 1], [1, 0.8], [1, 0]],
  7: [[0, 0], [1, 0], [0.2, 1]],
  N: [[0, 1], [0, 0], [1, 1], [1, 0]],
  wave: [[0, 0], [1, 0], [0, 0], [1, 0]],
  'backward J': [[0, 0], [0, 0.75], [0.07, 0.92], [0.25, 1], [0.5, 1], [0.7, 0.9]],
  'backward Z': [[1, 0], [0, 0], [1, 1], [0, 1]],
};

/** Pictures spent holding still, drawing, and stopped again. */
const HOLD_FRAMES = 15;
const DRAW_FRAMES = 30;
const STOP_FRAMES = 25;

/**
 * Makes the pictures of a hand that holds a shape, draws, and stops.
 * @param {string} startPose - Which letter's handshape to hold.
 * @param {string} drawing - A name from DRAWINGS.
 * @param {'Right'|'Left'} handedness - Which hand it is.
 * @returns {Array<Object>} Processed hands, like buildHand in main.js makes.
 */
export function drawingHands(startPose, drawing, handedness = 'Right') {
  const start = poseToCamera(MOTION_POSES[startPose] ?? LETTER_POSES[startPose]);
  const points = normalizeHand(start, { aspectRatio: 1, handedness: 'Right' });
  const path = resample(DRAWINGS[drawing], DRAW_FRAMES);
  // The camera faces the signer, so a right hand's drawing looks flipped to it.
  const flip = handedness === 'Right' ? -1 : 1;
  return Array.from({ length: HOLD_FRAMES + DRAW_FRAMES + STOP_FRAMES }, (_, frame) => {
    const [x, y] = path[Math.max(0, Math.min(DRAW_FRAMES - 1, frame - HOLD_FRAMES))];
    const moved = start.map((point) => ({
      ...point, x: point.x + flip * 0.15 * (x - path[0][0]), y: point.y + 0.15 * (y - path[0][1]),
    }));
    return { landmarks: moved, points, aspectRatio: 1, handedness, isStill: frame < HOLD_FRAMES };
  });
}
