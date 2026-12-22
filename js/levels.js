/**
 * levels.js
 * ---------
 * How well do you know each letter, how much help should you get, and what should
 * you practice today?
 *
 *   new        never tried
 *   learning   tried, but not solid yet
 *   solid      signed correctly 3 times WITHOUT looking at the picture
 *   mastered   still correct on a later day
 *
 * HELP FADES. Copying a picture isn't the same as remembering. So after 2 correct
 * signs the picture goes away, and once a letter is solid the steps go away too.
 * Miss twice in a row and the letter goes back to "learning," with the picture.
 *
 * REVIEWS SPREAD OUT. Something you just learned is forgotten quickly, and each
 * successful review makes it last longer. So a solid letter comes back after 1
 * day, then 3, 7, 14, and 30 (this is called spaced repetition).
 *
 * Nothing extra is saved. All of this is worked out from the list of attempts
 * (progress.js), so there's no second copy that could disagree with it.
 *
 * Pure logic (no web page code), so it can be unit tested.
 */

import { STATIC_LETTERS } from './letters.js';
import { dayKey, statsByLetter } from './progress.js';

/** Correct signs with the picture before the picture goes away. */
const PICTURE_TRIES = 2;

/** Correct signs without the picture before a letter is solid. */
const SOLID_TRIES = 3;

/** This many misses in a row means the letter was forgotten. */
const FORGOTTEN_AFTER = 2;

/** Days until the next review, after 0, 1, 2, ... successful reviews. */
const REVIEW_GAPS = [1, 3, 7, 14, 30];

/** The most letters of each kind in one daily practice. */
const MAX_DUE = 5;
const MAX_WEAK = 2;

/** A daily practice has at least this many letters, if there are enough. */
const MIN_DAILY = 3;

/** Under this accuracy, a letter counts as weak. */
const WEAK_BELOW = 0.8;

/**
 * Finds the day some number of days after another day.
 * @param {string} day - For example "2026-03-01".
 * @param {number} count - How many days later.
 * @returns {string} The day, in the same form. These sort correctly as text.
 */
function daysAfter(day, count) {
  const [year, month, date] = day.split('-').map(Number);
  // Noon, so a clock change can't push it into the wrong day.
  return dayKey(new Date(year, month - 1, date + count, 12).getTime());
}

/**
 * Works out how well one letter is known, by replaying its attempts in order.
 * @param {Array<{correct:boolean, helped?:boolean, time:number}>} attempts - This letter's
 *   attempts, oldest first. helped = the picture was showing (older saves don't say, so
 *   we assume it was).
 * @returns {{level:'new'|'learning'|'solid'|'mastered', withPicture:number, dueDay:string|null}}
 *   withPicture = correct signs with the picture so far, dueDay = when to review it.
 */
export function studyLetter(attempts) {
  let withPicture = 0;
  let onYourOwn = 0;
  let reviews = 0;
  let missesInARow = 0;
  let dueDay = null;

  for (const attempt of attempts) {
    if (!attempt.correct) {
      missesInARow += 1;
      if (missesInARow >= FORGOTTEN_AFTER) {
        withPicture = 0;
        onYourOwn = 0;
        reviews = 0;
        dueDay = null;
      }
      continue;
    }
    missesInARow = 0;
    if (attempt.helped !== false) {
      withPicture += 1;
      continue;
    }
    onYourOwn += 1;
    const day = dayKey(attempt.time);
    if (onYourOwn === SOLID_TRIES) {
      dueDay = daysAfter(day, REVIEW_GAPS[0]);
    } else if (dueDay !== null && day >= dueDay) {
      // It was due, and you still knew it. Wait longer before the next review.
      reviews += 1;
      dueDay = daysAfter(day, REVIEW_GAPS[Math.min(reviews, REVIEW_GAPS.length - 1)]);
    }
  }

  let level = 'learning';
  if (attempts.length === 0) {
    level = 'new';
  } else if (reviews > 0) {
    level = 'mastered';
  } else if (onYourOwn >= SOLID_TRIES) {
    level = 'solid';
  }
  return { level, withPicture, dueDay };
}

/**
 * Works out how well every letter is known.
 * @param {Array<Object>} attempts - All attempts, oldest first.
 * @returns {Object<string, Object>} letter -> the result of studyLetter.
 */
export function studyAll(attempts) {
  const byLetter = Object.fromEntries(STATIC_LETTERS.map((letter) => [letter, []]));
  for (const attempt of attempts) {
    byLetter[attempt.letter]?.push(attempt);
  }
  return Object.fromEntries(STATIC_LETTERS.map((letter) => [letter, studyLetter(byLetter[letter])]));
}

/**
 * Decides how much help to show for a letter.
 * @param {{level:string, withPicture:number}} study - From studyLetter.
 * @returns {'picture'|'steps'|'letter'} picture = the picture and the steps,
 *   steps = only the written steps, letter = nothing but the letter.
 */
export function helpFor(study) {
  if (study.level === 'solid' || study.level === 'mastered') {
    return 'letter';
  }
  return study.withPicture < PICTURE_TRIES ? 'picture' : 'steps';
}

/**
 * Picks the letters for today's practice: ones due for review, weak ones, and one new one.
 * @param {Array<Object>} attempts - All attempts, oldest first.
 * @param {string[]} order - The order to learn new letters in.
 * @param {number} nowMs - The current time.
 * @returns {{letters:string[], due:string[], weak:string[], fresh:string[]}} All the letters,
 *   and which ones are there for which reason (fresh = new).
 */
export function planDaily(attempts, order, nowMs) {
  const study = studyAll(attempts);
  const stats = statsByLetter(attempts);
  const today = dayKey(nowMs);

  const due = order
    .filter((letter) => study[letter].dueDay !== null && study[letter].dueDay <= today)
    .sort((first, second) => study[first].dueDay.localeCompare(study[second].dueDay))
    .slice(0, MAX_DUE);
  const weak = order
    .filter((letter) => study[letter].level === 'learning' && stats[letter].accuracy < WEAK_BELOW && !due.includes(letter))
    .sort((first, second) => stats[first].accuracy - stats[second].accuracy)
    .slice(0, MAX_WEAK);

  const letters = [...due, ...weak];
  const unseen = order.filter((letter) => study[letter].level === 'new');
  const fresh = unseen.slice(0, Math.max(1, Math.min(MIN_DAILY, MIN_DAILY - letters.length)));
  letters.push(...fresh);

  // Still short? Add letters you're in the middle of learning, then any others.
  const others = order.filter((letter) => !letters.includes(letter) && study[letter].level !== 'new');
  others.sort((first, second) => (study[first].level === 'learning' ? 0 : 1) - (study[second].level === 'learning' ? 0 : 1));
  letters.push(...others.slice(0, Math.max(0, MIN_DAILY - letters.length)));
  return { letters, due, weak, fresh };
}
