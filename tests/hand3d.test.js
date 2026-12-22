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
import { readFileSync } from 'node:fs';
import { applyRotations, buildHand, FINGER_RADIUS } from '../js/handModel.js';
import { computeFrame, enableDragToTurn } from '../js/diagram.js';
import { LETTER_POSES, MOTION_POSES } from '../js/handPoses.js';
import { drawHand, fileLayout } from '../js/hand3d.js';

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
  const touches = { D: 'middle', E: 'ring', F: 'index', H: 'ring', I: 'middle', K: 'middle', O: 'index', P: 'middle', R: 'ring', S: 'middle', U: 'ring', V: 'ring', W: 'pinky' };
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

test('the crossed fingers in R pass each other instead of going through', () => {
  const { landmarks } = buildHand(LETTER_POSES.R);
  const along = (first, share) => { // 0 = knuckle, 3 = fingertip
    const bone = Math.min(2, Math.floor(share));
    return landmarks[first + bone].map((value, axis) => value + (landmarks[first + bone + 1][axis] - value) * (share - bone));
  };
  for (let i = 0.45; i <= 3; i += 0.05) { // closer to the knuckles than this, fingers share skin
    for (let j = 0.45; j <= 3; j += 0.05) {
      const other = along(FIRST_POINT.middle, j);
      const distance = Math.hypot(...along(FIRST_POINT.index, i).map((value, axis) => value - other[axis]));
      assert.ok(distance > 0.93 - SOFT, 'the fingers are only ' + distance.toFixed(2) + ' apart');
    }
  }
});

test('fists are closed: curled fingertips reach the palm, so you cannot see through from the side', () => {
  const curledFingers = { A: ['index', 'middle', 'ring', 'pinky'], G: ['middle', 'ring', 'pinky'], I: ['index', 'middle', 'ring'], L: ['middle', 'ring', 'pinky'], S: ['index', 'middle', 'ring', 'pinky'], V: ['ring', 'pinky'], X: ['middle', 'ring', 'pinky'] };
  const PALM_FRONT = 0.5; // the palm is about 1 thick, and z = 0 is its middle
  for (const [letter, fingers] of Object.entries(curledFingers)) {
    const { landmarks } = buildHand({ ...LETTER_POSES[letter], view: [] });
    for (const finger of fingers) {
      const gap = landmarks[FIRST_POINT[finger] + 3][2] - FINGER_RADIUS[finger][3] - PALM_FRONT;
      assert.ok(gap < 0.7, letter + ': the ' + finger + ' fingertip is ' + gap.toFixed(2) + ' from the palm');
    }
  }
});

test('in M, N, and T the thumb goes under the fingers, and its tip comes up in the right gap', () => {
  for (const [letter, covering, next] of [['T', 'index', 'middle'], ['N', 'middle', 'ring'], ['M', 'ring', 'pinky']]) {
    const { landmarks } = buildHand({ ...LETTER_POSES[letter], view: [] });
    const joint = (finger, number) => landmarks[FIRST_POINT[finger] + number];
    const [thumbJoint, tip] = [landmarks[3], landmarks[4]];
    assert.ok(thumbJoint[2] < joint(covering, 1)[2], letter + ': the thumb is in front of the ' + covering);
    assert.ok(tip[0] > joint(covering, 1)[0] && tip[0] < joint(next, 1)[0], letter + ': the tip is in the wrong gap');
    assert.ok(tip[1] > joint(next, 1)[1], letter + ': the tip does not come up between the knuckles');
  }
});

const about = JSON.parse(readFileSync(new URL('../data/hands3d.json', import.meta.url), 'utf8'));
const shapes = readFileSync(new URL('../data/hands3d.bin', import.meta.url));

test('the Blender hands match the recipes (if this fails, run: npm run hands)', () => {
  assert.deepEqual([...about.letters], Object.keys(POSES).sort());
  for (const [letter, pose] of Object.entries(POSES)) {
    buildHand({ ...pose, view: [] }).landmarks.forEach((point, number) => {
      const gap = Math.hypot(...point.map((value, axis) => value - about.joints[letter][number][axis]));
      assert.ok(gap < 0.02, letter + ': point ' + number + ' is ' + gap.toFixed(2) + ' away from the recipe');
    });
  }
});

test('hands3d.bin is complete, and its skin faces outward', () => {
  assert.equal(shapes.length, fileLayout(about).end);
  const { positions } = fileLayout(about);
  about.letters.split('').forEach((letter, number) => {
    const point = (corner) => [0, 1, 2].map((axis) => (
      shapes.readInt16LE(positions + (number * about.points + shapes.readUInt16LE(corner * 2)) * 6 + axis * 2) * about.unit
    ));
    // Every triangle and the middle make a small pyramid. If the skin faces outward, they add up
    // to the hand's volume. If it's inside out, the total is negative.
    let volume = 0;
    for (let corner = 0; corner < about.corners; corner += 3) {
      const [a, b, c] = [point(corner), point(corner + 1), point(corner + 2)];
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    assert.ok(volume > 20, letter + ' has a volume of ' + volume.toFixed(1));
  });
});

test('every piece of the hand is solid: it has the same shape in every letter', () => {
  const { facts, positions } = fileLayout(about);
  const spot = (letter, point) => [0, 1, 2].map((axis) => (
    shapes.readInt16LE(positions + (letter * about.points + point) * 6 + axis * 2) * about.unit
  ));
  const pieceOf = (point) => shapes.readUInt8(facts + point * 4);
  // Two points on the same piece must stay equally far apart, however the hand is posed.
  for (let point = 0; point + 40 < about.points; point += 40) {
    if (pieceOf(point) !== pieceOf(point + 40) || pieceOf(point) === 1) {
      continue; // piece 1 is the palm and the base of the thumb, which do move apart
    }
    const distances = about.letters.split('').map((_, letter) => {
      const other = spot(letter, point + 40);
      return Math.hypot(...spot(letter, point).map((value, axis) => value - other[axis]));
    });
    assert.ok(Math.max(...distances) - Math.min(...distances) < 0.01, 'piece ' + pieceOf(point) + ' changes shape');
  }
});

test('the base of the thumb never bulges out below the palm', () => {
  const { facts, positions } = fileLayout(about);
  const bulging = [];
  about.letters.split('').forEach((name, letter) => {
    // Piece 1 is the palm and the base of the thumb. The palm ends at about y = 0, where the wrist is.
    let lowest = Infinity;
    for (let point = 0; point < about.points; point += 1) {
      if (shapes.readUInt8(facts + point * 4) === 1) {
        lowest = Math.min(lowest, shapes.readInt16LE(positions + (letter * about.points + point) * 6 + 2) * about.unit);
      }
    }
    if (lowest < -0.05) {
      bulging.push(name + ' by ' + (-lowest).toFixed(2));
    }
  });
  assert.deepEqual(bulging, []);
});

test('the front of the hand follows your finger when you drag', () => {
  const listeners = {};
  const svg = { // just enough of an <svg> to drag
    addEventListener: (name, listener) => { listeners[name] = listener; },
    setPointerCapture: () => {},
    classList: { add: () => {}, remove: () => {} },
  };
  let turn = null;
  enableDragToTurn(svg, (newTurn) => { turn = { ...newTurn }; });
  const drag = (x, y) => {
    listeners.pointerdown({ clientX: 100, clientY: 100, pointerId: 1, preventDefault: () => {} });
    listeners.pointermove({ clientX: 100 + x, clientY: 100 + y });
    listeners.pointerup({});
    const front = applyRotations([0, 0, 1], [['y', turn.yaw], ['x', turn.pitch]]);
    listeners.dblclick({ preventDefault: () => {} });
    return front;
  };
  globalThis.window = { getSelection: () => null };
  assert.ok(drag(40, 0)[0] > 0.1, 'dragging right should move the front to the right');
  assert.ok(drag(0, -40)[1] > 0.1, 'dragging up should move the front up');
  assert.ok(drag(0, 40)[1] < -0.1, 'dragging down should move the front down');
});

test('turning a hand keeps the picture the same size, with the whole hand inside', () => {
  for (const [letter, pose] of Object.entries(POSES)) {
    const { landmarks } = buildHand(pose);
    const { viewBox, center } = computeFrame(landmarks, [], false);
    for (let yaw = 0; yaw < 360; yaw += 30) {
      for (let pitch = -80; pitch <= 80; pitch += 40) {
        const turn = [['y', yaw], ['x', pitch]];
        const middle = applyRotations(center, turn);
        const reach = Math.max(...landmarks.map((point) => {
          const turned = applyRotations(point, turn);
          return Math.max(Math.abs(turned[0] - middle[0]), Math.abs(turned[1] - middle[1]));
        }));
        assert.ok(reach + 0.45 <= viewBox[2] / 2, letter + ' leaves the picture at ' + yaw + ', ' + pitch);
      }
    }
  }
});

test('before the hands load, drawHand says so, and the flat drawing is used', () => {
  assert.equal(drawHand('A', {}), null);
});
