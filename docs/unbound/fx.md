# Unbound, track 4: fx

The violence of the picture and the sound. Everything other tracks call is on `S.fx`
(`src/unbound/services/fx.js`) and `S.audio` (`src/unbound/services/audio.js`); what stands behind
them is `src/unbound/fx/`. Nothing here is loaded without `?unbound`.

## What is drawn

Four passes, each drawn only while it has something to show (the check counts them):

| file | what | where in the frame |
| --- | --- | --- |
| `fx/debris.js` | chunks of rock, earth, wood, ice: thrown, tumbling, bouncing, at rest on the drawn ground, hot from a fire | a solid, in the land's own pass (lit and shadowed as the land is) |
| `fx/media.js` | bodies of air walked through by a ray: column, ball of fire, whirlwind, ring of dust, dark star, blaze | a veil at half size, laid on the scene before it is steadied |
| `fx/scars.js` | the black a blast leaves on the ground, kept per seed | a veil, only over the patch of the picture the scar lies in |
| `fx/motes.js` | one pool of 14 000 on the GPU: sparks, streaks, embers, puffs, chips, spray, tongues of flame, glare; and bolts | an overlay, after the picture is steadied |

Flame in `media.js` is a medium that gives off light and hides what is behind it (so a ball of
fire has a surface and does not burn the picture white); smoke is lit by the sun through
itself, by the sky, by Unbound's lamps and by the fire beside it. Sizes are metres: the same
recipe makes a blast 6 m across and one 300 m across. Up against the eye the air thins (over
4 to 30 m, by the size of the body), so that a Smite at your feet shows its fire and its stone
and not a flat colour. There are at most 10 bodies of air at once (a blast up to 60 m is 6 of
them; a great one, with the fires in its hole, all ten); when an eleventh is asked for, the one
furthest through its life goes at a stroke. A fire asked for when fewer than 4 are free burns
with no blaze of its own, and with fewer than 6 no smoke: flames, embers, a lamp and a roar.

`fx/index.js` is the rig: what each call is made of, and the knocking of the eye.

## The calls

All positions `[x, y, z]` in metres, life in seconds.

- `S.fx.debris(at, { n, speed, size, kind: 'rock'|'earth'|'wood'|'ice', up, life, heat, radius })`.
  `up` from 0 to 1 is how much of the throw is upward; over 1 it is an upward speed in m/s beside
  `speed` (the cataclysms give it so). The greater a piece, the nearer it falls: one a metre
  through can be thrown 490 m, one 13 m through 75 m, however hard.
- `S.fx.column(at, { radius, height, life, kind: 'dust'|'smoke'|'ash'|'steam', rise, cap, heat, skirt, rides })`
  returns the body. `skirt` (1) is how much of it lies about its foot; `rides` keeps its foot that
  many metres over the land as the land is now, so it stays on a floor that falls or a peak that rises.
- `S.fx.fire(at, { radius, life, power, colour, bare })` returns `{ at, end() }`; write to `at` to
  carry it. One lit on the ground stays on the ground as the ground changes. `bare`: no body of
  its own, whatever is free.
- `S.fx.arc(from, to, { power, life, branches, colour })`
- `S.fx.vortex(at, { radius, height, life, power, kind: 'dark'|'wind' })` returns `{ at, body, end() }`
- `S.fx.wave(at, { reach, life, power, kind: 'dust'|'water', spare })`. An eye further than `spare`
  metres from its middle is never stood in it: the wall thins to an eighth as it comes to them.
- `S.fx.explosion(at, r, { colour, wet })`: the flash and three lights, a ball of fire, a column
  with a head, low dust, a wall of dust, rock and earth thrown hot, streaks, embers, flames, a
  fire left in the hole, the ring and the bending of the picture, the knock. `S.blast` calls it.
  `r` is the size of what is seen, which for a great blow is the hole and not how far it hurts
  (see "Great blasts").
- `S.fx.hit(at, { heavy, killed, amount, kind })`: sparks, a puff, a ring, a light, a jar of the eye.
- `S.fx.shake(strength, { tight, at })`: goes to the rig's knock when the rig is there. A knock
  with a place is felt less the further off it is, and again when its sound arrives.

The eye is knocked in the track's `eye` hook with seeded noise (`SHAKE` in `fx/index.js`: up to
0.05 rad of yaw, 0.044 of pitch, 0.085 of roll, 0.55 m, and the lens thrown open). The base
game's shake (`src/view/juice.js`) is not touched. Under `?calm=1` nothing of it happens.

## Great blasts

A blast is told one radius, and everything in it grew with that radius: at 300 m and over the
ball of fire, the dust and the glare covered the picture from anywhere the blast could be seen
whole. Now a blast is great by its scale against the land and not by how much of the picture it
hides.

- Up to 60 m the recipe and its sizes are as they were (what changed at every size is the
  stone, the foot of the column, and the shake, below). Past it, what is seen is as wide as
  `W = 60 * (r / 60) ** 0.7` (100 m: 86; 150 m: 114; 300 m: 185): the ball, the glare, the puffs
  of smoke, the reach of the lamps, the flash. The column stands as tall as before (4.4 r).
- The wall of dust goes out to 1.25 r instead of 2.7 r (from 130 m up), and for an eye outside
  the blast it thins as it comes: an eighth of itself where it reaches them.
- The column has almost no smoke lying about its foot, and its foot rides the land: on the floor
  of a hole as the hole is dug, on a summit as it rises. The ball rises with rising land and does
  not sink into a hole. The low dust over a great hole is thinner and gone in a third of the time.
- The fire left in a hole wider than 60 m is 5 to 11 fires about its rim and floor (`fires()` in
  `fx/index.js`), each standing on the land as it changes; two of them have a blaze and smoke of
  their own, the rest are flames, embers and a lamp. Three fires roar at once, not eleven. The
  one fire of a lesser blast rises with rising land and is not let down into its hole (a Smite's
  fire fills its crater as it did; let down to the floor it was half hidden behind the rim),
  but stays no more than 2.2 of its radius over the ground: in Sunder's pit, 58 m deep under a
  fire 18 m wide, it goes down and burns below the rim.
- Thrown stone, at every size of blast, is as dark as the land's own rock (it was three to five
  times lighter, and read as pale crystal against the hills) and varies in lightness, not hue; a
  great piece falls beside the hole (a Smite's stone, under 3 m and thrown at 44 m/s, flies as
  it did).
- `S.blast` shakes the eye in the same tick the explosion knocks it. The two are one blow now:
  the harder is kept, not both added.
- The bending of the picture (shock rings, the dark star) dies away toward the picture's edge
  over four times its own length, so nothing is fetched from past the edge. The last columns
  under a dark star at the edge were one colour along each row; now the picture there is
  stretched toward the star by at most 1.6, which is the bending itself.

### The four cataclysms

The spells are track 1's (`src/unbound/spells/`). Their own drawing (`air.js`, `view.js`) was not
touched. What they hand to `S.blast` and `S.fx` was, with the coordinator's leave:

| spell | the great blow, as it was | as it is |
| --- | --- | --- |
| Starfall | one `act.strike` of radius 330 m, drawn and heard through `S.blast`; then `fx.wave` (reach 900), `fx.column` (radius 75, 1000 m), `fx.fire` (radius 135); stone of size 7 | a `S.blast` that only draws, radius 150 (the hole); the strike with `fx: false, sound: false`; `audio.blast(mid, N.radius / 40)`; the wave, the column and the fire not asked for (the explosion has its own); stone of size 4.5; `audio.whoosh` as the great star comes |
| Sunder | strike of radius 420 m drawn through `S.blast`; `fx.column` (radius 44, 560 m), `fx.wave` (reach 630); stone of size 6 | a drawing `S.blast` of radius 58.8 (the pit); the strike `fx: false, sound: false`; `audio.blast`; no column or wave; stone of size 3.5 |
| the Maw | strike of radius 300 m drawn through `S.blast` in the star's colour; `fx.wave` (reach 575); stone of size 6 | a drawing `S.blast` of radius 97.75 (the bowl) in the star's colour; the strike `fx: false, sound: false`; `audio.blast`; no wave; stone of size 4; `audio.collapse` under the drinking |
| Pyre | strike of radius 570 m drawn through `S.blast`; `fx.wave` (reach 570); `fx.column` of ash (radius 64, 1300 m) at the end; stone of size 6 | a drawing `S.blast` of radius 100; the strike `fx: false, sound: false`; `audio.blast`; no wave; no ash column (the explosion's own smoke rides the summit up); stone of size 4 |

The drawing blast is `S.blast({ at, radius, wet: false, fell: false, scorch: false, shock: false,
startle: false, sound: false, heavy: false })` with no damage: it harms nothing, and it keeps the
rule that explosions go through `S.blast`. What is hurt, flung, felled, frightened and felt is
the strike's, at its full radius, as before.

In all four the great lamp of the blow (`fx.light`, power 200 to 240, reaching 800 to 1100 m)
lasts 1.3 s where it lasted 2.2 to 2.6: a second after the blow it still coloured the whole
picture of anyone standing inside its reach, yellow for Sunder's caster 320 m off and violet for
the Maw's 275 m off. The explosion's own lamps reach 5.5 W and light the land beside the fire for
3 s.

Sixteen pictures, four spells at four moments, are taken by the spells' check
(`tools/unbound/spells.mjs`) from where it casts them: the bird 660 m off for Starfall and Pyre,
the horse 320 m off for Sunder, the wizard 275 m off for the Maw. Set beside the pictures of
the rig as it was merged:

- Starfall: at the blow, white and the land in two tones. A second on, a ball of fire with a hole
  in its top over the crater, the rim and the fires on it, a thin ring of dust on the ground,
  the mountain and the sky all round. Four seconds on and after, the crater with its rim, glowing
  walls, eight or so fires on rim and floor, a column of dark smoke rising from the floor, stone.
- Pyre: a second on, a ball of fire at the foot of the rising ground and the spell's own three
  plumes; four seconds on, the three peaks against their glow with smoke on the summit; after,
  the cone with its lava and fires on its slopes.
- Sunder: a second on, the trees and the hill in their own colours; four seconds on and after,
  a dark ball of smoke over the pit and the spell's own grey columns.
- The Maw: a second on, a ball of fire in the star's colour in the bowl, the bowl's rim and the
  hills round it; four seconds on and after, the bowl, a dark column rising out of it, stone
  falling into it and lying in it.

What does not read yet is under "What is weak or missing".

## Sound

`fx/sound.js` makes every voice from sines and noise: `blast, collapse, thunder, fire, howl,
whoosh, hit, thud, zap, charge`. They go into the game's mix through `audio.voice(make)` in
`src/audio/audio.js` (16 lines; nothing in the base game calls it). Each is placed by distance:
quieter, duller, more of it in the hall, and late by distance / 343 m/s (5 s at most).

## How it is proved

- `npm run check:unbound -- --only fx` (`tools/unbound/fx.mjs`): 35 claims, 9 of them controls.
  Without the flag the Smite key changes 8.5% of a 96 by 54 grey picture (grass and cloud);
  with it 70%. Idle: 0 passes over 240 ticks. Each of the six calls by itself: what it made and
  which sounds it asked for. The Smite by its key (4): 116 chunks, 6 bodies of air, over 1400
  motes, 4 lights, a fire, a scar; all at rest 13 s on; a minute on only the scar; with your
  back to the scar 0 passes. A blast 300 m across seen from 2 km: 10 bodies of air, 484 chunks.
  The 17 takes of sound, the five of the cataclysms among them, are each heard, under full
  scale and not flattened.
  The eye, with a frame drawn for every tick for a third of a second (1280 by 720): the eye
  the renderer was handed is turned 20.9 px from where it aimed and 0.31 m aside (the rig's own
  count: 20.8 px); the same Smite and frames under `?calm=1`: 0.1 px, 0.01 m. A blast 1.2 km off:
  0.3 px, and its knock comes 3.5 s late.
- `node tools/unbound/fx/sound.mjs --out <folder>`: each voice rendered in an
  OfflineAudioContext, through the game's own master and bare. Last run:

  | take | first heard | lasts | peak | rms, 1st s | bare peak | <60 / 60-300 / 300-2k / >2k Hz |
  | --- | --- | --- | --- | --- | --- | --- |
  | blast, 60 m | 0.185 s | 6.0 s | 0.93 | 0.309 | 2.67 | 56 / 42 / 2 / 0 % |
  | three blasts 0.3 s apart, 45 m | 0.140 s | 6.9 s | 0.95 | 0.412 | 4.03 | 62 / 37 / 1 / 0 % |
  | blast, great, 1 km | 2.927 s | 8.1 s | 0.85 | 0.315 | 1.97 | 76 / 23 / 1 / 0 % |
  | collapse | 0.251 s | 5.1 s | 0.47 | 0.112 | 0.56 | 35 / 65 / 1 / 0 % |
  | thunder, 300 m | 0.887 s | 5.5 s | 0.61 | 0.156 | 1.15 | 37 / 60 / 3 / 0 % |
  | fire | 0.075 s | 5.3 s | 0.44 | 0.083 | 0.89 | 23 / 55 / 15 / 7 % |
  | howl | 0.135 s | 5.2 s | 0.36 | 0.076 | 0.53 | 38 / 53 / 8 / 0 % |
  | whoosh | 0.050 s | 2.0 s | 0.20 | 0.037 | 0.28 | 30 / 53 / 14 / 3 % |
  | hit, heavy | 0.025 s | 2.9 s | 0.86 | 0.162 | 1.76 | 23 / 76 / 1 / 0 % |
  | hit, light | 0.025 s | 2.1 s | 0.49 | 0.065 | 0.62 | 0 / 93 / 7 / 0 % |
  | thud | 0.095 s | 1.6 s | 0.22 | 0.034 | 0.22 | 3 / 96 / 1 / 0 % |
  | zap | 0.070 s | 0.9 s | 0.23 | 0.014 | 0.30 | 0 / 3 / 51 / 46 % |

  No single take is held at its top for more than 3 samples, and three blasts at once for 7
  (a cut 60 Hz wave is held for 245; the bar is 40). Nothing asked for is silence. The blast 1 km off is first heard 2.741 s after
  the one at 60 m (940 m / 343 m/s = 2.741 s). The blast's bare peak of 2.67 means the game's
  compressor and soft top are working hard on it: it is loud by design, not flattened.
  Nobody has listened to these: they are judged in numbers only.

  The cataclysms have no sounds of their own beyond the cast. What each has of this track's
  voices, rendered together as one take from where the spells' check stands:

  | take | what is in it | first heard | lasts | peak | rms, 1st s | bare peak | held | <60 / 60-300 / 300-2k / >2k Hz |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Starfall's blow, 640 m | a whoosh as the great star comes (1.15 s), then the blast at its greatest size and the collapse (7.5 s) | 1.233 s | 12.3 s | 0.89 | 0.020 | 2.92 | 1 | 63 / 37 / 0 / 0 % |
  | Sunder's blow, 320 m | the blast, greatest size, and the collapse (5.8 s) | 0.942 s | 10.9 s | 0.95 | 0.393 | 3.17 | 1 | 77 / 22 / 1 / 0 % |
  | the Maw drinking, 275 m | the dark star's howl and a collapse under it (4.6 s each) | 0.817 s | 5.8 s | 0.42 | 0.126 | 0.77 | 5 | 49 / 50 / 1 / 0 % |
  | the Maw's burst, 275 m | the blast, greatest size, and the collapse (6.3 s) | 0.812 s | 10.9 s | 0.95 | 0.394 | 3.27 | 1 | 75 / 24 / 1 / 0 % |
  | Pyre's blow, 640 m | the blast, greatest size, and the collapse (6.3 s) | 1.874 s | 10.8 s | 0.91 | 0.365 | 2.63 | 2 | 77 / 22 / 1 / 0 % |

  The great blow is asked for by the spell at `N.radius / 40` (the voice stops at 3), because
  `S.blast`'s own call stops at a radius of 67 m; the collapse under it is the explosion's own,
  by the size that is seen. The Maw's drinking has a `collapse` of the spell's asking under the
  star's howl; Starfall's great star a `whoosh`. No spell calls `arc`, so none has thunder.
  Sunder was given no call of its own: its cracks open in the 1.4 s after the blow, inside the
  5.8 s of that collapse, which is heard from the pit and not from along the cracks (each
  reach also plays the game's thud).
  Starfall's first second is the whoosh alone, 640 m off: that is its 0.020. The fires in a great
  hole are 5 to 11 and three of them roar. Nobody has listened to these either.
- `node tools/unbound/fx/cost.mjs`: 1600 by 900, arms by turns in one page (nothing live; live
  but not drawn; drawn), each plain scene set again before every measure. The machine was
  shared and busy (load 6 to 28), so read what the track adds, not the totals. First pass, two
  runs of 3 rounds, ms a frame:

  | scene | none | hidden | drawn | drawing it | share of the frame |
  | --- | --- | --- | --- | --- | --- |
  | the Smite 60 m off, its ball of fire | 6.3, 7.6 | 6.4, 7.8 | 9.0, 9.9 | +2.6, +2.1 | 30%, 23% |
  | the same 3 s on | 6.3, 7.2 | 6.1, 7.7 | 7.9, 9.5 | +1.8, +1.8 | 20%, 24% |
  | 210 m from a blast 300 m across, in its dust | 6.3, 7.8 | 6.5, 8.1 | 9.8, 11.8 | +3.3, +3.7 | 36%, 34% |
  | that blast from 2 km in the air | 6.3, 7.7 | 5.7, 9.4 | 7.2, 9.4 | +1.5, +0.0 | 13%, 18% |
  | every call at once, 100 m off | 6.0, 7.6 | 6.0, 8.1 | 6.6, 8.3 | +0.6, +0.2 | 9%, 8% |
  | a scar and nothing else | 5.9, 7.8 | 6.0, 7.7 | 6.1, 7.5 | +0.1, -0.2 | 3%, -4% |
  | three Smites at once, 40 to 70 m off (second run only) | 7.9 | 8.0 | 12.5 | +4.5 | 37% |

  After the combined pass, five runs of 5 rounds. What the track adds to a frame (drawn less
  none), run by run, and the frame with nothing live in those runs:

  | scene | drawn less none, runs 1 to 5 | none |
  | --- | --- | --- |
  | the Smite 60 m off, its ball of fire | +2.5, +2.1, +3.3, +1.4, +1.1 | 7.9 to 11.8 |
  | the same 3 s on | +2.3, +3.9, +2.5, +2.2, +4.7 | 7.6 to 14.4 |
  | 210 m from a blast 300 m across | +2.4, +2.3, +3.4, +6.1, +8.4 | 7.6 to 11.3 |
  | that blast from 2 km in the air | +1.4, +1.0, +1.3, +0.7, -0.4 | 6.3 to 11.0 |
  | every call at once, 100 m off | +0.9, +1.2, +0.2, +0.7, +2.5 | 7.6 to 12.0 |
  | three Smites at once | +4.9, +5.3, +4.8, +12.8, +5.3 | 7.9 to 11.9 |
  | 20 scars about, the eye standing in one | +1.7, +0.4, +0.1, -1.9, +0.1 | 8.0 to 12.5 |

  The tool's bar is the worst drawn median under 16.7 ms with its control seen (1.5 ms added to
  each tick must show as 2 ms a frame or more). Runs 1 and 3: the control showed as +0.4 and
  +0.7, so by the tool's own rule they judge nothing; the tool did not yet wait for the page to
  be in play before its control, and now does and says how often the track is stepped (2.00
  times a frame, control +2.1 to +3.9 in the five takes since). Whether that was the cause was
  not proved. Run 2: control +3.5, FAIL, three Smites at once drawn at 17.2 ms where the frame
  with nothing live was 11.9. Run 4: control +3.0, FAIL, the same scene at 24.6 ms (its 95th
  47.7: something else had the machine). Run 5: control +3.0, pass, worst 16.6 ms. In the first
  pass the frame with nothing live was 6 to 8 ms and the worst drawn 12.5. So on this machine
  today the bar is passed or failed by what else is running; what the track adds has not grown:
  three Smites at once cost +4.5 then and +4.8 to +5.3 now.

  Starfall cast with its key from the wing, 661 m off (the last scene): a cast takes seconds,
  and setting it again for each arm gave differences from -10 to +14 ms, so it is cast once and
  at each moment the world is held still and the frame taken drawn and with the track's passes
  hidden by turns, 20 frames each, 10 pairs. What the passes add, ms a frame, in the five runs:

  | after the blow | the track's passes add | of the frame | its step, ms a tick |
  | --- | --- | --- | --- |
  | 0.3 s | +1.2, +1.2, +1.9, +0.6, +1.6 | 5 to 17% | 0.02 |
  | 1.1 s | +1.2, +1.6, +1.5, +3.7, +2.1 | 14 to 30% | 0.08 |
  | 3.0 s | +2.2, +2.5, +2.8, +3.4, +2.0 | 15 to 25% | 0.06 |
  | 6.0 s | +1.4, +1.8, +1.9, +2.5, +2.3 | 15 to 22% | 0.04 to 0.05 |

  640 chunks, 10 bodies of air and all 14 000 motes are live through the first three. The
  most in any run, passes and two steps: 3.9 ms (run 4, the disturbed one); 2.3 to 2.9 in the
  others. This covers the track's passes and its step only: its lamps and its bending of the
  picture are drawn by the renderer and are in both arms. The blasts of the plain scenes are set
  off with `S.fx.explosion`, so the cost of cutting a crater is not in those; Starfall's is in
  both arms. The five runs were made before the last two changes (a Smite's fire kept up out
  of its hole; the bending faded over a wider band).

  On the final source the cast scene was run three more times, now with a null of its own
  (drawn against drawn, 10 pairs; the scene is judged only if the middle half of the null stays
  within 1 ms, and no longer by the load in the ticks, which proves `bench()` and not this
  measure):

  | run | null, middle half | passes at 0.3, 1.1, 3.0, 6.0 s | most added | the tool says |
  | --- | --- | --- | --- | --- |
  | 1 | -1.51 to +1.97 | +2.0, +1.7, +3.9, +1.2 | 4.00 ms | judges nothing |
  | 2 | -0.37 to +0.16 | +1.0, +1.3, +2.3, +1.8 | 2.44 ms | pass (bar 4) |
  | 3 | -1.97 to +2.04 | +1.2, +1.2, +1.4, +0.6 | 1.53 ms | judges nothing |

  So one still run of three, and it passes; in the two disturbed runs a pair of the same arm
  differed by as much as the thing measured. Read together with the five above: the track's
  passes add 1 to 2.5 ms to a frame of Starfall seen from the wing, most at 3 s, and a run can
  show 3.9 when the machine is busy. Its step is 0.02 to 0.09 ms a tick throughout.

## The other checks, on this branch (2026-12-11)

After the combined pass, with track 1's spells merged in:

- `npm run lint`, `npm run typecheck`: pass. `npm run check`: 8 of 8. `npm run check:unbound`,
  every track: 176 of 176 (fx 35, spells 56).
- `tools/hunt-parity.mjs` against the integration base: "same" in state and frame on 12 of 13
  legs, and it exits 1 on the thirteenth, "page errors": the WebSocket refused on 127.0.0.1:8787,
  as before.
- All four were run twice more, after the Smite's fire and the edge bending were changed and
  again after the fire's hang was limited (the final source), with the same results each time:
  lint and typecheck pass, 8 of 8, 176 of 176, parity 12 of 13 with the WebSocket leg.
- `check:sandbox`, `check:rend` and `check:music` were not run again. What follows is the first
  pass, before the spells were merged.

Three of these end with a failure. None of the three pages has `?unbound`, so none fetches
any of this track (the fx check's first control counts the files: 0), and the one file changed
outside the mode is `src/audio/audio.js`, by one method nothing in the base game calls.

- `npm run lint`, `npm run typecheck`: pass. `npm run check`: 8 of 8. `npm run check:unbound`
  (whole): 120 of 120.
- `tools/hunt-parity.mjs` against the base: "same" in state and frame on 12 of 13 legs, and it
  exits 1 on the thirteenth, "page errors": the WebSocket refused on 127.0.0.1:8787.
- `npm run check:sandbox`: 72 of 73, then 73 of 73. The claim that failed once is a rate
  ("and the world runs again", 10 ticks a second).
- `npm run check:rend`: 47 of 48, three times. The one claim is a cost, "peak rockfall + shock
  cost <= +35% over plain frame median": 57%, 36%, 39%. The same check on a copy of the commit
  this branch began from (e05fe2e), on the same machine in the same half hour: 15% (pass), 57%
  and 40% (fail). That page has `?sandbox=1` and no `?unbound`, so it fetches none of this track.
- `npm run check:music`: 11 pass, 1 fails: "no page errors" sees the browser warn that a filter
  is set above 12 000 Hz (`src/audio/audio.js:114`, `util.js:218`, `score.js:79`, lines this
  branch does not touch). The Mac's sound was going to a headset at 24 000 samples a second. The
  copy of e05fe2e fails the same claim the same way.
- `src/audio/audio.js` differs from the base by one added method, `voice(make)`, that nothing
  in the base game calls.

## What is weak or missing

- A blast into water (`wet: true`) is a white dome, spray and a column of steam. It is drawn
  but it was not worked on, and no claim covers it.
- The whirlwind reads thin from far off, and the dark star is small. Both work and are in the
  pictures; neither is a spectacle yet.
- Chunks have no least size on the screen: from 2 km a blast reads by its fire and smoke, not
  its stones. Sparks, chips and spray are drawn no smaller than a dot.
- `S.terrain.height()` is only true to about 4 km from the player: stones thrown further off
  than that fall through and are gone when their time is up.
- Scars are kept per seed in storage on a live page; that they come back after a reload was
  not checked (a stepped page keeps nothing).
- The keys kept for this track (`[` and `,`) are not used.
- A close Smite (the default lands about 40 m ahead) is seen from inside its own ball of fire:
  a white frame, stone and sparks, a haze with flames in it for about a second, then the fire in
  the hole. The ball itself is only seen as a ball from further off.
- The cataclysms, from the sixteen pictures:
  - The white of the blow is not gone in 0.3 s for Starfall and the Maw: the whole picture is
    veiled at 0.3 and 0.4 s and clear outside the spell's shell at 0.5 (36, 48 and 60 ticks
    after the blow, of which 8 are the world held still). What holds it is the spell's own ball
    of light at the blow, `air.glow` (power 13 and 11, 165 and 126 m across and swelling, 0.45
    and 0.4 s of the spell's slowed time): with that one line taken out of `starfall.js` and
    `maw.js` (an experiment, put back) the picture at 0.3 s is clear, the shell a ring in the
    world and the rig's ball of fire, stone and land in their own colours. It is not the rig:
    the same moment was taken with the rig's passes hidden, with its flash never set, with no
    lamp ever lit, and again after 56 more frames of a held world, and the veil stayed in all of
    them. `air.glow` is track 1's drawing and was not touched (asked below). Pyre and Sunder at
    0.3 s are not veiled: Pyre's shell is a golden ring with land and sky plain about it;
    Sunder's blow is a warm tint behind the trees.
  - Sunder one second on, from the horse: no ball of fire, stone or smoke reads. The blow is a
    pit 58 m deep behind a wooded rise 319 m off; what is seen is the spell's own columns at
    4 s. From over it (`sunder-6-from-above`) the pit, the fire in it and the cracks are plain.
  - Sunder's cracks are not in any of its four pictures, with the rig or without: from where the
    horse stands a hill and trees hide them. The check's own `sunder-6-from-above` shows them.
    What this track adds to Sunder is a ball of dark smoke over the pit and dark stone.
  - Starfall a second on: the ring of dust is a pale line on the ground with a thin veil inside
    it, across the lower middle of the picture. The land shows through it; it is not clean.
  - The fires on a rim are flames with a round body each: from 660 m they read as fires, from
    close as a row of the same balloon. Two in a hole have smoke; the rest have none.
  - Pyre's ball of fire is at the foot of the rising ground, and the ground then rises through
    it: for the second it lasts it is half hidden by the peaks. The fires ride the slopes up and
    end standing on bare rock, and the smoke over one, lit by its own lamp, is a pale wisp.
  - A piece of stone a few metres through still lands within 130 m of the hole, and for the Maw
    that is in front of the wizard: one dark boulder near the eye in its last pictures.
  - A great blast and its fires fill all 10 bodies of air and all 14 000 motes: a second
    cataclysm cast over the first takes its smoke away at a stroke.
- Three blasts in quick succession ask for 18 bodies of air and get 10: smoke of the first is
  taken away at a stroke. Key 4 three times 1.5 s apart was looked at on a sheet of nine
  pictures: it falls in the white frame of the next blast and was not seen. It would be seen
  if a column or a fire elsewhere took the place of smoke still thick.
- Looked at and not claimed by the check: a blast at night (the flash lights the land like day),
  a fire of radius 2 at the wizard's feet, the three Smites.

## Asked of others

- Track 1, `src/unbound/services/blast.js`: the shake has its place now (thank you). Still asked:
  a radius for what is seen apart from the radius that hurts, `S.blast({ radius, seen })`, handed
  on as `fx.explosion(at, seen ?? radius)`, with the sound and the shake still by `radius` (and
  the sound's size not stopped at 1.5). The four cataclysms would then need one `S.blast` each
  and no `audio.blast` of their own.
- Track 1, the spells: the ball of light at each great blow (`air.glow` at `starfall.js` 113,
  `maw.js` 110, `sunder.js` 75, `pyre.js` 88: power 10 to 13, life 0.4 to 0.45 s) veils the
  whole picture for half a second from where Starfall and the Maw are cast; a life of about
  0.2 s, or half the power, would leave the white to the impact frame. `air.shell` for the Maw
  reaches its nearest caster (276 m against 275 m), so its ring passes through the eye.
  Sunder's check stands where the cracks cannot be seen. `docs/unbound/spells.md` still says the spells have no sounds of their own and does
  not know of the calls changed here (the list is under "The four cataclysms" above): each
  great blow now makes a drawing-only `S.blast` at its seen size, a strike with `fx: false,
  sound: false` and its own `audio.blast`; Starfall a `whoosh`, the Maw a `collapse`; the
  great lamps last 1.3 s; the spells' own `fx.wave`, Starfall's and Sunder's `fx.column` and
  Starfall's `fx.fire` are gone, as is Pyre's last `fx.column`.
- The lead, `src/main.js` `addFlash`: the flash fades at 0.9 a second whatever it was for. A
  blast wants a flash that is gone in a fifth of a second; with a rate to give it, the flash
  could be brighter without hiding the ball of fire. The rig keeps its flashes small meanwhile.
- Track 5, the renderer: overlays are drawn after the picture is steadied, so bolts and sparks
  have hard edges and no bloom of their own. A place for bright things before the bloom would
  let them glow.
