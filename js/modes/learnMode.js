/**
 * learnMode.js
 * ------------
 * The Learn screen: practice letters with live coaching. Three ways to practice:
 *
 *   IN ORDER: go through the letters one at a time (Enter = next), easiest shapes
 *     first or A to Y. You stay on a letter until its hand is full (5 correct signs:
 *     2 with the picture, 3 without), then move on. Turn off "move on" to stay longer.
 *
 *   DAILY PRACTICE: letters picked for you (levels.js): ones due for review, weak
 *     ones, and one new one. It stops after 5 minutes.
 *
 *   PRACTICE SET: pick one letter or a few (or a look-alike group like M · N),
 *     choose how many times each, and drill them. At the end you get a
 *     summary and can practice just the tricky ones again (drill.js).
 *
 * For each letter: numbered steps, a color-coded diagram (drag it to turn the 3D
 * hand), live coaching (what to fix is said in words and shown in red, or with an
 * arrow), and a success animation when you hold it correctly. As you get better at a
 * letter, first the diagram goes away and then the steps (see helpFor in levels.js).
 */

import { STATIC_LETTERS, LETTER_MIXUPS } from '../letters.js';
import { LetterSmoother } from '../smoothing.js';
import { createLiveCoach, describeGuess } from '../liveCoach.js';
import { countsAsMiss } from '../progress.js';
import { helpFor, learnedFingers, stageProgress } from '../levels.js';
import { renderHandDiagram, enableDragToTurn, diagramNote } from '../diagram.js';
import {
  createDrill, currentDrillLetter, recordDrillSign, undoDrillMiss, skipDrillLetter, isDrillDone, summarizeDrill,
  DRILL_PRESETS, MIN_REPEATS, MAX_REPEATS,
} from '../drill.js';
import { makeLetterBars, renderStages } from '../handCards.js';
import {
  byId, makeElement, announce, setMeter, renderLetterGrid, showSuccessBurst, renderSteps,
} from '../ui.js';

/** After picking a letter, give the user this long to get their hand ready. */
const GET_READY_MS = 1500;

/** Wait this long after a correct sign before moving on (so the success shows). */
const ADVANCE_DELAY_MS = 1400;

/**
 * After a correct sign on the same letter, ignore wrong shapes for this long. Your hand passes
 * through other shapes while it relaxes, and those aren't mistakes.
 */
const RELAX_MS = 1500;

/** What to say when a stage is finished, in the same order as STAGES in levels.js. */
const STAGE_DONE = [
  (letter) => 'You can copy ' + letter + '! Now from memory.',
  (letter) => 'The hand is full! You know ' + letter + '.',
  (letter) => 'You kept ' + letter + '! It\'s mastered.',
];

/** Daily practice goes around its letters this many times, or until the time is up. */
const DAILY_ROUNDS = 3;
const DAILY_LIMIT_MS = 5 * 60 * 1000;

/**
 * Creates the Learn mode.
 * @param {Object} app - Shared app helpers and data (see main.js).
 * @returns {Object} The mode (enter, exit, onFrame, handleShortcut, selectLetter, refreshDiagrams).
 */
export function createLearnMode(app) {
  const smoother = new LetterSmoother();
  const coach = createLiveCoach(app);
  let practice = 'order'; // 'order', 'daily', or 'set'
  let targetLetter = app.learningOrder()[0];
  let help = 'picture'; // how much help is showing: 'picture', 'steps', or 'letter'
  let getReadyUntilMs = 0;
  let relaxUntilMs = 0;
  let advanceTimer = null;
  let waitingToAdvance = false; // true between a correct sign and the next letter
  let shownDiagramKey = '';
  let turn = { yaw: 0, pitch: 0 };
  let correctInARow = 0;

  // Practice set state
  let chosenLetters = new Set(['M', 'N']);
  let repeats = 3;
  let drill = null; // the running set (daily practice uses one too)
  let dailyPlan = null;
  let dailyEndsAtMs = 0;

  const hintText = byId('learn-hint');
  const seeingText = byId('learn-seeing');
  const diagram = byId('learn-diagram');
  const autoAdvanceBox = byId('learn-auto-advance');
  const disputeButton = byId('learn-dispute');
  const abcOrderBox = byId('learn-abc-order');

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

  // ---------- Drawing the current letter ----------

  /**
   * Draws the diagram, but only if something changed (redrawing every frame is wasteful).
   * @param {Object|null} correction - What to fix (see coaching.js), or null.
   * @returns {void}
   */
  function showDiagram(correction) {
    const flipX = app.settings.flipDiagrams;
    const key = [targetLetter, correction?.fingers, correction?.arrow, flipX, turn.yaw, turn.pitch].join('|');
    if (key === shownDiagramKey) {
      return;
    }
    shownDiagramKey = key;
    renderHandDiagram(diagram, targetLetter, {
      flipX, turn, highlightFingers: correction?.fingers, arrow: correction?.arrow,
    });
    // Some letters are drawn from the side, because that angle shows the shape best.
    const note = diagramNote(targetLetter);
    diagram.parentElement.querySelector('figcaption').textContent = (note ? note + ' · ' : '') + 'drag to turn it, double-click to reset';
  }

  /**
   * Redraws the letter picker and the "letters you know" bar.
   * @returns {void}
   */
  function showLetterGrid() {
    const study = app.studyLetters();
    renderLetterGrid(byId('learn-letter-grid'), {
      study,
      selected: targetLetter,
      onPick: (letter) => {
        if (practice === 'order') {
          setTarget(letter);
        }
      },
    });
    const known = STATIC_LETTERS.filter((letter) => ['solid', 'mastered'].includes(study[letter].level));
    byId('learn-mastery').textContent = known.length + ' / ' + STATIC_LETTERS.length;
    setMeter(byId('learn-mastery-bar'), known.length / STATIC_LETTERS.length);
  }

  /**
   * Shows or hides the picture, the steps, and the "watch out" note.
   * @param {'picture'|'steps'|'letter'} amount - How much help to show.
   * @returns {void}
   */
  function showHelp(amount) {
    help = amount;
    diagram.parentElement.classList.toggle('from-memory', help !== 'picture');
    byId('learn-steps').hidden = help === 'letter';
    byId('learn-mixup').hidden = help === 'letter';
    byId('learn-memory-text').textContent = help === 'steps'
      ? 'Now from memory! Sign ' + targetLetter + ' without the picture.'
      : 'You know ' + targetLetter + '. Sign it to show you kept it.';
  }

  /**
   * Shows how far along this letter is: Copy it, Remember it, Keep it.
   * @returns {void}
   */
  function showStages() {
    byId('learn-stages-title').textContent = 'Learning ' + targetLetter;
    const study = app.studyLetters()[targetLetter];
    renderStages(byId('learn-stages'), study);
    byId('learn-memory-bars').replaceChildren(makeLetterBars(study));
  }

  /**
   * Shows the live-checking area, or a notice if there's no reference for this letter.
   * @param {boolean} hasSamples - True if the coach has real signers' hands for the letter.
   * @returns {void}
   */
  function showCheckingArea(hasSamples) {
    byId('learn-check').hidden = !hasSamples;
    byId('learn-no-samples').hidden = hasSamples;
    if (hasSamples) {
      setHint('Make the letter ' + targetLetter + ' and hold it steady.');
      return;
    }
    byId('learn-no-samples-text').textContent = 'The coach can\'t check ' + targetLetter + ' right now because it has no reference hands for it.';
  }

  /**
   * Shows the "Letter 3 of 24" or "Set: 4 of 12" position.
   * @returns {void}
   */
  function showPosition() {
    if (drill) {
      const done = drill.position;
      const total = drill.queue.length;
      byId('learn-position').textContent = 'Sign ' + Math.min(done + 1, total) + ' of ' + total;
      byId('learn-set-progress').textContent = drill.letters.join(' · ') + ' (' + done + ' of ' + total + ' done)';
      setMeter(byId('learn-set-bar'), done / total);
      return;
    }
    byId('learn-position').textContent = 'Letter ' + (app.learningOrder().indexOf(targetLetter) + 1) + ' of ' + STATIC_LETTERS.length;
  }

  /**
   * Shows the "signed correctly N times in a row" chip.
   * @returns {void}
   */
  function showRepeatCounter() {
    const chip = byId('learn-repeat');
    chip.hidden = correctInARow === 0;
    chip.textContent = '✓ ' + correctInARow + '× in a row';
  }

  /**
   * After a correct sign: shows the success for a moment, then moves on. Until
   * then, onFrame ignores the camera. Otherwise a shape made while relaxing the
   * hand could lock in and be recorded for the wrong letter.
   * @param {function():void} moveOn - What to do after the wait.
   * @returns {void}
   */
  function advanceSoon(moveOn) {
    waitingToAdvance = true;
    advanceTimer = setTimeout(moveOn, ADVANCE_DELAY_MS);
  }

  /**
   * Cancels the wait after a correct sign.
   * @returns {void}
   */
  function stopWaiting() {
    clearTimeout(advanceTimer);
    waitingToAdvance = false;
  }

  /**
   * Switches to a new target letter and redraws everything for it.
   * @param {string} letter - The new target.
   * @returns {void}
   */
  function setTarget(letter) {
    stopWaiting();
    if (letter !== targetLetter) {
      correctInARow = 0;
      // A new letter starts from the normal view, even if the last one was turned.
      turn = { yaw: 0, pitch: 0 };
      resetTurn.silently();
    }
    targetLetter = letter;
    smoother.reset();
    coach.reset();
    disputeButton.hidden = true;
    setMeter(byId('learn-hold-bar'), 0);
    seeingText.textContent = '';
    // Without this pause, whatever shape the hand is ALREADY holding would
    // lock in right away and count as a wrong attempt for the new letter.
    getReadyUntilMs = performance.now() + GET_READY_MS;

    byId('learn-letter').textContent = letter;
    renderSteps(byId('learn-steps'), letter);
    byId('learn-mixup').textContent = LETTER_MIXUPS[letter];
    showPosition();
    showRepeatCounter();
    showLetterGrid();
    showStages();
    showHelp(helpFor(app.studyLetters()[letter]));
    showDiagram(null);
    showCheckingArea(app.ranges[letter] !== undefined);
  }

  /**
   * Moves forward or backward through the letters (wrapping around).
   * In a practice set, "next" skips the current letter instead.
   * @param {number} step - +1 for the next letter, -1 for the previous one.
   * @returns {void}
   */
  function moveLetter(step) {
    if (practice !== 'order') {
      if (drill && step > 0 && !isDrillDone(drill)) {
        skipDrillLetter(drill);
        continueDrill();
      }
      return;
    }
    const order = app.learningOrder();
    const index = order.indexOf(targetLetter);
    // Adding the length before % keeps the result positive when going back from the first letter.
    setTarget(order[(index + step + order.length) % order.length]);
  }

  // ---------- Practice sets ----------

  /**
   * Shows the right parts of the practice card for the current state.
   * @returns {void}
   */
  function showPracticeCard() {
    for (const button of byId('learn-practice-switch').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.practice === practice));
    }
    const inSet = practice !== 'order';
    const finished = inSet && drill !== null && isDrillDone(drill);
    byId('learn-set-setup').hidden = practice !== 'set' || drill !== null;
    byId('learn-set-label').textContent = practice === 'daily' ? 'Today: ' + describePlan(dailyPlan) : 'Practice set';
    byId('learn-set-running').hidden = !inSet || drill === null || finished;
    byId('learn-summary').hidden = !finished;
    // While choosing letters or reading the summary, the coach card (and the
    // letter box under the camera) would only distract.
    byId('learn-coach-card').hidden = inSet && (drill === null || finished);
    byId('learn-side').hidden = byId('learn-coach-card').hidden;
    byId('learn-alphabet-card').hidden = inSet;
    byId('learn-alphabet-options').hidden = inSet;
    byId('learn-previous').hidden = inSet;
    byId('learn-next').hidden = finished || (inSet && drill === null);
    byId('learn-next-text').textContent = inSet ? 'Skip letter' : 'Next letter';
    if (inSet && drill === null) {
      showSetChooser();
    }
  }

  /**
   * Draws the letter chooser for practice sets (tap to add or remove a letter).
   * @returns {void}
   */
  function showSetChooser() {
    renderLetterGrid(byId('learn-set-grid'), {
      study: app.studyLetters(),
      selected: null,
      onPick: (letter) => {
        if (chosenLetters.has(letter)) {
          chosenLetters.delete(letter);
        } else {
          chosenLetters.add(letter);
        }
        showSetChooser();
      },
      pressed: chosenLetters,
    });
    byId('learn-reps').textContent = String(repeats);
    const count = chosenLetters.size;
    byId('learn-set-start').disabled = count === 0;
    byId('learn-set-note').textContent = count === 0
      ? 'Choose at least one letter.'
      : count + (count === 1 ? ' letter' : ' letters') + ' × ' + repeats + ' = ' + count * repeats + ' signs';
  }

  /**
   * Starts a practice set with the given letters.
   * @param {string[]} letters - Letters to practice (in alphabet order).
   * @returns {void}
   */
  function startDrill(letters) {
    drill = createDrill(letters, repeats, byId('learn-set-mix').checked);
    correctInARow = 0;
    showPracticeCard();
    setTarget(currentDrillLetter(drill));
  }

  /**
   * Describes why today's letters were picked.
   * @param {{due:string[], weak:string[], fresh:string[]}} plan - From planDaily.
   * @returns {string} For example "2 to review, 1 new".
   */
  function describePlan(plan) {
    const parts = [[plan.due, 'to review'], [plan.weak, 'to strengthen'], [plan.fresh, 'new']]
      .filter(([letters]) => letters.length > 0)
      .map(([letters, reason]) => letters.length + ' ' + reason);
    return parts.join(', ') || 'a quick refresher';
  }

  /**
   * Picks today's letters and gets the daily practice ready. enter() or setPractice() shows it.
   * @returns {void}
   */
  function prepareDaily() {
    practice = 'daily';
    dailyPlan = app.planDaily();
    drill = createDrill(dailyPlan.letters, DAILY_ROUNDS, true);
    dailyEndsAtMs = performance.now() + DAILY_LIMIT_MS;
    correctInARow = 0;
  }

  /**
   * Moves to the next letter of the practice set, or shows the summary at the end.
   * @returns {void}
   */
  function continueDrill() {
    if (isDrillDone(drill) || (practice === 'daily' && performance.now() > dailyEndsAtMs)) {
      showDrillSummary();
      return;
    }
    setTarget(currentDrillLetter(drill));
  }

  /**
   * Says how one letter went, for the summary.
   * @param {{tries:number, correct:number, skipped:number, status:string}} row - From summarizeDrill.
   * @returns {string} For example "2 correct in 3 tries, 1 skipped".
   */
  function describeRow(row) {
    if (row.status === 'not-tried') {
      return 'Not practiced yet';
    }
    if (row.status === 'skipped') {
      return 'Skipped';
    }
    const text = row.correct + ' correct in ' + row.tries + (row.tries === 1 ? ' try' : ' tries');
    return row.skipped > 0 ? text + ', ' + row.skipped + ' skipped' : text;
  }

  /**
   * Shows how the practice set went.
   * @returns {void}
   */
  function showDrillSummary() {
    stopWaiting();
    // Ending early still counts the letters that were left as not done.
    drill.position = drill.queue.length;
    showPracticeCard();
    const { rows, needsWork, notTried } = summarizeDrill(drill);
    const perfect = rows.filter((row) => row.status === 'good').length;
    const tried = rows.filter((row) => row.tries > 0).length;
    let title = perfect + ' of ' + tried + ' letters with no misses.';
    if (perfect === rows.length) {
      title = 'Perfect! Every letter with no misses.';
    } else if (tried === 0) {
      title = rows.some((row) => row.skipped > 0) ? 'You skipped every letter this time.' : 'You ended the set before any letters came up.';
    } else if (notTried.length > 0) {
      title += ' You ended early, so ' + notTried.join(', ') + (notTried.length === 1 ? ' wasn\'t' : ' weren\'t') + ' practiced yet.';
    }
    if (practice === 'daily' && tried > 0) {
      title = 'That\'s today\'s practice done. ' + title;
    }
    byId('learn-summary-title').textContent = title;
    const container = byId('learn-summary-rows');
    container.replaceChildren();
    for (const row of rows) {
      const item = makeElement('div', 'summary-row ' + row.status);
      item.append(makeElement('strong', '', row.letter));
      item.append(makeElement('span', '', describeRow(row)));
      container.append(item);
    }
    byId('learn-summary-missed').hidden = needsWork.length === 0;
    app.showSummaryFact();
    byId('learn-position').textContent = 'Finished';
    setHint('Finished! Your results are above.', 'good');
    if (perfect > 0) {
      showSuccessBurst('Set complete!');
    }
  }

  /**
   * Shows the quick-pick buttons: weakest letters, this letter, and look-alike groups.
   * @returns {void}
   */
  function showPresets() {
    const container = byId('learn-presets');
    container.replaceChildren();
    const presets = [];
    const weakest = app.weakestLetters(4);
    if (weakest.length > 0) {
      presets.push({ name: '★ My weakest: ' + weakest.join(' · '), letters: weakest });
    }
    presets.push({ name: 'Just ' + targetLetter, letters: [targetLetter] });
    for (const preset of DRILL_PRESETS) {
      presets.push({ name: preset.name, letters: preset.letters });
    }
    for (const preset of presets) {
      const chip = makeElement('button', 'chip-button', preset.name);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        chosenLetters = new Set(preset.letters);
        showSetChooser();
      });
      container.append(chip);
    }
  }

  /**
   * Switches between the three ways to practice.
   * @param {'order'|'daily'|'set'} mode - Which way to practice.
   * @returns {void}
   */
  function setPractice(mode) {
    practice = mode;
    drill = null;
    correctInARow = 0;
    if (mode === 'set') {
      showPresets();
    } else if (mode === 'daily') {
      prepareDaily();
    }
    showPracticeCard();
    setTarget(drill ? currentDrillLetter(drill) : targetLetter);
  }

  // ---------- Signing ----------

  /**
   * Handles a letter that just locked in.
   * @param {string} lockedLetter - The letter the smoother locked in.
   * @param {Object} hand - The hand at that moment (used for "keep learning").
   * @param {Object} guess - What the coach sees at that moment.
   * @returns {void}
   */
  function handleLock(lockedLetter, hand, guess) {
    const correct = lockedLetter === targetLetter;
    const isRelaxing = performance.now() < relaxUntilMs;
    if (!correct && (isRelaxing || !countsAsMiss(guess, hand))) {
      return;
    }
    const stageBefore = stageProgress(app.studyLetters()[targetLetter]).current;
    app.recordAttempt(targetLetter, correct, 'learn', help === 'picture');
    disputeButton.hidden = correct;
    if (!correct) {
      if (drill) {
        recordDrillSign(drill, false);
      }
      // Stuck? Bring the picture back.
      showHelp('picture');
      showStages();
      correctInARow = 0;
      showRepeatCounter();
      return;
    }

    app.learnFrom(hand, targetLetter, lockedLetter);
    correctInARow += 1;
    showRepeatCounter();
    const study = app.studyLetters()[targetLetter];
    const stageNow = stageProgress(study).current;
    showSuccessBurst(stageNow > stageBefore ? STAGE_DONE[stageNow - 1](targetLetter) : 'You signed ' + targetLetter + '!', makeLetterBars(study));
    showStages();
    if (drill) {
      recordDrillSign(drill, true);
      showPosition();
      advanceSoon(continueDrill);
      return;
    }
    showLetterGrid();
    const handIsFull = learnedFingers(study).length === 5;
    if (app.settings.autoAdvance && handIsFull) {
      advanceSoon(() => moveLetter(1));
    } else {
      // Staying on this letter: the next try might need less help.
      relaxUntilMs = performance.now() + RELAX_MS;
      showHelp(helpFor(study));
    }
  }

  /**
   * Shows the "looks right" message instead of a finger hint.
   * @param {number} holdProgress - 0 to 1, from the smoother.
   * @returns {void}
   */
  function showLooksRight(holdProgress) {
    if (holdProgress < 1) {
      setHint('Looks like ' + targetLetter + '! Hold it steady...', 'good');
    } else if (waitingToAdvance) {
      setHint('Correct! Next letter coming up...', 'good');
    } else {
      setHint('Correct! Relax your hand, then sign ' + targetLetter + ' again.', 'good');
    }
  }

  // ---------- Buttons ----------

  byId('learn-next').addEventListener('click', () => moveLetter(1));
  byId('learn-previous').addEventListener('click', () => moveLetter(-1));
  autoAdvanceBox.addEventListener('change', () => app.setSetting('autoAdvance', autoAdvanceBox.checked));
  for (const button of byId('learn-practice-switch').querySelectorAll('button')) {
    button.addEventListener('click', () => setPractice(button.dataset.practice));
  }
  byId('learn-reps-minus').addEventListener('click', () => {
    repeats = Math.max(MIN_REPEATS, repeats - 1);
    showSetChooser();
  });
  byId('learn-reps-plus').addEventListener('click', () => {
    repeats = Math.min(MAX_REPEATS, repeats + 1);
    showSetChooser();
  });
  byId('learn-set-start').addEventListener('click', () => {
    startDrill(STATIC_LETTERS.filter((letter) => chosenLetters.has(letter)));
  });
  byId('learn-set-end').addEventListener('click', showDrillSummary);
  disputeButton.addEventListener('click', () => {
    app.forgiveLastMiss(targetLetter, 'learn');
    if (drill) {
      undoDrillMiss(drill);
    }
    disputeButton.hidden = true;
  });
  byId('learn-show-picture').addEventListener('click', () => showHelp('picture'));
  abcOrderBox.addEventListener('change', () => {
    app.setSetting('letterOrder', abcOrderBox.checked ? 'alphabet' : 'easy');
    showPosition();
  });
  byId('learn-summary-again').addEventListener('click', () => {
    if (practice === 'daily') {
      setPractice('daily');
    } else {
      startDrill(drill.letters);
    }
  });
  byId('learn-summary-missed').addEventListener('click', () => {
    const { needsWork } = summarizeDrill(drill);
    practice = 'set';
    startDrill(needsWork);
  });
  byId('learn-summary-new').addEventListener('click', () => setPractice('set'));
  const resetTurn = enableDragToTurn(diagram, (newTurn) => {
    turn = { ...newTurn };
    showDiagram(null);
  });

  return {
    /** Called when this screen opens. @returns {void} */
    enter() {
      autoAdvanceBox.checked = app.settings.autoAdvance;
      abcOrderBox.checked = app.settings.letterOrder === 'alphabet';
      shownDiagramKey = '';
      if (practice === 'set' && drill === null) {
        showPresets();
      }
      showPracticeCard();
      // If you left right after a correct sign, a practice set has already moved on.
      const setIsRunning = drill !== null && !isDrillDone(drill);
      setTarget(setIsRunning ? currentDrillLetter(drill) : targetLetter);
    },

    /** Called when leaving this screen. @returns {void} */
    exit() {
      stopWaiting();
      smoother.reset();
    },

    /** Redraws the diagram (after the Right / Left hand switch changes). @returns {void} */
    refreshDiagrams() {
      shownDiagramKey = '';
      showDiagram(null);
    },

    /**
     * Starts today's practice (used by Home, right before this screen opens).
     * @returns {void}
     */
    startDaily: prepareDaily,

    /**
     * Jumps to a letter (used by the Alphabet screen); switches to practicing in order.
     * @param {string} letter - The letter to practice.
     * @returns {void}
     */
    selectLetter(letter) {
      practice = 'order';
      drill = null;
      targetLetter = letter;
    },

    /**
     * Handles a keyboard shortcut (see keyboard.js).
     * @param {string} action - e.g. "next-letter" or "pick:B".
     * @returns {void}
     */
    handleShortcut(action) {
      if (action === 'next-letter') {
        moveLetter(1);
      } else if (action === 'previous-letter') {
        moveLetter(-1);
      } else if (action.startsWith('pick:') && practice === 'order') {
        setTarget(action.slice(5));
      }
    },

    /**
     * Called for every video frame.
     * @param {Object|null} hand - The processed hand, or null if none is visible.
     * @param {number} nowMs - performance.now() time of this frame.
     * @returns {Object|null} The correction to draw on the video, or null.
     */
    onFrame(hand, nowMs) {
      const notPracticing = practice !== 'order' && (drill === null || isDrillDone(drill));
      if (!app.ranges[targetLetter] || notPracticing || waitingToAdvance) {
        return null;
      }
      // During the get-ready pause we keep clearing the smoother, so nothing can lock in.
      if (nowMs < getReadyUntilMs) {
        smoother.reset();
      }
      const { guess, smooth } = app.recognize(hand, smoother, nowMs);
      setMeter(byId('learn-hold-bar'), smooth.stableLetter === targetLetter ? smooth.holdProgress : 0);

      if (!hand || !guess) {
        seeingText.textContent = '';
        setHint('Show your hand to the camera.');
        showDiagram(null);
        return null;
      }

      seeingText.textContent = describeGuess(guess);
      if (smooth.lockedLetter) {
        handleLock(smooth.lockedLetter, hand, guess);
      }

      // Signing the right letter? Then nothing to fix, just encouragement.
      const looksRight = guess.letter === targetLetter && guess.accepted;
      if (looksRight) {
        coach.reset();
        showLooksRight(smooth.holdProgress);
        showDiagram(null);
        return null;
      }

      // Otherwise say what to fix, and show it on the diagram and the video.
      const advice = coach.advise(hand, targetLetter, guess, nowMs);
      setHint(advice.text, advice.kind);
      showDiagram(advice.correction);
      return advice.correction;
    },
  };
}
