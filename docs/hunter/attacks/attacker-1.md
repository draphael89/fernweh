# Critique of the seven survival designs

All line references are to `src/` in this worktree. I read the facts, then A to G in order. I did the arithmetic in the rule's own numbers; two I ran: a roll lasts 0.65 s and sidesteps 8 m (`flight.js:310-319`), and the bird's turn radius is 108 m at 90 m/s (`flight.js:289-291`).

## The six plays, shared by all seven

**Always fly away, or never land.** In every entry but D this is today's Fernweh unchanged at minute 5 and at minute 30: no mark, no table, no gift, because every kill that grows you needs a landing (fish excepted). Only the eye reaches a high bird (rate 0.17 a second after 4 s of grace, so 9.75 s; `mystery.js:140, 173`), the serpent below 9 m, and an eagle that no code yet aims at you (fact 2). **Hide for ever.** A still horse in knee-deep water is untouchable in all seven: land hunters cannot enter water below -0.45 m (`sim.js:1386`), a wolf must come within 1.7 m to take you (`sim.js:885`) and the eye never takes a still horse (`mystery.js:143`). **Farm hares, overhunt.** Hares breed every 80 to 170 s and births rise as the count falls (`sim.js:37, 418-420`), so a player at one kill a minute cannot thin anything. **Eat one thing only.** Free in A (the newest kind is the mark), pointless in E and G (each kind once), and a dead end in C and F (weight and size need variety). Each entry below therefore gets its own dominant strategy.

## A. Wear what you ate

**Degenerate play.** The dominant strategy is a raven loop. Fly to any body (ravens circle it at 11 to 23 m, `sim.js:1180`), dive on one raven, land beside it, eat it last, stand still nine seconds, press F. The mark is only the newest kind, and A's own Q3 table gives the raven hunters of "none", so wearing costs nothing for ever, while every other kind is eaten earlier for its gift. Never landing holds one swallowed fish: by minute 30 that is today's game plus an eagle that stoops after each skim. Hiding for ever is a still horse in 0.5 m of water: wolves are blocked below -0.45 m (`sim.js:1386`) and the eye cannot take a still horse (`mystery.js:143`). Farming hares and eating one thing only change nothing, because "a kind eaten twice changes nothing". By minute 5 you wear fish and hare with raven newest; by minute 30 you have every gift. Hour three is: wear deer, stand nine seconds, F, fall on the lead wolf, once a minute, a chore with a nine-second timer. The player has stopped looking at the dust threads and at the body.

**Lover of today's Fernweh.** Every skim over fish "spends your breath and scrubs you to 24 m/s" and makes a gliding bird eagle prey, an event that never happens today. Scent greys the picture and Far narrows the lens, the two things the lover came for.

**Checked.** (1) The 90 seconds opens "800 m out, 150 m up" with flamingos lifting by "existing flush". The existing gate ignores a bird above 28 m or beyond 70 m (`sim.js:330`), so nothing flushes for another 700 m. (2) "Take the deer and the wolves have only you; they hunger and come at dusk (the director's stir)." Stir fires after any 65 quiet seconds at any hour, and every kill within 260 m resets that quiet (`director.js:15-20, 93-96`). Wolves hunt the horse at low light whenever hungry over 0.55 and three together, with or without deer (`sim.js:931`). (3) "Everything within 120 m of a Faced stops and faces it." The stop is driven by one global omen `{x, z, stage}` (`sim.js:594, 640-665`) cleared 13 s into watching (`mystery.js:159-162`); a local, permanent Ring is new state, not reuse. (4) "Add no animals" against "the director already walks a herd and a hungry pack near you": `migrate` spawns 24 to 34 animals and four wolves and lifts the caps by 40 each time (`director.js:37-50`).

**One rule?** It is three: the mark, the nine-second gift, and a second floor of Faced and Lantern. Nobody would miss the Lantern, the Ring, the dust threads or four new keys.

**Survives.** Hunters-of-what-you-wear is read straight off `PREY` and `FEARS` (`sim.js:16-32`) with no new AI, and the strike worth, height plus speed squared over 31, is exactly `GRAVITY = 15.5` (`flight.js:8`). I could not break either.

## B. The Challenger

**Degenerate play.** "What kills, grows" starts only when something kills you, and flight avoids every killer: wolves need dusk, three together and hunger over 0.55 (`sim.js:931`), the bear 24 m (`sim.js:999-1001`), the serpent a bird below 9 m over deep water (`sim.js:1337`). Always fly away and nothing ever grows. The one killer you cannot fly from is the eye, which cannot grow. By day nothing on land seeks the horse, so eating is free too. The feedback loop never starts, which makes the "snowball" worry moot. There is no hour three because there is no loop.

**Lover.** A bird "grounded by its own success" ("A full belly cannot take wing") breaks the instant F (`traveller.js:277-281`) that makes landing safe.

**Checked.** (1) "Whatever kills me ... is out there": being taken wakes you 2.9 to 4.6 km off (`main.js:233`), and the cells you left are slept and their animals removed (`world.js:69-81`). (2) "Animals that ate too much": hunger is clamped to 0..1 and size changes only in youth (`sim.js:391-392`); no overfed state exists. (3) "Power and exposure are one number": the eye's rate for a bird is a constant 0.17 (`mystery.js:140`) and the player is the same 0.6 m `HUMAN` in both forms (`sim.js:40, 1467`), so no size reaches `detect`.

**One rule?** It is a slogan with no 90 seconds, no climb and no test.

**Survives.** Only "exposure follows power", one scalar in `conspicuous`. Others should steal it.

## C. Meat Calls

**Degenerate play.** Dive on a pink flamingo flock, the only prey that reads from the air (fact 11). Take one in water deeper than 0.4 m, land knee-deep, hold G eight seconds, F away. Wolves and bears cannot claim a body below -0.4 m (`sim.js:351`) and ravens need 39 s from 380 m at 9.75 m/s (`sim.js:1181`), so the meal ends first. Never landing is today's game (C admits "no landing, no mark"). Hares: 0.8 meals, nine seconds at 0.085 a second (`sim.js:833`), and births rise as the count falls (`sim.js:418-420`), so farming holds, capped only by "talons will not close for about 100 s", a timer, at most 36 kills an hour. Hour three is settle, wait out the lockout, settle. By the third meal the Call's order is clocked, as C's own failure 2 predicts, and the player has stopped looking at the sky because the settle keeps the head down.

**Lover.** "Each mark past two adds 0.3 s to takeoff", the camera pulls back 4%, and the flamingo gift turns the hero pink. Each of these taxes the flight.

**Checked.** (1) "Nothing is placed" against "Stooper ... sits over thermals" and the walker getting "a stomach". (2) "Nothing unlocks" against "Weight is two meals plus one per mark; you can take what weighs up to twice you": a hidden level gating prey. (3) "A hungry pack comes to your second table": a wolf with a body within 130 m enters `feed`, which returns before `chooseQuarry` (`sim.js:849-863, 902`), so it comes to the meat and not to you. (4) "The bigger the body, the farther the call carries": reach belongs to the eater (130 wolf, smell 320 bear, 380 raven; `sim.js:854, 1033, 1155`), so `carcass` must be rewritten, and the bar of 70% drawing a second mouth within 60 s will probably fail outside the valley.

**One rule?** The best-stated of the seven. Nobody would miss the four-slot push-out, the weight formula, the eight gifts or "one per 40 tonnes".

**Survives.** The chain already runs, and the sifter already tells it: "ravens-told", "ravens-theft", "stolen" (`sifter.js:16-17, 36`). I tried to show it was empty and the stories were already written.

## D. You never eat. You bring.

**Degenerate play.** Never hunt. Fly to bodies the world made, call the young one with R, let it eat, fly on. Feed it aurochs and D says it "cannot be frightened": the escort problem and the game both end. Always fly away: the call dies at 400 m, then the engine deletes the young one, because homeless creatures go beyond 2,100 m and cell residents go when their cell sleeps unless you were within 900 m (`world.js:69-81, 125-127`). That is about 49 s of cruise. "Carried off to a den for a day" and "grown ones fill the country" need persistence the engine does not have. Four hares make "a coward" and nothing else. By minute 5 you have a hare-high pet; by minute 30 a grown one has left and the second is a chore. Hour three is the fifth pale one: the same three meals, the same 34 m/s carrying flight, a call every 8 s the player has stopped hearing.

**Lover.** Carrying (43 to 34, no sprint, wider turns) taxes flight, and "400 m is 9 s of cruise" is a tether, the opposite of the ache for far places. The no-key take "at any dive past 50 m/s within 2.5 m" fires on every skim over a school, against the very flow skimming feeds (`flow.js:16`).

**Checked.** (1) "Placed by the director": the director "never writes an outcome" (`director.js:1-3`). (2) "Wolves will not enter" the ford is true (`sim.js:1386`), but it makes every ford a perfect refuge, so no chase has teeth. (3) The deletion above. (4) "I never gain power" against the owner's first sentence, "I grow and evolve". D concedes this in its failure 3.

**One rule?** One sentence, then ages, a diet web, last-four-meals habits, a mother for every enemy and five voice states. Cut to carry and call.

**Survives.** The voice as a readout: a two-note call that fades with distance and breaks at 400 m, then quickens under threat. It uses no marker and no pixels, so fact 11 (animals unseen) cannot touch it, and its test is the cheapest and sharpest of the seven.

## E. Hunt as the bird, eat as the horse

**Degenerate play.** Stay above 28 m, where nothing registers you (`sim.js:330`, which E quotes correctly). Dive from 120 m on the young deer, F, eat until "the ravens go up", F, circle at 80 m for 45 s. Table threats arrive late: wolves reach a body at 5.5 m/s (`sim.js:826`), a bear at 4 m/s (`sim.js:1036`), ravens at 9.75 m/s (`sim.js:1181`), so "ravens at 10 s" means within 100 m. E's own failure 1 warns that hovering wins. "Each kind once" and "No hunger bar" mean a second hare is "only meat" and meat feeds nothing, so eight kinds are done by roughly minute 25, and hour three is flying with a larder you cannot spend; the ravens' wheel, clocked, is no longer watched. The top rungs are unreachable: aurochs and bear gifts need "a kill the world made", but no hunter lists a bear (`sim.js:16-22`) and small or wary packs refuse horned herds (`sim.js:924`); the eagle needs one "feeding or mid-stoop", about hourly.

**Lover.** Head-down, 40-degree eating, "glance back with G, blind ahead", and a horse that eats meat ("reads as comic", E's words) are all unasked. The fish gift that refills breath while skimming is the one thing the lover would like.

**Checked.** (1) "Nothing in dread can be hit" and "nothing I can hit hits back" against the Hollow: "strike it and it takes your oldest kind". (2) At 0:32 "four wolves creep in downwind": wolves with a body in reach feed and never run `chooseQuarry` (`sim.js:849-863`). (3) The 1.46 s jink is real (`sim.js:712`) but irrelevant at 90 m/s: prey accelerate at 9 m/s squared (`sim.js:1382`) and hear a bird at about 58 m (`sim.js:327-337`), so a hare moves under 2 m before contact, inside E's 8 m sweep. (4) "Ears put a howl 1.1 km off": `howl` already carries 1,700 m (`living.js:18`), so the gift adds direction only.

**One rule?** The clearest of the seven. Nobody would miss the Hollow, the Walker's step, the eye answering in voices or the weight steps.

**Survives.** The 28 m and 70 m gate is in the code and extends to hares and deer by one edit to `FEARS`, and the two-body split makes F meaningful. I could not break either.

## F. A kill is a sign

**Degenerate play.** Hop cells. F counts kills per 640 m cell ("six in 600 s thins it"; `world.js:6`), so take five, fly 700 m (16 s), repeat. Size steps at 3, 12, 35 and 90 meals "kept" never fall, which is an XP bar; at F's 0.12 meals a second, reaching the last step is 12.5 minutes of head-down eating in all. Overhunting does not do what F says: births rise as counts fall and caps are global per species (`sim.js:418-420`, `world.js:83-90`), and `wander` weighs grass, not deaths (`sim.js:520`). A Hollow "after ten kills" never arises from hopping, so it is a deliberate summons with a 30-meal prize: a quest. Never landing earns nothing. By minute 5 you are one kill in; by minute 30 you are at the second or third step. Hour three is a 1.6-times bird, slow off the ground, eating aurochs, and the pulled-back camera has stopped showing the land.

**Lover.** F alone degrades flight as you grow: takeoff 1 to 3 s slower, a pulled-back camera, wider turns, landings that "want open ground". Its "top speed 12% down (38 m/s)" is actually cruise (43 times 0.88, `flight.js:9`); the sprint tops out near 107 (fact 2).

**Checked.** (1) "At 0:20 the director marches deer and a hungry pack onto the shore": the first migration comes at 70 to 160 s and needs land exactly 620 m from the player, which the bay lacks (`director.js:10, 31-35, 81`). (2) "Nothing counts" against the size steps, the Hollow's ten-kill counter and the "Counted" deed. (3) "The Grey is always 1.4 times you": bigger by rubber band, not by world. (4) "Breeding stops 15 minutes": no such gate exists (`sim.js:411-425`).

**One rule?** Two rules in a trench coat. Nobody would miss the ladder, the Great Horn's march, the Hollow or the Old Table.

**Survives.** The Hollow's tell as absence and posture (flocks bending round, herds facing in) rebuilds `gaze` (`sim.js:651-656`), which exists. It is the cheapest scare in any entry.

## G. NOTICE

**Degenerate play.** Stoop on an unlooked herd (G's failure 2: such a take "is free"), F, "hold E 3 s and taste", fly. Ravens "in about 25 s" are late, so the taste always finishes. By minute 5 you hold fish and hare; after five gifts "a kill is food and an invitation, never progress", so the verb is finished by about minute 15 and hour three is flight, with the eyeshine pins turned to wallpaper. The 300 s price lapses before you return. Cell-hop again, since "five takes in one 640 m cell" is the limit. Plunge dives skip or splash and never go under.

**Lover.** No-key takes inside 2.2 m fire on every low pass, so skimming 490 bay fish becomes a stutter of 0.15 s dropouts, and each gift makes the bird 8% bigger with the camera 6% back: 40% by five.

**Checked.** (1) "The fourth take trips the existing frenzy": frenzy is the dolphins' fourth kill in a hunt (`sim.js:1285-1287`), and the serpent it wakes rises toward a dolphin (`sim.js:1331`); G admits the scene is staged. (2) Plunge: the bird never ends a step under the surface and sits 1.35 m above water (`flight.js:14, 244-246`); into water it skips or splashes (`flight.js:213-226`). The first gift has no body. (3) "Jink: a second roll within 0.6 s": a roll takes 0.65 s and cannot restart while spinning (`flight.js:305`). (4) "Eyeshine is an animal's eye, not an icon": a pin on every creature that has noticed you, readable to 320 m with Hawk-eye, is an awareness meter in costume, and fact 11 says the night is bright blue-green with fireflies.

**One rule?** "Everything has a look" is the best-fitting metaphor, because it is the eye's own grammar (`mystery.js:4`). Nobody would miss the Gleaner or the Hawk-eye pins.

**Survives.** Giving every new hunter the eye's four steps (hush, turn, fix, commit). I found no scare in it a learner could not predict.

## 7. Shared blind spots

1. **The world lives on while I am away.** A (Faced hunt the great beasts), B (the killer is out there), C (the valley grows monsters), D (grown ones fill the country), E (the Hollow culls strays), F (the Grey walks table to table), G (seeded traces) all say so. The engine removes cells beyond 1,750 m, keeps a head-count averaged toward base stock (`world.js:69-81`), and deletes homeless creatures beyond 2,100 m (`world.js:125-127`). Fact 10 makes it worse. "Away" must be a seeded function of cell and hour, as G half-says.
2. **Eating is the exposed act.** By day it is not: nothing on land seeks the horse but a bear within 24 m. The eye's visit freezes every creature not in water for about 40 s (`sim.js:594, 649`; `mystery.js:87-91`), a still horse is never taken (`mystery.js:143`), land hunters cannot enter water below -0.45 m (`sim.js:1386`), and wolves feed at the meat. Teeth come only at dusk, from three wolves within 120 m or a bear within 24 m. Arrival times (24 s, 39 s, 80 s) outlast the 3 to 17 s meals most entries write; only F's 80 s aurochs outlasts them.
3. **Prey dodge.** They cannot: 9 m/s squared acceleration, five-hertz decisions (`sim.js:10, 380`), 108 m turn radius at 90 m/s. The strike is an aiming problem in a world where animals are mostly unseen (fact 11). Every entry's remedy (dust threads, wheels, plumes, eyeshine) is a marker by another name and costs frame time the game lacks.
4. **Overhunting hurts the web.** The sim self-heals, and a player kills about one animal a minute among roughly a hundred. Every "thin a cell" penalty (F six, G five, E, C) is a hidden counter, which the fixed rules forbid in spirit.
5. **Kills earn the unexplained.** The Deep that paces you (`mystery.js:196`) and the eye are in today's game; no entry makes killing produce a new thing the stranger cannot explain.

6. **New monsters are meshes.** Faced, Grey, Hollow, Gleaner and Stooper are existing plans scaled and tinted, in a world where animals cannot be found from 60 m (fact 11). The best dread in the game is a darkness under the water that is not a creature. A monster the player cannot see until it is close can only be led up to by its tell, and every tell here (hush, turn, ring) is the eye's, borrowed.

## 8. Ranking

1. **E.** 2. **A.** 3. **C.** 4. **G.** 5. **D.** 6. **F.** 7. **B.** E and A are the best grounded in the code; C's ecology is real; G is the best metaphor with the most unbuilt parts; D contradicts the owner's growth sentence but leaves a sharp idea; F degrades flight; B is not a design.

**Build first.** One `?hunt` box: E's Drop, Take and eat with A's one-line mark ("You smell of deer", retarget by the `PREY` reverse edges). Before it, run C's closed-arena harness (no rendering): if bodies do not call a second mouth inside a 17-second meal, every table design fails.

**Steal.** C's carcass-reach scaling; G's eye grammar for every new monster; F's `gaze` Hollow as the dread pocket; D's call-as-readout for danger; B's exposure scalar. All five are sim or audio work; the renderer asks of 0.5 to 1.0 ms each, already past a budget the game misses, should wait.

**The test that would show me wrong.** On worlds 42, 7 and 11 at dusk, a bot kills and eats ten times in E's box. Count `hunt`, `charge` and `stoop` events aimed at the player (`living.js:92`) before it leaves. If that is zero in two of three worlds, E and A cannot give the "hunted" story, and the order inverts toward the entries where the act itself makes the hunter: C, then D.
