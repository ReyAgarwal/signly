/**
 * liveCoach.js
 * ------------
 * The live coaching that Learn and Spell share. For each camera picture it asks
 * coaching.js what to fix, keeps the answer steady, and says what to show.
 */

import { HintSmoother } from './smoothing.js';
import { findCorrection, correctionMessage } from './coaching.js';

/**
 * Creates a live coach for one screen.
 * @param {Object} app - Shared app helpers and data (see main.js). Uses app.ranges.
 * @returns {{reset:function():void, advise:function(Object, string, Object):Object}} The coach.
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
     * @returns {{text:string, kind:''|'fix', correction:Object|null}}
     *   text = the sentence, kind = how the hint should look, correction = what to draw.
     */
    advise(hand, target, guess) {
      // A guess with few votes isn't a real sighting of that letter, so don't use it.
      const seen = guess.confidence >= app.minConfidence ? guess.letter : null;
      const correction = steadyHint.update(findCorrection(hand, target, seen, app.ranges));
      return {
        text: correctionMessage(correction, target, seen),
        // Red means "this is wrong." If the coach isn't sure, the hint stays neutral.
        kind: correction?.sure ? 'fix' : '',
        correction,
      };
    },
  };
}
