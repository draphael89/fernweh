# Targets, written before any result

House format: claim, bar, judge, control that must fail. Tuned on worlds 1 to 3, 7, 11 and 42. The model is judged
once on worlds **401 to 405** and the grey boxes once on **411 to 415** (no round has used either); staged pieces on
seed 42 are for playing, not for judging. Sessions are 20 minutes from waking at 17.9 hours unless a row says so.

**One result came before this file.** To check a claim both attackers made, I ran their test of "a body calls a second
mouth" on today's game: a deer's body at random land sites at 19.6 h, the director off. Attacker 2 had set the bar
beforehand (a wolf or bear within 60 s at 70% of sites). It missed on all three tuning worlds: 20, 20 and 50% (worlds
42, 7, 11; ten sites each; a raven came to 50, 80 and 50%). The two durations I ran used different sites, the light was
not logged, and ten sites is too few, so the row below uses 30 and logs the light. Nothing else was run first.

**A message from the owner arrived after the attacks** (3 December): "We might consider the form of a human who can
shift into different animals (bird, horse as default, but also human form)." It is taken up below as the body of box
A, with the same rule played on two bodies as a variant row (T5). No attacker has seen it. The directions and attacks
stay as they were.

## What is being modelled

- **R1, skins.** You can wear what you have eaten. Wearing a skin makes you that row of the food web: what eats it hunts
  you, what fears it flees you. Throwing the skin off and taking wing is instant and always possible, and leaves the
  skin behind. What takes you keeps the skin until you take it back. Skins nothing eats draw the Follower, which walks
  your own recorded path some seconds behind you. Variants: R1h with a person as the plain body, R1 without.
- **R2, the table.** Two bodies, bird and horse. A body calls, and the bigger it is the farther it calls; you eat it on
  the ground; the meal is yours only once it has settled; each kind gives one lasting thing.

Which two are built is decided by these rows, not by the attackers' rankings, which were both conditional on the test
above.

## The bots

They see what a person could (within 130 m by day, 60 m at night, plus sounds and tells), and act after a delay.
**Careless**: 2.5 s, misses one tell in three, stays to finish. **Cautious**: 1.0 s, leaves on the first tell.
**Skilled**: 0.4 s, reads the opening, turns on what hunts it. **Greedy**: 0.8 s, always the biggest prey, never
leaves meat. **Never kills**: flies, lands, stands, walks. Then the attackers' exploits, played straight: **hover**
(never under 28 m but to strike), **hare** (hares only), **raven** (a raven last, always), **wader** (stands knee-deep
whenever anything comes), **hopper** (a new 640 m cell after each kill), **flier** (takes wing at the first tell).

## Model rows (worlds 401 to 405)

| # | Claim | Bar | Control that must fail |
|---|---|---|---|
| T1 | The first hunt comes early, unforced | First thing taken: median at most 4 min, every world at most 8, cautious and skilled | Every animal hidden from the bot: nothing taken in 8 min |
| T2 | The first real threat comes early, unforced | Something other than the eye goes for the player within 8 min of waking in 8 of 10 sessions (cautious, skilled), and nothing is spawned to do it | The same bots with the rule off: at most 3 of 10 |
| T3 | What you did is why you are found | After a skin is put on or a meal begun, something comes for the player within 180 s: at least 60% of meals over five worlds, at least 40% in the worst | The rule's lever off (R1 the row in the web, R2 the reach): under 30% |
| T4 | Tension rises and falls | Skilled: calm 35 to 65%, hunting 15 to 40, hunted 5 to 20, dreading 5 to 20; at least 3 hunted spells a session with a minute between; no calm over 6 min after the first meal | Rule off: hunted under 5% |
| T5 | Skill pays, and the person earns a place | Skilled standing at least 1.5 times careless in 4 of 5 worlds, and caught at most half as often; R1h no worse than R1 on T2 to T4, and hunted spells on the ground longer by half | Skilled with a 2.5 s delay is no better than careless by that bar |
| T6 | No one prey or tactic wins | Each exploit bot stands at most 60% of skilled in 4 of 5 worlds | Skilled against itself with other dice: must not pass as "beaten" |
| T7 | No threat is shed free, none is inescapable | While wearing or eating: in 20 staged meetings with each of wolves, bear, eagle, Follower (R1) or wolves, bear, eagle, Gleaner (R2), the cheapest exit costs nothing in at most 20%, and the skilled answer gets away in at least 80% | Standing still: caught in at least 80% |
| T8 | Each foe falls early to skill and takes the careless late | With only the starting bodies, skilled takes each of wolf, bear, eagle, Follower in at least 40% of 20 staged meetings; careless, wearing three kinds, loses to each in at least 40% | A bot that does not look: at most 10% and at least 80% |
| T9 | The web survives a hunting player | Closed arenas 401 to 405, 20 min, greedy bot hunting: no kind lost, every kind at least a quarter of its start, grazers at least 40% (the break I chose: thin, never empty) | The same bot killing six times as fast: at least one kind lost in 3 of 5 |
| T10 | Growth changes what is done next | For every skin or kind: at least three of these differ from the plain bodies: who hunts you, who flees you, how you move on the ground, a verb. Measured by putting it on among the animals, not read off a table | A skin with its row switched off changes none |
| T11 | A body calls a second mouth (R2) | 30 sites a world: a wolf, a bear or the Gleaner within 60 s at 70% of 3.6-meal bodies | Today's reach: under 50% (the miss above) |

"Standing" is what is held at the end: the sum over kinds held of 1 (hare, fish, flamingo, raven), 2 (deer, wolf,
eagle), 3 (bear, aurochs) or 4 (the Follower).

## Grey box rows (worlds 411 to 415, and the game itself)

| # | Claim | Bar | Judge | Control that must fail |
|---|---|---|---|---|
| G1 | A whole loop on seed 42 | Find, strike, eat, be found, flee or fight, change once, meet one thing that cannot be beaten: all seven, by a bot using only keys, in one unbroken session | `tools/hunt-loop.mjs` in the real game | `?hunt` off: none of the last six |
| G2 | The strike answers the hand | Response on screen within 2 frames at 60 Hz; hitstop 50 to 120 ms; sound on the same tick; speed falls by a quarter or more; the struck animal leaves its feet | `tools/hunt-feel.mjs` | The key pressed with nothing in reach: no hitstop, no sound of a hit |
| G3 | Every verb from every hand | Strike, eat, wear, throw off, the look-back, by keyboard, mouse and pad, each with the same effect | The same tool, synthetic events | An unbound key and button: no effect |
| G4 | Calm holds | With `calm=1`: no camera kick, no flash over 0.1, and the hit still lands (sound, stop, recoil) | The same tool | Calm off: a kick over the bar |
| G5 | Deaths are legible | Two fresh reviewers, unlabelled, last seconds only: name what took the player, one warning, and one thing to do differently, in 8 of 10 | Reviewers on frames | The same last seconds with the tells stripped: 4 of 10 or fewer |
| G6 | Frames | On and off by turns in one session, worst scenes: median at most 1.0 ms more, 95th at most 2.0 | `tools/hunt-cost.mjs` | A deliberate 3 ms load is seen as at least 2 |
| G7 | It is today's game without `?hunt` | 12 of 12 scripted legs the same state and the same pixels as bc1c66b | `tools/hunt-parity.mjs` | `?hunt=a` differs |
| G8 | Nothing that passed fails | check, gait, speed, wind, flow, smooth, sights, journey, life, stories, explore as at bc1c66b | The judges | carving fails its two controls, as it did |
| G9 | Warnings are long enough | For each hunter, the first tell to the first possible catch: at least 2.5 s standing, 4 s at the gallop, 3 s at the cruise, and 2 s at the sprint | Logged in 20 staged meetings each | The tells switched off |
| G10 | What the bot found holds in the box | T2 and T3 again, in the real game, worlds 411 to 415 | `tools/hunt-loop.mjs` | Rule off |

## Left for people

Fear, wonder, whether a kill feels good, whether the change feels like one, whether the person was missed, whether a
stranger tells the three stories and wants back in. The protocol is `playtest.md` here. Bots and fresh reviewers
cannot answer any of it, and these rows stay open whatever the numbers say.

## Added 3 December, after tuning and before any held-out run

Every bar and control above is unchanged. Tuning on worlds 1 to 3, 7, 11 and 42 changed what R1 and R1h are. These
were not in the text above, and the held-out run judges them as listed:

- **Raw skins.** A newly eaten skin is not yet yours. It becomes yours once what eats it has come and failed (hunted
  for over 1.5 s, then quiet for over 5 s) or after 110 s with nobody. A raw skin cannot be folded away; throwing it
  off loses it.
- **Water washes.** Three seconds knee-deep loses a raw skin.
- **A hare skin hides** when its wearer crouches still for 0.8 s with no wolf or bear within 14 m.
- **Hare and deer jink** on Q and E: 2.5 m sideways, 1.3 s apart, and a strike that lands during it misses.
- **The strike goes by arrival speed**, not by height fallen: hare, fish, flamingo, raven 45 m/s, eagle 55, deer and
  wolf 74, bear 110, aurochs 122, the Follower 80. Wearing an eagle lowers each by 15%, a weak or young animal by 18%,
  a spent one by 10%. Too slow glances and leaves it hurt.
- **The Follower can be taken**: from above at 80 m/s, or on the ground in a wolf, bear or aurochs skin.
- **Eaters called by a kill or a worn skin** lope there; wolves hunt a wearer within 230 m, a bear charges within
  90 m. A pack breaks off for 12 s when one of its own is taken.

R2 is as first written (0.12 meals a second; settles after 45 s unhunted; reach 160 m plus 130 m a meal; the Gleaner
after 38 s on your own kill over 1.6 meals, from 240 m upwind at 8 m/s). It had **far less tuning than R1h**: one early
pass, and none with the current bots. Read the comparison with that in mind.

**How the run counts**, fixed in code before it:

- Samples every 0.25 s. *Hunted*: a wolf, bear, eagle or serpent is after the player, the Follower is under 25 s
  behind, the Gleaner within 60 m, or the eye is open on them. Reported split by source, because the eye is today's
  game. *Dreading*: anything unexplained is about without that. *Hunting*: a dive, a fetch, a meal, or a skin with prey
  chosen. *Calm*: the rest.
- T5's ground spells: runs of hunted samples while on foot or hoof, gaps of 2 s or less joined; mean length.

**How the staged rows are set up** (also fixed before the run; code in `tools/hunt-model/rows.js`):

- T7. Animals cleared, director still, a patch of dry open land. The player is wearing a raw skin the hunter eats, or
  kneeling at a deer (R2: on the horse at its own deer, or flying with an unsettled meal), when wolves (4, 45 to 120 m),
  a bear (charging), an eagle (stooping from 120 to 200 m, the player on the wing), the Follower (25 s behind) or the
  Gleaner comes. 90 s (Follower 180). Exits tried one at a time: throw it off, run straight away, stand in knee-deep
  water where there is any. **Free** means got away and nothing lost: the skin still held, or the meal still there with
  no hunter within 40 m of it. "Careless" here wears one skin; holding two more changes nothing in an encounter.
- T8. Plain bodies, on the wing, the hunter 300 to 450 m off. 90 s (Follower 150). A bot that does not look takes
  nothing it cannot see; for "loses", it is the one that stands still.
- T9. The closed disc and fixed cast that `tools/lab.html` already judges the web in; counts every 10 s.
- T10. Each skin put on among spawned animals, against the plain person and the plain bird, on worlds 401 to 405.
- T11. 30 random land sites a world at 19.6 h (night by then; the light is logged), director still. R2 only.
- T10 for R2 is **not run**: its gifts were never modelled.

**Faults fixed in the player model before the run**, all found by dry runs on world 42: the Follower fight only swung
while still 60 m above, so no bot could take it; a person or worn animal steered from the horse's stale position; the
blind bot still saw the Follower. Results also swing with small changes: one world's skilled standing went from 6 to 1
after a change to one swing, so read single worlds as noise.
