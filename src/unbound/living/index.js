// Track 7, living (docs/unbound.md, docs/unbound/living.md): a world that does things of its own.
//
// Storms that travel with the wind and strike the land; herds that bolt from a blast or a fight
// and gather again; and a director that paces what happens as calm, omen, spectacle and
// aftermath, and says each in a line. Whatever of it breaks the land or hurts anything goes
// through S.blast() and S.terrain, nothing of it lands without a warning that could be read
// (hazards.js), and none of it falls on held ground.
//
//   K   call a storm down here, now; under one, its lightning on yourself
//   ;   the almanac of what is abroad, shown or put away
import { createHelp } from './help.js';
import { createHazards } from './hazards.js';
import { createVoice } from './voice.js';
import { createStorms } from './storm.js';
import { createAnimals } from './animals.js';
import { createDirector } from './director.js';
import { SkyMass } from './skymass.js';

/** @param {any} S the shared services */
export function create(S) {
  const { game, keys } = S;
  const help = createHelp(S);
  const hazards = createHazards(S, help);
  const voice = createVoice(S, help);
  const storms = createStorms(S, help, hazards, voice);
  const animals = createAnimals(S);
  const skymass = new SkyMass(game.gl, game.renderer);
  const rng = S.rng('living');

  // ---- the acts the director chooses among
  /** @type {any} */
  let coming = null;
  const stormAct = {
    name: 'storm', weight: 3,
    // Never two that can strike at once.
    can: () => storms.heavy().length === 0,
    at: () => (coming ? [coming.x, coming.z] : null),
    omen() {
      const me = help.me();
      coming = storms.brew({ toward: [me[0], me[2]], out: rng.range(3700, 4300), aside: rng.range(-450, 450), grown: 0.25 });
      voice.say(`A storm is building in the ${help.toward(coming.x, coming.z)}`);
      return Math.max(18, (help.far(coming.x, coming.z) - coming.r * 1.25) / coming.speed);
    },
    hurry() { if (coming && coming.phase === 'gathering') coming.t = Math.max(coming.t, storms.STORM.gather - 6); },
    // K: whatever storm was abroad is sent away, and one is born over the caller.
    call() {
      for (const c of storms.heavy()) storms.dismiss(c);
      coming = storms.brew({ near: true });
    },
    begin(called = false) {
      const me = help.me();
      if (!called) voice.say(storms.over(me[0], me[2]) > 0.05 ? 'The storm is on you' : `The storm breaks in the ${help.toward(coming.x, coming.z)}`);
      return 240;
    },
    done: () => !coming || coming.gone || coming.phase === 'passing' || help.far(coming.x, coming.z) > coming.r * 2.4,
    end() {
      const t = storms.tally;
      voice.say(coming && !coming.gone ? `The storm moves off to the ${help.toward(coming.x + help.BREEZE[0] * 6000, coming.z + help.BREEZE[1] * 6000)}` : 'The storm has blown itself out');
      if (t.lit > 0) voice.say('Its fire is still in the trees');
      // What is left of it throws nothing more: the calm that follows is a calm.
      storms.dismiss(coming, storms.STORM.fade);
      coming = null;
      return 26;
    },
  };
  const director = createDirector(S, hazards, voice, [stormAct]);

  // Said as the key card says its other rows: a capital, and short enough for one line of it.
  keys.bind('living-call', { codes: ['KeyK'], owner: 'living', says: 'Call a storm, or its bolt' });
  keys.bind('living-almanac', { codes: ['Semicolon'], owner: 'living', says: 'What is abroad' });
  const WHY = { none: 'The storm is not yet ripe', soon: 'The sky gathers itself', safe: 'The sky passes you over', held: 'The sky will not strike this ground' };
  keys.on('living-call', () => {
    const me = help.me();
    hazards.rules.asked = true;
    // Under a storm that can strike, it answers the caller. Otherwise one is called down here.
    if (storms.heavy().length && storms.over(me[0], me[2]) > 0.3) {
      const got = storms.answer();
      if (typeof got === 'string') voice.say(WHY[got], { now: true, keep: 3 });
    } else if (director.call('storm')) voice.say('The sky darkens at your call', { now: true, keep: 3 });
  });
  keys.on('living-almanac', () => { voice.toggle(); });

  // What is abroad, for the almanac: the nearest things first.
  const abroad = () => [...storms.abroad()];

  return {
    name: 'living',
    begin() {
      // The sky is sent from here now: the game's own director keeps its herds and its packs,
      // and brews no storm and drops no star of its own.
      game.living.rule({ sky: true });
      // Held ground does not burn.
      game.living.fire.held = help.heldFor();
      // And there is weather on the horizon from the first frame: a storm that will pass well to one side.
      const me = help.me(), side = rng.sign();
      storms.brew({ toward: [me[0], me[2]], out: 8200, aside: side * rng.range(5200, 6100), grown: 1, strength: 0.9, quiet: true });
    },
    step(dt) {
      help.step();
      animals.step();
      director.step(dt);
      storms.step(dt);
      hazards.step(dt);
      voice.step(dt, abroad());
    },
    view(_picture, _alpha, _dt) {
      skymass.set(storms.masses());
    },
    renderers: { veils: [skymass] },
    check: { help, hazards, voice, storms, animals, director, skymass, abroad },
    dispose() {
      voice.dispose();
      skymass.free();
      game.living.fire.held = null;
    },
  };
}
