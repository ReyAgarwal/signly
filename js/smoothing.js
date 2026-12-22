/**
 * smoothing.js
 * ------------
 * Makes the recognized letter steady instead of flickery.
 *
 * The camera sends up to 30 pictures (frames) per second, and k-NN guesses a
 * letter for each one. Hands wobble, so the raw guesses can jump around:
 * "B B B D B B B S B B". Two tricks calm this down:
 *
 *   1. MAJORITY VOTE: look at the guesses from the last third of a second and pick
 *      the most common one. It only counts as "stable" if it wins at least 60%.
 *   2. HOLD TO LOCK: the stable letter must stay the same for 0.5 seconds
 *      before we "lock it in" (accept it as the user's answer). The lock
 *      fires only ONCE per hold, so holding "B" for 3 seconds still counts
 *      as one "B".
 *
 * Everything is measured in TIME, not in frames. A slow laptop might only manage 10
 * frames a second, and "the last 10 frames" would then be a whole second.
 *
 * Time is passed in as a number (milliseconds) instead of read from the
 * clock, which makes this file easy to unit test.
 */

/** How far back the vote looks, in milliseconds. */
export const DEFAULT_WINDOW_MS = 330;

/** How much of the window must agree for a letter to be "stable" (60%). */
export const DEFAULT_MIN_AGREEMENT = 0.6;

/** How long (ms) a stable letter must be held before it locks in. */
export const DEFAULT_HOLD_MS = 500;

/**
 * Adds something to a list of recent things and drops the ones that are too old.
 * @param {Array<{value:*, timeMs:number}>} recent - The list (changed in place).
 * @param {*} value - What to add.
 * @param {number} nowMs - The current time.
 * @param {number} windowMs - How far back to remember.
 * @returns {void}
 */
function remember(recent, value, nowMs, windowMs) {
  recent.push({ value, timeMs: nowMs });
  while (nowMs - recent[0].timeMs > windowMs) {
    recent.shift();
  }
}

/**
 * Finds the most common value in a list.
 * @param {Array<string|null>} labels - Recent guesses. null means "no hand / not sure".
 * @returns {{label:string|null, count:number}} The winner and how many votes it got.
 */
export function majorityVote(labels) {
  const counts = new Map();
  for (const label of labels) {
    const previous = counts.get(label) ?? 0;
    counts.set(label, previous + 1);
  }

  let bestLabel = null;
  let bestCount = 0;
  for (const [label, count] of counts) {
    // Strictly greater: on a tie, the label we saw first keeps the lead.
    if (count > bestCount) {
      bestLabel = label;
      bestCount = count;
    }
  }
  return { label: bestLabel, count: bestCount };
}

/**
 * Keeps track of recent guesses and decides when a letter is locked in.
 */
export class LetterSmoother {
  /**
   * Creates a smoother.
   * @param {{windowMs?:number, minAgreement?:number, holdMs?:number}} options
   *   windowMs = how far back the vote looks, minAgreement = fraction that must agree,
   *   holdMs = how long to hold before locking.
   */
  constructor(options = {}) {
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.minAgreement = options.minAgreement ?? DEFAULT_MIN_AGREEMENT;
    this.holdMs = options.holdMs ?? DEFAULT_HOLD_MS;
    this.reset();
  }

  /**
   * Forgets everything, as if the smoother were brand new.
   * Useful after a correct answer so the same letter can be signed again.
   * @returns {void}
   */
  reset() {
    this.recentGuesses = [];
    this.currentLetter = null;
    this.stableSince = 0;
    this.alreadyLocked = false;
  }

  /**
   * Adds one new guess and reports the smoothed result.
   * @param {string|null} letter - This frame's guess (null = no hand or low confidence).
   * @param {number} nowMs - The current time in milliseconds.
   * @returns {{stableLetter:string|null, holdProgress:number, lockedLetter:string|null}}
   *   stableLetter = the steady letter right now (or null),
   *   holdProgress = 0 to 1, how close we are to locking,
   *   lockedLetter = a letter ONLY on the one frame it locks in, otherwise null.
   */
  update(letter, nowMs) {
    remember(this.recentGuesses, letter, nowMs, this.windowMs);
    const stableLetter = this.findStableLetter(nowMs);

    // If the stable letter changed, restart the hold timer.
    if (stableLetter !== this.currentLetter) {
      this.currentLetter = stableLetter;
      this.stableSince = nowMs;
      this.alreadyLocked = false;
    }

    if (stableLetter === null) {
      return { stableLetter: null, holdProgress: 0, lockedLetter: null };
    }

    const heldForMs = nowMs - this.stableSince;
    const holdProgress = Math.min(1, heldForMs / this.holdMs);

    let lockedLetter = null;
    if (heldForMs >= this.holdMs && !this.alreadyLocked) {
      lockedLetter = stableLetter;
      this.alreadyLocked = true;
    }

    return { stableLetter, holdProgress, lockedLetter };
  }

  /**
   * Runs the majority vote over the recent guesses.
   * @param {number} nowMs - The current time.
   * @returns {string|null} The stable letter, or null if no letter wins enough votes.
   */
  findStableLetter(nowMs) {
    // Don't decide from the very first pictures: one guess out of one is "100%
    // agreement". Wait until the guesses cover 60% of the window.
    const watchedMs = nowMs - this.recentGuesses[0].timeMs;
    if (watchedMs < this.windowMs * this.minAgreement) {
      return null;
    }
    const vote = majorityVote(this.recentGuesses.map((guess) => guess.value));
    return vote.count / this.recentGuesses.length >= this.minAgreement ? vote.label : null;
  }
}

/** How far back the vote on which correction to show looks, in milliseconds. */
export const DEFAULT_HINT_WINDOW_MS = 400;

/** A new fix appears when it's in at least this share of the recent frames... */
const APPEAR_SHARE = 0.5;

/** ...and stays until it's in fewer than this share. The gap stops a borderline finger from flickering. */
const STAY_SHARE = 0.25;

/**
 * Keeps the coach's advice steady. Each frame might suggest different fixes, so each fix
 * needs enough votes from the last 0.4 seconds (the same idea as LetterSmoother).
 */
export class HintSmoother {
  /**
   * Creates a hint smoother.
   * @param {number} windowMs - How far back the vote looks.
   */
  constructor(windowMs = DEFAULT_HINT_WINDOW_MS) {
    this.windowMs = windowMs;
    this.reset();
  }

  /**
   * Forgets all recent advice.
   * @returns {void}
   */
  reset() {
    this.recent = [];
    /** The messages on screen now, in order. */
    this.shown = [];
  }

  /**
   * Adds this frame's corrections and returns the steady ones.
   * @param {Array<{message:string}>} corrections - This frame's suggestions (from coaching.js), most important first.
   * @param {number} nowMs - The current time.
   * @returns {Object[]} The corrections to show. Ones already on screen keep their place, so lines don't swap.
   */
  update(corrections, nowMs) {
    remember(this.recent, corrections, nowMs, this.windowMs);
    const frames = this.recent.map((one) => one.value);
    // Two corrections are "the same" if they say the same thing. Keep the newest one with each message.
    const newest = new Map(frames.flat().map((one) => [one.message, one]));
    const votes = (message) => frames.filter((frame) => frame.some((one) => one.message === message)).length;

    let steady = [...newest.keys()].filter((message) => (
      votes(message) / frames.length >= (this.shown.includes(message) ? STAY_SHARE : APPEAR_SHARE)
    ));
    if (steady.length === 0) {
      // The advice keeps changing. Show whichever top fix came up most, unless that's "nothing."
      const winner = majorityVote(frames.map((frame) => frame[0]?.message ?? null)).label;
      steady = winner === null ? [] : [winner];
    }

    const kept = this.shown.filter((message) => steady.includes(message));
    const added = steady.filter((message) => !kept.includes(message)).sort((first, second) => votes(second) - votes(first));
    this.shown = [...kept, ...added];
    return this.shown.map((message) => newest.get(message));
  }
}
