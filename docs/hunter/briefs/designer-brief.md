# Your task

You are one of several designers working separately. Design the survival game inside **Fernweh**, a browser WebGL2 exploration game (a bird and a horse over a procedural living world). You write a design, not code. You may read the repository at
`<repo>`
(start with `README.md`, then `docs/living-world.md`, `docs/calling.md`, `src/life/sim.js`, `src/mystery/mystery.js`, `src/sim/flight.js`, `src/sim/mount.js`, `src/core/input.js`). You need not run or play it. Do not edit, create or delete anything in the repository, run no git commands that change anything, and read nothing outside the repository except this brief (in particular nothing in `~/Outbox`). Use no web search and start no other agents. Write your answer to the one file named at the end.

# What I want

I can attack and eat what lives here: birds, fish, wolves, all of it. Each
kind of kill changes what I am, so I grow and evolve and can take on
larger, more dangerous foes. Things hunt and chase me too. Some are
animals. Some are real monsters. Some belong to cosmic horror and should
not be here at all. The world teems with wonder and danger: beautiful
enough to ache for, with pockets of dread in it. However strong I get, I
am both hunter and hunted, and something is always bigger than me.

The test: after twenty minutes, a stranger tells me, unprompted, about
something they hunted, something that hunted them, and something they
cannot explain. And they want to go back in.

# Corrected facts (checked 3 December at bc1c66b, by running it and reading the code)

1. **Nothing hurts.** True, with corrections: the player's health is reset in `setPlayer`; there is no attack input. When caught you wake 2.9 to 4.6 km away (not 3 to 4.6), the clock jumps 1.5 to 3.5 h, and nothing hunts you for 150 s (`mercy`). "Nothing is lost" is true of the player but not of the world: see 10.
2. **Flight escapes every hunter.** F from a standstill: 14 m up at 0.75 s, 20 m at 1 s, 63 m at 2 s, 59 m/s at 3 s. The sprint passes 90 m/s 2 s after starting, tops out at 107 (126 with full tailwind), and lasts about 9 s of breath (refills in 11 s gliding). Cruise 43. Gallop 18.5 on the flat, 20.4 measured on grass downhill, lasts 18 s. A wolf does 14.8 (stamina 30 s), bear 11.8 (11 s), deer 14.4 (13 s), hare 13.5 (7 s), aurochs 11.5 (24 s), eagle 48 (12 s), raven 22, flamingo 11 in the air, dolphin 15, serpent 24. No code aims an eagle at the player. Only the serpent hunts the bird: below 9 m, over water deeper than 8 m, within 150 m, 5% a decision.
   By day nothing on land seeks the horse except a bear within 24 m; wolves hunt it only at low light (sun nearly down), hungry over 0.55, packs of 3 or more, within 120 m. Being winded on hooves does not slow taking wing.
3. **The land barely notices me.** My own bot, horse only, 48 minutes on worlds 42, 7, 11 (half noon, half night): 0 hunts, 0 tramplings, 2 takes by the eye. (The brief's bot: 1, 1, 3.) The rate is a hunt or so an hour.
   "The land is full" is only true in places. Prey (hare, deer, aurochs) was within 150 m in 14, 18, 0, 36, 39 and 16% of samples. On world 42 the waking bay has no land animals within about 1.2 km: 490 fish, 54 dolphins, 4 eagles, 1 serpent. The shore 1.9 km east of waking (about 3700, 1480) has deer, hares, wolves, flamingos and aurochs, beside deep water with a serpent. The valley at (-1500, 6000), 5 km from waking and past the arch, is packed: within 1.2 km, 105 hares, 96 deer, 127 aurochs, 37 wolves, 4 bears, 59 ravens, 6 eagles.
4. **The machinery is as described.** Events record causes (some have none: births, idle howls). The director brings herds, packs and storms near; its `stir` sets wolves hungry and points them within 120 m of the player.
5. **Time steps.** Life steps at 15 Hz, each creature decides at 5 Hz, the player moves at 120 Hz. One life step is 6 m of flight at 90 m/s. `near()` ignores height: a stampede "caught" a test bird 689 m above it (worse than the 150 m reported).
6. **Water is played from above.** True. Animals of the water leave no meat; flamingos do.
7. **Bodies.** True: `bird.hero`, `horse.hero`; animals on three code-lofted plans (quadruped, bird, swimmer), 11 species, sizes by a scale number, a tint and four coats, animations idle, graze, move, stalk, attack, eat, rest, dead, alert, rear.
8. **Frame budget** as quoted from `docs/overhaul.md`; not re-measured (this Mac is loaded, so only on/off comparisons inside one session mean anything).
9. **The eye** takes a gliding bird 9.75 s after it starts watching (4 s of grace, then 0.17 a second), a galloping horse in 6 s, a creeping horse in 17 s. A horse standing still is never taken. Rain blinds it. Watching lasts 38 s. Before it: 17 s hush (birds stop), 19 s turning (every head turns), 8 s opening. The first visit comes 5.5 to 7 minutes in. Lore: "It does not hate us. That is the worst of it. It only looks." "It has one eye and no patience." There is also "the other eye is under the deep water. It sleeps more lightly than this one."
10. **New: being carried off empties the land behind you.** When you wake elsewhere, cells left behind are put to sleep after the map has moved, so they are restocked as if they were deep sea: land animals there halve each time (86 hares, 45, 23, 15 over four visits). Flying out and back does not do this. It is a bug in today's game, listed as a follow-up and not to be relied on.
11. **New: what can be seen.** Frames at noon, dusk and night, from wing and hoof: the land, sky and light are beautiful and the animals are almost invisible. In 24 general frames, animals can be made out in 4. From a bird 20 m up, a hare 70 m ahead cannot be found, a deer is a few pixels, a bear and an aurochs are clear dark marks; at 60 m only bear and aurochs read; at 150 m only herds. Night is bright blue-green with fireflies: pretty, not frightening. Wolves at 45 m at night could not be found in the frame. The eye, when it opens, is drawn whole and at once, large and vivid. The thing below, seen properly, is only a wide darkness under the water, and is the best-made dread in the game. The serpent's rise shows nothing for about 2 s, then a pale streak right under the bird (so the warning today is words and sound, not sight).

## Numbers you may use

Controls now. Bird: mouse/WASD/arrows steer (W climbs, S sinks), Space or left mouse = beat wings (hold 0.55 s+ = sprint), Shift or right mouse = fold and dive, Q/E = roll aside (a sidestep of about 23 m/s at its fastest), T = hurry the sun, F = change shape, V view, P photo, J journal, H help, N compass, M mute, I invert, - = picture. Horse: WASD, mouse looks, Shift gallop, Space leap, C creep, E read, R (hold) call. Pad: left stick steers, A beat/leap, B shape, X roll right/read, Y hurry, LB/RB roll, LT dive, RT beat/gallop, Back call, L3 gallop, R3 creep, right stick look (horse). **Free keys:** G, K, L, O, U, X, Y, Z, B, 1-9, middle mouse; left mouse on hooves is free (Space leaps); on the pad the d-pad and Start are free, and RT/LT on hooves are partly free.

Senses of animals (metres): hare sight 70, hearing 60; deer 120, 95; aurochs 90, 75; wolf 150, 120, smell 260 (downwind only); bear 85, 75, smell 320; eagle 320, 80; flamingo 90, 80; serpent 160, 320. Creeping cuts sight to 0.38 and hearing to 0.08; forest cover to 0.45; standing still to 0.75; night to 0.45 (wolves 0.85). Grazers fear wolf, bear, and 'human' (the horse!) but, except flamingos, not the bird; aurochs fear neither bird nor horse. Hares hide for 22 s and vanish from the sim and the view.

Life: hunger grows to starving in 240 to 520 s; a kill makes a body with meat (hare 0.8 meals, deer 3.6, aurochs 10, wolf 2, bear 6, eagle 0.6, raven 0.2, flamingo 0.7) that lasts up to 200 s; ravens gather within 380 m; a bear smells meat at 320 m; grazers breed on their own up to caps. Events carry cause ids; 26 story kinds are told by the sifter. Cells are 640 m, awake within 1150 m.

Flight: drag, lift on windward slopes, gusts, thermals ("breath" columns), spouts that throw you up; "flow" (tailwind) 0..1 from skill, up to +30% speed. Hitting ground scrubs speed, never hurts. Landing swoop from height takes up to 17 s; a takeoff is instant. An hour of sky takes 210 s by day, about 500 s in the golden hours and 66 s in the dead of night. A session from the default waking hour (17.9) reaches real dark in roughly 12 to 15 minutes.

Rendering: animals drawn instanced at two detail levels, to 2100 m; particles via `effects.emit(pos, vel, colour, size, life, glow)`; sky, void, calm, walker and deep-shape uniforms already exist for the unearthly. Audio is synthesized, has howl, growl, roar, alarm, caw, cry, stampede, kill, chitter, serpent, breach, thunder, a dread level and a hush level.


# Fixed

- Wonder first. Flight, flow, the calls, the stones and the journal stay
  and stay good. During this round, without `?hunt` it is today's game,
  frame for frame.
- House style: no quest markers, floating numbers or health bars. The
  compass, the breath bar and short lines of text are all the interface
  there is. Keyboard, mouse and gamepad all work.
- Horror obeys rules a player can learn. Seeded chance is fine; a scare
  nothing led up to is not.
- House rules in `docs/` hold: deterministic, seeded, no libraries, no
  build step, no paid generation, targets written before results.

Open again, and yours to argue: "nothing is lost when caught" (chosen by the owner
on 2 December), the food-web bars, the controls, and which bodies I have.

# Questions to answer (all twelve)

1. Escape. If I can always fly away, why am I ever afraid? What makes a
   chase good in the air, on the ground and at the water?
2. Stakes. What do I lose when something gets me? Give the gentlest cost
   that still makes my heart race, the harshest you would defend, and
   your pick.
3. Growth. What does each prey give that no other does, and what does it
   cost me? Change what I can do before you change a number. Eat-to-grow
   games go flat when the nearest prey is the best prey.
4. Dread against power. Horror dies when it gets a health bar, but I want
   ever greater foes. What can be killed, what only survived, what only
   understood? Does that line move as I change? What never moves?
5. Killing against wonder. What stops a deer becoming points? Why would
   a strong player still stop and watch?
6. The web. I am now a hunter inside it. What happens when I take too
   much, and who eats if I stop?
7. Feel. What is a kill at 90 m/s, in long grass, in the surf? Which
   verbs, on which keys? What makes a hit land?
8. Body. Which shape hunts? What do size and change do to flight, to the
   camera, to where I can land, to who fears me?
9. Reading it. How do I see a threat, a wound or an opening with no
   health bars, when a hare from the air is a few pixels?
10. Pockets. Where does dread live, how do I know I am near it, and what
    inside is worth going in for?
11. Monsters. Where do they come from, what are they doing when I am not
    there, and what makes each one more than a bigger wolf?
12. Plenty. How does it teem within the frame budget?

# Your starting point and your ban

You have one starting point and one ban. The ban forces invention, so a question may be answered "does not arise, because…". Obey the ban strictly.

**Motion.** The flight and gallop you already have are the weapon. *Ban: no attack button.*

# What to return

Up to 2,000 words of markdown, with exactly these parts:

1. **The one rule** everything follows from, in a sentence or two.
2. **The best 90 seconds**, beat by beat, with distances (metres) and times (seconds).
3. **The first ten minutes.**
4. **The climb**: whether it is steps, branches or a web, and what is on it.
5. **Answers to all twelve questions**, numbered.
6. **What it refuses to do.**
7. **How it most likely fails.**
8. **Its cheapest test.**

Be specific to this game: name species, speeds, distances, keys, files. Prefer one deep idea to ten features. Plain words, no hype. Write it for an owner who knows the game well. Write the whole entry to `<scratch>/w-q7f2/entry.md` with the Write tool (2,000 words at most), then reply with just "done" and the word count.
