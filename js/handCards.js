/**
 * handCards.js
 * ------------
 * The page pieces made of hands and fingers:
 *
 *   finger bars     five bars, like our logo. One is colored in for each correct sign.
 *   stage list      Copy it -> Remember it -> Keep it, for one letter
 *   word cards      a word as a row of hand cards (Home and Spell)
 *   letter map      the whole alphabet, colored in as you learn it (Home and Progress)
 *
 * The rules for the stages are in levels.js. This file only draws them.
 */

import { ALPHABET, STATIC_LETTERS } from './letters.js';
import { STAGES, stageProgress, learnedFingers } from './levels.js';
import { createHandDiagram } from './diagram.js';
import { makeElement, LEVEL_NAMES } from './ui.js';

/** The most cards that fit next to each other nicely. */
export const MAX_WORD_CARDS = 10;

/**
 * Makes some finger bars, like the ones in our logo.
 * @param {number} first - Which finger the first bar is (0 = thumb, 4 = pinky).
 * @param {number} count - How many bars.
 * @param {number} colored - How many of them are colored in.
 * @returns {HTMLElement} The bars.
 */
function makeFingerBars(first, count, colored) {
  const bars = makeElement('span', 'finger-bars');
  bars.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    bars.append(makeElement('i', 'finger-' + (first + i) + (i < colored ? ' on' : '')));
  }
  return bars;
}

/**
 * Makes the five bars for one letter.
 * @param {Object} study - From studyLetter in levels.js.
 * @returns {HTMLElement} The bars.
 */
export function makeLetterBars(study) {
  return makeFingerBars(0, 5, learnedFingers(study).length);
}

/**
 * Shows the three stages for a letter: what's done, where you are, and what's next.
 * @param {HTMLElement} list - The <ol> to fill.
 * @param {Object} study - From studyLetter in levels.js.
 * @returns {void}
 */
export function renderStages(list, study) {
  const { counts, current } = stageProgress(study);
  list.replaceChildren();
  let firstFinger = 0;
  STAGES.forEach((stage, i) => {
    const isDone = i < current;
    const item = makeElement('li', isDone ? 'stage done' : 'stage');
    if (i === current) {
      item.setAttribute('aria-current', 'step');
    }
    // The last stage isn't a finger. The hand is already full, so it gets a check mark.
    const isLast = i === STAGES.length - 1;
    const mark = isLast ? makeElement('span', 'stage-check', '✓') : makeFingerBars(firstFinger, stage.signs, counts[i]);
    mark.setAttribute('aria-hidden', 'true');
    firstFinger += stage.signs;

    const text = makeElement('span', 'stage-text');
    text.append(makeElement('strong', '', stage.name), makeElement('span', '', stage.how));
    item.append(mark, text, makeElement('span', 'stage-count', isDone ? 'Done' : counts[i] + ' of ' + stage.signs));
    list.append(item);
  });
}

/**
 * Finds the letters to show as cards for some typed text.
 * @param {string} text - What the user typed.
 * @returns {string[]} The letters A to Z in it, at most MAX_WORD_CARDS.
 */
export function cardLetters(text) {
  return [...text.toUpperCase()].filter((character) => ALPHABET.includes(character)).slice(0, MAX_WORD_CARDS);
}

/**
 * Shows a word as hand cards. Cards that are already there stay, so only new letters pop in.
 * @param {HTMLElement} container - Where the cards go.
 * @param {string[]} letters - From cardLetters.
 * @param {boolean} flipX - True to mirror the drawings (left-handed mode).
 * @returns {void}
 */
export function renderWordCards(container, letters, flipX) {
  letters.forEach((letter, i) => {
    const key = letter + flipX;
    if (container.children[i]?.dataset.card === key) {
      return;
    }
    const card = makeElement('div', 'hero-card');
    card.dataset.card = key;
    card.append(createHandDiagram(letter, { flipX }), makeElement('span', 'hero-card-letter', letter));
    if (container.children[i]) {
      container.children[i].replaceWith(card);
    } else {
      container.append(card);
    }
  });
  while (container.children.length > letters.length) {
    container.lastElementChild.remove();
  }
  container.classList.toggle('many', letters.length > 3);
  container.setAttribute('aria-label', letters.join(', ') + ' in ASL fingerspelling');
}

/**
 * Draws the alphabet as hands to color in: white at first, then one more finger is colored for each
 * correct sign. Clicking a letter practices it.
 * @param {HTMLElement} container - Where to draw the tiles.
 * @param {{study:Object<string, Object>, flipX:boolean, onPick:function(string):void,
 *   byLetter?:Object<string, {total:number, correct:number}>}} options
 *   study = from studyAll(), onPick = called with the letter, byLetter = adds "3 of 4" (from statsByLetter()).
 * @returns {void}
 */
export function renderLetterMap(container, options) {
  container.replaceChildren();
  for (const letter of STATIC_LETTERS) {
    const study = options.study[letter];
    const fingers = learnedFingers(study);
    const tile = makeElement('button', 'letter-map-tile level-' + study.level);
    tile.type = 'button';
    const name = makeElement('span', 'letter-map-name');
    name.append(makeElement('strong', '', letter), makeElement('span', '', LEVEL_NAMES[study.level]));
    tile.append(createHandDiagram(letter, { flipX: options.flipX, onlyFingers: fingers }), name);

    let label = 'Practice ' + letter + ': ' + LEVEL_NAMES[study.level] + ', ' + fingers.length + ' of 5 fingers colored in';
    const stats = options.byLetter?.[letter];
    if (stats) {
      tile.append(makeElement('span', 'letter-map-score', stats.correct + ' of ' + stats.total + ' right'));
      label += ', ' + stats.correct + ' of ' + stats.total + ' tries right';
    }
    tile.setAttribute('aria-label', label);
    tile.addEventListener('click', () => options.onPick(letter));
    container.append(tile);
  }
}
