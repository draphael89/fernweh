# Fernweh

*noun. An ache for places you have never been.*

You wake on a headland with three hearts and a human body. Across the grass a great stag
wears the crown that took your other shapes. Beyond it, something in the sky is listening
for a calf's voice.

**The Crossing** is the solo journey. Recover the horse, earn your wings, then choose your
way across a world of fjords, high grass, floating islands, ice and volcanic peaks. The things
you spare, the places you free and the stars you gather change what you can do. The game
saves these deeds in this browser for each world.

## Play

The [published game](https://draphael89.github.io/fernweh/) follows the deployed branch.
To play this checkout, use Node 22 or later and a WebGL2 browser. No install or build is needed.

```bash
npm run play
```

Open <http://127.0.0.1:4377/>. Choose **Begin** or **Continue**. **H** opens the controls
you have earned so far. **J** pauses the game and opens your journal, map and choice of route.
The story begins on foot. You can take your time before approaching the Hart.

| Action | Keyboard and mouse | Controller |
|---|---|---|
| Move, run, turn the camera | W A S D, Shift, mouse | Left stick, RT, right stick |
| Strike on foot | R or left click | X |
| Dodge, jump | Q or right click, Space | LB, A |
| Change shape after earning it | F, or 1 bird, 2 horse, 3 human | B, D-pad down for human |
| Call on hooves or on the wing | R | X |
| Cast the spell of your current form | G | Y |
| Use Windstep once learned | Z | D-pad right |
| Journal, controls | J, H | View, Start |

Tap three times to finish a combination. Hold to charge a heavy strike and release at the blue
flash. A dodge just before impact opens a counter. Leap over waves. Keep an eye on your enemy’s
body as well as the marks on the ground. On touchscreens, steer with your left thumb and use the
named actions on the right.

See [The Crossing](docs/crossing.md) for the full route, rewards, save rules, art and tests.
It contains spoilers.

## Free flight

Open `?roam=1` to explore with the original bird, horse and dolphin. In the solo journey
you earn flight on the headland and can explore the sea after the family is reunited.

| Control | Does |
|---|---|
| Mouse, W A S D, arrows | Steer. W climbs, S sinks (I inverts) |
| Space or left button | Beat your wings |
| Shift or right button | Fold and dive; pull up to turn speed back into height |
| Q, E | Roll aside |
| T (hold) | Hurry the sun |
| F | Set down as a horse, from any height: from high up the bird swoops down (A and D steer, F again pulls out). Hold Shift to keep your speed (the hooves take up 45% of it, never less than 13 m/s or more than 40), W to come in at a canter, S to halt; F on hooves takes wing |
| On hooves | W runs where you look, and the run never stops gathering: the faster you go, the faster you gain, with no top speed. Shift spurs it on, and held alone keeps the pace you have; S pulls up; A and D steer. Space leaps, C creeps, E reads a stone, R (hold) calls. At a run you go through what gives (animals, and any tree once you are fast enough for its girth) and are stopped by what does not (rock and cliffs), harder the faster you were going. Well past a gallop the run takes fire, and the picture bends round where you are heading |
| In the water | Dive as a bird, press F over open water, or wade in as a horse to become a dolphin. A/D turn, S dives, W or Space rises, and Shift accelerates. Release to coast, or roll with Q/E or the controller bumpers. Hold C and move the mouse or steering keys to look around while coasting, or hold down and tilt the right stick. Point the dolphin’s nose and press R to sound for a canyon wall, a formation or a moving school or the oarfish. A wall gives a quick double return, a fossil vault a scatter of echoes, and the soft seafloor a single low click. A nearby wild pod may whistle back and swim alongside. Press F to surface and take wing. Beneath pack ice, the dolphin seeks an open lead. Swim onto a beach to stand on hooves. |
| N | Hide the compass (or open with `?compass=0`) |
| V | Following, through your own eyes, or from afar |
| P | Photo mode: drag, scroll, `[` `]` for time, Enter saves a PNG |
| J | Pause and open the field journal. Its chart records the coasts you cross and the landmarks you discover. Underwater, your dive holds while you read the contours and the next 400 m of seafloor. The arrow keys switch between Seabed and World. |
| L | Invite a companion: copies a link (see Together, below) |
| H | Help |
| M | Silence |
| `-` `=` | Lighter or sharper picture |
| Gamepad | Left stick steers and B changes shape. In flight the right trigger beats and the left trigger dives. Underwater either trigger sprints, A rises, and View/Back sounds ahead. |

On a phone or tablet there are no keys to learn. The left thumb steers wherever it comes down:
up to climb on the wing, up to run on hooves. Under the right thumb are the things to hold, named
for what they do: **Beat**, **Dive** and **Land** on the wing; **Spur**, **Leap**, **Creep**,
**Call** and **Fly** on hooves, with **Read** when a stone is near. On hooves, drag anywhere on the
right to look around; on the wing, flick sideways there to roll. The three bars open the journal,
the view, photo mode and the rest. Turn the phone on its side for a wider sky; kept on the home
screen, the game opens with no browser bars.

### Hunt

Open `?hunt` for the separate game where you wear what you eat
([Hunt](docs/wear-what-you-eat.md)). A catch costs the skin you wear. These controls extend free flight.

| Verb | Keys | Mouse | Gamepad |
|---|---|---|---|
| Strike | G | middle; left on foot | X |
| Eat | hold G beside a body | hold left | hold X |
| Wear the next skin | Z | wheel | d-pad right |
| Go plain (person) | X | side button, on foot | d-pad left |
| Throw off the skin and take wing | F | two right clicks, on foot | B |
| Look back | hold Y | hold right, on foot | hold d-pad down |

In person form, **W** walks and **Shift + W** runs. Watch the long corner of the shoulder cloak
as you turn or release the keys. Stand still and hold **R** to sing. The Sun-Reader opens the falcon
mantle and the shutter over the captive sun. Release **R** to fold them again.

Add `&duel=1` to `?hunt` and another wizard is in the sky with you (`docs/wizards.md`). It flies a bird like yours
in a dark coat, red at the feather tips, and has a hundred health, as you have. Strike it on the wing: the faster
you close, the harder the blow, and a roll (Q or E) just before a blow lands turns it. A small mark on the screen
follows it, sits on the edge when it is behind you, and beats when it stoops. Red threads trail from its wingtips,
and a ring of light opens round it when it turns to stoop and again when it strikes. The view leans a little to keep
it in the picture and never takes the stick from you; hold look-back and the view is yours alone. Every blow throws
a spark and has its sound, and only the heaviest hold the world still for a moment. On the ground you are left
alone, for now. This is the first fight of a game still being built: `tools/duel-check.mjs` holds it to its rules,
`tools/duel-feel.mjs` the weight of a blow and the rival's marks, and `tools/fight-camera.mjs` the view.

Add `?sandbox` to the address and the world itself can be rent. Hold the **right mouse button** (or **B**): the
world slows until it all but stops, the picture cools, and the mouse is a blade. Drag across land, sea or sky with the
left button and let go: the stroke is laid on the world as a mark that waits, burning. Draw as many as eight, or sweep
one stroke across shore, peak and cloud together. Let time go and they break in the order you drew them, a breath
apart: a frame of ink, a travelling shock front, the rock thrown free under gravity to bounce, shatter and heap where it
comes down, dust, and the world running again. Any stroke that crosses a mountain's skyline splits it from crest to
root and parts its halves regardless of how high on the flank the hand began; a faster, longer stroke cuts deeper and
wider and throws harder. A stroke across open ground digs a canyon where it lay; a coastal cut below sea level breaches
the shore and floods inland as a foaming bore, while an inland pit with no path to the sea stays dry. A stroke across
the sea parts the water to the seabed between rising walls that slam back together and send out wave trains before
healing; a stroke across the sky tears a wide rift through the clouds (casting sunbeams onto the ground and mirroring in
the sea) that drifts with the wind and heals, or leaves a wispy shear veil in clear air. **U** takes back the stroke in
hand, then the last cut that waits, then the last land cut made; **Escape** puts the blade away with nothing cut. A grey
stroke will not be cut, and the words under it say why: the wonders, the journey's places, the Sleeper and the sea's
sites are not to be cut or buried, and a world holds 128 saved land edit slots (sea and sky rends heal and are not
saved). Land cuts are kept with their world from one visit to the next. With `?sandbox` the right button is the blade,
so the dive is on **Shift** alone. With `?calm=1` there is no frame of ink, no glare, no shake and no air push. The
thrown rock does not stop you in the air (near misses push your flight velocity without harm), and a cut taken back
around you leaves you inside the hill for a moment, until the land lifts you out. `npm run check:rend` proves mountain
splits, rockfall physics, shock waves, sea parting, coastal breach, cloud rifts and multi-media strokes against
controls; `npm run check:sandbox` holds the controls and timing to their word; and `npm run check:strokes` counts how
many strokes drawn at random are taken as cuts.

### Unbound

**Unbound** appears on the desktop title after the reunion. Open `?unbound=1` to go
straight to this separate playground with all powers available. **1**, **2** and **3** change body at once to the bird, the horse and the wizard on foot,
in the air or on the ground. In every body **X** dodges and **Z** is a second move: the bird brakes, the horse bolts, the
wizard blinks. The **left button** attacks, **G** is the heavy move and **Y** the special: talons, gale or dive-bomb, and
feather storm for the bird; hooves, charge and rear kick for the horse; bolt (held, an orb), shock nova or meteor slam,
and ward for the wizard. **4** to **8** are Smite, Starfall, Sunder, Maw and Pyre, each warned, each cut into the land
for good. Wolves, bears, eagles, another wizard and a great dragon fight back, and warn before every strike; **O** calls
the dragon and **'** sends it home. Storms cross the world and their bolts are marked on the ground before they land;
**K** calls one down and **;** shows what is abroad. The blade of `?sandbox` is here too, and the held places are held.
Press **H** for the full controls or **`** to toggle the card at bottom left. On hooves or on foot, **E** reads a
nearby stone and **F** takes wing. Unbound keeps its own terrain edits, chart, stories and burn marks for each seed.
Unbound is for one traveller. Its powers stay in that mode.
`npm run check:unbound` drives it with the keys and the mouse (`-- --only <track>` runs one part), `npm run check:far`
holds the far lands, and `docs/unbound.md` is how it is put together.

## Things to find

[Swim through the Ribbed Vault to the Ember Vents](docs/ocean/fossil-vault.mp4) · [Follow the silver school from the reef](docs/ocean/silver-descent.mp4) · [Visit the kelp forest by day and night](docs/ocean/kelp-forest.mp4)

Colossal stone arches, world trees, floating islands with waterfalls, beacon towers and a
singing sky whale; and smaller places between them: wandering lights that lead you on,
spiralling columns of leaves that lift you, spouts that throw you skyward, rings of singing
stones. Away from your chosen bearing, watch for circling birds, shafts of light and currents of air.
The first time you reach a place a small light leaves it for the next, and a star is set; the
journal gathers them into figures.

Past about 19 km from where you wake the land is of another size. A broken ring of mountains
stands round the home country, their summits five and six kilometres up, above the cloud and
white from about four; between them are stepped tablelands and fields of rock towers. One
volcano stands in sight of every home bay, more than six kilometres to a breached rim, snow on
its shoulders and a river of lava down the side the breach opens to; others stand alone far out.
The bird is let climb over all of it.

At sea, follow the bannerfish through the home arch. Silver jacks wheel over the drop.
Hatchetfish part around the dolphin as they descend through the ribs. Smaller schools gather along steep offshore slopes.
Moon jellies drift beside the fossil vault, and a moving echo can lead you to a solitary
oarfish. Follow a wild pod down from the air and you can hear its feeding calls and watch it
herd fish. A feeding frenzy can draw the sea serpent up beneath it. At dusk, firebrow lanternfish rise from the canyon in successive schools. Follow their lights into open water or point your nose at a school and press R. The front ranks answer before the rear, and the last sounding stays on the dive chart for fifteen seconds. On warmer coasts, look for
a dark blue circle in the pale shelf water. The limestone collar opens into a shaft deep
enough for daylight to shrink to a disc above you. Farther north, gaps between the floes
let shafts of light through to amber kelp and glacial stones.
Beneath the dry coasts, ochre beds fold through canyon walls and pale silt collects at the
foot of the steppe. At a few deep junctions, lanternfish face into a slanting current.
Swim against it and the suspended minerals thicken toward the vent.

Fly well and the wind comes with you: skimming low, threading arches, near misses and rolls
build a tailwind that makes you faster, brightens your wingtips and plays a rising scale.
Golden rings give a gust of speed. Leave the controls alone for 45 seconds and the wind
carries you.

[Watch the dusk migration](docs/ocean/lantern-layer.mp4) · [Study the firebrow in Blender](docs/ocean/firebrow-study.jpg) · [Compare the dolphin’s iris in three light levels](docs/ocean/dolphin-iris.jpg)

### The Glass Garden

At the far end of the Ribbed Vault, bear left and follow the western ridge down to about 200 m. Two banks of glass sponges grow along its crest. Swim between the crowns to see the little animals inside, or follow the broken bells down the face into darker water. A dolphin click (**R**) sends a wash of light through the weave. Aim at a nearby crown to hear its hollow return. A close sighting puts the garden on your dive chart.

[Swim through the garden](docs/ocean/glass-garden.mp4) · [See the three Blender specimens](docs/ocean/glass-garden-study.jpg) · [Open the editable scene](art/blender/glass-garden.blend)

### The Oculus Below

Past the last crowns of the Glass Garden, bear right and dive along the basalt toward 278 m. A stand of pale fluted fans lies against the ridge. As you swim past, its folds part over an amber eye. The water bends around it as it turns to follow you. Hold **C** and move the mouse or steering keys to glance back as you go. The western passage takes you clear of the sleeping animal.

You can swim on. If you turn to face the Oculus and hold its gaze, it draws you back along the last few seconds of your own route. A dolphin click (**R**) closes the eye long enough to slip away. Reduced motion keeps the water steady through the turn.

[Watch the swim past the Oculus](docs/ocean/oculus-awakening.mp4) · [Study the sleeping and open forms](docs/ocean/oculus-awakening-study.jpg) · [Open the editable sculpt in Blender](art/blender/oculus.blend)

### The Unblinking Choir

Keep diving north below the Glass Garden until the canyon opens around 370–380 m. Level out and let the dolphin coast. A nacre seam parts in the dark and a low note carries across the basin. Watch where its light falls. If a gaze starts to hold you, sound **R** and turn away while the eye closes.

Swim past the eyes, rising a little over the reef. Hold **C** and turn the view back with the mouse or steering keys. Keep the three eyes in sight long enough to see what moves behind them.

In the home canyon, follow the pale seam on the Choir’s western shoulder. It turns down a side passage. As the reef by the eyes settles, a ridge across the canyon lifts and sheds silt. Bank into the fork and swim over its crest. You can sound the shell with **R** while the canyon floor is still hundreds of metres below.

There’s another way through the far ridge. Dive under its eastern lip to about 500 m and follow the luminous thread between the pillars. Let the dolphin coast and hold **C** to look up along the vault. Watch a fixed pillar as the suspended silt changes direction. **Shift** gives you the stroke to reach the blue opening on the far side.

[Watch the seven-second descent with stereo sound](docs/ocean/unblinking-choir.mp4) · [Compare the eyes before and after the light](docs/ocean/unblinking-choir-study.jpg) · [Open the animated ensemble in Blender](art/blender/unblinking-choir.blend)

[Watch the return swim and the reef’s breath](docs/ocean/choir-breath.mp4) · [Compare the reef at rest and at full inhale](docs/ocean/choir-reef-study.jpg) · [Explore the living reef in Blender](art/blender/choir-reef.blend)

[Follow the breath down the canyon](docs/ocean/choir-ridge.mp4) · [See the ridge from the dolphin’s camera](docs/ocean/choir-ridge.jpg) · [Blender study](docs/ocean/choir-ridge-study.jpg) · [Open the animated canyon in Blender](art/blender/choir-ridge.blend)

[Swim beneath the far ridge](docs/ocean/choir-gill.mp4) · [See the gill from the water](docs/ocean/choir-gill.jpg) · [Study the folds in Blender](docs/ocean/choir-gill-study.jpg) · [Open the editable gill](art/blender/choir-gill.blend)

## Together

After earning wings, press **L** in flight outside an encounter. Opening a room switches to free flight for this session and keeps your solo progress. Send the copied link to a friend. They wake in your world, at your
hour, and when they take wing they arrive beside you. Each of you can fly, run and dive as you
do alone, and sees the other as a bird (in a paler, golden coat), a horse or a dolphin. A rose
mark on the compass points to them.

The world is shared, and nobody hosts it. There is one sky: the same hour, the same storm, the
same lightning and falling stars, the same whale. The animals are the same on both screens: each
piece of land is kept alive by whoever came to it first and shown to the other, so the herd you
see is the herd they see, and it runs from either of you. A room holds two.

Some things are still each traveller's own: what the journal records and what you have found,
the stones and what watches from them, the calls, and the Sleeper. A companion's animals cannot
hunt you, and hunting, the Hunt and the Duel stay one traveller's games. With a companion the
world does not stop for the journal or the camera (your bird flies itself meanwhile), T does not
hurry the sun and `[` `]` do not turn it.

Land is kept only while its keeper is within about two kilometres of it. Fly on while a
companion stays behind, leave, or hide the tab for more than a few seconds, and the land you
kept passes to their game, which deals its animals afresh: the herd beside them goes and another
takes its place. A tab you cannot see stands still. Come back to it and you take up the sky as the other
kept it, and whatever land they woke meanwhile stays theirs.

Meeting needs a small relay, which lives in `server/` (a Cloudflare Worker with one Durable
Object: it seats two, remembers which world a room is, and passes messages along). On your own
machine, `npm install` once in `server/`, run `npm run dev` there beside `npm run play`, and open
the link L gives you in a second window, side by side with the first. A second tab will not do:
the tab you are not looking at stands still, and after three seconds the other game takes it for
gone. The live site meets at a copy on Cloudflare, whose address is `DEPLOYED` in
`src/net/config.js`; `server/README.md` has the three steps for putting up another.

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

Use `?roam=1` for free flight, `?hunt` for Hunt or `?hunt&duel=1` for its duel. The default is The Crossing.

`?compass=0` find your way by the land · `?seed=7` another world (the default is 42) · `?time=6.3` start hour · `?sandbox` cut the land with the mouse (above) · `?unbound=1` the god's powers and the fighting (above) · `?quality=1` fix the
picture scale instead of adapting it · `?perf=1` write where each frame's time goes in a corner (frame times and their
worst, draws, triangles, memory, thumb to frame) · `?calm=1` no camera shake, sudden zooms or bending of the picture at a run (also on when the
system asks for reduced motion) · `?reveal=0` keep the usual chase lens on the approach to the home arch · `?music=sand` play one piece wherever you are (`fjord`, `steppe`,
`green`, `sand`, `aurora`) · `?music=off` the generated score only · `?room=…` a companion's world (the link L makes; it sets the
world and the hour itself) · `?server=wss://…` another relay than the usual one.

## How it is made

- `src/shaders/terrain-gen.js` is the one definition of the land. It is rendered into
  nested textures around you (2 m to 128 m texels, out to about 70 km); drawing, mountain
  shadows, planting and collision all read those texels.
- `src/world/provinces.js` is the far lands. They are a second program made from the first by
  splicing the great relief into it, and it writes only texels more than 19 km from the origin;
  home's texels are written by the program they always were, so the home country, its places
  and its journey are the same to the last bit, on every seed (`npm run check:far`). Each store
  of the land is laid in two passes, home inside a scissor box and the far lands over the rest.
  Wonders are still chosen on the land as it first was and then stood on the land as it is.
  So are the small places, and the sea's sites whose patch of bed crosses the rim: whatever
  searched ground past 19 km to settle about home settles where it always did, and what
  settles past the rim on ground that has since moved is settled again on the ground as it is.
  The ground is drawn the same way: patches that lie wholly about home by the shader they always
  had, and patches that reach past it by a twin with the far lands' rock, snow line and lava
  spliced in. The twin has a vertex shader of its own, which says at each corner which high
  country stands there (asked at every pixel it doubled a far frame), and from a few kilometres
  off its rock takes broader tones than home's mottle, which reads as a halftone on a face
  five kilometres high.
- A physically based atmosphere, volumetric clouds you can fly through, a sea with
  reflections, valley mist, stars, moon and aurora.
- The reef, twilight water and midnight trench share their terrain with the swimming simulation.
  Vent light and stereo sound come from the chimneys, and the ice ceiling shares its footprint
  with the floes seen from the air. The Blender scripts in `tools/blender/` build the rigged
  dolphin, oarfish, manta, branching elkhorn coral and three growth forms of giant kelp. The dolphin
  generator also accepts `-- --blend dolphin.blend` to save the editable rig and lighting scene.
  Its “Surface · last stroke and breach” action follows the flukes out of the water.
  The [water sheet](art/blender/crossing-sheet.blend) has separate plunge and breach animations.
  [Compare both motions in Blender](docs/ocean/crossing-sheet.jpg) or [watch the crossing in play](docs/ocean/tide-crossing.mp4).
  `dolphin_pod.py` bakes two lighter meshes from that same sculpt for wild pod members.
  The [dolphin rig](art/blender/dolphin.blend), [marine hatchetfish](art/blender/hatchetfish.blend) and [kelp forest scene](art/blender/giant-kelp.blend)
  open directly in Blender. The [sculpt comparison](docs/ocean/dolphin-sculpt.jpg) shows the flipper roots,
  blowhole and flukes in close-up and from the game's camera. The [hatchetfish close-up](docs/ocean/hatchetfish.jpg)
  shows the silver flank and translucent fins in Blender and among the kelp.
  The [vault sculpt](art/blender/fossil-vault.blend) has fourteen forked colonies. On the exposed
  faces, stone cups retain the radial walls laid down by the coral polyps.
  [See them in Blender and from the gallery floor](docs/ocean/fossil-coral.jpg).
  `tools/blender/dolphin.mtlx` contains the OpenPBR skin and cornea for interchange.
  The game's dolphin carries the coverage and roughness of a [Substance-filtered wet film](tools/blender/dolphin_film_bake.py)
  in two vertex channels. They move with the rig and add no runtime texture request.
  The [portrait USDZ](docs/ocean/dolphin-portrait.usdz) holds the same sculpt at frame 11 with its pigment,
  portrait lights, cameras and two skin variants. In Maya's USD Layer Editor choose **Create → Stage from File**.
  On `/Portrait`, switch `wetFilm` between `authored` and `mapped`. Use `PortraitCamera` for the full animal
  or `ShoulderCamera` for the eye and shoulder. The mapped variant uses the two packed Substance-filtered textures.
  The [surface comparison](docs/ocean/dolphin-portrait-renderers.jpg) shows the previous and mapped skin in Cycles, OpenUSD Storm and the game's photo mode.
  [At the chimneys](docs/ocean/ember-light.jpg), reflected amber light picks out the flank facing the vent.
  The [portrait exporter](tools/blender/dolphin_portrait_usdz.py) rebuilds that scene from the wet-film Blender study.
  The [animated USD exporter](tools/blender/dolphin_usd.py) exports the full swim cycle from the base Blender rig.
  A second MaterialX graph varies the wet film and adds fine transverse ridges for close portraits.
  Its Metal bake and Cycles comparison can be reproduced in Blender 5.2 on macOS.
  [Matched material study](docs/ocean/dolphin-epidermis-study.jpg) · [Graph](tools/blender/dolphin_epidermis.mtlx) · [Render script](tools/blender/dolphin_epidermis.py)
  The manta's curved feeding fins, gill slits and flexible wings carry through to its two game meshes.
  [Matched in-game views](docs/ocean/manta-study.jpg) · [Blender source](tools/blender/manta.py)
- Trees and grass are planted on the GPU once per patch, then drawn from cached records.
- Sound is synthesized in `src/audio/`: wind that follows your speed and a generative score
  that follows the time of day. The recorded pieces in `assets/music/` are played by
  `src/audio/songs.js`, 30 seconds at a time; if they cannot be loaded, the rest carries on.
  `node tools/music.mjs <stems-dir>` rebuilds them from Suno stem exports (needs ffmpeg).

## Checks

```bash
npm run check
npm run check:crossing
```

`npm run check:crossing` runs the combat and save rules, both oaths, both route orders, death and
recovery, the world tree, the reef, Red Mountain and the opening on simulated controller and touch.
The browser checks use the Playwright headless shell. See [the testing notes](docs/crossing.md#verification).

```bash
npm run bench
```

`check` runs in Playwright's headless shell (`npx playwright install chromium-headless-shell`)
and verifies repeatable runs, error-free boot, no graphics errors in live flight, never flying
under the ground, discovery, the wind rings and island collision, each against a control that
must fail. `npm run check:cinematic` checks the home arch, chase lens, gallop skin, regional trees, kelp lighting and mobile WebGL fallbacks. `node tools/undersea-check.mjs` swims from the title through the home reef, dives into the
midnight zone, checks the journal, returns to flight and re-enters the water.
`node tools/silver-descent-check.mjs` follows the school from the reef and checks that fish clear the dolphin and the ribs.
`node tools/dolphin-film-check.mjs` measures the two wet-film channels independently in the chase camera.
`node tools/fossil-vault-check.mjs` reaches the vents from the gate and tests the posed dolphin's beak against the Blender mesh.
`node tools/tide-crossing-check.mjs` follows the player, camera and sound from flight through the waterline and back.
`node tools/vent-cloud-check.mjs` checks that solid surfaces hide the mineral cloud and that vent light reaches the dolphin.
`node tools/marine-life-check.mjs` follows the oarfish and dives into a charted blue hole.
`node tools/polar-ice-check.mjs` tests a floe and its open lead, and `node tools/sea-sites-check.mjs`
checks approaches to offshore landmarks and their foundations. `node tools/wildlife-crossing-check.mjs`
follows the same wild animals across the surface and checks their detection range. `node tools/trust-check.mjs` holds
the places where the game once told you one thing and did another: the eye and a bird coming down to land, the
Sleeper's prompt, the landing hint, music under a duck, distances on the compass, the help sheet, and shadows on
high ground. `node tools/handoff-check.mjs` holds what the title hands to the flight and the horse to the bird,
and `node tools/pace-check.mjs` the rule that picks the picture's resolution. `node tools/fight-strips.mjs` lays
the frames round a blow side by side for the eye, and with `--clip` films a whole fight (needs ffmpeg).
`npm run check:far` holds the far lands to their word: home made by its own generator alone, every texel of the
drawn land written by one of the two, ground wholly about home drawn by the shader it always was, the land under its ceilings (2.9 km about home, 9 km beyond), a summit of
4 km or more in sight of where the world wakes, and the volcano where the script that lights it says it is.
`bench` times frames on this GPU. `npm run check:coop` starts the relay and two games on this machine, joins them by
an invitation, and checks what each sees of the other: the same world and hour, each other's bird, horse and dolphin in
the picture, one sky (the hour, a storm, lightning, falling stars, the whale), a companion's animals where they are when
they are near, land kept by one game at a time, herds that flee a companion and are heard to, either game going quiet and
coming back, the sky staying with its keeper when that game draws slowly, a page brought back by the Back button taking
its seat again, L pressed twice opening one room, the relay refusing half a world, and how much the two send (it needs
`npm install` in `server/` once).
`npm run capture -- --out out/captures` saves screenshots. `npm run check:music` renders the
audio offline and verifies that the parts join, that the music follows the land and the gallop,
that the keys agree and that the game plays on without the recordings.

`node tools/touch.mjs` sends real touches to a page shaped like a phone and judges the thumb
controls; `node tools/pace.mjs` judges how the picture is sized to the machine, against the way it
was sized before; `node tools/away.mjs` judges what happens when the page is hidden, thrown out
or loses its picture; `node tools/mobile-cost.mjs` measures what a phone-shaped page costs.
`docs/mobile.md` is the log of that work.

## Known limits

- The touch checks use emulated screens. Physical phones and tablets still need a playtest.
  In the sea, hold **Sound** to hear echoes. The separate Wizard Duel supports Bite and
  the roll on touchscreens. Skybolt and Ward still require a keyboard or controller.
- Together: two travellers to a room. Both games must lay out the same land, and that has only been tried with both on
  one machine; two different graphics cards may place a landmark differently, and the console says so if they do. Animals
  kept by different travellers do not notice each other. A companion's animals within 250 m of you are told five times a
  second and those farther off once a second, so a far herd is drawn about a second behind where its keeper has it, and
  hares and fish beyond 350 m are not shown at all. A companion's change of shape is sudden, and in the water they are
  drawn as the wild dolphins are. A room is opened with the L key, so not yet from a phone, and following an invitation
  by touch has not been tried. A page taken away while in a room comes back to the title, not to where it was. The relay
  runs on Cloudflare's free plan, and how many hours of play its daily allowance holds is not yet known (`server/README.md`).
- The far lands are a heightfield like the rest: no overhangs or caves, and their lava is light and colour only, with
  nothing in the simulation that burns. The clouds keep their 1.5 to 3.5 km deck, so the giants stand through it. On a
  graphics card that cannot filter float textures the land is kept in half floats, which step by 4 m above 4.1 km (and
  by 1 to 2 m on the home mountains, as before); the far summits have not been looked at on such a card.
- The main story and reload have passed scripted runs on macOS with Playwright’s Chromium,
  WebKit and Firefox builds. Firefox reported the same WebGL performance and texture
  warnings at startup as the previous build. Safari and physical phones remain untested.
  Sound, frame pacing and combat difficulty still need a human playtest.
- Water exists only at sea level, so there are no mountain lakes or rivers.
- Trees, boulders, the whale and your wingtips do not collide; land, cliffs and the standing
  wonders do.
