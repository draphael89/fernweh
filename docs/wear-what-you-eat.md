# Wear what you eat

**The spine, in one sentence: wear what you eat, and the world hunts you as it.**

This is the plan for the survival game inside Fernweh. Nothing here is built for real, merged or deployed. One grey
box can be played now behind `?hunt` (this plan, box A); it is also the second button
on the title screen (milestone 1, sections 13 and 16). The runner-up, box B (`?hunt=b`), was removed when the duel landed (`docs/wizards.md`); what this page says of it is a record. The numbers say what bots did, not whether the game is frightening or lovely; five strangers have to say that (`docs/hunter/playtest.md`). The working is
in `docs/hunter/`: facts, strip-down, seven directions saved as they came, two attacks, targets written first, results.

Several rows miss. The three that matter most: **running straight away from a pack costs nothing** (19 of 20 staged
meetings), **most single tactics still work** (only hare farming is held down), and **the person you asked about earns
no place in the numbers**.

## First, corrections to the nine facts

Checked on 3 December at bc1c66b by running the game and reading the code (`hunter/00-facts.md` has all of it).

| # | Claim | What I found |
|---|---|---|
| 1 | Nothing hurts | True. You wake 2.9 to 4.6 km away, the clock jumps 1.5 to 3.5 h, nothing hunts you for 150 s. The world does lose something (see 10) |
| 2 | Flight escapes every hunter | True. F gives 14 m in 0.75 s; sprint 107 (126 with a full tailwind) for about 9 s; gallop 18.5; wolf 14.8, bear 11.8, eagle 48. By day only a bear within 24 m seeks the horse |
| 3 | The land barely notices me | Worse: my bot, 48 minutes on hooves, met 0 hunts, 0 tramplings, 2 takes by the eye. And the land is full only in places: world 42's waking bay has no land animal within 1.2 km |
| 4 | The machinery is there | As described |
| 5 | Sim 15 Hz, player 120 Hz, `near()` ignores height | True and worse: a stampede "caught" a bird 689 m above it |
| 6 | Water is played from above | True. Water animals leave no meat |
| 7 | Two hero bodies | True. Animals are three code-lofted plans |
| 8 | Frame budget missed in places | As quoted; not re-measured |
| 9 | The eye, walker and thing below have rules | True. A gliding bird is taken 9.75 s after it starts watching; a horse standing still is never taken |

Two more. **10:** being carried off empties the land behind you (cells are restocked as deep sea, halving land animals
each visit). A bug in today's game, not relied on here. **11:** animals can hardly be seen: made out in 4 of 24
frames; from 20 m up a hare at 70 m cannot be found. **Every design that relies on reading animals by eye starts in
debt**, and the grey boxes lean on sound and short lines.

**Frames looked at** (`hunter/frames/`): 24 from bird and horse at noon, dusk and night on world 42 (wake, valley at
250 and 40 m, water skim, horse in the valley, among a herd, among wolves, on the shore); a bird's view of a hare at 20,
60 and 150 m; wolves at night; a bear at noon; the eye from bird and horse; the walker; the thing below; the serpent.
Later, from the grey boxes: every worn body, the strike, the kill, eating, changing, the look back, the eye, and ten
ways of being taken.

## 1. The rule, and what it explains

You eat what you kill, and eating a kind lets you wear it. Worn, you are that animal to the world: its hunters hunt
you, its prey flee you, you move as it moves.

Everything below is either something this rule explains or something it needs:

- **Why am I hunted?** Because of what I put on. A hare skin brings wolves, a bear and eagles. A wolf skin brings none
  of them, and the herds run from you.
- **Why not always wear the biggest?** Nothing eats a wolf or a bear, so something else comes: **the Follower**, which
  walks where you walked.
- **Why is eating dangerous?** A new skin is **raw**: it is not yours until what eats it has come and failed.
- **How do I escape?** Throw the skin off and take wing. It always works and always costs the skin.
- **Why go back?** What takes you keeps your skin. Kill that animal and it comes back.

## 2. The loops

| Every | You decide | You should feel | It is empty if |
|---|---|---|---|
| 5 seconds | Strike now or pull out; jink; hold the meal or throw it off | The stomach drop of committing, then the same with the sign reversed | A miss costs nothing; one input is always right |
| 2 minutes | What to take; where to kneel; whether to wear it here | Appetite with one ear open | The nearest prey is the best prey |
| 20 minutes | What to be at dusk; whether to be something nothing eats | Dread with a view; being somebody the animals treat differently than an hour ago | Every change is kept; change is a number |
| 2 hours | Which skins to keep; what has your old skin; which valley you thinned; the Follower; the eye | Ache, guilt, awe, and still being small | Nothing is bigger than you; everything has been eaten once |

## 3. Controls

| Verb | Keys | Mouse | Pad | In the box |
|---|---|---|---|---|
| Strike | G | middle; left on foot | X | all |
| Eat | hold G beside a body | hold left | hold X | all |
| Wear the next skin | Z | wheel | d-pad right | all |
| Go plain (person) | X | side button (button 3), on foot | d-pad left | A |
| Throw off and take wing | F | two right clicks within 350 ms, on foot | B | all |
| Look back | hold Y | hold right 150 ms or more, on foot | hold d-pad down | all |
| Jink (hare, deer) | Q, E | | LB, RB | A; B once the deer is yours |
| Hide (hare) | hold C, still | | R3 | A; B once the hare is yours |

Today's controls are unchanged: F still changes bird and horse, Q and E still roll. The mouse gaps were a missed row
(G3) and are filled in milestone 1. The three new mouse verbs work on foot only; in flight the right button is still the
dive. The left button is the mouth on foot only. One table in `src/core/input.js` maps keys, mouse and pad to six verbs
(`cmd.hunt = { bite, mouth, wear, plain, back, shed }`, handed over once the mode turns them on), so the layer has no
listeners of its own and a script can use any of them (`input.script.tap('bite')`). `tools/hunt-feel.mjs` tries each of
the six from keyboard, mouse and pad.

## 4. Bodies

| Body | Moves | Can | Cannot |
|---|---|---|---|
| Bird (today's) | cruise 43, sprint past 90 | strike from above by arrival speed; escape | eat |
| Horse (today's) | gallop 18.5 | carry you far | strike or eat (a horse head down over meat reads as comic) |
| **Person** (your suggestion) | walk 3.1, run 7.6, 40 s of breath | kneel and eat; wear | outrun anything |
| Worn hare | 14.5 | jink; lie still and be unseen | strike |
| Worn deer | 16.5 | jink | strike |
| Worn wolf | 15.5 | take hare, deer, flamingo, raven on foot | |
| Worn bear | 12.6 | take wolf too | outrun wolves for long |
| Worn aurochs | 13 | gore anything up to a bear while running | turn quickly |

The camera comes in close for a small body: a worn hare was lost in the grass until it did.

**On your suggestion of a human who shifts.** I built it (box A) and ran the same rule with and without the person.
With the person, hunts on the ground are **not** longer (17 s on average against 20 s) and the player is found a little
less often for what they did (70% against 79%); it is also caught more. So the numbers give it no job. I still pick it
as the plain ground body, for a reason numbers cannot test: a person kneeling over a kill and pulling on its skin says
the rule without a word, and a horse doing it does not. Milestone 2 ends with that question put to strangers, and the
person goes if it fails.

## 5. The climb

A web, not a ladder. Arrival speed is what lets a bird's strike kill; too slow glances and leaves the animal hurt.

| Kind | Strike needs | Eating | Wearing it gives | Who then hunts you | Who flees you | Standing |
|---|---|---|---|---|---|---|
| Fish | 45 m/s | swallowed in the strike | breath refilled; set at once | eagle, bear | | 1 |
| Hare | 45 | 3 s | jink, hide, 14.5 m/s | wolf, bear, eagle | | 1 |
| Flamingo | 45 | 3 s | little (differs in 1 of 4 ways) | eagle | | 1 |
| Raven | 45 | 2 s | **nothing: cut it** | **the Follower** | | 1 |
| Eagle | 55 | 3 s | strikes need 15% less speed | **the Follower** | hare | 2 |
| Deer | 74 | 5 s | jink, 16.5 m/s | wolf, bear | | 2 |
| Wolf | 74 | 5 s | hunt on foot | **the Follower** | hare, deer, aurochs | 2 |
| Bear | 110 | 8 s | hunt wolves on foot | **the Follower** | hare, deer, aurochs | 3 |
| Aurochs | 122 | 9 s | gore | wolf | | 3 |
| The Follower | 80, from above; or on foot as wolf, bear, aurochs | | (proposed: the eye comes for it) | the eye | everything | 4 |

Bear needs a long dive with the wind; aurochs needs flow or a spout. The wonders become the way up to the great prey.
A hare stays useful for ever: it is the skin that hides. A fish is breath.

Four of nine kinds do not change what you do next (eagle, raven, flamingo, fish), so the row that asks for it misses.
Raven goes. Eagle needs a verb (proposed: the far eye, moving things stand out at 320 m). Flamingo becomes food only.

**At each stage: two ways to win, a way to lose while strong, a reason to go back.**

| Stage | Win by | Or by | Lose while strong | Go back for |
|---|---|---|---|---|
| Fish, hare | lying still until they give up | outrunning on the wing and taking another | the eagle takes the hare you had | that eagle has your skin |
| Deer, wolf | outlasting the pack | turning on one: the pack breaks for 12 s | a second pack arrives while you kneel | the wolf that has your skin |
| Bear, aurochs | a long dive from a spout | wearing aurochs and meeting it on foot | the Follower arrives while you rest | the great prey you glanced, still hurt |
| The Follower | turning on it from above | rain | standing still too long | the eye |

## 6. Monsters and every foe

| Foe | How you find it | How it finds you | How it hunts | Its tell | Its opening | What eating it does | What notices after |
|---|---|---|---|---|---|---|---|
| Wolves | howls after dark; ravens over their kill | sight 150 m, ears 120, nose 260 downwind | a pack, 14.8 m/s, the front swapping; a wearer from up to 230 m | **a howl as it turns on you** (added) | kill one: the pack breaks 12 s; no water below the knee | you hunt on foot | the Follower |
| Bear | it follows ravens to meat; dark mark from the air | nose 320 m, sight 85 | charges within 90 m, 11.8 m/s, tires in 11 s | rears and roars 1.6 s | outlast its breath | you can take wolves | the Follower |
| Eagle | soaring high; its cry | sight 320 m | stoops on a bird slower than 62 m/s | a cry | roll, or pass 78 m/s | the speed you need drops | the Follower |
| Serpent | fish in a ring over deep water | hearing 320 m, deep water | rises under a bird below 9 m | fish ring; dark water 2 s | climb above 9 m; shallows | not eaten | |
| Aurochs herd | reads from the air; its dust | stampede | runs over you | thunder | be 6 m up | gore | wolves |
| **The Follower** (new) | you do not; its call finds you | your own trail | walks your last minute, closing while you stand still | a line, a shape, its call | turn on it; rain | its skin | the eye |
| The eye | it finds you | as today | as today | hush, heads turning, opening | stand still on the ground; rain | cannot be taken | |
| Thing below, walker | seen far off, rarely | | they do not hunt | | | only understood | |

**What draws it:** 22 s of wearing something nothing eats (wolf, bear, eagle, raven). **What makes a monster more than
a bigger wolf:** it uses no sense an animal has. It knows only where you were, a minute ago. Keep moving and it gains
slowly (one second in seven); stop to admire something and it gains two a second; double back and you meet it. That makes its rule learnable by walking. The real one is a single body, drawn from
the wolf plan, dark, with no shadow. In the box it is a column of motes and a voice; making its body is the game's
hardest art job.

Predators have lives: wolves rest after a failed hunt and tire; a bear breaks off beyond 140 m or when winded; a pack
that loses one flees. The director brings things near and never writes the outcome. **The box breaks one rule you
set:** a pack that a kill or a skin has turned your way takes after a wearer within 230 m, and a bear within 90, without
having sensed them. The real build must go through the sim's own senses, so that stillness, wind and cover count.

## 7. Dread, and its rules

Horror arrives in order. Each step is a rule a player can learn.

1. **The animals change.** Herds face one way (the existing `gaze`); a pack's front stops.
2. **Sound.** The howl as a pack turns; the Follower's call, nearer each time.
3. **Absence.** Birds stop; the Quiet (below) has no animals at all.
4. **A shape, far off.** The Follower on the skyline where you were an hour ago.
5. The whole of it late or never. The eye is already shown whole in today's game; the Follower should never be seen
   closer than the moment it takes you.

The five rules, all learnable without text: what eats what you wear will come; water to the knee washes a raw skin
off; what took you has your skin; the Follower walks where you walked, faster when you are still, and rain ends it; the
eye cannot see a still body on the ground.

**Pockets: the Quiet** (not built; milestone 4). A seeded place with no animals and no birdsong, found by its edge:
the flocks bend round it. Inside, meat lies uneaten because nothing dares. What is worth going in for is a skin that
cannot be got elsewhere, and the Follower is born there.

**Dread against power.** Killed: whatever leaves meat, up to aurochs with the wind behind you, and the Follower.
Survived: the serpent, a pack on your raw skin. Understood only: the eye, the walker, the thing below. The line moves
as you wear stronger things; the top three never move and have nothing to hit.

**Killing against wonder.** Nothing counts or floats up. A deer is a body that calls ravens, bears and wolves, and a
line in the journal ("Because of you"). A strong player still stops because watching is how you learn a tell before you
need it. That is a hope, not a result: no row tests it, and it is the first thing to ask strangers.

**The web.** A player's hunting thins; it does not empty. In closed arenas a greedy bot lost no kind in 20 minutes; in
one world hares and aurochs fell below a quarter (the row misses there). Killing six times as fast loses a kind in 4 of
5. The break I choose: thin, never empty, and hungry wolves come looking at dusk. If you stop, it heals as today.

## 8. Stakes

| | What you lose |
|---|---|
| Gentlest that still races the heart | the raw skin |
| Harshest I would defend | every set skin, and you wake elsewhere |
| **Pick** | **the skin you are wearing**, which what took you keeps |

As the box plays it: wearing, a catch tears the skin off and you stay where you are, a person again. Caught plain as
the bird or the horse, you lose that shape for 40 s and are on foot. Caught as the person, you wake 2.9 to 4.6 km off,
as today. The eye takes the worn skin and you.

This narrows "nothing is lost" (your 2 December choice): a skin you chose to put on can be taken, and you can get it
back by killing what took it (decision 3, section 20).

**Warnings, in seconds and then metres.** Metres assume you are moving toward the hunter, the worst case.

| Hunter (speed) | Standing, 2.5 s | Gallop, 4 s | Cruise, 3 s | Sprint, 2 s | What the box gives |
|---|---|---|---|---|---|
| Wolf (14.8) | 37 m | 133 m | | | howl as the hunt starts, up to 230 m: short at the gallop in 5 to 7 of 20 |
| Bear (11.8) | 30 m | 121 m | | | rears from 90 m or nearer: **short in 18 of 20** |
| Eagle (48) | | | 273 m | 276 m | cries at the stoop; almost never catches one |
| Follower | any | any | | | a minute of warning |
| Eye | 9.75 s glide, 6 s gallop, never when still | | | | as today |

The fix follows from the table: a bear stands up and roars at 120 m, not 90; a pack howls at 140 m at least.

**Every death legible.** What took you, what warned you, what to do differently. After waking, one line: "Wolves had
you. You smelled of deer." The results of the reviewers' test are in section 15.

## 9. Teaching, without words

- **Safety.** The first strike is on a fish or a hare. Nothing comes for a fish.
- **Test.** Wear the hare. Within seconds something that eats hares turns toward you, and you hear it first.
- **Twist.** Wear the wolf. The herds run from you, nothing hunts you, and then something is walking where you walked.

## 10. The economy

```mermaid
flowchart LR
  births([births, the director]) --> prey[(living animals)]
  wind([wind, thermals, spouts]) --> speed[height and speed]
  breath([breath]) --> speed
  speed -->|strike| body[(bodies)]
  prey -->|strike| body
  body -->|kneel, seconds still| raw[raw skin]
  raw -->|outlast hunters, or 110 s alone| set[set skins]
  set -->|wear| verbs[new moves and takes]
  set -->|wear| hunters[its hunters]
  verbs --> prey
  hunters -->|catch| taken[skin held by the taker]
  taken -->|kill that animal| set
  set -->|wear what nothing eats, 22 s| follower[the Follower]
  follower -->|take it| set
  raw -->|knee water, throw off, leave| gone((lost))
  set -->|throw off| gone
  body -->|200 s, ravens, bears| gone
  body -->|calls| hunters
  prey -->|too few| hungry[hungry wolves] --> hunters
```

| Loop that snowballs | What holds it |
|---|---|
| A wolf or bear skin takes prey easily, so more skins | the Follower, drawn by wearing what nothing eats; raw skins must still survive |
| More skins, more ways out | a worn skin is torn on a catch; thrown off, it is gone |
| Meat calls eaters, eaters leave more meat | throwing off ends the hunt; bodies rot in 200 s |
| Flow gives speed gives greater prey | breath; speed thresholds |
| Overhunting makes wolves hungry, who thin more | births rise as numbers fall |

One loop is not held: **hover high, dive, repeat** stands nearly as well as skilled play (T6). Milestone 3 holds it
with eagles that can actually catch (today's almost never do: 1 meeting in 10 with a gliding bird, none with one flying
at it) and that stoop on a slow bird.

## 11. The first twenty minutes

| Time | What happens | Authored |
|---|---|---|
| 0 to 2 min | Today's game. The bay has no land animals within 1.2 km | **The calm is today's Fernweh, untouched** |
| first minute at the shore | A fish or a hare | the safety |
| 1 to 5 min | A raw hare; its hunters come; set or lost | first hunt |
| 5 to 7 min | The eye (today's timing) | relief after: birds again |
| 7 to 12 min | Deer, then a first wolf; dusk | two spells of being hunted |
| 12 to 20 min | Night; a wolf or bear worn; the Follower | the long dread |

What the bots measured (skilled, five worlds, 20 minutes): calm 36% of the time, hunting 32%, hunted 12%, something
unexplained about 20%; longest calm 87 to 209 s; two to five hunted spells a session (the row asks three in every
session and misses in two).

## 12. The twelve questions

1. **Escape.** Flight is free; what you are wearing is not. On the ground the chase is whether your skin's legs beat
   theirs; today they often do (the miss). In the air, a slow bird is eagle's meat (not yet true: see section 10). At
   the water, a raw skin washes off, so water is a way out that costs.
2. **Stakes.** Section 8.
3. **Growth.** Section 5. Verbs and bodies, never a number; the best prey is the one whose skin you want now.
4. **Dread against power.** Section 7.
5. **Killing against wonder.** Section 7.
6. **The web.** Section 7.
7. **Feel.** A strike answers on the same tick: hitstop 65 to 115 ms by weight, the kill's sound, speed 70 to 32 m/s,
   the body lifted 0.9 m, a burst in its colour (larger from the air), a flash that calm halves. A glance sounds dull
   and leaves the animal hurt and spent. On the ground the worn skin strikes. Water is untouched in this plan: water animals leave no
   meat, so a strike in the surf is a fish swallowed on the wing.
8. **Body.** Section 4. Change is of shape, never size. You can land anywhere the horse can; who fears you is what you
   wear.
9. **Reading it.** No bars. Wounds should be gaits (a glanced animal tires; it does not yet visibly limp). Threats are heard first. Dust behind
   anything running makes a herd a smear and a hare a stitch. Animals are hard to see (fact 11) and this plan does not
   fix that; it is the largest risk to "legible".
10. **Pockets.** Section 7.
11. **Monsters.** Section 6.
12. **Plenty.** No new crowds: the eaters are the ones already there, turned toward you. One new body (the Follower).

## 13. What changes, in which file

| File | Change |
|---|---|
| `src/main.js` | the gate, `startHunt()`: `?hunt` calls it at boot and the title's Hunt button after boot (decision 1, section 20; done, milestone 1); one hook each for input, update, prompt, picture (done, 18 lines) |
| `src/ui/ui.js` | the title's second, quieter button, `Hunt` (`ui.onHunt`), under Take wing (done, milestone 1) |
| `src/hunt/*` (new) | the layer. The rules are in `src/hunt/rules/`; the bots in `tools/hunt-model/` import them back and nothing in `src/` imports from `tools/` (done, milestone 1) |
| `src/sim/wanderer.js` | gaits for worn skins (done) |
| `src/sim/traveller.js` | the person as a third form with its own picture; a proper hook where the box wraps `seize`, `body`, `update` |
| `src/life/sim.js` | the player as a row of the web (a hook in place of the wrapper); hunters that must sense a wearer; a howl when a pack turns; the bear's rear at 120 m; eagles that can catch; `near()` with height (the stampede bug) |
| `src/life/species.js` | what each worn kind is to others |
| `src/mystery/` | the Follower as a recorded-path visitor; the eye taking the skin |
| `src/render/creatures.js` | the worn body as the player's mesh; the Follower |
| `src/core/input.js` | the verbs of section 3, in place of the box's own listeners (done, milestone 1) |
| `src/audio/` | the strike, the mouthful, the howl, the Follower's voice |
| `tools/` | the judges in section 15 |
| `docs/living-world.md` | the new rows of the web |

Without the gate nothing above runs. Today's game is held to it by `tools/hunt-parity.mjs`.

## 14. Performance

The grey box costs **at most +0.55 ms a frame on the main thread** (95th percentile +0.50) at 2429 by 1366, measured
on and off by turns; a 3 ms test load is seen as 3.1 ms. The extra figure's drawing on the graphics card is **not** in
that number: the whole frame, wait included, sits near 16.7 ms here and swallowed the test load, so it could not judge.
The real build's budget: at most 1.0 ms median for the layer, one Follower, no new crowds, no new passes. The frame
budget is already missed in places (fact 8); this adds to it.

## 15. Targets and results

Targets, written before any result: `hunter/02-targets.md`. Results: `hunter/03-results.md`. The model was judged once
on worlds 401 to 405 (569 runs); the grey boxes on 411 to 415.

| | Met | Missed | Not run or void |
|---|---|---|---|
| Model, this plan (R1h) | early hunt, early threat, found for what you did (pooled), skill pays | tension spells, no one tactic, free escape, foes fall and take, web (1 of 5 worlds), growth (4 of 9 kinds), the person's place | wading untested; eagle's control void |
| Grey box A | the loop, the strike, calm, frames, today's game unchanged, a threat unforced in 4 of 5 worlds | the mouse (met since, in milestone 1); one world with no hunt after four meals; warnings at the gallop | warnings' control not built |
| Grey box B | the loop, the strike, calm, frames, a threat unforced in 4 of 5 worlds | the mouse (met since, in milestone 1); hunted after a meal 36% of the time (60 asked); warnings at the gallop | the same |

**Deaths read by strangers (G5): missed, 7 of 10 against 8.** Two fresh reviewers saw only the last six seconds of ten
ways of being taken; stripped of tells they named none of them. What they read, they read from the sound and the one
line of text: the hunter was on screen in the last frame or never. The Follower and the Gleaner, which have no body in
the box, were never named. So the real build needs a camera that lets you find what is coming (milestone 2) and a body
for the Follower (milestone 3). Both reviewers called box A clearer than box B because its change of body shows
(`hunter/judges/`).

11 of 12 judges pass; carving fails only its own two controls, as it does at bc1c66b

**Left open for people** (`hunter/playtest.md`): fear, wonder, whether a kill feels good, whether the change feels like
one, whether the person is missed, whether a stranger tells the three stories and wants back in.

## 16. The grey boxes

Box A runs from this branch. Box B has been removed, and what follows about it is a record:

```bash
npm run play
```

- **A:** <http://127.0.0.1:4377/?hunt=a&seed=42&at=3500,150,1500,2>. `?hunt` alone is A as well.
- **B:** removed. It was `?hunt=b`, which now opens A as any `?hunt` does.
- **A from the title:** <http://127.0.0.1:4377/> with no parameter: the second, quieter button under Take wing is
  **Hunt**. It loads the layer, turns the verbs on and begins; Take wing is today's game and touches none of it.
  `?hunt` and the button are two doors to one function in `src/main.js`.

The place is the shore 1.9 km east of waking: hares, deer, wolves, flamingos, aurochs, an eagle, deep water. You start
in the air facing the land; the loop judge finds all seven steps from here (and did in box B while it stood).

**Play A first.** It proves or disproves the spine: does a stranger connect *what I put on* with *what came for me*,
and does the change feel like one. Dive on a hare (G as you arrive), F to land by it, hold G to eat, and listen; Z
wears a skin again; X goes plain; F throws it off and flies; hold Y to look back. The mouse does all of it too: middle
bites, left bites and eats on foot, the wheel wears, the side button goes plain on foot, two right clicks throw off, and the
right button held looks back. A strike needs speed: over 45 m/s
for a hare, so dive. The eye comes about 75 s after your first wear.

**B asked the other question** (as it played before it was removed): is the meal the weak moment, and is getting away with it the tension? Dive on a hare
or deer, F to land, hold G to eat most of it on the horse (a hare takes 4 s, a deer 16), take wing and stay clear for
45 s; the meal is then yours and gives one
thing (hare: crouch still and they lose you; deer: Q and E throw you sideways). It was picked as the runner-up because
leaving meat is never free of cost for wolves and bears there, which A fails. It had much less tuning than A. Its own
central idea, a bigger body calling a second mouth, **does not work** (13 to 30% of the time against a bar of 70, the
same as without the rule).

Both are ugly: the Follower and the Gleaner are motes, the person eats standing up, and box B's horse does not lower
its head.

**Why these two.** By the rows, not by the attackers' order (both put direction 5 first; one put the spine's direction
second, the other fifth). A is the line of direction 4 with your person; B is the line of directions 2 and 5. A meets
more rows; B alone never lets you leave your meat for free.

## 17. The first slice, and then

**The slice is one valley** (this shore): hunting, being hunted, one change (hare and deer skins), one monster (the
Follower) and one thing beyond you (the eye). Box A holds all of it in rough form.

| # | Ships | Playable because | Done when |
|---|---|---|---|
| 1 | **Strike and eat.** The strike with all three hands, the kill, kneeling to eat, the web hunted | a hunting game with no change yet | G2, G3 (mouse included), G4, G7; strangers call the strike good (the gate and the hands are built: G2, G3, G4 and G7 pass in `hunter/03-results.md`; strangers not yet asked) |
| 2 | **Wear it.** Hare, deer, wolf; raw and set; throw off; taken and taken back; bear at 120 m, howl at 140 | the spine | T7 passes (a run is not free: proposal below); G9; five strangers say why they were hunted |
| 3 | **Teeth.** Eagles that can catch; the Follower with a body; night | being strong stops being safe | T6, T8 |
| 4 | **The Quiet.** One pocket per valley | somewhere to go in dread | strangers go in |
| 5 | **The great prey.** Bear, aurochs; a verb for the eagle | the climb has a top | T10; hour three is asked of two strangers |

**The free run (T7), proposed fix, untested:** while a skin is raw, a pack that is after you does not give up for
distance; it follows your smell until you settle it by facing them, wash it off in water, or throw it off. You can
outrun a pack, not shake it. Its test is T7 again, on fresh worlds, with water in some meetings.

**Cut list, in the order I would cut:** the Quiet; aurochs and bear skins; the eagle's verb; the Follower's own skin
(keep the Follower); flamingo and fish as skins; the person's walking (keep only the kneel).

## 18. What stays and what goes

Each system taken out in turn. If nothing else breaks, it is cut.

| System | Take it out and | Verdict |
|---|---|---|
| Strike by arrival | there is no hunting | keep |
| Kneeling to eat (weak moment) | eating is free, and no moment is dangerous | keep |
| Wearing (the spine) | nothing is left | keep |
| Eaters come for wearer and kill | nobody comes: a threat in 1 of 10 sessions instead of 9 | keep |
| Raw skin, set by surviving | eat a raven last and be safe for ever (the attackers' raven loop) | keep |
| Throw off and take wing | no escape that costs, only escape that is free | keep |
| Taker keeps your skin | nothing brings you back to what killed you | keep (not measured) |
| The Follower | wear a wolf and nothing can hunt you | keep |
| Water washes a raw skin | knee water is a perfect refuge (attack finding 3) | keep (untested) |
| Jink, hide | skins are only a cost; hare and deer feel the same | keep |
| The person | numbers: nothing breaks. Fiction: the rule loses its picture | **keep on trial**; cut if milestone 2's strangers do not miss it |
| Horse kneeling or striking | nothing breaks | cut |
| Second mouth sized by meat | nothing breaks: it never worked | cut |
| The Gleaner | nothing in this spine needs it | cut (the Follower is the one new mouth) |
| Meals settling aloft for 45 s | the raw skin already does it | cut |
| Raven as a skin | nothing | cut |
| Standing (a score for bots) | the player never sees it | tool only |

## 19. Rejected, stolen, and what would change my mind

| Direction | Rejected because | Stolen |
|---|---|---|
| 1 Motion: a kill is a sign | size steps are an experience bar; weight taxes the flight | the strike is arrival, not a button's own power |
| 2 Ecology: meat calls | its call does not carry (T11); an empty hour three | the closed-arena web test; meals that are not yours at once |
| 3 Dread: everything has a look | a scare from an unread pin; the verbs run out by minute 15 | every new hunter keeps the eye's order: hush, turn, fix, commit; no health |
| 4 Metamorphosis: wear what you ate | the three-kind body and a second floor are three rules | **the spine** |
| 5 Prey: hunt as bird, eat as horse | each kind once means hour three is only flight | eating is the exposed moment; a person kneels where the horse would have |
| 6 Challenger: what kills grows | nothing starts it, since flight escapes every killer | what takes you keeps what you were |
| 7 Seventh: you never eat, you bring | an escort game on a tether; breaks your first sentence | a voice as a readout: the Follower's call tells you how near |

**Evidence that would change my mind.**

- Fewer than three of five strangers can say why they were hunted: the spine is not legible. Go to box B's rule
  (kept in `tools/hunt-model/table.js`), once its second mouth works.
- The free run cannot be fixed (still over 20% free on new worlds): wearing cannot carry a chase.
- Tactics still stand over 60% of skilled after the eagles can catch: the web needs a scarcity rule this plan lacks.
- Strangers ask for the horse back, or call the person slow or wrong: cut the person.
- A lover of today's Fernweh says the hunted bay is no longer theirs: ship it as a mode, never the default.

## 20. Three decisions for you

1. **Does this become the game, or a mode beside today's?** My pick: **a mode**, chosen on the title screen, with
   today's Fernweh as the default and unchanged to the pixel. You fixed wonder first; the model still misses on
   tension, tactics and the free run; and an eagle that can catch will change the sky a lover of today's game came for.
   Make it the default only if the five strangers pass.
2. **The person.** You suggested a human who shifts. My pick: **keep it as the plain ground body, on trial** through
   milestone 2. The numbers give it no job; its worth is that it makes the rule readable. Cut it if strangers do not
   miss it.
3. **What a catch costs.** My pick: **the skin you are wearing**, kept by what took you until you take it back. It
   reopens "nothing is lost" narrowly. The alternative is to keep that rule, and then wearing has nothing at stake.

## 21. Found along the way (follow-ups, not fixed here)

- Today's game: being carried off empties the land behind you (fact 10); a stampede ignores height (fact 5); eagles
  cannot catch a gliding bird.
- The box imported its rules from `tools/hunt-model/`. Box A's now live in `src/hunt/rules/` (milestone 1). Box B's went back to `tools/hunt-model/table.js` when the box was removed.
- Today's wolves howl only in the dark or over a kill, never as they set out after you. The box adds that howl.
