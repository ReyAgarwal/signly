# Results (December 21, 2026)

Where Signly is now, compared with [the baseline](BASELINE.md). Every number comes from a script
in this folder, so anyone can check it.

| What | How to rerun it |
|---|---|
| Accuracy, false accepts and rejects, random poses | `npm run evaluate` |
| Whether our settings flatter the score | `node tools/tune.mjs` |
| Whether the advice is right | `node tools/evaluate-coaching.mjs` |
| Speed | `python3 serve.py`, then http://localhost:8000/tools/benchmark.html |

## Before and after

| | Baseline | Now |
|---|---|---|
| Right letter, average of the 6 groups | 76.6% | **77.7%** |
| Right letter, dataset 1 (three different people) | 77.0% | 78.2% |
| Right letter, dataset 2 (three sets of recordings) | 76.2% | 77.3% |
| Right letter when all of dataset 1 is hidden | 62.9% | 65.1% |
| Right letter when all of dataset 2 is hidden | 63.5% | 65.0% |
| Confident but wrong (all hands) | 14.9% | **9.4%** |
| Correct signs not accepted (all hands) | 26.2% | 28.0% |
| Random hand poses accepted as a letter | 75.9% | **11.9%** |
| Names the right thing to fix, 15 most common mix-ups | 36% | **86%** |
| Two wrong fingers: marks both in red | not measured | **78%** |
| Time for the k-NN step per picture | 2.8 ms | 1.0 ms |

## What changed

1. **Closer neighbors get bigger votes**, and 9 vote instead of 5.
2. **A second look** compares only the top two letters, using the numbers that tell them apart.
3. **A distance limit** rejects shapes that aren't like any letter.
4. **The coach** compares your hand with both letters when it's sure you made a different one, and checks the thumb, spacing, crossing, and direction, not only finger bends. If several fingers are off, it marks them all.

## Honest limits

- **The accuracy gain is small.** With nested validation (the settings are chosen without the group
  being tested), the average is **77.2%**, not 77.7%. The big improvement is that the coach is
  confidently wrong much less often.
- **We paid for that.** 28.0% of correct signs aren't accepted from one photo, up from 26.2%. In the
  app you can keep holding the sign, and a sign that isn't accepted isn't saved as a miss.
- **Letters it was never shown still fool it.** When we remove a letter completely, its hands are
  accepted as some other letter 61% of the time. Most letters have a look-alike, so this is hard.
- **P is still bad (46%).** From the front, P, Q, and X look alike to MediaPipe.
- **We tried something stronger and didn't use it.** A learned combination of the numbers (linear
  discriminant analysis) reached about 79% in an experiment. It needs matrix math we couldn't
  explain well, so we kept the simpler idea.
- **The coaching score isn't from beginners.** It uses real signers' correct hands for the letter that
  gets mixed up. We also picked which measurement goes with each pair using this same data.
- **When a correct sign is misread, the coach still blames something 73% of the time** (the old hint: 85%). It was 68%
  before the coach could mark several fingers. Catching more real mistakes also means a few more wrong ones.
- **With two wrong fingers, it also marks an innocent one 12% of the time.** Those test hands are put together by a program
  from real signers' fingers. They aren't real beginners.
- **A mistake we caught:** we first got that down to 63% by making the coach pickier. But we had only checked the 15 most
  common mix-ups. Across all 552 wrong-letter combinations, it had gone silent on 18% of the hands, even an open hand when you
  wanted an L. Now it compares the two letters when it's sure you made a different one, and it's silent on 3.9%.
- **Only dataset 1 is known to be different people.** Dataset 2's recordings may share a person.
- **Each hand is one still photo.** None of this proves how well it works live. That needs real testers.

## Letter by letter

From `npm run evaluate`. *False reject* = a correct sign that isn't accepted. *False accept* = other
letters' hands accepted as this one.

| Letter | Hands | Right | False reject | False accept |
|---|---|---|---|---|
| A | 265 | 84.5% | 20.8% | 0.4% |
| B | 268 | 90.7% | 18.3% | 0.2% |
| C | 259 | 88.4% | 14.3% | 0.4% |
| D | 246 | 67.5% | 35.8% | 0.9% |
| E | 253 | 83.8% | 18.2% | 0.4% |
| F | 265 | 94.3% | 17.7% | 0.1% |
| G | 243 | 89.3% | 12.3% | 0.3% |
| H | 253 | 81.0% | 20.6% | 0.3% |
| I | 252 | 72.6% | 30.2% | 0.1% |
| K | 254 | 85.4% | 25.6% | 0.1% |
| L | 244 | 80.7% | 26.6% | 0.1% |
| M | 252 | 80.2% | 27.0% | 0.4% |
| N | 240 | 72.5% | 31.3% | 0.4% |
| O | 245 | 86.1% | 18.0% | 0.5% |
| P | 250 | 45.6% | 62.8% | 1.0% |
| Q | 257 | 72.8% | 33.9% | 0.7% |
| R | 251 | 58.6% | 48.6% | 0.4% |
| S | 255 | 77.6% | 24.3% | 0.4% |
| T | 241 | 74.3% | 27.0% | 0.6% |
| U | 251 | 77.7% | 29.1% | 0.9% |
| V | 243 | 71.6% | 32.9% | 0.1% |
| W | 248 | 81.9% | 27.0% | 0.1% |
| X | 254 | 61.0% | 41.7% | 1.0% |
| Y | 247 | 78.1% | 30.4% | 0.1% |
