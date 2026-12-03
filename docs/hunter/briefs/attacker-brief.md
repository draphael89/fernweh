# Your task

You are one of two critics working separately. Seven designers each wrote a design for a survival game inside
**Fernweh**, a browser WebGL2 exploration game (a bird and a horse over a procedural living world). **Read all seven
in full and try to ruin them.** You write a critique, not a design and not code.

The seven are in the folder named at the end, as `A.md` to `G.md` (the letters mean nothing and one is short on
purpose). `facts.md` beside them holds the checked facts every designer was given. You may read the repository at
`<repo>/src`
(start with `life/sim.js`, `life/director.js`, `mystery/mystery.js`, `sim/flight.js`, `sim/mount.js`, `main.js`) to
check whether what an entry claims can work. Do **not** read anything under `docs/hunter/` or in `~/Outbox`. Do not
edit, create or delete anything except your one output file. Run no git commands that change anything, no web search,
no other agents.

# What the owner wants

I can attack and eat what lives here: birds, fish, wolves, all of it. Each kind of kill changes what I am, so I grow
and evolve and can take on larger, more dangerous foes. Things hunt and chase me too. Some are animals. Some are real
monsters. Some belong to cosmic horror and should not be here at all. The world teems with wonder and danger:
beautiful enough to ache for, with pockets of dread in it. However strong I get, I am both hunter and hunted, and
something is always bigger than me.

The test: after twenty minutes, a stranger tells me, unprompted, about something they hunted, something that hunted
them, and something they cannot explain. And they want to go back in.

Fixed: wonder first (flight, flow, the calls, the stones and the journal stay and stay good); no quest markers,
floating numbers or health bars; keyboard, mouse and gamepad; horror obeys rules a player can learn, and a scare
nothing led up to is not allowed; deterministic, seeded, no libraries, no build step. The frame budget is already
missed in places.

# How to ruin them

Take each entry in turn, and be concrete: name the exact inputs, distances and seconds, worked from the entry's own
numbers and the facts.

1. **Degenerate play.** For every entry, play it as each of these and say what happens by minute 5 and minute 30:
   always fly away; never land; farm hares; hide for ever; overhunt; eat one thing only. Find the single dominant
   strategy and write it as instructions someone could follow.
2. **Boredom.** What is hour three, honestly, minute by minute? Which parts are a wait, a chore or a timer? What has
   the player stopped looking at?
3. **What would someone who loves today's Fernweh hate?** They fly for the flying, follow wisps and far signs, stand
   still for the eye, read stones, and never wanted to kill anything.
4. **Where does it contradict itself**, the facts, the fixed rules or the code? Quote the line. Check at least three
   claims per entry against the source and give file and line.
5. **Is the one rule really one rule?** Which of its systems would nobody miss?
6. **What in it survives you?** One or two things at most that you tried to break and could not, and why.

Then, across all seven:

7. **Shared blind spots.** The designers had the same facts and may agree because of that. What do several of them
   assume that is probably false?
8. **Rank the seven** by what is left after your attack, and say which one or two should be built as rough playable
   boxes first, which parts of the others must be stolen, and what single test would show your ranking wrong.

Be harsh, specific and fair. Do not be polite and do not pad. Up to 3,500 words, plain Markdown, in complete
sentences. **Write it to the single file named at the end**, then reply with one line saying it is done.
