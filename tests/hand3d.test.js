/**
 * hand3d.test.js
 * --------------
 * Checks that the 3D hands are physically possible. In a flat drawing, a thumb that goes
 * through a finger can be hidden by drawing one on top of the other. In 3D it can't.
 * (Whether the picture itself looks right has to be checked by eye.)
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHand } from '../js/handModel.js';
import { LETTER_POSES, MOTION_POSES } from '../js/handPoses.js';
import { FINGER_RADIUS, draw3dHand } from '../js/hand3d.js';

const POSES = { ...LETTER_POSES, ...MOTION_POSES };
const FIRST_POINT = { index: 5, middle: 9, ring: 13, pinky: 17 };

/** Skin is soft, so touching fingers may press into each other by this much (a finger is about 0.9 wide). */
const SOFT = 0.35;

/**
 * Finds how deep the thumb's last two bones go into a finger, by checking many spots on each.
 * @param {number[][]} points - The 21 hand points.
 * @param {string} finger - For example "index".
 * @returns {number} The overlap. 0 or less means they don't touch.
 */
function thumbOverlap(points, finger) {
  const spot = (first, radii, bone, share) => ({
    at: points[first + bone].map((value, axis) => value + (points[first + bone + 1][axis] - value) * share),
    radius: radii[bone] + (radii[bone + 1] - radii[bone]) * share,
  });
  let deepest = -Infinity;
  for (const thumbBone of [1, 2]) {
    for (const bone of [0, 1, 2]) {
      for (let i = 0; i <= 10; i += 1) {
        for (let j = 0; j <= 10; j += 1) {
          const thumb = spot(1, FINGER_RADIUS.thumb, thumbBone, i / 10);
          const other = spot(FIRST_POINT[finger], FINGER_RADIUS[finger], bone, j / 10);
          const distance = Math.hypot(...thumb.at.map((value, axis) => value - other.at[axis]));
          deepest = Math.max(deepest, thumb.radius + other.radius - distance);
        }
      }
    }
  }
  return deepest;
}

test('no thumb passes through a finger', () => {
  const problems = [];
  for (const [letter, pose] of Object.entries(POSES)) {
    for (const finger of Object.keys(FIRST_POINT)) {
      const overlap = thumbOverlap(buildHand(pose).landmarks, finger);
      if (overlap > SOFT) {
        problems.push(letter + ': the thumb goes ' + overlap.toFixed(2) + ' into the ' + finger);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('the thumb really touches the finger it holds or meets', () => {
  const touches = { D: 'middle', F: 'index', H: 'ring', I: 'middle', K: 'middle', O: 'index', P: 'middle', R: 'ring', S: 'middle', U: 'ring', V: 'ring', W: 'pinky' };
  for (const [letter, finger] of Object.entries(touches)) {
    const overlap = thumbOverlap(buildHand(LETTER_POSES[letter]).landmarks, finger);
    assert.ok(overlap > -0.05, letter + ': the thumb is ' + (-overlap).toFixed(2) + ' away from the ' + finger);
  }
});

test('the thumb is in front of the fingers it covers in S, I, U, V, and R', () => {
  for (const [letter, finger] of [['S', 'middle'], ['I', 'middle'], ['U', 'ring'], ['V', 'ring'], ['R', 'ring']]) {
    const { landmarks } = buildHand({ ...LETTER_POSES[letter], view: [] });
    const joints = [0, 1, 2, 3].map((joint) => landmarks[FIRST_POINT[finger] + joint][2]);
    assert.ok(landmarks[4][2] > Math.max(...joints), letter + ': the thumb tip is behind the ' + finger);
  }
});

test('without a graphics card, draw3dHand says so, and the flat drawing is used', () => {
  globalThis.document = { createElement: () => ({ getContext: () => null }) };
  assert.equal(draw3dHand(buildHand(LETTER_POSES.A), {}), null);
  delete globalThis.document;
});
