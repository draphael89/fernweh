# Fernweh verification map

This folder is the maintained source for verifying what a player can do in Fernweh. Read this page first, then use the matching feature file as the recipe. The helper and its steps are described in [`../SKILL.md`](../SKILL.md).

To run every recipe here and get one report, use `node .claude/skills/verify-fernweh/fernweh.mjs prove-all`. To check that this map holds together without running anything, add `--check`.

## Baseline preconditions

- Work from the root of the checkout you are verifying. The helper serves the checkout it lives in.
- Launch a run of your own for each journey: `node .claude/skills/verify-fernweh/fernweh.mjs launch <run> --query "quality=1"`. Each feature file gives the exact query it needs.
- A run's name is used once. The recipes use names ending in `-1`; when you run one by hand and the name is taken, raise the number and use the new name in every command of that recipe. `prove-all` needs no renaming: it keeps each pass's runs in a folder of their own.
- Run `node .claude/skills/verify-fernweh/fernweh.mjs doctor <run>` and require every row to pass before driving. `prove-all` does this for every run a recipe launches.
- The world is seed 42 unless a recipe says otherwise. Places are given in the game's metres (`x`, `z`).
- Never drive an instance this run did not start. Port 4377 is the player's own.

## Driving conventions

- Every command is literal. Keep the quotes: selectors and expressions need them.
- One journey, one `drive` call where a recipe shows one. A live world moves between calls.
- Act only with `click`, `press`, `down`, `up`, `mouse`, `drag` and `fly`. Look with `text`, `info`, `eval` and `shot`.
- State every claim as a check that can fail: `expect "<js>"`, or `until "<js>"` when the game needs time to get there. Read before the action with `keep <name>`, and compare after it.
- A claim only an eye can judge goes on its picture: `shot <name> "what the picture must show"`. It is reported as `by eye`, never as passed.
- Count game time in `ticks` (120 a second) or wait with `until`. `wait` is only for the wall clock.
- A recipe works live and stepped unless its preconditions name one.
- Stop the run when the journey ends, passed or failed: `node .claude/skills/verify-fernweh/fernweh.mjs stop <run>`.

## Proof and skip reporting

- A proof is the lines of `out/verify/<run>/steps.jsonl` for the journey, plus the pictures it names. From `prove-all` it is the pass's `report.html` and the runs beside it.
- Show the reading before the action and the reading after it. A final picture alone is not proof.
- Pair what is on screen (`text`, `shot`) with what the game holds (`info`).
- Record the sub-feature ID and the entry point used with each result.
- An entry point you could not drive is reported as not verified, with why it could not work. It is never counted as covered by another entry point. In a feature file it is a `Not driven` step, and `prove-all` reports it as `not driven`.
- Look at every picture reported as `by eye` before calling a pass good. No check has judged it.
- If a journey fails because the world lacks something it needs, report the failure and add the reason to that file's Gotchas. Do not weaken the journey.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on what the player sees. It then has exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line each: `` - `wing-beat` beats the wings on Space ``. An ID belongs to one file.
2. `How to get to it (user POV)` lists every way a player reaches it.
3. `Driving it with fernweh.mjs` starts with `Preconditions:`, whose bullets hold the launch command. Then come the steps, one bullet each, with their commands indented under them in `bash` blocks.
4. `Gotchas` lists what can waste or spoil a run.

A step is one of three kinds, told apart by its first line:

- ``- **Beat with Space** (`wing-beat`). Hold Space…`` proves the sub-features in the brackets. Its commands must hold at least one `expect`, `until`, `judge`, or `shot` with words for an eye.
- ``- **Not driven** (`wing-gamepad`). There is no gamepad…`` declares what the helper cannot do, with the reason, and has no commands.
- `- **Proof.** …` has no brackets. It proves nothing by itself: use it for the closing `stop`.

Every ID under `Sub-features` must be proved by a step or declared not driven, and not both. `prove-all` refuses to run a map that breaks any of this, and says which line is at fault.

Keep implementation out of the map. Name only player paths, stable handles, the state needed, commands and what is observed.

## Features

- [Take wing](./take-wing.md): the title, beginning by button or key, beating and sprinting, and flying with keys and mouse buttons.
- [The horse](./horse.md): setting down from low and from high, pulling out, looking around by dragging, running, pulling up, and taking wing again.
- [Journal and discovery](./journal.md): the journal and help sheets and the stillness under them, finding a wonder, and what is remembered after a reload.
- [Photo mode](./photo.md): holding the moment, turning the sun, looking around by dragging, saving a PNG, and flying on.
- [The hunt and the duel](./hunt.md): entering the hunt by button and by address, looking back, the whole hunting loop, and the other wizard, met by address or by the `Wizard Duel` button.

## Not mapped yet

These are in the game and have no recipe. A proof that needs one of them should add it here first.

- The sea: `Enter the sea` on the title, plunging in with F over open water, the dolphin (swimming, diving, looking around with C, sounding with R), the depths, the sea ice and its leads, the wonders and creatures of the sea bed, and the journal's seabed chart and soundings. The repository's own judges for it are the `tools/*-check.mjs` scripts that came with the sea: `undersea-check`, `swim-controller-check`, `swim-look-check`, `echo-check`, `dive-chart-check`, `sea-sites-check` and more.
- Rolling aside (Q, E), hurrying the sun (T), the view (V), the compass (N), silence (M), inverting pitch (I), and the picture scale (`-`, `=`).
- On the wing: calling the world with R, the slingshot out of a fast dive, and the lift beside the Sky Whale.
- Choosing on the title with a gamepad's d-pad or left stick.
- Playing by touch on a phone or tablet: the left thumb steering, the named buttons under the right (`Beat`, `Dive`, `Land`; `Spur`, `Leap`, `Creep`, `Call`, `Fly`, `Read`), dragging and flicking on the right, the menu behind the three bars (`#menu`), and the photo line's buttons. The helper sends no touches; the repository's own judge is `node tools/touch.mjs`.
- On hooves: spurring (Shift), leaping and the surge of landing a leap downhill, creeping, calling, and reading a standing stone.
- In the hunt and the duel: the spells (on the wing R's Skybolt and C's Gale Ward; on foot G's slash, R's Starfire Nova or a worn beast's gift, and Q and E dashing aside), the Riposte after a well-timed roll, the other wizard's Ember Fury, its ranks and the rematch, the ground duel R calls on foot, and the Sun-Reader's walk, run and song.
- Wind rings, the tailwind, and the smaller places (lights, leaf columns, spouts, singing rings).
- The living world's stories, being taken, the standing stones' secret, and the sleeper.
- The journal's newer parts: the coast surveyed and the route flown on its chart, the gathered stars and the places also found, `Witnessed`, `Signs`, and `Lands crossed`.
- The link options `time`, `compass`, `calm`, `reveal`, `perf` and `music`, and other seeds.
- Sound and music. A headless browser is muted; `npm run check:music` judges the music offline.
