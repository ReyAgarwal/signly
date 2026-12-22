/**
 * motion.js
 * ---------
 * EXPERIMENTAL: checks J and Z, the two letters you draw in the air.
 *
 * k-NN looks at one picture at a time, so it can't see movement. This file follows one
 * fingertip over time (the pinky for J, the index finger for Z) and compares the path
 * it draws with the path it should draw:
 *
 *   1. RECORD   Wait for the starting handshape, held still. Then save the fingertip's
 *               position in every picture until it stops.
 *   2. RESAMPLE Turn the path into 32 points an equal distance apart, so drawing
 *               slowly and drawing fast give the same points.
 *   3. SCALE    Move the path's center to (0, 0) and make its longest side 1, so where
 *               you drew it and how big don't matter.
 *   4. COMPARE  Average the distance from each point to the same point on the right
 *               path. Try a few small tilts, because nobody draws perfectly level.
 *
 * Steps 2 to 4 come from the "$1 Unistroke Recognizer" (Wobbrock, Wilson, and Li, 2007),
 * a well-known simple way to recognize drawn shapes. The code here is our own.
 *
 * We have no recordings of real people signing J and Z, so this has only been tested with
 * made-up paths. That's why the app calls it experimental and never saves the result.
 *
 * Pure logic (no web page code), so it can be unit tested.
 */

import { WRIST, MIDDLE_KNUCKLE } from './landmarks.js';
import { measureHand } from './measure.js';

/** Which fingertip draws each letter, and the finger that must be up. */
const DRAWING_FINGER = { J: { name: 'pinky', tip: 20 }, Z: { name: 'index', tip: 8 } };

/**
 * The right paths, from the signer's own point of view (x = right, y = down) for a
 * right-handed signer. A left-handed signer draws the mirror image.
 */
const RIGHT_PATHS = {
  J: [[1, 0], [1, 0.75], [0.93, 0.92], [0.75, 1], [0.5, 1], [0.3, 0.9], [0.22, 0.72]],
  Z: [[0, 0], [1, 0], [0, 1], [1, 1]],
};

/** How many points a path is turned into. */
const PATH_POINTS = 32;

/** Tilts to try, in degrees. */
const TILTS = [-20, -10, 0, 10, 20];

/**
 * A path this close on average (as a share of its size) is accepted. Looser than this, a
 * plain line down starts to pass as a J (see tests/motion.test.js).
 */
export const PATH_LIMIT = 0.19;

/** A path must be at least this big, in palms. Smaller is just a shaky hand. */
const MIN_PATH_SIZE = 0.5;

/** A finger bent less than this (degrees) is up. The others must be bent more than CURLED. */
const UP = 70;
const CURLED = 90;

/** Hold the starting shape this long before drawing. */
const READY_MS = 300;

/** Moving further than this from the start (in palms) means the drawing has begun. */
const STARTED_MOVING = 0.15;

/** The fingertip has stopped if it moves less than this (in palms) during STOPPED_MS. */
const STOPPED_MOVING = 0.08;
const STOPPED_MS = 250;

/** Give up on a drawing that takes longer than this. */
const MAX_DRAWING_MS = 4000;

/** @returns {number} The distance between two [x, y] points. */
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Turns a path into points that are an equal distance apart.
 * @param {number[][]} path - [x, y] points in the order they were drawn.
 * @param {number} count - How many points to make.
 * @returns {number[][]} The new points. The first and last stay where they were.
 */
export function resample(path, count = PATH_POINTS) {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += distance(path[i - 1], path[i]);
  }
  const gap = total / (count - 1);
  const result = [path[0]];
  let walked = 0; // distance since the last new point
  for (let i = 1; i < path.length; i++) {
    let from = path[i - 1];
    let left = distance(from, path[i]);
    while (walked + left >= gap && gap > 0 && result.length < count) {
      const share = (gap - walked) / left;
      from = [from[0] + (path[i][0] - from[0]) * share, from[1] + (path[i][1] - from[1]) * share];
      result.push(from);
      left = distance(from, path[i]);
      walked = 0;
    }
    walked += left;
  }
  // Rounding can leave us one point short.
  while (result.length < count) {
    result.push(path[path.length - 1]);
  }
  return result;
}

/**
 * Finds how big a path is.
 * @param {number[][]} path - [x, y] points.
 * @returns {number} Its width or height, whichever is longer.
 */
export function pathSize(path) {
  const xs = path.map((point) => point[0]);
  const ys = path.map((point) => point[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/**
 * Moves a path's center to (0, 0) and makes its longest side 1.
 * @param {number[][]} path - [x, y] points.
 * @returns {number[][]} The new path.
 */
function centerAndScale(path) {
  const size = pathSize(path) || 1;
  const middleX = path.reduce((sum, point) => sum + point[0], 0) / path.length;
  const middleY = path.reduce((sum, point) => sum + point[1], 0) / path.length;
  return path.map(([x, y]) => [(x - middleX) / size, (y - middleY) / size]);
}

/**
 * Turns a path around (0, 0).
 * @param {number[][]} path - [x, y] points.
 * @param {number} degrees - How far.
 * @returns {number[][]} The new path.
 */
function rotate(path, degrees) {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return path.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
}

/**
 * Measures how different a drawn path is from the right one.
 * @param {number[][]} path - The drawn path, from a right-handed signer's own point of view.
 * @param {'J'|'Z'} letter - The letter.
 * @returns {number} The average distance between matching points, as a share of the path's
 *   size. 0 = perfect.
 */
export function pathDifference(path, letter) {
  const drawn = centerAndScale(resample(path));
  const right = centerAndScale(resample(RIGHT_PATHS[letter]));
  const differences = TILTS.map((tilt) => {
    const tilted = rotate(drawn, tilt);
    return tilted.reduce((sum, point, i) => sum + distance(point, right[i]), 0) / PATH_POINTS;
  });
  return Math.min(...differences);
}

/**
 * Explains what's wrong with a path that wasn't accepted.
 * @param {number[][]} path - The drawn path.
 * @param {'J'|'Z'} letter - The letter.
 * @returns {string} What to do differently.
 */
export function describePathProblem(path, letter) {
  const [startX, startY] = path[0];
  const [endX] = path[path.length - 1];
  const size = pathSize(path);
  const lowest = Math.max(...path.map((point) => point[1]));
  if (letter === 'J') {
    if (lowest - startY < size * 0.5) {
      return 'Start by moving your pinky down.';
    }
    if (endX > startX + size * 0.15) {
      return 'Curve the other way at the bottom, toward your thumb side.';
    }
    if (endX > startX - size * 0.2) {
      return 'At the bottom, curve toward your thumb side to finish the J.';
    }
    return 'Go straight down first, then make a small curve toward your thumb side.';
  }
  const early = path[Math.floor(path.length / 5)];
  if (early[0] < startX - size * 0.1) {
    return 'Start the other way. The first stroke goes away from your thumb side.';
  }
  return 'A Z has three strokes: across, diagonally down and back, then across again.';
}

/** Follows the hand and decides when a J or a Z has been drawn. */
export class MotionTracker {
  /** @param {'J'|'Z'} letter - The letter to look for. */
  constructor(letter) {
    this.letter = letter;
    this.reset();
  }

  /** Starts over, waiting for the starting handshape. @returns {void} */
  reset() {
    this.state = 'waiting';
    this.readySinceMs = null;
    this.path = []; // { point: [x, y], timeMs }
  }

  /**
   * Checks for the starting handshape: only the drawing finger is up.
   * @param {number[][]} points - The normalized hand.
   * @returns {boolean} True if it's right.
   */
  isStartShape(points) {
    const hand = measureHand(points);
    return ['index', 'middle', 'ring', 'pinky'].every((finger) => {
      const bend = hand['knuckle_' + finger] + hand['hook_' + finger];
      return finger === DRAWING_FINGER[this.letter].name ? bend < UP : bend > CURLED;
    });
  }

  /**
   * Finds the drawing fingertip, measured in palms, from the signer's own point of view.
   * The camera faces you, so your right is its left. That's why x is flipped, and
   * not flipping it for a left hand gives the mirror image we want.
   * @param {Object} hand - The processed hand (see buildHand in main.js).
   * @returns {number[]} [x, y].
   */
  tipPosition(hand) {
    const { landmarks, aspectRatio, handedness } = hand;
    const palm = Math.hypot(
      (landmarks[WRIST].x - landmarks[MIDDLE_KNUCKLE].x) * aspectRatio,
      landmarks[WRIST].y - landmarks[MIDDLE_KNUCKLE].y,
    );
    // The palm looks smaller as the wrist twists, so keep the size from the start.
    this.palm = this.state === 'waiting' ? palm : this.palm;
    const tip = landmarks[DRAWING_FINGER[this.letter].tip];
    const x = (tip.x * aspectRatio) / this.palm;
    return [handedness === 'Left' ? x : -x, tip.y / this.palm];
  }

  /**
   * Adds one picture's hand.
   * @param {Object} hand - The processed hand.
   * @param {number} nowMs - The current time.
   * @returns {{state:'waiting'|'ready'|'drawing'|'correct'|'wrong', message:string}} What's happening.
   *   message = what to fix, when the state is "wrong".
   */
  update(hand, nowMs) {
    const point = this.tipPosition(hand);
    if (this.state === 'waiting') {
      return this.waitForStart(hand, point, nowMs);
    }
    this.path.push({ point, timeMs: nowMs });
    if (this.state === 'ready') {
      if (distance(point, this.path[0].point) < STARTED_MOVING) {
        // Still holding. Forget the waiting time, so it isn't part of the drawing.
        this.path = [this.path[0]];
        return { state: 'ready', message: '' };
      }
      this.state = 'drawing';
      this.drawingSinceMs = nowMs;
    }
    if (!this.hasStopped(nowMs) && nowMs - this.drawingSinceMs < MAX_DRAWING_MS) {
      return { state: 'drawing', message: '' };
    }
    return this.finish();
  }

  /**
   * Waits until the starting handshape has been held for a moment.
   * @param {Object} hand - The processed hand.
   * @param {number[]} point - Where the fingertip is.
   * @param {number} nowMs - The current time.
   * @returns {{state:string, message:string}} "waiting" or "ready".
   */
  waitForStart(hand, point, nowMs) {
    if (!hand.isStill || !this.isStartShape(hand.points)) {
      this.readySinceMs = null;
      return { state: 'waiting', message: '' };
    }
    this.readySinceMs ??= nowMs;
    if (nowMs - this.readySinceMs >= READY_MS) {
      this.state = 'ready';
      this.path = [{ point, timeMs: nowMs }];
    }
    return { state: this.state, message: '' };
  }

  /**
   * Checks whether the fingertip has stopped.
   * @param {number} nowMs - The current time.
   * @returns {boolean} True if it barely moved during the last quarter of a second.
   */
  hasStopped(nowMs) {
    const recent = this.path.filter((one) => nowMs - one.timeMs <= STOPPED_MS);
    const watchedLongEnough = nowMs - this.drawingSinceMs >= STOPPED_MS;
    return watchedLongEnough && pathSize(recent.map((one) => one.point)) < STOPPED_MOVING;
  }

  /**
   * Judges the finished drawing, then gets ready for another try.
   * @returns {{state:'correct'|'wrong'|'waiting', message:string}} The result.
   */
  finish() {
    const path = this.path.map((one) => one.point);
    const letter = this.letter;
    this.reset();
    if (pathSize(path) < MIN_PATH_SIZE) {
      return { state: 'waiting', message: '' };
    }
    if (pathDifference(path, letter) <= PATH_LIMIT) {
      return { state: 'correct', message: '' };
    }
    return { state: 'wrong', message: describePathProblem(path, letter) };
  }
}
