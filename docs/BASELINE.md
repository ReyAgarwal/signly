# Baseline (December 21, 2026)

How Signly did before the improvement work started, measured on commit
`1098d19`. Later changes get compared with this page. Every number comes from a
script in this folder, so anyone can check it.

| What | How to rerun it |
|---|---|
| Tests | `npm test` |
| Accuracy | `npm run evaluate` |
| Download size | `node tools/measure-download.mjs` |
| Speed | Run `python3 serve.py`, then open http://localhost:8000/tools/benchmark.html |

## The short version

| | Baseline |
|---|---|
| Tests | 116 of 116 pass (121 with the 5 new ones for the accuracy script) |
| Accuracy, average of the 6 groups | **76.6%** |
| Accuracy, dataset 1 (three people) | 77.0% |
| Accuracy, dataset 2 (three sets of recordings) | 76.2% |
| Accuracy when a whole dataset is hidden | **62.9%** (dataset 1), **63.5%** (dataset 2) |
| Wrong letter given with confidence | 14.9% of hands |
| Time per camera picture | 14.1 ms, out of the 33 ms available |
| First-visit download | 10.0 MB |

## Accuracy

```
ACCURACY BY GROUP (every hand, leave one group out)

group            hands    right   sure+right   sure+wrong  not sure
ds1-person1       1200    87.2%        85.6%         7.8%     6.6%
ds1-person2       1183    70.8%        68.6%        19.0%    12.3%
ds1-person3        542    73.1%        69.7%        13.8%    16.4%
ds2-evaluation    1198    54.4%        49.7%        26.7%    23.5%
ds2-test           713    87.7%        86.4%        10.0%     3.6%
ds2-train         1200    86.5%        85.3%         9.3%     5.3%
all hands         6036    76.1%        73.8%        14.9%    11.4%

AVERAGES OF "RIGHT"

macro, all 6 groups      76.6%
macro, ds1 (3 groups)    77.0%
macro, ds2 (3 groups)    76.2%
the app's quick test    76.3%  (1440 hands, at most 10 per letter per group)

HARDER TEST: HIDE A WHOLE DATASET

hidden           hands    right   sure+right   sure+wrong  not sure
all of ds1        2925    62.9%        60.8%        28.2%    11.0%
all of ds2        3111    63.5%        60.0%        22.5%    17.5%

ACCURACY BY LETTER

letter  hands    right   false reject   false accept
A         265    78.9%          22.3%           0.5%
B         268    90.3%          12.7%           0.7%
C         259    83.8%          17.0%           0.5%
D         246    66.3%          35.4%           1.1%
E         253    81.0%          20.2%           0.6%
F         265    91.7%           9.1%           0.3%
G         243    88.5%          12.8%           0.9%
H         253    79.1%          22.9%           0.5%
I         252    73.0%          29.0%           0.2%
K         254    85.0%          17.7%           0.2%
L         244    78.7%          22.1%           0.3%
M         252    74.2%          31.3%           0.8%
N         240    72.1%          32.5%           1.0%
O         245    85.7%          16.7%           1.0%
P         250    47.2%          58.4%           1.0%
Q         257    72.0%          34.6%           0.8%
R         251    60.2%          43.8%           0.8%
S         255    76.1%          26.3%           0.5%
T         241    73.4%          28.2%           0.9%
U         251    76.1%          24.3%           1.1%
V         243    71.6%          29.2%           0.1%
W         248    82.3%          19.0%           0.2%
X         254    59.4%          43.3%           1.1%
Y         247    78.5%          22.7%           0.3%

TOP 15 MIX-UPS

signed -> guessed   times   share of that letter's hands
   P   ->   X          49    19.6%
   R   ->   U          47    18.7%
   M   ->   N          31    12.3%
   Q   ->   P          28    10.9%
   A   ->   T          25     9.4%
   P   ->   Q          25    10.0%
   X   ->   P          25     9.8%
   N   ->   M          24    10.0%
   X   ->   D          24     9.4%
   U   ->   R          23     9.2%
   P   ->   D          21     8.4%
   W   ->   B          20     8.1%
   D   ->   O          19     7.7%
   S   ->   N          18     7.1%
   T   ->   N          17     7.1%
```

What the columns mean:

- **right**: the letter with the most votes is correct.
- **sure**: at least 3 of the 5 neighbors agree. The app ignores guesses that aren't sure.
- **false reject**: a correct sign the app would not accept, because the guess was wrong or not sure.
- **false accept**: out of all the other letters' hands, how many the app would accept as this letter.

### How to read these numbers

- **76% is probably a bit high for a new person.** The feature weights were chosen
  with this same test.
- **Dataset 2's groups may share a person.** Its three groups are sets of
  recordings, and we don't know who is in each one. Only dataset 1 is known to be three
  different people. So "people it has never seen" is only proven for dataset 1.
- **Hiding a whole dataset drops the score to about 63%.** Then every hidden person,
  camera, and room is new, but the coach also has only about half as many hands to
  compare with. Both of those lower the score, and this test can't separate them.
- **Each hand is one still photo.** The app votes over several video frames, so these
  numbers don't tell us exactly how it does live.
- **This only tests real letters.** It doesn't show what happens when someone makes
  a random shape that isn't a letter.

## Download size

```
                               on disk  download
Page, styles, and our code     0.39 MB   0.12 MB
Fonts                          0.10 MB   0.10 MB
Real signers' hands            2.12 MB   0.54 MB
MediaPipe library             11.61 MB   3.40 MB
Hand-tracking model            7.82 MB   5.85 MB
Total                         22.04 MB  10.02 MB
```

The app starts loading all of this as soon as Home opens, even if the visitor never
uses the camera. We also downloaded every file from the live site, and the total was
10.1 MB, which matches.

## Speed

Measured on an Apple M4 laptop in Chrome 159 with no visible window. The camera was a
pretend one playing a dataset photo of a B that moves around a little. We ran it twice and got
nearly the same times. This is the second run:

```
STARTUP (files loaded from this computer)
open the app until Home is ready:       71 ms
  load the real signers' hands:         8 ms
  work out their features and averages: 19 ms
load the hand tracker:                  85 ms
its very first picture:                 166 ms

EVERY FRAME (300 camera pictures, 640 x 480)
found a hand in 300 of 300, skipped 0 camera pictures
MediaPipe, hand in view: median 11.3 ms, 95% are under 18.3 ms
normalize and features:  about 0.1 ms or less
k-NN (6036 hands):       median 2.8 ms, 95% are under 3.3 ms
all steps together:      median 14.1 ms, 95% are under 21.4 ms
MediaPipe, no hand:      median 13.4 ms, 95% are under 18.4 ms
```

- **MediaPipe takes most of the time.** Our own k-NN is about a fifth of the total.
- **No camera pictures were skipped**, so this laptop doesn't need a Web Worker.
- **With Chrome's 4x processor slowdown turned on**, k-NN took 4.6 ms, all the steps
  took 15.4 ms, and 2 of 300 pictures were skipped. That setting doesn't slow down the graphics chip,
  which does most of MediaPipe's work, so it isn't the same as a real slow laptop.
- **The first picture may be much slower the first time ever.** The very first time we ran
  this on the test laptop, the first picture took 4.2 seconds. Later runs took 0.2 to 0.3 seconds. We think
  the graphics chip was preparing MediaPipe's code and then remembered it, but we
  haven't been able to repeat it.

### Still to measure

- The laptop we'll bring to the competition, and an older or slower one.
- A real hand on a real camera.
