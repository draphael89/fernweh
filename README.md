# Fernweh

*noun. An ache for places you have never been.*

A world to fly through: you are a large pale bird over an endless procedural land of
fjords, meadows, forests, deserts, stone pillar seas and ice. No goals, no failure.

## Fly

```bash
npm run play
```

Then open <http://127.0.0.1:4377> in a desktop browser with WebGL2 and click **Take wing**.
Node 22 or later is the only requirement; there are no packages to install and no build step.

| Control | Does |
|---|---|
| Mouse, W A S D, arrows | Steer. W climbs, S sinks (I inverts) |
| Space or left button | Beat your wings |
| Shift or right button | Fold and dive; pull up to turn speed back into height |
| Q, E | Roll aside |
| T (hold) | Hurry the sun |
| V | Following, through your own eyes, or from afar |
| P | Photo mode: drag, scroll, `[` `]` for time, Enter saves a PNG |
| J | Journal and chart |
| H | Help |
| M | Silence |
| `-` `=` | Lighter or sharper picture |
| Gamepad | Left stick steers, right trigger beats, left trigger dives |

## Things to find

Colossal stone arches, world trees, floating islands with waterfalls, beacon towers and a
singing sky whale. Faint shafts of light mark the ones you have not found. Golden rings
give a gust of speed. Skim water or meadows. Leave the controls alone for 45 seconds and
the wind carries you.

## Link options

`?seed=7` another world (the default is 42) · `?time=6.3` start hour · `?quality=1` fix the
picture scale instead of adapting it.

## How it is made

- `src/shaders/terrain-gen.js` is the one definition of the land. It is rendered into
  nested textures around you (2 m to 128 m texels, out to about 70 km); drawing, mountain
  shadows, planting and collision all read those texels.
- A physically based atmosphere, volumetric clouds you can fly through, a sea with
  reflections, valley mist, stars, moon and aurora.
- Trees and grass are planted on the GPU once per patch, then drawn from cached records.
- Sound is synthesized in `src/audio/`: wind that follows your speed and a generative score
  that follows the time of day.

## Checks

```bash
npm run check
```

```bash
npm run bench
```

`check` runs in Playwright's headless shell (`npx playwright install chromium-headless-shell`)
and verifies repeatable runs, error-free boot, no graphics errors in live flight, never flying
under the ground, discovery, the wind rings and island collision, each against a control that
must fail. `bench` times frames on this GPU.
`npm run capture -- --out out/captures` saves screenshots.

## Known limits

- Desktop only: there are no touch controls.
- Tested in Chromium. Safari and Firefox are untried.
- Water exists only at sea level, so there are no mountain lakes or rivers.
- Trees, boulders, the whale and your wingtips do not collide; land, cliffs and the standing
  wonders do.
