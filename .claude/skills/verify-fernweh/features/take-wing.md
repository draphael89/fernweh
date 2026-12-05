# Take wing

The game opens on a title over a world already in motion. Beginning takes the title away, shows a gauge with height and speed, and puts the bird in the player's hands: beating climbs and speeds up, steering turns, folding dives.

## Sub-features

- `wing-title` shows the name, the buttons `Take wing` and `Hunt`, and the bird flying itself behind them.
- `wing-begin-button` begins from the `Take wing` button.
- `wing-begin-key` begins from Enter or Space on the title.
- `wing-gauge` shows height in metres and speed in km/h once flying.
- `wing-beat` beats the wings: speed and height rise.
- `wing-steer` turns left and right, climbs and sinks.
- `wing-dive` folds the wings and dives.

## How to get to it (user POV)

- Open the game and choose `Take wing`.
- Open the game and press Enter or Space.
- In the air, beat with Space or the left mouse button.
- In the air, steer with the arrow keys or W A S D, or by moving the mouse.
- In the air, dive with Shift or the right mouse button.
- A gamepad: left stick steers, right trigger beats, left trigger dives.

## Driving it with fernweh.mjs

Preconditions:

- A run launched from the title, live or stepped, and `doctor` passes:

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch wing-1 --query "quality=1"
  ```

- The launch line shows `"screen":"title"`.

- **Title.** Look at the title before touching anything. `#title h1` reads `Fernweh`, `#begin` reads `Take wing`, `#hunt` reads `Hunt`, and the picture shows the bird over the world behind the words.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 text '#title h1' , text '#begin' , text '#hunt' , shot title
  ```

- **Begin by button.** Choose `Take wing`. The state line changes from `"mode":"title","screen":"title"` to `"mode":"fly","screen":"world"`, and the gauge reads a height like `83 m` and a speed like `155 km/h`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 click '#begin' , until "__fernweh.info().mode === 'fly'" , text '#height' , text '#pace'
  ```

- **Beat with Space.** Hold Space for three seconds of game. Both gauge readings are higher after than before: speed roughly doubles and the bird gains ten metres or more.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 text '#height' , text '#pace' , down Space , ticks 360 , up Space , text '#height' , text '#pace' , shot beaten
  ```

- **Steer.** Hold the right arrow for a second, then the up arrow for a second. `yaw` grows by half a radian or more after the turn, and `pitch` is well above zero after the climb.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 eval "({ yaw: __fernweh.info().yaw, pitch: __fernweh.info().pitch })" , down ArrowRight , ticks 120 , up ArrowRight , eval "({ yaw: __fernweh.info().yaw, pitch: __fernweh.info().pitch })" , down ArrowUp , ticks 120 , up ArrowUp , eval "({ yaw: __fernweh.info().yaw, pitch: __fernweh.info().pitch })"
  ```

- **Dive with Shift.** Hold Shift for a second and a half and read while it is still held. `tuck` goes from 0 to nearly 1 and `pitch` is below zero.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 eval "({ tuck: __fernweh.debug.flight.state.tuck, pitch: __fernweh.info().pitch })" , down ShiftLeft , ticks 180 , eval "({ tuck: __fernweh.debug.flight.state.tuck, pitch: __fernweh.info().pitch })" , up ShiftLeft , ticks 240
  ```

- **Beat and dive with the mouse.** Hold the left button for two seconds: the height reading rises as it did for Space. Then hold the right button for a second and a half: `tuck` is nearly 1 while it is held.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 text '#height' , mouse down left , ticks 240 , mouse up left , text '#height' , mouse down right , ticks 180 , eval "__fernweh.debug.flight.state.tuck" , mouse up right , shot flying
  ```

- **Begin by key.** Load the title again and press Enter, then again and press Space. Each time the state line goes to `"mode":"fly","screen":"world"`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 reload , press Enter , until "__fernweh.info().mode === 'fly'" , reload , press Space , until "__fernweh.info().mode === 'fly'"
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-title.png`, `02-beaten.png` and `03-flying.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop wing-1
  ```

## Gotchas

- In a live run the bird flies itself behind the title, so where it is when you begin differs from run to run. Assert changes (higher, faster, turned), never exact positions. A stepped run starts from the same place every time.
- Steering by moving the mouse needs pointer lock, which a headless browser refuses. Report it as not verified. The gamepad cannot be driven either.
- The title's words take 1.6 seconds of wall clock to leave. A `shot` straight after beginning still shows them fading. Go by `screen` in the state line, or `wait 1700` first.
- The bird has breath. Beating for much longer than three seconds winds it (a bar appears at the foot of the screen) and the speed stops rising.
- `yaw` is not wrapped: it keeps growing past 6.28 as the bird turns right.
- A dive ends near the ground. Start it from a height reading of 60 m or more, or climb first.
