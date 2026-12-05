# Fernweh verification map

This folder is the maintained source for verifying what a player can do in Fernweh. Read this page first, then use the matching feature file as the recipe. The helper and its steps are described in [`../SKILL.md`](../SKILL.md).

## Baseline preconditions

- Work from the root of the checkout you are verifying. The helper serves the checkout it lives in.
- Launch a run of your own for each journey: `node .claude/skills/verify-fernweh/fernweh.mjs launch <run> --query "quality=1"`. Each feature file gives the exact query it needs.
- A run's name is used once. The recipes use names ending in `-1`; if a name is taken, raise the number and use the new name in every command of that recipe.
- Run `node .claude/skills/verify-fernweh/fernweh.mjs doctor <run>` and require every row to pass before driving.
- The world is seed 42 unless a recipe says otherwise. Places are given in the game's metres (`x`, `z`).
- Never drive an instance this run did not start. Port 4377 is the player's own.

## Driving conventions

- Every command is literal. Keep the quotes: selectors and expressions need them.
- One journey, one `drive` call where a recipe shows one. A live world moves between calls.
- Act only with `click`, `press`, `down`, `up`, `mouse` and `fly`. Look with `text`, `info`, `eval` and `shot`.
- Count game time in `ticks` (120 a second) or wait with `until`. `wait` is only for the wall clock.
- A recipe works live and stepped unless its preconditions name one.
- Stop the run when the journey ends, passed or failed: `node .claude/skills/verify-fernweh/fernweh.mjs stop <run>`.

## Proof and skip reporting

- A proof is the lines of `out/verify/<run>/steps.jsonl` for the journey, plus the pictures it names.
- Show the reading before the action and the reading after it. A final picture alone is not proof.
- Pair what is on screen (`text`, `shot`) with what the game holds (`info`).
- Record the sub-feature ID and the entry point used with each result.
- An entry point you could not drive is reported as not verified, with the command you tried and why it could not work. It is never counted as covered by another entry point.
- If a journey fails because the world lacks something it needs, report the failure and add the reason to that file's Gotchas. Do not weaken the journey.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on what the player sees. It then has exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line each.
2. `How to get to it (user POV)` lists every way a player reaches it.
3. `Driving it with fernweh.mjs` starts with `Preconditions:` and pairs each player action with an exact command and what must be observed.
4. `Gotchas` lists what can waste or spoil a run.

Keep implementation out of the map. Name only player paths, stable handles, the state needed, commands and what is observed.

## Features

- [Take wing](./take-wing.md): the title, beginning by button or key, and flying with keys and mouse buttons.
- [The horse](./horse.md): setting down from low and from high, pulling out, running, pulling up, and taking wing again.
- [Journal and discovery](./journal.md): the journal and help sheets, finding a wonder, and what is remembered after a reload.
- [Photo mode](./photo.md): holding the moment, turning the sun, saving a PNG, and flying on.
- [The hunt and the duel](./hunt.md): entering the hunt by button and by address, looking back, the whole hunting loop, and the other wizard.

## Not mapped yet

These are in the game and have no recipe. A proof that needs one of them should add it here first.

- Rolling aside (Q, E), hurrying the sun (T), the view (V), the compass (N), silence (M), inverting pitch (I), and the picture scale (`-`, `=`).
- On hooves: leaping, creeping, calling, and reading a standing stone.
- Wind rings, the tailwind, and the smaller places (lights, leaf columns, spouts, singing rings).
- The living world's stories, being taken, the standing stones' secret, and the sleeper.
- The link options `time`, `compass`, `calm` and `music`, and other seeds.
- Sound and music. A headless browser is muted; `npm run check:music` judges the music offline.
