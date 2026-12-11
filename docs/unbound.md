# Unbound

Unbound is a second way into the same world: the mode that holds the god powers and the fighting.
"Take wing" stays the calm journey. It is never given the powers. It is given the bigger and
lusher world, as the owner was told when the work began: the far lands and the denser planting
are in both modes ("The world both modes share", below). Everything else new stays behind the
flag (rule 3 below).

This page is the contract for the seven tracks that build Unbound side by side. It says what is
there now, what each track is handed, which files are whose, and the rules that keep seven
branches able to merge.

## The mode

| | |
|---|---|
| Address | `?unbound=1`. Every other word of the address is kept (`?seed=`, `?quality=`, `?time=`, ...). |
| Title | A second button, **Unbound**, beside **Take wing**. Either button on the other address opens the page again under its own address and begins at once (`reopen()` in `src/main.js`). Where there are thumbs and no keys (`(hover: none) and (pointer: coarse)`) the Unbound button is not offered, because Unbound has no verbs for thumbs yet. The title's one button there is Take wing, which opens the calm game from either address, so the mode is not reached from the title by thumbs. |
| With a companion | There is no Unbound. `?unbound=1&room=x` reads as unset (`UNBOUND` in `src/world/edits.js`), and `L` (invite) refuses while in the mode. |
| Without the flag | Nothing changes: no file under `src/unbound/` is fetched, no shader gains a line, no key is listened for. `node tools/hunt-parity.mjs --base <an untouched copy>` proves state and pixels the same. |
| The land | Unbound has the sandbox's blade (`B`, right button, `U`) and its own cuts. Cuts are permanent per world and kept under `fernweh:unbound:<seed>:edits`, apart from the sandbox's. |
| Lazy | `src/main.js` imports `src/unbound/index.js` with `await import()` only under the flag. Heavy assets a track adds are fetched lazily too. |

Run it: `npm run play`, then `http://localhost:4377/?unbound=1`. Port 4377 is the player's: an agent
serves its own copy with `node tools/serve.mjs --port <another>`, or lets a check start one. For a page that moves only when
told (what every check uses): `?unbound=1&paused=1&quality=1&time=11`, then `__fernweh.step(n)`.

Check it: `npm run check:unbound` (below).

## What is there now: the walking skeleton

Thin, and real from end to end. `npm run check:unbound` proves each line with real keys and a
real mouse, except where a line says what is arranged or not proved. How a thing looks is judged
from the pictures the check takes, by whoever changed it.

- Three bodies, changed at once with **1** (bird), **2** (horse), **3** (wizard on foot), on the
  ground or in the air. On the ground the new body answers the hands within a quarter of a
  second, and so does the bird in the air: the check holds both to that. A horse or a wizard
  called up in the air is not steered yet. It falls from where the bird was (from 40 m the horse
  is down in about 2 s and the wizard in about 4 s) and lands on its feet without a stagger, but
  until it lands the hands turn the eye and nothing else. Making that fall answer the hands is
  track 3's. In the sea you are the dolphin, as in the calm game: 2 and 3 rest there, and 1
  leaves the water on the wing the game's own way.
- One attack each on the **left button**: the bird's talons (a cone 15 m long and about 35
  degrees to each side of the beak, harder the faster it flies), the horse's hooves (a round blow
  ahead of it), the wizard's bolt (a line from the hand, bent a little toward what is nearest the
  middle of the picture). The talons reach the ground only from low down: in level flight from
  under some 8 m, or in a dive. The check begins each of the bird's passes low, with the wolf
  10 m ahead; a kill from a pass flown by hand is not proved.
- Wolves and bears come for you, on foot or on hooves. Each warns before it strikes (a wolf
  crouches 0.7 s, a bear rears 1.0 s, a red ring closes under it, it gives voice) and a strike
  only lands on a player still in reach when the warning ends. No more than two strike at a time.
  No foe of Unbound's can reach the bird yet.
- What the calm game would have carried you off for (a stampede, a stoop, a fire stood in) is a
  wound here: 26 health, and never the last of it, because those come with none of Unbound's
  warnings and nothing kills without one.
- Health, a fall, and rising again whole after 2.2 s, on the wing, safe for 3.5 s.
- One spell, **4**, Smite: a warning of 0.55 s on the ground you look at, near or far (the check
  kills a wolf 770 m off; past about 4 km the blast is poorer: `S.blast`, below), then
  a crater 52 m across cut into the land for good, everything within 36 m hurt and thrown, trees
  felled, the ground blackened, a light that falls on the land around, a shock ring over the
  picture, an impact frame, and the sound of it. On held ground the cut is refused, the reason is
  said, and the blow still falls on whatever stands there. It never hurts its caster, though a
  crater under your own feet takes the ground from under you.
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
service, the combat service, each track (each with bags of its own for what it feeds its shaders:
"Render seams"), then `fx.view` (which packs lights, rings and the impact frame into the
picture). In a photograph they are all called, with `picture.playing` false and `alpha` 1: a
photograph is the world of play held still, with the wizard and every track's things in it and
none of the HUD. On the title only `fx.view` is.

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
| `view(picture, alpha, dt)` | each frame, before `renderer.render(picture)`. A track's `view` is called in play and under a photograph, not on the title | nothing: it adds to `picture` |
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
  view(picture, alpha, dt),     // what a frame is drawn with: add to it. In play and under a photograph
                                //   (picture.playing says which); picture.uniforms and picture.final are yours alone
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
terrain.dig(planOrWant)     // -> { ok: true, cast, crater } | { ok: false, why }. Refused, nothing changes.
                            //   A plan weighed before the land last changed is weighed again here (slow)
terrain.undo()              // takes back the last change to the land
terrain.reachOf(r)          // how far out a crater of radius r changes anything (1.5 r)
terrain.edits               // the edits that stand, read only
```

Weigh a cut while the blow is on its way (`planCrater` during the warning), and dig when it lands.
If anything changed the land in between (another spell, the blade's rock coming down, `U`), the
plan is of land that is no longer there, so `dig()` weighs it again and may refuse it then: read
what `dig()` or `S.blast()` returns, not the plan, to know whether the land was cut.

`height()`, `surface()`, `wet()` and `ray()` know only the land kept about the player: a window
9.2 km across that follows the player in steps, so it is to be trusted to about 4 km and no
farther. Beyond it `height()` answers -50 and `wet()` says wet (measured: dry land 4.25 km off
read as -50 and wet). `query()`, `look()` and `planCrater()` ask the land itself and are exact
anywhere; `look()` follows the eye's line for 12 km (measured: it met land 10.4 km off) and says
`sky` beyond that.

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
to the life sim; their full health is `NATIVE_HP[species] * (0.5 + 0.5 * size)`. Farther off they
are not, and `sphere`, `segment` and `cone` find nobody there until `combat.reach()` is asked:
`S.blast()` asks it for every blast, and anything else that strikes far from the player must.

```js
combat.add(spec) -> c       // spec: { id?, kind, name?, team, radius, height, mass, maxHp, hp?,
                            //         at: () => [x, y, z]  (or x, y, z), onHit, onDeath, push }
combat.remove(cOrId)
combat.damage(target, hit) -> { dealt, killed, hp, blocked }
    // hit: { amount, by?, kind?, from?: [x, y, z], knock?, lift?, stagger?, heavy?, at? }
    // Does all of it: the health, the knockback (target.push), the stagger, the spark (fx.hit),
    // the sound (audio.hit), a freeze if heavy or a kill, onHit/onDeath, the bus.
combat.reach(x, z, r)       // makes combatants of the animals within r of a place, however far from the player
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
off (`canSeize`: a stampede, a stoop, a fire stood in) take health instead, and never the last
of it: they give none of Unbound's warnings.

The player's numbers are `PLAYER` in this file, and so track 3's to tune: full health (100), what
a seizing takes (26), how long a fall lasts (2.2 s) and how long the peace after it (3.5 s), how
fast the wizard comes down from the sky. Track 2 owns what a blow takes and the health bar that
shows it; it reads `player.hp` and `player.maxHp` and does not keep numbers of the player's.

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
A blast far from the player finds the animals there (`combat.reach`). Farther than about 4 km
from the player it takes the ground for wet (see `S.terrain`), so it fells and blackens nothing:
a spell that strikes that far must be given a better answer first, which is track 1's to make.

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
| The picture | `view(picture, alpha, dt)` adds to the bag the renderer draws from. Read `picture.playing` (false under a photograph), `picture.creatures`, `picture.playerPos`; the player service writes `picture.wanderer`, `picture.mount`, `picture.hideBird`. |
| World lights | `fx.light()`. Underneath: `picture.lights = { count, at: Float32Array(32), hue: Float32Array(32) }`, read by `worldLights()` in `src/shaders/world-lights.js`, which is spliced into `litSurface()` and `litPBR()`. A new surface shader is lit by them when it puts `${LIT_AT('wp')}` before its call to either (or `${LIT_ADD('col', 'albedo', 'wp', 'n')}` if it sums its own light). Lit today: terrain, plants, tree impostors, the animals, the bird, the horse, the wizard. |
| Shock rings | `fx.shockwave()`. Underneath: `picture.distort = { rings: Float32Array(16), push: [4] }`, four rings in picture space, in the last pass (`src/shaders/post.js`). |
| Impact frame | `fx.impact()`. Underneath: `picture.impact = { amount, split, flip, ink, paper }`. |
| Your own uniforms | In `view()`, `picture.uniforms` goes to every world shader with the frame's own uniforms and `picture.final` to the last pass. Each track is handed two empty bags of its own for the call, and the composition root puts what it leaves in them with every other track's: write `picture.uniforms.uName = value` or `picture.uniforms = { uName: value }`, whichever you like, and nothing another track fed is lost. One name can only be one value at the shader, so name yours for your track (`uWorldHaze`, `uBeastHeat`): two tracks feeding the same name are told so on the console, once, and the later track's value is the one that arrives. A name a shader does not have is passed over. This is how a track feeds a shader it owns without touching `src/render/renderer.js`. |
| Shader splices | A line added to an existing shader under the flag is added by text and throws at load if the line it hangs on has gone. Without the flag the shader's text must be the very text it was. The lines that are hung on today, whose each is, and what its owner may and may not change: the next section. |

## Lines a splice hangs on

The sandbox and Unbound do not rewrite the game's shaders. Under their flag they add lines to
them by finding a line that is already there, so that without the flag every shader is the very
text it always was. Most of those additions are track 1's (the land's edits, the shock through
the grass, the sea and the sky torn), and most of the lines they hang on are in files that
tracks 5 and 7 own and are there to change.

**If one of these lines goes, `?unbound=1` and `?sandbox` do not open at all**, while Take wing
and every check of the calm game stay green. So:

- `npm run lint` builds every one of them without a browser, under both flags, in a second
  (`node tools/splice-check.mjs`, also `npm run check:splices`). Run it after any change to a
  shader. It names the line that has gone and the file it was in.
- The owner of a file keeps the lines listed for it. Each is held by as little as will find it,
  and the table says how much that is. **The name**: the line still begins as shown, is one line
  ending in its `;` with no comment after it, and is the only line in the shader that begins so;
  what it is set to is the owner's to change. **The shape**: the words shown stay, on one line,
  and what stands for `…` is the owner's. **Whole**: every character. Put new work on lines of
  its own beside them.
- A line that has to change beyond that is an "Asked of others" to the track whose splice hangs
  on it (rule 1): that track changes its splice in its own file, in the same merge.
- Whoever adds a splice holds its line by the name or the shape wherever that is enough, builds
  the spliced shader in its own check (`tools/unbound/<track>.mjs`), and writes the line under
  "Asked of others" for this table and for `tools/splice-check.mjs`, which are the lead's.

Indents are part of every line below: two spaces, as in the function's own body.

| In (owner) | Kept | How much | Hung on it (owner) |
|---|---|---|---|
| `src/shaders/terrain.js`, `TERRAIN_FS` (5) | `float ridge = t.y;` | whole | `markedTerrain()` in `src/world/edits.js` (1): the mark an edit leaves is read out of the ridge. Built in `src/render/ground.js` |
| the same | `float slant = …;` · `float soil = …;` · `float ledges = …;` · `vec3 albedo = …;` | the name | the same: a line is added after each. They read `t`, `rock`, `strata`, `seam`, `fine`, `steep`, `rockKeep`, which must be declared above the albedo's line |
| the same | `albedo = mix(albedo, …, ledge * …);` (the karst ledges) | the shape | the same: less of it on ground laid bare |
| the same | `snow *= …;` | the name | the same |
| `src/shaders/world.js`, `WORLD_GLSL` (5) | `treeStands()`, all three lines of it | whole | `markedWorld()` in `src/world/edits.js` (1): no tree on ground laid bare. Built into the ground and the planting |
| `src/shaders/world.js`, `WEATHER_GLSL` (5) | `float coverageAt(vec2 p) {` and its end: `return …;` on one line, then `}` | the shape | `markedSkyRend()` in `src/world/sky-rend.js` (1): the rift is laid over what it returns. Built in `ground.js`, `vegetation.js`, `renderer.js`, `clouds.js` |
| `src/shaders/world.js`, `LIGHT_GLSL` (5) | `${LIT_SURFACE}` in the sum `litSurface()` returns; `${LIT_PBR}` before the reflections of `litPBR()` | whole | the world's lights, `src/shaders/world-lights.js` (4) |
| `src/shaders/plants.js`, `PLANT_PASS_FS` (5) | `float cutFrom = …;` | the name | `markedPlanting()` in `src/world/edits.js` (1): nothing is planted on ground laid bare. It reads `t` there. Built in `src/render/vegetation.js` |
| `src/shaders/terrain-gen.js`, `LAND_GLSL` (5) | `vec4 land(vec2 p, float texel) {` | whole | `editedLand()` in `src/world/edits.js` (1): the land as made keeps its body and gives up its name. What it returns stays what it is: `.x` the height, `.y` the ridge (the mark is laid in it), `.zw` the climate |
| `src/shaders/terrain-gen.js`, `TERRAIN_GEN_FS` (5) | `LAND_GLSL`, whole and once | whole | `src/world/terrain-map.js` (5) swaps it for the edited land by its own text. If it is not there nothing throws and no cut shows: only `splice-check` says so |
| `src/world/gust.js`, `GUST_GLSL` (7) | `float gustAt(vec2 p, float t) {` and its end: `return …;` on one line, then `}` | the shape | `markedGust()` in `src/world/shock.js` (1): the shock is added to the wind. Built in `ground.js`, `vegetation.js`, `renderer.js` |
| `src/shaders/clouds.js`, `CLOUD_STEADY_FS` (5) | `uniform float uReset;` | whole | `markedCloudSteady()` in `src/world/sky-rend.js` (1) |
| the same | `oColor = mix(past, cur, …);` | the shape | the same: what stands for `…` is kept as the weight when nothing is torn |
| `src/shaders/composite.js`, `COMPOSITE_FS` (5) | `vec3 water(vec3 rd, float tw, float tScene, float jitter) {` | whole | `markedSeaRend()` in `src/world/sea-rend.js` (1). Built in `src/render/renderer.js` |
| the same, in `water()` | `vec3 p = uCamPos + rd * tw;` and under it `p.y = 0.0;` | whole | the same: the sea's surface is lifted into walls there |
| the same, in `water()` | `vec3 n = waveNormal(…);` | the name | the same. It reads `footprint` and writes `n` and `roughness` |
| the same, in `water()` | `body += … * through * …;` | the shape | the same. It reads `through`, `lightIn`, `shadow` and writes `body` |
| the same, in `water()` | `foam = clamp(foam + …, 0.0, 1.0);` | the shape | the same: its lace is added to whatever is summed there |
| the same, in `main()` | `tw = crossingHit(…);` | the name | the same |
| the same, in `main()` | `} else if (tScene < 150000.0) {` and under it `col = texture(uColor, suv).rgb;` | whole | the same: the bed of a parted sea is wetted there |
| `src/world/habitat.js` (7) | `${LAND_GLSL}` whole in its shader, and `forestDensity(p, t.x, steep, t.zw)` once in it | whole | its own splice, in the same file, which calls track 1's `editedLand()` and `freshOf()` |
| `src/shaders/post.js` (4) | the last pass, as `unboundFinal()` finds it | whole | its own splice, in the same file |

Two more things follow from the table. A shader that is built with the shock or the rift must
go on holding the function they are laid into, once: `gustAt()` and `coverageAt()` in
`TERRAIN_FS`, `TREE_VS`, `GRASS_VS` and `COMPOSITE_FS`, and `coverageAt()` in `CLOUD_MARCH_FS`
and `CLOUD_PROBE_FS`. And what `markedSeaRend()` adds to the sea calls `terrainAt`, `finestLod`,
`sunLight` and `gnoise` and reads `uCamPos` and `uTime`, which `COMPOSITE_FS` must go on having.

The other kind of line is a place where a shader says where it is, so that the world's lights
(a blast, a spell) fall on it: `${LIT_AT('<position>')}` before its call to `litSurface()` or
`litPBR()`, or `${LIT_ADD(…)}` where it sums its own light. Each is empty without the flag. Take
one out and nothing throws: that surface is simply dark to every blast. `splice-check` counts them.

| In (owner) | Kept |
|---|---|
| `src/shaders/terrain.js` (5) | `${LIT_AT('vWorld')}` |
| `src/shaders/plants.js` (5) | `${LIT_ADD('col', 'albedo', 'wp', 'n')}`, twice: trees and near grass, and far grass |
| `src/shaders/impostors.js` (5) | `${LIT_ADD('col', 'albedo', 'wp', 'n')}` |
| `src/render/bird.js`, `src/render/horse.js`, `src/render/creature-wanderer.js` (3) | `${LIT_AT('wp')}` in each |
| `src/render/creature-shaders.js` (7) | `${LIT_AT('wp')}` |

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
shader dispatch, its JS twin for the CPU heights, and a plan function that asks the guards. An
edit that would touch held ground is refused before anything is changed, and the caster is told why.

A world holds 128 edit slots, and they are one list for everything: the blade, Smite, and every
spell or beast or weather of any track that cuts the land. A cut takes one or more. When the list
is full the next cut is refused (`This world can hold no more`), whoever makes it. **U** takes
back the last cut in the list, whoever made that. A track whose work cuts the land often (a
dragon's every breath, a storm) will fill a world in minutes: say how many slots a minute it
spends in its notes, and ask track 1 before spending many.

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

There are no touch or gamepad verbs for Unbound yet, so where there are thumbs and no keys the
title does not offer the mode.

## Whose files are whose

Paths are disjoint: every file has one owner. A file not listed in any row is the lead's and is
not to be changed.

| Track | Owns |
|---|---|
| **1 spells**: the cataclysms, the land torn apart | `src/unbound/spells/**` · `src/unbound/services/blast.js` · `src/unbound/services/terrain.js` · `src/world/edits.js` · `src/world/cleave.js` · `src/world/guarded.js` · `src/world/rockfall.js` · `src/world/shock.js` · `src/world/sea-rend.js` · `src/world/sky-rend.js` · `src/spell/**` · `src/render/blade-view.js` · `src/render/slab-view.js` · `src/render/rock-view.js` |
| **2 combat**: attacks, foes that fight, what a blow takes and the HUD of a fight | `src/unbound/combat/**` · `src/unbound/services/combat.js` · `src/unbound/services/hud.js` · `src/hunt/**` except `src/hunt/legs.js` |
| **3 controls**: the three bodies, shifting, the camera, the hands | `src/unbound/controls/**` · `src/unbound/services/player.js` · `src/unbound/services/keys.js` · `src/sim/traveller.js` · `src/sim/camera.js` · `src/sim/flight.js` · `src/sim/mount.js` · `src/sim/wanderer.js` · `src/sim/gaits.js` · `src/sim/swimming.js` · `src/core/input.js` · `src/hunt/legs.js` · `src/render/bird.js` · `src/render/bird-pose.js` · `src/render/horse.js` · `src/render/horse-pose.js` · `src/render/creature-wanderer.js` · `src/render/wizard-drape.js` · `src/render/wizard-gait.js` · `src/render/wizard-wool.js` |
| **4 fx**: sparks, light, the picture bent and struck, sound | `src/unbound/fx/**` · `src/unbound/services/fx.js` · `src/unbound/services/audio.js` · `src/render/effects.js` · `src/render/post.js` · `src/shaders/post.js` · `src/shaders/world-lights.js` · `src/view/juice.js` · `src/audio/**` |
| **5 world**: vaster and lusher: the land, its plants, sky, sea and air | `src/unbound/world/**` · `src/render/renderer.js` · `src/render/ground.js` · `src/render/vegetation.js` · `src/render/tree-impostors.js` · `src/render/foliage-atlas.js` · `src/render/plant-meshes.js` · `src/render/clouds.js` · `src/render/sky-luts.js` · `src/render/shadows.js` · `src/render/froxels.js` · `src/render/gtao.js` · `src/render/noise-textures.js` · `src/render/water-waves.js` · `src/render/sea-sparkle.js` · `src/shaders/world.js` · `src/shaders/terrain.js` · `src/shaders/terrain-gen.js` · `src/shaders/plants.js` · `src/shaders/impostors.js` · `src/shaders/sky.js` · `src/shaders/atmosphere.js` · `src/shaders/clouds.js` · `src/shaders/composite.js` · `src/shaders/biome.js` · `src/shaders/detail.js` · `src/shaders/ground-detail.js` · `src/shaders/froxels.js` · `src/shaders/gtao.js` · `src/shaders/common.js` · `src/world/terrain-map.js` · `src/world/biomes.js` · `src/world/ridge.js` |
| **6 beasts**: a new great creature (dragons), made in Blender | `src/unbound/beasts/**` · `src/render/beasts.js` · `src/render/beast-shapes.js` · `src/render/hero-mesh.js` · `src/render/painted-mesh.js` · `src/render/mesh-io.js` · `src/render/lazy-asset.js` · `tools/blender/**` · `assets/unbound/**` |
| **7 living**: the living world: animals, weather, fire | `src/unbound/living/**` · `src/life/**` · `src/world/habitat.js` · `src/world/weather.js` · `src/world/gust.js` · `src/world/clock.js` · `src/render/creatures.js` · `src/render/creature-mesh.js` · `src/render/creature-pose.js` · `src/render/creature-shaders.js` · `src/render/elements.js` |
| **Every track, for itself** | `tools/unbound/<track>.mjs` and `tools/unbound/<track>/**` (its own check) · `docs/unbound/<track>.md` (its notes) |
| **The lead** (frozen) | `src/main.js` · `src/unbound/index.js` · `src/unbound/keymap.js` · `src/unbound/services/time.js` · `src/unbound/services/bus.js` · `src/app/**` · `src/ui/**` · `src/gl/**` · `src/net/**` · `src/mystery/**` · `src/core/**` except `input.js` · the placed landmarks (`src/world/places.js`, `wonders.js`, `sleeper.js`, `sea-sites.js`, `spawn.js`, `carving.js`, their views and their shaders) · every existing file under `tools/` outside `tools/blender/` · `package.json` · `README.md` · `docs/unbound.md` · anything not named above |

Some of those files carry something that other tracks depend on. Their owners keep it as it is:

- `src/world/edits.js` (track 1): the `UNBOUND` flag and `storageKey()`.
- `src/render/renderer.js` (track 5): `unboundFrame()`, `unboundFinal()`, the `solids`, `veils` and `overlays` arrays, and what a draw is handed.
- Every line in "Lines a splice hangs on" (tracks 3, 4, 5 and 7), `src/shaders/world.js`'s two places for `LIT_SURFACE` and `LIT_PBR` among them.
- `src/render/hero-mesh.js` (track 6): it is the loader of the bird, the horse and the wizard (`src/render/bird.js`, `horse.js`, `creature-wanderer.js`: track 3's) and of the dolphin (the lead's), not only of a new beast. `HeroMesh`, `SKIN_GLSL` and `fetchHero` keep their names, what they take and what they give, and the mesh files they read keep their format. A dragon that needs more gets it in a file of track 6's own, or in something added beside these.
- The services (`src/unbound/services/*.js`) are owned by the tracks named above, and made in `src/unbound/index.js`, which is the lead's: an owner may change what its service does and add to what it offers, and keeps the name and the meaning of every call this page lists. A service that does not exist yet cannot be added by a track, because making it is a line in `index.js`: a track offers what it has to the others through `S.tracks.<name>` (every track can read it once all are made), and asks for a service of its own under "Asked of others".

### Where two tracks meet

Each of these has one owner. The other track reads what the owner offers and does not build its own.

| Thing | Owner | The other side |
|---|---|---|
| The dodge, and every other way the player's body moves | track 3 (controls). `X` is kept for it in the key table | Track 2 does not make a dodge. What a dodge does to a blow needs nothing new from track 2: `player.safe(seconds)` is a moment no hit lands in, and a strike still on its way lands only on a player still in reach when its warning ends |
| Blocks, combos, what each attack does, how a foe fights | track 2 (combat) | Track 3 hands over the body's state through `S.player` and takes nothing of a fight into the controls |
| Wizards who are not the player | track 2 (combat): their minds and their attacks. The rival and the duel are already its files (`src/hunt/**`) | Their bodies are track 3's code and nobody else's: the owner has decided that they use the same body code and the same command interface as the player. Track 2 hands such a wizard commands of the shape the player's hands make and does not move it any other way; if the body code cannot yet run a second wizard, that is an "Asked of others" to track 3. Track 7 does not make wizards: its living world is animals, weather and fire |
| Soft framing: where the eye leans | track 3 (controls), in `src/sim/camera.js` and its own `aim` hook | Track 2's `aim` hook leans the eye to the nearest foe within 14 m today. Tracks are asked in order and controls is asked first, so the moment track 3 writes `opts.focus` itself, combat's lean stands down (it returns when a focus is already set). Track 2 says which foe matters (`tracks.combat.check.foes`, the `windup` event); it does not place the eye |
| The player's health, falling and rising | track 3 (`PLAYER` in `services/player.js`) | Track 2 owns what takes health (`combat.damage`, how hard each foe hits) and the bar that shows it. It tunes its blows against the player's 100; if the fight needs the player's own numbers changed, that is an "Asked of others" to track 3 |
| How vast the land is: its relief, the 4 km summit | track 5 (world), in `src/world/provinces.js` | Built, in both modes: see "The world both modes share" |

**The world both modes share.** Two pieces of track 5 are not behind the flag.

- *The far lands* (`src/world/provinces.js`). Past 19 km from the middle of the map (`HOME_RADIUS`)
  a second generator raises ranges with summits of 5 to 6.6 km and a volcano (`homeVolcano`),
  full by `FAR_FULL`. Inside 19 km every texel is written by the old generator alone:
  `npm run check:far` reads the height map back and finds 0 of 30000 words changed at three
  texel sizes, on seeds 42 and 7, and a summit of 6582 m in sight of the wake (28 km off, 13
  degrees above the eye). No placed landmark moved: 239 placements on seed 42 and 294 on seed 7
  keep their x and z; those past about 20 km stand at a new height because the ground under them
  is higher. The bird's ceiling is now 4.3 km or 1.9 km over the ground, whichever is higher
  (`src/sim/flight.js`), which near home is the old ceiling.
- *The lusher land* (`src/render/vegetation.js`, `plant-meshes.js`, `assets/foliage.js`, the
  plant and impostor shaders): woods that gather into groves, an understory, tussock and flower
  rings, crowns shaped in Blender (`tools/blender/foliage.py`). It moves no animal and no
  landmark. Judged blind on 16 pairs of pictures from the same eye, the new planting was picked
  11 times, the old once (a wood at night, where the closed canopy hides the stars) and 4 were
  called the same. In the bench scenes it costs no frame time that could be measured.

With both in, what the calm game does is what it did: `node tools/hunt-parity.mjs --base <a copy
without them> --sim` says `same` on all twelve legs. `--sim` leaves out the picture, which was
meant to change, and the three counts of what was drawn (`nodes`, `trees`, `grass`: there is more
land in view and there are more trees). Rule 3's comparison for every other track is made
against a copy that already has this world.

**The summit and the land's height.** A summit of 4 km is not one number. The home land is taken
to stand under about 3 km, and that was written into these places (track 5 raised its own for
the far lands; `provinces.js` holds the two ceilings, `HOME_CEILING` and `LAND_CEILING`):

| Where | What it assumes | Whose |
|---|---|---|
| `src/shaders/terrain-gen.js`, `land()` | the octaves of relief are counted from 2900 m | track 5 |
| `src/render/ground.js` | a tile of ground is drawn only if a box up to 2900 m is in view | track 5 |
| `src/world/terrain-map.js` | a mountain's shadow is not looked for above 3000 m | track 5 |
| `src/render/renderer.js` | the clouds lie between 1500 m and 3500 m (`CLOUD_BASE`, `CLOUD_TOP`) | track 5 |
| `src/render/elements.js` | lightning comes down from 1650 m | track 7 |
| `src/world/habitat.js` | there is no grazing above 1300 m (`grass()`) | track 7 |
| `src/life/world.js` | land above 900 m is not counted as land to live on when a cell is surveyed | track 7 |
| `src/world/spawn.js` | the home bay is chosen by the peaks seen from it, none counted for more than 1100 m, looked for up to 4.6 km out | the lead |

Track 5 raises its own. Track 7's three do not break on a high summit, they only stop short of
it (a bolt would begin inside the mountain): track 5 writes them under "Asked of others" and
track 7 raises them. The lead's does not change.

Every placed landmark is found by asking the land: the home bay (`spawn.js`), the journey's
places (`places.js`), the wonders and their rings (`wonders.js`, each searched for inside its own
6.2 km cell), the Sleeper (`sleeper.js`), the sea's sites (`sea-sites.js`). Those files are the
lead's and frozen. So wherever `land()` answers differently under the flag, any of them may be
found somewhere else in Unbound's world than in Take wing's, or not found at all, and no
placement will be retuned to follow the new land. What may shift is whatever reads land that
changed: the home bay if the land changes within 4.6 km of it, a wonder and its ring if it
changes anywhere in the wonder's cell, the Sleeper, a place or a sea site if it changes under or
beside it.

The wonders, the rings, the Sleeper, the sea's sites and the journey's places are held by the
owner's word, so the rule for the new relief is: under the flag, every one of them, and the home
bay, is where it is without it. Track 5's check lists them under both addresses (the home bay,
the journey's places, the Sleeper, the sea's sites, and the wonders and rings of every cell the
new relief changes) and shows the two lists the same. Nothing is moved or lost by default:
whatever cannot stay where it is, track 5 names under "Asked of others", and that is the owner's
to decide at the merge.

New files a track makes go in its own folder under `src/unbound/<track>/`. The arch check lets
`src/unbound/` import from `core, gl, shaders, world, life, sim, render, view, hunt, spell`, and
nothing but `src/main.js` may import `src/unbound/`. Audio, the UI and the rest are reached
through `S.game`.

## Rules for tracks

1. **Edit only your own files.** If you need a change in a file that is not yours, do not make
   it. Wrap what you need in your own folder if you can; otherwise write it under "Asked of
   others" in `docs/unbound/<track>.md` (which file, what, why) and work without it. The lead
   settles those at the merge. In your own files, keep what other tracks hang on ("Lines a
   splice hangs on", "Whose files are whose"): `npm run lint` tells you when a line has gone.
2. **Never edit `src/main.js` or `src/unbound/index.js`.** Everything you need arrives through
   `create(S)` and the hooks. If a hook is missing, that is an "Asked of others".
3. **Without the flag, nothing changes.** Any edit outside `src/unbound/` must leave the calm
   game's state and pixels as they were: gate it on `UNBOUND`, and prove it with
   `node tools/hunt-parity.mjs --base <dir>`, where `<dir>` is an untouched copy of the commit
   you branched from (`git archive <that commit> | tar -x -C <dir>`, outside the repo). Every
   leg must say `same`; the `page errors` leg alone is known to flake on a refused WebSocket.
   The one exception is the world of track 5, which both modes share ("The world both modes
   share"): compare against a copy that already has it.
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
8. **Checks that pass today still pass**: `npm run lint` (which builds every spliced shader:
   `tools/splice-check.mjs`), `npm run typecheck`, `npm run check`,
   `npm run check:sandbox`, `npm run check:rend`, `npm run check:strokes`, and
   `npm run check:unbound` whole. The foundation's part of that check holds a track to its own
   numbers, read from the handles below, so retune freely: how hard a wolf bites, how long a
   spell warns, how deep a crater goes are yours. Keep the handles' names and meaning:
   `tracks.combat.check.{ ATTACKS, FOES, foes, swings, last }` (with `FOES.<wolf|bear>.{ hit, windup }`
   and `last.{ form, hits }`), `tracks.spells.check.{ SMITE, pending, casts, last }` (with
   `SMITE.{ warn, radius, crater.{ r, deep, rim } }`, `pending.at` and
   `last.{ cut, why, killed, at }`), `S.player.maxHp`, `PLAYER.seized` in
   `services/player.js`, and the bus events `windup`, `strike` (`lands`), `hurt`, `fallen`,
   `respawn`. It also reads the land where a crater was cut, to see that what is drawn and
   what is walked on are the land as cut, so these keep their meaning too (tracks 1 and 5): the
   finest level the ground is drawn from, `land.heightTargets[0]` (texels of 2 m, its corner at
   `land.clip[0]`, `land.clip[1]`); the window the body walks on, `land.fine.{ data, size, texel,
   origin, pending }`, and `land.wide.pending`; `land.query()`; `edits.queue` and `edits.cast()`
   in `src/world/edits.js`; `CRATER.dry` in `src/world/cleave.js`. Its only numbers of its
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
| 1 spells | Smite (`4`), near or far; the crater edit kind, saved and reloaded; `S.blast`; the sandbox's blade works in Unbound | every other spell; cuts to the sea and the sky from a spell; a spell menu; a blast more than about 4 km from the player that knows dry ground from wet (today it fells and blackens nothing there); a spell that can hurt its caster |
| 2 combat | one attack a body; wolves and bears with wind-ups, against the wizard and the horse; attack tokens; the health bar and the foe's | eagles against the bird (nothing can reach the bird yet); a bird's attack that lands from a level pass flown by hand (its talons reach the ground only from under some 8 m); blocks, combos; foes with ranged attacks; wizards as foes |
| 3 controls | instant shifting on the ground and in the air; the wizard on foot; health, a fall and rising again (`PLAYER`) | the dodge (`X`); a body called up in the air that answers the hands before it lands; the soft framing of a foe (track 2's lean stands in for it); aim that feels good on each body; a fall of the wizard's own (it only doubles over); anything for the dolphin but leaving the sea; touch and gamepad |
| 4 fx | sparks, rings, world lights, shock rings, impact frames, built on the game's own particles and sounds | effects and sounds made for Unbound; from the ground the explosion is mostly dust and reads thin |
| 5 world | the far lands and the lusher land, in both modes ("The world both modes share"); `npm run check:far` | nothing of its own under the flag: `src/unbound/world/` is still the stub |
| 6 beasts | the stub only | all of it |
| 7 living | the stub only; animals are combatants through `S.combat` | all of it |

Judged at the end: each of bird, horse and wizard kills an enemy; enemies hurt you; every spell
visibly changes the land or kills what it hits without touching a held place; changing body
costs no more than 0.25 s of control; a summit of 4 km or more is seen from the home bay; the
median frame is under 16.7 ms at 1600x900 on a quiet Mac; the checks that pass today still pass.
