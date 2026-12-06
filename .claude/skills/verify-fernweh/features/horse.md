# The horse

F changes shape. From low over land the bird sets straight down and becomes a horse; from high up it swoops down first, and a second F calls the swoop off. On hooves the run keeps gathering speed while W is held, S pulls up, and F takes wing again.

## Sub-features

- `horse-set-down` sets straight down from under 80 m over land and becomes a horse.
- `horse-prompt` shows the line of things a horse can do, just after the change.
- `horse-run` gathers speed while W is held, and names the gait in the gauge.
- `horse-pull-up` slows while S is held.
- `horse-take-wing` becomes the bird again on F.
- `horse-swoop` swoops from high up, with the line `F — pull out`, and ends on hooves if left alone.
- `horse-pull-out` calls the swoop off on a second F and stays a bird.
- `horse-look-drag` turns the head on hooves by dragging with the left button.
- `horse-look-mouse` looks around on hooves by moving the mouse with the pointer locked.
- `horse-gamepad` changes shape and spurs from a gamepad.

## How to get to it (user POV)

- On the wing, press F.
- On hooves, press F to take wing.
- On hooves, hold W to run and S to pull up.
- On hooves, move the mouse to look around, or drag with the left button when the pointer is not locked.
- A gamepad: B changes shape, the right trigger spurs.

## Driving it with fernweh.mjs

Preconditions:

- A run that wakes about 60 m over a broad dry meadow in seed 42 (the ground there is 62 to 84 m above the sea), live or stepped, and `doctor` passes.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch horse-1 --query "at=-320,130,5340,0&quality=1"
  ```

- **Set down from low** (`horse-set-down`, `horse-prompt`). Begin, steer back over the meadow at the height you woke at, and press F from under 80 m. Twelve ticks later `form` is `landing`, with no swoop. Then `form` becomes `human`, which is the horse, `#prompt` reads the horse's line, and `#pace` names a gait before the speed.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 click '#begin' , fly -320 5340 150 130 , expect "__fernweh.info().form === 'bird' && __fernweh.debug.traveller.body().agl < 80" , press KeyF , ticks 12 , expect "__fernweh.info().form === 'landing' && !__fernweh.debug.traveller.swoop" , until "__fernweh.info().form === 'human'" 60000 , text '#prompt' , expect "last.text === 'F take wing · W run, ever faster · Shift spur · S pull up · Space leap · C creep · R call'" , text '#pace' , expect "/^[a-z][a-z ]* [0-9]+ km.h/.test(last.text)"
  ```

- **Look by dragging** (`horse-look-drag`). Let the horse come to rest, then drag 300 pixels to the right with the left button: the head turns at least a radian to the right, and two seconds later it is still turned. Drag back as far: the head is within a fifth of a radian of where it began, so the run that follows goes the same way.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 ticks 240 , eval "__fernweh.debug.traveller.body().yaw" , keep look , drag 300 0 , eval "__fernweh.debug.traveller.body().yaw" , expect "last.value >= kept.look.value + 1" , ticks 240 , eval "__fernweh.debug.traveller.body().yaw" , expect "last.value >= kept.look.value + 1" , drag -300 0 , eval "__fernweh.debug.traveller.body().yaw" , expect "Math.abs(last.value - kept.look.value) < 0.2"
  ```

- **Run** (`horse-run`). Read `#pace`, then hold W. Read it again after three seconds and after five more. The speed is up at the first reading and at least half again as high at the second, and the gait named at the end (`gallop`, then `flat out`) is not the one named before W (`trot` or `at rest`).

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 text '#pace' , keep still , down KeyW , ticks 360 , text '#pace' , keep early , expect "num(last.text) > num(kept.still.text)" , ticks 600 , text '#pace' , expect "num(last.text) >= num(kept.early.text) * 1.5 && last.text.split(' ')[0] !== kept.still.text.split(' ')[0]" , shot gallop "a horse running over grass, its gait and speed in the gauge at the lower left" , up KeyW
  ```

- **Pull up** (`horse-pull-up`). Hold S for four seconds. `#pace` reads less than half the speed it had.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 text '#pace' , keep fast , down KeyS , ticks 480 , up KeyS , text '#pace' , expect "num(last.text) < num(kept.fast.text) / 2"
  ```

- **Take wing** (`horse-take-wing`). Press F. `form` becomes `bird`. Two seconds later the bird is more than 10 m over the ground and `#pace` reads a speed with no gait in front of it.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 press KeyF , until "__fernweh.info().form === 'bird'" 20000 , ticks 240 , expect "__fernweh.debug.traveller.body().agl > 10" , text '#pace' , expect "/^[0-9]+ km.h/.test(last.text)" , shot airborne
  ```

- **Swoop and pull out** (`horse-swoop`, `horse-pull-out`). Wake again 320 m over the same meadow, begin, and press F. The bird is swooping: still a `bird`, and `#prompt` reads `F — pull out` and is up. Press F again: the swoop is off, the line is down, and three seconds later it is still a bird, 100 m or more over the ground.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 reload "at=-320,400,5340,0&quality=1" , click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , expect "!__fernweh.debug.traveller.swoop" , press KeyF , ticks 24 , expect "__fernweh.info().form === 'bird' && !!__fernweh.debug.traveller.swoop" , text '#prompt' , expect "last.text === 'F — pull out' && last.show" , shot swoop , press KeyF , ticks 24 , expect "__fernweh.info().form === 'bird' && !__fernweh.debug.traveller.swoop" , text '#prompt' , expect "!last.show" , ticks 360 , expect "__fernweh.info().form === 'bird' && __fernweh.debug.traveller.body().agl > 100"
  ```

- **Swoop to the ground** (`horse-swoop`). Press F once more and leave it. The swoop ends on hooves: `form` is `human` and `#pace` names a gait. Two seconds later the dust of the change has cleared and the picture shows the horse.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 press KeyF , ticks 24 , expect "!!__fernweh.debug.traveller.swoop" , until "__fernweh.info().form === 'human'" 90000 , text '#pace' , expect "/^[a-z][a-z ]* [0-9]+ km.h/.test(last.text)" , ticks 240 , shot down "a white horse standing on a meadow"
  ```

- **Not driven** (`horse-look-mouse`). Looking around on hooves by moving the mouse with no button held needs pointer lock, which a headless browser refuses. Dragging is `horse-look-drag`.
- **Not driven** (`horse-gamepad`). There is no gamepad to drive.

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-gallop.png`, `02-airborne.png`, `03-swoop.png` and `04-down.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop horse-1
  ```

## Gotchas

- `form` is `human` for the horse and `landing` for the glide down. There is no `horse` value.
- `info().yaw` and `info().pitch` are the bird's, even on hooves. Where the horse looks is `__fernweh.debug.traveller.body().yaw` and `.pitch`.
- W runs where the horse looks, so a drag on hooves changes where the run goes. Drag back before running, as the recipe does.
- Over deep water F makes a dolphin, not a horse, and walking a horse into deep water changes its shape too. That is why this recipe wakes over a meadow. From the default start the nearest ground within reach of a swoop is the sea.
- For 1.2 seconds after taking wing F does nothing. Let `ticks 240` pass before the next F.
- The horse's line of things to do is shown for ten seconds of game after the change, and only until the fourth change of shape in a run: the first two times on hooves. After a `reload` the count starts again.
- Nothing hunts you for the first minute of game after beginning. After that a horse can be taken, which moves it kilometres away. Keep the journey short and take wing when done.
- The run gathers without limit, and a long hold of W leaves the meadow for the trees and the hills. Release W when the recipe says.
- How far the speed climbs in a given time differs between a live and a stepped run, and from one live run to the next: eight seconds of W have ended anywhere from 92 to 130 km/h. Assert the change, never a figure.
- The gait is `gallop` from about 40 km/h up to 93, and `flat out` past that. Two readings on the same run can carry the same word, so compare the gait with the one read before W was held.
- At the moment of the change the horse is hidden in a burst of dust, leaves and feathers. A `shot` in the same tick as `form` becoming `human` shows no horse. Let two seconds of game pass first.
