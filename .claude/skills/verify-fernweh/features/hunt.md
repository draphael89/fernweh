# The hunt and the duel

The title's second button, `Hunt`, starts a mode in which you strike animals, eat them and wear their skins, and the world hunts you as what you wear. Its code is fetched only when asked for. With `duel=1` in the address another wizard is in the sky: a dark bird with a hundred health, as you have, whose stoop costs you health, shown by two bars and a mark that follows it.

## Sub-features

- `hunt-asleep` fetches none of the hunt's code until the hunt is asked for.
- `hunt-enter-button` loads the hunt and begins from the `Hunt` button.
- `hunt-enter-address` loads the hunt at boot from `?hunt` in the address, and begins from `Take wing`.
- `hunt-look-back` shows the view from the other side while Y is held.
- `hunt-loop` finds, strikes, eats, wears a skin, and escapes what comes for it.
- `duel-start` shows the other wizard, both health bars full, and its mark.
- `duel-blow` takes health from you when the other wizard's stoop lands, and shows it in your bar.
- `duel-rules` holds the fight to its rules: warning before a blow, a roll that saves you, a strike of your own, an end and a fresh start.

## How to get to it (user POV)

- Open the game and choose `Hunt`.
- Open the game with `?hunt` in the address and choose `Take wing`.
- Open the game with `?hunt=a&duel=1` in the address and choose `Take wing`.
- Open the game with `?duel=1` in the address and choose `Hunt`.
- In the hunt: G strikes, and held beside a body eats; Z wears the next skin; X goes plain; F throws off the skin and takes wing; Y held looks back.
- In the hunt, by mouse: the middle button strikes, the wheel wears the next skin, and on foot the left button strikes and eats, the side button goes plain, two right clicks throw off the skin, and the right button held looks back.
- In the hunt, by gamepad: X strikes and eats, the d-pad changes skins and looks back, B throws off the skin.

## Driving it with fernweh.mjs

Preconditions:

- A run that wakes over hunting country in seed 42, at the place the repository's own hunting bot starts, and `doctor` passes:

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch hunt-1 --query "at=3500,200,1500,0&quality=1"
  ```

- The launch line shows `"screen":"title","hunt":false`.

- **Asleep.** Before choosing anything, the hunt's handle is `undefined` and no file under `src/hunt/` has been fetched.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 eval "({ handle: typeof __fernweh.hunt, fetched: performance.getEntriesByType('resource').filter((r) => r.name.includes('/src/hunt/')).length })"
  ```

- **Enter by button.** Choose `Hunt`. The state line shows `"mode":"fly","screen":"world","hunt":true`. `info` gives a `hunt` part with `"form":"bird"`, `"wearing":null`, `"skins":[]` and `"eaten":0`, and files under `src/hunt/` have now been fetched.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 click '#hunt' , until "__fernweh.hunt && __fernweh.info().mode === 'fly'" , info , eval "performance.getEntriesByType('resource').filter((r) => r.name.includes('/src/hunt/')).length" , shot hunting
  ```

- **Look back.** Hold Y. `back` is true while it is held and the picture shows the bird from in front. Release it: `back` is false.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 down KeyY , ticks 30 , eval "__fernweh.hunt.info().back" , shot look-back , up KeyY , ticks 30 , eval "__fernweh.hunt.info().back"
  ```

- **Enter by address.** Load the page with `hunt` in the address. At the title the handle is already an `object`. Choose `Take wing`: the state line shows `"mode":"fly","hunt":true`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 reload "hunt&at=3500,200,1500,0&quality=1" , eval "typeof __fernweh.hunt" , click '#begin' , until "__fernweh.info().mode === 'fly'"
  ```

- **The whole loop.** This one is the repository's own bot, in a browser it starts and stops itself: it clicks `Hunt` with a real click and plays with real key events. It prints the story of the hunt, then seven lines that must each start `done` (`find`, `strike`, `eat`, `found`, `escape`, `change`, `beyond`), then the end state, whose `skins` holds a hare. It exits 0, and `set -o pipefail` keeps `tee` from hiding a failure. Keep its output as the proof.

  ```bash
  set -o pipefail; mkdir -p out/verify/hunt-1 && node tools/hunt-loop.mjs --via title | tee out/verify/hunt-1/hunt-loop.txt
  ```

- **Duel start.** Stop the first run and launch one with the other wizard. Begin. Within a few seconds `duel.state` is `fighting` with both wizards at 100, `#duel` has `show` true and reads `You` and `The other wizard`, both bars are `100%`, and `#rival` carries the class `show`. The picture shows two thin bars under the compass.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop hunt-1
  ```

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch duel-1 --query "hunt=a&duel=1&quality=1"
  ```

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 click '#begin' , until "__fernweh.hunt.duel.state === 'fighting'" , info , text '#duel' , eval "({ bars: [...document.querySelectorAll('#duel b')].map((b) => b.style.width), mark: document.getElementById('rival').className })" , shot duel
  ```

- **A blow lands.** Fly on without steering. The other wizard stoops and strikes. Your health is under 100, your bar (the first) is narrower than `100%`, and the last event is a `hit` by wizard 1 on wizard 0 with its damage. The picture shows the dark bird close and your bar shortened.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 until "__fernweh.hunt.duel.wizards[0].hp < 100" 120000 , eval "({ hp: __fernweh.hunt.duel.wizards.map((z) => Math.round(z.hp)), bars: [...document.querySelectorAll('#duel b')].map((b) => b.style.width), last: __fernweh.hunt.duel.events.at(-1) })" , shot blow
  ```

- **Duel by the button.** Load the page with `duel=1` alone and choose `Hunt`. The fight starts the same way: `duel.state` becomes `fighting`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 reload "duel=1&quality=1" , eval "typeof __fernweh.hunt" , click '#hunt' , until "__fernweh.hunt && __fernweh.hunt.duel && __fernweh.hunt.duel.state === 'fighting'" , text '#duel'
  ```

- **The rules.** The repository's judge for the duel, in browsers of its own. Fifteen rows must each start `ok`, the last line reads `15/15 rows ok`, and it exits 0.

  ```bash
  set -o pipefail; node tools/duel-check.mjs | tee out/verify/duel-1/duel-check.txt
  ```

- **Proof.** The `steps.jsonl` lines of both runs, `01-hunting.png` and `02-look-back.png` in `hunt-1`, `01-duel.png` and `02-blow.png` in `duel-1`, and the two saved outputs. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop duel-1
  ```

## Gotchas

- Striking, eating and wearing are not driven step by step here: catching an animal needs a pilot, and the helper has only `fly`. `hunt-loop` rests on the repository's bot, which uses real key events. Your own strike in the duel is not driven by keys at all: `duel-check` judges it by seating a bot through the debug handle. Say so in the report.
- Without a skin, G, Z and X change nothing you can read. Do not take their silence for a fault, or for proof.
- The mouse and gamepad ways into the hunt's verbs are not driven by this map. `node tools/hunt-feel.mjs` tries each verb from keyboard, mouse and pad through the page; report those entry points as not verified by this skill.
- The side mouse button goes plain only once the hunt is on. Before that it is the browser's Back: `mouse down side` at the title or in plain flight leaves the game, and `doctor` then shows the page as `about:blank`.
- `duel=1` alone changes nothing until the hunt starts, and there is no button for the duel itself.
- The `hunt` part of `info` and the `duel` part are `null` when that mode is off. A recipe that reads `__fernweh.hunt.duel` in a run without `duel=1` throws.
- The first blow comes about four seconds of game after beginning from the default start. In a live run on a busy machine that can be half a minute of wall clock.
- The other wizard leaves you alone on the ground. Set down and no blow will ever land.
- A lost duel ends with you taken and woken elsewhere, and the fight starts fresh at 100 and 100. An `until` on your health falling can then miss it: read `events` for what happened.
