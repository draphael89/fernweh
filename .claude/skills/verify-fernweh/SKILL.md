---
name: verify-fernweh
description: Launch the real Fernweh game (a no-build WebGL2 browser game) in its own headless browser, drive it with real clicks and keys, and capture proof of what happened (pictures, the words on screen, game state, saved files). Use when a change to Fernweh must be shown working in the running game (flight, the horse, the journal, photo mode, the hunt, the duel), or when asked to verify, prove, demo or screenshot Fernweh, rather than only run its checks. Its `prove-all` command runs every mapped feature and writes one report with pictures.
---

# Verify Fernweh

Fernweh is a static web page: `index.html` loads ES modules from `src/` and draws one WebGL2 canvas with a thin layer of HTML words over it. There is no build, no install and no backend. What a player touches is the page: a title with four buttons, then keys and the mouse.

This skill runs that page in a browser of its own and drives it as a player would. One helper does everything: `.claude/skills/verify-fernweh/fernweh.mjs`. The recipes for each feature are in [`features/`](features/README.md). Read that index before driving anything.

To prove one thing, follow Launch, Doctor, Drive and Cleanup below with the recipe for that feature. To prove everything the map covers in one go, skip to [Prove everything](#prove-everything).

Other surfaces exist and are not covered here: the Node judges in `tools/` (see Helpers), the lab pages `tools/lab.html` and `tools/hunt-model.html`, and the sound, which a headless browser cannot let you hear.

## Launch

Needs Node 22 or later and Playwright's headless shell (`npx playwright install chromium-headless-shell`, once per machine). Nothing else: no packages, no seed data, no migrations. The game's only store is the browser's localStorage, and every run starts on an empty profile.

```bash
node .claude/skills/verify-fernweh/fernweh.mjs launch <run> --query "quality=1"
```

`<run>` is a name you choose, used once (`wing-1`, `horse-2`). The command starts a file server for this checkout on a free port and a headless browser with the real GPU, opens the game, and returns only when it is usable: booted, the loading card gone and the curtain up. It then prints `launched "<run>" in N s`, the page address, the checkout and its commit, the evidence folder, and the first state, which shows `"screen":"title"`. Booting takes about 5 seconds on a quiet machine and up to two minutes on a busy one. If the browser or the page cannot start, `launch` says why, stops what it started and exits 1.

| Flag | Does |
|---|---|
| (none) | A **live** run: the game runs in real time from the title, as a player gets it. The world keeps moving between your calls. Use this unless you need the next row. |
| `--stepped` | Opens with `paused=1&mode=title`: game time passes only when you ask (`ticks`, `until`, `fly`), so the same steps give the same run every time. See Evidence for what a stepped run leaves out. |
| `--query "a=1&b=2"` | Anything for the address. The README's link options (`seed`, `time`, `compass`, `calm`, `reveal`, `music`, `quality`), plus `at=x,y,z,yaw` to wake somewhere else, `hunt` for the hunt and `hunt=a&duel=1` for the duel. |
| `--size 1280x720` | The window, and so the screenshots. |

Pass `quality=1` whenever a picture will be judged: without it the game lowers its resolution when frames are slow, and on a busy machine screenshots come out soft.

Teardown is `stop` (see Cleanup). Any number of runs can be up at once, from any number of worktrees: each has its own port, profile and evidence folder. Port 4377 belongs to `npm run play` and to `.claude/launch.json`; this skill never uses it, and you never drive or stop whatever is on it. One driver per run: do not send two `drive` calls to the same run at once.

## Doctor

```bash
node .claude/skills/verify-fernweh/fernweh.mjs doctor <run>
```

Read-only. Run it before the first `drive`, after editing any source file, and whenever something looks off. It prints one row per check and exits 1 if any row says `FAIL`:

| Row | Passes when |
|---|---|
| `server` | The server this run started is alive (matched by pid and command line). |
| `checkout` | `src/main.js` from the server is byte for byte this checkout's, so you are not looking at another worktree. |
| `browser` | The browser this run started is alive and is Playwright's headless shell, never the Chrome on the desk. |
| `page` | The page is this run's and the game finished booting. |
| `fresh` | No file under `src/` or `index.html` changed after the page loaded. A `FAIL` means you would be verifying old code: `drive <run> reload`. |
| `loop` | A live run's clock is running; a stepped run's is still. A stopped live run means something paused it: `drive <run> reload`. |
| `errors` | The page has thrown nothing and logged no error since it loaded. |
| `gpu`, `state`, `held` | For reading: the renderer, where the game is, and any key still down from an earlier call. |

## Drive

```bash
node .claude/skills/verify-fernweh/fernweh.mjs drive <run> <step> , <step> , <step>
```

Steps run in order, separated by a comma that stands alone between spaces. Each prints `ok` or `FAIL`; the first `FAIL` stops the rest and the command exits 1. Put a whole journey in one call: in a live run the world does not wait while you think. Quote every selector and expression (in zsh a bare `#begin` is a comment).

Steps that act, each a real input through the browser, never a call into the game:

| Step | Does |
|---|---|
| `click '<selector>' [left\|middle\|right]` | Waits until the element is the top thing under its own centre, then presses and releases the mouse there. |
| `press <Code>...` | Key down then up, for each code. |
| `down <Code>...` / `up <Code>...` | Holds and releases keys. A held key stays down between calls. |
| `mouse down\|up <left\|middle\|right\|side>` | A mouse button over the middle of the picture. `mouse wheel` turns the wheel once. |
| `drag <dx> <dy> [left\|middle\|right]` | Presses a button over the middle of the picture, moves it `dx` pixels across and `dy` down in small steps, and lets go. Needs no pointer lock. |
| `fly <x> <z> [within-m] [height]` | Steers the bird to a place with the arrow keys and Space, as a player would by eye, holding its height. Ends within 200 m unless told otherwise. |
| `ticks <n>` | Lets `n` ticks of game time pass. 120 ticks are one second. Works the same live and stepped. |
| `wait <ms>` | Waits on the wall clock. Only for things that run on it: fading words, a file being saved. |
| `until "<js>" [ms]` | Waits until the expression is true in the page (30 s unless told otherwise). |
| `reload ["query"]` | Loads the page again, with a new query if given. Releases every key. |

Steps that look, and the two that turn a look into a claim:

| Step | Gives |
|---|---|
| `text '<selector>'` | The element's words, whether it is hidden, whether it has the `show` class, and its opacity. |
| `info` | `__fernweh.info()`, plus the hunt's and the duel's state when they are on. |
| `eval "<js>"` | Any value from the page. |
| `shot <name> ["what an eye must find"]` | A PNG of the whole page, picture and words, as `NN-<name>.png`. With words after the name, the picture carries a claim only an eye can judge. |
| `downloaded [ms] ["what an eye must find"]` | Waits for a file the page saved, and gives its name, size and, for a PNG, its width and height as `png`. |
| `keep <name>` | Saves what the step before it saw, to compare with later as `kept.<name>`. It lasts for the life of the run. |
| `expect "<js>"` | Fails unless the expression is true in the page. It sees `last` (what the step before saw), `kept.<name>`, and `num(s)`, which reads the first number in a string such as `149 km/h`. It may only look: setters, writing to the game (`=`, `+=`, `++`) and anything that pauses the game are refused. |

Keys are `KeyboardEvent.code` names. The ones the game listens to:

| Code | In the game |
|---|---|
| `Enter`, `Space` | On the title: begin. `Space` in the air: beat the wings; on hooves: leap. `Enter` in photo mode: save. |
| `ArrowLeft` `ArrowRight` `ArrowUp` `ArrowDown`, or `KeyA` `KeyD` `KeyW` `KeyS` | Steer; up climbs, down sinks. On hooves `KeyW` runs and `KeyS` pulls up. |
| `ShiftLeft` or `ShiftRight` | Fold and dive; on hooves, spur. |
| `KeyQ`, `KeyE` | Roll aside. `KeyE` on hooves reads a stone. On foot in the hunt, dash aside. |
| `KeyF` | Change shape: set down as a horse (over open water, a dolphin), or take wing. |
| `KeyJ` or `Tab`, `KeyH`, `Escape` | Journal, help, close either. |
| `KeyP`, `BracketLeft`, `BracketRight` | Photo mode, and the sun back or on a quarter of an hour. |
| `KeyV`, `KeyN`, `KeyM`, `KeyI`, `Minus`, `Equal`, `KeyT` | View, compass, silence, invert pitch, picture scale, hurry the sun. |
| `KeyC`, `KeyR` | On hooves: creep, call. On the wing `KeyR` calls the world. As a dolphin: `KeyC` held looks around, `KeyR` sounds ahead. In the hunt: `KeyR` casts (Skybolt on the wing; on foot a spell or a worn beast's gift), `KeyC` wards. |
| `KeyG`, `KeyZ`, `KeyX`, `KeyY` | The hunt: strike or eat (on foot also a slash, at a gallop a trample), wear the next skin, go plain, look back. |

A claim is made in three moves: read, act, compare.

```bash
node .claude/skills/verify-fernweh/fernweh.mjs drive <run> text '#pace' , keep pace , down Space , ticks 360 , up Space , text '#pace' , expect "num(last.text) >= num(kept.pace.text) * 1.5"
```

`text` gives `{ text, hidden, show, opacity }`, `eval` gives `{ value }`, `info` gives the game's own account, and those are what `last` and `kept.<name>` hold. A failed `expect` prints the expression with the values it saw.

Handles that do not move: the title is `#title` with buttons `#begin` (Take wing), `#sea` (Enter the sea), `#hunt` (Hunt) and `#duel-btn` (Wizard Duel). The gauge is `#height` and `#pace`. Words that come and go are `#toast`, `#prompt`, `#found`, `#star`, `#region`, `#warn`, `#wake` and `#witness`. The sheets are `#journal` and `#keys` (help). Photo mode shows `#photo`. The duel shows `#duel` and `#rival`. Some words come in pairs since the game learned touch: a `.keys` part for a keyboard and a `.fingers` part for touch, which a desktop page hides (the title's line of controls, `#clue`, the help sheet's list, the journal's close, `#photo`). Read the `.keys` part.

The state line printed after each acting step reads: `tick`, `mode` (`title`, `fly`, `photo`), `form` (`bird`, `landing`, `human`, which is the horse, or `dolphin`), `pos`, `speed` in metres a second, `agl` (height over the ground), `screen` (`title`, `world`, `journal`, `help`, `photo`) and `hunt`.

### What may prove something, and what may not

- **Acting.** Only the acting steps above count as what a player did.
- **Looking.** `text`, `info`, `eval` of a read, `shot`, `downloaded`, `keep` and `expect` are observation. Use them freely.
- **Claiming.** A step proves something only when an `expect` or an `until` could have failed. A picture proves something only to whoever looks at it: give it words (`shot held "no gauge and no compass"`) and report it as judged by eye, or not yet judged.
- **Arranging.** Set a scene through the address, at `launch` or `reload`: `seed`, `time`, `at=x,y,z,yaw`. That is where a player with that link would start.
- **Never the action under proof.** The debug handle's setters skip the path a player takes: `__fernweh.teleport`, `setMode`, `setTime`, `begin`, `openSheet`, `walk`, `visit`, `input.hold` / `tap` / `release`, the hands under `debug.input` (`press`, `steer`, `look`, `key`, `letGo`, `clear`) and `debug.touch.update`, and the duel's `drive` / `place` / `reset`. `eval` allows them, and writes to the game, but marks the step `"arranged": true` in the log and says so. A journey whose decisive step is one of these proves nothing about the player's path.
- **Never in a live run.** `__fernweh.capture`, `step`, `tick`, `frame`, `bench` and `pause` stop the game's clock. `eval` refuses them in a live run. Use `ticks` and `shot`.

## Evidence

Everything goes to `out/verify/<run>/` in this checkout (`out/` is git-ignored), and stays there after `stop`:

- `steps.jsonl`: one line per step with the time, the step as typed, its result, and for acting steps the state it left. Launch, doctor and stop are in it too. This is the record of action and result.
- `NN-<name>.png`: the pictures, numbered in the order taken.
- `downloads/`: files the game itself saved (photo mode's PNG).
- `<name>.txt`: what a judge run with `judge` printed.
- `instance.json`: what ran, from which checkout and commit, and when it stopped.

Set `FERNWEH_VERIFY_OUT` to put runs somewhere else.

What a proof needs here:

- **The player's path.** Start at the title unless the feature is about the address. Begin with `click '#begin'`, `click '#hunt'`, `click '#duel-btn'`, or `press Enter`. Act with keys and the mouse.
- **Action and result.** Look before and after: a gauge reading before a wingbeat and after it, not only a final picture. Keep both in one `drive` call so the log holds them together.
- **Two witnesses.** Pair what a player sees (`text`, `shot`) with what the game holds (`info`). Neither alone is enough: words can lag the game, and state can change with nothing drawn.
- **Side effects.** Check them where they land: localStorage for what the game remembers (`eval "Object.keys(localStorage)"`; wonders found are under `fernweh:<seed>`), `downloads/` for the photograph, and `performance.getEntriesByType('resource')` for what was fetched (the hunt's code must not load before it is asked for).
- **No mocks.** Nothing outside the page exists to mock. The music is local files.
- **Every entry point the map lists.** If you cannot drive one, report it as not verified with the reason. Do not count it as covered by another.

A stepped run is the nearest thing here to a dry run, so know what it leaves out. Observed while this skill was built: a stepped run writes nothing to localStorage where a live run writes the found wonder under `fernweh:42`, and its gauge is redrawn only when the helper asks (it does, after `ticks`, `until` and `fly`). Read from `src/main.js`, not separately observed: no sound updates, no drifting on the wind after 45 idle seconds, no change of picture scale, and no curtain at the start. Anything about remembering, sound, idling or the first seconds needs a live run.

## Prove everything

```bash
node .claude/skills/verify-fernweh/fernweh.mjs prove-all
```

Runs every recipe in `features/` exactly as written, each in runs of its own, and writes one report. Name features to run only those (`prove-all photo horse`). It takes three and a half to four and a half minutes on a quiet machine and has taken twenty-three on a busy one, which is longer than most tool timeouts: run it in the background.

What it does, in order:

1. **Reads the map and refuses a broken one.** Every sub-feature must be proved by a step or declared not driven, every step that claims one must hold a check that can fail, and the index must list every file. `prove-all --check` does only this and runs nothing.
2. **Runs each recipe's commands**, launch first. Every run a recipe launches is checked with `doctor` before it is driven; a run that is not worth driving ends that feature.
3. **Judges each step by its checks**, not by whether its commands ran. The first failed step ends its feature, and the steps after it are reported as not reached, never as passed or failed. The other features still run.
4. **Stops every run it started**, whether the recipe got as far as its own `stop` or not.
5. **Writes the report** at the start and again after every step, so a pass that is cut off or killed still leaves one.

It prints one line per step as it goes, then the totals, then every picture that needs an eye. It exits 1 if anything failed or was not reached. `--verbose` also prints what each command printed.

Each sub-feature ends as one of five:

| Result | Means |
|---|---|
| `pass` | A real click or key was followed by a check that could have failed, and did not. |
| `FAIL` | A check failed, or a command did. The report shows the expression and the values it saw. |
| `not reached` | An earlier step of the same feature failed, or the pass was cut off. Nothing is known. |
| `by eye` | Its steps ran and its only claims are on pictures. Nobody has judged it until someone looks. |
| `not driven` | The helper cannot do what a player would. The reason is beside it. |

A pass is good when nothing is `FAIL` or `not reached` and you have looked at every picture listed under `by eye`. Report `not driven` rows as not verified, and what the report lists as not in the map as not covered at all.

Everything from one pass is in one folder, `out/verify/prove-<month><day>-<hour><minute>/`:

- `report.html`: the page for a person. Totals, the pictures that need an eye, then each feature with its rows, its steps, what each step saw, and its pictures.
- `report.json`: the same for a program.
- One folder per run, as in Evidence below.

If the pass is cut off by a signal it can hear (Ctrl-C, a polite timeout), it stops its runs, marks the report as cut off, reports the step in hand and everything after it as not reached, and exits 130. If it is killed outright, nothing is stopped: the report still reads `Still running.` with what had been judged so far, `list` shows the pass's runs as `prove-…/<run>`, and `stop prove-…` stops them all.

## Cleanup

```bash
node .claude/skills/verify-fernweh/fernweh.mjs stop <run>
```

Stops the browser and the server this run started, and only those: each is matched by its recorded pid and by the run's scratch folder in its command line. Then it removes the scratch folder (the browser profile and the server log, in the system temp folder) and lists the evidence it kept. Run it after every run, including one that failed.

```bash
node .claude/skills/verify-fernweh/fernweh.mjs list
```

Shows every run in this checkout and whether it is still up, those inside a pass of `prove-all` as `<pass>/<run>`. Use it after a command was cut off (a tool timeout kills the helper, not the game) to find what to stop. `stop <pass>` stops every run of that pass.

Never stop browsers by name. Other sessions on this machine run their own `chrome-headless-shell` processes, often dozens.

## Helpers

`fernweh.mjs` is the only script to run. With no arguments it prints its usage. `prove.mjs` beside it holds `prove-all` and is reached through `fernweh.mjs prove-all`, never by itself.

```bash
node .claude/skills/verify-fernweh/fernweh.mjs judge <run> <name> -- <command...>
```

Runs one of the repository's own judges from the checkout's root, prints what it prints, keeps that as `<name>.txt` beside the run's other evidence, writes a line in `steps.jsonl`, and exits with the judge's own status. The run only lends its folder: it may be up or stopped. Use it in a recipe in place of a pipe into `tee`, which hides a failure.

The repository's own judges run the same game through `tools/browser.mjs`, each in a browser it starts and stops itself. They are regression checks to run beside a proof, not in place of one: most act through the debug handle (`input.script`, `teleport`), not through keys.

| Command | Judges | Takes |
|---|---|---|
| `npm run check` | Eight claims about flight, discovery, rings, collision and the streamed terrain, each with a control that must fail. | about 3 min |
| `node tools/hunt-loop.mjs --via title` | One whole hunt (find, strike, eat, wear, escape) by a bot with real key events, after a real click on Hunt. | under 1 min |
| `node tools/duel-check.mjs` | The duel's rules, fifteen rows. | about 1 min |
| `npm run check:music` | The music, rendered offline. | 2 to 7 min |

## Things that will waste a run

- **Game time is not wall time.** On a busy machine a live game runs at half speed or less. Count `ticks` or wait with `until`. Never `wait` for the game.
- **Leave a live bird alone for 45 seconds of game and the wind takes it** (it flies itself). Any key press takes it back.
- **On hooves you are prey.** For 60 seconds after beginning nothing hunts you. After that wolves and bears can take you, and being taken moves you kilometres away and writes `Taken` in the journal.
- **Words fade on the wall clock.** `#toast` lasts 2.4 s, `#warn` 3.4 s, `#region` 5.2 s, `#wake` 6.5 s, `#found` 8 s, `#witness` 9 s. Read or shoot them in the same call as the step that caused them. `text` gives the words even after they fade; `show` says whether they are up.
- **The title takes 1.6 seconds of wall clock to leave** (it fades for 1.4, then is hidden). A picture taken sooner after beginning shows its words over the game. Put `wait 1700` before the `shot`.
- **A change of shape hides the traveller for a moment** in a burst of dust, leaves and feathers. A picture meant to show the horse comes two seconds of game after `form` reads `human`.
- **The horse is called `human`** in `form`, and `landing` is the glide down between bird and horse.
- **`at=` moves the landmarks.** The four home wonders are laid out from where you wake. With `at=` they are other wonders in other places. Fly to a landmark from the default start.
- **A held key outlives the call.** If a `drive` call is cut off mid-journey, `doctor` lists what is still down. Release it with `up`.
- **The side mouse button is the browser's Back, except in the hunt.** Outside the hunt `mouse down side` leaves the game, and `doctor` then shows the page as `about:blank`. `reload` brings the game back.
- **Mouse steering and the gamepad cannot be driven.** A headless browser refuses pointer lock, which the mouse needs to steer the bird, and to look around on hooves with no button held, and there is no gamepad. Report these as not verified. Mouse buttons, the wheel and `drag` do work: a drag turns the view in photo mode, and with the left button turns the head on hooves.
- **A key held when the game begins is spent.** Beginning, and opening or closing the journal, lets go of every key: one still held does nothing until it is released and pressed again. `down Space` to begin, then `ticks`, beats no wing.
- **Frame times mean nothing here.** Other sessions share this GPU. Use `npm run bench` on a quiet machine for cost.
