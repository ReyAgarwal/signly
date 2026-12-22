# Signly

Signly teaches the ASL fingerspelling alphabet. You sign a letter to your webcam, it tells you whether you got it right, and if you didn't, it tells you which finger to move.

Try it at https://reyagarwal.github.io/signly/ in Chrome, Edge, or Safari. Click Allow when it asks for the camera.

The app is plain HTML, CSS, and JavaScript. There are no frameworks and no build step, and if you run it from this folder it doesn't need the internet at all. Your video never leaves your computer. The only things Signly saves are your scores and, if you let it, some of your own correct signs stored as numbers.

The coach doesn't need you to train it. It compares your hand with about 6,000 hands of real people signing, taken from two public datasets (CC BY 4.0), using a k-nearest-neighbors classifier we wrote ourselves. Since it checks you against real signers, it can't pick up a wrong handshape from you.

It grades the 24 letters you hold still. J and Z are drawn in the air, so they have a separate movement check in Spell. That check is experimental: it's only been tested with made-up drawings, not real people.

Our event theme is about improving how people learn and practice skills. A good tutor watches your hand and says "curl your index finger more." We wanted that kind of feedback for someone practicing alone.

## What's in it

| Screen | What it does |
|--------|--------------|
| Home | A short introduction next to the letters A, S, and L, a beginner's intro to ASL, how a lesson goes, and a list of where to go next (with keyboard keys). |
| Alphabet | Every letter with a color-coded diagram you can drag to turn, short numbered steps, and a warning about the letter it's most often confused with. You can print the chart. Two more tabs practice reading: a quiz (which letter is this?) and Read words, which spells a word at the speed you choose. |
| Learn | One letter at a time with live coaching. Go in order (easiest shapes first, or A to Y), do a 5-minute daily practice picked for you, or build your own practice set. The picture and steps fade away as you learn a letter. |
| Spell | Type a name, place, or brand, and Signly walks you through it one letter at a time. J and Z have an experimental movement check. |
| Challenge | A timed game where you spell words. Easy is 2 to 3 letter words in 90 seconds. Medium is 3 to 4 letters in 60 seconds for double points. Hard is 4 to 6 letters in 45 seconds for triple points, with no picture hints. |
| Free Sign | Sign anything. It shows the letter it thinks you made, how sure it is, and the votes behind that guess, and it types out any letter you hold steady. |
| Progress | A one-sentence summary, which letters to work on next, every letter's level (new, learning, solid, or mastered), and your accuracy by day. |
| About | The accuracy test described below, the "keep learning" switch, export and import for moving your progress to another computer, and the dataset credits. |

Every page has a Right / Left switch at the top. It flips every picture for left-handed signers, since signing with your left hand is correct ASL. Pictures show the hand the way you'll see it in your own camera, which works like a mirror. The two reading tabs show it the way it looks when someone signs to you.

The first time you open a page that uses the camera, a one-line tip says what to do. "How this works" has the full steps.

### Keyboard shortcuts

Your hands are busy signing, so most things work from the keyboard. You can turn off the letter and number keys on the About page.

| Where | Keys |
|-------|------|
| Anywhere | `1`–`6` open a screen, in the same order as the menu · `7` opens About · `Esc` goes Home |
| Alphabet | Type a letter to practice it in Learn (J and Z open Spell). In the reading quiz, type a letter to answer and press `Enter` for the next question. |
| Learn | `Enter` or `→` for the next letter (in a practice set, this skips) · `←` for the previous letter · type a letter to jump to it |
| Spell | `/` to type a new phrase · `→` to skip a letter · `←` to go back one |
| Challenge | `Enter` to start or play again · `→` to skip a word |
| Free Sign | `Space` adds a space · `Backspace` deletes · `Delete` clears |

## How it looks, and why

The design record is in `DESIGN.md`. In short: the five finger colors from the live skeleton (thumb yellow through pinky teal) are Signly's identity. They show up in the logo, in the hold meter that fills one finger at a time, and in the diagrams, and everywhere else stays quiet (dark ink, white, and a cool gray). Body text and the big letter tiles use Atkinson Hyperlegible, a font made by the Braille Institute so similar characters like I, l, and 1 are easy to tell apart, which fits an app about telling similar letters apart. Both fonts are saved in the project, so the app still works with no internet.

## How we checked the diagrams

We drew the hand diagrams with our own code instead of copying a chart. To keep them realistic, the base of the thumb is drawn as part of the palm (the fleshy pad below a real thumb), so only the part of the thumb you can actually see sticks out, and nails are drawn as pale tints instead of dark rings. `handPoses.js` describes each letter with a few numbers (how far each finger bends, where the thumb points, how the hand is turned). `handModel.js` builds a 3D hand from those numbers, and `diagram.js` draws it as a right hand the way you'd see it in the mirror video. You can drag a diagram to look at it from another side.

Then we compared every diagram with the real signers. The finger bends are all within the range real people use. Thumb positions were fitted to the real data, except for M, N, and T, where the thumb is hidden under the fingers and the camera can't see it, so we followed the ASL definition instead. Y was fitted to the average of 247 real Y signs. When we show the coach its own drawings, it recognizes 21 of the 24. The three it misses are N, S, and T, fist letters it also mixes up for real people. `tests/diagram-accuracy.test.js` checks all of this every time the tests run.

P gave us the most trouble. It's the K handshape with the wrist bent down, and we redrew it several times. The last fix came from a teammate who pointed out that from the camera's side, P's thumb is hidden behind the middle finger, while our side view showed it on top. The real signers' data agreed: the thumb tip was behind the middle finger in 68% of 250 P signs, and behind the index in 77% of Q signs. So P and Q are now drawn from the camera's view, at the angle that best matches the real signers' average hand, with the thumb at its true depth. P's caption says the index points toward the camera, because from the front it looks short. C, O, and X are drawn from the side, since that's the angle where their shape makes sense, and their diagrams say "Drawn from the side." You can always drag a diagram to look at it from another angle.

We also went through all 26 diagrams next to real signers' photos and a printed ASL chart, and fixed the ones that didn't hold together. One thing we learned from the chart: printed charts often mix viewpoints. Ours showed A and L from the watcher's side but G, H, and P from the signer's side, so flipping it to a mirror view would make G and H point the wrong way. We used the chart for the handshapes and Lifeprint for the directions. In M, N, and T the thumb used to be drawn on top of the fingers, which made them look like S. Now it's tucked underneath, and only its tip shows, as a small round nub with a nail poking out of the right gap: between ring and pinky for M, middle and ring for N, and index and middle for T. E's thumb now lies flat under the bent fingertips, B's folded thumb no longer sticks out past the hand, K's thumb sits in the V between the two raised fingers, and H's thumb holds down the ring and pinky the same way it does in U.

In November 2026 we fact-checked the written steps against Lifeprint (ASL University), Signing Savvy's list of common fingerspelling mistakes, and Wikipedia's article on the American manual alphabet. That caught an actual mistake in R. The middle finger crosses behind the index, and our diagram had it in front. It also led to clearer steps for M, N, T, G, and H, and to mirror-image J and Z for left-handed signers. The sources are listed in `js/letters.js`. A review by an ASL teacher would still be the best check.

## How accurate is it?

To test the coach fairly, we hide all of one group's signs, try to recognize them using only the other groups, and repeat that for each of the six groups.

| | Right letter |
|---|---|
| Dataset 1 (three different people) | 78.2% |
| Dataset 2 (three sets of recordings, which may share a person) | 77.3% |

About 9% of the time, the coach is confident and wrong. The hardest letters are P (46%), R (59%), and X (61%). It accepts 12% of random hand poses as a letter. When someone makes one of the 15 most common mix-ups, it names the right thing to fix 85% of the time.

That's one still photo per sign. In the app you hold each sign for half a second while the coach votes across several video frames. `docs/RESULTS.md` has every number and what it doesn't prove, and `data/ATTRIBUTION.md` credits both datasets.

## Running it on your own computer

You need Python 3 and Chrome. Macs already have Python. On Windows, install it from python.org before competition day.

1. Open a terminal in this folder.
2. Start the server with `python3 serve.py` on a Mac or Linux, or `python serve.py` on Windows. You should see `Signly is running at http://localhost:8000`.
3. Go to http://localhost:8000 in Chrome, and click Allow when it asks for the camera.
4. Press `Ctrl+C` in the terminal to stop the server.

Don't double-click `index.html`. Browsers block the camera and JavaScript modules on `file://` pages, and the app will show a warning if you try.

`python3 -m http.server 8000` also works on most computers. We use `serve.py` because it fixes a Windows problem where `.js` files get sent with the wrong type and Chrome refuses to run them.

Everything the app needs is in this folder, including the MediaPipe library (`vendor/mediapipe/`) and the hand-tracking model (`models/hand_landmarker.task`). Before competition, turn off Wi-Fi and go through every mode once to be sure. To back up your progress, use Export on the About page page.

## After changing code

Run `npm run stamp` (or `node tools/stamp-version.mjs`) after changing any `.js` or `.css` file. It writes a version tag into `index.html`, so browsers download the new files instead of mixing them with old cached copies, which once made the published app fail to start. A test fails if you forget.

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
| `diagram-accuracy.test.js` | Diagram finger bends match real signers, the coach recognizes at least 21 of the 24 diagrams, and Y's thumb angle matches real signers |
| `letters.test.js` | Every letter has short steps, the fact-checked details are there, and R crosses the right way |
| `learn-mode.test.js` | The Learn screen on a pretend page: what gets recorded, and when the hint is neutral, a fix, or correct |
| `challenge-mode.test.js` | The Challenge clock: it waits for "get ready", runs without camera pictures, and pauses when the camera is off |
| `evaluate.test.js` | The counting in the accuracy report (`tools/evaluate.mjs`) |
| `keyboard-settings.test.js` | Which key does what on each screen, not stealing keys from text boxes, and saving settings |
| `levels.test.js` | Letter levels, fading help, review dates, and the daily plan |
| `motion.test.js`, `spell-mode.test.js` | The J and Z movement check, using made-up drawings |
| `contrast.test.js`, `announce.test.js` | Text is easy to read, and screen readers aren't flooded |
| `reading.test.js` | Playing a word and checking what you read |
| `hand-tracking.test.js` | One flipped left/right guess doesn't flip the hand, and a moving hand isn't "still" |
| `features-reference-learning.test.js` | The feature vector, the real-signer data, the keep-learning safety rules, and the leave-one-person-out test |

## Which file does what

```
index.html                  The single web page; each screen is a <section>
css/style.css               All styling (large text, high contrast)
serve.py                    Small offline web server that sends the right file types
package.json                Lets you run "npm test" (no dependencies)

js/
  main.js                   Starts the app, switches screens, runs the per-frame loop
  camera.js                 Webcam, MediaPipe Hand Landmarker, and friendly camera errors
  landmarks.js              Normalization: center on the wrist, scale by palm size, mirror left hands
  classifier.js             k-nearest neighbors with a second look, plus the accuracy test
  bends.js                  Joint and finger angles
  measure.js                Everything a tutor would look at: bends, thumb, gaps, crossing, direction
  coachRules.js             Tables of advice: what matters for each letter, and the fix for each mix-up
  coaching.js               Picks the one thing to tell the user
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
  handModel.js              Turns a recipe into a 3D hand (21 points) using rotations
  diagram.js                Draws the 3D hand as an SVG picture, with finger colors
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
  modes/learnMode.js        Learn screen
  modes/spellMode.js        Spell screen
  modes/challengeMode.js    Challenge screen
  modes/freeMode.js         Free Sign screen

data/reference-hands.json   About 6,000 real signers' hands (numbers only) from two CC BY 4.0 datasets
data/ATTRIBUTION.md         Dataset credits, and what we changed
tools/                      How we built the reference data and checked the diagrams (the app doesn't need these)
tests/                      Unit tests (node --test)
docs/HOW_IT_WORKS.md        The math, explained in plain language with examples
DESIGN.md                   Design decisions: colors, fonts, spacing, and what we rejected (read before restyling)
fonts/                      Atkinson Hyperlegible and Bricolage Grotesque (SIL Open Font License), stored locally for offline use
vendor/mediapipe/           MediaPipe library files (Apache-2.0, unchanged)
models/                     Hand-tracking model
```

If you want to understand how recognition works, read `landmarks.js`, `classifier.js`, `smoothing.js`, and `coaching.js` in that order. `docs/HOW_IT_WORKS.md` walks through each one.

## Privacy

The webcam video is processed in your browser. It's never saved or sent anywhere. When the coach learns from one of your correct signs, it keeps 63 numbers (21 hand points, each with an x, y, and z), not a picture. Everything is stored in this browser's localStorage, and the "Delete learned samples and progress" button on the About page page erases it. The real-signer data is only numbers, and the app contains no photos of anyone.

We use MediaPipe 0.10.35 on purpose. It's the newest version that doesn't send usage metrics to Google; version 1.x and later do. `vendor/mediapipe/README.md` has the details.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Camera permission was denied" | Click the camera icon at the right end of Chrome's address bar, choose Allow, then press "Try the camera again." |
| "The camera is busy" | Close Zoom, Teams, FaceTime, or any other tab using the camera. |
| "No hand detected" | Hold one hand inside the video, about an arm's length away, with light on your hand rather than behind you. |
| A letter keeps coming out wrong | Check the diagram and the "Watch out" note. Face the camera, keep your whole hand in view, and use good light. P, X, R, and D are the hardest letters for the coach. |
| Blank page, or "code didn't load" | You opened the file directly. Run `python3 serve.py` and go to http://localhost:8000. |
| "Address already in use" when starting the server | Something else is using port 8000. Stop it, or run `python3 serve.py 8001` and open http://localhost:8001. |
