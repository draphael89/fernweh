# What the rows said

Targets in `02-targets.md`, unchanged. The model was judged once on worlds 401 to 405: 569 runs, no errors
(`model-401-405.jsonl`, read by `node tools/hunt-model/report.mjs`, printed in `model-401-405.txt`). R1h is box A, R2 is
box B. Where a row did not say which bots it meant, both readings are given.

## Model rows

| # | R1h (a person who wears what they eat) | R2 (the table) | Controls |
|---|---|---|---|
| T1 early hunt | **Met.** First take 9 to 24 s for skilled and cautious | **Met.** 9 to 29 s | Blind bot takes nothing in 8 min |
| T2 early threat | **Met.** 9 of 10 sessions | **Met.** 9 of 10 | Rule off: 1 of 10 (R1h), 0 of 5 (R2, skilled only) |
| T3 found for what you did | **Met pooled, marginal.** 70% of 50 meals, worst world 50%. Skilled alone: worst world 1 of 3 (33%, under the bar of 40) | **Met.** 79% of 86, worst 67% | Lever off: 11% (R1h), 0% (R2) |
| T4 tension | **Missed.** Shares in range (calm 36, hunting 32, hunted 12, dread 20) and no calm over 6 min, but only 3 of 5 skilled sessions had three hunted spells | **Missed badly.** Calm 21, hunting 59, hunted 2 | Rule off: hunted under 1% |
| T5 skill pays | **Met.** Skilled stands 1.5 times careless or more in 5 of 5, caught 4 times to 19 | not run | Slow (2.5 s) also stands as high as skilled; it fails the row only by being caught (14 times) |
| T5 the person earns a place | **Missed.** Against the same rule with no person: hunted spells on the ground are no longer (17 s to 20 s, bar 1.5 times), and T3 is a little worse (70% to 79%) | | |
| T6 no one tactic | **Missed.** Only hares-only is held down (5 of 5). Hover 1, raven 2, wader 1, hopper 2, flier 2 of 5 | **Missed.** Hover 0, wader 2, hopper 0, flier 1 of 5 | Skilled with other dice: 0 of 5, as it should |
| T7 no free shed, no trap | **Missed.** Running straight away costs nothing from wolves (19 of 20) and bear (9 of 20). Follower met (never free, skilled gets away 100%) | Wolves, bear, Gleaner **met** (never free, skilled gets away 85 to 100%); eagle missed | The eagle catches a gliding bird in 2 of 20 meetings (R1h) and never (R2): 48 m/s and 12 s of breath cannot run down 43 from where it starts, so its control is void. Wading was never tested: no staged patch had water |
| T8 foes fall and take | **Missed.** Skilled takes wolf 80%, bear 70%, eagle 100%, Follower **30%**; the eagle **never** beats a careless player | (takes are shared) | Blind takes nothing |
| T9 the web survives | **Missed, 4 of 5 worlds.** No kind lost; in one world hare and aurochs fall under a quarter (grazers 42%) | **Missed.** Bear lost in one world, aurochs in one, wolf thinned in one. Its no-kill runs also lost wolves once, so part is drift | Killing six times as fast loses a kind in 4 of 5 |
| T10 growth changes the next move | **Missed for 4 of 9.** Hare and deer 4 of 4, aurochs, wolf, bear 3; fish 2, eagle 1, flamingo 1, raven 0 | **Not run** (its gifts were never modelled) | As written the control fails: with the row off a skin still moves differently |
| T11 a second mouth | not claimed | **Missed.** 13 to 30% of 3.6-meal bodies get one within 60 s (bar 70) | Rule off: 13 to 33%. The rule does nothing; all sites were dark |

## Grey box and game rows

| # | Result |
|---|---|
| G1 loop on seed 42 | **Met, A and B.** All seven by keys only (`tools/hunt-loop.mjs`). Without `?hunt` there is no hunt to play. Milestone 1: all seven again through the title's Hunt button, clicked for real, with no hunt parameter (`--via title`), and A and B again as before |
| G2 strike | **Met, A and B.** Answer on the first tick, hitstop 83 ms, sound the same tick, speed 70 to 32, carcass lifted 0.92 m. A swing at nothing: no hit |
| G3 every verb, every hand | **Met, A and B, since milestone 1** (was missed for the mouse: it had no throw-off and no look-back in A, no look-back in B). Six verbs, each tried from keyboard, mouse and pad by dispatched events with the same effect: strike, eat, wear, go plain, throw off, look back, all yes in A; B has no skins and answers strike, eat and look back, all yes. On foot the right button held 150 ms looks back, two right clicks within 350 ms throw off, button 3 goes plain; in flight the right button is still the dive. The control did nothing: an unbound key, mouse button 4 and pad button 12; a right hold of 83 ms and two right clicks 483 ms apart on foot; either gesture in the air. With the foot-only rule taken out the control fails (1 thing) |
| G4 calm | **Met, A and B.** No shake, no kick, flash 0.07 |
| G5 legible deaths (ten ways of being taken, two fresh reviewers; `judges/`) | **Missed.** With the tells: named, with a warning and a different action, in 7 of 10 (6 without an unsure one); asked 8. Stripped: 0 of 10, as it should. The Follower and the Gleaner were never named; the hunter was almost never on screen. The reviewers were not fully blind (they saw commit titles) |
| G6 frames | **Met, A and B.** Worst scene +0.55 ms median and +0.50 at the 95th (A), +0.05 (B); the 3 ms control is seen as 3.1 to 3.2. Measured as main-thread time per frame: the whole frame with its wait sits near 16.7 ms here and swallowed the control, so one extra figure's GPU cost is not in it |
| G7 today's game without `?hunt` | **Met.** 12 of 12 legs the same state and pixels as bc1c66b (`tools/hunt-parity.mjs`); `?hunt=a` differs. Held at milestone 1 against the tree before it (62ce6c9), with the verbs table, the gate and the title button added: 12 of 12, and `?hunt=a` still differs (7 of 12 the same) |
| G8 nothing broke | 11 of 12 judges pass; carving fails only its own two controls, as it does at bc1c66b |
| G9 warning times (20 staged meetings each in the model, worlds 411 to 415, player running or flying **at** the hunter; `warn-411-415.jsonl`) | **Missed at the gallop.** Standing: met by all (shortest 3.9 s, a bear). Galloping at a bear: under 4 s in 18 of 20 (shortest 2.5 s). Galloping at wolves: under 4 s in 5 of 20 (R1h) and 7 of 20 (R2), shortest 2.9 s. The eagle never catches a bird flying at it, at cruise or sprint, so it gives no figure. The control (tells off) was **not built**, so read these as measurements, not a judged row |
| G10 holds in the box (worlds 411 to 415, once, one keys-only bot, 8 min each) | **Threat: met, A and B** (a threat unforced within 8 min in 4 of 5; rule off 0 of 5). **Followed within 180 s: A met overall, missed worst world** (74% of 46; one world 0 of 4). **B missed** (36% of 67; one world 0 of 9). Rule off: 0% |

## What I would not claim

- These bots do not feel fear, and no row here says the game is good.
- R2 had one early tuning pass; R1h had many. The comparison favours R1h.
- One change to one swing moved one world's skilled standing from 6 to 1. Read single worlds as noise.
- Frames were captured with the box as it then was; a line that called a near wolf far off was fixed afterwards.
- The grey box was broken for any person or worn skin that moved (a shadowed name in the walker) until a late dry run
  found it. G1 had passed because its bot never walked on those legs. Fixed; every body now moves under real keys in
  the feel judge.
