# Two wizards, one wild world

This page sets the target for Fernweh as an action game. It sits on top of `docs/wear-what-you-eat.md`, which stays as the layer for hunting, eating and wearing. Where the two disagree, this page wins.

## The game in one sentence

You are a wizard who can take the shape of anything you have eaten. A rival wizard is doing the same in the same world, and one of you has to fall.

## The loop

1. **Explore.** The strongest creatures live at the far places. Finding them is how you find power.
2. **Hunt.** Kill a creature and eat it. You gain its form and some power.
3. **Be hunted.** The world hunts you as the form you wear. The rival hunts you as yourself.
4. **Choose.** Go for the rival now while you are both weak, or grow first while the rival grows too.
5. **End it.** Beat the rival. Losing to the rival ends the run.

Both wizards draw on the same creatures. The few legendary ones are known to both, so they are where the two meet.

## Creatures by tier

One table drives danger and reward. Code reads it. Nothing else decides what a kill is worth.

| Tier | In the world today | What it does to you | What it gives |
|---|---|---|---|
| Small | hare, fish, flamingo, raven | nothing | a little power, a small form |
| Big | deer, wolf pack, aurochs herd | flees or fights back | a ground form, more power |
| Elite | bear, eagle | can kill a weak wizard | a strong form or a spell |
| Legendary | the serpent in the bay, the Sleeper, the eye, a dragon to come | kills outright unless you are ready | one power each that nothing else gives |

The rewards column is a proposal until a duel has been played with it.

## The wizard record

Every wizard, yours or the rival's, is one record with the same fields: an id, a body that flies and a body that walks, the forms it has earned, its health, and the source of its commands. Your commands come from your hands. The rival's come from a bot that fills in the same command object. Nothing else may tell the two apart.

Health belongs to the wizard and carries across every form. A hit takes health. Nothing between wizards kills in one touch.

## Rules that hold

- Nothing kills you without a warning you could have read.
- The game stays as beautiful as it is. A new creature ships at the quality of the horse and the bird, or it does not ship.
- Without the hunt, today's game stays identical in state and in pixels. `tools/hunt-parity.mjs` checks it.
- The hunt stays behind the title's Hunt button until a duel is fun. Then it becomes the game.

## What this replaces

- The Follower and the Gleaner go. The rival does their job, which is to make sure no form is safe. The Gleaner went with box B. The Follower still walks where there is no rival.
- Box B (`?hunt=b`) is gone, now that the duel has landed. Its rule is kept only as the other arm of the bots' study (`tools/hunt-model/table.js`).
- The plan's three decisions are settled. This becomes the game. The person is the wizard. A catch costs health, and a defeat costs the run.

## Playing against a person, later

Not built now. Two facts shape what is built now so that it stays possible:

- The rival sits in a seat that takes commands. A person's commands can replace the bot's.
- The ground the simulation walks on is read back from the graphics card around the camera. Two machines will not agree on it tick for tick. One machine will have to hold the truth and the other follow.

## Build order

Each step is one PR with its own check.

1. **The Hunt mode.** Done in PR 5.
2. **The air duel.** A rival bird with health, driven by a bot through the same commands as the player. Strikes cost health. Someone wins. Built behind `?hunt=a&duel=1`: the fight is `src/hunt/duel.js`, who sits in each seat is `src/hunt/duel-seats.js`, every number is in `src/hunt/duel-tune.js`, the rival's body is your bird's in another coat (`OtherBird` in `src/render/bird.js`), and `tools/duel-check.mjs` judges it. How a blow lands (a spark and a sound on every hit, a short stop on the heaviest, from `heavy` in the tune) and the rival's marks (threads from its wingtips, a ring for its tell and one for its swing) are `src/hunt/feel.js`, drawn by `src/render/effects.js` and judged by `tools/duel-feel.mjs`. The view leans to keep the rival in the picture without taking control (`frame()` in `src/sim/camera.js`, judged by `tools/fight-camera.mjs`), and gives way to look-back. `tools/fight-strips.mjs` makes strips of the frames round a blow and films a fight. Not yet played by a person.
3. **The rival on the ground.** It lands, changes form and fights there. The wizard on foot gets an attack.
4. **Tiers and rewards.** The table above in code. Health for animal attacks. Levels.
5. **Spells.** One for the wizard on foot, one in the air.
6. **A legendary fight.** The serpent or the Sleeper as something both wizards want.
7. **A dragon.** Built in Blender through the pipeline that made the horse and the bird.

Steps 2 and 3 answer whether fighting here is fun. If it is not, steps 4 to 7 wait.
