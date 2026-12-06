# Take wing

The game opens on a title of four buttons, with the bird held in flight over the water behind it. Beginning takes the title away, shows a gauge with height and speed, and puts the bird in the player's hands: beating climbs and speeds up, steering turns, folding dives.

## Sub-features

- `wing-title` shows the name, the buttons `Take wing`, `Enter the sea`, `Hunt` and `Wizard Duel`, and the bird held in flight behind them.
- `wing-begin-button` begins from the `Take wing` button.
- `wing-begin-key` begins from Enter or Space on the title, and the key that begins does not also beat the wings.
- `wing-gauge` shows height in metres and speed in km/h once flying, and not before.
- `wing-beat` beats the wings on Space: one short beat speeds the bird.
- `wing-sprint` deepens into a sprint while Space stays held: far faster, and higher.
- `wing-steer` turns right and left, climbs and sinks, on the arrow keys.
- `wing-dive` folds the wings and dives on Shift.
- `wing-mouse-buttons` beats on the left mouse button and dives on the right.
- `wing-mouse-steer` steers by moving the mouse.
- `wing-gamepad` flies from a gamepad: left stick steers, right trigger beats, left trigger dives.

## How to get to it (user POV)

- Open the game and choose `Take wing`.
- Open the game and press Enter or Space.
- In the air, beat with Space or the left mouse button, and keep it held to sprint.
- In the air, steer with the arrow keys or W A S D, or by moving the mouse.
- In the air, dive with Shift or the right mouse button.
- A gamepad: left stick steers, right trigger beats, left trigger dives.

## Driving it with fernweh.mjs

Preconditions:

- A run launched from the title, live or stepped. Its launch line shows `"screen":"title"`, and `doctor` passes.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch wing-1 --query "quality=1"
  ```

- **Title** (`wing-title`). Look before touching anything. The name reads `Fernweh`, the four buttons read `Take wing`, `Enter the sea`, `Hunt` and `Wizard Duel`, the gauge is hidden, and the bird holds its place: over a second of game it moves less than a metre. The title holds the world still until you begin.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 expect "__fernweh.info().mode === 'title'" , text '#title h1' , expect "last.text === 'Fernweh' && !last.hidden" , text '#begin' , expect "last.text === 'Take wing'" , text '#sea' , expect "last.text === 'Enter the sea'" , text '#hunt' , expect "last.text === 'Hunt'" , text '#duel-btn' , expect "last.text === 'Wizard Duel'" , text '#height' , expect "last.hidden" , eval "__fernweh.info().pos" , keep before , ticks 120 , expect "Math.hypot(__fernweh.info().pos[0] - kept.before.value[0], __fernweh.info().pos[2] - kept.before.value[2]) < 1" , shot title "the name Fernweh and four buttons over the world, and to the right of them the bird in flight, pale against the sun on the water"
  ```

- **Begin by button** (`wing-begin-button`, `wing-gauge`). Choose `Take wing`. The game goes from `title` to `fly`, the title is on its way out, and the gauge shows a height in metres and a speed in km/h.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , expect "document.getElementById('title').classList.contains('gone')" , text '#height' , expect "!last.hidden && last.text.endsWith(' m') && num(last.text) > 0" , text '#pace' , expect "!last.hidden && last.text.endsWith(' km/h') && num(last.text) > 0"
  ```

- **Beat with Space** (`wing-beat`). Read `#pace`. Hold Space for a fifth of a second of game and release, which is far too short for the sprint to begin. `#pace` reads at least 5 km/h more, and the game's `sprint` is still 0.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 text '#pace' , keep pace , down Space , ticks 24 , up Space , text '#pace' , expect "num(last.text) >= num(kept.pace.text) + 5" , expect "__fernweh.debug.flight.state.sprint === 0"
  ```

- **Sprint** (`wing-sprint`). Hold Space for three seconds of game. The gauge reads at least 10 m higher and at least half again as fast as before, and while it was held the `sprint` was on.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 text '#height' , keep height , text '#pace' , keep pace , down Space , ticks 360 , expect "__fernweh.debug.flight.state.sprint > 0.9" , up Space , text '#height' , expect "num(last.text) >= num(kept.height.text) + 10" , text '#pace' , expect "num(last.text) >= num(kept.pace.text) * 1.5" , shot beaten
  ```

- **Steer** (`wing-steer`). Hold each arrow for a second of game, reading before and after. Right: `yaw` grows by 0.4 or more. Left for a second and a half: `yaw` falls below where it stood. Up: `pitch` rises by 0.4 or more. Down: `pitch` falls by 0.4 or more.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 eval "__fernweh.info().yaw" , keep yaw , down ArrowRight , ticks 120 , up ArrowRight , expect "__fernweh.info().yaw >= kept.yaw.value + 0.4" , ticks 60 , eval "__fernweh.info().yaw" , keep yaw , down ArrowLeft , ticks 180 , up ArrowLeft , expect "__fernweh.info().yaw < kept.yaw.value" , eval "__fernweh.info().pitch" , keep pitch , down ArrowUp , ticks 120 , up ArrowUp , expect "__fernweh.info().pitch >= kept.pitch.value + 0.4" , eval "__fernweh.info().pitch" , keep pitch , down ArrowDown , ticks 120 , up ArrowDown , expect "__fernweh.info().pitch <= kept.pitch.value - 0.4"
  ```

- **Dive with Shift** (`wing-dive`). Climb back to a safe height first. The wings are open (`tuck` under 0.1). Hold Shift for a second and a half and read while it is held: `tuck` is over 0.9 and `pitch` is below zero. Release, and two seconds later the wings are open again.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 down Space ArrowUp , ticks 240 , up Space ArrowUp , ticks 120 , expect "__fernweh.debug.flight.state.tuck < 0.1 && __fernweh.debug.traveller.body().agl > 60" , down ShiftLeft , ticks 180 , expect "__fernweh.debug.flight.state.tuck > 0.9 && __fernweh.info().pitch < 0" , up ShiftLeft , ticks 240 , expect "__fernweh.debug.flight.state.tuck < 0.1"
  ```

- **Beat and dive with the mouse** (`wing-mouse-buttons`). Hold the left button for two seconds: the wings beat the whole time (`beating` counts the seconds, `flapEffort` is near 1). Release: the beating stops. Then hold the right button for a second and a half: `tuck` is over 0.9 while it is held.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 expect "__fernweh.debug.flight.state.beating === 0" , mouse down left , ticks 240 , expect "__fernweh.debug.flight.state.beating > 1.5 && __fernweh.debug.flight.state.flapEffort > 0.8" , mouse up left , ticks 60 , expect "__fernweh.debug.flight.state.beating === 0" , mouse down right , ticks 180 , expect "__fernweh.debug.flight.state.tuck > 0.9" , mouse up right , shot flying
  ```

- **Begin by key** (`wing-begin-key`). Load the title again and press Enter, then again and hold Space down. Each time the game goes from `title` to `fly`. The Space that began is spent: half a second later, still held, it has not beaten the wings (`beating` is 0).

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive wing-1 reload , expect "__fernweh.info().mode === 'title'" , press Enter , until "__fernweh.info().mode === 'fly'" 5000 , reload , expect "__fernweh.info().mode === 'title'" , down Space , until "__fernweh.info().mode === 'fly'" 5000 , ticks 60 , expect "__fernweh.debug.flight.state.beating === 0" , up Space
  ```

- **Not driven** (`wing-mouse-steer`). Steering by moving the mouse needs pointer lock, which a headless browser refuses.
- **Not driven** (`wing-gamepad`). There is no gamepad to drive.

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-title.png`, `02-beaten.png` and `03-flying.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop wing-1
  ```

## Gotchas

- The title holds the world still, so every run from the same address begins from the same place. After that a live run's timing differs from run to run: assert changes (higher, faster, turned), never exact positions.
- The title's words take 1.6 seconds of wall clock to leave. A `shot` straight after beginning still shows them fading. Go by `mode`, or `wait 1700` first.
- A beat held for a little over half a second becomes a sprint, and the sprint adds far more speed than the beat. A long hold therefore says nothing about the beat itself: `Beat with Space` holds for 0.2 seconds, which adds 10 to 19 km/h, where a beat with no thrust adds nothing.
- On a busy machine the game can run more ticks than `ticks` asked for before the key is released: 63 for 48 has been seen. The sprint needs 66 ticks of holding, so keep a short beat far below that.
- The bird has breath. Sprinting for much longer than three seconds winds it (a bar appears at the foot of the screen) and the speed stops rising.
- The bird keeps banking for a moment after a turn key is released, so `yaw` goes on changing. Read it again before the next turn, as the recipe does.
- `yaw` is not wrapped: it keeps growing past 6.28 as the bird turns right.
- A dive ends near the ground. Start it from 60 m or more over the ground, or climb first.
- On the title, Enter and Space begin only while no button has the focus. After a Tab they press the focused button instead.
