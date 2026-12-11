# Unbound

Unbound is a second way into the same world: the mode that holds the god powers and the fighting.
"Take wing" stays the calm journey. It is never given the powers. It is given the bigger and
lusher world, as the owner was told when the work began: the far lands and the denser planting
are in both modes ("The world both modes share", below). Everything else new stays behind the
flag (rule 3 below).

This page is the contract for the seven tracks that build Unbound side by side. It says what is
there now, what each track is handed, which files are whose, where each track stands, and the
rules that keep seven branches able to merge.

## The mode

| | |
|---|---|
| Address | `?unbound=1`. Every other word of the address is kept (`?seed=`, `?quality=`, `?time=`, ...). |
| Title | A second button, **Unbound**, beside **Take wing**. Either button on the other address opens the page again under its own address and begins at once (`reopen()` in `src/main.js`). Where there are thumbs and no keys (`(hover: none) and (pointer: coarse)`) the Unbound button is not offered, because Unbound has no verbs for thumbs yet. The title's one button there is Take wing, which opens the calm game from either address, so the mode is not reached from the title by thumbs. |
| With a companion | There is no Unbound. `?unbound=1&room=x` reads as unset (`UNBOUND` in `src/world/edits.js`), and `L` (invite) refuses while in the mode. |
| Without the flag | Nothing changes: no file under `src/unbound/` is fetched, no shader gains a line, no key is listened for. `node tools/hunt-parity.mjs --base <an untouched copy>` proves state and pixels the same. |
| The land | Unbound has the sandbox's blade (`B`, right button, `U`) and its own cuts. Cuts are permanent per world and kept under `fernweh:unbound:<seed>:edits`, apart from the sandbox's. |
| Lazy | `src/main.js` imports `src/unbound/index.js` with `await import()` only under the flag. Heavy assets a track adds are fetched only under the flag: the dragon's mesh (`assets/dragon.hero`, 4.0 MB) is fetched as the mode loads, not when the dragon is first seen. |

Run it: `npm run play`, then `http://localhost:4377/?unbound=1`. Port 4377 is the player's: an agent
serves its own copy with `node tools/serve.mjs --port <another>`, or lets a check start one. For a page that moves only when
told (what every check uses): `?unbound=1&paused=1&quality=1&time=11`, then `__fernweh.step(n)`.

Check it: `npm run check:unbound` (below).

## What is there now

Six of the seven tracks are merged. A track keeps its notes in `docs/unbound/<track>.md` and its
check in `tools/unbound/<track>.mjs`, which `npm run check:unbound` runs after the foundation's
own claims (`-- --only <track>` runs one alone). Track 5 has neither: what it made is in both
modes, `README.md` says what it is, and `npm run check:far` holds it. How a thing looks is
judged from the pictures the checks take, by whoever changed it.

- **The bodies** (track 3, `docs/unbound/controls.md`). **1**, **2** and **3** change body at
  once to the bird, the horse and the wizard on foot, on the ground or in the air, and a body
  called up in the air answers the hands as it falls. **X** dodges in every body and **Z** is
  each body's second move: the bird brakes, the horse bolts, the wizard blinks. Both are paid
  for from one breath that comes back (`wind`; its bar is at the top left while it is not
  full). On the ground the eye leans softly to keep a foe in the picture; on the wing it leans
  to a foe being fought within 320 m. In the sea you are the dolphin, as in the calm game, and
  Unbound's verbs rest.
- **The fight** (track 2, `docs/unbound/combat.md`). Three moves a body: the left button (held,
  the wizard's Arc orb), **G** the heavy move, **Y** the special (the wizard's Ward, held). The
  living world's wolves, bears and eagles fight, eagles stoop at the bird, and a rival wizard
  fights on the same body code as the player. Every strike is warned (a crouch or a rear, a red
  ring, a cry, ABOUT TO STRIKE on the HUD) and lands only on a player still in its way when the
  warning ends. On a played page a director sends a fight after each calm, each harder than the
  last, the third of them the rival (`?fights=0` turns it off). Health and the body's moves are
  at the top left, the foe at the top, the run of hits at the right.
- **The spells** (track 1, `docs/unbound/spells.md`). **4** is Smite: a warning of 0.55 s on the
  ground you look at, near or far, then a crater cut for good and whatever stood there hurt and
  thrown. **5** to **8** are the cataclysms, Starfall, Sunder, Maw and Pyre. Each warns for 1 to
  1.3 s, may not be cast again for 12 to 20 s, never falls nearer its caster than 260 to 600 m,
  and leaves a land edit of its own kind. Their bar is at the foot of the picture. A cataclysm
  aimed at held ground or too near the sea is not cast, and says why; Smite's cut is refused
  there and its blow still falls. On a full world a spell still falls and cuts nothing.
- **The look and the sound of it** (track 4, `docs/unbound/fx.md`). Fire, smoke, dust, ash and
  steam as bodies of air with depth, lit by the day and by spells (`fx/media.js`); thrown stone
  that comes down and lies (`fx/debris.js`); marks left on the ground (`fx/scars.js`); motes,
  sparks and bolts (`fx/motes.js`); and Unbound's own voices (`fx/sound.js`), which enter the
  game's mix through `audio.voice()` in `src/audio/audio.js`. A blast is a ball of fire, a head
  of smoke, thrown stone and a wall of dust.
- **The world** (track 5). The far lands and the lusher planting, in both modes ("The world both
  modes share", below). Nothing of track 5's is behind the flag: `src/unbound/world/` is still
  the stub.
- **The dragon** (track 6, `docs/unbound/beasts.md`). One great dragon keeps a summit near home
  and sails over the country about it. It sees you within 300 m; **O** calls it from anywhere
  and **'** sends it home. Every blow of its own is warned first: a strafe of fire flown over
  you, a bite, a sweep of the tail, its breath, a swoop at the bird. It is many small combatants
  over one health of 3200, so every attack and spell finds it as it finds a wolf. Brought down
  out of the air it falls and digs a crater. It was modelled, rigged, painted and animated in
  Blender (`tools/blender/dragon*.py`, `assets/dragon.hero`). Judged blind beside the bodies, it
  scored 6.5 out of 10, the horse 6 and the bird 4. It was then rebuilt for the judge's faults:
  it dies onto its breast and lies laid to the ground, a hit is a flinch, the tail ends in a fin,
  and the wing membranes read as skin with thickness. It has not been judged again.
- **The living world** (track 7, `docs/unbound/living.md`). Storms are places that cross the
  world on its one wind: a tower of cloud far off, a dark slab, rain and bolts overhead. Every
  bolt is warned of for 1.8 s (two rings and a rising light) and lands where it was marked,
  through `S.blast`: it hurts, throws, fells trees, blackens the ground and can set fire. **K**
  calls a storm down, or under one asks it for its bolt; **;** shows what is abroad (top
  right). Herds hear a fight and bolt, and come back. A director paces it so that the sky
  leaves a player who is already in a fight alone. The cloud is a veil marched at half size
  only where a storm is in the picture, and costs nothing when none is.

Not built:

- **Tempest**, the fifth cataclysm. Its land shape (`scour`) is in `src/world/edits.js` and
  nothing casts it: `9` and `0` are kept for it and bound to nothing.
- **Foes remodelled for Unbound.** That track was dropped: the foes are the living world's own
  wolves, bears and eagles, driven in a fight by `src/unbound/combat/foes.js`.
- **Living events other than the storm.** No quake, flood, eruption or migration of its own.
- **The mouse as an aim on the wing.** It is built and switched off: nothing sets `mouseAim` in
  `src/core/input.js`, so on the wing the mouse steers as it does in the calm game.
- **Thumbs and gamepads.** Unbound has no touch or gamepad verbs, so where there are thumbs and
  no keys the title does not offer the mode.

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
| `aim(opts, dt)` | before the camera is placed | nothing: it writes `opts.focus` and `opts.soft` on the ground, `opts.foe` on the wing |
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
                                //   opts.focus = { x, y, z }  on the ground: what to keep in the picture
                                //   opts.soft = { near, far, most, back, wide, give }  how the eye leans to it
                                //     (src/sim/camera.js follow(): all of it by `near` m, none past `far`)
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
| `hit` | `{ target, hit, dealt, killed, at, air, guarded, parried }` | combat service, for every hit |
| `death` | the same | combat service |
| `hurt` | `{ hit, dealt, hp }` | player service |
| `fallen` | `{ hit, at }` | player service |
| `respawn` | `{ at }` | player service |
| `shift` | `{ from, to, speed, inAir }` | player service |
| `controls:dodge` | `{ form, at, safe, wind }`, with `side` (bird, horse) or `air`, `dir` (wizard) | player service |
| `controls:blink` | `{ form, at, safe, wind, blink, from, to }` | player service |
| `controls:bolt` | `{ form, at, speed }` (the horse) | player service |
| `controls:leap` | `{ form, at }` | player service |
| `controls:landed` | `{ form, at, fell, speed }` | player service |
| `controls:winded` | `{ what, wind }`: a dodge asked for with too little wind | player service |
| `attack` | `{ form, move, at, hits, dealt, killed, m, shifted }` (`at`: the time; sent as the move begins and filled in as it lands) | combat track, for the player's moves |
| `windup` | `{ c, lands }` (`lands`: the time it will strike), and from whom: `foe`, `move` (a foe of the living world); `rival`, `move` (a rival wizard); `attack`, `at` (the dragon) | combat track, beasts track |
| `strike` | `{ c }`, and `foe`, `move`, `lands` (whether it hit), `parried` (a foe); `rival`, `move` (a rival); `attack` (the dragon) | combat track, beasts track |
| `cast` | `{ spell, at, lands }` (`spell`: `smite`, `starfall`, `sunder`, `maw` or `pyre`; `lands`: the time) | spells track |
| `blast` | `{ blast, at, radius, hits, killed, felled, crater }` | blast service |

`c` in `windup` and `strike` is the life sim's animal for a foe of the living world and a
combatant for a rival or the dragon: read it with `combat.of(c)`, which answers for both.

Each track's own events are named `<track>:<what>`, so that two tracks cannot pick the same name:

- combat: `combat:move { actor, form, move, phase }`, `combat:slipped { c, foe }` (a foe's blow
  came in the safe moment of a dodge), `combat:broke { sp, left }` (a pack breaks),
  `combat:broken { c, foe }` or `{ rival }`, `combat:rival { rival }`, `combat:shifted { rival, to }`,
  `combat:tell { rival, cast, lands }`, `combat:undone { rival }`, `combat:sky { c, at }` (an eagle
  sent to answer a bird that strikes from the sky), `combat:omen { wave, at, lands }`,
  `combat:fight { wave, at, total }`, `combat:calm { won, fell, round, wonSoFar }`.
- beasts: `beasts:windup { attack, warn, lands, tick }`, `beasts:open { attack, tick }`,
  `beasts:strike { attack, dealt, tick }`, `beasts:hit { part, dealt, hp, by, kind }`,
  `beasts:death { at, crater, wet }`, and `beasts:<what>` with `tick` for every turn of the
  dragon's mind (`beasts:act` for its warning, `beasts:roar`, `beasts:staggered`, `beasts:slam`,
  `beasts:falling`, `beasts:crashed` and the rest: `src/unbound/beasts/dragon-mind.js`).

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

Taken today: `health` and `wind` (top-left; the wind only while it is not full), `foe` and
`beast` (top, where the dragon's hitboxes share one dedicated bar),
`combat-chain` (right), `fallen` (centre), `keys` (bottom-left), `spells` (bottom). The HUD is in
the picture only in play: a photograph, a sheet and the title have none of it. The hud writes
its own CSS; a track that needs more adds a `<style>` of its own, with class names that begin
`ub-<track>-`.

### `S.terrain` (`services/terrain.js`)

```js
terrain.height(x, z)        // the ground, m above the sea (cheap, from the heights kept near the traveller)
terrain.surface(x, z)       // the ground, or the sea where it lies over it
terrain.wet(x, z)           // whether the sea lies there (cheap; true only near the player: below)
terrain.wetAt(points)       // -> [boolean] for [[x, z], ...], asked of the land itself: true anywhere. GPU: slow
terrain.info(x, z)          // climate and the like
terrain.query(points)       // -> exact heights from the GPU for [[x, z], ...]. Slow: not every tick
terrain.look(point = [0.5, 0.5])   // what the eye first meets through a point of the picture:
                            //   { kind: 'land' | 'sea' | 'sky', at: [x, z], y, t }  (no `at` for sky). GPU: slow
terrain.ray(from, dir, far = 1200) // -> { at: [x, y, z], t, kind } or null. Cheap, true near the traveller
terrain.held(x, z, r)       // the guards (held places) within r of a point: [{ kind, id, say, a, b, r }]

// A crater (Smite, the dragon's fall):
terrain.planCrater({ at: [x, z], r, deep, rim })
    // -> { ok: true, crater, deep, want, weighed } | { ok: false, why, guard? }. GPU: slow
terrain.dig(planOrWant)     // -> { ok: true, cast, crater } | { ok: false, why, guard? }. Refused, nothing changes.
                            //   A plan weighed before the land last changed is weighed again here (slow)

// A cataclysm (an edit of kind 'impact', 'sunder', 'maw', 'cone' or 'scour': "Land edits", below):
terrain.plan(want)          // -> { ok: true, edit, share, want, weighed } | { ok: false, why, guard? }. GPU: slow
                            //   edit: the shape as it will stand when all of it is there; share: how much of
                            //   the wished depth it was let keep. Held ground is never cut or buried, the sea
                            //   is never let in, and a full world takes no more
terrain.cast(plan, start = null)   // -> { ok: true, cast, edit, full } | { ok: false, why }. One slot of the 128.
                            //   start is laid over the edit first: what of it is there at the outset
                            //   ({ grow: 0.2 }, or { shown: 0, main: 0 } for a star's craters still to fall).
                            //   A plan weighed before the land last changed is weighed again here (slow)
terrain.reshape(cast, change, touched = null)   // brings a cast on in its own slot: `change` is laid over
                            //   its edit; touched: { at: [x, z], r }, where the land changes if not all of it.
                            //   false if the cast is no longer there (U took it back)
terrain.stands(cast)        // whether a cast is still in the land
terrain.editOf(cast)        // its edit as it stands now, or null
terrain.FULL                // 'This world can hold no more': what plan() and dig() say when the list is full
terrain.settled             // whether every store of the land has caught up with the last change to it

terrain.undo() -> boolean   // takes back the last change to the land
terrain.reachOf(r)          // how far out a crater of radius r changes anything (1.5 r)
terrain.edits               // the edits that stand, read only
terrain.boundsOf(edit)      // -> [x0, z0, x1, z1], outside which an edit changes nothing
```

Weigh a cut while the blow is on its way (`planCrater` or `plan` during the warning), and dig or
cast when it lands. If anything changed the land in between (another spell, the blade's rock
coming down, `U`), the plan is of land that is no longer there, so `dig()` and `cast()` weigh it
again and may refuse it then: read what `dig()`, `cast()` or `S.blast()` returns, not the plan, to
know whether the land was cut.

`height()`, `surface()`, `wet()` and `ray()` know only the land kept about the player: a window
9.2 km across that follows the player in steps, so it is to be trusted to about 4 km and no
farther. Beyond it `height()` answers -50 and `wet()` says wet (measured: dry land 4.25 km off
read as -50 and wet). `query()`, `wetAt()`, `look()`, `planCrater()` and `plan()` ask the land
itself and are exact anywhere; `look()` follows the eye's line for 12 km (measured: it met land
10.4 km off) and says `sky` beyond that.

### `S.combat` (`services/combat.js`)

The one place a hit is dealt. Everything that can be hurt is a combatant:

```js
c = { id, kind, name, team, radius, height, mass, maxHp, hp, alive, x, y, z,   // y: its feet
      staggerUntil, safeUntil, native,       // native: the life sim's animal, if it is one
      open,                                  // what a blow to it is multiplied by (1 if not set; a foe spent is open wider)
      block(hit) -> { scale, firm, steady, reflect, parry } | null,   // its own guard, asked first (or null)
      aloft() -> boolean,                    // in the air, where a blow takes `juggle` times more
      onHit(hit, told), onDeath(hit), push(vx, vy, vz) }
```

A guard's answer: `scale`, the share of the blow taken; `firm`, not staggered and pushed a
quarter as far; `steady`, the blow lands but does not stagger; `reflect`, a bolt is turned back
whole (`reflected: true`, nothing dealt); `parry`, seconds the striker is staggered.

Teams: `'player'`, `'wild'` (wolf, bear, eagle), `'grazer'` (never hostile), `'rival'` (the
combat track's rival wizard), `'beast'` (the dragon). A track adds its own team names for its own
sides. Animals of the living world within 460 m of the player are combatants without anyone
adding them (`id: 'life<n>'`), and are let go past 620 m; their health is read from and written
to the life sim, and their full health is `NATIVE_HP[species] * (0.5 + 0.5 * size)` (wolf 70,
bear 400, eagle 80, deer 55, aurochs 240, serpent 400, and the rest in `services/combat.js`).
Farther off they are not, and `sphere`, `segment` and `cone` find nobody there until
`combat.reach()` is asked: `S.blast()` asks it for every blast, and anything else that strikes far
from the player must. An animal thrown by a blow hurts what it meets, and takes a fall from high
enough (`THROWN`).

```js
combat.add(spec) -> c       // spec: { id?, kind, name?, team, radius, height, mass, maxHp, hp?,
                            //         at: () => [x, y, z]  (or x, y, z), onHit, onDeath, push, block?, aloft? }
combat.remove(cOrId)
combat.damage(target, hit) -> { dealt, killed, hp, blocked, air, guarded, parried }   // or { blocked, reflected }
    // hit: { amount, by?, kind?, from?: [x, y, z], knock?, lift?, stagger?, heavy?, at?,
    //        bolt?,     // a thing in flight: a ward may turn it back, and it is never parried
    //        juggle?,   // what a body in the air takes of it (1.4 if not given)
    //        quiet? }   // no spark and no sound of its own
    // Does all of it: the guard, the health, the knockback (target.push), the stagger, the spark
    // (fx.hit), the sound (audio.hit), onHit/onDeath, the bus. The world is held still (9 ticks
    // for a heavy blow, 5 for a kill) only for a heavy blow or the death of something of 150 health
    // or more, and only if the player dealt it, took it, or was within 60 m of it.
combat.reach(x, z, r)       // makes combatants of the animals within r of a place, however far from the player
combat.adopt(native) -> c   // makes one animal of the living world a combatant at once
combat.get(id), combat.of(x), combat.all(), combat.count
    // of(x): the combatant an animal of the living world is, or x itself if x is a combatant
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
combat.pose(fn) -> off      // fn(o) each frame for each animal's record of the picture (o.id; pitch, y,
                            // size, heading and anim may be changed), so a wind-up or a stagger shows on the body
// root only: step(dt, px, pz), view(picture)
```

### `S.player` (`services/player.js`)

```js
player.form                 // 'bird' | 'horse' | 'wizard' ('dolphin' in the sea, where Unbound's verbs rest)
player.FORMS                // ['bird', 'horse', 'wizard']
player.TUNE                 // { bird, horse, wizard }: the numbers each body answers to (src/unbound/controls/tune.js)
player.combatant            // the player as a combatant: id 'player', team 'player'
player.hp, player.maxHp, player.alive
player.sinceShift, player.shifts, player.sinceHurt, player.staggered
player.body()               // the game's own account: { form, pos, x, y, z, yaw, heading, pitch, speed, agl, ... }
player.feet() -> [x, y, z]
player.middle() -> [x, y, z]
player.motion() -> [vx, vy, vz]
player.clear()              // m above the ground or the sea
player.facing()             // unit vector along the ground
player.aim(far = 400)       // -> { eye, from, dir, met, at } along the eye's line (cheap; met is terrain.ray's answer or null)
player.shift(to, eyes = {}) -> boolean   // changes body at once; false in the sea, while fallen, or to the same.
                            //   eyes: { yaw, pitch }, where the player looks when that is not where the body faces
player.push(vx, vy, vz)
player.hurt(amount, hit), player.heal(amount)
player.safe(seconds), player.isSafe
player.fallen               // 0 to 1 while fallen, else null
player.legs                 // the wizard's own legs while that is the body (src/hunt/legs.js)
player.wind, player.WIND    // the breath a dodge is paid from, 0 to 1, and what each costs
player.engaged              // whether the view is keeping a foe in the picture (set by the controls track)
player.hand(), player.sinceHand   // a hand turned the view (a drag); seconds since a hand last did
player.plain                // for a check's control only: the bodies as they were before they were made quick
// root only: input(cmd), step(dt), view(picture, alpha)
```

The player service holds the traveller's one extension slot (the wizard on foot). Nothing else
in Unbound may call `traveller.setExtension`. Things of the base game that would carry the player
off (`canSeize`: a stampede, a stoop, a fire stood in, the Sleeper's eye) take health instead, and
never the last of it: they give none of Unbound's warnings. Every dodge goes through the player
service, which spends the wind, makes the player safe for a moment (`SAFE` in
`src/unbound/controls/tune.js`) and sends `controls:dodge` or `controls:blink`.

The player's numbers are `PLAYER` in this file, and so track 3's to tune: full health (100), what
a seizing takes (26) and the safe moment after it (1.2 s), how long a fall lasts (2.2 s), how long
the peace after rising (3.5 s) and how high it rises (90 m, on the wing), and the longest a blow
takes the hands (0.45 s). The bodies' own numbers are in `src/unbound/controls/tune.js`. Track 2
owns what a blow takes and the health bar that shows it; it reads `player.hp` and `player.maxHp`
and does not keep numbers of the player's.

### `S.blast` (`services/blast.js`)

The one place anything blows up. A spell, a meteor, a dragon's breath: each calls it and gets
every consequence, so none can be forgotten.

```js
S.blast({ at: [x, y, z], radius, damage = 0, fling = 0, lift = 0.7 * fling, by, kind = 'blast',
          crater,          // one weighed by terrain.planCrater(), or { r, deep, rim } to weigh now (slow)
          fell = true, scorch = true, fire = false, shock = true, startle = true,
          fx = true,       // or { colour }
          sound = true, heavy = radius >= 20,
          beyond = 0, upto = radius,   // only what stands between these distances from the middle is
                                       //   hurt, thrown or felled: a great blast dealt a ring at a time
          wet,             // whether the sea lies there, if the caster has already asked
          fright = Math.max(5 * radius, 120) })   // how far off animals take fright, m
  -> { hits: [{ c, dealt, killed }], killed, felled, crater: { ok, why?, cast? } | null }
```

Damage and throw fall away from the middle to nothing at `radius`. `by` is never hurt by it.
A blast far from the player finds the animals there (`combat.reach`). More than 3.8 km from the
player it asks the land itself whether the sea lies there (`terrain.wetAt`), so it blackens dry
ground as a near one does. Trees are found through `plants.trunksNear()`, which knows only the
planting kept near the player, so a blast far off fells none. A heavy blast always shakes the
eye, less the farther off it falls; it strikes the impact frame (5 ticks) and holds the world
(8 ticks) only if the player threw it or stands within 240 m or four times its radius,
whichever is more. A blast's sound is given a size that stops at 1.5; track 4's explosion tells
the sound how great it truly was (`audio.expect`).

### `S.fx` (`services/fx.js`)

```js
fx.HUES                     // ember, gold, white, arc, blood, dust, smoke, earth
fx.particles(kind, n, at, opts)   // kind: 'dust' | 'drop' | 'feather' | 'leaf' | 'spark' | 'flame' (any other is dust)
fx.ring(at, { from, to, life, width, colour, power, lie: 'flat' | 'wheel' | 'wave', yaw, soft })
fx.light(at, { colour, power, reach, life, rise }) -> { at, power, end() }
    // A light that falls on land, plants and animals. Eight at once, the strongest near the eye
fx.shockwave(at, { reach, life, strength })   // a ring that bends the picture as it goes out
fx.bend(at, { radius, life, strength }) -> { end() }   // the picture drawn in about a place until end() (or life)
fx.shake(strength, { tight, at })   // given a place, felt less the farther off it is
fx.hitstop(n)
fx.flash(amount)
fx.impact({ ticks, split, flip, ink, paper })   // an impact frame: the picture struck into two tones
fx.scorch(x, z, r)          // the ground blackened for good, and a scar laid on it
fx.hit(at, { heavy, killed, amount, kind })     // the spark of any hit (combat.damage calls it)
fx.explosion(at, r, { colour, wet })   // a ball of fire, a head of smoke, thrown stone, a wall of dust;
                                       //   into water a dome, spray and steam
fx.quiet                    // true under a calm setting: no flash, no impact frame, no bending of the picture
fx.lights, fx.waves, fx.frame   // read only: the lights, shock rings and impact frame view() hands on

// The great ones, made by track 4 (src/unbound/fx/index.js). Each does nothing without it.
fx.debris(at, { n, speed, size, kind: 'rock' | 'earth' | 'wood' | 'ice', up, life, colour, heat, radius, push })
    // chunks thrown that tumble, strike the ground and lie there, with grit.
    // speed m/s, size m, up 0 (along the ground) to 1 (straight up), life: seconds they lie
fx.column(at, { radius, height, life, kind: 'dust' | 'smoke' | 'ash' | 'steam', rise, cap, heat, thick, delay }) -> body
    // a towering column of air with depth, lit by the day and by spells. rise: m/s at first;
    // cap: 0 no head to 1 a mushroom
fx.fire(at, { radius, life, power, colour }) -> { at, end() }   // flames, embers, smoke, their light and their roar
fx.arc(from, to, { power, life, branches, colour })   // a bolt of lightning: light at both ends, sparks where
                            //   it lands, its snap and thunder, and a kick of the eye
fx.vortex(at, { radius, height, life, power, kind: 'wind' | 'dark' }) -> { at, body, end() }
    // 'wind': a whirlwind that throws what it lifts. 'dark': a star that draws the picture in.
    // Write to the handle's `at` to carry it about
fx.wave(at, { reach, life, power, kind: 'dust' | 'water' })   // a shock front running out along the ground
fx.equip(made)              // track 4 only: how it hands in the great ones
// root only: step(dt), view(picture), clear()
```

### `S.audio` (`services/audio.js`)

```js
audio.play(name, data)              // one of the game's own sounds (src/audio/audio.js event())
audio.at(name, at, extra, range)    // the same, heard from a place
audio.heardFrom(at) -> { distance, pan }
audio.lateBy(distance)              // how long after it is seen a thing that far off is heard, s (5 at most)
audio.log                           // the last 64 of Unbound's own voices: { name, distance, pan, late, at, heard, how }
audio.hit(at, { heavy, killed, kind })   // combat.damage calls it for every hit; nothing past 500 m
audio.blast(at, size)               // the crack, the blow in the chest and the roll after; size 0 to 1 and over
audio.collapse(at, { seconds, strength })   // the ground giving way
audio.thunder(at, { power })        // thunder from a bolt that struck there
audio.zap(at, { power })            // a bolt's snap where it left
audio.whoosh(at, { power, seconds }) // something flung past
audio.thud(at, { size, hard })      // a thrown stone come down
audio.fire(at, { seconds, power })  // fire burning there, carried in the ear as the listener moves
audio.howl(at, { seconds, power, dark })   // a whirlwind or a dark star
audio.cast({ heavy })               // a spell let go
audio.charge({ seconds, power })    // a spell gathering
audio.swing()                       // a blow swung, whether or not it lands
audio.expect(at, r), audio.tick(dt) // track 4 only
```

`play()` and `at()` are the game's own sounds. The rest are Unbound's own voices, made by track 4
(`src/unbound/fx/sound.js`) and let into the game's mix through `audio.voice()` in
`src/audio/audio.js`; `cast()`, `charge()` and `swing()` play one of the game's own sounds with
them.

## Render seams

Nothing here is in any shader without the flag.

| Seam | How to use it |
|---|---|
| Things to draw | A track returns `renderers: { solids, veils, overlays }`. A solid has `draw(frame, view, planes)` and may have `makeReady(frame, view, planes)`, `drawGlow`, `drawShadow(seen, view, planes, k)`, `prepareUnderwater`, `drawUnderwater`. A veil has `draw(frame, view, dist, planes)` (drawn over the finished scene, then filtered with it). An overlay has `draw(still, view, dist, planes)` (after filtering). |
| The picture | `view(picture, alpha, dt)` adds to the bag the renderer draws from. Read `picture.playing` (false under a photograph), `picture.creatures`, `picture.playerPos`; the player service writes `picture.wanderer`, `picture.mount`, `picture.hideBird`. |
| World lights | `fx.light()`. Underneath: `picture.lights = { count, at: Float32Array(32), hue: Float32Array(32) }`, read by `worldLights()` in `src/shaders/world-lights.js`, which is spliced into `litSurface()` and `litPBR()`. A new surface shader is lit by them when it puts `${LIT_AT('wp')}` before its call to either (or `${LIT_ADD('col', 'albedo', 'wp', 'n')}` if it sums its own light). Lit today: terrain, plants, tree impostors, the animals, the bird, the horse, the wizard, the dragon. |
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
one out and nothing throws: that surface is simply dark to every blast. `splice-check` counts
them, all but the dragon's.

| In (owner) | Kept |
|---|---|
| `src/shaders/terrain.js` (5) | `${LIT_AT('vWorld')}` |
| `src/shaders/plants.js` (5) | `${LIT_ADD('col', 'albedo', 'wp', 'n')}`, twice: trees and near grass, and far grass |
| `src/shaders/impostors.js` (5) | `${LIT_ADD('col', 'albedo', 'wp', 'n')}` |
| `src/render/bird.js`, `src/render/horse.js`, `src/render/creature-wanderer.js` (3) | `${LIT_AT('wp')}` in each |
| `src/render/creature-shaders.js` (7) | `${LIT_AT('wp')}` |
| `src/render/dragon.js` (6) | `${LIT_AT('wp')}`, once, before the `if` that holds both its calls to `litPBR()`. Not counted by `splice-check` |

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
| 4 | `crater` | `{ kind: 'crater', at: [x, z], r, deep, rim, top, over }`, planned by `planCrater()` in `src/world/cleave.js`. Smite, and the dragon brought down out of the air |
| 5 | `impact` | `{ at, r, deep, rim, peak, turn, n, shown, main }`: Starfall, where a star fell, with the lesser craters of what fell before it. Brought on by `shown` (1 to `n`, a lesser crater each), then `main` |
| 6 | `sunder` | `{ at, r, deep, arms, turn, heave, half, grow }`: Sunder, cracks racing out from one point and the ground between them broken into plates. Brought on by `grow` (0 to 1) |
| 7 | `maw` | `{ at, r, deep, rim, turn, twist, arms, grow }`: Maw, half a sphere taken out of the ground and the land about it wound into a spiral. Brought on by `grow` |
| 8 | `cone` | `{ at, r, high, throat, turn, gullies, pit, grow }`: Pyre, a mountain of fire raised out of the ground. Brought on by `grow` |
| 9 | `scour` | `{ a, b, half, deep, turn, amp, pits }`: the trench a tempest scoured from `a` to `b`, kept for Tempest. Nothing casts it |

Kinds 5 to 9 are planned by `planShape()` in `src/world/cleave.js` (through `terrain.plan()`).
Every kind is saved and loaded with the world. A page that goes away in the middle of a cast
finds it finished on the next load (`FINISH` in `src/world/edits.js`).

Unbound saves its edits, sampled coast, tales and burn marks under `fernweh:unbound:${seed}`.
Take wing keeps its existing `fernweh:${seed}` keys. A story saves the current burn marks.
Opening the journal refreshes the chart, which also saves when the page closes.

A new kind needs four things, all in track 1's files: its number in `KIND`, its GLSL in the
shader dispatch, its JS twin for the CPU heights, and a plan function that asks the guards. An
edit that would touch held ground is refused before anything is changed, and the caster is told why.

A world holds 128 edit slots (`EDITS_MAX`), and they are one list for everything: the blade,
Smite, the cataclysms, the dragon's fall, and anything of any track that cuts the land. A
cataclysm takes one slot, however many changes to the land it is made of: it is cast once and
brought on in its own slot (`terrain.reshape()`). When the list is full the next cut is refused
(`This world can hold no more`), whoever makes it; a spell still falls and hurts, and cuts
nothing. **U** takes back the last cut in the list, whoever made that. A track whose work cuts the
land often will fill a world in minutes: say how many slots a minute it spends in its notes, and
ask track 1 before spending many. Today nothing cuts the land without a key, bar the dragon's
death in the air.

Held ground (never cut, never buried): the seed-42 journey's places, the wonders, the rings, the
Sleeper, the sea's sites. `terrain.held()` and `edits.guarded(rect)` list them.

While a cataclysm grows, `edits.guarded(rect)` also reserves its final footprint against other
cuts. This keeps the floor above the sea when Smite lands during growth. Finishing the shape
or undoing it releases the ground. These temporary guards are excluded from `terrain.held()`
so wildlife, fire and storms can still reach the area.

## Keys

`src/unbound/keymap.js` is the table in code; `S.keys.bind()` enforces it.

Bound today:

| Key | Verb | Track |
|---|---|---|
| `1` | bird | controls |
| `2` | horse | controls |
| `3` | wizard on foot | controls |
| `X` | dodge: the bird rolls aside, the horse springs aside, the wizard rolls clear | controls |
| `Z` | the second move: the bird brakes (held), the horse bolts, the wizard blinks | controls |
| `` ` `` | show or hide the key card | controls |
| Left button | attack (held: the wizard's Arc orb) | combat |
| `G` | the heavy move | combat |
| `Y` | the special move (the wizard's Ward, held) | combat |
| `4` | Smite | spells |
| `5` | Starfall | spells |
| `6` | Sunder | spells |
| `7` | Maw | spells |
| `8` | Pyre | spells |
| `O` | call the dragon | beasts |
| `'` | send the dragon home | beasts |
| `K` | call a storm down; under one, ask it for its bolt | living |
| `;` | show or put away what is abroad | living |

Kept for each track (bind only your own):

| Track | Keys kept | Still free of them |
|---|---|---|
| controls | `1` `2` `3` `` ` `` `X` `Z` `Caps` Middle button, Side button, Side button 2 | `Caps` and the three buttons |
| combat | Left button, `G`, `Y` | none |
| spells | `4` `5` `6` `7` `8` `9` `0` | `9` `0`, kept for Tempest, which was not built |
| fx | `[` `,` | both |
| world | `]` `.` | both |
| beasts | `O` `'` | none |
| living | `K` `;` | none |

**H** opens the full Unbound keyboard guide. The card at bottom left shows the bodies, their
current `X` and `Z` moves and `F`. Wider windows also show the spell, dragon, weather and blade
keys. The card fades during a strike warning. In the sea the spell bar disappears and the card
shows how to surface. For 10.5 s after a change of body, the line at the foot of the picture
says that body's own keys.

The game's own, which Unbound leaves doing what they do: `W A S D` and the arrows, `Space`,
`Shift`, `Q`, `E`, `T`, `F`, `C`, `R`, `P`, `J`, `Tab`, `H`, `Escape`, `L`, `V`, `N`, `M`, `I`,
`-`, `=`, `Enter`, and the blade's `B`, `U` and the right button.

Nobody's: `/`, `\`, `Backspace`. A track that needs one asks in its notes (below).

There are no touch or gamepad verbs for Unbound yet, so where there are thumbs and no keys the
title does not offer the mode. The mouse turns the eye on foot; on the wing it steers as it does
in the calm game (the aim on the wing is built and switched off: "What is there now").

## Whose files are whose

Paths are disjoint: every file has one owner. A file not listed in any row is the lead's and is
not to be changed.

| Track | Owns |
|---|---|
| **1 spells**: the cataclysms, the land torn apart | `src/unbound/spells/**` · `src/unbound/services/blast.js` · `src/unbound/services/terrain.js` · `src/world/edits.js` · `src/world/cleave.js` · `src/world/guarded.js` · `src/world/rockfall.js` · `src/world/shock.js` · `src/world/sea-rend.js` · `src/world/sky-rend.js` · `src/spell/**` · `src/render/blade-view.js` · `src/render/slab-view.js` · `src/render/rock-view.js` |
| **2 combat**: attacks, foes that fight, what a blow takes and the HUD of a fight | `src/unbound/combat/**` · `src/unbound/services/combat.js` · `src/unbound/services/hud.js` · `src/hunt/**` except `src/hunt/legs.js` |
| **3 controls**: the three bodies, shifting, the camera, the hands | `src/unbound/controls/**` · `src/unbound/services/player.js` · `src/unbound/services/keys.js` · `src/sim/traveller.js` · `src/sim/camera.js` · `src/sim/flight.js` · `src/sim/mount.js` · `src/sim/wanderer.js` · `src/sim/gaits.js` · `src/sim/swimming.js` · `src/core/input.js` · `src/hunt/legs.js` · `src/render/bird.js` · `src/render/bird-pose.js` · `src/render/horse.js` · `src/render/horse-pose.js` · `src/render/creature-wanderer.js` · `src/render/wizard-drape.js` · `src/render/wizard-gait.js` · `src/render/wizard-wool.js` |
| **4 fx**: sparks, light, the picture bent and struck, sound | `src/unbound/fx/**` · `src/unbound/services/fx.js` · `src/unbound/services/audio.js` · `src/render/effects.js` · `src/render/post.js` · `src/shaders/post.js` · `src/shaders/world-lights.js` · `src/view/juice.js` · `src/audio/**` |
| **5 world**: vaster and lusher: the land, its plants, sky, sea and air | `src/unbound/world/**` · `src/render/renderer.js` · `src/render/ground.js` · `src/render/vegetation.js` · `src/render/tree-impostors.js` · `src/render/foliage-atlas.js` · `src/render/plant-meshes.js` · `src/render/clouds.js` · `src/render/sky-luts.js` · `src/render/shadows.js` · `src/render/froxels.js` · `src/render/gtao.js` · `src/render/noise-textures.js` · `src/render/water-waves.js` · `src/render/sea-sparkle.js` · `src/shaders/world.js` · `src/shaders/terrain.js` · `src/shaders/terrain-gen.js` · `src/shaders/plants.js` · `src/shaders/impostors.js` · `src/shaders/sky.js` · `src/shaders/atmosphere.js` · `src/shaders/clouds.js` · `src/shaders/composite.js` · `src/shaders/biome.js` · `src/shaders/detail.js` · `src/shaders/ground-detail.js` · `src/shaders/froxels.js` · `src/shaders/gtao.js` · `src/shaders/common.js` · `src/world/terrain-map.js` · `src/world/biomes.js` · `src/world/ridge.js` · `src/world/provinces.js` (the far lands) · `assets/foliage.js` · `tools/blender/foliage.py` · `art/blender/crowns.blend` · `tools/far-lands-check.mjs` |
| **6 beasts**: a new great creature (dragons), made in Blender | `src/unbound/beasts/**` · `src/render/dragon.js` · `src/render/dragon-pose.js` · `src/render/dragon-fire.js` · `src/render/hero-clips.js` · `src/render/beasts.js` · `src/render/beast-shapes.js` · `src/render/hero-mesh.js` · `src/render/painted-mesh.js` · `src/render/mesh-io.js` · `src/render/lazy-asset.js` · `tools/blender/**` except `foliage.py` · `tools/dragon-check.mjs` · `assets/dragon.hero` · `assets/unbound/**` |
| **7 living**: the living world: animals, weather, fire | `src/unbound/living/**` · `src/life/**` · `src/world/habitat.js` · `src/world/weather.js` · `src/world/gust.js` · `src/world/clock.js` · `src/render/creatures.js` · `src/render/creature-mesh.js` · `src/render/creature-pose.js` · `src/render/creature-shaders.js` · `src/render/elements.js` |
| **Every track, for itself** | `tools/unbound/<track>.mjs` and `tools/unbound/<track>/**` (its own check) · `docs/unbound/<track>.md` (its notes) |
| **The lead** (frozen) | `src/main.js` · `src/unbound/index.js` · `src/unbound/keymap.js` · `src/unbound/services/time.js` · `src/unbound/services/bus.js` · `src/app/**` · `src/ui/**` · `src/gl/**` · `src/net/**` · `src/mystery/**` · `src/core/**` except `input.js` · the placed landmarks (`src/world/places.js`, `wonders.js`, `sleeper.js`, `sea-sites.js`, `spawn.js`, `carving.js`, their views and their shaders) · every file under `tools/` not named above · `package.json` · `README.md` · `docs/unbound.md` · anything not named above |

What each merge changed outside `src/unbound/`, `tools/unbound/` and `docs/unbound/`, against
`cbdcc4a` (the commit Unbound's foundation was laid on):

- **Track 1, spells**: `src/world/edits.js` (the five new kinds) and `src/world/cleave.js`
  (`planShape()`). Its own.
- **Track 2, combat**: nothing. Its rival wizard runs on `src/hunt/legs.js`, `src/hunt/pilot.js`
  and `src/sim/flight.js`, and is drawn with `src/render/creature-wanderer.js` and
  `src/render/bird.js`, as they are.
- **Track 3, controls**: `src/core/input.js`, `src/hunt/legs.js`, `src/sim/camera.js`,
  `flight.js`, `mount.js`, `traveller.js`, `wanderer.js`, `src/render/bird.js`, `bird-pose.js`,
  `horse-pose.js` and `creature-wanderer.js`. Its own.
- **Track 4, fx**: `src/audio/audio.js`, where it added `voice()` alone. Its own.
- **Track 5, world**: its own `src/render/ground.js`, `vegetation.js`, `plant-meshes.js`,
  `src/shaders/composite.js`, `froxels.js`, `impostors.js`, `plants.js`, `terrain.js` and
  `src/world/terrain-map.js`; and files of others: `src/sim/flight.js`
  (track 3's: the bird's ceiling rises over the far lands), `src/world/habitat.js` (track 7's:
  the far lands' habitat is made by a twin of its shader), `src/world/places.js`, `wonders.js`
  and `sea-sites.js` (the lead's: each place is chosen on the land as it was before the far
  lands rose), and the lead's `README.md`, `package.json` and `tools/world-skill/notes/`.
- **Track 6, beasts**: only new files, all named in its row.

The foundation's own two commits (`dfd7263`, `e05fe2e`) changed `src/main.js` and files across
the game before any track began, and are not counted here.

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
| The dodge, and every other way the player's body moves | track 3 (controls): `X` and `Z` in every body, paid for in wind, made safe through `combat.shield()` in the player service, and told as `controls:dodge` and `controls:blink` | Track 2 makes no dodge. A strike lands only on a player still in its way when its warning ends, and a foe's blow that comes in the safe moment is told as `combat:slipped` |
| Blocks, combos, what each attack does, how a foe fights | track 2 (combat): the ward (`block` on a combatant), the third blow in a row, the run of hits, the foes' minds in `foes.js` | Track 3 hands over the body's state through `S.player` and takes nothing of a fight into the controls |
| Wizards who are not the player | track 2 (combat): one rival (`src/unbound/combat/rivals.js`), its mind and its casts | Its body is the player's code: the wizard's legs (`src/hunt/legs.js`) and the bird's flight (`src/sim/flight.js`), handed commands by `src/hunt/pilot.js`, and drawn with `Wanderer` and `OtherBird`. Nothing in track 3's files had to change for it. Track 7 does not make wizards |
| Soft framing: where the eye leans | track 3 (controls), in `src/sim/camera.js` and its own `aim` hook: `opts.focus` and `opts.soft` on the ground, `opts.foe` on the wing for a foe being fought | Combat has no `aim` hook. A foe is named to the eye by `windup` and `strike`, which the controls read through `combat.of(c)`. The beasts track's `aim` writes `opts.foe` at the dragon while it fights a bird within 420 m, unless a foe that is not the dragon is already framed |
| The player's health, falling and rising | track 3 (`PLAYER` in `services/player.js`) | Track 2 owns what takes health (`combat.damage`, how hard each foe hits), what gives it back (`FLOW.mend`, and 22 for a fight won) and the bar that shows it. It tunes its blows against the player's 100 |
| When the world is held still | the combat service (track 2) for a blow; the blast service (track 1) for a blast | `combat.damage` holds 9 ticks for a heavy blow and 5 for the death of something of 150 health or more; `S.blast` holds 8 ticks and strikes the frame for a heavy blast. Each only where the player feels it: their own doing, or near them (60 m for a blow; 240 m or four radii for a blast) |
| Unbound's own sounds | track 4 (fx): the voices in `src/unbound/fx/sound.js`, played through `S.audio` | The other tracks call `S.audio`. Pyre, Sunder, Maw and Starfall also play the game's own `thud` and `thunder` |
| The dragon as a foe | track 6 (beasts): many capsules added through `combat.add` over one health, team `'beast'`, its blows dealt through `combat.damage` and its fire and fall through `S.blast` | Track 2's attacks and track 1's spells find it as they find a wolf; its `windup` and `strike` carry a capsule as `c`, so the controls' eye frames it |
| How vast the land is: its relief, the 4 km summit | track 5 (world), in `src/world/provinces.js` | Built, in both modes: see "The world both modes share" |

Still open between tracks (each checked in the code at this page's commit):

- The mouse as an aim on the wing (track 3) is built and switched off: nothing sets `mouseAim` (`src/core/input.js`). The check kit (the lead's) cannot hold the pointer, so it cannot be proved.
- On foot the eye leans to a foe only within 34 m and does not look up (track 3), so a wizard cannot keep the dragon in the picture while it circles overhead.
- The foe's bar (track 2) names whoever was struck last and knows no great foe: the dragon hides its own bar while combat's names it, and its many capsules share one health by the beasts track's own bookkeeping, not through `combat.add`.
- `fx.particles('smoke', …)` in `src/unbound/combat/rivals.js` (track 2) is not a kind, and is drawn as dust.
- `fx.arc` (track 4) has no quiet way to draw a line: the eagle's warning line was taken out for it (track 2).
- `S.blast` (track 1) fells trees only near the player: `plants.trunksNear()` (track 5) knows no others.
- `S.blast` gives `audio.blast` a size that stops at 1.5 (track 1); track 4 reads the true size through `audio.expect()`.
- A dodge, a blink and a bolt (track 3) make no sound and throw no dust; only the eye answers them. Each sends a `controls:*` event that track 4 could hang one on; no effect or sound listens.
- The horse's run under the hands (track 3, `src/sim/mount.js`) has no top, and its Charge (track 2) runs 3.4 s whatever the reins say.
- The player's horse has no rearing or kicking pose for combat to ask for (track 3); the third hoof blow and the rear kick show only in dust, ring and light.
- A seizing by the calm game (the Sleeper's eye, a stampede, a fire) takes 26 with no warning (track 3, `PLAYER.seized`).
- `src/render/dragon.js` (track 6) says where it is lit, and `tools/splice-check.mjs` (the lead) does not count it.
- `fx.debris` (track 4) has the kinds `rock`, `earth`, `wood` and `ice`, and no turf, so the dragon's landing throws its earth small.
- `src/unbound/fx/sound.js` (track 4) does not export how it places a voice, so `src/unbound/beasts/voice.js` keeps its own copy.
- The player service (track 3) has no `airborne`: combat reads `player.legs.man.state.onGround`.
- There is no `S.player.woke`: the dragon reads `S.game.wonders.departure` for where the player wakes (the lead).
- The flash in `src/main.js` (the lead) fades at 0.9 a second whatever it was for, so track 4 keeps its flashes small.
- The check kit (the lead) steps a page with no sound, so no check proves what is heard.
- Keys `9` and `0` (track 1), `[` and `,` (track 4), `]` and `.` (track 5), and controls' `Caps` and three mouse buttons are kept and bound to nothing.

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

**The summit and the land's height.** The summits of 4 km and more are in the far lands, in
both modes. Home still stands under about 3 km, and these places still assume it
(`provinces.js` holds the two ceilings: `HOME_CEILING`, 2900 m, and `LAND_CEILING`, 9000 m):

| Where | What it assumes | Whose |
|---|---|---|
| `src/shaders/terrain-gen.js`, `land()` | the octaves of home's relief are counted from 2900 m | track 5 |
| `src/render/ground.js` | a tile of ground is drawn only if a box up to its ceiling is in view: 2900 m, or 9000 m for a tile that reaches the far lands (`ceilingOver()`) | track 5 |
| `src/world/terrain-map.js` | a mountain's shadow is not looked for above 3000 m, or 9000 m where the way to the sun reaches the far lands | track 5 |
| `src/render/renderer.js` | the clouds lie between 1500 m and 3500 m (`CLOUD_BASE`, `CLOUD_TOP`); the far summits stand above them | track 5 |
| `src/render/elements.js` | lightning comes down from 1650 m | track 7 |
| `src/world/habitat.js` | there is no grazing above 1300 m (`grass()`) | track 7 |
| `src/life/world.js` | land above 900 m is not counted as land to live on when a cell is surveyed | track 7 |
| `src/world/spawn.js` | the home bay is chosen by the peaks seen from it, none counted for more than 1100 m, looked for up to 4.6 km out | the lead |

Track 7's three were not raised. They do not break on a high summit, they only stop short of it.
The lead's does not change.

Every placed landmark is found by asking the land: the home bay (`spawn.js`), the journey's
places (`places.js`), the wonders and their rings (`wonders.js`, each searched for inside its own
6.2 km cell), the Sleeper (`sleeper.js`), the sea's sites (`sea-sites.js`). The far lands
changed the land under some of them, so track 5 changed `places.js`, `wonders.js` and
`sea-sites.js`: each place is chosen on the land as it was before the far lands rose, and stands
on the land as it is ("The world both modes share" says what was measured). Under the flag the
land changes only where it is cut, and a cut that would harm a held place is refused.

New files a track makes go in its own folder under `src/unbound/<track>/`. Those that were
made elsewhere (the far lands, the dragon's renderer and its Blender scripts) are named in the
table above. The arch check lets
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
   share"): it was proved the same in state alone (`tools/hunt-parity.mjs --sim`), and every
   other track compares against a copy that already has it.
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

## Where each track stands

Done and not done were checked against the code. The faults are those each track's notes admit,
and any found in the code since.

| Track | Done | Not done | Admitted faults |
|---|---|---|---|
| 1 spells | Smite (`4`) and four cataclysms (`5` to `8`), each a warned blow and one edit slot, saved and reloaded; the spell bar; held ground and the sea refused; `S.blast` asks the land itself far off, and deals a great blast as a front going out | Tempest (`9`, `0`); a spell that cuts the sea or the sky; Pyre in the sea; a full world, handled but not proved by the check | Trees are felled only near the player. The Maw does not swallow thrown rock or drag the player. |
| 2 combat | three moves a body; wolves, bears and eagles that warn every strike; one rival wizard on the player's body code; the director and the sky's answer to a bird that strikes from out of reach; the HUD of a fight | a second rival, a wizard with wolves, a wizard in the sky; combos beyond the third blow; PvP; a round of fights retuned for the merged controls | The horse's Charge runs on 3.4 s whatever the reins say. Bird against bear takes 20 s and more. The eagle's warning line was taken out. The horse has no rearing pose. On seed 42 the wolves at the waking place kill a wizard who only stands there in about 23 s. A horse's blow on a rival in the air and spent is multiplied twice, with no cap |
| 3 controls | instant shifting anywhere, and the air answering the hands; `X` and `Z` in every body, paid for in wind; soft framing on the ground and on the wing; the wizard's roll, glide, knee and fall | the mouse as an aim on the wing (built, off); anything for the dolphin but leaving the sea; touch and gamepad | The new poses were judged from the check's pictures, not by a hand in play. The horse down keeps its hindquarters up. The blink shows nothing at either end. Several built things are held by no row of the check |
| 4 fx | bodies of air (fire, smoke, dust, ash, steam), thrown stone, scars, motes and bolts, the whirlwind and the dark star, a shock front along the ground, Unbound's own voices; an explosion's flash that falls off with distance | anything on its keys `[` and `,`; a blast into water worked on | The whirlwind reads thin far off and the dark star is small. Chunks have no least size on the screen. Stones thrown past about 4 km fall through. Three blasts close together lose the first one's smoke. A close Smite is seen from inside its own ball of fire |
| 5 world | the far lands and the lusher land, in both modes ("The world both modes share"); `npm run check:far` | anything of its own under the flag: `src/unbound/world/` is still the stub, and `]` and `.` are bound to nothing; notes of its own (`README.md` says what it is) | The far lands' lava is light and colour only. The far summits have not been looked at on a card that cannot filter float textures (`README.md`, "Known limits") |
| 6 beasts | one great dragon: its summit and its round of sky, a fight with every blow warned, staggered and brought down by any body, its death and crater, `O` and `'`; modelled, rigged, painted and animated in Blender | a second dragon or young; a fight with other animals; co-op | On foot the eye frames its bite and tail and not what it does from beyond 34 m. Its swoop does not reach the ground. Judged blind it scored 6.5 out of 10 (the horse 6, the bird 4), and was rebuilt for them; seen high overhead its tail's fin still reads pale and apart. Killed far off, its tail can lie a metre in the ground until the player comes near. |
| 7 living | storms that cross the world, with a cloud that is drawn only where one is in the picture; bolts that are warned of and land where marked, by `S.blast`; herds that hear a fight, bolt and regroup; a director that paces it and spares a player in a fight; `K` and `;` | every living event but the storm | A far tower of cloud stands on a flat base. Under a storm the sky is mostly gloom and rain. A bolt more than 400 m off leaves smoke and felled trees and no black mark. Near thunder was read from the sound log, not listened to. Its cost was measured on a busy Mac (0.6 to 1.9 ms where a storm is in the picture) and is held in the check by counts, not by a time |

Judged at the end: each of bird, horse and wizard kills an enemy; enemies hurt you; every spell
visibly changes the land or kills what it hits without touching a held place; changing body
costs no more than 0.25 s of control; a summit of 4 km or more is seen from the home bay; the
median frame is under 16.7 ms at 1600x900 on a quiet Mac; the checks that pass today still pass.
