# The Crossing

*Route and encounter notes. Spoilers follow.*

The first view from the ground contains the stag, the bay and the arch. Every one of them
is a promise. Start within sight of the stag but outside its charge. The first shape turns
that distant strip of grass into a road. The next one makes the entire bay traversable.
Use the same place to show the difference a new ability makes.

## The journey

| Place | What to watch for | What changes |
| --- | --- | --- |
| The Crowned Hart | Its lowered antlers track you until it commits. Dodge across its line. When both front feet lift, wait for the wave and jump. | A choice of oaths, horse form and Sunbreak |
| The standing stone | Stop on hooves within 18 metres and hold the call. Release when the eye opens. Stay still until it blinks, then ride 42 metres clear. The eye waits for silence. Leaving early lets you try again. | Bird form and a line of wind rings over the bay |
| The Wandering Arch | Fly through or call nearby. Aim into the gold heart. Answer a dive by rolling as the wings meet. | Mirrorwind and a choice of two voices to follow |
| The Turning Herd | Land beside the mare and call on hooves. Hold the gallop, protect her with Sunbreak and jump the waves. Follow her hunter to the high islands. | Windstep from the ride and a freed singer after the Harrier |
| The Bell of Morrow | Set down on foot. The hands mark the ground before they hit. Jump the tolls, strike the cage when it opens and interrupt a long intake of breath with a heavy blow. | A second singer and Echo, a heal on a perfect aerial roll while wounded, once per fight |
| The Old Singer | Free both voices in either order. Face the Hollow Sun, survive its second pass, hold your silence and answer the calf when the heart opens. | The reunion, the sea and a desktop title shortcut to Unbound |

After the arch, the nearer voice draws you by default. Choose a bearing with **J** and
the left or right arrow, or tap a name in the journal. Choose it again to follow whichever
voice is closer. Returning to a freed refuge and calling there gives a gust.

**Mercy** spares the Hart. It sheds its dark coat, leads you to the stone and can mend
your wounds there. You gain a fourth heart and longer protection from Sunbreak.
**Thorns** puts its crown on your head. You keep three hearts. Sunbreak deals four
damage instead of two and Mirrorwind returns two instead of one. The oath also changes
the lights on the horse and bird. The choice is permanent for this journey.

## Fighting

- On foot, **R** or left click strikes. Three quick releases finish a combination.
  Hold for just over half a second for the blue flash of a heavy attack. One input can
  queue during the end of recovery. A held button cannot repeat a strike indefinitely.
- **Q** or right click dodges. A perfect dodge lights a counter. **Space** jumps.
  The timing follows physical contact with the charge, wave or marked ground.
  Wild predators hunt in the same world. Drive back a pursuing wolf, turn the pack
  with a counter or escape on the wing. A passing herd remains free to flee.
- On the wing, steer toward the heart and tap **R**. Speed above 68 m/s and a well-timed
  roll with **Q** or **E** reward a good approach. Cover can block the call.
- **G** casts Sunbreak on land or Mirrorwind in the sky. They share recovery across
  changes of form. **Z** spends Windstep to blink on foot, bolt on hooves or surge in flight.
- **H** shows the actions learned so far. The prompt, the journal and the help sheet
  use the current input device. A solo journal, photo or controls sheet pauses play.
  Use `?calm=1` or the system reduced-motion preference to soften the impacts.

## Beyond the bay

A world tree can hide an Ashen Hart. Its falling stars follow you until the mark stops.
Win to learn Starfall. Hold a strike past the blue flash until it turns white. Other trees
offer more clearings, and restored trees heal the Keeper. Visit distant island and spire
refuges to release more singers. Each distinct discovery contributes to the constellations.
At 7, 14 and 21 stars you earn a refill of breath with Windstep, faster recovery and another heart.

After the reunion and a first restored tree, select the red star in the journal.
Fly toward Red Mountain, hold the wingbeat and steer into the high wind. Land on the rim
to make camp. The dragon is bound by the star in its mouth. Dodge the fire and the teeth,
clear the sweep of its tail, then cast Starfall into the exposed star. Breaking all three
bonds frees the dragon and turns the bird's Windstep into Emberwind.

The dolphin is an optional return to the sea after the reunion. Answer the calf at
the reef or in deep water. A successful answer grants a burst of speed when you breach.

## Saves and retries

The browser records completed deeds, the oath, chosen route, freed singers, restored
trees and the mountain camp in `fernweh:` followed by the seed and `:crossing`. The
chart and discovered stars use their existing world records. The original coast survey
stays independent of the reshaped headland. Unbound has its own edits and discoveries.

A defeat restores health and puts you near the challenge. Reloading begins at a milestone
with completed deeds intact. A first visit to the rim creates a retry point even on reload.
Mid-fight health, cooldowns and exact coordinates are temporary. A partial or obsolete
record without an oath begins on foot. The journal flags a failed save.

Use `?seed=7` to start a different world without erasing the current one. `?roam=1`
opens free flight. Inviting a companion after earning wings leaves the solo story
for that session. Rooms share terrain, time and wildlife. Solo encounters stay local.

## Implementation

- `src/sim/crossing.js` owns progression and retries. `src/app/keeper.js` maps the
  traveller onto three bodies. `src/app/migration.js` turns events into sound, hit
  pauses, particles, camera movement and controller feedback.
- `src/sim/hart.js` handles ground strikes. `defence.js` connects those strikes to
  the predators pursuing the player. The Bell, mare, Hollow and dragon have separate
  encounter state. Terrain and route selection live in `headland.js`, `valleys.js` and
  `groves.js`. The Bell's landing and both sides of a dodge need to stay within reach.
- `src/render/hart-pose.js` and `bell-pose.js` drive the two new rigs. The bound dragon
  shares the dragon's existing clips. Its jaw and fire tests sample that pose.
  `src/render/mantle.js` attaches the Keeper's cloth and crown to the existing skeletons.

### Rebuilding the character art

From the repo root, run Blender in background mode. The exports in `assets/` ship with
the game. Players need no modelling software.

```sh
blender -b --factory-startup --python-exit-code 1 -P tools/blender/hart.py
blender -b --factory-startup --python-exit-code 1 -P tools/blender/bell.py
for body in wizard horse bird
do
  blender -b --factory-startup --python-exit-code 1 -P tools/blender/mantle.py -- "$body"
done
```

For editable scenes append `-- --blend /path/to/file.blend` to a creature command,
or `--blend /path/to/file.blend` after the mantle body. The mantle export holds only
the new geometry. The scene includes the underlying body for fitting and posing.

## Verification

`npm run check:crossing` runs the deterministic combat cases, scripted journeys
against a local WebGL2 build, then a simulated gamepad and touch in two orientations.
`CHROME_HEADLESS` can point at Playwright's headless shell. `?mode=title&paused=1`
selects a stepped journey with no persistent writes. The live save checks use an
isolated temporary browser profile and pause from inside the page.

For a human playtest, give someone the fresh title with no instructions. Watch whether
they can read the stag's charge and distinguish it from a shockwave, decide what they
are giving up with the oath, leave the stone without a hint, and find a second voice
after the first. Try a run with audio off and one with reduced motion. Scripted inputs
cover timing and reachability. Human players are needed to judge the difficulty curve.
