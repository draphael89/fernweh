# Journal and discovery

The journal is a sheet over the game with a chart, a tally and a list of the wonders found. Flying close to a wonder for the first time shows its name across the screen, sets a star and writes it in the journal, and the game remembers it the next time the page is opened. The help sheet lists the controls. While either sheet is open the world holds still.

## Sub-features

- `journal-open` opens the journal with J and with Tab, and closes it with J and with Escape.
- `journal-empty` says that no wonder is written yet, with the distance flown.
- `journal-hold` holds the world still while a sheet is open.
- `journal-help` opens and closes the help sheet with H.
- `journal-discover` shows `Stone arch found` and the wonder's name when the bird first comes near the arch.
- `journal-star` shows a line about a star being set.
- `journal-entry` lists the wonder in the journal and counts it in the tally.
- `journal-remembers` keeps the wonder after the page is loaded again.

## How to get to it (user POV)

- While playing, press J or Tab for the journal; J, Tab or Escape closes it.
- While playing, press H for help; H or Escape closes it.
- Fly to a wonder. Nothing marks it but the compass, the birds over it and the light on it.
- Close the page and open it again later in the same browser.

## Driving it with fernweh.mjs

Preconditions:

- A **live** run from the default start in seed 42, and `doctor` passes. A stepped run can drive everything here except `journal-remembers`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs launch journal-1 --query "quality=1"
  ```

- The nearest wonder from the default start is the stone arch `home-arch`, The Wandering Arch. It stands in the shallows at `x` 1964, `z` 3988. The default start is framed on it: about a kilometre away, facing it.

- **Open and close** (`journal-open`, `journal-empty`, `journal-hold`). Begin, then press J. The sheet is up, its heading reads `Journal`, and the tally starts `No wonder written yet.` and gives the distance on the wing. Two seconds of game pass and the bird has not moved. Press J: the sheet is down. Press Tab: up. Press Escape: down.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , wait 1700 , expect "document.getElementById('journal').hidden" , press KeyJ , text '#journal h2' , expect "last.text === 'Journal' && !last.hidden" , text '#journal .tally' , expect "last.text.startsWith('No wonder written yet.') && last.text.includes('km on the wing')" , shot journal-empty "a sheet over the game with a chart on one side, and a tally saying no wonder is written yet" , eval "JSON.stringify(__fernweh.info().pos)" , keep held , ticks 240 , expect "JSON.stringify(__fernweh.info().pos) === kept.held.value" , press KeyJ , expect "document.getElementById('journal').hidden" , press Tab , expect "!document.getElementById('journal').hidden" , press Escape , expect "document.getElementById('journal').hidden"
  ```

- **Help** (`journal-help`). Press H. The help sheet is up and its heading reads `Flight, land and sea`. Press H again: it is down.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 expect "document.getElementById('keys').hidden" , press KeyH , text '#keys h2' , expect "last.text === 'Flight, land and sea' && !last.hidden" , shot help "a sheet headed Flight, land and sea that lists the controls key by key, for as many rows as the window holds" , press KeyH , expect "document.getElementById('keys').hidden"
  ```

- **Find the arch** (`journal-discover`, `journal-star`). Nothing is found yet. Steer to the arch. Within 200 m, `found` holds `home-arch`. `#found` is up and reads `Stone arch found` and `The Wandering Arch`. `#star` reads `A star is set in` a constellation. Give this call three minutes: it is twenty seconds of flying or more.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 expect "__fernweh.info().found.length === 0" , fly 1964 3988 200 , until "__fernweh.info().found.includes('home-arch')" 20000 , text '#found' , expect "last.show && last.text.includes('Stone arch found') && last.text.includes('The Wandering Arch')" , text '#star' , expect "last.text.includes('A star is set in')" , shot found "a stone arch ahead of the bird, with the words Stone arch found and The Wandering Arch across the screen"
  ```

- **The entry** (`journal-entry`). Press J. The tally counts a wonder found, and the list reads `The Wandering Arch` and `Stone arch`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 press KeyJ , text '#journal .tally' , expect "/^[0-9]+ wonders? found/.test(last.text)" , text '#journal .side > ol' , expect "last.text.includes('The Wandering Arch') && last.text.includes('Stone arch')" , shot journal-found "the journal listing The Wandering Arch, and the chart with a mark where it stands" , press KeyJ
  ```

- **Remembered** (`journal-remembers`). Live runs only. The store holds `home-arch` under the key `fernweh:42`. Load the page again, begin, and open the journal: before any flying it lists The Wandering Arch and counts it.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 expect "Object.keys(JSON.parse(localStorage.getItem('fernweh:42') || '{}')).includes('home-arch')" , reload , expect "__fernweh.info().mode === 'title'" , click '#begin' , until "__fernweh.info().mode === 'fly'" 5000 , press KeyJ , text '#journal .side > ol' , expect "last.text.includes('The Wandering Arch')" , text '#journal .tally' , expect "/^[0-9]+ wonders? found/.test(last.text)" , shot journal-remembered , press KeyJ
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-journal-empty.png`, `02-help.png`, `03-found.png`, `04-journal-found.png` and `05-journal-remembered.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop journal-1
  ```

## Gotchas

- A stepped run writes nothing to the store: the first `expect` of `Remembered` fails there. That is the stepped run, not a fault. Report `journal-remembers` as not verified unless the run was live.
- Do not add `at=` to this recipe. The home wonders are laid out from where you wake, so with `at=` the arch is another arch somewhere else.
- Where a home wonder stands depends on the ground around it, sea bed included. When the land or the sea bed changes, the arch can move and take a new name. If `Find the arch` fails after such a change, ask the game where it is before calling it a fault: `eval "__fernweh.debug.wonders.list.filter((w) => w.id === 'home-arch').map((w) => [w.name, w.pos])"`.
- `fly` holds the height the bird had when the step began. The arch is found within 240 m of a point 90 m over its foot, so any height under 250 m will do. Do not climb high before this step.
- The banner lasts 8 seconds of wall clock. Read `#found` and take the picture in the same call as the `fly`.
- The star count is not always `1 of 7` for the first wonder: smaller places passed on the way count too. Assert the words, not the number.
- While a sheet is open the world holds still: the bird, the clock, the animals and the sound all wait, and keys pressed under the help sheet are dropped. Close the sheet before the next acting step.
- At 1280x720 the help sheet is taller than the window: the picture shows eight of its eighteen rows whole, from the mouse to `Look and listen`, and `On hooves`, the hunt and the duel, and everything after them are at or below the foot. Scrolling the sheet is not driven here.
- The chart and the star figures are drawn on canvases (`#chart`, `#figures`), so `text` cannot read them. Judge them from the picture.
