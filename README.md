# Signly

Signly teaches the ASL fingerspelling alphabet. You sign a letter to your webcam, it tells you whether you got it right, and if you didn't, it tells you which finger to move.

<!-- Demo GIF: record someone making a wrong letter, reading the hint, and fixing it. Save it as
     docs/demo.gif, then replace this comment with:  ![Fixing a wrong sign with Signly](docs/demo.gif) -->

Our event theme is about improving how people learn and practice skills. A good tutor watches your hand and says "curl your index finger more." We wanted that kind of feedback for someone practicing alone.

## Try it

Open https://reyagarwal.github.io/signly/ in Chrome, Edge, or Safari, and click Allow when it asks for the camera. After you've used the camera once, it also works with no internet.

To run it on your own computer, you need Python 3 and Chrome:

```bash
python3 serve.py        # on Windows: python serve.py
```

Then go to http://localhost:8000. Don't double-click `index.html`, because browsers block the camera on pages opened that way.

## What it does

- **Learn:** one letter at a time with live coaching. Copy a letter twice, then sign it three times from memory. Each correct sign colors in one finger of its hand.
- **Daily practice:** 5 minutes of the letters you're due to review, the ones you miss, and a few new ones.
- **Read:** a quiz and whole words, because reading fingerspelling is a separate skill from signing it.
- **Spell and Challenge:** sign names and places, or race the clock.
- **Left-handed signers:** one switch flips every picture.

It grades the 24 letters you hold still. J and Z are drawn in the air, so they have a separate movement check in Spell. That check is experimental: it's only been tested with made-up drawings, not real people.

## How it works

1. **MediaPipe** (made by Google) finds 21 points on your hand.
2. **We turn the points into 86 numbers** that don't depend on where your hand is or how big it is.
3. **k-nearest neighbors**, which we wrote ourselves, compares those numbers with about 6,000 hands of real people signing. The closest ones vote on the letter.
4. **The coach** measures your bends, thumb, spacing, and direction, compares them with real signers, and shows every finger that's clearly off in red, with the most important fix first.

Signly checks you against real signers, so it can't pick up a wrong handshape from you. It's plain HTML, CSS, and JavaScript, with no frameworks and no build step.

## How accurate is it?

To test it fairly, we hide all of one group's signs, try to recognize them using only the other groups, and repeat that for each of the six groups.

| | |
|---|---|
| Right letter, dataset 1 (three different people) | 78.2% |
| Right letter, dataset 2 (three sets of recordings, which may share a person) | 77.3% |
| Confident but wrong | 9.4% |
| Correct signs it doesn't accept | 28.0% |
| Random hand poses it accepts as a letter | 11.9% |
| Names the right thing to fix, for the 15 most common mix-ups | 86% |
| Marks both fingers, when two are wrong | 78% |

**The limits:** this is one still photo per sign, not live video, and we haven't tested it with real learners yet. The hardest letters are P (46%), R (59%), and X (61%). An ASL teacher hasn't reviewed it yet. `npm run evaluate` reruns the accuracy numbers, and [docs/RESULTS.md](docs/RESULTS.md) has every number, how to check it, and what it doesn't prove.

## Privacy

The webcam video is processed in your browser. It's never saved or sent anywhere. When the coach learns from one of your correct signs, it keeps 63 numbers (21 hand points, each with an x, y, and z), not a picture. Everything is stored in this browser's localStorage, and the "Delete learned samples and progress" button on the About page erases it. The real-signer data is only numbers, and the app contains no photos of anyone.

We use MediaPipe 0.10.35 on purpose. It's the newest version that doesn't send usage metrics to Google; version 1.x and later do. [vendor/mediapipe/README.md](vendor/mediapipe/README.md) has the details.

## Read more

| | |
|---|---|
| [Using Signly](docs/USER_GUIDE.md) | Every screen, keyboard shortcuts, troubleshooting |
| [How it works](docs/HOW_IT_WORKS.md) | The math, in plain language with examples |
| [Results](docs/RESULTS.md) | Accuracy, before and after, and its limits |
| [Working on the code](docs/DEVELOPMENT.md) | Running, testing, updating, and what each file does |
| [How we checked the diagrams](docs/DIAGRAMS.md) | Where the pictures come from |
| [Design](DESIGN.md) | Colors, fonts, and why |
| [Test plan](docs/TEST_PLAN.md) and [ASL review form](docs/ASL_REVIEW.md) | For testing with real people |

## License and credits

Our code is under the [MIT License](LICENSE), so you can use it if you keep the copyright notice. The parts we didn't make keep their own licenses.

The real signers' hands come from two public datasets (CC BY 4.0), credited in [data/ATTRIBUTION.md](data/ATTRIBUTION.md). MediaPipe is Apache-2.0. The fonts, Atkinson Hyperlegible and Bricolage Grotesque, use the SIL Open Font License.
