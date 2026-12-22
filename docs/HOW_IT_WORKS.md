# How Signly Works

This document explains the "brain" of the app in plain language, with small
examples you can check with a calculator. If a judge asks "how does it
recognize letters?", the answer is in here.

## The big picture

Every video frame (about 30 per second) goes through these steps:

```
 Webcam frame
     │
     ▼
 1. MediaPipe Hand Landmarker  ──►  21 points (x, y, z) on the hand
     │                               (camera.js)
     ▼
 2. Normalize                  ──►  21 points: wrist at 0, palm size 1, left hands mirrored
     │                               (landmarks.js)
     ▼
 2b. Describe                  ──►  86 numbers: shape, direction, bends, thumb, crossing
     │                               (features.js)
     ▼
 3. k-Nearest Neighbors        ──►  "B, 80% confident"  (compared with ~6,000 REAL signers' hands)
     │                               (classifier.js + data/reference-hands.json)
     ▼
 4. Smoothing                  ──►  "B is steady... held 0.5 s... LOCKED IN!"
     │                               (smoothing.js)
     ▼
 5. Coaching (Learn and Spell) ──►  "Move your thumb to the side." (thumb drawn red)
                                     (measure.js, coachRules.js, coaching.js)
```

We did **not** train a neural network. MediaPipe (made by Google) finds the
hand points. Everything after that is math we wrote ourselves.

**Where the "correct answers" come from:** the coach compares you with about
6,000 hands of **real people signing**, taken from two public research datasets
(see "The real-signer answer key" below). Because it doesn't use your own
recordings as the answer key, it can't learn a wrong handshape from you.

---

## Step 1: MediaPipe finds 21 hand landmarks

MediaPipe's Hand Landmarker is a pre-trained model that looks at the picture
and returns 21 points on the hand:

```
                 8   12  16  20        ← fingertips
                 |   |   |   |
                 7   11  15  19
                 |   |   |   |
         4       6   10  14  18
          \      |   |   |   |
           3     5---9---13--17        ← knuckles
            \    |          /
             2   |         /
              \  |        /
               1 |       /
                \|      /
                 0 ────               ← wrist
```

Each point has:
- **x**: how far across the picture (0 = left edge, 1 = right edge)
- **y**: how far down the picture (0 = top, 1 = bottom)
- **z**: depth (negative = closer to the camera than the wrist)

It also says whether it thinks the hand is a "Left" or "Right" hand.

---

## Step 2: Normalization (landmarks.js)

**Problem:** The raw numbers depend on *where* your hand is and *how big* it
looks, not just on what letter you're making. A "B" in the top-left corner
and a "B" in the bottom-right have totally different x and y values. We need
numbers that only describe the **shape**.

We fix this in four steps.

### 2a. Fix the stretched picture

The camera picture is 640 × 480 (wider than tall), but MediaPipe measures x
as a fraction of the **width** and y as a fraction of the **height**. So
x = 0.1 means 64 pixels, but y = 0.1 means only 48 pixels. We multiply x (and z)
by 640 ÷ 480 = 1.33 so both use the same units. Without this, a hand would
look squished sideways.

### 2b. Move the wrist to (0, 0, 0)

Subtract the wrist's position from **every** point. This slides the hand so
the wrist sits at the origin.

| | Wrist | Middle knuckle (point 9) |
|--|-------|--------------------------|
| Hand near the top-left | (0.30, 0.50) | (0.30, 0.40) |
| After subtracting the wrist | **(0, 0)** | **(0, −0.10)** |

Now the position of the hand in the picture doesn't matter.

### 2c. Scale by palm size

A hand close to the camera looks big; far away it looks small. We measure the
**palm size** (the distance from the wrist to the middle knuckle) and divide
every coordinate by it. Now every hand is exactly "1 palm" big.

Example with two hands making the same shape:

| | Middle knuckle after 2b | Palm size | After dividing |
|--|------------------------|-----------|----------------|
| Far-away hand | (0, −0.10) | 0.10 | **(0, −1)** |
| Close-up hand | (0, −0.20) | 0.20 | **(0, −1)** |

Same shape → same numbers. 🎉

### 2d. Mirror left hands

A left hand is a mirror image of a right hand. If MediaPipe says "Left", we
flip it by multiplying every x by −1. Now a left-hand "B" has the same numbers
as a right-hand "B", so **either hand works** and samples from both hands help
each other.

(Small detail: our video isn't mirrored before MediaPipe sees it, so the label
might be the *opposite* of the hand you're actually using. That doesn't matter,
because all we need is to flip the **same way every time**.)

### What we do NOT normalize: rotation

We don't rotate hands to a standard angle, on purpose. Some ASL letters have
the **same handshape** and differ only by direction:

- **H** (fingers sideways) vs **U** (fingers up)
- **P** (pointing down) vs **K** (pointing up)
- **Q** (pointing down) vs **G** (pointing sideways)

If we removed rotation, the coach couldn't tell these apart.

### The result: 63 numbers

21 points × 3 numbers (x, y, z) = **63 numbers**. Saved samples store exactly
these 63 numbers, not pictures.

---

## Step 2b: Describing the hand (features.js)

Real people hold their hands at slightly different angles. If your whole hand
is tilted 20°, all 63 numbers change, even though your handshape didn't. So
before comparing, we turn the 63 numbers into an **86-number description** (the
*feature vector*) made of five parts:

| Part | Numbers | What it captures | Why |
|------|---------|------------------|-----|
| **Shape** | 63 | Every point measured from the **palm's own point of view**: "how far across the palm, up the palm, and out of the palm" | Tilting your whole hand doesn't change these |
| **Direction** | 6 | Which way the fingers point and the palm faces | H vs U, P vs K, and G vs Q have the same shape but point different ways |
| **Bends** | 5 | How curled each finger is (from bends.js), ÷ 100 | Easy-to-compare summary of each finger |
| **Thumb** | 10 | Distance from the thumb tip to other finger joints | A, S, T, M, N, E differ mostly by where the thumb is |
| **Crossing** | 2 | Is the index tip on the "wrong side" of the middle tip? | R (crossed) vs U (side by side) |

**"From the palm's point of view"** uses the dot product: we build three
directions attached to the palm (*across* = pinky knuckle → index knuckle,
*up* = toward the fingers, *facing* = straight out of the palm, found with the
**cross product**), and for each point we ask "how far along each direction?"
That's `dot(point, direction)`, the same math as projecting onto an axis.

**How we chose this design:** we tested each idea by hiding one group of signers at
a time (see the fair accuracy test below). Plain coordinates: 69%. Palm
point of view + direction: 74%. Adding bends, thumb distances, and crossing: **77%**.

---

## Step 3: k-Nearest Neighbors (classifier.js)

(The examples below use 2 numbers to keep the math small. The real coach does
exactly the same thing with the 86-number feature vectors.)

**Idea:** *You probably are the same letter as the recorded samples you look the most like.*

### Distance: how different are two hands?

We use the **Euclidean distance**, the same distance formula from geometry
class, just with more numbers:

- In 2D: distance = √( (x₁−x₂)² + (y₁−y₂)² )
- With 63 numbers: distance = √( (a₁−b₁)² + (a₂−b₂)² + … + (a₆₃−b₆₃)² )

Distance 0 = identical shapes. Bigger = more different.

### Worked example (2 numbers instead of 63, so you can draw it)

Recorded samples:

| Sample | Letter | Features |
|--------|--------|----------|
| 1 | A | (1, 1) |
| 2 | A | (1, 2) |
| 3 | B | (5, 5) |
| 4 | B | (6, 5) |
| 5 | B | (5, 6) |

Live hand: **(2, 2)**. Distances:

| Sample | Calculation | Distance |
|--------|-------------|----------|
| 1 (A) | √((2−1)² + (2−1)²) = √2 | **1.41** |
| 2 (A) | √((2−1)² + (2−2)²) = √1 | **1.00** |
| 3 (B) | √((2−5)² + (2−5)²) = √18 | 4.24 |
| 4 (B) | √((2−6)² + (2−5)²) = √25 | 5.00 |
| 5 (B) | √((2−5)² + (2−6)²) = √25 | 5.00 |

With **k = 3**, the three closest are sample 2 (A), sample 1 (A), and sample 3 (B).
Each neighbor's vote is **1 ÷ distance²**, so close hands count for much more:

| Neighbor | Vote |
|---|---|
| sample 2 (A) | 1 ÷ 1.00 = 1.00 |
| sample 1 (A) | 1 ÷ 2 = 0.50 |
| sample 3 (B) | 1 ÷ 18 = 0.06 |

A gets 1.50 of the 1.56 total. **Answer: A**, confidence = 1.50 ÷ 1.56 = **96%**.

### The second look

M and N differ only in the ring finger, so in the distance formula almost all of the
86 numbers are noise. So after the vote, we take the **top two letters** and compare the
hand again with just those two. This time each number is multiplied by its **importance**:

```
importance = (gap between the two letters' averages) ÷ (how much real signers vary)
```

**Example, R against U:** the crossing number is about -0.01 for R and 0.15 for U, and signers
do it about the same way, so it counts a lot. How curled the pinky is doesn't differ
between R and U, so it counts for almost nothing. The second look also uses the coach's own
measurements from `measure.js` (thumb position, gaps between fingers, and so on).

The final confidence is the average of the two looks.

### Is it a letter at all?

k-NN always finds a *nearest* letter, even for a hand scratching your nose. So for each
letter we work out how far a real signer's hand **usually** is from the nearest hand of a
different group. If your hand is more than **twice** that far away, the coach says "I
don't see a letter I know yet."

We tested this with 1,000 random hand poses. Before, 76% were accepted as some letter. Now 12% are.

### Our settings

- **k = 9** neighbors vote.
- A guess is **accepted** only if it has at least **half** the vote and passes the distance check.

You can **watch k-NN work** in Free Sign mode: the "Nearest-neighbor votes" row shows
each letter's share of the vote.

### Why k-NN?

- **No training step.** Record a new sample and it's used instantly.
- **Explainable.** "It found the 9 most similar real signers' hands and they voted."
- **Fast enough.** About 6,000 distances per frame takes about 1 ms on our laptop. Two tricks help: we stop
  adding up a distance once it's already too big to matter, and we keep a short list of
  the best 9 instead of sorting all 6,000.

**Weakness:** letters that look almost the same (M/N, A/S/T/E) have samples
that sit close together, so they get confused more. The accuracy test shows
which ones.

---

## Step 4: Smoothing (smoothing.js)

**Problem:** hands wobble. Frame by frame, the raw guesses might be:

```
B B B D B B B S B B B B ...
```

We don't want the letter flickering, and we don't want a "D" to count just
because one frame looked like D.

### Trick 1: Majority vote over the last third of a second

Keep the guesses from the last 330 milliseconds (about 10 frames on a fast laptop). The
most common guess wins, **but only if it has at least 60% of the votes**. That's
the **stable letter**.

| Recent guesses | Most common | Votes | Stable letter |
|-----------------|-------------|-------|---------------|
| B B B D B B B S B B | B | 8/10 | **B** |
| B D S D B ? D B S ? | D or B | 3/10 | **none** (too mixed) |
| (no hand) × 7, A × 3 | no hand | 7/10 | **none** |

We use time instead of a number of frames because a slow laptop sends fewer frames.
"The last 10 frames" could be a whole second there, and everything would feel slow.

Guesses that aren't accepted are counted as "not sure", so they can't win the vote.

### Trick 2: Hold for 0.5 seconds to lock in

When a stable letter appears, a timer starts. If it stays the same letter for
**0.5 seconds**, it **locks in** (counts as your answer). If the stable letter
changes, the timer restarts.

The lock happens **once per hold**: holding "B" for 3 seconds is still one "B".
To sign B again, change your hand and come back.

**Double letters** (like the "OO" in BOOK): after a correct letter, if the
*next* letter is the same, the game clears the vote history so you can just
keep holding O and it locks in again.

**Fair misses:** a wrong letter is only saved as a miss if the hand is **still** and the
coach is at least 75% sure. Otherwise the mistake might be the coach's. After a miss, the
"I think I got it right" button erases it. The coach never *learns* from that button,
because an opinion isn't proof.

**Left or right hand?** MediaPipe guesses again for every picture and sometimes flips for a
moment, which mirrors the whole hand. `HandednessTracker` starts from your Right / Left
setting and changes its mind only when the pictures keep disagreeing.

**Get-ready pause:** when you pick a new letter in Learn mode or start the
Spell game, nothing can lock for 1.5 seconds. Otherwise the shape you were
*already* holding would instantly count as a wrong answer.

---

## Step 5: Coaching (measure.js, coachRules.js, coaching.js)

**Goal:** tell the learner what's wrong, most important first, like a tutor would.

k-NN can say "that's an S, not an A," but it can't say *why*. So the coach takes
separate measurements that a person would understand.

| File | Its job |
|---|---|
| `bends.js` | Measures how bent a joint is |
| `measure.js` | Measures everything a tutor would look at (bends, thumb, gaps, crossing, direction) |
| `coachRules.js` | Tables of advice: what matters for each letter, and the fix for each mix-up |
| `coaching.js` | Decides what advice to give |
| `liveCoach.js` | Keeps the advice steady on screen |

### Measuring how bent a joint is

Take three points in a row along a finger: the joint before, the joint itself,
and the joint after. Make two arrows:

- arrow **u** = along the bone coming INTO the joint
- arrow **v** = along the bone going OUT of the joint

If the finger is straight, both arrows point the same way: **0°**.
If the finger bends into an L shape: **90°**.

The angle between two arrows comes from the **dot product** formula:

```
cos(angle) = (u · v) / (|u| × |v|)
where u · v = uₓvₓ + u_yv_y + u_zv_z  and |u| = length of u
```

**Example:** u = (1, 0, 0) and v = (0, 1, 0) (an L shape)
- u · v = 1·0 + 0·1 + 0·0 = 0
- |u| = 1, |v| = 1
- cos(angle) = 0 / 1 = 0 → angle = arccos(0) = **90°** ✓

### Bend of a whole finger

Each finger has 3 joints. We add up their bends:

| Finger | Roughly straight | Fully curled |
|--------|-----------------|--------------|
| index, middle, ring, pinky | ~0–30° | ~180–290° |

(The thumb is built differently, so its numbers are different, but bigger
still means more bent.)

### The other measurements

Everything is measured from the palm's own point of view, in palms (wrist to
middle knuckle = 1), so tilting your hand or moving closer doesn't change it.

| Measurement | Example of what it tells us |
|---|---|
| Thumb: across, up, front | A has the thumb at the side. S has it across the front. |
| Thumb to each fingertip | O touches. C leaves a gap. |
| Gap between neighboring fingers (degrees) | V is spread. U is together. |
| Crossing | In R, the index and middle tips trade sides. |
| Which way the fingers point and the palm faces | H points sideways. U points up. |

### What's normal? Ranges from the real signers

People's hands differ, so one fixed limit (we used to use 30° for everything)
isn't fair. Instead, `buildLetterRanges` measures all the real signers' hands and
remembers the range for each letter: the 10th percentile, the middle, and the 90th
percentile. For an A, the thumb tip is between 0.11 and 0.43 palms to the side.

**How far off is it?** We divide by the range's width:

```
your thumb is at -0.21, the range is 0.11 to 0.43
distance past the edge = 0.11 - (-0.21) = 0.32
width of the range     = 0.43 - 0.11    = 0.32
severity               = 0.32 / 0.32    = 1.0
```

A severity of 1 means "off by as much as real signers differ from each other." We
stay quiet below 1. This is fair because letters where real signers vary a lot
automatically get wider limits.

### Choosing the most important fix

`findCorrection` goes through these in order and stops at the first answer:

1. **Can I see the hand?** If part of it is outside the picture, or it's too far
   away, say that. Blaming a finger would be a guess.
2. **Is the palm edge-on** in a letter that should face the camera? Then the
   fingers hide each other, so fix that before anything else. (One exception: if you make
   a sideways H where a U belongs, "point up" is the better advice.)
3. **Is the hand open where a fist belongs?** If three or more fingers are nearly straight,
   say "Curl all four fingers down." "Move your thumb to the side of your fist"
   makes no sense until there is a fist.
4. **Do I know this mix-up?** If you want an A and k-NN sees an S, `PAIR_FIXES`
   says exactly what to do: "Move your thumb from the front of your fist to the
   side." First we check that your thumb really is closer to a typical S than to a
   typical A. If your thumb is already right, we don't blame it.
5. **What's furthest out of range?** `LETTER_CHECKS` lists what matters for each
   letter, most important first. The first check counts 1.5 times as much as a
   last one would.
6. **Still nothing, but it's clearly another letter?** Real signers vary a lot on some letters, so even an open
   hand can be "in range" for an L. If k-NN gives the wrong letter at least 75% of the vote, we compare your hand with
   a typical hand of both letters and name the biggest difference.
7. **Nothing at all?** Then say so: "I can't tell your M from an N yet."

In M, N, and T the thumb is hidden, so MediaPipe is guessing where it is. For
those, the coach says "I can't see a tucked thumb well, so check yours" and
nothing turns red.

### More than one mistake

`findCorrections` starts with the most important fix, then adds every other finger that's
clearly off. They all turn red together. Its rules:

- **One instruction per finger.** If your index finger is curled, your thumb can't touch its tip either,
  but straightening the finger often fixes both.
- **Some fixes come alone:** a hand out of the picture, an open hand where a fist belongs, or a hand
  pointing the wrong way. The camera sees the fingers badly then, so naming more would be guessing.
- **Same problem, same sentence:** "Straighten your index and ring fingers."
- **At most three sentences**, and a finger is only red if a sentence mentions it.

**When the range is too wide to help.** Real signers' pinkies in a V bend anywhere from 48° to 158°. A pinky
sticking straight up (0°) is only 0.43 widths outside that, so the coach used to say nothing. Now it also asks:
do real signers *ever* do that? Only 7% hold it straight, so it's wrong. The limit is 1 in 8. The thumb gets the same
kind of check: out to the side, or in across the palm?

**How we chose, and what it costs.** We took real signers' correct hands and swapped in two wrong fingers, so we
knew the right answer:

| Limit | Both wrong fingers red | An innocent finger red | Blames a correct sign that k-NN misread |
|---|---|---|---|
| 1 in 10 | 74% | 11% | 72% |
| **1 in 8 (ours)** | **78%** | **12%** | **73%** |
| 0.15 (about 1 in 7) | 80% | 12% | 73% |

Showing only the top fix, it could never mark both. We stopped at 1 in 8 because a looser limit helps less and less.

To stop the advice from jumping around, each fix needs votes from the **last 0.4 seconds**: half the pictures to
appear, and a quarter to stay. The gap between those keeps a borderline finger from flickering.

### Choosing the pair fixes

For each mix-up, we compared the real signers' hands for both letters and looked for
the measurement that separates them best. For A and S it's how far the thumb is to the
side: the middle A is at +0.26 and the middle S is at -0.24. For R and U it's
crossing, not bends. That's why the old bend-only hint could never fix an R.

### Does the advice work?

`node tools/evaluate-coaching.mjs` checks it. A real signer's correct S is what a
wrong A looks like, so we show the coach real hands of the wrong letter and see which
part it blames. The signer being tested is always left out of the ranges.

| | Old hint (bends only) | New coach |
|---|---|---|
| Blames the right part, average of the 15 most common mix-ups | 36% | **86%** |
| R made as a U | 0% | 90% |
| A made as a T | 8% | 84% |
| Blames something when a real signer was right but k-NN misread the sign | 85% | 73% |
| Has nothing to say about a wrong letter (all 552 combinations) | not measured | 3.9% |
| Two wrong fingers: marks both | not measured | 78% |

**Limits, honestly:** We chose which measurement goes with each pair by looking at this same
data, so the 86% is a little generous. The hands with two mistakes are put together by a program, not signed by a person. These are correct signs of other letters, not
real beginner mistakes. And the last row is still high: when k-NN misreads a good sign,
the coach often blames something. Testing with real beginners comes next.

---

## The real-signer answer key (data/reference-hands.json)

We used two public datasets of photos of people fingerspelling (both CC BY 4.0;
credits in `data/ATTRIBUTION.md`). We ran the same MediaPipe the app uses on
about 9,000 of the photos, kept the 21 hand points of each hand it found,
normalized them exactly like the app does, and kept at most 50 per letter per
person so nobody dominates. Result: **6,036 hands, about 250 per letter, from at
least 4 different people**. The answer key stores only numbers. `tools/README.md`
shows every step.

## The fair accuracy test: "leave one group out" (classifier.js → evaluateUnseenPeople)

How well does the coach work for a **new person**? We can't just test on
random samples, because a person's own samples look almost identical to each
other, which would be like peeking at the answer key. Instead:

1. Pick one group. Hide **all** of its hands.
2. Recognize each hidden hand using **only the other groups'** hands.
3. Repeat for every group, and average the scores.

`docs/RESULTS.md` has the numbers. The report in the app shows each group, each letter, and
a **confusion matrix**: rows = the real letter, columns = the guess. Green (diagonal) is
correct; red is a mix-up.

**Be careful how you say it.** Dataset 1's three groups are three different people, so its
score really is about new people. Dataset 2's three groups are sets of recordings
that may share a person, so it might be a bit too high.

**Did we fool ourselves?** If you try many settings and report the best score, the test
helped you choose, so the score is too good. `tools/tune.mjs` checks this with **nested
validation**: it chooses the settings without one group, and only then tests on it.

The biggest way to improve would be more signers in the answer key.

## Levels, fading help, and reviews (levels.js)

Copying a picture isn't the same as knowing a letter. So each letter has a level:

| Level | What it takes |
|---|---|
| New | You haven't tried it |
| Learning | You've tried it |
| Solid | 3 correct signs **without the picture** |
| Mastered | Still correct on a **later day** |

**Three stages.** Learn shows these levels as three stages:

1. **Copy it:** 2 correct signs with the picture.
2. **Remember it:** 3 correct signs without the picture. Now it's solid.
3. **Keep it:** right again on a later day. Now it's mastered.

The first two stages take 2 + 3 = 5 signs, and a hand has 5 fingers. So every hand starts out white, and each correct
sign colors in one finger (`learnedFingers`). Learn stays on a letter until its hand is full, then moves on. While
your hand relaxes between two signs, wrong shapes don't count as misses for 1.5 seconds.

**Help fades.** After 2 correct signs with the picture, the picture goes away and the steps stay. Once
the letter is solid, the steps go away too. A miss brings the picture back, and two misses in a row
send the letter back to Learning.

**Reviews spread out.** A solid letter comes back after 1 day. If you still know it, the next review is
3 days later, then 7, 14, and 30. This is called *spaced repetition*. Practicing early doesn't
move the date, because remembering something after 5 minutes doesn't prove you'll know it next week.

**Example.** You sign L correctly 3 times without the picture on March 1, so it's solid and due March 2.
On March 2 you get it right: mastered, and due March 5.

**Daily practice** (`planDaily`) picks up to 5 letters that are due, up to 2 weak ones (under 80%), and one new
one. It stops after 5 minutes.

Nothing extra is saved. `studyLetter` replays your saved attempts from oldest to newest and works
out the level each time, so there's never a second copy that disagrees.

**The order.** New letters come in `LEARNING_ORDER` (letters.js): shapes that look nothing alike first
(B, L, Y, W), look-alikes later and side by side (A, S, E, T), and P and Q, the hardest to read, last.

## J and Z (motion.js), experimental

k-NN sees one picture at a time, so it can't check a letter you draw. For J and Z we follow
one fingertip instead:

1. **Record.** Wait for the starting handshape, held still. Then save where the fingertip is in
   every picture until it stops.
2. **Resample.** Turn the path into 32 points an equal distance apart. Now a slow J and a
   fast J look the same.
3. **Scale.** Move the center to (0, 0) and make the longest side 1. Now a big J and a small J look the same.
4. **Compare.** Average the distance between each point and the matching point on the right path. At most
   0.19 is accepted. We also try tilting it up to 20 degrees each way.

This idea is the *$1 Unistroke Recognizer* (Wobbrock, Wilson, and Li, 2007). The code is ours.

**Honest limits:** we have no recordings of real people signing J or Z. `tests/motion.test.js` draws 300
shaky versions of each shape by computer: at least 95% of the J's and Z's pass, and at most 5% of any other
shape does. That says nothing about real hands. So the app says it's experimental, never saves the result, and
always lets you press Skip.

## Keep learning, safely (learning.js)

The coach can get used to **your** hand, lighting, and camera. But a coach that
learns from its student could learn the student's mistakes, so it only saves a
sign when **all three** are true:

1. You were asked for a letter (in Learn or Spell-a-Word),
2. the coach locked in that same letter, and
3. the **real signers alone** (nothing previously learned from you) agree
   strongly: at least **80%** of the vote.

Rule 3 is the safety lock. A sign can only be learned if it already looks like
the real signers' version, so learning just makes the coach recognize your
*correct* signing more reliably. Learned samples are capped at 30 per letter
(the real signers always outnumber them), are never used for
the coaching ranges, and can be erased with one button. You can switch learning off
on the About page.

## Progress tracking (progress.js)

Every time a letter locks in during **Learn** or **Spell-a-Word**, we save an
*attempt*: `{ letter, correct, mode, time }`. The Progress page groups these:

- **By letter:** correct ÷ total for each letter
- **By day:** correct ÷ total for each calendar day (to show improvement over time)
- **Recent days per letter:** accuracy on each of that letter's last 5 practice days

Up to 5,000 attempts are kept (the oldest are dropped first).

---

## How the handshape diagrams are drawn (handPoses.js → handModel.js → Blender → hand3d.js → diagram.js)

The Alphabet, Record, Learn, and Spell screens show a picture of each
handshape. We didn't copy these from an ASL chart (that could break
copyright). Instead, we built **our own 3D hand in Blender**, and it bends into all 26 letters.

### 1. A recipe for each letter (handPoses.js)

Each letter is described with a few numbers. For example, **V**:

```js
V: {
  view: [['y', 15]],                       // turn the hand 15° so you can see the thumb side
  fingers: {
    index:  { spread: -13, flex: [0, 0, 0] },    // straight, tilted 13° toward the thumb
    middle: { spread: 10,  flex: [0, 0, 0] },    // straight, tilted 10° toward the pinky
    ring:   { spread: 3,   flex: [88, 100, 65] },// curled into the palm
    pinky:  { spread: 6,   flex: [88, 100, 65] },
  },
  thumb: { ... },                          // holding down the ring and pinky
}
```

`flex` is the bend at each of the finger's 3 joints in degrees, the same
idea as the finger-bend angles the hints use.

### 2. Where the joints go (handModel.js)

- **Fingers:** start at the knuckle and walk along each bone. Each joint's
  bend **adds** to the ones before it, just like a real finger: if the knuckle
  bends 90°, everything after it already points 90° away. The direction of a
  bone bent by a total angle θ is `up × cos(θ) + palm-side × sin(θ)`, which is
  the unit circle from trig class.
- **Thumb reaching a fingertip (F, O, D):** this is *two-bone inverse
  kinematics*. We know where the thumb's knuckle is and where its tip must go.
  The two thumb bones and the line between those points make a triangle, so the
  **law of cosines** (c² = a² + b² − 2ab·cos C) tells us the angle at the knuckle,
  and therefore where the middle joint goes.
- **Turning the hand (G, H, P, Q, C, O, X):** we rotate every point with the
  standard rotation formulas, for example around the y axis:
  `x' = x·cos θ + z·sin θ`, `z' = −x·sin θ + z·cos θ`.

The result is 21 points in the **same order MediaPipe uses**, so the same
"which finger is which" code works for both.

### 3. The hand itself (tools/blender/)

`npm run hands` makes the hand with Blender, a free 3D program. It only runs when we change a hand. The app
never needs Blender, because it loads the finished shapes.

`build_hand.py` does this:

1. **Pieces.** The hand is made of solid pieces, like a wooden puppet: one per finger bone, the palm, and a sleeve. Each
   one is made the same way: put a few balls in place, then wrap them tightly, like shrink-wrap (a **convex hull**). Two balls make
   a finger bone. Six make the palm. The base of the thumb uses a big ball inside the palm, so it's wide and soft-looking. (As a plain
   tube, it looked like an extra finger joint.) The thumb itself is thicker than the fingers and narrows toward the tip, like in our photos of real signers. Each fingertip also gets a small round nail.
2. **Skeleton.** 17 bones go inside: three per finger, the hand, and the forearm.
3. **Attach.** Each piece follows exactly one bone, so nothing ever stretches or bends out of shape.
4. **Pose.** The bones move to where `handModel.js` says, once per letter. Open `signly-hand.blend` in Blender and move along
   the timeline: frame 1 is A, frame 2 is B, and so on.

Then `export_hands.py` saves the 26 finished shapes.

### 4. Drawing it (hand3d.js)

Each hand is about 8,700 points joined into triangles. The graphics card draws it like a cartoon, in two steps, using small
programs written in its own language (GLSL).

**Step 1: paint.** Color the hand, on a hidden picture twice as big as the real one:

- The **vertex shader** runs for each point. It turns the point and finds its place in the picture.
- The **fragment shader** runs for each pixel. It fills in the piece's color, a little grayer if it's farther away. It also
  writes down which piece the pixel shows.

**Step 2: ink.** For every pixel, look at the notes for the pixels around it. If any show a different piece, this is an edge, so make
it dark. Then the picture is shrunk to half its size, which makes the lines smooth.

**Why solid pieces?** We tried two versions with one stretchy skin first. The realistic one looked creepy. The cartoon one still
did, a little, and small lines popped in and out as you turned it, because the program had to guess where a smooth surface
needed a line. With solid pieces there's nothing to guess: a line goes wherever two pieces meet.

One hidden canvas draws every hand, because browsers only allow about 16 graphics canvases and the Alphabet page has 26 hands.
diagram.js puts the picture in an SVG and draws any arrows on top.

**Why Blender?** Our first drawings were flat shapes stacked like paper, and each recipe said whether the thumb went on
top. When you turned the hand, the stacking changed and the picture zoomed in and out. It also hid mistakes: in S and I the thumb
wasn't across the fist, in M, N, and T it went *through* the fingers, and in E the fingertips floated above it. Now each letter is
one solid shape. Turning it only changes where you look from, and the picture stays the same size (`computeFrame` in diagram.js).
`tests/hand3d.test.js` checks that the Blender hands match the recipes, that no thumb goes through a finger, that each thumb touches the
finger it should, and that the hand stays in the picture however you turn it.

**The backup drawing (diagram.js).** A browser that can't draw 3D still gets the flat drawing. It
sorts the shapes from farthest to closest and draws them in that order (the **painter's algorithm**).

### Choices we made for every picture

- **Choosing the angle:** most letters are drawn straight on, the way you see
  your hand in the mirror video. C, O, and X are drawn from the side, because
  from the front their important part (the curve, the hole, or the hook) is
  hidden behind the rest of the hand. Those diagrams say "Drawn from the side."
- **P and Q from the camera's view:** we tried thousands of camera angles for
  the P and Q models and kept the one whose flat picture best matched the real
  signers' average hand. At that angle the thumb is behind the middle finger
  (P) or the index (Q), just like in the real data (68% and 77% of signs), so
  the thumb is drawn at its true depth instead of being forced on top.
- **Tucked thumbs (M, N, T):** the thumb is really under the fingers, and its tip pokes out through a gap: between ring
  and pinky for M, middle and ring for N, and index and middle for T. The fingers beside the gap lean apart a little
  (`lean` in the recipe), like when a real thumb pushes between them.
- **P's and Q's wrists are bent** (`arm` in the recipe), because that's how you point those handshapes at the floor.
- **The base of the thumb is part of the palm.** In a real hand, the first thumb bone is inside the palm, so it has
  the palm's color. Only the last two bones are yellow.
- Colors match the live skeleton (thumb yellow, index green, middle blue,
  ring purple, pinky teal), and the finger a hint is about turns **red**.
- **Finger color key:** the diagrams themselves have no labels; a small key
  (thumb yellow, index green, middle blue, ring purple, pinky teal, red = fix)
  sits under the Learn and Spell diagrams and at the top of the Alphabet page.
  It's filled in from the same colors the diagrams use, so it always matches.
- **Drag to turn:** in Learn, Spell, and on the Alphabet cards you can drag the
  diagram to look at the hand from other sides.
- **Thumbs that bend like real thumbs:** the thumb's base direction is chosen
  so its two joints bend the way a real thumb can: the knuckle less than about
  60° (and never more than about 30° backward), the top joint less than 90°.
  A test (`tests/handModel.test.js`) measures every letter. It caught B (a fold
  of 123°), N (bending backward), and I, J, X (a 95° kink at the knuckle).
  Fixing I and X also let their thumb tips finally reach the spot fitted to
  real signers. Dragging adds two extra rotations (left-right and
  up-down) after the recipe's own view; double-click resets.

### 5. Checking the diagrams against real signers (tools/fit-diagrams.mjs)

A drawing can look nice and still be wrong, so we compared every diagram with
the average of the real signers:

- **Finger bends:** the first version drew fists much tighter than real people
  make them (253° vs. about 205°) and over-bent the thumb. We loosened them.
- **Thumb position:** we first moved each thumb to the average of the real signers. But where the thumb crosses other
  fingers, MediaPipe has to guess its depth. So for most letters, a program now searches for a spot where the thumb touches what the ASL
  definition says, goes through nothing, and bends like a real one.
- **Direction:** the real data showed X is turned the same way as C. **P** is
  the K handshape with the wrist bent down: the **middle finger points to the
  floor**, the **index points toward the camera** (a right-handed signer points
  it forward and slightly to their own left; Lifeprint: "10 o'clock"), and the
  thumb is hidden behind the middle finger. **Y** was refitted to the average of
  247 real Y signs: the thumb angles **up and out** (about 130°, not flat), the
  three middle fingers fold loosely (about 170° of bend, like real signers),
  and the hand tilts slightly toward the pinky. A test checks the thumb angle
  stays within 10° of the real signers.
- **Fists:** ours used to be loose, to match how MediaPipe measures real fists. But from the side you could see
  through them. Now the fingertips reach the palm, and the bends are still within 70° of the real average.
- **Photos:** we compared every letter with photos of two real signers. That showed M, N, and T were wrong: the thumb ran up
  the front of the hand, but it should go under the fingers, with only its tip coming up in the gap.
- **Other angles:** we looked at every letter from seven directions. That's how we found the hollow fists, that R's crossed fingers cut
  into each other, and that W's pinky stuck out.
- **Final check:** the coach (trained on real signers) recognizes **all 24 drawings** as the right letter. It was 21 before these fixes.
  T is the weakest, with 46% of the vote.
- **J and Z** get a diagram of their starting handshape plus a **bold arrow**
  (an SVG "path") showing the movement: a dot marks where the fingertip starts,
  a white edge keeps the arrow visible on top of the hand, and the J hook is a
  smooth curve (a "cubic Bézier"). Checking them is explained in "J and Z" below.

`tests/diagram-accuracy.test.js` re-checks this every time the tests run, so a
change that makes a diagram drift away from real signing will fail.
**Still recommended:** have an ASL teacher look at the diagrams too.

---

## Practice sets (drill.js)

Going through the alphabet in order is good for a first pass, but learners
mostly need **more repetitions of the letters they get wrong**. A practice set:

1. You choose letters (or a quick pick like "M · N" or "my weakest letters",
   which comes from `lettersToPractice` in progress.js) and how many times each.
2. `buildDrillQueue` makes the list. "Mix up the order" shuffles the letters
   **one round at a time** (every letter once per round), and if a round would
   start with the letter the last round ended on, it swaps the first two. So you
   never sign the same letter twice in a row, which forces you to really switch
   handshapes (that's what builds memory, not holding one shape).
3. A letter only moves on after a **correct** sign; wrong signs count as extra tries.
4. At the end, `summarizeDrill` shows tries per letter, and "Practice just the
   tricky ones" starts a new set with only the letters that took extra tries.

## Reading (quiz.js, reading.js)

Fingerspelling has two halves: **signing** and **reading**.

**The quiz** shows one hand and four letters. `makeQuestion` picks up to 2 wrong choices from the
answer's look-alike group (for example N for M), then fills the rest randomly, so the quiz
practices exactly the differences people confuse.

**Read words** spells a whole word, one letter at a time, at the speed you choose. Each letter
is followed by a short blank, so the two O's in BOOK look like two letters.

Both show the hand the way it looks when a right-handed person signs **to you**. The Learn pictures
show your own hand in the mirror, so they're flipped the other way.
