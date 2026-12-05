# Fernweh

*noun. An ache for places you have never been.*

A world to fly through and run across: you are a large pale bird over an endless procedural
land of fjords, meadows, forests, deserts, stone pillar seas and ice. Set down as a horse and
the land is alive: herds graze, wolves hunt them, storms start fires, and something looks down from the
sky. Nothing is lost when you are taken; you wake on the wing somewhere else.

## Fly

**Play it online:** <https://draphael89.github.io/fernweh/> in a browser with WebGL2, on a desk or
in the hand, then choose **Take wing**.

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
| F | Set down as a horse, from any height: from high up the bird swoops down (A and D steer, F again pulls out). Hold W to run on with your speed, Shift to gallop in, S to halt; F on hooves takes wing |
| On hooves | W runs where you look, and the run never stops gathering: the faster you go, the faster you gain, with no top speed. Shift spurs it on, and held alone keeps the pace you have; S pulls up; A and D steer. Space leaps, C creeps, E reads a stone, R (hold) calls. At a run you go through what gives (animals, and any tree once you are fast enough for its girth) and are stopped by what does not (rock and cliffs), harder the faster you were going. Well past a gallop the run takes fire, and the picture bends round where you are heading |
| N | Hide the compass (or open with `?compass=0`) |
| V | Following, through your own eyes, or from afar |
| P | Photo mode: drag, scroll, `[` `]` for time, Enter saves a PNG |
| J | Journal and chart |
| H | Help |
| M | Silence |
| `-` `=` | Lighter or sharper picture |
| Gamepad | Left stick steers, right trigger beats, left trigger dives, B changes shape |

On a phone or tablet there are no keys to learn. The left thumb steers wherever it comes down:
up to climb on the wing, up to run on hooves. Under the right thumb are the things to hold, named
for what they do: **Beat**, **Dive** and **Land** on the wing; **Spur**, **Leap**, **Creep**,
**Call** and **Fly** on hooves, with **Read** when a stone is near. On hooves, drag anywhere on the
right to look around; on the wing, flick sideways there to roll. The three bars open the journal,
the view, photo mode and the rest. Turn the phone on its side for a wider sky; kept on the home
screen, the game opens with no browser bars.

### Hunt

The second button on the title screen, **Hunt**, or `?hunt` in the address, starts a mode where you eat what you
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
follows it, sits on the edge when it is behind you, and beats when it stoops. On the ground you are left alone, for
now. This is the first fight of a game still being built, and `tools/duel-check.mjs` holds it to its rules.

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
picture scale instead of adapting it · `?perf=1` write where each frame's time goes in a corner (frame times and their
worst, draws, triangles, memory, thumb to frame) · `?calm=1` no camera shake, sudden zooms or bending of the picture at a run (also on when the
system asks for reduced motion) · `?music=sand` play one piece wherever you are (`fjord`, `steppe`,
`green`, `sand`, `aurora`) · `?music=off` the generated score only.

## How it is made

- `src/shaders/terrain-gen.js` is the one definition of the land. It is rendered into
  nested textures around you (2 m to 128 m texels, out to about 70 km); drawing, mountain
  shadows, planting and collision all read those texels.
- A physically based atmosphere, volumetric clouds you can fly through, a sea with
  reflections, valley mist, stars, moon and aurora.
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
must fail. `bench` times frames on this GPU.
`npm run capture -- --out out/captures` saves screenshots. `npm run check:music` renders the
audio offline and verifies that the parts join, that the music follows the land and the gallop,
that the keys agree and that the game plays on without the recordings.

`node tools/touch.mjs` sends real touches to a page shaped like a phone and judges the thumb
controls; `node tools/pace.mjs` judges how the picture is sized to the machine, against the way it
was sized before; `node tools/away.mjs` judges what happens when the page is hidden, thrown out
or loses its picture; `node tools/mobile-cost.mjs` measures what a phone-shaped page costs.
`docs/mobile.md` is the log of that work.

## Known limits

- Phones and tablets: built and judged in a phone-shaped Chromium, not yet on a real phone.
  `docs/mobile.md` lists what to check on one.
- Tested in Chromium. Safari and Firefox are untried.
- Water exists only at sea level, so there are no mountain lakes or rivers.
- Trees, boulders, the whale and your wingtips do not collide; land, cliffs and the standing
  wonders do.
