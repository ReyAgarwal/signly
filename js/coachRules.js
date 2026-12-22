/**
 * coachRules.js
 * -------------
 * What the coach knows about FIXING a sign, written as tables. There's almost no
 * logic here (that's in coaching.js), so an ASL teacher or a new teammate can read
 * and correct the advice without touching any code.
 *
 *   MEASURE_INFO    what each measurement means, and what to say when it's off
 *   LETTER_CHECKS   which measurements matter for each letter, most important first
 *   PAIR_FIXES      the exact fix when the coach sees a specific WRONG letter
 *
 * The measurements themselves come from measure.js. The numbers they're compared
 * with come from the real signers (see buildLetterRanges in coaching.js), so there
 * are no hand-picked angles or distances in this file.
 */

/** How to say each finger's name in a sentence. */
const FINGER_WORDS = { index: 'index finger', middle: 'middle finger', ring: 'ring finger', pinky: 'pinky' };

/**
 * Names one finger or several, for the middle of a sentence.
 * @param {string[]} fingers - For example ["index", "ring"].
 * @returns {string} For example "index finger", or "index, middle, and ring fingers".
 */
function nameFingers(fingers) {
  if (fingers.length === 1) {
    return FINGER_WORDS[fingers[0]];
  }
  const last = fingers.at(-1);
  const others = fingers.slice(0, -1).join(', ');
  return others + (fingers.length > 2 ? ', and ' : ' and ') + last + ' fingers';
}

/** What to say about each bend problem. It works for one finger or several, so they can share a sentence. */
export const BEND_MESSAGES = {
  'knuckle-too-straight': (fingers) => 'Fold your ' + nameFingers(fingers) + ' down at the big knuckle.',
  'knuckle-too-bent': (fingers) => 'Lift your ' + nameFingers(fingers) + ' up at the big knuckle.',
  'too-straight': (fingers) => 'Curl your ' + nameFingers(fingers) + ' more.',
  'too-curled': (fingers) => 'Straighten your ' + nameFingers(fingers) + '.',
};

/**
 * Makes the four messages about one finger's bend.
 * @param {string} finger - "index", "middle", "ring", or "pinky".
 * @returns {Object<string, Object>} Two entries for MEASURE_INFO.
 */
function bendInfo(finger) {
  const say = (problem) => ({ problem, message: BEND_MESSAGES[problem]([finger]) });
  return {
    ['knuckle_' + finger]: {
      part: finger,
      fingers: [finger],
      low: say('knuckle-too-straight'),
      high: say('knuckle-too-bent'),
    },
    ['hook_' + finger]: {
      part: finger,
      fingers: [finger],
      low: say('too-straight'),
      high: say('too-curled'),
    },
  };
}

/**
 * Makes the messages about the gap between two neighboring fingers.
 * @param {string} first - The finger closer to the thumb.
 * @param {string} second - The finger closer to the pinky.
 * @returns {Object} One entry for MEASURE_INFO.
 */
function spreadInfo(first, second) {
  const names = first + ' and ' + second + ' fingers';
  return {
    part: 'spread',
    fingers: [first, second],
    low: { problem: 'too-close', message: 'Spread your ' + names + ' apart.' },
    high: { problem: 'too-far-apart', message: 'Press your ' + names + ' together.' },
  };
}

/**
 * Makes the messages about the thumb touching a fingertip.
 * @param {string} finger - "index", "middle", "ring", or "pinky".
 * @returns {Object} One entry for MEASURE_INFO.
 */
function touchInfo(finger) {
  return {
    part: 'thumb',
    fingers: ['thumb', finger],
    low: { problem: 'touching', message: 'Leave a gap between your thumb and your ' + finger + ' fingertip.' },
    high: { problem: 'not-touching', message: 'Touch your thumb to your ' + finger + ' fingertip.' },
  };
}

/**
 * What each measurement means. "low" is used when the user's number is too small
 * for the letter, "high" when it's too big.
 *   part    = what the advice is about: a finger, "thumb", "spread", "crossing", or "direction"
 *   fingers = which fingers to draw in red (none for direction; those get an arrow)
 *   arrow   = for direction only: which way the arrow should point
 */
export const MEASURE_INFO = {
  ...bendInfo('index'),
  ...bendInfo('middle'),
  ...bendInfo('ring'),
  ...bendInfo('pinky'),
  thumbAcross: {
    part: 'thumb',
    fingers: ['thumb'],
    low: { problem: 'too-far-in', message: 'Move your thumb out to the side, away from your pinky.' },
    high: { problem: 'too-far-out', message: 'Bring your thumb in, across your hand.' },
  },
  thumbUp: {
    part: 'thumb',
    fingers: ['thumb'],
    low: { problem: 'too-low', message: 'Raise your thumb higher.' },
    high: { problem: 'too-high', message: 'Lower your thumb.' },
  },
  thumbFront: {
    part: 'thumb',
    fingers: ['thumb'],
    low: { problem: 'too-far-back', message: 'Bring your thumb forward, in front of your palm.' },
    high: { problem: 'too-far-forward', message: 'Move your thumb back, closer to your palm.' },
  },
  touch_index: touchInfo('index'),
  touch_middle: touchInfo('middle'),
  touch_ring: touchInfo('ring'),
  touch_pinky: touchInfo('pinky'),
  spread_index_middle: spreadInfo('index', 'middle'),
  spread_middle_ring: spreadInfo('middle', 'ring'),
  spread_ring_pinky: spreadInfo('ring', 'pinky'),
  crossing: {
    part: 'crossing',
    fingers: ['index', 'middle'],
    low: { problem: 'crossed', message: 'Uncross your index and middle fingers.' },
    high: { problem: 'not-crossed', message: 'Cross your index and middle fingers.' },
  },
  handUp: {
    part: 'direction',
    fingers: [],
    low: { problem: 'hand-not-up', message: 'Turn your hand so your fingers point up.', arrow: 'up' },
    high: { problem: 'hand-too-far-up', message: 'Turn your hand so it points sideways.', arrow: 'sideways' },
  },
  indexUp: {
    part: 'direction',
    fingers: [],
    low: { problem: 'index-not-up', message: 'Point your index finger up.', arrow: 'up' },
    high: { problem: 'index-too-far-up', message: 'Point your index finger lower.', arrow: 'down' },
  },
  middleUp: {
    part: 'direction',
    fingers: [],
    low: { problem: 'middle-not-up', message: 'Point your middle finger up.', arrow: 'up' },
    high: { problem: 'middle-too-far-up', message: 'Point your middle finger lower.', arrow: 'down' },
  },
  palmForward: {
    part: 'direction',
    fingers: [],
    low: { problem: 'palm-turned-away', message: 'Turn your palm to face the camera.', arrow: 'turn' },
    high: { problem: 'palm-too-far-forward', message: 'Turn your palm a little toward your other hand.', arrow: 'turn' },
  },
};

/**
 * Letters that hide the thumb under the fingers. The camera can't see it, so
 * MediaPipe has to guess where it is. The coach must not sound sure about it.
 */
export const HIDDEN_THUMB_LETTERS = ['M', 'N', 'T'];

/** Letters where all four fingers curl down. */
export const FIST_LETTERS = ['A', 'E', 'M', 'N', 'S', 'T'];

/** The checks for four curled fingers (a fist). */
const FIST = ['hook_index', 'hook_middle', 'hook_ring', 'hook_pinky'];

/**
 * Which measurements matter for each letter, MOST IMPORTANT FIRST. The first ones
 * are what makes the letter that letter: for A it's the thumb, for R the crossing.
 * An entry can also be { measure, low, high } to replace the general message
 * with a better one for this letter.
 */
export const LETTER_CHECKS = {
  A: [{ measure: 'thumbAcross', low: 'Move your thumb to the SIDE of your fist.' }, ...FIST, 'handUp', 'palmForward'],
  B: ['hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', { measure: 'thumbAcross', high: 'Fold your thumb across your palm.' },
    'spread_index_middle', 'spread_middle_ring', 'spread_ring_pinky', 'handUp', 'palmForward'],
  C: ['touch_index', 'touch_middle', 'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'handUp'],
  D: ['hook_index', 'touch_middle', 'indexUp', 'hook_middle', 'hook_ring', 'hook_pinky', 'palmForward'],
  E: [...FIST, { measure: 'thumbAcross', high: 'Tuck your thumb across your palm, under your fingertips.' },
    { measure: 'thumbUp', high: 'Lower your thumb so your fingertips can rest on it.' }, 'handUp', 'palmForward'],
  F: ['touch_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'knuckle_middle', 'handUp', 'palmForward'],
  G: [{ measure: 'indexUp', high: 'Point your index finger sideways, not up.', low: 'Point your index finger sideways, not down.', arrow: 'sideways' },
    'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky'],
  H: [{ measure: 'indexUp', high: 'Point your two fingers sideways, not up.', low: 'Point your two fingers sideways, not down.', arrow: 'sideways' },
    'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'spread_index_middle'],
  I: ['hook_pinky', 'knuckle_pinky', 'hook_index', 'hook_middle', 'hook_ring',
    { measure: 'thumbAcross', high: 'Fold your thumb in, across your curled fingers.' }, 'palmForward'],
  K: ['hook_index', 'hook_middle', { measure: 'touch_middle', high: 'Bring your thumb up to touch your middle finger, between the two raised fingers.', low: 'Rest your thumb lower on your middle finger, not at its tip.' },
    'indexUp', 'hook_ring', 'hook_pinky', 'palmForward'],
  L: ['hook_index', { measure: 'thumbAcross', low: 'Stick your thumb straight out to the side.' }, 'hook_middle', 'hook_ring', 'hook_pinky', 'indexUp', 'palmForward'],
  M: ['knuckle_ring', 'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'thumbAcross', 'handUp', 'palmForward'],
  N: ['hook_index', 'hook_middle', 'knuckle_ring', 'hook_ring', 'hook_pinky', 'thumbAcross', 'handUp', 'palmForward'],
  O: ['touch_index', 'touch_middle', 'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'handUp'],
  P: [{ measure: 'middleUp', high: 'Bend your wrist down so your middle finger points at the floor.' }, 'hook_middle', 'hook_index', 'hook_ring', 'hook_pinky'],
  Q: [{ measure: 'indexUp', high: 'Bend your wrist so your index finger points down at the floor.' }, 'hook_index', 'hook_middle', 'hook_ring'],
  R: ['crossing', 'hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'indexUp', 'palmForward'],
  S: [{ measure: 'thumbAcross', high: 'Wrap your thumb across the FRONT of your fist.' }, ...FIST, 'handUp', 'palmForward'],
  T: [{ measure: 'thumbAcross', high: 'Tuck your thumb under your index finger.' }, ...FIST, 'handUp', 'palmForward'],
  U: ['hook_index', 'hook_middle', 'spread_index_middle', 'crossing', 'hook_ring', 'hook_pinky', 'indexUp', 'palmForward'],
  V: ['hook_index', 'hook_middle', 'spread_index_middle', 'hook_ring', 'hook_pinky', 'indexUp', 'palmForward'],
  W: ['hook_index', 'hook_middle', 'hook_ring', 'hook_pinky', 'spread_index_middle', 'spread_middle_ring', 'handUp', 'palmForward'],
  X: ['hook_index', { measure: 'knuckle_index', high: 'Raise your index finger up from your fist, keeping it hooked.' }, 'hook_middle', 'hook_ring', 'hook_pinky'],
  Y: ['hook_pinky', { measure: 'thumbAcross', low: 'Stick your thumb out to the side.' }, 'hook_index', 'hook_middle', 'hook_ring', 'knuckle_pinky', 'palmForward'],
};

/**
 * The fix for a specific mix-up: PAIR_FIXES[the letter you want][the letter the coach sees].
 *
 * Each fix names the measurement that tells the two letters apart. The coach only
 * gives the advice if that measurement really is closer to the wrong letter, so it
 * never tells you to move a thumb that's already in the right place. A pair can
 * have several fixes; the first one that's really needed is used.
 *
 * Which measurement to use for each pair came from comparing the real signers
 * (see docs/HOW_IT_WORKS.md, "Choosing the pair fixes").
 */
export const PAIR_FIXES = {
  A: {
    S: [{ measure: 'thumbAcross', message: 'Move your thumb from the front of your fist to the side.' }],
    T: [{ measure: 'thumbAcross', message: 'Pull your thumb out from between your fingers and rest it on the side of your fist.' }],
    N: [{ measure: 'thumbAcross', message: 'Pull your thumb out from under your fingers and rest it on the side of your fist.' }],
    M: [{ measure: 'thumbAcross', message: 'Pull your thumb out from under your fingers and rest it on the side of your fist.' }],
    E: [{ measure: 'thumbAcross', message: 'Move your thumb out from under your fingers to the side of your fist.' }],
    I: [{ measure: 'hook_pinky', message: 'Curl your pinky down into the fist.' }],
    Y: [{ measure: 'hook_pinky', message: 'Curl your pinky down into the fist.' }],
  },
  B: {
    W: [{ measure: 'hook_pinky', message: 'Raise your pinky straight up next to the others.' },
      { measure: 'spread_index_middle', message: 'Press your fingers together, with no gaps.' }],
    F: [{ measure: 'hook_index', message: 'Straighten your index finger and fold your thumb across your palm.' }],
    U: [{ measure: 'hook_ring', message: 'Raise your ring finger and pinky too: all four fingers go up.' }],
  },
  C: {
    O: [{ measure: 'touch_index', message: 'Open a gap between your thumb and fingertips.' }],
    E: [{ measure: 'hook_middle', message: 'Open your fingers into a wide curve.' }],
  },
  D: {
    X: [{ measure: 'hook_index', message: 'Straighten your index finger all the way up.' },
      { measure: 'touch_middle', message: 'Curve your middle finger so its tip touches your thumb.' }],
    P: [{ measure: 'indexUp', message: 'Raise your wrist so your index finger points straight up.' },
      { measure: 'touch_middle', message: 'Curve your middle finger so its tip touches your thumb.' }],
    O: [{ measure: 'hook_index', message: 'Straighten your index finger up. Only the other fingers curve to your thumb.' }],
    L: [{ measure: 'touch_middle', message: 'Bring your thumb in and touch it to your middle fingertip.' }],
    R: [{ measure: 'hook_middle', message: 'Curve your middle finger down so its tip touches your thumb.' }],
    F: [{ measure: 'hook_middle', message: 'Point up with only your index finger. The others curve to your thumb.' }],
  },
  E: {
    S: [{ measure: 'knuckle_middle', message: 'Loosen your fist: bend just the tops of your fingers, so your fingertips rest on your thumb.' }],
    O: [{ measure: 'hook_middle', message: 'Bend your fingertips down until they rest on top of your thumb.' }],
    A: [{ measure: 'thumbAcross', message: 'Tuck your thumb across your palm, under your fingertips.' }],
  },
  F: {
    B: [{ measure: 'touch_index', message: 'Touch your index fingertip to your thumb to make a circle.' }],
    W: [{ measure: 'touch_index', message: 'Touch your index fingertip to your thumb, and raise your pinky.' }],
    D: [{ measure: 'hook_middle', message: 'Swap your fingers: touch your thumb with your index, and raise the other three.' }],
    O: [{ measure: 'hook_middle', message: 'Raise your middle, ring, and pinky fingers.' }],
  },
  G: {
    H: [{ measure: 'hook_middle', message: 'Curl your middle finger in. Only your index finger points.' }],
    Q: [{ measure: 'indexUp', message: 'Raise your wrist so your index finger points sideways, not down.', arrow: 'sideways' }],
  },
  H: {
    U: [{ measure: 'indexUp', message: 'Turn your hand so your two fingers point sideways, not up.', arrow: 'sideways' }],
    G: [{ measure: 'hook_middle', message: 'Point your middle finger out too, right next to your index finger.' }],
  },
  I: {
    Y: [{ measure: 'thumbAcross', message: 'Fold your thumb in, across your curled fingers.' }],
    A: [{ measure: 'hook_pinky', message: 'Raise your pinky straight up.' }],
    S: [{ measure: 'hook_pinky', message: 'Raise your pinky straight up.' }],
  },
  K: {
    V: [{ measure: 'touch_middle', message: 'Bring your thumb up to touch your middle finger, between the two raised fingers.' }],
    U: [{ measure: 'touch_middle', message: 'Bring your thumb up to touch your middle finger, between the two raised fingers.' }],
    P: [{ measure: 'middleUp', message: 'Raise your wrist so your index finger points up.' }],
  },
  L: {
    D: [{ measure: 'thumbAcross', message: 'Stick your thumb straight out to the side.' }],
    G: [{ measure: 'indexUp', message: 'Turn your hand so your index finger points up.' }],
  },
  M: {
    N: [{ measure: 'knuckle_ring', message: 'Drape your ring finger over your thumb too: M uses three fingers.' }],
    S: [{ measure: 'hook_ring', message: 'Loosen your fist and drape three fingers over your thumb.' }],
    T: [{ measure: 'touch_ring', message: 'Slide your thumb further under, until its tip peeks out by your pinky.' }],
  },
  N: {
    M: [{ measure: 'knuckle_ring', message: 'Curl your ring finger down beside the others: N drapes only two fingers over your thumb.' }],
    S: [{ measure: 'touch_index', message: 'Tuck your thumb under your index and middle fingers, not across the front.' }],
    T: [{ measure: 'touch_middle', message: 'Slide your thumb one finger further, so its tip peeks out past your middle finger.' }],
    A: [{ measure: 'thumbAcross', message: 'Tuck your thumb under your index and middle fingers.' }],
  },
  O: {
    C: [{ measure: 'touch_index', message: 'Close the gap: touch your fingertips to your thumb.' }],
    D: [{ measure: 'hook_index', message: 'Curve your index finger down to meet your thumb.' }],
    E: [{ measure: 'hook_middle', message: 'Open your fingers into a round O, with your fingertips touching your thumb tip.' }],
  },
  P: {
    X: [{ measure: 'hook_middle', message: 'Straighten your middle finger and point it at the floor.' },
      { measure: 'hook_index', message: 'Straighten your index finger.' }],
    Q: [{ measure: 'indexUp', message: 'Raise your index finger so it points forward. Only your middle finger points down.', arrow: 'up' }],
    K: [{ measure: 'middleUp', message: 'Bend your wrist down so your middle finger points at the floor.' }],
    D: [{ measure: 'middleUp', message: 'Bend your wrist down so your middle finger points at the floor.' }],
  },
  Q: {
    P: [{ measure: 'indexUp', message: 'Bend your wrist so your index finger points down at the floor.' },
      { measure: 'hook_middle', message: 'Curl your middle finger in. Only your index finger and thumb point down.' }],
    G: [{ measure: 'indexUp', message: 'Bend your wrist so your index finger points down at the floor.' }],
  },
  R: {
    U: [{ measure: 'crossing', message: 'Cross your fingers: slide your middle finger behind your index finger.' }],
    V: [{ measure: 'crossing', message: 'Cross your fingers: slide your middle finger behind your index finger.' }],
    D: [{ measure: 'hook_middle', message: 'Raise your middle finger and cross it behind your index finger.' }],
  },
  S: {
    A: [{ measure: 'thumbAcross', message: 'Move your thumb from the side of your fist to the front, across your fingers.' }],
    N: [{ measure: 'touch_index', message: 'Take your thumb out from under your fingers and wrap it across the front.' },
      { measure: 'hook_ring', message: 'Curl your fingers tighter into a fist.' }],
    T: [{ measure: 'touch_middle', message: 'Pull your thumb out from between your fingers and wrap it across the front.' }],
    M: [{ measure: 'hook_ring', message: 'Curl your fingers tighter into a fist, with your thumb across the front.' }],
    E: [{ measure: 'knuckle_middle', message: 'Close your hand into a tight fist, with your thumb across the front.' }],
  },
  T: {
    A: [{ measure: 'thumbAcross', message: 'Tuck your thumb under your index finger, so the tip peeks out next to it.' }],
    N: [{ measure: 'touch_middle', message: 'Pull your thumb back a little, so its tip peeks out between your index and middle fingers.' }],
    S: [{ measure: 'touch_middle', message: 'Tuck your thumb under your index finger instead of across the front.' }],
    M: [{ measure: 'touch_ring', message: 'Pull your thumb back, so its tip peeks out between your index and middle fingers.' }],
  },
  U: {
    R: [{ measure: 'crossing', message: 'Uncross your fingers and hold them side by side.' }],
    V: [{ measure: 'spread_index_middle', message: 'Press your two raised fingers together.' }],
    H: [{ measure: 'indexUp', message: 'Turn your hand so your two fingers point up, not sideways.' }],
    D: [{ measure: 'hook_middle', message: 'Raise your middle finger next to your index finger.' }],
  },
  V: {
    U: [{ measure: 'spread_index_middle', message: 'Spread your two raised fingers apart.' }],
    K: [{ measure: 'touch_ring', message: 'Fold your thumb down over your ring finger.' }],
    R: [{ measure: 'crossing', message: 'Uncross your fingers and spread them apart.' }],
    W: [{ measure: 'hook_ring', message: 'Curl your ring finger down. Only two fingers go up.' }],
  },
  W: {
    B: [{ measure: 'hook_pinky', message: 'Fold your pinky down and hold it with your thumb.' },
      { measure: 'spread_middle_ring', message: 'Spread your three raised fingers apart.' }],
    V: [{ measure: 'hook_ring', message: 'Raise your ring finger too: W is three fingers.' }],
    F: [{ measure: 'hook_index', message: 'Straighten your index finger and hold your pinky down with your thumb.' }],
  },
  X: {
    P: [{ measure: 'hook_middle', message: 'Curl your middle finger into your fist. Only your index finger is up, bent like a hook.' },
      { measure: 'hook_index', message: 'Bend your index finger into a hook.' }],
    D: [{ measure: 'hook_index', message: 'Bend your index finger into a hook at the two top joints.' }],
    S: [{ measure: 'knuckle_index', message: 'Raise your index finger out of the fist and keep it hooked.' }],
    G: [{ measure: 'hook_index', message: 'Bend your index finger into a hook at the two top joints.' }],
  },
  Y: {
    I: [{ measure: 'thumbAcross', message: 'Stick your thumb out to the side.' }],
    A: [{ measure: 'hook_pinky', message: 'Stick your pinky up and out.' }],
    S: [{ measure: 'hook_pinky', message: 'Stick your pinky up and out.' }],
  },
};
