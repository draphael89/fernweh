# Track 6, beasts: the Great Dragon

What is there, its numbers, what is proved, what is not there, and what it asks of others. The
contract is `docs/unbound.md`; this page says only what that page does not.

## What is there

One dragon, thirty metres from snout to tail, in the world from the first tick of `?unbound=1`.

- **At peace** it keeps watch from a round of sky over the low country in view of the place you
  wake (seed 42: 1.5 km off, 270 m up, in the first picture of the world), goes home to the
  tallest free summit within 3.4 km to land and rest, breathes a little fire at the sky there,
  and comes out again. Its summit and its beat are found from the land, clear of held ground.
- **It sees you** within 300 m and comes. **`O`** calls it from anywhere: if it is far it is put
  640 m off toward its summit and arrives in about six seconds. **`'`** sends it home. Called
  after it is dead, another comes, whole.
- **The fight.** It arrives, hangs before you and roars. Then, by where you are:
  on the ground it strafes (a line of fire flown over you), comes down low to bite, sweep its
  tail and breathe, then lands spent for 3.6 s, which is when a horse can reach it; against a
  bird it stoops (it rears and folds for 1.3 s, then dives through where you will be) and
  breathes in the air. Below half its health it is enraged: shorter rests.
- **It can be hurt by anything.** It is 66 capsules of `S.combat` (kind `dragon`, team
  `beast`) over one health, placed each tick on the posed bones, feet included. Nothing of this
  track knows the bodies' attacks or any spell: they find it as they find a wolf, and a
  cataclysm on keys 5 to 8 wounds it through `S.blast` like anything else. One blow, however
  wide, lands once. Where it lands is worth: head 2, neck 1.3, body 1, leg 0.85, wing 0.75,
  tail 0.7 of the blow.
- **Staggered.** Blows about the head (and any blow of 90 or more) fill its poise; full, it
  flinches (the head thrown back and aside, one wing-beat broken), falls out of the air onto
  its breast, and lies 5.5 s worth half as much again to every blow. The ground it will fall
  on is marked while it falls. It gets up on the slope it lay on, its legs kept out of the
  ground the cross-fade to standing would put them under, and levels as it leaves the ground.
- **Its death.** Out of the air it rears, one wing gives, it falls breast first with its wings
  torn up over it, and the ground takes it: a crater (one edit, 42 m in radius, 5.5 m deep, a
  2.4 m rim; not in the sea and not on held ground), a blast that hurts. It comes to rest on
  its breast and one shoulder, the neck stretched along the earth with the head on it and the
  jaw nearly shut, both wings fallen open flat, the legs sprawled, the tail and its fluke laid
  out behind. Killed while it stands or lies on the ground it dies there, with no blast and no
  crater. 40 s later and 500 m away, another keeps the summit.
- **Lying, it is laid to the ground that is there** (`layDragon` in
  `src/render/dragon-pose.js`). The clip leaves every part at its own height over level
  ground; the ground it has fallen on is a crater's bowl or a hillside. So the trunk is set on
  the ground under the trunk and takes its slope, and each bone of the neck, the tail, each
  wing and each leg, root to tip, is tipped until its far end is as high over the ground under
  it as the clip had it over level ground. The picture and what can be struck are posed from
  the same turns. Looked at again every 6 ticks (every 30 once it has lain 5 s), each look
  come to by halves, so a spell that breaks the ground under it moves it and nothing jumps.
- **Its fire** burns through `S.blast` and the land's own fire: the ground blackens, trees
  fall, and more than 130 m from held ground the country catches. On held ground the fire
  still hurts who stands in it and the ground is left alone (sparks only). Over the sea, steam.
- **If you fall** it draws off for 5 s and does not stand over you; the fight goes on when you
  rise.

### How it is seen and heard (track 4's effects, track 3's eye)

- **The fire on the ground** is one fire of `S.fx.fire` for each breath (radius 4, power 0.9),
  carried along with the place the breath strikes and ended with it, over this track's own
  sparks of flame. A fire of `fx.fire` is a tall body of light: when the place it burns is
  within 15 m of the eye it is put out, and the sparks and the land's own flames stand for it,
  so that the player who is being burned can still see what burns them. Over water: one column
  of steam for the breath.
- **A landing, a fall when it is struck down:** a front of dust along the ground (`fx.wave`),
  clods of turf (`fx.debris`, small), a thud by its weight (`audio.thud`); the fall also a
  column of dust.
- **The crash of its death** is not `fx.explosion` (no fireball: nothing in it burns). It is
  earth and rock thrown (`fx.debris`), a column of dust that is gone in about eight seconds, a
  front along the ground, a shockwave and `audio.collapse` where the ground was cut. In the
  sea the blast keeps its own spray.
- **Its voice** is its own (`src/unbound/beasts/voice.js`): saws driven until they tear, a
  rattle, the hollows of a head, air through the teeth, made the way
  `src/unbound/fx/sound.js` makes the mode's voices and put into the game's mix through
  `S.game.audio.voice`. A roar (its challenge, its rage), a growl (before the jaws and the
  tail), a cry of pain (struck down, dying), and **the cry before its fire**, which is part of
  the warning: it starts on the tick the breath is warned of, lasts as long as the warning,
  and the breath drawn in rises through it until the fire comes.
- **To the fight's eye and the dodge** every warning is also sent as `windup { c, lands,
  attack, at }` and every blow as `strike { c, attack }` on the bus (`c` is its body's
  combatant; for its fall `lands` is the soonest it can land). `S.combat.of(c)` now answers
  for its bodies, so on foot track 3's eye frames it as the one winding up from the warning of
  the bite and of the tail to the blow, at every look (measured: 23 of 23, 16 of 16). The eye
  reaches 34 m: what it does from farther off (breath, strafe, swoop, its fall) the eye on
  foot does not frame, though the warning is sent. On the wing, this track's `aim` keeps the
  whole animal in the picture (`opts.foe` at its middle, not at the one capsule nearest), and
  holds it harder while a blow is coming.

## Numbers (`DRAGON` in `src/unbound/beasts/dragon-mind.js`)

Health 3200. A bolt is 34, the hooves 40, the talons 24 and half the bird's speed: about a
hundred blows, or far fewer with the spells (one stone of Starfall took 406).

| Attack | Its warning | From the warning to the first tick it can hurt (measured) | It takes |
|---|---|---|---|
| Bite | A growl; the head drawn back, a red light at the mouth, a ring closing on the place it will strike, fixed 0.33 s in | 1.15 s | 34 |
| Tail | A growl; it coils; a ring 30 m round it | 0.81 s (1.24 s to a wizard 24 m off) | 24 |
| Breath | Its cry, rising; the throat lights, the place is ringed; the ring follows you for 0.2 s, then is fixed, and the fire creeps from there at 1.5 m/s | 1.04 s | 9 every 0.25 s (36 a second; 54 from a whole breath stood in) |
| Strafe | Its cry; it turns in and comes down the line, the line marked | 1.71 s | the same fire |
| Swoop | A roar; it checks in the air, rears and folds | 1.31 s | 30 |
| Its fall when staggered | A gold ring under it | 1.65 s from 30 m up | up to 22, by how far it fell |
| The crash of its death | A gold ring under it, 46 m | 3.1 s from 58 m up | up to 90 |

Player health is 100, so nothing of it kills from whole in one touch. A wizard who runs out of
the line 0.34 s after the breath's warning is not burned, and one who dodges (`X`) late in the
bite's warning is not bitten.

## Files

| File | What it is |
|---|---|
| `src/unbound/beasts/index.js` | The track: where it lives, its bodies in `S.combat`, what each strike touches (by the posed body itself), its fire on the land, sight and sound of every act, the bar, `O` and `'`, the wing's aim, the check's handles |
| `src/unbound/beasts/dragon-mind.js` | Its mind, with no DOM and no services: acts (roost, approach, circle, strafe, swoop, low, bite, tail, breath, spent, down, die, home; `hang` for the check and the pictures), its flight, its numbers |
| `src/unbound/beasts/voice.js` | Its voice: `cry(k, t, how)` and the four cries |
| `src/render/dragon.js`, `dragon-pose.js`, `dragon-fire.js`, `hero-clips.js`, `assets/dragon.hero`, `tools/blender/dragon*.py`, `tools/dragon-check.mjs` | The creature itself: mesh, fourteen clips, the pose and hurtboxes, the fire. Fetched only under `?unbound=1` (nothing outside `src/unbound/beasts` imports them) |
| `tools/unbound/beasts.mjs` | The track's check: 60 claims |
| `tools/unbound/beasts/voice.mjs` | The voice written out by the game's own sound in an `OfflineAudioContext` and measured; by itself, `node tools/unbound/beasts/voice.mjs --out <folder>` writes the cries as `.wav` |

Bus, for anyone: `windup` and `strike` as above; `beasts:windup { attack, warn, lands, at }`
(every blow of its own, before it can land), `beasts:open { attack }` (the tick a strike can
first hurt), `beasts:strike`, `beasts:hit { part, dealt, hp, by, kind }`, `beasts:staggered`,
`beasts:slam`, `beasts:falling`, `beasts:crashed`, `beasts:death { at, crater }`, and every act
of its mind as `beasts:<name>`.

## What is proved (`npm run check:unbound -- --only beasts`)

With the keys and the mouse, each beside a control that comes out the other way: it is drawn
(46,000 pixels of the picture are its own at 48 m, and none when it is taken away); each of bite,
tail, breath, strafe, swoop and its fall is announced at least 0.5 s before it can hurt, and of
every hurt it gives in the whole check none comes unwarned (a bite forged with no warning is
seen as unwarned); a wizard who presses `X` in the bite's warning keeps all his health, and one
who presses nothing loses 34; its cry goes up at the warning of the breath and is over as the
fire comes, is heard through the game's own sound late by the distance and not flattened, and
its top end rises through it (a plain roar's does not); its fire takes 54 from a wizard who
stands in it and nothing from one who ran; open ground is blackened and held ground is not; the
horse at its foot, the wizard's bolt and the bird's talons each wound it, and none does from out
of reach or with the button not pressed (the bolt is a thing thrown at 125 m a second: the row
waits for it tick by tick and bounds how late it may land, 23 ticks from 34 m); on foot the
eye frames it as winding up through the whole warning of the bite and of the tail, holds
nothing as winding before the warning, and frames nothing of it from beyond its 34 m; with its
health gone it dies of the bird's talons, falls without being borne up again and lies still on
the ground, every bone of it within 0.05 m of the height the lying pose means over the ground
under it (the same pose not laid to the crater has its tail 6.9 m under the bowl's rise);
struck down it lies the same way (0.04 m; not laid, 3.1 m off) and gets up with no leg bone
nearer the ground than 0.2 m (with nothing keeping them out, 3.2 m under it); `O` brings
another; Starfall on key 5, cast with the key and nothing else, wounds it (406 of 3200) and
nothing does with no key; every warning and every blow is also on the bus as `windup` and
`strike`.

The creature's file has its own check, `node tools/dragon-check.mjs` (17 claims; 19 with
`--proof`, the matrices Blender itself evaluated). Three of them are that struck, dying,
falling and brought down no part of it passes through another, measured between the middle
lines of bones and across each sail from finger to finger: no leg nearer its own head than
3.5 m (5.07), neither wing nearer the other than 1.5 m (2.99), in the air neither tail nor leg
nearer a sail than 1.5 m (2.70, 3.27). Their control swings one wing through the other and
must find it. The file the judge saw fails all three (a forepaw 2.18 m from the middle of its
own jaw, the wings 0.03 m apart, a hind leg 0.03 m from a sail), and so did the first rebuild
of the fall, which looked right in pictures: its wings met over its back (0.01 m).

## What is not there

- One dragon, one kind. No second at the volcano, no young, nothing else in this track.
- On foot it can be struck when it is low, landed or down. A wizard cannot look up at it while
  it circles: the eye on foot does not tilt to a thing in the sky (see below).
- On foot the eye frames it only within its own 34 m. Its breath (57 m), its strafe, its swoop
  and its fall when struck down are warned of from farther off than that, and the eye holds
  nothing of it then (measured: 0 of 20, 34, 26 and 33 looks). Asked of track 3 below.
- The swoop is for the bird. On the ground it pulls out 28 m up and does not reach you. When
  it strikes the bird the world stands still for nine ticks (the mode's own freeze on a heavy
  hit): that is the only stop in the dive.
- Standing, it does not fit its feet to a slope: it lands only on ground near enough level
  (`standable`), but struck down on a hillside it gets up along the slope it lay on, and where
  the ground is rough under it a foot can still stand a little over the ground or in it.
- In the tail swipe its wings are drawn in so far that the inner finger tips pass 0.24 m from
  each other behind its back for a moment (1.1 s in). Measured, not changed: the swipe was not
  one of the judge's faults, and the body is spinning through it.
- Lying on level ground, 4 of its 45,133 vertices are more than 0.1 m under it (the worst
  0.14 m, at the low wing's arm and one thigh).
- A page stepped by hand has no sound, so no check hears the game play the cry in a fight: the
  check proves it is asked for on the right tick, and what the same code puts out offline.
- It does not fight other animals, and it is not in co-op: each page has its own.
- The land's height is known to 2 m only within 128 m of the player (48 m beyond). A dragon
  that dies farther off than that is laid on the coarse ground and may sit a little into a
  slope or over it.

## Asked of others

- **Track 2:** a combatant of many capsules over one health. Here it is 66 combatants that
  share `hp` and are all shielded for half a tick after any of them is struck, so that the
  hooves' round or a blast lands once. `combat.add({ parts })` would say it properly.
- **Track 2:** the foe's bar names whoever the player last struck, so a boss has two bars. This
  track hides its own while `#unbound-foe` shows the dragon's name. A `boss: true` on a
  combatant that the foe's bar leaves alone would be cleaner.
- **Track 2:** the bolt is bent toward the combatant nearest the middle of the picture, judged
  by each capsule's own size. A beast of many small capsules is forgiven less than one wolf.
- **Track 3 (controls):** an eye on foot that leans to a great foe farther off than 34 m (its
  breath is warned of from 57 m, its strafe from 155 m, its swoop from 197 m: the check's row
  "from beyond the eye's 34 m it frames nothing of it" turns over when this is done) and
  can look up at one overhead, as the bird's does (`opts.foe`); and that takes the foe's whole
  body, not one capsule of it (on the wing this track overwrites `opts.foe` with the dragon's
  middle when the part controls chose is one of its own). And with no pointer lock `A`/`D`
  turn the wizard instead of stepping aside: the check's wizard is stood side-on to the fire so
  that `W` is the way out of it.
- **Track 4 (fx):** a fire that can be stood near. `fx.fire` of any size whites out the
  picture when the eye is inside it, so this track puts its fire out within 15 m of the eye; a
  fire that thinned as the eye came into it would let it burn where the player stands. And
  `fx.debris` of kind `earth` read as grey boulders on the grass at the sizes first tried (0.5
  to 0.8), so a landing now throws it at 0.2 to 0.3: a `turf` kind (dark, flat, soon gone)
  would suit a landing on grass. And the smoke of `fx.fire` outlives the fire by seven seconds
  whatever is asked: a breath leaves a black column 50 m tall for some fifteen seconds, which
  can stand between the eye and the dragon.
- **Track 4:** sound.js's helpers (`placed`, `standing`, the far-off filter) are not exported,
  so `voice.js` has its own copy of where a voice comes from. An exported `placed(k, how)`
  would let another track's voice sit in the same space by the same rule.
- **Lead:** the ownership table gives track 6 `src/unbound/beasts/**` and `src/render/beasts.js`
  but not the dragon's own files (`src/render/dragon.js`, `dragon-pose.js`, `dragon-fire.js`,
  `hero-clips.js`, `assets/dragon.hero`, `tools/dragon-check.mjs`). This track changed
  `dragon.js` (it is lit by `fx.light`, and gives its header), `dragon-pose.js` (hurtboxes
  for the lower limbs) and `dragon-fire.js` (the fire seen down its length thins, so it is
  not a ball and the dragon shows behind it). Please add them to the table.
- **Lead:** `docs/unbound.md` gives `assets/dragon.hero` as 3.6 MB. Built again with two-faced
  sails and the fluke it is 4.0 MB (3,998,444 bytes), still fetched only under the flag.
- **Lead:** `tools/splice-check.mjs` counts the lit places; `dragon.js` is one more
  (`LIT_AT('wp')` before each of its two `litPBR` calls) and is not in its list.
- **Lead:** `game.spawn` is not where the player wakes; `wonders.departure` is. This track reads
  `S.game.wonders.departure`. A `S.player.woke` would say it.
- **Lead:** the brief names `S.terrain.guarded`; the service has `held(x, z, r)`, and that is
  what is called.
- **Lead:** the check kit steps a page with no sound. A kit that could start the game's sound
  on an `OfflineAudioContext` for a scene would let a track prove what is heard in a fight,
  not only what was asked for.

## The file, built again (after the judge)

`assets/dragon.hero` is built by `tools/blender/dragon.py` (Blender 5.2, about ten seconds, the
same bytes each time):

    PYTHONDONTWRITEBYTECODE=1 /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      --python-exit-code 1 --python tools/blender/dragon.py -- --out assets/dragon.hero --proof <file>
    node tools/dragon-check.mjs --proof <file>

What the rebuild changed (45,133 vertices, 69 bones, 29 capsules of its own, lower limbs among
them):

- **Lying** (`lying`, `settle` in `dragon_clips.py`): authored loosely on its breast and right
  shoulder, then every chain of it is laid on level ground bone by bone, each bone's end at its
  own clearance, never steeper than a set angle, the wing's arm and hand and the feet turned
  flat about their own length. `crash` ends there; `fall` and `death` come to it breast first.
- **The hit** is a flinch: head thrown back and aside, one wing buckled and one flung up, the
  body jolted 9 degrees round and 11 over, back in 0.7 s. No roll.
- **The tail ends in a fluke** (`tail_blade` in `dragon_anatomy.py`, `fluke` in
  `dragon_paint.py`): a leaf of the hide's own red on a midrib that is the tail's last ring,
  bound to the tail's own bones, darker toward a worn edge, with a low crest so that from the
  side it is not a line.
- **The wing membranes** are two faces and a hem (`two_faced` in `dragon_wing.py`: 16 cm
  through where a sail is rooted, 11 cm at its free edge), and the shader (`src/render/dragon.js`) paints
  them as skin: dark where they are rooted at the bones, paler and letting more light through
  in the middle of each panel, with faint veins that fan from the finger bones.
- **Hovering** it is no longer the same on both sides (a little bank, the neck and head to one
  side, the legs unpaired); biting, its wings are held high, clear of its body.

The same pass left alone: glide, flap, stoop, dive, land, stand and the tail swipe.
