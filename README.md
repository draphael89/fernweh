# Fernweh

*noun. An ache for places you have never been.*

A world to fly through, run across and dive into: you are a large pale bird over an endless procedural
land of fjords, meadows, forests, deserts, stone pillar seas and ice. Set down as a horse and
the land is alive: herds graze, wolves hunt them, storms start fires, and something looks down from the
sky. Plunge into the sea and you become a dolphin. Swim beneath the coral arch in the home bay
and the sand falls away into a canyon of lantern jellies and volcanic vents. Nothing is lost when
you are taken; you wake on the wing somewhere else.

## Fly

**Play it online:** <https://draphael89.github.io/fernweh/> in a desktop browser with WebGL2, then
click **Take wing** or **Enter the sea**.

Or run it yourself:

```bash
npm run play
```

Then open <http://127.0.0.1:4377>.
Node 22 or later is the only requirement; there are no packages to install and no build step.

| Control | Does |
|---|---|
| Mouse, W A S D, arrows | Steer. W climbs, S sinks (I inverts) |
| Space or left button | Beat your wings |
| Shift or right button | Fold and dive; pull up to turn speed back into height |
| Q, E | Roll aside |
| T (hold) | Hurry the sun |
| F | Set down as a horse, from any height: from high up the bird swoops down (A and D steer, F again pulls out). Hold Shift to keep your speed (the hooves take up 45% of it, never less than 13 m/s or more than 40), W to come in at a canter, S to halt; F on hooves takes wing |
| On hooves | W runs where you look, and the run never stops gathering: the faster you go, the faster you gain, with no top speed. Shift spurs it on, and held alone keeps the pace you have; S pulls up; A and D steer. Space leaps, C creeps, E reads a stone, R (hold) calls. At a run you go through what gives (animals, and any tree once you are fast enough for its girth) and are stopped by what does not (rock and cliffs), harder the faster you were going. Well past a gallop the run takes fire, and the picture bends round where you are heading |
| In the water | Dive as a bird, press F over open water, or wade in as a horse to become a dolphin. A/D turn, S dives, W or Space rises, and Shift accelerates. R echolocates nearby formations and the seafloor. Press F to swim back to the surface and take wing, or swim onto a beach to stand on hooves. |
| N | Hide the compass (or open with `?compass=0`) |
| V | Following, through your own eyes, or from afar |
| P | Photo mode: drag, scroll, `[` `]` for time, Enter saves a PNG |
| J | Pause and open the field journal. Its chart records the coasts you cross and the landmarks you discover. |
| H | Help |
| M | Silence |
| `-` `=` | Lighter or sharper picture |
| Gamepad | Left stick steers, right trigger beats, left trigger dives, B changes shape |

### Hunt

The **Hunt** button on the title screen, or `?hunt` in the address, starts a mode where you eat what you
kill and wear what you eat (`docs/wear-what-you-eat.md`). It is a rough first build, and **Take wing** is still
today's game. In it the controls above all work, a catch costs the skin you wear, and these are added:

| Verb | Keys | Mouse | Gamepad |
|---|---|---|---|
| Strike | G | middle; left on foot | X |
| Eat | hold G beside a body | hold left | hold X |
| Wear the next skin | Z | wheel | d-pad right |
| Go plain (person) | X | side button, on foot | d-pad left |
| Throw off the skin and take wing | F | two right clicks, on foot | B |
| Look back | hold Y | hold right, on foot | hold d-pad down |

Add `&duel=1` to `?hunt` and another wizard is in the sky with you (`docs/wizards.md`). It flies a bird like yours
in a dark coat, red at the feather tips, and has a hundred health, as you have. Strike it on the wing: the faster
you close, the harder the blow, and a roll (Q or E) just before a blow lands turns it. A small mark on the screen
follows it, sits on the edge when it is behind you, and beats when it stoops. Red threads trail from its wingtips,
and a ring of light opens round it when it turns to stoop and again when it strikes. The view leans a little to keep
it in the picture and never takes the stick from you; hold look-back and the view is yours alone. Every blow throws
a spark and has its sound, and only the heaviest hold the world still for a moment. On the ground you are left
alone, for now. This is the first fight of a game still being built: `tools/duel-check.mjs` holds it to its rules,
`tools/duel-feel.mjs` the weight of a blow and the rival's marks, and `tools/fight-camera.mjs` the view.

## Things to find

Colossal stone arches, world trees, floating islands with waterfalls, beacon towers and a
singing sky whale; and smaller places between them: wandering lights that lead you on,
spiralling columns of leaves that lift you, spouts that throw you skyward, rings of singing
stones. None of it is marked: birds wheel over it, light falls on it, the air itself shows it.
The first time you reach a place a small light leaves it for the next, and a star is set; the
journal gathers them into figures.

Fly well and the wind comes with you: skimming low, threading arches, near misses and rolls
build a tailwind that makes you faster, brightens your wingtips and plays a rising scale.
Golden rings give a gust of speed. Leave the controls alone for 45 seconds and the wind
carries you.

## A living world

Hares, deer, great horned beasts, wolves, bears, eagles, ravens, flamingos, fish, dolphins and
one thing in the deep, each hungry, wary, and able to see, hear and smell the others. What
happens between them is written down in your journal when you are near enough to see it.
Standing stones, figures cut into the hills (read them from the air) and the sky itself keep
a secret with rules. See `docs/living-world.md` for how it is built and what it was judged on.

## Music

Five recorded pieces, made with Suno, one for each kind of land:

| Piece | Where it is heard |
|---|---|
| First Light Horizon | meadows, forests and blossom country |
| Wide Steppe Gallop | the steppe |
| Green Patient | stone pillars and lagoons |
| Heat Leaving the Sand | the desert |
| Aurora Below | the ice, and wherever you come near the sky whale |

A piece comes in out of the wind a little after you arrive, plays through once and then leaves a
long quiet to the wind, the animals and the generated score. Cross into another land and it
gives way, though not in its first 45 seconds; only the sky whale, or being taken, cuts in sooner. Each is split into layers that follow you: the lead
comes forward as you climb or settle, and the drums arrive when you gallop or ride the tailwind.
While a piece plays, everything else that makes notes (rings, discoveries, your own call) takes
its key.

## Link options

`?compass=0` find your way by the land · `?seed=7` another world (the default is 42) · `?time=6.3` start hour · `?quality=1` fix the
picture scale instead of adapting it · `?calm=1` no camera shake, sudden zooms or bending of the picture at a run (also on when the
system asks for reduced motion) · `?music=sand` play one piece wherever you are (`fjord`, `steppe`,
`green`, `sand`, `aurora`) · `?music=off` the generated score only.

## How it is made

- `src/shaders/terrain-gen.js` is the one definition of the land. It is rendered into
  nested textures around you (2 m to 128 m texels, out to about 70 km); drawing, mountain
  shadows, planting and collision all read those texels.
- A physically based atmosphere, volumetric clouds you can fly through, a sea with
  reflections, valley mist, stars, moon and aurora.
- The reef, twilight water and midnight trench share their seafloor with the swimming simulation.
  Their landmarks, kelp beds, shoals, rays and jellies stream around the swimmer. Blender builds
  the rigged dolphin in `tools/blender/dolphin.py` and exports it to `assets/dolphin.hero`.
- Trees and grass are planted on the GPU once per patch, then drawn from cached records.
- Sound is synthesized in `src/audio/`: wind that follows your speed and a generative score
  that follows the time of day. The recorded pieces in `assets/music/` are played by
  `src/audio/songs.js`, 30 seconds at a time; if they cannot be loaded, the rest carries on.
  `node tools/music.mjs <stems-dir>` rebuilds them from Suno stem exports (needs ffmpeg).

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
must fail. `node tools/undersea-check.mjs` swims from the title through the home reef, dives into the
midnight zone, checks the journal, returns to flight and re-enters the water. `node tools/trust-check.mjs` holds
the places where the game once told you one thing and did another: the eye and a bird coming down to land, the
Sleeper's prompt, the landing hint, music under a duck, distances on the compass, the help sheet, and shadows on
high ground. `node tools/handoff-check.mjs` holds what the title hands to the flight and the horse to the bird,
and `node tools/pace-check.mjs` the rule that picks the picture's resolution. `node tools/fight-strips.mjs` lays
the frames round a blow side by side for the eye, and with `--clip` films a whole fight (needs ffmpeg).
`bench` times frames on this GPU.
`npm run capture -- --out out/captures` saves screenshots. `npm run check:music` renders the
audio offline and verifies that the parts join, that the music follows the land and the gallop,
that the keys agree and that the game plays on without the recordings.

## Known limits

- Desktop only: there are no touch controls.
- Tested in Chromium. Safari and Firefox are untried.
- Water exists only at sea level, so there are no mountain lakes or rivers.
- Trees, boulders, the whale and your wingtips do not collide; land, cliffs and the standing
  wonders do.
