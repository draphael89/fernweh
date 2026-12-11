# Track 6, beasts: the Great Dragon

What is there, its numbers, what is proved, what is not there, and what it asks of others. The
contract is `docs/unbound.md`; this page says only what that page does not.

## What is there

One dragon, thirty metres from snout to tail, in the world from the first tick of `?unbound=1`.

- **At peace** it keeps watch from a round of sky over the low country in view of the place you
  wake (seed 42: 1.4 km off, 270 m up, in the first picture of the world), goes home to the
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
- **It can be hurt by anything.** It is 62 capsules of `S.combat` (kind `dragon`, team
  `beast`) over one health, placed each tick on the posed bones, feet included. Nothing of this
  track knows the bodies' attacks or any spell: they find it as they find a wolf. One blow,
  however wide, lands once. Where it lands is worth: head 2, neck 1.3, body 1, leg 0.85, wing
  0.75, tail 0.7 of the blow.
- **Staggered.** Blows about the head (and any blow of 90 or more) fill its poise; full, it
  flinches, falls out of the air, and lies 5.5 s worth half as much again to every blow. The
  ground it will fall on is marked while it falls.
- **Its death.** Out of the air it rears, goes limp, falls, and the ground takes it: a crater
  (one edit, 30 m, not in the sea and not on held ground), a blast, and it lies where it fell.
  Killed while it stands or lies on the ground it dies there, with no blast and no crater.
  40 s later and 500 m away, another keeps the summit.
- **Its fire** burns through `S.blast` and the land's own fire: the ground blackens, trees
  fall, and more than 130 m from held ground the country catches. On held ground the fire
  still hurts who stands in it and the ground is left alone (sparks only). Over the sea, steam.
- **If you fall** it draws off for 5 s and does not stand over you; the fight goes on when you
  rise.

## Numbers (`DRAGON` in `src/unbound/beasts/dragon-mind.js`)

Health 3200. A bolt is 34, the hooves 40, the talons 24 and half the bird's speed: about a
hundred blows, or far fewer with the spells.

| Attack | Its warning | From the warning to the first tick it can hurt (measured) | It takes |
|---|---|---|---|
| Bite | The head drawn back, a red light at the mouth, a ring closing on the place it will strike, fixed 0.33 s in | 1.15 s | 34 |
| Tail | It coils; a ring 30 m round it | 0.81 s (1.24 s to a wizard 24 m off) | 24 |
| Breath | The throat lights, the place is ringed; the ring follows you for 0.2 s, then is fixed, and the fire creeps from there at 1.5 m/s | 1.04 s | 9 every 0.25 s (36 a second; 54 from a whole breath stood in) |
| Strafe | It turns in and comes down the line, the line marked | 1.71 s | the same fire |
| Swoop | It checks in the air, rears and folds | 1.31 s | 30 |
| Its fall when staggered | A gold ring under it | 1.65 s from 30 m up | up to 22, by how far it fell |
| The crash of its death | A gold ring under it, 46 m | 3.1 s from 58 m up | up to 90 |

Player health is 100, so nothing of it kills from whole in one touch, and a wizard who runs out
of the line 0.34 s after the breath's warning is not burned.

## Files

| File | What it is |
|---|---|
| `src/unbound/beasts/index.js` | The track: where it lives, its bodies in `S.combat`, what each strike touches (by the posed body itself), its fire on the land, sight and sound of every act, the bar, `O` and `'`, the check's handles |
| `src/unbound/beasts/dragon-mind.js` | Its mind, with no DOM and no services: acts (roost, approach, circle, strafe, swoop, low, bite, tail, breath, spent, down, die, home), its flight, its numbers |
| `src/render/dragon.js`, `dragon-pose.js`, `dragon-fire.js`, `hero-clips.js`, `assets/dragon.hero`, `tools/blender/dragon*.py`, `tools/dragon-check.mjs` | The creature itself: mesh, fourteen clips, the pose and hurtboxes, the fire. Fetched only under `?unbound=1` (nothing outside `src/unbound/beasts` imports them) |
| `tools/unbound/beasts.mjs` | The track's check: 39 claims |

Bus, for anyone: `beasts:windup { attack, warn, lands, at }` (every blow of its own, before it
can land), `beasts:open { attack }` (the tick a strike can first hurt), `beasts:strike`,
`beasts:hit { part, dealt, hp }`, `beasts:staggered`, `beasts:slam`, `beasts:falling`,
`beasts:crashed`, `beasts:death { at, crater }`, and every act of its mind as `beasts:<name>`.

## What is proved (`npm run check:unbound -- --only beasts`)

With the keys and the mouse, each beside a control that comes out the other way: it is drawn
(46,000 pixels of the picture are its own at 48 m, and none when it is taken away); each of bite,
tail, breath, strafe, swoop and its fall is announced at least 0.5 s before it can hurt, and of
every hurt it gives in the whole check none comes unwarned (a bite forged with no warning is
seen as unwarned); its fire takes 54 from a wizard who stands in it and nothing from one who
ran; open ground is blackened and held ground is not; the horse at its foot, the wizard's bolt
and the bird's talons each wound it, and none does from out of reach or with the button not
pressed; with its health gone it dies of the bird's talons, falls without being borne up again
and lies still on the ground; `O` brings another.

## What is not there

- One dragon, one kind. No second at the volcano, no young, nothing else in this track.
- On foot it can be struck when it is low, landed or down. A wizard cannot look up at it while
  it circles: the eye on foot does not tilt to a thing in the sky (see below).
- The swoop is for the bird. On the ground it pulls out 28 m up and does not reach you.
- The wing membranes and the fire are drawn as the earlier builder left them, with the faults
  listed in the report of this track.
- It does not fight other animals, and it is not in co-op: each page has its own.

## Asked of others

- **Lead:** the ownership table gives track 6 `src/unbound/beasts/**` and `src/render/beasts.js`
  but not the dragon's own files (`src/render/dragon.js`, `dragon-pose.js`, `dragon-fire.js`,
  `hero-clips.js`, `assets/dragon.hero`, `tools/dragon-check.mjs`). This track changed
  `dragon.js` (it is lit by `fx.light`, and gives its header) and `dragon-pose.js` (hurtboxes
  for the lower limbs). Please add them to the table.
- **Lead:** `tools/splice-check.mjs` counts the lit places; `dragon.js` is one more
  (`LIT_AT('wp')` before each of its two `litPBR` calls) and is not in its list.
- **Lead:** `game.spawn` is not where the player wakes; `wonders.departure` is. This track reads
  `S.game.wonders.departure`. A `S.player.woke` would say it.
- **Lead:** the brief names `S.terrain.guarded`; the service has `held(x, z, r)`, and that is
  what is called.
- **Track 2 (combat):** a combatant of many capsules over one health. Here it is 62 combatants
  that share `hp` and are all shielded for half a tick after any of them is struck, so that the
  hooves' round or a blast lands once. `combat.add({ parts })` would say it properly.
- **Track 2:** the foe's bar names whoever the player last struck, so a boss has two bars. This
  track hides its own while `#unbound-foe` shows the dragon's name. A `boss: true` on a
  combatant that the foe's bar leaves alone would be cleaner.
- **Track 2:** the bolt is bent toward the combatant nearest the middle of the picture, judged
  by each capsule's own size. A beast of many small capsules is forgiven less than one wolf.
- **Track 3 (controls):** an eye on foot that can be tilted up without the pointer locked, or
  that leans to a great foe overhead as the bird's does (`opts.foe`). And with no pointer lock
  `A`/`D` turn the wizard instead of stepping aside: the check's wizard is stood side-on to the
  fire so that `W` is the way out of it.
- **Track 4 (fx):** `fx.fire`, `fx.debris` and `fx.air` are called with optional chaining
  (`fx.fire?.(at, { radius, life })`, `fx.debris?.(at, { n, speed, size, kind, up, radius })`,
  `fx.air?.(at, { radius, height, life, kind, rise })`). Until they are there the fire on the
  ground is this track's own particles and lights.
- **Whoever builds the dragon's file again:** `tools/blender/dragon_rig.py` now lists the lower
  limbs in `HURTBOXES`; until `assets/dragon.hero` is built again `dragon-pose.js` adds them to
  what the file lists (it will not add them twice).
