# Unbound

Unbound is a second way into the same world: the mode that holds the god powers and the fighting.
"Take wing" stays the calm journey. It is never given the powers. It may one day be given the
prettier world, and that is the owner's call at the merge, not a track's: while the tracks are
being built, everything new stays behind the flag (rule 3 below).

This page is the contract for the seven tracks that build Unbound side by side. It says what is
there now, what each track is handed, which files are whose, and the rules that keep seven
branches able to merge.

## The mode

| | |
|---|---|
| Address | `?unbound=1`. Every other word of the address is kept (`?seed=`, `?quality=`, `?time=`, ...). |
| Title | A second button, **Unbound**, beside **Take wing**. Either button on the other address opens the page again under its own address and begins at once (`reopen()` in `src/main.js`). |
| With a companion | There is no Unbound. `?unbound=1&room=x` reads as unset (`UNBOUND` in `src/world/edits.js`), and `L` (invite) refuses while in the mode. |
| Without the flag | Nothing changes: no file under `src/unbound/` is fetched, no shader gains a line, no key is listened for. `node tools/hunt-parity.mjs --base <an untouched copy>` proves state and pixels the same. |
| The land | Unbound has the sandbox's blade (`B`, right button, `U`) and its own cuts. Cuts are permanent per world and kept under `fernweh:unbound:<seed>:edits`, apart from the sandbox's. |
| Lazy | `src/main.js` imports `src/unbound/index.js` with `await import()` only under the flag. Heavy assets a track adds are fetched lazily too. |

Run it: `npm run play`, then `http://localhost:4377/?unbound=1`. Port 4377 is the player's: an agent
serves its own copy with `node tools/serve.mjs --port <another>`, or lets a check start one. For a page that moves only when
told (what every check uses): `?unbound=1&paused=1&quality=1&time=11`, then `__fernweh.step(n)`.

Check it: `npm run check:unbound` (below).

## What is there now: the walking skeleton

Thin, and real from end to end. Each line is proved by `npm run check:unbound`.

- Three bodies, changed at once with **1** (bird), **2** (horse), **3** (wizard on foot), on the
  ground or in the air. The new body answers the hands in the same tick. A body called up in the
  air comes down on its feet without a stagger. In the sea you are the dolphin, as in the calm
  game: 2 and 3 rest there, and 1 leaves the water on the wing the game's own way.
- One attack each on the **left button**: the bird's talons (a cone ahead, harder the faster it
  flies), the horse's hooves (a round blow ahead of it), the wizard's bolt (a line from the hand,
  bent a little toward what is nearest the middle of the picture).
- Wolves and bears come for you. Each warns before it strikes (a wolf crouches 0.7 s, a bear
  rears 1.0 s, a red ring closes under it, it gives voice) and a strike only lands on a player
  still in reach when the warning ends. No more than two strike at a time.
- Health, a fall, and rising again whole after 2.2 s, on the wing, safe for 3.5 s.
- One spell, **4**, Smite: a warning of 0.55 s on the ground you look at, then a crater 52 m
  across cut into the land for good, everything within 36 m hurt and thrown, trees felled, the
  ground blackened, a light that falls on the land around, a shock ring over the picture, an
  impact frame, and the sound of it. On held ground the cut is refused, the reason is said, and
  the blow still falls on whatever stands there.
- A key card on screen (**`** hides it), a health bar, a bar for the foe you are fighting.

## How it is put together

```
src/main.js ── the fixed hooks ──> src/unbound/index.js   (the one composition root)
                                     ├─ services/   made once, shared by every track
                                     │    time  bus  keys  hud  terrain  fx  audio  combat  player  blast
                                     └─ tracks, each `create(S)` with the same hook shape
                                          controls  combat  spells  fx  world  beasts  living
```

A tick, in order (120 a second):

1. `frozen(dt)`: if a hitstop holds the world, the tick does not happen.
2. `input(cmd, dt, look)`: `time.advance`, `keys.take`, each track's `input(cmd, dt)`, then the player service.
3. The game moves the body, the living world and its own things.
4. `aim(opts, dt)`: each track's `aim`, then the game places the camera.
5. `after(dt)`: `combat.step`, `player.step`, each track's `step`, each track's `after`, `fx.step`, `keys.done`.
6. `prompt()`: the last `S.say()` while it lasts (news: a spell refused, and why), else the first
   track with a standing line to say.

A frame: `eye(eye, alpha, dt)` for each track, then `view(picture, alpha, dt)`: the player
service, the combat service, each track, then `fx.view` (which packs lights, rings and the impact
frame into the picture).

### The hooks `src/main.js` calls

This is the whole set, and it is fixed. No track edits `src/main.js`.

| Hook | When | Returns |
|---|---|---|
| `createUnbound(game)` | once, after everything else is made | the object with the hooks below, plus `services` and `tracks` |
| `frozen(dt)` | first thing in a tick | `true` to skip the tick |
| `rate()` | once a frame, by the loop | the share of real time to let through (1 = all) |
| `input(cmd, dt, look)` | before the body moves, in play | the command to use |
| `aim(opts, dt)` | before the camera is placed | nothing: it writes `opts.focus` / `opts.foe` |
| `after(dt)` | after the body and the living world moved | nothing |
| `prompt()` | each tick | a line or `null` |
| `eye(eye, alpha, dt)` | each frame, before the picture is made | nothing: it may nudge `eye` |
| `view(picture, alpha, dt)` | each frame, before `renderer.render(picture)` | nothing: it adds to `picture` |
| `busy()` | when the sandbox asks whether the blade is free | `true` to keep it sheathed |
| `begin()` | when the title is left | nothing |

`game` is everything `src/main.js` is made of, handed over whole so that nothing a track comes
to need is a reason to change that file: `params, seed, stepped, calm, inHand, gl, canvas,
renderer, land, clock, flight, camera, input, touch, audio, effects, plants, wonders, wonderView,
creatureView, bird, horse, traveller, living, mystery, sleeper, calls, signs, flow, juice, coop,
spells, ui, loop, events, photo, sea, survey, log, region, spawn, homeArch, getMode(), getSheet(),
getQuality(), simTime(), say(line), toast(text), recordTale, witness, danger, happened(name, data),
addFlash(amount), setFade(to), goTo(to), stand(at), begin(), openSheet, wakeElsewhere, solidsAround,
standing, lockPointer`. A track reaches it as `S.game`. Prefer a service where one exists.

### A track module

`src/unbound/<track>/index.js` exports `create(S)` (it may be `async`) and returns any of:

```js
{
  name,                         // for messages
  input(cmd, dt) -> cmd,        // before the body moves: read keys, change what the body is asked to do
  step(dt),                     // after the body and the living world have moved: the track's own tick
  after(dt),                    // after every track's step: for what must see the others' work
  aim(opts, dt),                // before the camera is placed. Soft framing only, never a lock:
                                //   opts.focus = { x, y, z }  on the ground (the eye leans to it within 10 m)
                                //   opts.foe = { pos: [x, y, z], phase }  on the wing
  eye(eye, alpha, dt),          // the eye a frame is drawn from: push or widen it, never take it over
  view(picture, alpha, dt),     // what a frame is drawn with: add to it
  prompt() -> string | null,    // a line to say this tick
  busy() -> boolean,            // true while the track has the player's aim (the blade stays sheathed)
  begin(),                      // play has begun
  renderers: { solids, veils, overlays },   // things to draw, given to the renderer once (below)
  check,                        // handles for the track's own check, read as __fernweh.debug.unbound.tracks.<track>.check
  dispose(),
}
```

Tracks are made and stepped in this order: controls, combat, spells, fx, world, beasts, living.
A hook that throws is reported once on the console and the tick goes on without it.

`S`, the services, is the same object for every track:

```js
S = { game, time, bus, keys, hud, terrain, fx, audio, combat, player, blast,
      life,                 // game.living.life: the life sim
      say(line, seconds = 4),   // a line at the foot of the picture, in the game's own voice
      rng(name),            // a seeded stream of chance by name (never Math.random)
      tracks }              // the other tracks by name, once all are made
```

## The services

Calls marked *root only* are for `src/unbound/index.js`.

### `S.time` (`services/time.js`)

```js
time.now            // seconds Unbound has run; only ticks in which the world moved count
time.ticks          // the same in ticks (1/120 s)
time.held           // ticks of a freeze still to come
time.calm           // true under ?calm=1: no freeze, no flash, no shake
time.rng(name)      // -> a seeded rng (createRng); same seed and name, same stream
time.hitstop(n)     // the world stands still n ticks (at most 16). The heaviest hits only
time.slow(scale, n) // time runs at `scale` (0.05 to 1) for the next n ticks
// root only: frozen(), rate(), advance(dt)
```

### `S.bus` (`services/bus.js`)

```js
bus.on(name, fn) -> off     // fn(data); call off() to stop listening
bus.emit(name, data)
```

Events sent today:

| Name | Data | Sent by |
|---|---|---|
| `combatant` | `{ c, added }` | combat service |
| `hit` | `{ target, hit, dealt, killed, at }` | combat service, for every hit |
| `death` | the same | combat service |
| `hurt` | `{ hit, dealt, hp }` | player service |
| `fallen` | `{ hit, at }` | player service |
| `respawn` | `{ at }` | player service |
| `shift` | `{ from, to }` | player service |
| `attack` | `{ form, at, hits, dealt, killed }` (`at`: the time) | combat track |
| `windup` | `{ c, foe, lands }` (`lands`: the time it will strike) | combat track |
| `strike` | `{ c, foe, lands }` (`lands`: whether it hit) | combat track |
| `cast` | `{ spell, at, lands }` | spells track |
| `blast` | `{ blast, at, radius, hits, killed, felled, crater }` | blast service |

A track that sends a new event names it `<track>:<what>` so that two tracks cannot pick the same name.

### `S.keys` (`services/keys.js`)

```js
keys.bind(verb, { codes, owner, says, hold = false })
    // codes: KeyboardEvent.code names, or Mouse0..Mouse4. owner: your track's name.
    // says: the words the key card shows. Throws if a key is the game's own, is taken,
    // or is not kept for `owner` in src/unbound/keymap.js. Found when the page loads, not in play.
keys.on(verb, fn)       // fn() in the tick a press is taken
keys.tapped(verb)       // true for the one tick a press is taken in
keys.held(verb)         // true while the key is down
keys.card()             // -> [{ verb, keys, says, owner, hold }]
keys.verbs              // Map of the verbs bound
// root only: take(), done(), dispose()
```

Keys are heard only in play (not under a sheet, a photograph or the title). The left button is
heard only on the canvas and only while the blade is put away.

### `S.hud` (`services/hud.js`)

```js
hud.panel(name, place) -> HTMLElement   // id "unbound-<name>"; asked again by the same name, the same panel
    // place: 'top-left' | 'top' | 'top-right' | 'left' | 'centre' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'
hud.bar(into, { label, foe }) -> { el, set(share, words), remove() }
hud.root, hud.shown
// root only: show(on), dispose()
```

Taken today: `health` (top-left), `foe` (top), `fallen` (centre), `keys` (bottom-left). The HUD
is in the picture only in play: a photograph, a sheet and the title have none of it. The hud
writes its own CSS; a track that needs more adds a `<style>` of its own, with class names that
begin `ub-<track>-`.

### `S.terrain` (`services/terrain.js`)

```js
terrain.height(x, z)        // the ground, m above the sea (cheap, from the heights kept near the traveller)
terrain.surface(x, z)       // the ground, or the sea where it lies over it
terrain.wet(x, z)
terrain.info(x, z)          // climate and the like
terrain.query(points)       // -> exact heights from the GPU for [[x, z], ...]. Slow: not every tick
terrain.look(point = [0.5, 0.5])   // what the eye first meets through a point of the picture:
                            //   { kind: 'land' | 'sea' | 'sky', at: [x, z], y, t }  (no `at` for sky). GPU: slow
terrain.ray(from, dir, far = 1200) // -> { at: [x, y, z], t, kind } or null. Cheap, true near the traveller
terrain.held(x, z, r)       // the guards (held places) within r of a point: [{ kind, id, say, a, b, r }]
terrain.planCrater({ at: [x, z], r, deep, rim })   // -> { ok: true, crater, deep } | { ok: false, why, guard }. GPU: slow
terrain.dig(planOrWant)     // -> { ok: true, cast, crater } | { ok: false, why }. Refused, nothing changes
terrain.undo()              // takes back the last change to the land
terrain.reachOf(r)          // how far out a crater of radius r changes anything (1.5 r)
terrain.edits               // the edits that stand, read only
```

Weigh a cut while the blow is on its way (`planCrater` during the warning), and dig when it lands.

### `S.combat` (`services/combat.js`)

The one place a hit is dealt. Everything that can be hurt is a combatant:

```js
c = { id, kind, name, team, radius, height, mass, maxHp, hp, alive, x, y, z,   // y: its feet
      staggerUntil, safeUntil, native,       // native: the life sim's animal, if it is one
      onHit(hit, told), onDeath(hit), push(vx, vy, vz) }
```

Teams: `'player'`, `'wild'` (wolf, bear, eagle), `'grazer'` (never hostile). A track adds its own
team names for its own sides. Animals of the living world within 460 m of the player are
combatants without anyone adding them (`id: 'life<n>'`), with their health read from and written
to the life sim; their full health is `NATIVE_HP[species] * (0.5 + 0.5 * size)`.

```js
combat.add(spec) -> c       // spec: { id?, kind, name?, team, radius, height, mass, maxHp, hp?,
                            //         at: () => [x, y, z]  (or x, y, z), onHit, onDeath, push }
combat.remove(cOrId)
combat.damage(target, hit) -> { dealt, killed, hp, blocked }
    // hit: { amount, by?, kind?, from?: [x, y, z], knock?, lift?, stagger?, heavy?, at? }
    // Does all of it: the health, the knockback (target.push), the stagger, the spark (fx.hit),
    // the sound (audio.hit), a freeze if heavy or a kill, onHit/onDeath, the bus.
combat.get(id), combat.of(native), combat.all(), combat.count
combat.hostile(a, b)
combat.middle(c) -> [x, y, z]
combat.reachTo(c, p)        // how far a point is from c's body (less than nothing: inside)
combat.sphere(p, r, who)    // -> [{ c, d }] nearest first
combat.segment(a, b, r, who)   // -> [{ c, d, t, at }] first met first
combat.cone(apex, dir, range, half, who)   // -> [{ c, d }]
    // who: { team?, except?, dead?, where?: (c) => boolean }
combat.shield(c, seconds)   // safe from every hit
combat.staggered(c)
combat.flight(native)       // a thrown animal's height and turn, or null
combat.brain(sp, fn) -> off // sp: 'wolf' | 'bear' | 'eagle'. fn(life, animal, dt) each think (5 a second);
                            // return true when you decided for that animal. Several may be given: the first to say true wins
// root only: step(dt, px, pz), view(picture)
```

### `S.player` (`services/player.js`)

```js
player.form                 // 'bird' | 'horse' | 'wizard' ('dolphin' in the sea, where Unbound's verbs rest)
player.FORMS                // ['bird', 'horse', 'wizard']
player.combatant            // the player as a combatant: id 'player', team 'player'
player.hp, player.maxHp, player.alive
player.sinceShift, player.shifts, player.sinceHurt, player.staggered
player.body()               // the game's own account: { form, pos, x, y, z, yaw, heading, pitch, speed, agl, ... }
player.feet() -> [x, y, z]
player.middle() -> [x, y, z]
player.clear()              // m above the ground or the sea
player.facing()             // unit vector along the ground
player.aim(far = 400)       // -> { eye, from, dir, met, at } along the eye's line (cheap; met is terrain.ray's answer or null)
player.shift(to) -> boolean // changes body at once
player.push(vx, vy, vz)
player.hurt(amount, hit), player.heal(amount)
player.safe(seconds), player.isSafe
player.fallen               // 0 to 1 while fallen, else null
player.legs                 // the wizard's own legs while that is the body (src/hunt/legs.js)
// root only: input(cmd), step(dt), view(picture, alpha)
```

The player service holds the traveller's one extension slot (the wizard on foot). Nothing else
in Unbound may call `traveller.setExtension`. Things of the base game that would carry the player
off (`canSeize`) take health instead.

### `S.blast` (`services/blast.js`)

The one place anything blows up. A spell, a meteor, a dragon's breath: each calls it and gets
every consequence, so none can be forgotten.

```js
S.blast({ at: [x, y, z], radius, damage, fling, lift, by, kind,
          crater,          // one weighed by terrain.planCrater(), or { r, deep, rim } to weigh now (slow)
          fell = true, scorch = true, fire = false, shock = true, startle = true,
          fx = true, sound = true, heavy })
  -> { hits: [{ c, dealt, killed }], killed, felled, crater: { ok, why?, cast? } | null }
```

Damage and throw fall away from the middle to nothing at `radius`. `by` is never hurt by it.

### `S.fx` (`services/fx.js`)

```js
fx.HUES                     // ember, gold, white, arc, blood, dust, smoke, earth
fx.particles(kind, n, at, opts)   // kind: 'dust' | 'drop' | 'feather' | 'leaf' | 'spark' | 'flame'
fx.ring(at, { from, to, life, width, colour, power, lie: 'flat' | 'wheel' | 'wave', yaw, soft })
fx.light(at, { colour, power, reach, life, rise }) -> { at, power, end() }
    // A light that falls on land, plants and animals. Eight at once, the strongest near the eye
fx.shockwave(at, { reach, life, strength })   // a ring that bends the picture as it goes out
fx.shake(strength, { tight })
fx.hitstop(n)
fx.flash(amount)
fx.impact({ ticks, split, flip, ink, paper })   // an impact frame: the picture struck into two tones
fx.scorch(x, z, r)
fx.hit(at, { heavy, killed, amount, kind })     // the spark of any hit (combat.damage calls it)
fx.explosion(at, r, { colour, wet })
// root only: step(dt), view(picture), clear()
```

### `S.audio` (`services/audio.js`)

```js
audio.play(name, data)              // one of the game's own sounds (src/audio/audio.js event())
audio.at(name, at, extra, range)    // the same, heard from a place
audio.heardFrom(at)
audio.hit(at, { heavy, killed, kind })   // combat.damage calls it for every hit
audio.blast(at, size)
audio.cast({ heavy }), audio.charge(), audio.swing()
```

These reuse sounds the game already has. Sounds made for Unbound are track 4's to add.

## Render seams

Nothing here is in any shader without the flag.

| Seam | How to use it |
|---|---|
| Things to draw | A track returns `renderers: { solids, veils, overlays }`. A solid has `draw(frame, view, planes)` and may have `makeReady(frame, view, planes)`, `drawGlow`, `drawShadow(seen, view, planes, k)`, `prepareUnderwater`, `drawUnderwater`. A veil has `draw(frame, view, dist, planes)` (drawn over the finished scene, then filtered with it). An overlay has `draw(still, view, dist, planes)` (after filtering). |
| The picture | `view(picture, alpha, dt)` adds to the bag the renderer draws from. Read `picture.playing`, `picture.creatures`, `picture.playerPos`; the player service writes `picture.wanderer`, `picture.mount`, `picture.hideBird`. |
| World lights | `fx.light()`. Underneath: `picture.lights = { count, at: Float32Array(32), hue: Float32Array(32) }`, read by `worldLights()` in `src/shaders/world-lights.js`, which is spliced into `litSurface()` and `litPBR()`. A new surface shader is lit by them when it puts `${LIT_AT('wp')}` before its call to either (or `${LIT_ADD('col', 'albedo', 'wp', 'n')}` if it sums its own light). Lit today: terrain, plants, tree impostors, the animals, the bird, the horse, the wizard. |
| Shock rings | `fx.shockwave()`. Underneath: `picture.distort = { rings: Float32Array(16), push: [4] }`, four rings in picture space, in the last pass (`src/shaders/post.js`). |
| Impact frame | `fx.impact()`. Underneath: `picture.impact = { amount, split, flip, ink, paper }`. |
| Your own uniforms | `picture.uniforms = { uName: value }` goes to every world shader with the frame's own uniforms; `picture.final = { uName: value }` goes to the last pass. A name a shader does not have is passed over. This is how a track feeds a shader it owns without touching `src/render/renderer.js`. |
| Shader splices | A line added to an existing shader under the flag is added by exact text and throws at load if its anchor has moved (see `unboundFinal()` in `src/shaders/post.js`). Without the flag the shader's text must be the very text it was. |

## Land edits

`src/world/edits.js` keeps the cuts. Each kind has a number in the land's texture, and the
dispatch is exact: a kind that is not in the table is refused where it is cast, and the shader
does nothing for a number it does not know.

| Number | Kind | |
|---|---|---|
| 0 | `cleft` | the blade |
| 1 | `heap` | the blade's thrown rock |
| 2 | `furrow` | the blade across open ground |
| 3 | `part` | a mountain parted |
| 4 | `crater` | `{ kind: 'crater', at: [x, z], r, deep, rim, top, over }`, planned by `planCrater()` in `src/world/cleave.js` |
| 5 to 9 | free | track 1's to give out |

A new kind needs four things, all in track 1's files: its number in `KIND`, its GLSL in the
shader dispatch, its JS twin for the CPU heights, and a plan function that asks the guards. A
world holds 128 edit slots. An edit that would touch held ground is refused before anything is
changed, and the caster is told why.

Held ground (never cut, never buried): the seed-42 journey's places, the wonders, the rings, the
Sleeper, the sea's sites. `terrain.held()` and `edits.guarded(rect)` list them.

## Keys

`src/unbound/keymap.js` is the table in code; `S.keys.bind()` enforces it.

Bound today:

| Key | Verb | Track |
|---|---|---|
| `1` | bird | controls |
| `2` | horse | controls |
| `3` | wizard on foot | controls |
| `` ` `` | show or hide the key card | controls |
| Left button | attack | combat |
| `4` | Smite | spells |

Kept for each track (bind only your own):

| Track | Keys kept | Still free of them |
|---|---|---|
| controls | `1` `2` `3` `` ` `` `X` `Z` `Caps` Middle button, Side button, Side button 2 | `X` `Z` `Caps` and the three buttons |
| combat | Left button, `G`, `Y` | `G` `Y` |
| spells | `4` `5` `6` `7` `8` `9` `0` | `5` to `0` |
| fx | `[` `,` | both |
| world | `]` `.` | both |
| beasts | `O` `'` | both |
| living | `K` `;` | both |

The game's own, which Unbound leaves doing what they do: `W A S D` and the arrows, `Space`,
`Shift`, `Q`, `E`, `T`, `F`, `C`, `R`, `P`, `J`, `Tab`, `H`, `Escape`, `L`, `V`, `N`, `M`, `I`,
`-`, `=`, `Enter`, and the blade's `B`, `U` and the right button.

Nobody's: `/`, `\`, `Backspace`. A track that needs one asks in its notes (below).

There are no touch or gamepad verbs for Unbound yet.

## Whose files are whose

Paths are disjoint: every file has one owner. A file not listed in any row is the lead's and is
not to be changed.

| Track | Owns |
|---|---|
| **1 spells**: the cataclysms, the land torn apart | `src/unbound/spells/**` · `src/unbound/services/blast.js` · `src/unbound/services/terrain.js` · `src/world/edits.js` · `src/world/cleave.js` · `src/world/guarded.js` · `src/world/rockfall.js` · `src/world/shock.js` · `src/world/sea-rend.js` · `src/world/sky-rend.js` · `src/spell/**` · `src/render/blade-view.js` · `src/render/slab-view.js` · `src/render/rock-view.js` |
| **2 combat**: attacks, foes that fight, health and the HUD of a fight | `src/unbound/combat/**` · `src/unbound/services/combat.js` · `src/unbound/services/hud.js` · `src/hunt/**` except `src/hunt/legs.js` |
| **3 controls**: the three bodies, shifting, the camera, the hands | `src/unbound/controls/**` · `src/unbound/services/player.js` · `src/unbound/services/keys.js` · `src/sim/traveller.js` · `src/sim/camera.js` · `src/sim/flight.js` · `src/sim/mount.js` · `src/sim/wanderer.js` · `src/sim/gaits.js` · `src/sim/swimming.js` · `src/core/input.js` · `src/hunt/legs.js` · `src/render/bird.js` · `src/render/bird-pose.js` · `src/render/horse.js` · `src/render/horse-pose.js` · `src/render/creature-wanderer.js` · `src/render/wizard-drape.js` · `src/render/wizard-gait.js` · `src/render/wizard-wool.js` |
| **4 fx**: sparks, light, the picture bent and struck, sound | `src/unbound/fx/**` · `src/unbound/services/fx.js` · `src/unbound/services/audio.js` · `src/render/effects.js` · `src/render/post.js` · `src/shaders/post.js` · `src/shaders/world-lights.js` · `src/view/juice.js` · `src/audio/**` |
| **5 world**: vaster and lusher: the land, its plants, sky, sea and air | `src/unbound/world/**` · `src/render/renderer.js` · `src/render/ground.js` · `src/render/vegetation.js` · `src/render/tree-impostors.js` · `src/render/foliage-atlas.js` · `src/render/plant-meshes.js` · `src/render/clouds.js` · `src/render/sky-luts.js` · `src/render/shadows.js` · `src/render/froxels.js` · `src/render/gtao.js` · `src/render/noise-textures.js` · `src/render/water-waves.js` · `src/render/sea-sparkle.js` · `src/shaders/world.js` · `src/shaders/terrain.js` · `src/shaders/terrain-gen.js` · `src/shaders/plants.js` · `src/shaders/impostors.js` · `src/shaders/sky.js` · `src/shaders/atmosphere.js` · `src/shaders/clouds.js` · `src/shaders/composite.js` · `src/shaders/biome.js` · `src/shaders/detail.js` · `src/shaders/ground-detail.js` · `src/shaders/froxels.js` · `src/shaders/gtao.js` · `src/shaders/common.js` · `src/world/terrain-map.js` · `src/world/biomes.js` · `src/world/ridge.js` |
| **6 beasts**: a new great creature (dragons), made in Blender | `src/unbound/beasts/**` · `src/render/beasts.js` · `src/render/beast-shapes.js` · `src/render/hero-mesh.js` · `src/render/painted-mesh.js` · `src/render/mesh-io.js` · `src/render/lazy-asset.js` · `tools/blender/**` · `assets/unbound/**` |
| **7 living**: the living world: animals, weather, fire, wizards who are not you | `src/unbound/living/**` · `src/life/**` · `src/world/habitat.js` · `src/world/weather.js` · `src/world/gust.js` · `src/world/clock.js` · `src/render/creatures.js` · `src/render/creature-mesh.js` · `src/render/creature-pose.js` · `src/render/creature-shaders.js` · `src/render/elements.js` |
| **Every track, for itself** | `tools/unbound/<track>.mjs` and `tools/unbound/<track>/**` (its own check) · `docs/unbound/<track>.md` (its notes) |
| **The lead** (frozen) | `src/main.js` · `src/unbound/index.js` · `src/unbound/keymap.js` · `src/unbound/services/time.js` · `src/unbound/services/bus.js` · `src/app/**` · `src/ui/**` · `src/gl/**` · `src/net/**` · `src/mystery/**` · `src/core/**` except `input.js` · the placed landmarks (`src/world/places.js`, `wonders.js`, `sleeper.js`, `sea-sites.js`, `spawn.js`, `carving.js`, their views and their shaders) · every existing file under `tools/` outside `tools/blender/` · `package.json` · `README.md` · `docs/unbound.md` · anything not named above |

Three of those files carry a line that every track depends on. Their owners keep it as it is:

- `src/world/edits.js` (track 1): the `UNBOUND` flag and `storageKey()`.
- `src/render/renderer.js` (track 5): `unboundFrame()`, `unboundFinal()`, the `solids`, `veils` and `overlays` arrays, and what a draw is handed.
- `src/shaders/world.js` (track 5): the two places `LIT_SURFACE` and `LIT_PBR` are spliced into `litSurface()` and `litPBR()`.

New files a track makes go in its own folder under `src/unbound/<track>/`. The arch check lets
`src/unbound/` import from `core, gl, shaders, world, life, sim, render, view, hunt, spell`, and
nothing but `src/main.js` may import `src/unbound/`. Audio, the UI and the rest are reached
through `S.game`.

## Rules for tracks

1. **Edit only your own files.** If you need a change in a file that is not yours, do not make
   it. Wrap what you need in your own folder if you can; otherwise write it under "Asked of
   others" in `docs/unbound/<track>.md` (which file, what, why) and work without it. The lead
   settles those at the merge.
2. **Never edit `src/main.js` or `src/unbound/index.js`.** Everything you need arrives through
   `create(S)` and the hooks. If a hook is missing, that is an "Asked of others".
3. **Without the flag, nothing changes.** Any edit outside `src/unbound/` must leave the calm
   game's state and pixels as they were: gate it on `UNBOUND`, and prove it with
   `node tools/hunt-parity.mjs --base <dir>`, where `<dir>` is an untouched copy of the commit
   you branched from (`git archive <that commit> | tar -x -C <dir>`, outside the repo). Every
   leg must say `same`; the `page errors` leg alone is known to flake on a refused WebSocket.
   This holds for the prettier world too (track 5): build it behind the flag, on one constant of
   your own in a file you own (`LUSH`, equal to `UNBOUND` today), so that giving it to Take wing
   later is the owner's one-line change and not a rewrite.
4. **One place for each thing.** Hits go through `combat.damage()`. Explosions go through
   `S.blast()`. Keys go through `keys.bind()`. Land changes go through `terrain` or
   `src/world/edits.js`. Chance comes from `S.rng(name)`. Time comes from `S.time`. No
   `Math.random`, no wall clock, no `localStorage` outside `src/core/storage.js`, no local
   `TAU`/`clamp`/`lerp`.
5. **No monkey-patching.** Do not assign over methods of `traveller` or `life`. Animal brains go
   through `combat.brain()`; the traveller's extension slot is the player service's.
6. **Prove it with real input.** Add `tools/unbound/<track>.mjs`:
   `export default async (kit) => { ... }`. `npm run check:unbound` finds it and runs it on a
   page of its own (`--only <track>` runs yours alone). Keys and buttons are sent as a hand
   sends them (`kit.tap`, `kit.hold`, `kit.click`, `kit.mouse`); the page's handles may set a
   scene and read what happened, never do the thing judged. Every claim has a control that must
   come out the other way, and a control that does not fail is a failure. One line to a claim
   (`kit.claim(what, ok, saw)`, `kit.control(what, fails, saw)`).
7. **Look at it.** Take pictures of your work in the running game (`kit.shot(name)`), open them,
   and fix what looks wrong before you say it is done.
8. **Checks that pass today still pass**: `npm run lint`, `npm run typecheck`, `npm run check`,
   `npm run check:sandbox`, `npm run check:rend`, `npm run check:strokes`, and
   `npm run check:unbound` whole. The foundation's part of that check holds a track to its own
   numbers, read from the handles below, so retune freely: how hard a wolf bites, how long a
   spell warns, how deep a crater goes are yours. Keep the handles' names and meaning:
   `tracks.combat.check.{ ATTACKS, FOES, foes, swings, last }` (with `FOES.<wolf|bear>.{ hit, windup }`
   and `last.{ form, hits }`), `tracks.spells.check.{ SMITE, pending, casts, last }` (with
   `SMITE.{ warn, crater.deep }` and `last.{ cut, why, killed, at }`), `S.player.maxHp`, and the
   bus events `windup`, `strike` (`lands`), `hurt`, `fallen`, `respawn`. Its only numbers of its
   own are the owner's: a strike or a spell warns for at least 0.4 s. If your work makes a
   foundation claim wrong for a good reason (wolves are replaced, Smite moves off `4`), say so
   under "Asked of others" and leave the claim failing rather than edit the file.
9. **Lazy and light.** Anything heavy is fetched only when first needed. The target is a median
   frame under 16.7 ms at 1600x900.
10. **Browsers.** Only Playwright's headless shell through `tools/browser.mjs`. Never the
    installed Chrome, never port 4377.

### The kit a track check is handed

```js
kit.open(query, { stepped = true })     // loads index.html?<query> (&paused=1 when stepped) and waits for boot
kit.step(n)                             // n ticks and a frame
kit.tap(code), kit.key(code, down), kit.hold(codes, nTicks)
kit.click(x, y), kit.mouse(type, x, y, button, held)
kit.shot(name)                          // a picture into --out
kit.errors(from)                        // page errors since logs[from]
kit.stand(at), kit.wing(at, up, speed)  // put the player somewhere
kit.clearHunters(), kit.ahead(sp, d), kit.at(sp, x, z), kit.gone(id)   // arrange animals
kit.animal(id), kit.me(), kit.list(), kit.said()                       // read
kit.evaluate(js), kit.waitFor(js, what, ms), kit.send(cdpMethod, params), kit.logs, kit.sleep(ms)
kit.claim(what, ok, saw), kit.control(what, fails, saw)
kit.U, kit.S, kit.PLAIN                 // '__fernweh.debug.unbound', its services, open ground on seed 42
```

## What the owner has decided

These are settled. Build to them.

- The camera frames softly. There is no hard lock-on, and the player never loses the view.
- Every hit throws a spark and has a sound. Only the heaviest hold the world still, and briefly.
- Cuts in the world are permanent per world. Undo is free in the sandbox.
- Placed landmarks are held: the seed-42 journey's places, the wonders, the rings, the Sleeper, the sea's sites.
- The land is a heightfield. No caves, no overhangs.
- The world all but stops while the blade is being aimed.
- Nothing kills you without a warning you could have read.
- Nothing between wizards kills in one touch.
- A new creature ships at the quality of the horse and the bird, or not at all.
- Giant dragons are wanted.
- Wizards who are not the player use the same body code and the same command interface as the player.

## What each track starts from

| Track | There now | Not there |
|---|---|---|
| 1 spells | Smite (`4`); the crater edit kind, saved and reloaded; `S.blast`; the sandbox's blade works in Unbound | every other spell; cuts to the sea and the sky from a spell; a spell menu |
| 2 combat | one attack a body; wolves and bears with wind-ups; attack tokens; health, fall, rise | eagles against the bird (nothing can reach the bird yet); blocks, dodges, combos; foes with ranged attacks; wizards as foes |
| 3 controls | instant shifting on the ground and in the air; the wizard on foot; a soft lean toward a near foe | a dodge; aim that feels good on each body; a fall of the wizard's own (it only doubles over); anything for the dolphin but leaving the sea; touch and gamepad |
| 4 fx | sparks, rings, world lights, shock rings, impact frames, built on the game's own particles and sounds | effects and sounds made for Unbound; from the ground the explosion is mostly dust and reads thin |
| 5 world | the stub only | all of it: the 4 km summit seen from the home bay, lusher land |
| 6 beasts | the stub only | all of it |
| 7 living | the stub only; animals are combatants through `S.combat` | all of it |

Judged at the end: each of bird, horse and wizard kills an enemy; enemies hurt you; every spell
visibly changes the land or kills what it hits without touching a held place; changing body
costs no more than 0.25 s of control; a summit of 4 km or more is seen from the home bay; the
median frame is under 16.7 ms at 1600x900 on a quiet Mac; the checks that pass today still pass.
