/**
 * reading.js
 * ----------
 * Practice READING fingerspelling: a word is spelled one letter at a time, and
 * you type what it said. Reading real fingerspelling is harder than reading one
 * letter, because you have to remember the letters while new ones arrive.
 *
 * Pure logic (no web page code), so it can be unit tested. readingScreen.js shows it.
 */

import { WORD_LIST, pickPlayableWords } from './games.js';
import { STATIC_LETTERS } from './letters.js';

/** Words we can show: J and Z need movement, so words with them are left out. */
export const READING_WORDS = pickPlayableWords(WORD_LIST, new Set(STATIC_LETTERS), 3);

/** How long each letter shows, in milliseconds. */
export const READING_SPEEDS = { slow: 1500, medium: 1000, fast: 600, faster: 350 };

/** The shortest and longest word for each choice. */
const WORD_LENGTHS = { short: [3, 4], long: [5, 8] };

/** This share of each letter's time is a blank pause. */
const PAUSE_SHARE = 0.15;

/**
 * Turns a word into what to show, and for how long. The short pause after each letter
 * is what makes the two O's in BOOK look like two letters instead of one long one.
 * @param {string} word - For example "BOOK".
 * @param {number} msPerLetter - From READING_SPEEDS.
 * @returns {Array<{letter:string|null, ms:number}>} The steps. null = show nothing.
 */
export function playbackSteps(word, msPerLetter) {
  const pause = Math.round(msPerLetter * PAUSE_SHARE);
  return [...word].flatMap((letter) => [
    { letter, ms: msPerLetter - pause },
    { letter: null, ms: pause },
  ]);
}

/**
 * Checks what the user typed.
 * @param {string} typed - Their answer.
 * @param {string} word - The word that was spelled.
 * @returns {{correct:boolean, letters:Array<{letter:string, right:boolean}>}}
 *   letters = the word's letters, and whether the user had each one in the right place.
 */
export function checkReading(typed, word) {
  const answer = typed.toUpperCase().replace(/[^A-Z]/g, '');
  return {
    correct: answer === word,
    letters: [...word].map((letter, i) => ({ letter, right: answer[i] === letter })),
  };
}

/**
 * Picks the next word.
 * @param {'short'|'long'} length - Which words to pick from.
 * @param {string|null} previous - The last word, so it doesn't repeat.
 * @param {function():number} random - Random number source (0 to 1).
 * @returns {string} The word.
 */
export function pickReadingWord(length, previous, random = Math.random) {
  const [shortest, longest] = WORD_LENGTHS[length];
  const words = READING_WORDS.filter((word) => word.length >= shortest && word.length <= longest && word !== previous);
  return words[Math.floor(random() * words.length)];
}
