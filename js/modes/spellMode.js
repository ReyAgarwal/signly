/**
 * spellMode.js
 * ------------
 * The Spell screen: type any word or sentence, and the coach teaches you
 * how to fingerspell it, one letter at a time.
 *
 *   1. phrase.js turns the text into letters ("Hi you" -> H I · Y O U).
 *   2. For each letter, we show its diagram, tip, and "watch out" note.
 *   3. The camera checks your sign (k-NN + smoothing, like Learn mode) and
 *      says what to fix. Sign it correctly and it moves to the next letter.
 *   4. J and Z are drawn in the air. An experimental check (motion.js) follows
 *      the fingertip, and you can always press Skip instead.
 */

import { cardLetters, renderWordCards } from '../handCards.js';
import { LETTER_MIXUPS } from '../letters.js';
import { parsePhrase } from '../phrase.js';
import { LetterSmoother } from '../smoothing.js';
import { createLiveCoach, describeGuess } from '../liveCoach.js';
import { countsAsMiss } from '../progress.js';
import { MotionTracker } from '../motion.js';
import { renderHandDiagram, enableDragToTurn, diagramNote } from '../diagram.js';
import { byId, makeElement, announce, setMeter, showSuccessBurst, renderSteps } from '../ui.js';

/** After moving to a new letter, give the user this long to change handshape. */
const GET_READY_MS = 1000;

/** Pause after a correct letter (so the user sees the green tile) before moving on. */
const NEXT_LETTER_DELAY_MS = 700;

/** How long a "that looked like X" message stays before finger hints return. */
const WRONG_MESSAGE_MS = 1500;

/** How long the advice after a wrong J or Z stays. */
const MOTION_MESSAGE_MS = 3000;

/** What to do before drawing J or Z. */
const MOTION_START = {
  J: 'Hold up just your pinky, and keep it still for a moment.',
  Z: 'Point up with just your index finger, and keep it still for a moment.',
};

/**
 * Creates the Spell mode.
 * @param {Object} app - Shared app helpers and data (see main.js).
 * @returns {{enter:function, exit:function, onFrame:function, handleShortcut:function}} The mode.
 */
export function createSpellMode(app) {
  const smoother = new LetterSmoother();
  const coach = createLiveCoach(app);
  const disputeButton = byId('spell-dispute');
  let steps = [];
  let progress = []; // one entry per step: 'todo', 'done', or 'skipped'
  let position = 0;
  let finished = false;
  let waitingToAdvance = false;
  let getReadyUntilMs = 0;
  let advanceTimer = null;
  let shownDiagramKey = '';
  let keepMessageUntilMs = 0;
  let turn = { yaw: 0, pitch: 0 };
  let motionTracker = null; // follows the fingertip for J and Z

  const input = byId('spell-input');
  const hintText = byId('spell-hint');
  const seeingText = byId('spell-seeing');
  const diagram = byId('spell-diagram');

  /**
   * Shows a message in the hint area.
   * @param {string} text - The message.
   * @param {string} kind - '' = neutral, 'fix' = something to change (red), 'fix list' = several things,
   *   'good' = it looks right (green).
   * @returns {void}
   */
  function setHint(text, kind = '') {
    hintText.textContent = text;
    hintText.className = ('hint ' + kind).trim();
    announce(text);
  }

  /**
   * Like setHint, but doesn't cover up a recent "that looked like X" message.
   * @param {string} text - The message.
   * @param {''|'fix'|'good'} kind - See setHint.
   * @param {number} nowMs - performance.now() time.
   * @returns {void}
   */
  function setLiveHint(text, kind, nowMs) {
    if (nowMs >= keepMessageUntilMs) {
      setHint(text, kind);
    }
  }

  /**
   * Draws the diagram for the current letter, only if something changed.
   * @param {Object|null} correction - What to fix (see coaching.js), or null.
   * @returns {void}
   */
  function showDiagram(correction) {
    // J and Z have their own diagrams, with an arrow showing the movement.
    const letter = steps[position].letter;
    const flipX = app.settings.flipDiagrams;
    const key = [letter, correction?.fingers, correction?.arrow, flipX, turn.yaw, turn.pitch].join('|');
    if (key !== shownDiagramKey) {
      shownDiagramKey = key;
      renderHandDiagram(diagram, letter, {
        flipX, turn, highlightFingers: correction?.fingers, arrow: correction?.arrow,
      });
    }
  }

  /**
   * Draws the whole phrase as small tiles, grouped by word.
   * @returns {void}
   */
  function renderPhrase() {
    const container = byId('spell-phrase');
    container.replaceChildren();
    let wordBox = null;
    let currentWordIndex = -1;
    steps.forEach((step, index) => {
      if (step.wordIndex !== currentWordIndex) {
        currentWordIndex = step.wordIndex;
        wordBox = makeElement('span', 'phrase-word');
        container.append(wordBox);
      }
      const tile = makeElement('span', 'phrase-letter', step.letter);
      if (progress[index] !== 'todo') {
        tile.classList.add(progress[index]);
      }
      if (step.kind === 'motion') {
        tile.classList.add('motion');
      }
      if (index === position && !finished) {
        tile.classList.add('current');
      }
      wordBox.append(tile);
    });
  }

  /**
   * Shows everything for the current letter: big letter, diagram, tips.
   * @returns {void}
   */
  function renderCurrentLetter() {
    const step = steps[position];
    byId('spell-current-letter').textContent = step.letter;
    byId('spell-step').textContent = 'Letter ' + (position + 1) + ' of ' + steps.length;
    // Each letter starts from the normal view, even if the last one was turned.
    turn = { yaw: 0, pitch: 0 };
    resetTurn.silently();
    shownDiagramKey = '';
    showDiagram(null);
    const note = diagramNote(step.letter);
    diagram.parentElement.querySelector('figcaption').textContent = step.kind === 'motion'
      ? 'Start shape + movement (dot = start)'
      : (note ? note + ' · ' : '') + 'drag to turn it';
    renderSteps(byId('spell-steps'), step.letter);

    if (step.kind === 'motion') {
      byId('spell-mixup').textContent = '';
      motionTracker = new MotionTracker(step.letter);
      seeingText.textContent = 'Checking movement is experimental. If it gets you wrong, press Skip.';
      setHint(MOTION_START[step.letter]);
      return;
    }
    byId('spell-mixup').textContent = LETTER_MIXUPS[step.letter];
    setHint('Make the letter ' + step.letter + ' and hold it steady.');
  }

  /**
   * Moves to a letter of the phrase.
   * @param {number} index - Which letter (0 = first).
   * @returns {void}
   */
  function goToStep(index) {
    clearTimeout(advanceTimer);
    waitingToAdvance = false;
    finished = false;
    position = Math.max(0, Math.min(steps.length - 1, index));
    // Going back to a letter means practicing it again.
    progress[position] = 'todo';
    smoother.reset();
    coach.reset();
    disputeButton.hidden = true;
    // Without this pause, the shape the hand is already holding could lock in right away.
    getReadyUntilMs = performance.now() + GET_READY_MS;
    setMeter(byId('spell-hold-bar'), 0);
    seeingText.textContent = '';
    renderPhrase();
    renderCurrentLetter();
  }

  /**
   * Marks the current letter as done or skipped, then moves on (or finishes).
   * @param {'done'|'skipped'} result - How the letter ended.
   * @returns {void}
   */
  function completeCurrentLetter(result) {
    progress[position] = result;
    if (position >= steps.length - 1) {
      finishPhrase();
      return;
    }
    goToStep(position + 1);
  }

  /**
   * Shows the "all done" state.
   * @returns {void}
   */
  function finishPhrase() {
    finished = true;
    waitingToAdvance = false;
    clearTimeout(advanceTimer);
    renderPhrase();
    const signed = progress.filter((p) => p === 'done').length;
    byId('spell-current-letter').textContent = '✓';
    byId('spell-step').textContent = 'Finished';
    setMeter(byId('spell-hold-bar'), 0);
    const next = ' Type a new phrase, or press Start over.';
    if (signed === 0) {
      setHint('You skipped every letter.' + next);
      return;
    }
    setHint('Done! You signed ' + signed + ' of ' + steps.length + ' letters.' + next, 'good');
    // Only a word with nothing skipped counts as spelled.
    if (signed === steps.length) {
      showSuccessBurst('You spelled it!');
    }
  }

  /**
   * Starts teaching a new phrase.
   * @param {string} text - What the user typed.
   * @returns {void}
   */
  function startLesson(text) {
    const parsed = parsePhrase(text);
    const note = byId('spell-form-note');
    if (parsed.steps.length === 0) {
      note.textContent = 'Type at least one letter (A to Z).';
      return;
    }
    const notes = [];
    if (parsed.skipped.length > 0) {
      notes.push('Skipped ' + parsed.skipped.join(' ') + ' (numbers and punctuation have their own signs).');
    }
    if (parsed.tooLong) {
      notes.push('Only the first 60 characters are used.');
    }
    note.textContent = notes.join(' ');

    steps = parsed.steps;
    progress = steps.map(() => 'todo');
    byId('spell-empty').hidden = true;
    byId('spell-lesson').hidden = false;
    // Take the cursor out of the text box so the arrow-key shortcuts work.
    input.blur();
    goToStep(0);
  }

  /**
   * Handles a letter that just locked in: move on if right, coach if wrong.
   * @param {string} lockedLetter - The letter the coach locked in.
   * @param {Object} hand - The hand at that moment (used for "keep learning").
   * @param {Object} guess - What the coach sees at that moment.
   * @returns {void}
   */
  function handleLock(lockedLetter, hand, guess) {
    const target = steps[position].letter;
    const correct = lockedLetter === target;
    if (!correct && !countsAsMiss(guess, hand)) {
      return;
    }
    app.recordAttempt(target, correct, 'spell', true); // Spell always shows the picture
    disputeButton.hidden = correct;
    if (!correct) {
      setHint('That looked like ' + lockedLetter + '. Check the picture and try again.', 'fix');
      keepMessageUntilMs = performance.now() + WRONG_MESSAGE_MS;
      return;
    }
    app.learnFrom(hand, target, lockedLetter);
    progress[position] = 'done';
    renderPhrase();
    setHint('Yes! That\'s ' + target + '.', 'good');
    waitingToAdvance = true;
    advanceTimer = setTimeout(() => completeCurrentLetter('done'), NEXT_LETTER_DELAY_MS);
  }

  /**
   * Checks J or Z. The result is never saved as progress, because this check hasn't been
   * tested with real people yet.
   * @param {Object|null} hand - The processed hand.
   * @param {number} nowMs - performance.now() time of this frame.
   * @returns {void}
   */
  function watchMotion(hand, nowMs) {
    if (!hand || nowMs < getReadyUntilMs) {
      motionTracker.reset();
      return;
    }
    const letter = steps[position].letter;
    const { state, message } = motionTracker.update(hand, nowMs);
    if (state === 'correct') {
      progress[position] = 'done';
      renderPhrase();
      setHint('Yes! That looked like ' + letter + '.', 'good');
      waitingToAdvance = true;
      advanceTimer = setTimeout(() => completeCurrentLetter('done'), NEXT_LETTER_DELAY_MS);
    } else if (state === 'wrong') {
      setHint(message, 'fix');
      keepMessageUntilMs = nowMs + MOTION_MESSAGE_MS;
    } else if (state === 'ready') {
      setLiveHint('Now draw the ' + letter + ' in the air, then stop.', 'good', nowMs);
    } else if (state === 'waiting') {
      setLiveHint(MOTION_START[letter], '', nowMs);
    }
  }

  const resetTurn = enableDragToTurn(diagram, (newTurn) => {
    turn = { ...newTurn };
    if (steps.length > 0 && !finished) {
      showDiagram(null);
    }
  });

  // Show the word in signs while it's being typed.
  input.addEventListener('input', () => {
    const letters = cardLetters(input.value);
    byId('spell-empty').classList.toggle('typing', letters.length > 0);
    renderWordCards(byId('spell-preview'), letters, app.settings.flipDiagrams);
  });
  byId('spell-form').addEventListener('submit', (event) => {
    // Stop the browser from reloading the page (the default for forms).
    event.preventDefault();
    startLesson(input.value);
  });
  for (const chip of document.querySelectorAll('#panel-spell [data-phrase]')) {
    chip.addEventListener('click', () => {
      input.value = chip.dataset.phrase;
      startLesson(chip.dataset.phrase);
    });
  }
  byId('spell-skip').addEventListener('click', () => {
    if (steps.length > 0 && !finished) {
      completeCurrentLetter('skipped');
    }
  });
  disputeButton.addEventListener('click', () => {
    app.forgiveLastMiss(steps[position].letter, 'spell');
    disputeButton.hidden = true;
  });
  byId('spell-back').addEventListener('click', () => goToStep(position - 1));
  byId('spell-restart').addEventListener('click', () => {
    progress = steps.map(() => 'todo');
    goToStep(0);
  });

  return {
    /** Called when this screen opens. @returns {void} */
    enter() {
      if (steps.length === 0) {
        byId('spell-empty').hidden = false;
        byId('spell-lesson').hidden = true;
        input.focus();
        return;
      }
      shownDiagramKey = '';
      renderPhrase();
      if (!finished) {
        renderCurrentLetter();
      }
    },

    /**
     * Starts teaching a phrase (used by the Alphabet for J and Z).
     * @param {string} text - The phrase, e.g. "J".
     * @returns {void}
     */
    startPhrase(text) {
      input.value = text;
      startLesson(text);
    },

    /** Redraws the diagram (after the Right / Left hand switch changes). @returns {void} */
    refreshDiagrams() {
      if (steps.length > 0 && !finished) {
        shownDiagramKey = '';
        showDiagram(null);
      }
    },

    /** Called when leaving this screen. @returns {void} */
    exit() {
      clearTimeout(advanceTimer);
      if (waitingToAdvance) {
        completeCurrentLetter('done');
      }
      smoother.reset();
    },

    /**
     * Handles a keyboard shortcut (see keyboard.js).
     * @param {string} action - "next-letter", "previous-letter", or "focus-input".
     * @returns {void}
     */
    handleShortcut(action) {
      if (action === 'focus-input') {
        input.focus();
        input.select();
      } else if (steps.length === 0) {
        return;
      } else if (action === 'next-letter' && !finished) {
        completeCurrentLetter(progress[position] === 'done' ? 'done' : 'skipped');
      } else if (action === 'previous-letter') {
        goToStep(finished ? steps.length - 1 : position - 1);
      }
    },

    /**
     * Called for every video frame.
     * @param {Object|null} hand - The processed hand, or null if none is visible.
     * @param {number} nowMs - performance.now() time of this frame.
     * @returns {Object|null} The correction to draw on the video, or null.
     */
    onFrame(hand, nowMs) {
      if (steps.length === 0 || finished || waitingToAdvance) {
        return null;
      }
      const step = steps[position];
      if (step.kind === 'motion') {
        watchMotion(hand, nowMs);
        return null;
      }
      if (!app.ranges[step.letter]) {
        return null;
      }

      // During the get-ready pause we keep clearing the smoother, so nothing can lock in.
      if (nowMs < getReadyUntilMs) {
        smoother.reset();
      }
      const { guess, smooth } = app.recognize(hand, smoother, nowMs);
      setMeter(byId('spell-hold-bar'), smooth.stableLetter === step.letter ? smooth.holdProgress : 0);

      if (!hand || !guess) {
        seeingText.textContent = '';
        setLiveHint('Show your hand to the camera.', '', nowMs);
        showDiagram(null);
        return null;
      }
      seeingText.textContent = describeGuess(guess);

      if (smooth.lockedLetter) {
        handleLock(smooth.lockedLetter, hand, guess);
        if (waitingToAdvance) {
          showDiagram(null);
          return null;
        }
      }

      if (guess.letter === step.letter && guess.accepted) {
        coach.reset();
        setLiveHint('Looks like ' + step.letter + '! Hold it steady...', 'good', nowMs);
        showDiagram(null);
        return null;
      }

      // Otherwise say what to fix, and show it on the diagram and the video.
      const advice = coach.advise(hand, step.letter, guess, nowMs);
      setLiveHint(advice.text, advice.kind, nowMs);
      showDiagram(advice.correction);
      return advice.correction;
    },
  };
}
