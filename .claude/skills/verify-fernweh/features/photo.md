# Photo mode

P holds the moment. The world stops, the gauge and the other words go away, and one line of instructions shows. The sun can be turned a quarter of an hour at a time, Enter saves the picture as a PNG, and P or Escape flies on.

## Sub-features

- `photo-enter` enters photo mode on P, hides the game's words and shows the photo line.
- `photo-still` holds the world still while game time passes.
- `photo-sun` moves the hour on with `]` and back with `[`, a quarter of an hour a press.
- `photo-wheel` moves the camera away from the bird with the wheel.
- `photo-save` saves a PNG of the picture on Enter and says `Photograph saved`.
- `photo-leave` returns to flight on P, and on Escape.
- `photo-drag` looks around the bird by dragging.

## How to get to it (user POV)

- While playing, on the wing or on hooves, press P.
- In photo mode: drag to look around, scroll to move, `[` and `]` to turn the sun, Enter to save, P or Escape to fly on.

## Driving it with fernweh.mjs

Preconditions:

- A run launched with a fixed picture scale, so the saved file has the window's size, and `doctor` passes.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch photo-1 --query "quality=1"
  ```

- **Enter** (`photo-enter`). Begin and fly two seconds: the game's words are showing. Press P. The game is in `photo`, the photo line reads its instructions for a keyboard, its words for touch are not shown, and the game's words are hidden.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , ticks 240 , expect "!document.getElementById('ui').classList.contains('bare')" , press KeyP , expect "__fernweh.info().mode === 'photo'" , text '#photo .keys' , expect "!last.hidden && last.text === 'Drag to look around · scroll to move · [ ] to turn the sun · Enter to save · P to fly on'" , text '#photo .fingers' , expect "last.hidden" , expect "document.getElementById('ui').classList.contains('bare')" , shot held "the bird and the world with no gauge and no compass, and one line of instructions at the foot"
  ```

- **Still** (`photo-still`). Let two seconds of game pass. The bird's place and the hour are the same before and after.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "JSON.stringify([__fernweh.info().pos, __fernweh.info().hours])" , keep still , ticks 240 , expect "JSON.stringify([__fernweh.info().pos, __fernweh.info().hours]) === kept.still.value"
  ```

- **Turn the sun** (`photo-sun`). Press `]` twice: the hour is half an hour on. Press `[` once: it is a quarter of an hour on from where it began. Press `]` three times more: it is an hour on, and from the default evening start the sun is setting, which an eye can tell where a quarter of an hour it cannot.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "__fernweh.info().hours" , keep hour , press BracketRight BracketRight , expect "Math.abs(__fernweh.info().hours - kept.hour.value - 0.5) < 0.002" , press BracketLeft , expect "Math.abs(__fernweh.info().hours - kept.hour.value - 0.25) < 0.002" , press BracketRight BracketRight BracketRight , expect "Math.abs(__fernweh.info().hours - kept.hour.value - 1) < 0.002" , shot later "the same scene as the picture before it, an hour later: the light gone red with the sun setting"
  ```

- **Move with the wheel** (`photo-wheel`). Turn the wheel once. The camera is at least a twentieth further from the bird than before.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "Math.hypot(...__fernweh.debug.camera.pos.map((v, i) => v - __fernweh.debug.flight.state.pos[i]))" , keep reach , mouse wheel , wait 300 , expect "Math.hypot(...__fernweh.debug.camera.pos.map((v, i) => v - __fernweh.debug.flight.state.pos[i])) > kept.reach.value * 1.05"
  ```

- **Look around by dragging** (`photo-drag`). Drag 200 pixels to the right. The camera has turned more than half a radian round the bird, and the bird's place and the hour are as they were.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "__fernweh.debug.camera.forward.slice()" , keep view , eval "JSON.stringify([__fernweh.info().pos, __fernweh.info().hours])" , keep still , drag 200 0 , expect "Math.acos(Math.min(1, __fernweh.debug.camera.forward.reduce((s, v, i) => s + v * kept.view.value[i], 0))) > 0.5" , expect "JSON.stringify([__fernweh.info().pos, __fernweh.info().hours]) === kept.still.value" , shot turned "the bird, still, seen from well round to one side of where the picture before stood"
  ```

- **Save** (`photo-save`). Press Enter. A PNG named `fernweh-<date>-<time>.png`, 1280 by 720, lands in the run's `downloads/`, and `#toast` reads `Photograph saved`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 press Enter , downloaded 10000 "the world and the bird alone: no gauge, no compass and no line of instructions" , expect "last.png[0] === 1280 && last.png[1] === 720 && last.file.includes('downloads/fernweh-') && last.file.endsWith('.png')" , text '#toast' , expect "last.text === 'Photograph saved'"
  ```

- **Leave** (`photo-leave`). Press P: the game is back in `fly` and its words show again. Press P to hold the moment once more, then Escape: the same again.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 press KeyP , expect "__fernweh.info().mode === 'fly' && !document.getElementById('ui').classList.contains('bare')" , press KeyP , expect "__fernweh.info().mode === 'photo'" , press Escape , expect "__fernweh.info().mode === 'fly' && !document.getElementById('ui').classList.contains('bare')"
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, `01-held.png`, `02-later.png`, `03-turned.png`, and the saved file in `downloads/`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop photo-1
  ```

## Gotchas

- The photo line holds two sets of words: `#photo .keys` for a keyboard, and `#photo .fingers` (with buttons for Earlier, Later, Save and Fly on) for touch, which a desktop page hides. `text '#photo'` reads both run together.
- Without `quality=1` the saved file is smaller than the window whenever the game has lowered its picture scale. Its size is then not a fault.
- `shot` is the page with its words, which in photo mode is the photo line. The saved file is the picture alone. They are different files and both are evidence.
- Enter does nothing outside photo mode, so a save that produces no file usually means P was not pressed, or was pressed twice.
- The saved file's name uses the wall clock in UTC. Two saves in the same second share a name.
- The sun moved by `[` and `]` stays moved after leaving photo mode.
- The hour wraps at 24. This recipe wakes near 18; with `time=23.8` in the address the sums in `photo-sun` no longer hold.
