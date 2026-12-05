# Photo mode

P holds the moment. The world stops, the gauge and the other words go away, and one line of instructions shows. The sun can be turned a quarter of an hour at a time, Enter saves the picture as a PNG, and P or Escape flies on.

## Sub-features

- `photo-enter` enters photo mode on P, hides the game's words and shows the photo line.
- `photo-still` holds the world still while game time passes.
- `photo-sun` moves the hour on with `]` and back with `[`, a quarter of an hour a press.
- `photo-save` saves a PNG of the picture on Enter and says `Photograph saved`.
- `photo-leave` returns to flight on P, and on Escape.
- `photo-orbit` looks around the bird by dragging, and moves nearer or further with the wheel.

## How to get to it (user POV)

- While playing, on the wing or on hooves, press P.
- In photo mode: drag to look around, scroll to move, `[` and `]` to turn the sun, Enter to save, P or Escape to fly on.

## Driving it with fernweh.mjs

Preconditions:

- A run launched with a fixed picture scale, so the saved file has the window's size, and `doctor` passes:

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch photo-1 --query "quality=1"
  ```

- `out/verify/photo-1/downloads/` is empty.

- **Enter.** Begin, then press P. The state line shows `"mode":"photo","screen":"photo"`. `#photo` reads `Drag to look around · scroll to move · [ ] to turn the sun · Enter to save · P to fly on`, and `wordsHidden` is true. The picture shows the bird with no gauge and no compass.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 click '#begin' , until "__fernweh.info().mode === 'fly'" , ticks 240 , press KeyP , text '#photo' , eval "({ wordsHidden: document.getElementById('ui').classList.contains('bare') })" , shot held
  ```

- **Still.** Let two seconds of game pass. `pos` and `hours` are the same before and after.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "({ pos: __fernweh.info().pos, hours: __fernweh.info().hours })" , ticks 240 , eval "({ pos: __fernweh.info().pos, hours: __fernweh.info().hours })"
  ```

- **Turn the sun.** Press `]` twice, then `[` once. `hours` rises by 0.5, then falls by 0.25. The second picture is lit differently from `held`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "__fernweh.info().hours" , press BracketRight BracketRight , eval "__fernweh.info().hours" , press BracketLeft , eval "__fernweh.info().hours" , shot later
  ```

- **Move with the wheel.** Turn the wheel once. The camera is further from the bird than before, by about a sixth.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 eval "Math.round(Math.hypot(...__fernweh.debug.camera.pos.map((v, i) => v - __fernweh.debug.flight.state.pos[i])) * 10) / 10" , mouse wheel , wait 300 , eval "Math.round(Math.hypot(...__fernweh.debug.camera.pos.map((v, i) => v - __fernweh.debug.flight.state.pos[i])) * 10) / 10"
  ```

- **Save.** Press Enter. A file named `fernweh-<date>-<time>.png` lands in `out/verify/photo-1/downloads/`, it is a PNG 1280 by 720, and `#toast` reads `Photograph saved` with `show` true.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 press Enter , downloaded , text '#toast'
  ```

- **Leave.** Press P: the state line shows `"mode":"fly","screen":"world"` and `wordsHidden` is false. Press P and then Escape: the same again.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive photo-1 press KeyP , eval "({ wordsHidden: document.getElementById('ui').classList.contains('bare') })" , press KeyP , press Escape , eval "({ wordsHidden: document.getElementById('ui').classList.contains('bare') })"
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, `01-held.png`, `02-later.png`, and the saved file in `downloads/`. Open the saved file and check it shows the world without words. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop photo-1
  ```

## Gotchas

- Looking around by dragging is not driven: the helper has no drag step. Report `photo-orbit`'s drag as not verified. The wheel is driven.
- Without `quality=1` the saved file is smaller than the window whenever the game has lowered its picture scale. Its size is then not a fault.
- `shot` is the page with its words, which in photo mode is the photo line. The saved file is the picture alone. They are different files and both are evidence.
- Enter does nothing outside photo mode, so a save that produces no file usually means P was not pressed, or was pressed twice.
- The saved file's name uses the wall clock in UTC. Two saves in the same second share a name.
- The sun moved by `[` and `]` stays moved after leaving photo mode.
