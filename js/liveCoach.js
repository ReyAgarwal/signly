/**
 * liveCoach.js
 * ------------
 * The live coaching that Learn and Spell share. For each camera picture it asks
 * coaching.js what to fix, keeps the answer steady, and says what to show.
 */

import { MIN_CONFIDENCE } from './classifier.js';
import { MISS_CONFIDENCE } from './progress.js';
import { HintSmoother } from './smoothing.js';
import { findCorrections, keepCompatible, describeCorrections, correctionMessage } from './coaching.js';

/**
 * Describes what the coach sees, for the small line under the hint.
 * @param {{letter:string, confidence:number, known:boolean}} guess - From classify().
 * @returns {string} For example "I see: B (92% sure)".
 */
export function describeGuess(guess) {
  if (!guess.known) {
    return 'I don\'t see a letter I know yet.';
  }
  return 'I see: ' + guess.letter + ' (' + Math.round(guess.confidence * 100) + '% sure)';
}

/**
 * Creates a live coach for one screen.
 * @param {Object} app - Shared app helpers and data (see main.js). Uses app.ranges.
 * @returns {{reset:function():void, advise:function(Object, string, Object, number):Object}} The coach.
 */
export function createLiveCoach(app) {
  const steadyHint = new HintSmoother();

  return {
    /** Forgets recent advice (for a new letter, or after a correct sign). @returns {void} */
    reset() {
      steadyHint.reset();
    },

    /**
     * Decides what to tell the user about a hand that isn't right yet.
     * @param {Object} hand - The processed hand (see buildHand in main.js).
     * @param {string} target - The letter the user is trying to make.
     * @param {{letter:string, confidence:number}} guess - What k-NN sees.
     * @param {number} nowMs - The current time.
     * @returns {{text:string, kind:string, correction:Object}}
     *   text = what to fix (one fix on each line), kind = how the hint should look
     *   ("fix" = red, "list" = smaller, so several lines fit), correction = what to draw.
     */
    advise(hand, target, guess, nowMs) {
      // A guess with few votes isn't a real sighting of that letter, so don't use it.
      const seen = guess.confidence >= MIN_CONFIDENCE ? guess.letter : null;
      const steady = steadyHint.update(
        findCorrections(hand, target, seen, app.ranges, guess.confidence >= MISS_CONFIDENCE), nowMs,
      );
      // Fixes from different moments can clash, so check again that they make sense together.
      const correction = describeCorrections(keepCompatible(steady));
      return {
        text: correctionMessage(correction.sentences, target, seen),
        // Red means "this is wrong." If the coach isn't sure, the hint stays neutral.
        kind: (correction.sure ? 'fix' : '') + (correction.sentences.length > 1 ? ' list' : ''),
        correction,
      };
    },
  };
}
