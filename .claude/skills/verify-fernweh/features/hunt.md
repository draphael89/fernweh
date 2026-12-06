# The hunt and the duel

The title's `Hunt` button starts a mode in which you strike animals, eat them and wear their skins, and the world hunts you as what you wear. Its code is fetched only when asked for. The `Wizard Duel` button, or `duel=1` in the address, puts another wizard in the sky: a dark bird named for its rank, with a hundred health, as you have, whose stoop costs you health, shown by two bars and a mark that follows it.

## Sub-features

- `hunt-asleep` fetches none of the hunt's code until the hunt is asked for.
- `hunt-enter-button` loads the hunt and begins from the `Hunt` button.
- `hunt-enter-address` loads the hunt at boot from `?hunt` in the address, and begins from `Take wing`.
- `hunt-look-back` shows the view from the other side while Y is held.
- `hunt-loop` finds, strikes, eats, wears a skin, and escapes what comes for it, by keys.
- `duel-start` shows the other wizard, both health bars full, and its mark, by address, by the `Hunt` button, and by the `Wizard Duel` button.
- `duel-blow` takes health from you when the other wizard's stoop lands, and shows it in your bar.
- `duel-rules` holds the fight to its rules: warning before a blow, a roll that saves you, a strike of your own, an end and a fresh start.
- `hunt-mouse` reaches the hunt's verbs by mouse: strike, wear, go plain, throw off the skin, look back.
- `hunt-gamepad` reaches the hunt's verbs from a gamepad.

## How to get to it (user POV)

- Open the game and choose `Hunt`.
- Open the game with `?hunt` in the address and choose `Take wing`.
- Open the game with `?hunt=a&duel=1` in the address and choose `Take wing`.
- Open the game with `?duel=1` in the address and choose `Hunt`.
- Open the game and choose `Wizard Duel`.
- In the hunt: G strikes, and held beside a body eats; Z wears the next skin; X goes plain; F throws off the skin and takes wing; Y held looks back.
- In the hunt, by mouse: the middle button strikes, the wheel wears the next skin, and on foot the left button strikes and eats, the side button goes plain, two right clicks throw off the skin, and the right button held looks back.
- In the hunt, by gamepad: X strikes and eats, the d-pad changes skins and looks back, B throws off the skin.

## Driving it with fernweh.mjs

Preconditions:

- A run that wakes over hunting country in seed 42, at the place the repository's own hunting bot starts, and `doctor` passes. Its launch line shows `"screen":"title","hunt":false`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch hunt-1 --query "at=3500,200,1500,0&quality=1"
  ```

- **Asleep** (`hunt-asleep`). Before choosing anything, the hunt's handle is `undefined` and no file under `src/hunt/` has been fetched.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 expect "__fernweh.info().mode === 'title' && typeof __fernweh.hunt === 'undefined'" , expect "performance.getEntriesByType('resource').filter((r) => r.name.includes('/src/hunt/')).length === 0"
  ```

- **Enter by button** (`hunt-enter-button`). Choose `Hunt`. The game is in `fly` with the hunt on: a plain bird, wearing nothing, with no skins and nothing eaten. Files under `src/hunt/` have now been fetched.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 click '#hunt' , until "__fernweh.hunt && __fernweh.info().mode === 'fly'" 20000 , info , expect "last.hunt.form === 'bird' && last.hunt.wearing === null && last.hunt.skins.length === 0 && last.hunt.eaten === 0" , expect "performance.getEntriesByType('resource').filter((r) => r.name.includes('/src/hunt/')).length > 0" , wait 1700 , shot hunting
  ```

- **Look back** (`hunt-look-back`). Hold Y. `back` is true while it is held and false again after it is released.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 expect "__fernweh.hunt.info().back === false" , down KeyY , ticks 30 , expect "__fernweh.hunt.info().back === true" , shot look-back "the bird seen from in front, flying toward the viewer" , up KeyY , ticks 30 , expect "__fernweh.hunt.info().back === false"
  ```

- **Enter by address** (`hunt-enter-address`). Load the page with `hunt` in the address. At the title the handle is already there. Choose `Take wing`: the game is in `fly` with the hunt on.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive hunt-1 reload "hunt&at=3500,200,1500,0&quality=1" , expect "__fernweh.info().mode === 'title' && typeof __fernweh.hunt === 'object'" , click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , info , expect "last.hunt.form === 'bird'"
  ```

- **The whole loop** (`hunt-loop`). This one is the repository's own bot, in a browser it starts and stops itself: it clicks `Hunt` with a real click and plays with real key events. It prints the story of the hunt, then seven lines that must each start `done` (`find`, `strike`, `eat`, `found`, `escape`, `change`, `beyond`), and exits 0 only if they all do. `judge` keeps its output with the run and passes its verdict on.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs judge hunt-1 hunt-loop -- node tools/hunt-loop.mjs --via title
  ```

- **Duel start** (`duel-start`). Stop the first run and launch one with the other wizard. Begin. At once the fight is on with both wizards at 100, both bars are `100%`, and `#duel` and the mark `#rival` are up. The words read `You` and the other wizard's name, which every run, starting on an empty profile, meets as `The Ash-Wing`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop hunt-1
  ```

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch duel-1 --query "hunt=a&duel=1&quality=1"
  ```

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 click '#begin' , until "__fernweh.hunt.duel.state === 'fighting'" 5000 , expect "__fernweh.hunt.duel.wizards.every((z) => z.hp === 100) && [...document.querySelectorAll('#duel b')].every((b) => b.style.width === '100%') && document.getElementById('duel').classList.contains('show') && document.getElementById('rival').classList.contains('show')" , text '#duel' , expect "last.text.includes('You') && last.text.includes('The Ash-Wing')" , shot duel
  ```

- **A blow lands** (`duel-blow`). Fly on without steering. The other wizard stoops and strikes. Your health is under 100, the fight's record holds a `hit` by wizard 1 on wizard 0, and your bar, the first, is narrower than `100%` while the other is still full.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 until "__fernweh.hunt.duel.wizards[0].hp < 100" 120000 , expect "__fernweh.hunt.duel.events.some((e) => e.type === 'hit' && e.by === 1 && e.on === 0 && e.damage > 0)" , ticks 24 , expect "parseFloat(document.querySelectorAll('#duel b')[0].style.width) < 100 && document.querySelectorAll('#duel b')[1].style.width === '100%'" , shot blow "two health bars under the compass, named You and The Ash-Wing, the first shorter than the second"
  ```

- **Duel by the Hunt button** (`duel-start`). Load the page with `duel=1` alone: the hunt is not loaded. Choose `Hunt`. The fight starts the same way.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 reload "duel=1&quality=1" , expect "typeof __fernweh.hunt === 'undefined'" , click '#hunt' , until "__fernweh.hunt && __fernweh.hunt.duel && __fernweh.hunt.duel.state === 'fighting'" 20000 , expect "__fernweh.hunt.duel.wizards.length === 2 && document.getElementById('duel').classList.contains('show')"
  ```

- **Duel by its own button** (`duel-start`). Load the page with nothing about the hunt in the address: the hunt is not loaded. Choose `Wizard Duel`. The fight starts the same way.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive duel-1 reload "quality=1" , expect "typeof __fernweh.hunt === 'undefined'" , click '#duel-btn' , until "__fernweh.hunt && __fernweh.hunt.duel && __fernweh.hunt.duel.state === 'fighting'" 30000 , expect "__fernweh.hunt.duel.wizards.length === 2 && document.getElementById('duel').classList.contains('show')"
  ```

- **The rules** (`duel-rules`). The repository's judge for the duel, in browsers of its own. Fifteen rows must each start `ok`, and it exits 0 only if they all do.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs judge duel-1 duel-check -- node tools/duel-check.mjs
  ```

- **Not driven** (`hunt-mouse`). The mouse ways into the hunt's verbs need a skin, and catching one needs a pilot this helper does not have. `node tools/hunt-feel.mjs` tries each verb from keyboard, mouse and pad through the page.
- **Not driven** (`hunt-gamepad`). There is no gamepad to drive.

- **Proof.** The `steps.jsonl` lines of both runs, `01-hunting.png` and `02-look-back.png` in `hunt-1`, `01-duel.png` and `02-blow.png` in `duel-1`, and the two outputs `judge` kept: `hunt-1/hunt-loop.txt` and `duel-1/duel-check.txt`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop duel-1
  ```

## Gotchas

- Striking, eating and wearing are not driven step by step here: catching an animal needs a pilot, and the helper has only `fly`. `hunt-loop` rests on the repository's bot, which uses real key events. Your own strike in the duel is not driven by keys at all: `duel-check` judges it by seating a bot through the debug handle. Say so in the report. The spells, the dash, the Riposte and the ground duel are not mapped yet: see the index.
- Without a skin, G, Z and X change nothing you can read. Do not take their silence for a fault, or for proof.
- The side mouse button goes plain only once the hunt is on. Before that it is the browser's Back: `mouse down side` at the title or in plain flight leaves the game, and `doctor` then shows the page as `about:blank`.
- `duel=1` alone changes nothing until the hunt starts. The `Wizard Duel` button needs nothing in the address: it loads the hunt with the duel and begins.
- The `hunt` part of `info` and the `duel` part are `null` when that mode is off. A recipe that reads `__fernweh.hunt.duel` in a run without `duel=1` throws.
- The first blow comes a few seconds of game after beginning from the default start (447 ticks in one run): the other wizard is set down 400 m off, to one side of where you are heading, and climbs before it stoops. Read the full bars in the same call as the click, as the recipe does. The bars fade in as the title leaves, so in the picture of the full bars the title is still up and the bars are barely there. That picture carries no claim for an eye: the full bars rest on the checks, and the bars are judged by eye in the picture of the blow.
- The other wizard leaves you alone on the ground unless you press R there, which calls it down to fight you on foot. Set down, leave R alone, and no blow will ever land.
- The other wizard's name is its rank, and beating it raises the rank: The Ash-Wing (100 health), The Storm-Talon (120), Sovereign of Cinders (145). Below half health it adds `· Fury` to its name.
- A lost duel ends with you taken and woken elsewhere, and the fight starts fresh: you at 100, the other wizard at its rank's health. An `until` on your health falling can then miss it: read `events` for what happened.
