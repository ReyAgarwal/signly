/**
 * ui.js
 * -----
 * Helpers for updating the web page: switching screens, showing messages,
 * building the letter picker, meters, tables, and the success animation.
 *
 * Nothing here does any recognition math. Keeping page code separate from
 * math code means the math files can be tested without a browser.
 *
 * Safety note: we always set text with .textContent (never .innerHTML),
 * so text from an imported file can never be run as code.
 */

import { STATIC_LETTERS, ALPHABET, LETTER_STEPS, LETTER_MIXUPS, isMotionLetter } from './letters.js';
import { statsByLetter, statsByDay, overallStats } from './progress.js';
import { createHandDiagram, diagramNote, renderHandDiagram, enableDragToTurn, DIAGRAM_COLORS } from './diagram.js';

/** Screens that use the webcam. */
export const CAMERA_SCREENS = ['learn', 'spell', 'challenge', 'free'];

/** The heading shown above the camera for each camera screen. */
const CAMERA_HEADINGS = {
  learn: { title: 'Learn', sub: 'Copy the drawing, hold the sign steady, and fix what turns red.' },
  spell: { title: 'Spell', sub: 'Type a word or sentence, and Signly walks you through fingerspelling it, letter by letter.' },
  challenge: { title: 'Challenge', sub: 'Spell as many words as you can before time runs out.' },
  free: { title: 'Free sign', sub: 'Sign anything and see which letter the coach reads, and how sure it is.' },
};

/** Timer that hides the success animation (so a new one can cancel the old one). */
let successTimer = null;

/**
 * Finds an element by its id, and complains clearly if it's missing.
 * @param {string} id - The element's id attribute.
 * @returns {HTMLElement} The element.
 */
export function byId(id) {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error('Missing element with id "' + id + '" in index.html');
  }
  return element;
}

/**
 * Creates an element with optional CSS class and text.
 * @param {string} tag - Tag name, e.g. "div".
 * @param {string} className - CSS class(es), or "".
 * @param {string} text - Text inside the element, or "".
 * @returns {HTMLElement} The new element.
 */
export function makeElement(tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text) {
    element.textContent = text;
  }
  return element;
}

/** A message must stay this long before it's read aloud. */
const ANNOUNCE_AFTER_MS = 500;
let newestMessage = '';

/**
 * Tells screen reader users what the hint says. The hint can change many times a
 * second, so only a message that's still showing after half a second is read aloud.
 * @param {string} text - The message. Safe to call for every camera picture.
 * @returns {void}
 */
export function announce(text) {
  if (text === newestMessage) {
    return;
  }
  newestMessage = text;
  setTimeout(() => {
    if (newestMessage === text) {
      byId('announcer').textContent = text;
    }
  }, ANNOUNCE_AFTER_MS);
}

/**
 * Turns a fraction into a percent label.
 * @param {number} fraction - 0 to 1.
 * @returns {string} For example "83%".
 */
export function formatPercent(fraction) {
  return Math.round(fraction * 100) + '%';
}

/**
 * Shows one screen and hides the others. Camera modes share one layout.
 * @param {string} screenName - "home", "alphabet", "free", "learn", "spell", "challenge", "progress", or "data".
 * @returns {void}
 */
export function showScreen(screenName) {
  const isCameraScreen = CAMERA_SCREENS.includes(screenName);
  byId('screen-home').hidden = screenName !== 'home';
  byId('screen-alphabet').hidden = screenName !== 'alphabet';
  byId('screen-progress').hidden = screenName !== 'progress';
  byId('screen-data').hidden = screenName !== 'data';
  byId('screen-camera').hidden = !isCameraScreen;

  for (const mode of CAMERA_SCREENS) {
    byId('panel-' + mode).hidden = mode !== screenName;
  }
  // Boxes under the camera that belong to one screen (like Learn's letter box).
  for (const side of document.querySelectorAll('[data-camera-side]')) {
    side.hidden = side.dataset.cameraSide !== screenName;
  }
  if (isCameraScreen) {
    const heading = CAMERA_HEADINGS[screenName];
    byId('camera-title').textContent = heading.title;
    byId('camera-sub').textContent = heading.sub;
  }

  // Mark the active nav button so screen readers (and CSS) know which page is open.
  for (const button of document.querySelectorAll('.nav button')) {
    if (button.dataset.screen === screenName) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  }
  window.scrollTo(0, 0);
}

/**
 * Shows a message banner at the top of the page.
 * @param {string} message - What to say.
 * @param {'info'|'error'|'success'} kind - Changes the color.
 * @returns {void}
 */
export function showBanner(message, kind = 'info') {
  const banner = byId('banner');
  byId('banner-text').textContent = message;
  banner.className = 'banner ' + kind;
  banner.hidden = false;
}

/**
 * Hides the message banner.
 * @returns {void}
 */
export function hideBanner() {
  byId('banner').hidden = true;
}

/**
 * Shows a message on top of the camera video (or hides it if text is "").
 * @param {string} text - The message.
 * @param {boolean} isError - True to show it in red.
 * @returns {void}
 */
export function setCameraStatus(text, isError = false) {
  const status = byId('camera-status');
  status.textContent = text;
  status.classList.toggle('error', isError);
}

/**
 * Shows or hides the green "live" light on the video.
 * @param {boolean} isLive - True only while the camera is really on.
 * @returns {void}
 */
export function setLiveLight(isLive) {
  byId('live-chip').hidden = !isLive;
}

/**
 * Sets how full a meter bar is.
 * @param {HTMLElement} fillElement - The inner ".meter-fill" element.
 * @param {number} fraction - 0 (empty) to 1 (full).
 * @returns {void}
 */
export function setMeter(fillElement, fraction) {
  const clamped = Math.max(0, Math.min(1, fraction));
  fillElement.style.width = (clamped * 100).toFixed(1) + '%';
  // The hold meter's finger-colored stripe uses this to stay full width (see style.css).
  fillElement.style.setProperty('--progress', clamped.toFixed(3));
}

/** What each level is called on screen (see levels.js). */
export const LEVEL_NAMES = { new: 'New', learning: 'Learning', solid: 'Solid', mastered: 'Mastered' };

/**
 * Builds a grid of letter buttons (A, B, C, ... Y).
 * @param {HTMLElement} container - Where to put the buttons.
 * @param {{study:Object<string,{level:string}>, selected:string|null, onPick:function(string):void,
 *   pressed?:Set<string>}} options
 *   study = how well each letter is known (from studyAll), selected = highlighted letter,
 *   onPick = called with the letter when clicked,
 *   pressed = several highlighted letters at once (for choosing a practice set).
 * @returns {void}
 */
export function renderLetterGrid(container, options) {
  container.replaceChildren();
  for (const letter of STATIC_LETTERS) {
    const level = options.study[letter].level;
    const button = makeElement('button', 'letter-button level-' + level);
    button.type = 'button';
    const isPressed = options.pressed ? options.pressed.has(letter) : letter === options.selected;
    button.setAttribute('aria-pressed', String(isPressed));
    button.setAttribute('aria-label', letter + ', ' + LEVEL_NAMES[level].toLowerCase());
    button.append(makeElement('span', '', letter));
    button.addEventListener('click', () => options.onPick(letter));
    container.append(button);
  }
}

/**
 * Makes a diagram that works exactly like the one in Learn: you can drag it to
 * turn the hand (double-click to reset). The finger colors are explained by
 * the key (see renderFingerLegends).
 * @param {string} letter - The letter.
 * @param {{flipX?:boolean, highlightFingers?:string[]}} options - Mirror it, or draw some fingers red.
 * @returns {SVGElement} The diagram.
 */
export function makeLessonDiagram(letter, options = {}) {
  const svg = createHandDiagram(letter, { ...options, className: 'hand-diagram turnable' });
  enableDragToTurn(svg, (turn) => {
    renderHandDiagram(svg, letter, { ...options, turn });
  });
  return svg;
}

/**
 * Draws the Home page pictures: the letters A, S, L (spelling "ASL") as three
 * hand cards, left to right, plus the two small pictures in "How a lesson
 * goes". Everything is drawn by our own diagram code.
 * @param {boolean} flipX - True to mirror the drawings (left-handed mode).
 * @returns {void}
 */
export function renderHomeArt(flipX = false) {
  const hero = byId('hero-art');
  hero.replaceChildren();
  for (const letter of ['A', 'S', 'L']) {
    const card = makeElement('div', 'hero-card');
    card.append(createHandDiagram(letter, { flipX }), makeElement('span', 'hero-card-letter', letter));
    hero.append(card);
  }
  byId('how-copy').replaceChildren(createHandDiagram('B', { flipX }));
  byId('how-fix').replaceChildren(createHandDiagram('B', { flipX, highlightFingers: ['ring'] }));
}

/**
 * Puts a fun fact into a "Did you know?" card.
 * @param {HTMLElement} slot - The card (an element with data-fact-slot).
 * @param {{topic:string, text:string}} fact - The fact to show.
 * @returns {void}
 */
export function showFact(slot, fact) {
  slot.querySelector('.fact-topic').textContent = fact.topic;
  slot.querySelector('.fact-text').textContent = fact.text;
}

/**
 * Fills the Alphabet screen with a card for every letter.
 * @param {HTMLElement} container - The grid element.
 * @param {{study:Object<string,{level:string}>, flipX:boolean, onPick:function(string):void}} options
 *   study = how well each letter is known (from studyAll), flipX = mirror the pictures,
 *   onPick = called when a card's Practice button is pressed.
 * @returns {void}
 */
export function renderAlphabetChart(container, options) {
  container.replaceChildren();
  for (const letter of ALPHABET) {
    const moves = isMotionLetter(letter);
    const card = makeElement('article', moves ? 'alphabet-card motion' : 'alphabet-card');
    card.setAttribute('aria-label', 'The letter ' + letter);

    // Header: the letter, and a note if it moves or is drawn from the side.
    const head = makeElement('div', 'card-head');
    head.append(makeElement('span', 'card-letter', letter));
    if (moves) {
      // J and Z move, so only Spell can check them: say so on the card.
      head.append(makeElement('span', 'motion-badge', 'Moves; practice it in Spell'));
    } else if (diagramNote(letter)) {
      head.append(makeElement('span', 'card-view-note', diagramNote(letter)));
    }
    card.append(head);

    // The same diagram as in Learn: drag it to turn the hand.
    const figure = makeElement('figure', 'card-figure');
    figure.append(makeLessonDiagram(letter, { flipX: options.flipX }));
    figure.append(makeElement('figcaption', '', 'Drag to turn · double-click to reset'));
    card.append(figure);

    card.append(renderStepsList(letter, 'card-steps'));
    card.append(makeElement('p', 'mixup', LETTER_MIXUPS[letter]));
    const level = options.study[letter]?.level ?? 'new';
    if (level !== 'new') {
      card.append(makeElement('p', 'card-status', 'Your level: ' + LEVEL_NAMES[level]));
    }

    // J and Z open Spell (which explains the movement); the others open Learn.
    const practice = makeElement('button', 'button card-practice', moves ? 'How to sign ' + letter : 'Practice ' + letter);
    practice.type = 'button';
    practice.addEventListener('click', () => options.onPick(letter));
    card.append(practice);
    container.append(card);
  }
}

/** The fingers, in order, with the names shown in the key. */
const LEGEND_FINGERS = [['thumb', 'Thumb'], ['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Pinky']];

/**
 * Fills every finger color key on the page (elements with data-finger-legend):
 * a small swatch in each finger's diagram color with its name, plus red for
 * "the finger to fix". The colors come straight from diagram.js, so the key
 * always matches the drawings.
 * @returns {void}
 */
export function renderFingerLegends() {
  for (const legend of document.querySelectorAll('[data-finger-legend]')) {
    legend.replaceChildren();
    legend.setAttribute('role', 'list');
    legend.setAttribute('aria-label', 'Finger colors');
    const entries = LEGEND_FINGERS.map(([finger, name]) => [DIAGRAM_COLORS[finger], name]);
    // Red only means something where the coach checks you (Learn, Spell).
    if (legend.dataset.fingerLegend !== 'fingers-only') {
      entries.push([DIAGRAM_COLORS.highlightFill, 'Fix this one']);
    }
    for (const [color, name] of entries) {
      const item = makeElement('span', 'legend-item');
      item.setAttribute('role', 'listitem');
      const swatch = makeElement('i', 'legend-swatch');
      swatch.style.background = color;
      item.append(swatch, document.createTextNode(name));
      legend.append(item);
    }
  }
}

/**
 * Makes a new numbered list of the steps for making a letter.
 * @param {string} letter - The letter.
 * @param {string} className - CSS class for the list.
 * @returns {HTMLOListElement} The list.
 */
function renderStepsList(letter, className) {
  const list = makeElement('ol', className);
  renderSteps(list, letter);
  return list;
}

/**
 * Fills a numbered list with the steps for making a letter (from letters.js).
 * @param {HTMLOListElement} list - The <ol> to fill.
 * @param {string} letter - The letter.
 * @returns {void}
 */
export function renderSteps(list, letter) {
  list.replaceChildren();
  for (const text of LETTER_STEPS[letter] ?? []) {
    list.append(makeElement('li', '', text));
  }
}

/**
 * Shows the k-NN votes as dots, e.g. "B ●●●●" "D ●".
 * @param {HTMLElement} container - Where to show the votes.
 * @param {Array<{letter:string, votes:number}>} votes - From the classifier (most votes first).
 * @returns {void}
 */
export function renderVotes(container, votes) {
  container.replaceChildren();
  for (const vote of votes) {
    const chip = makeElement('span', 'vote');
    chip.append(vote.letter + ' ');
    chip.append(makeElement('span', 'vote-dots', formatPercent(vote.share)));
    container.append(chip);
  }
}

/**
 * Plays the big green check animation over the video.
 * @param {string} text - Message under the check, e.g. "You signed B!".
 * @returns {void}
 */
export function showSuccessBurst(text) {
  const burst = byId('success-burst');
  byId('success-text').textContent = text;
  // Hiding and showing again (with a reflow in between) restarts the CSS animation.
  burst.hidden = true;
  void burst.offsetWidth;
  burst.hidden = false;
  clearTimeout(successTimer);
  successTimer = setTimeout(() => {
    burst.hidden = true;
  }, 1600);
}

/**
 * Makes a "dangerous" button need two clicks, so data isn't deleted by accident.
 * The first click changes the label to "Click again to confirm" for 4 seconds.
 * (We avoid the browser's confirm() popup because it freezes the camera loop.)
 * @param {HTMLButtonElement} button - The button.
 * @param {function():void} action - What to do on the second click.
 * @returns {void}
 */
export function makeConfirmButton(button, action) {
  const originalText = button.textContent;
  let timer = null;

  button.addEventListener('click', () => {
    if (button.classList.contains('confirming')) {
      clearTimeout(timer);
      button.classList.remove('confirming');
      button.textContent = originalText;
      action();
      return;
    }
    button.classList.add('confirming');
    button.textContent = 'Click again to confirm';
    timer = setTimeout(() => {
      button.classList.remove('confirming');
      button.textContent = originalText;
    }, 4000);
  });
}

/**
 * Makes the browser download some text as a file.
 * @param {string} fileName - Name for the downloaded file.
 * @param {string} text - The file's contents.
 * @returns {void}
 */
export function downloadTextFile(fileName, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = makeElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before freeing the memory.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds a table element from a header row and data rows.
 * @param {string[]} headers - Column titles.
 * @param {Array<Array<string|Node>>} rows - Each cell is text or an element.
 * @returns {HTMLTableElement} The table.
 */
export function makeTable(headers, rows) {
  const table = makeElement('table', 'data-table');
  const headRow = makeElement('tr');
  for (const header of headers) {
    const cell = makeElement('th', '', header);
    cell.scope = 'col';
    headRow.append(cell);
  }
  table.append(makeElement('thead'));
  table.tHead.append(headRow);

  const body = makeElement('tbody');
  for (const row of rows) {
    const tableRow = makeElement('tr');
    for (const cellContent of row) {
      const cell = makeElement('td');
      cell.append(cellContent);
      tableRow.append(cell);
    }
    body.append(tableRow);
  }
  table.append(body);
  return table;
}

/**
 * Makes a horizontal accuracy bar with a percent label.
 * @param {number} fraction - 0 to 1.
 * @returns {HTMLElement} The bar element.
 */
export function makeAccuracyBar(fraction) {
  const wrapper = makeElement('div', 'bar');
  const track = makeElement('div', 'bar-track');
  let quality = '';
  if (fraction >= 0.8) {
    quality = 'good';
  } else if (fraction < 0.5) {
    quality = 'bad';
  }
  const fill = makeElement('div', 'bar-fill ' + quality);
  fill.style.width = formatPercent(fraction);
  track.append(fill);
  wrapper.append(track, makeElement('span', '', formatPercent(fraction)));
  return wrapper;
}

/**
 * Writes the Progress summary as one or two plain sentences.
 * @param {{total:number, correct:number, accuracy:number, lettersPracticed:number}} overall - From overallStats().
 * @param {number} streak - Days in a row with at least one correct sign.
 * @param {{easy:number, medium:number, hard:number}} bestScores - Best Challenge scores.
 * @returns {string} The summary.
 */
export function progressSentence(overall, streak, bestScores) {
  if (overall.total === 0) {
    return 'You haven\'t practiced yet. Sign a letter in Learn, Spell, or Challenge and your results will show up here.';
  }
  let text = 'You\'ve signed ' + overall.correct + ' of ' + overall.total + ' letters correctly ('
    + formatPercent(overall.accuracy) + '), and practiced ' + overall.lettersPracticed + ' of the 24 letters the coach checks.';
  if (streak > 1) {
    text += ' You\'ve practiced ' + streak + ' days in a row.';
  }
  if (bestScores.easy + bestScores.medium + bestScores.hard > 0) {
    text += ' Best Challenge scores: Easy ' + bestScores.easy + ', Medium ' + bestScores.medium + ', Hard ' + bestScores.hard + '.';
  }
  return text;
}

/**
 * Draws the alphabet as a map of how well you know each letter: one tile per
 * letter, shaded by its level (levels.js). Clicking a tile practices that letter.
 * @param {HTMLElement} container - Where to draw the tiles.
 * @param {Object<string, {total:number, correct:number, accuracy:number}>} byLetter - From statsByLetter().
 * @param {Object<string, {level:string}>} study - From studyAll().
 * @param {function(string):void} onPick - Called with a letter when a tile is clicked.
 * @returns {void}
 */
export function renderLetterMap(container, byLetter, study, onPick) {
  container.replaceChildren();
  for (const letter of STATIC_LETTERS) {
    const stats = byLetter[letter];
    const level = study[letter].level;
    const detail = stats ? LEVEL_NAMES[level] + ', ' + stats.correct + ' of ' + stats.total : 'New';
    const tile = makeElement('button', 'letter-map-tile level-' + level);
    tile.type = 'button';
    tile.append(makeElement('strong', '', letter), makeElement('span', '', LEVEL_NAMES[level]));
    if (stats) {
      tile.append(makeElement('span', '', stats.correct + ' of ' + stats.total));
    }
    tile.setAttribute('aria-label', 'Practice ' + letter + ': ' + detail);
    tile.addEventListener('click', () => onPick(letter));
    container.append(tile);
  }
}

/**
 * Shows the "practice next" letters as buttons.
 * @param {string[]} letters - Suggested letters (weakest first).
 * @param {Object<string, {accuracy:number}>} byLetter - Stats from statsByLetter().
 * @param {function(string):void} onPick - Called with a letter when clicked.
 * @returns {void}
 */
function renderPracticeNext(letters, byLetter, onPick) {
  const container = byId('practice-next');
  container.replaceChildren();
  if (letters.length === 0) {
    container.append(makeElement('p', 'count-text', 'Great job: every letter you\'ve tried is at 80% or better!'));
    return;
  }
  for (const letter of letters) {
    const button = makeElement('button', 'practice-letter', letter);
    button.type = 'button';
    const stats = byLetter[letter];
    button.append(makeElement('small', '', stats ? formatPercent(stats.accuracy) : 'new'));
    button.addEventListener('click', () => onPick(letter));
    container.append(button);
  }
}

/**
 * Fills in the Progress screen.
 * @param {Array<Object>} attempts - Saved attempts.
 * @param {{easy:number, medium:number, hard:number}} bestScores - Best Challenge score per difficulty.
 * @param {{streak:number, study:Object, practiceNext:string[], onPractice:function(string):void}} extras
 *   streak = days in a row, study = from studyAll(), practiceNext = suggested letters, onPractice = opens a letter in Learn.
 * @returns {void}
 */
export function renderProgress(attempts, bestScores, extras) {
  const overall = overallStats(attempts);
  const byLetter = statsByLetter(attempts);
  byId('progress-summary').textContent = progressSentence(overall, extras.streak, bestScores);
  renderPracticeNext(extras.practiceNext, byLetter, extras.onPractice);
  // The alphabet itself is the chart: every letter, shaded by how well you know it.
  renderLetterMap(byId('progress-letters'), byLetter, extras.study, extras.onPractice);

  const daysBox = byId('progress-days');
  if (attempts.length === 0) {
    daysBox.replaceChildren(makeElement('p', 'empty-note', 'Each day you practice gets a row here.'));
    return;
  }

  // One row per day, newest first, so improvement over time is easy to see.
  const dayRows = [];
  for (const day of statsByDay(attempts).reverse()) {
    dayRows.push([day.day, day.correct + ' / ' + day.total, makeAccuracyBar(day.accuracy)]);
  }
  daysBox.replaceChildren(makeTable(['Day', 'Correct', 'Accuracy'], dayRows));
}

/**
 * Fills in the Accuracy Test results.
 * @param {HTMLElement} container - Where to show the results.
 * @param {Object} report - From evaluateUnseenPeople() in classifier.js.
 * @returns {void}
 */
export function renderAccuracyReport(container, report) {
  container.replaceChildren();
  container.append(makeElement('p', 'feedback',
    'Dataset 1, three different people: ' + formatPercent(datasetAccuracy(report.perGroup, 'ds1'))
    + '. Dataset 2, three sets of recordings: ' + formatPercent(datasetAccuracy(report.perGroup, 'ds2')) + '.'));
  container.append(makeElement('p', 'count-text',
    'Out of ' + report.total + ' signs, ' + report.correct + ' were right. Only dataset 1 is known to be all different people. '
    + 'Dataset 2\'s recordings may share a person, so its score may be a bit too high for someone new.'));

  // One row per person (or recording group) that was hidden during the test.
  if (report.perGroup) {
    const groupRows = [];
    for (const group of Object.keys(report.perGroup).sort()) {
      const stats = report.perGroup[group];
      groupRows.push([describeGroup(group), stats.correct + ' / ' + stats.total, makeAccuracyBar(stats.correct / stats.total)]);
    }
    container.append(makeElement('h3', '', 'Accuracy for each hidden group'));
    container.append(makeElement('p', 'count-text',
      'Each row: that group\'s signs were hidden, and the coach had to recognize them using only the other groups.'));
    container.append(makeTable(['Person / recording', 'Correct', 'Accuracy'], groupRows));
  }

  // Plain-English list of the most common mix-ups.
  container.append(makeElement('h3', '', 'Most confused letters'));
  if (report.topConfusions.length === 0) {
    container.append(makeElement('p', '', 'No mix-ups. Every test sample was recognized correctly.'));
  } else {
    const list = makeElement('ul');
    for (const mistake of report.topConfusions.slice(0, 8)) {
      const times = mistake.count === 1 ? ' time' : ' times';
      list.append(makeElement('li', '', mistake.actual + ' was mistaken for ' + mistake.predicted + ' ' + mistake.count + times));
    }
    container.append(list);
  }

  // Per-letter accuracy table.
  const letterRows = [];
  for (const letter of STATIC_LETTERS) {
    const stats = report.perLetter[letter];
    if (stats) {
      letterRows.push([letter, stats.correct + ' / ' + stats.total, makeAccuracyBar(stats.correct / stats.total)]);
    }
  }
  container.append(makeElement('h3', '', 'Accuracy for each letter'));
  container.append(makeTable(['Letter', 'Correct', 'Accuracy'], letterRows));

  container.append(makeElement('h3', '', 'Confusion matrix'));
  container.append(makeElement('p', 'count-text',
    'Rows = the real letter. Columns = what the coach guessed. Green = right, red = mix-up.'));
  container.append(makeConfusionMatrix(report.confusion));
}

/**
 * Averages the accuracy of one dataset's groups.
 * @param {Object<string,{total:number, correct:number}>} perGroup - From the report.
 * @param {string} dataset - "ds1" or "ds2".
 * @returns {number} The average, 0 to 1. Every group counts the same, even a small one.
 */
function datasetAccuracy(perGroup, dataset) {
  const groups = Object.keys(perGroup).filter((group) => group.startsWith(dataset));
  return groups.reduce((sum, group) => sum + perGroup[group].correct / perGroup[group].total, 0) / groups.length;
}

/**
 * Turns a group code from the reference data into a readable name.
 * @param {string} group - e.g. "ds1-person2" or "ds2-evaluation".
 * @returns {string} e.g. "Dataset 1, person 2".
 */
function describeGroup(group) {
  const names = {
    'ds1-person1': 'Dataset 1, person 1',
    'ds1-person2': 'Dataset 1, person 2',
    'ds1-person3': 'Dataset 1, person 3',
    'ds2-train': 'Dataset 2, main recordings',
    'ds2-test': 'Dataset 2, test photos',
    'ds2-evaluation': 'Dataset 2, evaluation videos',
  };
  return names[group] ?? group;
}

/**
 * Builds the confusion matrix table (real letter vs. guessed letter).
 * @param {Object<string, Object<string, number>>} confusion - actual -> predicted -> count.
 * @returns {HTMLElement} A scrollable table.
 */
function makeConfusionMatrix(confusion) {
  // Only include letters that appear somewhere, so the table isn't 24 x 24 of blanks.
  const lettersUsed = new Set();
  for (const actual of Object.keys(confusion)) {
    lettersUsed.add(actual);
    for (const predicted of Object.keys(confusion[actual])) {
      lettersUsed.add(predicted);
    }
  }
  const letters = STATIC_LETTERS.filter((letter) => lettersUsed.has(letter));

  const table = makeElement('table', 'matrix');
  const headRow = makeElement('tr');
  headRow.append(makeElement('th', '', 'real ↓ / guess →'));
  for (const letter of letters) {
    headRow.append(makeElement('th', '', letter));
  }
  table.append(headRow);

  for (const actual of letters) {
    if (!confusion[actual]) {
      continue;
    }
    const row = makeElement('tr');
    row.append(makeElement('th', '', actual));
    for (const predicted of letters) {
      const count = confusion[actual][predicted] ?? 0;
      let className = '';
      if (count > 0) {
        className = actual === predicted ? 'correct' : 'mistake';
      }
      row.append(makeElement('td', className, count > 0 ? String(count) : ''));
    }
    table.append(row);
  }

  const wrapper = makeElement('div', 'matrix-wrap');
  wrapper.append(table);
  return wrapper;
}
