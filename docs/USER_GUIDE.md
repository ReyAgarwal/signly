# Using Signly

Every screen, the keyboard shortcuts, and what to do when something goes wrong.

## Screens

| Screen | What it does |
|--------|--------------|
| Home | Type your name to see it in signs. Below that: the alphabet you color in as you learn, how a lesson goes, a beginner's intro to ASL, and a list of where to go next (with keyboard keys). |
| Alphabet | Every letter with a color-coded diagram you can drag to turn, short numbered steps, and a warning about the letter it's most often confused with. The row of letters at the top jumps to a letter. You can print the chart. Two more tabs practice reading: a quiz (which letter is this?) and Read words, which spells a word at the speed you choose. |
| Learn | One letter at a time with live coaching. Go in order (easiest shapes first, or A to Y), do a 5-minute daily practice picked for you, or build your own practice set. Each letter has three stages: copy it (2 signs with the picture), remember it (3 without), and keep it (right on a later day). Each of the first 5 correct signs colors in one finger. |
| Spell | Type a name, place, or brand, and Signly walks you through it one letter at a time. J and Z have an experimental movement check. |
| Challenge | A timed game where you spell words. Easy is 2 to 3 letter words in 90 seconds. Medium is 3 to 4 letters in 60 seconds for double points. Hard is 4 to 6 letters in 45 seconds for triple points, with no picture hints. |
| Free Sign | Sign anything. It shows the letter it thinks you made, how sure it is, and the votes behind that guess, and it types out any letter you hold steady. |
| Progress | A one-sentence summary, which letters to work on next, every letter's level (new, learning, solid, or mastered), and your accuracy by day. |
| About | The accuracy test (see [RESULTS.md](RESULTS.md)), the "keep learning" switch, export and import for moving your progress to another computer, and the dataset credits. |

Every page has a Right / Left switch at the top. It flips every picture for left-handed signers, since signing with your left hand is correct ASL. Pictures show the hand the way you'll see it in your own camera, which works like a mirror. The two reading tabs show it the way it looks when someone signs to you.

The first time you open a page that uses the camera, a one-line tip says what to do. "How this works" has the full steps.

## Keyboard shortcuts

Your hands are busy signing, so most things work from the keyboard. You can turn off the letter and number keys on the About page.

| Where | Keys |
|-------|------|
| Anywhere | `1`–`6` open a screen, in the same order as the menu · `7` opens About · `Esc` goes Home |
| Alphabet | Type a letter to practice it in Learn (J and Z open Spell). In the reading quiz, type a letter to answer and press `Enter` for the next question. |
| Learn | `Enter` or `→` for the next letter (in a practice set, this skips) · `←` for the previous letter · type a letter to jump to it |
| Spell | `/` to type a new phrase · `→` to skip a letter · `←` to go back one |
| Challenge | `Enter` to start or play again · `→` to skip a word |
| Free Sign | `Space` adds a space · `Backspace` deletes · `Delete` clears |

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Camera permission was denied" | Click the camera icon at the right end of Chrome's address bar, choose Allow, then press "Try the camera again." |
| "The camera is busy" | Close Zoom, Teams, FaceTime, or any other tab using the camera. |
| "Hand tracking needs WebGL" | In Chrome, open Settings, then System, turn on "Use graphics acceleration when available", and restart Chrome. |
| "No hand detected" | Hold one hand inside the video, about an arm's length away, with light on your hand rather than behind you. |
| A letter keeps coming out wrong | Check the diagram and the "Watch out" note. Face the camera, keep your whole hand in view, and use good light. P, X, R, and D are the hardest letters for the coach. |
| Blank page, or "code didn't load" | You opened the file directly. Run `python3 serve.py` and go to http://localhost:8000. |
| "Address already in use" when starting the server | Something else is using port 8000. Stop it, or run `python3 serve.py 8001` and open http://localhost:8001. |
