# Working on the code

## Running it

You need Python 3 and Chrome. Macs already have Python. On Windows, install it from python.org before competition day.

1. Open a terminal in this folder.
2. Start the server with `python3 serve.py` on a Mac or Linux, or `python serve.py` on Windows. You should see `Signly is running at http://localhost:8000`.
3. Go to http://localhost:8000 in Chrome, and click Allow when it asks for the camera.
4. Press `Ctrl+C` in the terminal to stop the server.

Don't double-click `index.html`. Browsers block the camera and JavaScript modules on `file://` pages, and the app will show a warning if you try.

`python3 -m http.server 8000` also works on most computers. We use `serve.py` because it fixes a Windows problem where `.js` files get sent with the wrong type and Chrome refuses to run them.

Everything the app needs is in this folder, including the MediaPipe library (`vendor/mediapipe/`) and the hand-tracking model (`models/hand_landmarker.task`). Before competition, turn off Wi-Fi and go through every mode once to be sure. To back up your progress, use Export on the About page.

## After changing code

Run `npm run stamp` (or `node tools/stamp-version.mjs`) after changing any `.js` or `.css` file. It writes a version tag into `index.html` and `sw.js`, so browsers download the new files instead of mixing them with old cached copies, which once made the published app fail to start. A test fails if you forget.

## Tests

The tests use Node's built-in test runner, so there's nothing to install.

```bash
node --test          # or: npm test
```

None of the tests in `tests/` need a camera, because the helpers in `tests/helpers/` build pretend hands.

| Test file | What it checks |
|-----------|----------------|
| `landmarks.test.js` | Normalization: the wrist moves to the origin, palm size scales to 1, left hands get mirrored, the aspect-ratio fix works, and moving or resizing a hand doesn't change its features |
| `classifier.test.js` | k-NN distances, nearest neighbors, voting, the second look, rejecting shapes that aren't letters, and the confusion list |
| `bends.test.js` | Joint and finger bends |
| `coaching.test.js` | The advice: 31 mix-ups each get the right correction, hands the camera can't see well get different advice, and the coach admits when it isn't sure |
| `smoothing.test.js` | Majority vote, hold-to-lock timing, one lock per hold, and double letters |
| `games-progress-storage.test.js` | Challenge scoring and difficulty levels, progress statistics, saving, loading, import, and export |
| `phrase.test.js` | Turning typed text into letters for Spell |
| `drill-quiz.test.js` | Practice sets (repeats, never the same letter twice in a row, the summary) and reading quiz questions |
| `facts-streak.test.js` | Fun facts without repeats, the practice streak, "practice next" suggestions, and the J and Z data |
| `handModel.test.js` | The 3D diagram hand: bone lengths, rotations, the thumb touching the fingertip in F, O, D, and W, and drawing order |
| `hand3d.test.js` | The Blender hands match the recipes, no thumb goes through a finger, each thumb touches what it should, fists are closed, the pieces never change shape, and the hand follows your finger and stays in the picture when you turn it |
| `diagram-accuracy.test.js` | Diagram finger bends match real signers, the coach recognizes all 24 diagrams, and Y's thumb angle matches real signers |
| `handCards.test.js` | The finger bars, the stage list, and which letters of a typed word become cards |
| `letters.test.js` | Every letter has short steps, the fact-checked details are there, and R crosses the right way |
| `learn-mode.test.js` | The Learn screen on a pretend page: what gets recorded, staying on a letter until its hand is full, and when the hint is neutral, a fix, or correct |
| `challenge-mode.test.js` | The Challenge clock: it waits for "get ready", runs without camera pictures, and pauses when the camera is off |
| `evaluate.test.js` | The counting in the accuracy report (`tools/evaluate.mjs`) |
| `keyboard-settings.test.js` | Which key does what on each screen, not stealing keys from text boxes, and saving settings |
| `levels.test.js` | Letter levels, the three stages, fading help, review dates, and the daily plan |
| `motion.test.js`, `spell-mode.test.js` | The J and Z movement check, using made-up drawings |
| `contrast.test.js`, `announce.test.js` | Text is easy to read, and screen readers aren't flooded |
| `reading.test.js` | Playing a word and checking what you read |
| `hand-tracking.test.js` | One flipped left/right guess doesn't flip the hand, and a moving hand isn't "still" |
| `page-ids.test.js` | Every piece of the page our code looks for is really in `index.html` |
| `offline.test.js` | The offline copy never mixes old and new files, and the download progress is real |
| `features-reference-learning.test.js` | The feature vector, the real-signer data, the keep-learning safety rules, and the leave-one-person-out test |

### The smoke test

`npm run smoke` opens the real app in Chrome and visits every screen at laptop and phone size. It fails if there's an error, if something is wider than the window, or if the app doesn't work after the server is turned off. It uses the Chrome you already have, so there's nothing to install. Its pretend camera has no hand in it, so **it can't check whether signs are recognized**.

GitHub runs both kinds of tests after every push (`.github/workflows/tests.yml`).

## How the website works offline

`sw.js` is a service worker, a script the browser keeps. On the first visit it saves the app. The hand tracker is saved the first time you use the camera. After that, the website opens with no internet.

Each version is saved separately, so old and new files never mix. When there's an update, the new version downloads in the background and takes over **after every Signly tab is closed**. So if you push a change and don't see it, close all the Signly tabs and open it again.

On `localhost` the service worker is off, because `serve.py` already works offline and saved copies would hide your edits. Add `?offline-test` to the address to try it there.

## Which file does what

```
index.html                  The single web page; each screen is a <section>
css/style.css               All styling (large text, high contrast)
sw.js                       Service worker: makes the website work offline after one visit
serve.py                    Small offline web server that sends the right file types
package.json                Lets you run "npm test" (no dependencies)

js/
  main.js                   Starts the app, switches screens, runs the per-frame loop
  camera.js                 Webcam, MediaPipe Hand Landmarker, and friendly camera errors
  download.js               Downloads the hand tracker and reports real progress
  landmarks.js              Normalization: center on the wrist, scale by palm size, mirror left hands
  classifier.js             k-nearest neighbors with a second look, plus the accuracy test
  bends.js                  Joint and finger angles
  measure.js                Everything a tutor would look at: bends, thumb, gaps, crossing, direction
  coachRules.js             Tables of advice: what matters for each letter, and the fix for each mix-up
  coaching.js               Picks what to tell the user, most important first
  liveCoach.js              Keeps the advice steady on the Learn and Spell screens
  levels.js                 How well you know each letter, how much help to show, and the daily plan
  motion.js                 The experimental J and Z check
  reading.js, readingScreen.js  Reading whole words
  handTracking.js           Steady left/right decision, and "is the hand still?"
  palm.js                   The palm's own set of directions (used by features.js and measure.js)
  smoothing.js              Majority vote and hold-for-half-a-second to lock in a letter
  features.js               The 86 numbers k-NN compares (shape, direction, bends, thumb, crossing)
  reference.js              Loads the real-signer data (data/reference-hands.json)
  learning.js               "Keep learning" safety rules (only learns when real signers agree)
  letters.js                The letters, the steps for each one, and common mix-ups
  handPoses.js              Diagram recipes: finger bends, thumb, and hand angle for each letter
  handModel.js              Works out where a recipe's 21 joints go, using rotations
  hand3d.js                 Draws the 3D hands from Blender (data/hands3d.bin) on the graphics card
  diagram.js                Puts the hand in a picture with arrows, and has a flat backup drawing
  draw.js                   Draws the live hand skeleton over the video, with what to fix in red (or an arrow)
  games.js                  Challenge rules: word list, difficulty levels, timer, scoring
  drill.js                  Practice sets: repeated letters, look-alike groups, the summary
  quiz.js                   Reading quiz questions (four choices, mostly look-alikes)
  quizScreen.js             The reading quiz on the Alphabet page
  phrase.js                 Turns typed text into letters to fingerspell, for Spell
  facts.js                  "Did you know?" facts, shown without repeats
  progress.js               Accuracy per letter and per day, streaks, "practice next"
  storage.js                Saving and loading in localStorage, plus JSON export and import
  keyboard.js               Decides what each key press means on each screen
  ui.js                     Page helpers: screens, banners, letter grid, tables, animations
  handCards.js              The hands you color in, the finger bars, the three stages, and word cards
  modes/learnMode.js        Learn screen
  modes/spellMode.js        Spell screen
  modes/challengeMode.js    Challenge screen
  modes/freeMode.js         Free Sign screen

data/reference-hands.json   About 6,000 real signers' hands (numbers only) from two CC BY 4.0 datasets
data/ATTRIBUTION.md         Dataset credits, and what we changed
tools/                      How we built the reference data and checked the diagrams (the app doesn't need these)
tests/                      Unit tests (node --test), and tests/browser/smoke.mjs
icons/                      The logo, and the picture for shared links
.github/workflows/          Runs the tests on GitHub after every push
docs/                       How it works, results, this guide, and test plans
DESIGN.md                   Design decisions: colors, fonts, spacing, and what we rejected (read before restyling)
fonts/                      Atkinson Hyperlegible and Bricolage Grotesque (SIL Open Font License), stored locally for offline use
vendor/mediapipe/           MediaPipe library files (Apache-2.0, unchanged)
models/                     Hand-tracking model
```

If you want to understand how recognition works, read `landmarks.js`, `classifier.js`, `smoothing.js`, and `coaching.js` in that order. `docs/HOW_IT_WORKS.md` walks through each one.
