/**
 * handTracking.js
 * ---------------
 * Two small helpers that watch the hand over TIME, not just in one picture:
 *
 *   HandednessTracker  Is this a left or a right hand? MediaPipe guesses again for
 *                      every picture and sometimes flips for a moment. A flipped guess
 *                      mirrors the whole hand, so the letter jumps too.
 *   MotionMeter        Is the hand holding still? A shape seen while the hand is
 *                      still moving isn't an answer yet, so it shouldn't count as a miss.
 *
 * Time is passed in as a number, so Node can test this without a real clock.
 */

import { WRIST, MIDDLE_KNUCKLE } from './landmarks.js';

/** How quickly the tracker changes its mind, in milliseconds. */
const HANDEDNESS_MEMORY_MS = 300;

/** How sure we are of the Right / Left setting before seeing the hand (0.5 = no idea, 1 = certain). */
const SETTING_TRUST = 0.8;

/** After this long without a hand, start over from the setting. */
const FORGET_AFTER_MS = 1000;

/** Decides whether the hand is a left or a right hand, calmly. */
export class HandednessTracker {
  /** Creates a tracker that hasn't seen a hand yet. */
  constructor() {
    this.chanceLeft = null;
    this.lastSeenMs = -Infinity;
  }

  /**
   * Adds MediaPipe's guess for one picture and returns the steady answer.
   * @param {string} label - MediaPipe's guess: "Left" or "Right".
   * @param {number} score - How sure MediaPipe is (0 to 1).
   * @param {boolean} userIsLeftHanded - The Right / Left setting at the top of the page.
   * @param {number} nowMs - The current time.
   * @returns {'Left'|'Right'} The steady answer.
   */
  update(label, score, userIsLeftHanded, nowMs) {
    const elapsed = nowMs - this.lastSeenMs;
    if (this.chanceLeft === null || elapsed > FORGET_AFTER_MS) {
      this.chanceLeft = userIsLeftHanded ? SETTING_TRUST : 1 - SETTING_TRUST;
    }
    const seenLeft = label === 'Left' ? score : 1 - score;
    // Move part of the way toward the new guess. More time passed = move further.
    const step = 1 - Math.exp(-Math.min(elapsed, FORGET_AFTER_MS / 10) / HANDEDNESS_MEMORY_MS);
    this.chanceLeft += (seenLeft - this.chanceLeft) * step;
    this.lastSeenMs = nowMs;
    return this.chanceLeft > 0.5 ? 'Left' : 'Right';
  }
}

/** Compare the hand with where it was this long ago. */
const MOTION_WINDOW_MS = 300;

/** Slower than this counts as still, in palms per second (about 4 cm per second). */
const STILL_SPEED = 0.5;

/** The points that show movement best: the wrist and the five fingertips. */
const WATCHED_POINTS = [WRIST, 4, 8, 12, 16, 20];

/** Measures how fast the hand is moving. */
export class MotionMeter {
  /** Creates a meter that hasn't seen a hand yet. */
  constructor() {
    this.recent = [];
  }

  /** Forgets everything (when the hand leaves the picture). @returns {void} */
  reset() {
    this.recent = [];
  }

  /**
   * Adds one picture's hand and says whether the hand is holding still.
   * @param {Array<{x:number, y:number}>} landmarks - MediaPipe's points.
   * @param {number} nowMs - The current time.
   * @returns {boolean} True if it barely moved during the last 0.3 seconds. False until
   *   we've watched it for that long.
   */
  isStill(landmarks, nowMs) {
    this.recent.push({ landmarks, timeMs: nowMs });
    // Keep one picture that's older than the window, to compare with.
    while (this.recent.length > 2 && nowMs - this.recent[1].timeMs >= MOTION_WINDOW_MS) {
      this.recent.shift();
    }
    const before = this.recent[0];
    const elapsedMs = nowMs - before.timeMs;
    if (elapsedMs < MOTION_WINDOW_MS) {
      return false;
    }
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const palm = distance(landmarks[WRIST], landmarks[MIDDLE_KNUCKLE]) || 1;
    const moved = WATCHED_POINTS.reduce((sum, i) => sum + distance(landmarks[i], before.landmarks[i]), 0) / WATCHED_POINTS.length;
    return moved / palm / (elapsedMs / 1000) < STILL_SPEED;
  }
}
