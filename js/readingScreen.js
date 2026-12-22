/**
 * readingScreen.js
 * ----------------
 * The "Read words" tab on the Alphabet page: plays a fingerspelled word one letter at a
 * time, then asks what it said. No camera needed. reading.js has the logic.
 *
 * The hand is drawn the way it looks when a right-handed person signs TO you. That's
 * flipped from the Learn pictures, which show your own hand in the mirror.
 */

import { READING_SPEEDS, playbackSteps, checkReading, pickReadingWord } from './reading.js';
import { createHandDiagram } from './diagram.js';
import { byId, makeElement } from './ui.js';

/**
 * Creates the "Read words" tab.
 * @returns {{show:function, hide:function, isOpen:function}} The tab.
 */
export function createReading() {
  let word = null;
  let solved = false;
  let timer = null;
  let open = false;

  const picture = byId('reading-picture');
  const answer = byId('reading-answer');
  const feedback = byId('reading-feedback');

  /**
   * Shows one letter's hand, or a note when there's no letter to show.
   * @param {string|null} letter - The letter, or null for an empty box.
   * @param {string} note - Text to show instead.
   * @returns {void}
   */
  function showLetter(letter, note = '') {
    picture.replaceChildren(letter
      ? createHandDiagram(letter, { flipX: true, className: 'hand-diagram quiz-diagram' })
      : makeElement('p', 'reading-note', note));
  }

  /**
   * Plays the word from the start.
   * @returns {void}
   */
  function play() {
    clearTimeout(timer);
    const steps = playbackSteps(word, READING_SPEEDS[byId('reading-speed').value]);
    const playNext = (index) => {
      if (index >= steps.length) {
        showLetter(null, 'What did it say?');
        answer.focus();
        return;
      }
      showLetter(steps[index].letter);
      timer = setTimeout(() => playNext(index + 1), steps[index].ms);
    };
    playNext(0);
  }

  /**
   * Picks a new word and plays it.
   * @returns {void}
   */
  function nextWord() {
    word = pickReadingWord(byId('reading-length').value, word);
    solved = false;
    answer.value = '';
    feedback.textContent = '';
    feedback.className = 'feedback';
    byId('reading-letters').replaceChildren();
    play();
  }

  /**
   * Shows the word as tiles: letters that were read right in green, the rest in red.
   * @param {Array<{letter:string, right:boolean}>} letters - From checkReading.
   * @param {boolean} reveal - True to show every letter, false to hide the wrong ones.
   * @returns {void}
   */
  function showTiles(letters, reveal) {
    byId('reading-letters').replaceChildren(...letters.map(({ letter, right }) => (
      makeElement('span', 'phrase-letter ' + (right ? 'done' : 'missed'), right || reveal ? letter : '?')
    )));
  }

  /**
   * Checks the answer. After a right answer, Enter moves on to the next word.
   * @returns {void}
   */
  function submit() {
    if (word === null || solved) {
      nextWord();
      return;
    }
    if (answer.value.trim() === '') {
      return;
    }
    clearTimeout(timer);
    const result = checkReading(answer.value, word);
    solved = result.correct;
    showTiles(result.letters, false);
    if (result.correct) {
      showLetter(null, word);
      feedback.textContent = 'Yes, it said ' + word + '. Press Enter for the next word.';
      feedback.className = 'feedback good';
    } else {
      feedback.textContent = 'Not quite. The green letters are right. Play it again and watch the others.';
      feedback.className = 'feedback bad';
    }
  }

  /**
   * Gives up on this word and shows what it was.
   * @returns {void}
   */
  function reveal() {
    if (word === null) {
      return;
    }
    clearTimeout(timer);
    solved = true;
    showTiles(checkReading(answer.value, word).letters, true);
    showLetter(null, word);
    feedback.textContent = 'It said ' + word + '. Press Enter for the next word.';
    feedback.className = 'feedback';
  }

  byId('reading-form').addEventListener('submit', (event) => {
    // Stop the browser from reloading the page (the default for forms).
    event.preventDefault();
    submit();
  });
  byId('reading-play').addEventListener('click', () => (word === null ? nextWord() : play()));
  byId('reading-reveal').addEventListener('click', reveal);
  byId('reading-next').addEventListener('click', nextWord);
  byId('reading-length').addEventListener('change', nextWord);

  return {
    /** Opens the tab. @returns {void} */
    show() {
      open = true;
      if (word === null) {
        showLetter(null, 'Press Play to see a word.');
      }
    },
    /** Closes the tab and stops playing. @returns {void} */
    hide() {
      open = false;
      clearTimeout(timer);
      if (word !== null && !solved) {
        showLetter(null, 'Press Play to see it again.');
      }
    },
    /** @returns {boolean} True while the tab is open. */
    isOpen: () => open,
  };
}
