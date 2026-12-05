# Journal and discovery

The journal is a sheet over the game with a chart, a tally and a list of the wonders found. Flying close to a wonder for the first time shows its name across the screen, sets a star and writes it in the journal, and the game remembers it the next time the page is opened. The help sheet lists the controls.

## Sub-features

- `journal-open` opens and closes the journal with J, with Tab, and closes it with Escape.
- `journal-empty` says that no wonder is written yet, with the distance flown.
- `journal-help` opens and closes the help sheet with H.
- `journal-discover` shows `Stone arch found`, the wonder's name and its line when the bird first comes near the arch.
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

- Nothing found yet: the first call below must read `No wonder written yet`.
- The nearest wonder from the default start is the stone arch `home-arch`, The Sleeping Span, at `x` 929, `z` 4896, about 2.8 km away.

- **Open and close.** Begin, then press J. The state line shows `"screen":"journal"`, `#journal h2` reads `Journal` and `.tally` starts `No wonder written yet.` Press J: `"screen":"world"`. Press Tab: `"screen":"journal"`. Press Escape: `"screen":"world"`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 click '#begin' , until "__fernweh.info().mode === 'fly'" , press KeyJ , text '#journal h2' , text '#journal .tally' , shot journal-empty , press KeyJ , press Tab , press Escape
  ```

- **Help.** Press H. The state line shows `"screen":"help"` and `#keys h2` reads `Ways to fly, ways to run`. Press H again: `"screen":"world"`.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 press KeyH , text '#keys h2' , shot help , press KeyH
  ```

- **Find the arch.** Steer to it. When the bird is within 200 m, `found` holds `home-arch`. `#found` reads `Stone arch found`, `The Sleeping Span` and the wonder's line, with `show` true. `#star` reads `A star is set in the Heron` and a count. The picture shows the arch with its name across it. Give this call five minutes: it is more than a minute of flying.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 fly 929 4896 200 , until "__fernweh.info().found.includes('home-arch')" 20000 , text '#found' , text '#star' , shot found
  ```

- **The entry.** Press J. `.tally` reads `1 wonder found` and a distance. The list reads `The Sleeping Span`, `Stone arch` and the same line as the banner.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 press KeyJ , text '#journal .tally' , text '#journal .side > ol' , shot journal-found , press KeyJ
  ```

- **Remembered.** Live runs only. The store holds `home-arch` under the key `fernweh:42`. Load the page again, begin, and open the journal: it still reads `1 wonder found` and lists The Sleeping Span, before any flying.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs drive journal-1 eval "Object.keys(JSON.parse(localStorage.getItem('fernweh:42') || '{}'))" , reload , click '#begin' , until "__fernweh.info().mode === 'fly'" , press KeyJ , text '#journal .tally' , text '#journal .side > ol' , shot journal-remembered , press KeyJ
  ```

- **Proof.** The `steps.jsonl` lines for the calls above, with `01-journal-empty.png`, `02-help.png`, `03-found.png`, `04-journal-found.png` and `05-journal-remembered.png`. Then stop the run.

  ```bash
  node .claude/skills/verify-fernweh/fernweh.mjs stop journal-1
  ```

## Gotchas

- A stepped run writes nothing to the store: the `eval` gives an empty list and the journal is empty after `reload`. That is the stepped run, not a fault. Report `journal-remembers` as not verified unless the run was live.
- Do not add `at=` to this recipe. The home wonders are laid out from where you wake, so with `at=` there is no arch at 929, 4896.
- `fly` holds the height the bird had when the step began. The arch is found within 240 m of a point 90 m over its foot, so any height under 250 m will do. Do not climb high before this step.
- The banner lasts 8 seconds of wall clock. Read `#found` and take the picture in the same call as the `fly`.
- The star count is not always `1 of 7` for the first wonder: smaller places passed on the way count too. Assert the words, not the number.
- While a sheet is open the bird flies itself and the gauge dims. Close the sheet before the next acting step.
- The chart and the star figures are drawn on canvases (`#chart`, `#figures`), so `text` cannot read them. Judge them from the picture.
