/**
 * main.js
 * -------
 * The starting point of the app. It:
 *   1. Loads the reference hands (real signers, data/reference-hands.json)
 *      plus anything saved in this browser, and builds the k-NN "pool".
 *   2. Sets up navigation between screens.
 *   3. Starts the webcam and hand tracker when a camera screen opens.
 *   4. Runs the "frame loop": for every new video frame, find the hand,
 *      normalize it, hand it to the active mode, and draw the skeleton.
 *   5. Wires up the Alphabet, Progress, and About screens.
 *   6. Sends keyboard shortcuts (keyboard.js) to the right place.
 *
 * Where the coach's knowledge comes from (the "pool" k-NN searches):
 *   - reference: ~6,000 hands of real signers from public datasets (always)
 *   - learned:   your own correct signs, saved only when the real signers
 *                strongly agree (see learning.js), if "keep learning" is on
 *
 * The "app" object below is shared with every mode. It holds the data and
 * small helper functions, so modes don't each need to know about storage.
 */

import { startCamera, stopCamera, stopStream, createHandTracker, detectHand, friendlyCameraError, friendlyTrackerError } from './camera.js';
import { normalizeHand, pointsToFeatures, featuresToPoints } from './landmarks.js';
import { buildKnowledge, classify, evaluateUnseenPeople } from './classifier.js';
import { buildLetterRanges } from './coaching.js';
import { recognitionNumbers } from './features.js';
import { HandednessTracker, MotionMeter } from './handTracking.js';
import { loadReferenceHands } from './reference.js';
import { loadHands } from './hand3d.js';
import { shouldLearn, addLearnedSample, countLearned } from './learning.js';
import { STATIC_LETTERS, LEARNING_ORDER, isMotionLetter } from './letters.js';
import { addAttempt, makeAttempt, removeLastMiss, practiceStreak, lettersToPractice, statsByLetter } from './progress.js';
import { studyAll, planDaily } from './levels.js';
import { FactDeck } from './facts.js';
import { createQuiz } from './quizScreen.js';
import { createReading } from './readingScreen.js';
import {
  loadData, saveData, emptyData, makeExportJson, parseImportJson, mergeData, loadSettings, saveSettings, makeSampleId,
} from './storage.js';
import {
  byId, showScreen, showBanner, hideBanner, setCameraStatus, setLiveLight, renderProgress, renderAlphabetChart,
  renderAccuracyReport, makeConfirmButton, downloadTextFile, renderLessonPictures, renderFingerLegends, showFact, CAMERA_SCREENS,
} from './ui.js';
import { cardLetters, renderLetterMap, renderWordCards } from './handCards.js';
import { shortcutFor } from './keyboard.js';
import { drawLiveHand, clearCanvas, matchCanvasToVideo } from './draw.js';
import { createFreeMode } from './modes/freeMode.js';
import { createLearnMode } from './modes/learnMode.js';
import { createSpellMode } from './modes/spellMode.js';
import { createChallengeMode } from './modes/challengeMode.js';

/** Show the "no hand detected" message after this long without a hand. */
const NO_HAND_MESSAGE_DELAY_MS = 1200;

/** If the camera sends no new picture for this long, treat it as stopped. */
const CAMERA_STALL_MS = 1000;

/** The accuracy test checks this many signs per letter per person (keeps it to a few seconds). */
const TEST_SIGNS_PER_LETTER_PER_PERSON = 10;

const NO_HAND_MESSAGE = 'No hand detected. Hold one hand up inside the video, about an arm\'s length from the camera, in good light.';

// ---------- Shared app object (given to every mode) ----------

const app = {
  data: emptyData(),
  reference: [],
  referenceSources: [],
  trusted: buildKnowledge([]), // what the coach knows from the real signers only (see classifier.js)
  knowledge: buildKnowledge([]), // the same, plus signs learned from this user (if that's turned on)
  ranges: {}, // the normal range of every measurement, per letter (see coaching.js)
  settings: loadSettings(),
  isTrackerReady: () => cameraState === 'ready',
  isCameraLive: isCameraLive,
  lastFrameMs: () => lastFrameMs,
  knownLetters: listKnownLetters,
  recordAttempt: recordAttempt,
  forgiveLastMiss: forgiveLastMiss,
  learnFrom: learnFrom,
  setBestScore: setBestScore,
  recognize: recognize,
  studyLetters: () => studyAll(app.data.attempts),
  showSummaryFact: () => showNextFact('summary-fact'),
  planDaily: () => planDaily(app.data.attempts, learningOrder(), Date.now()),
  learningOrder: learningOrder,
  weakestLetters: listWeakestLetters,
  setSetting: setSetting,
};

// ---------- Camera and tracker state ----------

let cameraState = 'off'; // 'off', 'starting', 'ready', or 'error'
// Goes up every time the camera is started or turned off. A start that
// finishes after the user already left can tell it's out of date.
let cameraRequest = 0;
let trackerPromise = null;
let tracker = null;
let lastVideoTime = -1;
const handednessTracker = new HandednessTracker();
const motionMeter = new MotionMeter();
let lastFrameMs = 0; // when the camera last sent a new picture
let lastHandSeenMs = 0;
let noHandMessageShowing = false;
let detectionErrorShown = false;
let currentScreen = 'home';
let modes = {};
let quiz = null;
let reading = null;
const facts = new FactDeck();

// ---------- Data helpers ----------

/**
 * Saves all data to localStorage and shows a banner if that fails.
 * @returns {void}
 */
function persist() {
  const result = saveData(app.data);
  if (!result.ok) {
    showBanner(result.error, 'error');
  }
}

/**
 * Turns a stored sample (63 normalized numbers) into what the classifier compares
 * (the richer list of numbers from features.js).
 * @param {{letter:string, features:number[], source?:string, group?:string}} sample - A stored sample.
 * @returns {{letter:string, features:Float32Array, source:string, group:string}} The entry.
 */
function toPoolEntry(sample) {
  return {
    letter: sample.letter,
    features: recognitionNumbers(featuresToPoints(sample.features)),
    source: sample.source ?? 'learned',
    group: sample.group ?? 'you',
  };
}

/**
 * Builds the TRUSTED knowledge: the real signers only. This makes the normal
 * range of every measurement (for coaching) and the trusted hands for k-NN. The ~6,000
 * hands are worked out once and reused, because that's the slow part.
 * @returns {void}
 */
function rebuildTrusted() {
  if (app.trusted.samples.length !== app.reference.length) {
    app.trusted = buildKnowledge(app.reference.map(toPoolEntry));
    // The ranges come only from the real signers, never from what was learned from you.
    app.ranges = buildLetterRanges(app.reference);
  }
}

/**
 * Rebuilds everything the coach compares you with: the trusted hands plus (if "keep
 * learning" is on) the signs learned from this user.
 * @returns {void}
 */
function addLearnedKnowledge() {
  const learned = app.settings.keepLearning ? app.data.samples.filter((s) => s.source === 'learned') : [];
  app.knowledge = learned.length === 0
    ? app.trusted
    : buildKnowledge([...app.trusted.samples, ...learned.map(toPoolEntry)]);
}

/**
 * Rebuilds everything that depends on the samples.
 * @returns {void}
 */
function rebuildKnowledge() {
  rebuildTrusted();
  addLearnedKnowledge();
}

/**
 * Rebuilds the coach's knowledge after samples change, then saves.
 * @returns {void}
 */
function onSamplesChanged() {
  rebuildKnowledge();
  persist();
}

/**
 * Counts the real signers' samples for each letter.
 * @returns {Object<string, number>} letter -> number of samples.
 */
function countKnownSamplesPerLetter() {
  const counts = {};
  for (const sample of app.trusted.samples) {
    counts[sample.letter] = (counts[sample.letter] ?? 0) + 1;
  }
  return counts;
}

/**
 * Lists the letters the coach can recognize, in alphabet order.
 * @returns {string[]} The letters.
 */
function listKnownLetters() {
  const counts = countKnownSamplesPerLetter();
  return STATIC_LETTERS.filter((letter) => counts[letter] > 0);
}

/**
 * The order to learn the letters in, which the user can change in Learn.
 * @returns {string[]} All 24 letters.
 */
function learningOrder() {
  return app.settings.letterOrder === 'alphabet' ? STATIC_LETTERS : LEARNING_ORDER;
}

/**
 * Lists the user's weakest letters (tried, and under 80% correct), weakest first.
 * @param {number} count - How many to return at most.
 * @returns {string[]} The letters.
 */
function listWeakestLetters(count) {
  const tried = new Set(app.data.attempts.map((attempt) => attempt.letter));
  return lettersToPractice(app.data.attempts, STATIC_LETTERS, 24).filter((letter) => tried.has(letter)).slice(0, count);
}

/**
 * Changes one setting and saves it.
 * @param {string} name - e.g. "autoAdvance".
 * @param {boolean} value - The new value.
 * @returns {void}
 */
function setSetting(name, value) {
  app.settings[name] = value;
  saveSettings(app.settings);
  if (name === 'keepLearning') {
    addLearnedKnowledge();
  }
}

/**
 * Opens Learn with a letter already chosen.
 * @param {'learn'} screenName - Which screen.
 * @param {string} letter - The letter to select.
 * @returns {void}
 */
function openModeWithLetter(screenName, letter) {
  modes[screenName].selectLetter(letter);
  if (currentScreen === screenName) {
    goTo(screenName);
  } else {
    window.location.hash = screenName;
  }
}

/**
 * Switches every diagram between right-handed and left-handed pictures.
 * @param {'right'|'left'} hand - The hand the user signs with.
 * @returns {void}
 */
function setHand(hand) {
  setSetting('flipDiagrams', hand === 'left');
  showHandSwitch();
  refreshDiagrams();
}

/**
 * Updates the Right / Left switch in the header to match the setting.
 * @returns {void}
 */
function showHandSwitch() {
  const current = app.settings.flipDiagrams ? 'left' : 'right';
  for (const button of document.querySelectorAll('.hand-switch button[data-hand]')) {
    button.setAttribute('aria-pressed', String(button.dataset.hand === current));
  }
}

/**
 * Redraws every diagram that's on screen (after the hand switch changes).
 * @returns {void}
 */
function refreshDiagrams() {
  if (currentScreen === 'home') {
    renderHomeHands();
  }
  if (currentScreen === 'alphabet') {
    renderAlphabet();
  }
  if (currentScreen === 'progress') {
    showProgress();
  }
  if (modes[currentScreen] && modes[currentScreen].refreshDiagrams) {
    modes[currentScreen].refreshDiagrams();
  }
}

/**
 * Shows a new fun fact. There are two places for one: Home, and the summary after a
 * practice set. Never in the middle of a lesson.
 * @param {'home-fact'|'summary-fact'} id - Which place.
 * @returns {void}
 */
function showNextFact(id) {
  showFact(byId(id), facts.next());
}

/**
 * Opens the Spell screen and starts teaching one letter (used for J and Z).
 * @param {string} letter - The letter.
 * @returns {void}
 */
function openSpellWith(letter) {
  modes.spell.startPhrase(letter);
  window.location.hash = 'spell';
}

/**
 * Opens a letter from the Alphabet: still letters go to Learn, J and Z to Spell.
 * @param {string} letter - The letter that was clicked or typed.
 * @returns {void}
 */
function openLetterFromAlphabet(letter) {
  if (isMotionLetter(letter)) {
    openSpellWith(letter);
  } else {
    openModeWithLetter('learn', letter);
  }
}

/**
 * Saves one practice attempt for the Progress screen.
 * @param {string} letter - The letter the user was supposed to sign.
 * @param {boolean} correct - Whether they got it right.
 * @param {string} mode - "learn", "spell", or "challenge".
 * @param {boolean} helped - Whether the picture of the sign was showing.
 * @returns {void}
 */
function recordAttempt(letter, correct, mode, helped) {
  app.data.attempts = addAttempt(app.data.attempts, makeAttempt(letter, correct, mode, Date.now(), helped));
  persist();
}

/**
 * Erases the last miss for a letter, when the user says the coach was wrong. The coach
 * NEVER learns from this: the user's opinion isn't proof that the sign was right.
 * @param {string} letter - The letter they were trying to sign.
 * @param {string} mode - "learn" or "spell".
 * @returns {void}
 */
function forgiveLastMiss(letter, mode) {
  app.data.attempts = removeLastMiss(app.data.attempts, letter, mode);
  persist();
}

/**
 * "Keep learning": after a correct sign, maybe save it so the coach gets
 * used to this user's hand. Only happens if the real signers strongly agree.
 * @param {Object} hand - The processed hand at the moment of the correct sign.
 * @param {string} targetLetter - The letter the user was asked for.
 * @param {string} lockedLetter - The letter the coach locked in.
 * @returns {boolean} True if the sign was learned.
 */
function learnFrom(hand, targetLetter, lockedLetter) {
  if (!app.settings.keepLearning || !hand) {
    return false;
  }
  // Ask ONLY the trusted samples (no previously learned ones), so the coach
  // can't talk itself into something the real signers disagree with.
  const trustedGuess = classify(hand.numbers, app.trusted);
  if (!shouldLearn(targetLetter, lockedLetter, trustedGuess)) {
    return false;
  }
  const now = Date.now();
  const sample = { id: makeSampleId(now), letter: targetLetter, features: hand.features, hand: hand.handedness, time: now, source: 'learned' };
  app.data.samples = addLearnedSample(app.data.samples, sample);
  // Learned samples never change the trusted ranges, so only the learned part needs rebuilding.
  addLearnedKnowledge();
  persist();
  return true;
}

/**
 * Saves a new best Challenge score for one difficulty.
 * @param {string} difficulty - "easy", "medium", or "hard".
 * @param {number} score - The new best score.
 * @returns {void}
 */
function setBestScore(difficulty, score) {
  app.data.bestScores[difficulty] = score;
  persist();
}

/**
 * Recognizes the hand with k-NN and passes the result through the smoother.
 * @param {Object|null} hand - The processed hand, or null if none is visible.
 * @param {LetterSmoother} smoother - The mode's smoother.
 * @param {number} nowMs - performance.now() time of this frame.
 * @returns {{guess:Object|null, smooth:Object}} Raw k-NN guess and smoothed result.
 */
function recognize(hand, smoother, nowMs) {
  if (!hand) {
    return { guess: null, smooth: smoother.update(null, nowMs) };
  }
  const guess = classify(hand.numbers, app.knowledge);

  // A guess that isn't accepted is treated like "not sure" (null), so the smoother
  // never locks in a letter the neighbors can't agree on, or a shape that isn't a letter.
  const letterForVote = guess?.accepted ? guess.letter : null;
  return { guess, smooth: smoother.update(letterForVote, nowMs) };
}

// ---------- Camera and frame loop ----------

/**
 * Turns MediaPipe's raw detection into everything the modes need.
 * @param {{landmarks:Array, handedness:string}} detection - From detectHand().
 * @param {HTMLVideoElement} video - The webcam video (for its width/height).
 * @param {number} nowMs - performance.now() time of this picture.
 * @returns {Object} The processed hand:
 *   landmarks = MediaPipe's points, aspectRatio = the picture's shape,
 *   points = normalized points, features = the same as one list (for saving),
 *   numbers = what the classifier compares, isStill = whether it's being held still.
 */
function buildHand(detection, video, nowMs) {
  const aspectRatio = video.videoWidth / video.videoHeight;
  const handedness = handednessTracker.update(detection.handedness, detection.score, app.settings.flipDiagrams, nowMs);
  const points = normalizeHand(detection.landmarks, { aspectRatio, handedness });
  return {
    landmarks: detection.landmarks,
    aspectRatio: aspectRatio,
    handedness: handedness,
    points: points,
    features: pointsToFeatures(points),
    numbers: recognitionNumbers(points),
    isStill: motionMeter.isStill(detection.landmarks, nowMs),
  };
}

/**
 * Starts loading the hand tracker (only once), so it's ready by the time
 * the user opens a camera screen.
 * @returns {Promise<Object>} Resolves to the tracker.
 */
function loadTracker() {
  if (!trackerPromise) {
    trackerPromise = createHandTracker((share) => {
      // Don't cover up the "click Allow" message while Chrome is still asking.
      if (cameraState === 'starting' && byId('video').srcObject) {
        setCameraStatus('Loading the hand tracker: ' + Math.round(share * 100) + '%');
      }
    });
  }
  return trackerPromise;
}

/**
 * Changes the camera's state, and turns the green light on the video on or off to match.
 * @param {'off'|'starting'|'ready'|'error'} state - The new state.
 * @returns {void}
 */
function setCameraState(state) {
  cameraState = state;
  setLiveLight(state === 'ready');
  // No camera? Offer what works without one.
  byId('no-camera').hidden = state !== 'error';
  byId('camera-retry').hidden = state !== 'error';
}

/**
 * Checks whether camera pictures are really arriving.
 * @returns {boolean} True if the camera is on and sent a picture within the last second.
 */
function isCameraLive() {
  return cameraState === 'ready' && performance.now() - lastFrameMs < CAMERA_STALL_MS;
}

/**
 * Handles the camera being unplugged, or taken away by the browser, while it was on.
 * @returns {void}
 */
function onCameraLost() {
  if (cameraState !== 'ready') {
    return;
  }
  turnCameraOff();
  setCameraState('error');
  setCameraStatus('The camera stopped. Check that it\'s plugged in, then press "Try the camera again".', true);
}

/**
 * Checks whether the camera should be on right now: a camera screen is
 * open AND this browser tab is the one being looked at.
 * @returns {boolean} True if the camera is needed.
 */
function cameraIsNeeded() {
  return CAMERA_SCREENS.includes(currentScreen) && !document.hidden;
}

/**
 * Turns the webcam off (the camera light goes out) when no camera screen
 * is open. The hand tracker stays loaded, so turning back on is quick.
 * @returns {void}
 */
function turnCameraOff() {
  if (cameraState === 'off' || cameraState === 'error') {
    return;
  }
  cameraRequest += 1;
  stopCamera(byId('video'));
  setCameraState('off');
  lastVideoTime = -1;
  noHandMessageShowing = false;
  setCameraStatus('');
  clearCanvas(byId('overlay'));
}

/**
 * Starts the webcam and hand tracker if they aren't running yet.
 * Shows a friendly message on the video if anything goes wrong.
 * @returns {Promise<void>}
 */
async function ensureCameraRunning() {
  if (cameraState === 'starting' || cameraState === 'ready') {
    return;
  }
  setCameraState('starting');
  cameraRequest += 1;
  const request = cameraRequest;
  setCameraStatus('Starting the camera... If Chrome asks for permission, click "Allow".');

  // Load the tracker while the user answers Chrome's question. If it fails, the
  // second loadTracker() below reports it.
  loadTracker().catch(() => {});

  let stream = null;
  try {
    stream = await startCamera(byId('video'));
  } catch (error) {
    if (request === cameraRequest) {
      setCameraState('error');
      setCameraStatus(friendlyCameraError(error), true);
    }
    return;
  }
  // The user may have left the camera screen while the camera was starting.
  if (request !== cameraRequest || !cameraIsNeeded()) {
    stopUnneededStream(stream, request);
    return;
  }

  setCameraStatus('Loading the hand tracker...');
  try {
    tracker = await loadTracker();
  } catch (error) {
    console.warn('Hand tracker failed to load:', error);
    setCameraState('error');
    trackerPromise = null;
    setCameraStatus(friendlyTrackerError(error), true);
    return;
  }
  // ...or while the hand tracker was loading.
  if (request !== cameraRequest || !cameraIsNeeded()) {
    stopUnneededStream(stream, request);
    return;
  }

  setCameraState('ready');
  lastFrameMs = performance.now();
  lastHandSeenMs = lastFrameMs;
  stream.getVideoTracks()[0].addEventListener('ended', onCameraLost);
  setCameraStatus('');
}

/**
 * Stops a camera stream that finished starting after the user had already left.
 * @param {MediaStream} stream - The stream that's no longer needed.
 * @param {number} request - Which camera start it came from.
 * @returns {void}
 */
function stopUnneededStream(stream, request) {
  stopStream(stream);
  const video = byId('video');
  if (video.srcObject === stream) {
    video.srcObject = null;
  }
  // Only change the state if no newer camera start has begun since.
  if (request === cameraRequest) {
    setCameraState('off');
    setCameraStatus('');
  }
}

/**
 * Shows or hides the "no hand detected" message.
 * @param {boolean} handVisible - Whether a hand is in this frame.
 * @param {number} nowMs - performance.now() time.
 * @returns {void}
 */
function updateNoHandMessage(handVisible, nowMs) {
  if (handVisible) {
    lastHandSeenMs = nowMs;
    if (noHandMessageShowing) {
      setCameraStatus('');
      noHandMessageShowing = false;
    }
    return;
  }
  if (!noHandMessageShowing && nowMs - lastHandSeenMs > NO_HAND_MESSAGE_DELAY_MS) {
    setCameraStatus(NO_HAND_MESSAGE);
    noHandMessageShowing = true;
  }
}

/**
 * Runs once per screen refresh (about 60 times a second). Only does work
 * when a camera screen is open and the video has a NEW frame.
 * @returns {void}
 */
function frameLoop() {
  requestAnimationFrame(frameLoop);

  if (cameraState !== 'ready' || !CAMERA_SCREENS.includes(currentScreen)) {
    return;
  }
  const video = byId('video');
  // readyState 2 or more means the video has a picture we can read.
  // Skipping repeated frames saves work when the screen refreshes faster than the camera.
  if (video.readyState < 2 || video.currentTime === lastVideoTime) {
    return;
  }
  lastVideoTime = video.currentTime;

  const nowMs = performance.now();
  lastFrameMs = nowMs;
  let detection = null;
  try {
    detection = detectHand(tracker, video, nowMs);
  } catch (error) {
    if (!detectionErrorShown) {
      console.error('Hand detection error:', error);
      showBanner('Hand tracking hit an error. Try reloading the page.', 'error');
      detectionErrorShown = true;
    }
    return;
  }

  const hand = detection ? buildHand(detection, video, nowMs) : null;
  if (!hand) {
    motionMeter.reset();
  }
  updateNoHandMessage(hand !== null, nowMs);

  const correction = modes[currentScreen].onFrame(hand, nowMs);
  const overlay = byId('overlay');
  matchCanvasToVideo(overlay, video);
  if (hand) {
    drawLiveHand(overlay, hand.landmarks, correction, app.settings.flipDiagrams);
  } else {
    clearCanvas(overlay);
  }
}

// ---------- Screens ----------

/**
 * Opens Learn and starts today's practice.
 * @returns {void}
 */
function openDailyPractice() {
  modes.learn.startDaily();
  window.location.hash = 'learn';
}

/**
 * Shows your name in signs on Home while you type it, or A S L before you type.
 * @returns {void}
 */
function renderNameCards() {
  const typed = cardLetters(byId('home-name').value);
  renderWordCards(byId('hero-art'), typed.length > 0 ? typed : ['A', 'S', 'L'], app.settings.flipDiagrams);
}

/**
 * Draws every hand on Home: the word cards, the alphabet you color in, and the lesson pictures.
 * @returns {void}
 */
function renderHomeHands() {
  const flipX = app.settings.flipDiagrams;
  renderNameCards();
  renderLetterMap(byId('home-letters'), {
    study: app.studyLetters(), flipX, onPick: (letter) => openModeWithLetter('learn', letter),
  });
  renderLessonPictures(flipX);
}

/**
 * Updates the status message and the main button on the Home screen. A first visit
 * starts with one letter. After that, the button starts today's practice.
 * @returns {void}
 */
function renderHome() {
  renderHomeHands();
  byId('home-start').textContent = app.data.attempts.length === 0 ? 'Sign your first letter' : 'Start today\'s practice';
  const status = byId('home-status');
  if (app.reference.length === 0) {
    status.textContent = 'The real-signer reference did not load, so the coach can\'t check signs yet. Reload the page to try again.';
    return;
  }
  const learned = countLearned(app.data.samples);
  // The intro above already says what the coach compares you with, so this line
  // only shows something new: how many signs it learned from you, and a streak.
  let text = '';
  if (learned > 0) {
    text += 'The coach has also learned ' + learned + ' of your own correct signs. ';
  }
  const streak = practiceStreak(app.data.attempts, Date.now());
  if (streak > 1) {
    text += 'You\'ve practiced ' + streak + ' days in a row.';
  }
  status.textContent = text.trim();
}

/**
 * Draws the Alphabet chart (all 26 letters).
 * @returns {void}
 */
function renderAlphabet() {
  renderAlphabetChart(byId('alphabet-grid'), {
    study: app.studyLetters(),
    flipX: app.settings.flipDiagrams,
    onPick: openLetterFromAlphabet,
  });
}

/**
 * Switches the Alphabet page between its three tabs.
 * @param {'chart'|'quiz'|'reading'} tab - Which tab to show.
 * @returns {void}
 */
function showAlphabetTab(tab) {
  for (const name of ['chart', 'quiz', 'reading']) {
    byId('alphabet-tab-' + name).setAttribute('aria-pressed', String(name === tab));
    byId('alphabet-' + name + '-view').hidden = name !== tab;
  }
  // Only the chart needs the color key, the print button, and the note about mirror pictures.
  byId('alphabet-sub').hidden = tab !== 'chart';
  byId('alphabet-intro').hidden = tab !== 'chart';
  byId('alphabet-print').hidden = tab !== 'chart';
  quiz.hide();
  reading.hide();
  if (tab === 'quiz') {
    quiz.show();
  } else if (tab === 'reading') {
    reading.show();
  }
}

/**
 * Fills in the Progress screen (with the streak and "practice next" letters).
 * @returns {void}
 */
function showProgress() {
  renderProgress(app.data.attempts, app.data.bestScores, {
    streak: practiceStreak(app.data.attempts, Date.now()),
    practiceNext: lettersToPractice(app.data.attempts, STATIC_LETTERS, 6),
    onPractice: (letter) => openModeWithLetter('learn', letter),
  });
  // The alphabet itself is the chart: every hand, colored in as far as you know it.
  renderLetterMap(byId('progress-letters'), {
    study: app.studyLetters(), byLetter: statsByLetter(app.data.attempts), flipX: app.settings.flipDiagrams,
    onPick: (letter) => openModeWithLetter('learn', letter),
  });
}

/**
 * Updates the "what the coach knows" summary on the About screen.
 * @returns {void}
 */
function renderDataSummary() {
  const learned = countLearned(app.data.samples);
  byId('knowledge-reference').textContent = app.reference.length.toLocaleString();
  byId('knowledge-learned').textContent = String(learned);
  byId('keep-learning').checked = app.settings.keepLearning;
  byId('character-keys').checked = app.settings.characterKeys;
  byId('data-summary').textContent = 'Saved in this browser: ' + learned + ' learned samples and '
    + app.data.attempts.length + ' practice attempts.';
}

/**
 * Switches to a screen, starting/stopping modes as needed.
 * @param {string} screenName - Which screen to open.
 * @returns {void}
 */
function goTo(screenName) {
  if (modes[currentScreen]) {
    modes[currentScreen].exit();
  }
  if (currentScreen === 'alphabet') {
    reading.hide(); // stop a word that's still playing
  }
  currentScreen = screenName;
  showScreen(screenName);

  if (CAMERA_SCREENS.includes(screenName)) {
    // The first time someone opens a camera screen, show the quick start tips.
    byId('quick-start').hidden = app.settings.quickStartSeen;
    modes[screenName].enter();
    ensureCameraRunning();
  } else {
    // No camera screen is open, so switch the webcam off (and its light).
    turnCameraOff();
  }
  if (screenName === 'home') {
    renderHome();
    showNextFact('home-fact');
  }
  if (screenName === 'alphabet') {
    renderAlphabet();
    if (byId('alphabet-tab-reading').getAttribute('aria-pressed') === 'true') {
      reading.show();
    }
  }
  if (screenName === 'progress') {
    showProgress();
  }
  if (screenName === 'data') {
    renderDataSummary();
  }
}

/**
 * Reads the screen name from the address bar (#learn, #spell, ...).
 * Using the address bar means the browser's Back button works, and reloading
 * keeps you on the same screen.
 * @returns {string} A valid screen name ("home" if the address is unknown).
 */
function screenFromAddress() {
  const name = window.location.hash.replace('#', '');
  const validScreens = ['home', 'alphabet', 'progress', 'data', ...CAMERA_SCREENS];
  return validScreens.includes(name) ? name : 'home';
}

// ---------- About screen ----------

/**
 * Runs the "hide one group at a time" accuracy test and shows the results.
 * @returns {void}
 */
function runAccuracyTest() {
  const results = byId('accuracy-results');
  const status = byId('accuracy-status');
  if (app.trusted.samples.length === 0) {
    status.textContent = 'There is nothing to test: the reference data did not load.';
    return;
  }
  status.textContent = 'Testing... this takes a few seconds.';
  results.replaceChildren();
  // setTimeout lets the browser show "Testing..." before the long calculation starts.
  setTimeout(() => {
    const started = performance.now();
    const report = evaluateUnseenPeople(app.trusted.samples, { testPerLetterPerGroup: TEST_SIGNS_PER_LETTER_PER_PERSON });
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    status.textContent = 'Done in ' + seconds + ' seconds.';
    renderAccuracyReport(results, report);
  }, 50);
}

/**
 * Downloads all data saved in this browser as a JSON file.
 * @returns {void}
 */
function exportData() {
  const today = new Date().toISOString().slice(0, 10);
  downloadTextFile('signly-data-' + today + '.json', makeExportJson(app.data));
  byId('data-status').textContent = 'Exported ' + app.data.samples.length + ' samples and your progress. Check your Downloads folder.';
}

/**
 * Checks an imported sample the same way as a sign learned live (see learning.js).
 * @param {{letter:string, features:number[]}} sample - The sample from the file.
 * @returns {boolean} True if the real signers alone strongly agree it's that letter.
 */
function realSignersAgree(sample) {
  return shouldLearn(sample.letter, sample.letter, classify(toPoolEntry(sample).features, app.trusted));
}

/**
 * Loads a JSON file chosen by the user and merges it into the current data.
 * @param {Event} event - The file input's change event.
 * @returns {Promise<void>}
 */
async function importData(event) {
  const input = event.target;
  const file = input.files[0];
  // Clearing the input lets you pick the same file again later.
  input.value = '';
  if (!file) {
    return;
  }

  const text = await file.text();
  const parsed = parseImportJson(text);
  if (parsed.error) {
    byId('data-status').textContent = parsed.error;
    return;
  }
  const merged = mergeData(app.data, parsed.data, realSignersAgree);
  app.data = merged.data;
  onSamplesChanged();
  renderDataSummary();
  let message = 'Imported ' + merged.addedSamples + ' new samples and '
    + merged.addedAttempts + ' practice attempts (duplicates were skipped).';
  if (merged.rejectedSamples > 0) {
    message += ' Left out ' + merged.rejectedSamples + ' samples that didn\'t look enough like the real signers.';
  }
  byId('data-status').textContent = message;
}

// ---------- Keyboard ----------

/**
 * Handles every key press: works out the shortcut, then does it.
 * @param {KeyboardEvent} event - The key press.
 * @returns {void}
 */
function onKeyDown(event) {
  if (byId('help-dialog').open) {
    return; // let the dialog handle its own keys (Esc closes it)
  }
  const action = shortcutFor(event, currentScreen, app.settings.characterKeys);
  if (!action) {
    return;
  }
  // Stop the browser's own behavior (for example, Space scrolling the page).
  event.preventDefault();

  if (action.startsWith('go:')) {
    window.location.hash = action.slice(3);
    return;
  }
  if (currentScreen === 'alphabet' && reading.isOpen()) {
    return; // letters are answers here, not shortcuts
  }
  if (currentScreen === 'alphabet' && quiz.isOpen()) {
    if (action.startsWith('pick:')) {
      quiz.answer(action.slice(5));
    } else if (action === 'next-question') {
      quiz.next();
    }
    return;
  }
  if (currentScreen === 'alphabet' && action.startsWith('pick:')) {
    openLetterFromAlphabet(action.slice(5));
    return;
  }
  if (modes[currentScreen]) {
    modes[currentScreen].handleShortcut(action);
  }
}

// ---------- Start-up ----------

/**
 * Connects every button and link to what it should do.
 * @returns {void}
 */
function setUpEventListeners() {
  byId('home-start').addEventListener('click', () => {
    if (app.data.attempts.length === 0) {
      window.location.hash = 'learn';
    } else {
      openDailyPractice();
    }
  });
  byId('home-name').addEventListener('input', renderNameCards);
  byId('home-name-form').addEventListener('submit', (event) => {
    event.preventDefault(); // forms normally reload the page
    if (cardLetters(byId('home-name').value).length > 0) {
      openSpellWith(byId('home-name').value);
    }
  });
  for (const button of document.querySelectorAll('[data-screen]')) {
    button.addEventListener('click', () => {
      window.location.hash = button.dataset.screen;
    });
  }
  window.addEventListener('hashchange', () => goTo(screenFromAddress()));
  // Switching to another browser tab turns the camera off; coming back turns it on again.
  document.addEventListener('visibilitychange', () => {
    if (cameraIsNeeded()) {
      ensureCameraRunning();
    } else {
      turnCameraOff();
    }
  });

  document.addEventListener('keydown', onKeyDown);
  byId('banner-close').addEventListener('click', hideBanner);
  byId('alphabet-print').addEventListener('click', () => window.print());
  for (const button of document.querySelectorAll('.hand-switch button[data-hand]')) {
    button.addEventListener('click', () => setHand(button.dataset.hand));
  }
  byId('alphabet-tab-chart').addEventListener('click', () => showAlphabetTab('chart'));
  byId('alphabet-tab-quiz').addEventListener('click', () => showAlphabetTab('quiz'));
  byId('alphabet-tab-reading').addEventListener('click', () => showAlphabetTab('reading'));
  for (const slot of document.querySelectorAll('[data-fact-slot]')) {
    slot.querySelector('.fact-next').addEventListener('click', () => showFact(slot, facts.next()));
  }
  byId('camera-retry').addEventListener('click', ensureCameraRunning);
  for (const button of byId('no-camera').querySelectorAll('[data-alphabet-tab]')) {
    button.addEventListener('click', () => {
      showAlphabetTab(button.dataset.alphabetTab);
      window.location.hash = 'alphabet';
    });
  }
  byId('accuracy-run').addEventListener('click', runAccuracyTest);
  byId('export-button').addEventListener('click', exportData);
  byId('import-file').addEventListener('change', importData);
  byId('quick-start-open').addEventListener('click', () => byId('help-dialog').showModal());
  byId('help-close').addEventListener('click', () => byId('help-dialog').close());
  byId('quick-start-close').addEventListener('click', () => {
    byId('quick-start').hidden = true;
    setSetting('quickStartSeen', true);
  });

  byId('character-keys').addEventListener('change', () => {
    setSetting('characterKeys', byId('character-keys').checked);
  });
  byId('keep-learning').addEventListener('change', () => {
    setSetting('keepLearning', byId('keep-learning').checked);
    renderDataSummary();
  });

  makeConfirmButton(byId('forget-learned'), () => {
    const before = app.data.samples.length;
    app.data.samples = app.data.samples.filter((s) => s.source !== 'learned');
    onSamplesChanged();
    renderDataSummary();
    byId('data-status').textContent = 'Forgot ' + (before - app.data.samples.length) + ' learned samples. The real-signer reference is unchanged.';
  });

  makeConfirmButton(byId('delete-all'), () => {
    app.data = emptyData();
    onSamplesChanged();
    renderDataSummary();
    byId('accuracy-results').replaceChildren();
    byId('data-status').textContent = 'All learned samples and progress were deleted. The real-signer reference is unchanged.';
  });

  makeConfirmButton(byId('progress-reset'), () => {
    app.data.attempts = [];
    persist();
    showProgress();
  });
}

/**
 * Loads the real-signer reference data. If it fails, the app still runs
 * (the Alphabet, diagrams, and quiz work) and shows a warning.
 * @returns {Promise<void>}
 */
async function loadReference() {
  try {
    const reference = await loadReferenceHands();
    app.reference = reference.samples;
    app.referenceSources = reference.sources;
  } catch (error) {
    console.error(error);
    showBanner('The real-signer reference (data/reference-hands.json) could not load. Make sure the "data" folder is next to index.html, then reload.', 'error');
  }
}

/**
 * Turns on the service worker (sw.js), which lets the website work with no internet
 * after the first visit. We skip it on localhost: serve.py already works offline, and saved
 * copies would hide your changes while you edit. (Add ?offline-test to try it there.)
 * @returns {void}
 */
function setUpOffline() {
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const testing = window.location.search.includes('offline-test');
  if (!('serviceWorker' in navigator) || (isLocal && !testing)) {
    return;
  }
  navigator.serviceWorker.register('sw.js').catch((error) => {
    // The app still works, just not offline.
    console.warn('Offline support could not start.', error);
  });
}

/**
 * Starts the whole app.
 * @returns {Promise<void>}
 */
async function start() {
  // The JavaScript is running, so the "code didn't load" warning isn't needed.
  byId('load-warning').remove();
  loadHands(); // no need to wait: the pictures appear when it's done
  byId('home-status').textContent = 'Loading the real-signer reference...';

  const loaded = loadData();
  app.data = loaded.data;
  if (loaded.error) {
    showBanner(loaded.error, 'error');
  }
  await loadReference();
  rebuildKnowledge();

  modes = {
    learn: createLearnMode(app),
    spell: createSpellMode(app),
    challenge: createChallengeMode(app),
    free: createFreeMode(app),
  };

  quiz = createQuiz();
  reading = createReading();
  renderFingerLegends();
  setUpEventListeners();
  showHandSwitch();

  goTo(screenFromAddress());
  requestAnimationFrame(frameLoop);
  setUpOffline();
}

start();
