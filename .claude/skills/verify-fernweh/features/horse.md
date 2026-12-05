# The horse

F changes shape. From low over land the bird sets straight down and becomes a horse; from high up it swoops down first, and a second F calls the swoop off. On hooves the run keeps gathering speed while W is held, S pulls up, and F takes wing again.

## Sub-features

- `horse-set-down` sets straight down from under 80 m over land and becomes a horse.
- `horse-prompt` shows the line of things a horse can do, just after the change.
- `horse-run` gathers speed while W is held, and names the gait in the gauge.
- `horse-pull-up` slows while S is held.
- `horse-take-wing` becomes the bird again on F.
- `horse-swoop` swoops from high up, with the line `F — pull out`.
- `horse-pull-out` calls the swoop off on a second F and stays a bird.

## How to get to it (user POV)

- On the wing, press F.
- On hooves, press F to take wing.
- On hooves, hold W to run, Shift to spur, S to pull up.
- A gamepad: B changes shape, the right trigger spurs.

## Driving it with fernweh.mjs

Preconditions:

- A run that wakes about 60 m over a broad dry meadow in seed 42 (the ground there is 62 to 84 m above the sea), live or stepped, and `doctor` passes:

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch horse-1 --query "at=-320,130,5340,0&quality=1"
  ```

- **Set down from low.** Begin, steer back over the meadow at the height you woke at, and press F. Twelve ticks later `form` is `landing`, with no swoop. Then `form` becomes `human`, which is the horse, `#prompt` reads `F take wing · W run, ever faster · Shift spur · S pull up · Space leap · C creep · R call`, and `#pace` names a gait.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 click '#begin' , fly -320 5340 150 130 , press KeyF , ticks 12 , eval "__fernweh.info().form" , until "__fernweh.info().form === 'human'" 60000 , text '#prompt' , text '#pace'
  ```

- **Run.** Hold W. Read `#pace` after three seconds and again five seconds later: the gait word has moved up (walk, trot, canter, gallop, then `flat out`) and the speed has more than doubled. One run read `gallop 45 km/h` then `flat out 111 km/h`; a stepped run reads `canter 37 km/h` then `gallop 75 km/h`. The picture shows the horse on the grass with the gauge.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 down KeyW , ticks 360 , text '#pace' , ticks 600 , text '#pace' , shot gallop , up KeyW
  ```

- **Pull up.** Hold S for four seconds. `#pace` reads a slower gait and less than half the speed it had.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 text '#pace' , down KeyS , ticks 480 , up KeyS , text '#pace'
  ```

- **Take wing.** Press F. `form` becomes `bird`, and `#pace` reads a speed with no gait in front of it.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 press KeyF , until "__fernweh.info().form === 'bird'" 20000 , ticks 240 , text '#pace' , shot airborne
  ```

- **Swoop and pull out.** Wake again 320 m over the same meadow, begin, and press F. `form` stays `bird` and `#prompt` reads `F — pull out` with `show` true. Press F again: `form` is still `bird` and `#prompt` has `show` false.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 reload "at=-320,400,5340,0&quality=1" , click '#begin' , press KeyF , ticks 24 , text '#prompt' , eval "__fernweh.info().form" , shot swoop , press KeyF , ticks 24 , text '#prompt' , eval "__fernweh.info().form"
  ```

- **Swoop to the ground.** Press F once more and leave it. The swoop ends with `form` as `human`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive horse-1 press KeyF , until "__fernweh.info().form === 'human'" 90000 , text '#pace' , shot down
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-gallop.png`, `02-airborne.png`, `03-swoop.png` and `04-down.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop horse-1
  ```

## Gotchas

- `form` is `human` for the horse and `landing` for the glide down. There is no `horse` value.
- Over water F still works: the horse swims, at walking speed, and `#pace` never reaches a gallop. That is why this recipe wakes over a meadow. From the default start the nearest ground within reach of a swoop is the sea.
- For 1.2 seconds after taking wing F does nothing. Let `ticks 240` pass before the next F.
- The horse's line of things to do is shown for ten seconds of game after the change, and only until the fourth change of shape in a run: the first two times on hooves. After a `reload` the count starts again.
- Nothing hunts you for the first minute of game after beginning. After that a horse can be taken, which moves it kilometres away. Keep the journey short and take wing when done.
- The run gathers without limit, and a long hold of W leaves the meadow for the trees and the hills. Release W when the recipe says.
- Looking around on hooves with the mouse needs pointer lock, and the gamepad cannot be driven. Report both as not verified.
