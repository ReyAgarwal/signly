# Signly design record

Read this before changing how Signly looks. It records what we chose, why, and
what we rejected, so later changes don't slide back to generic defaults.

## What the design is for

Signly introduces people to sign language and teaches the basics: the ASL
fingerspelling alphabet. The audience is beginners (mostly high school
students) practicing alone at a laptop. The Home page's one job: get a new
visitor signing their first letter to the camera within a minute.

This is a school project, not a product, so there's no marketing: no prices,
testimonials, logos, or invented numbers. Every number on the site is real
(for example, 6,036 hands of real signers; 76% on the fair accuracy test).

## The signature: five finger colors

The live skeleton already gives every finger its own color (thumb yellow,
index green, middle blue, ring purple, pinky teal). Those five colors, in
finger order, are Signly's identity. They appear only where fingers matter:

- the logo: five bars at the heights of real fingers, thumb to pinky
- the hold meter: it fills one finger color at a time while you hold a sign
- the hand diagrams and the live skeleton
- **your progress:** every hand starts out white, and each correct sign colors in one
  finger. Learning a letter takes 5 signs, and a hand has 5 fingers. The logo's five
  bars show the same thing in small spaces (Learn, and the message after a correct sign)

Everything else stays quiet: ink, white, and a cool glass gray. There is no
other accent color.

## Tokens (css/style.css, `:root`)

| Token | Value | Use |
|---|---|---|
| `--ink` | `#1c2430` | Text, primary buttons, the selected state |
| `--paper` | `#ffffff` | Cards |
| `--mirror` | `#e9eef1` | Page background (cool, like a mirror) |
| `--rule` | `#c9d3da` | Borders and dividers |
| `--correct` | `#1e7b45` | A correct sign, a finished hold |
| `--fix` | `#bb3d2a` | The finger to fix, errors |
| `--finger-*` | thumb `#f59e0b`, index `#22c55e`, middle `#38bdf8`, ring `#a78bfa`, pinky `#2dd4bf` | Only where fingers matter |

Lighter shades (`--ink-2`, `--correct-soft`, `--note`, ...) are mixed from
these with `color-mix`, not new colors.

**Type.** Headings: Bricolage Grotesque (600 to 800). Everything else, including
the big letter tiles: Atkinson Hyperlegible (400 and 700). Atkinson was
designed by the Braille Institute so similar characters (I, l, 1; O, 0) are
easy to tell apart, which suits an app about telling similar letters apart.
Both fonts are in `fonts/` (OFL license), so the app still works offline.
Digits (0-9) come from Bricolage Grotesque even in body text (a "Signly Digits"
face with a `unicode-range`), because Atkinson's slashed zero made numbers like
6,036 and dates look like a glitch ("6,Ø36").

**Type scale** (×1.25 from 17px): 13.6, 17, 21, 26.5, 33, 41.5, 52 px
(`--step--1` to `--step-5`). Body text lines stay under about 68 characters.

**Spacing:** 4, 8, 12, 16, 24, 32, 48, 72 px (`--space-1` to `--space-8`).

**Radius and shadow follow importance:**

| What | Radius | Shadow |
|---|---|---|
| Live surfaces: the camera mirror, the success check | 20px | the only shadow (`--shadow-live`) |
| Content cards | 12px | none, 1px `--rule` border |
| Buttons, inputs, segmented controls | 8px | none |
| Keyboard keys, small chips | 4px | none (keys get a 2px bottom edge) |

## Components

- **Header:** white with a rule under it. Logo, menu (the page you're on is
  bold with an ink bar under it), and the Right / Left switch (selected = ink).
  Learn comes first. Under 1280px the words go below the icons; they never disappear.
  About (accuracy, data, settings) is linked from Home and the footer, not the menu.
- **Buttons:** one primary style (ink), one secondary (white with a border).
  Each screen has at most one primary button. Second choices are text links.
- **Lesson card (Learn, Spell):** ink letter tile, numbered steps, color-coded
  diagram, red finger + hint, finger-colored hold meter. The hint has three
  looks: ink (neutral: what to do), red (something to fix), green (correct).
  Several fixes become a numbered list, at most three lines, in smaller type. Every red finger is named in a line.
  When the hand points or faces the wrong way, nothing turns red; an indigo
  arrow on the drawing and the video shows which way to turn it.
- **Hands are one 3D model** (built in Blender, `tools/blender/`) with a white palm, a gray sleeve, bold ink lines, and
  the five finger colors. It's a cartoon on purpose: solid rounded pieces, flat color, ink lines at the joints, and small pale nails. Parts farther
  away are a little grayer. Two smoother, more realistic versions looked creepy, so don't go back that way. No skin tone: the hand is for everyone, and the colors do the teaching. Computers
  without graphics support get a flat drawing in the same colors.
- **Every diagram you learn from works the same way** (Learn, Spell, and the
  Alphabet cards): drag to turn, double-click to reset, and dragging never
  highlights text (`user-select: none`). No name tags on the drawings; one
  **finger color key** instead (under the Learn/Spell diagram; at the top of
  the Alphabet page, sticky under the header).
- **Learn fits one laptop screen:** camera + letter tile and steps on the left;
  drawing + key, live hint, "watch out", and Previous/Next on the right.
  The letter grid is below (optional).
- **Spell fits too:** once a lesson starts, the text box shrinks to one line. The drawing is on the left;
  the letter, its steps, and the live hint are on the right.
- **Stages (Learn):** Copy it (2 signs with the picture), Remember it (3 without), Keep
  it (right on a later day). The one you're in has a gray background and explains itself.
  The others are one line, so the lesson still fits on one screen.
- **Alphabet cards** are not buttons (so dragging the hand doesn't open a
  lesson). Each has a header (letter + how it's drawn), the diagram, numbered
  steps, the "watch out" note, and a "Practice A" button (J and Z: "How to
  sign J", which opens Spell).
- **Home:** a solid ink panel with the intro text and one button on the left,
  and hand cards spelling A, S, L on the right with a slight fan. Type your name
  and the cards spell it. Then "Color in the alphabet" (the three stages and all 24
  hands); "How a lesson goes" (numbered, because it really is a sequence); "What
  you're learning"; and "Where to go next" as a grouped list with keyboard keys.
- **Letter levels** look the same everywhere: yellow = learning (•), light green =
  solid (✓), dark green with white text = mastered (✓✓). The marks and names mean
  color is never the only clue.
- **From memory:** when Learn hides the picture, a dashed box with a "Show me the
  picture" button takes its place, with the letter's five bars in a big size.
- **Progress:** a plain summary sentence and the alphabet as the chart (the
  same 24 hands as on Home, click to practice).
- **Alphabet comes first in the menu,** before Learn: see the shapes, then sign them. Its sticky bar has the
  letters A to Z (they jump to a card) and the finger color key.
- **During a Challenge game** the difficulty and Start are hidden, so the word is near the top.
- **Empty spaces show signs:** Spell shows your word in hand cards while you type it, and
  Challenge spells READY before a game.
- **Phones:** the camera, the letter with its steps, and a small drawing next to the
  hint fit on one 390x844 screen, in that order. The stages come after.
- **First visit:** a one-line tip above the lesson. The full steps open in a dialog
  ("How this works"), so they never push the lesson down.
- **Fun facts:** a margin note with a thumb-yellow rule, not a card. Only on Home
  and after a finished practice set, never during a lesson.
- **Labels:** sentence case. No all-caps eyebrows.

## Accessibility

- Text has a contrast of at least 4.5 to 1. `tests/contrast.test.js` checks the real colors.
- Color is never the only clue: a red finger also gets a sentence, and levels have marks.
- Screen readers hear a hint only if it stays for half a second, not every change.
- Letter and number shortcuts can be turned off on the About page.
- No camera? The message links to the reading quiz, Read words, and the alphabet.

## Motion

One orchestrated moment: when you sign a letter correctly, the hold meter fills
finger by finger and the green check pops in. Hand cards also slide up as you type,
like cards being dealt. Everything else only responds to
what you do (hover borders, pressed states). `prefers-reduced-motion` turns
animations off.

## Rejected (and why)

| Rejected | Why |
|---|---|
| Indigo-to-violet gradients (the old brand and hero) | The most common "AI app" look; says nothing about sign language |
| System fonts (system-ui, Roboto, Arial) | Generic; Atkinson Hyperlegible has a real reason to be here |
| Tracked ALL-CAPS labels above headings ("STUDY", "PRACTICE") | Labels nobody needed |
| A grid of seven identical icon cards on Home | Looked like every dashboard; a grouped list with keys is faster to scan and fits keyboard use |
| Big-number stat cards (Progress, About) | Stat strips; a sentence and the alphabet map say more |
| 🔥 and other emoji | Decoration that doesn't teach anything |
| Hover-lift and soft shadows on every card | Only live things are raised now |
| Gradient blobs behind the hero | Decoration that says nothing about signing |
| An example lesson card as the Home picture | Tried it; the team preferred the A, S, L cards, which spell what you're learning |
| A separate "chart style" skin-tone drawing | It was the same hand in another color (removed earlier) |
| Real-signer photos next to diagrams | Mixed sizes and quality, and the labeled diagrams teach better (removed earlier) |
| Flat, cartoon-style hands | Fingers looked like pills, and the stacking hid thumbs in the wrong place |
| Cream background + serif + terracotta | Another overused look |

## Exceptions we chose on purpose

- **The A, S, L cards are tilted** (a fan), even though tilted cards are a
  common template look. Our team asked for them back; they spell "ASL".

- **Challenge scoreboard** keeps big numbers (time, score, best): it's a real
  game display, not decoration.
- **The hold meter** is the one gradient in the stylesheet, but it uses hard
  color stops, so it's five solid finger-colored segments, not a color wash.
