// Unbound: the mode that holds the god powers and the fighting (docs/unbound.md). ?unbound=1.
//
// This is its one composition root. src/main.js makes it once, hands it the game whole, and
// calls the handful of hooks at the foot of this file; nothing else of the game knows Unbound is
// there. Here the shared services are made (src/unbound/services/) and then the seven tracks,
// each a module of its own with the same shape, each handed the same services. A track adds to
// the mode by editing its own files only: this file, like src/main.js, is not theirs to change.
//
// A track module exports create(S) and returns any of:
//   name                         for messages
//   input(cmd, dt) -> cmd        before the body moves: read keys, change what the body is asked to do
//   step(dt)                     after the body and the living world have moved: the track's own tick
//   after(dt)                    after every track's step: for what must see the others' work
//   aim(opts, dt)                before the camera is placed: what it softly keeps in view, never a lock.
//                                opts.focus = { x, y, z } on the ground, opts.foe = { pos, phase } on the wing
//   eye(eye, alpha, dt)          the eye a frame is drawn from, to push or widen (never to take over)
//   view(picture, alpha, dt)     what a frame is drawn with: add to it, never take from it. Called in
//                                play and under a photograph (picture.playing says which), not on the title.
//                                picture.uniforms and picture.final are the track's own for the call
//   prompt() -> string | null    a line to say this tick
//   busy() -> boolean            true while the track has the player's aim (the blade stays sheathed)
//   begin()                      play has begun
//   renderers { solids, veils, overlays }   things to draw, given to the renderer once (docs/unbound.md)
//   check                        debug handles for the track's own check (tools/unbound/<track>.mjs)
//   dispose()
import { createTime } from './services/time.js';
import { createBus } from './services/bus.js';
import { createKeys } from './services/keys.js';
import { createHud } from './services/hud.js';
import { createTerrain } from './services/terrain.js';
import { createFx } from './services/fx.js';
import { createAudio } from './services/audio.js';
import { createCombat } from './services/combat.js';
import { createPlayer } from './services/player.js';
import { createBlast } from './services/blast.js';
import * as controls from './controls/index.js';
import * as combatTrack from './combat/index.js';
import * as spells from './spells/index.js';
import * as fxTrack from './fx/index.js';
import * as world from './world/index.js';
import * as beasts from './beasts/index.js';
import * as living from './living/index.js';

// The order the tracks are made and stepped in. Controls first: it changes the body the others read.
const TRACKS = { controls, combat: combatTrack, spells, fx: fxTrack, world, beasts, living };

/** @param {any} game everything src/main.js is made of (its createUnbound call lists it) */
export async function createUnbound(game) {
  // The wizard on foot is drawn with the game's own figure, fetched before anyone can shift.
  await game.creatureView.loadWizard();

  const time = createTime({ seed: game.seed, calm: game.calm });
  const bus = createBus();
  const playing = () => game.getMode() === 'fly' && !game.getSheet();
  const keys = createKeys({ canvas: game.canvas, playing, bladeOut: () => !!game.spells?.out });
  const hud = createHud();
  const terrain = createTerrain({ game });
  const fx = createFx({ game, time, bus });
  const audio = createAudio({ game });
  const combat = createCombat({ game, time, bus, fx, audio });
  const player = createPlayer({ game, time, bus, combat, fx, terrain });
  const blast = createBlast({ game, time, bus, terrain, combat, fx, audio });
  /** @type {{ line: string, until: number } | null} */
  let said = null;

  /** The shared services: what every track is handed. docs/unbound.md gives each one's calls. */
  const S = {
    game, time, bus, keys, hud, terrain, fx, audio, combat, player, blast,
    life: game.living.life,
    /** A line said in the game's own voice at the foot of the picture, for some seconds. @param {string} line @param {number} [seconds] */
    say(line, seconds = 4) { if (line) said = { line, until: time.now + seconds }; },
    /** The same seeded chance for whoever asks by name. @param {string} name */
    rng: (name) => time.rng(name),
    /** The other tracks, by name, once all are made: for the few things one must ask of another. */
    tracks: /** @type {Record<string, any>} */ ({}),
  };

  const tracks = [];
  for (const [name, mod] of Object.entries(TRACKS)) {
    const made = (await mod.create(S)) || {};
    made.name = made.name || name;
    S.tracks[name] = made;
    tracks.push(made);
    for (const kind of /** @type {const} */ (['solids', 'veils', 'overlays'])) {
      for (const r of made.renderers?.[kind] ?? []) game.renderer[kind].push(r);
    }
  }
  // One failing track says so and the rest of the tick goes on.
  const each = (hook, ...args) => {
    for (const t of tracks) {
      if (!t[hook]) continue;
      try { t[hook](...args); } catch (e) { complain(t, hook, e); }
    }
  };
  const complained = new Set();
  function complain(t, hook, e) {
    const key = `${t.name}.${hook}`;
    if (complained.has(key)) return;
    complained.add(key);
    console.error(`unbound: ${key} failed (said once):`, e);
  }
  // What a track fed its shaders this frame (picture.uniforms, picture.final), put with what the
  // tracks before it fed. Whatever way a track wrote it, by adding to the bag it was handed or by
  // putting a bag of its own there, nothing an earlier track fed is lost. A name two tracks feed
  // can only be one of them at the shader, so that is said, once.
  /** @type {Map<string, string>} */
  const fedBy = new Map();
  function gather(into, bag, t, which) {
    if (!bag || typeof bag !== 'object') return;
    for (const name of Object.keys(bag)) {
      const key = `${which}.${name}`, first = fedBy.get(key);
      if (first === undefined) fedBy.set(key, t.name);
      else if (first !== t.name && name in into && !complained.has(key)) {
        complained.add(key);
        console.error(`unbound: ${first} and ${t.name} both feed picture.${which}.${name}: only the later reaches the shader (said once; docs/unbound.md, "Render seams")`);
      }
      into[name] = bag[name];
    }
  }

  let begun = false;
  return {
    services: S, tracks: S.tracks,

    // ---- the hooks src/main.js calls, in the order a tick and a frame call them
    // A tick that must not happen: the world is held (hitstop). Asked before anything moves.
    frozen: (_dt) => time.frozen(),
    // Asked by the loop once a frame: how much of real time to let through (slow motion).
    rate: () => time.rate(),
    // The player's hands for this tick, before the body moves.
    input(cmd, dt, _look) {
      // A page that is stepped by hand is in play from its first tick, with no title to leave.
      if (!begun) { begun = true; each('begin'); }
      time.advance(dt);
      keys.take();
      for (const t of tracks) {
        if (!t.input) continue;
        try { cmd = t.input(cmd, dt) ?? cmd; } catch (e) { complain(t, 'input', e); }
      }
      return player.input(cmd);
    },
    // What the camera is asked to do this tick.
    aim(opts, dt) { each('aim', opts, dt); },
    // The body and the living world have moved.
    after(dt) {
      const at = player.feet();
      combat.step(dt, at[0], at[2]);
      player.step(dt);
      each('step', dt);
      each('after', dt);
      fx.step(dt);
      keys.done();
      hud.show(playing());
    },
    // A line said with S.say() is news (a spell refused, and why) and is shown while it lasts;
    // under it, the first track with a standing line to say (which keys the body answers to).
    prompt() {
      if (said && time.now < said.until) return said.line;
      for (const t of tracks) {
        const line = t.prompt?.();
        if (line) return line;
      }
      return null;
    },
    // The eye a frame is drawn from.
    eye(eye, alpha, dt) { each('eye', eye, alpha, dt); },
    // What a frame is drawn with. The HUD is in the picture only in play: a photograph, a sheet
    // and the title have none of it (asked here, since no tick runs under a photograph). The
    // world of a photograph is the world of play held still, so everything else is drawn there as
    // it stood (alpha 1, as the game poses its own bodies for one); the title has none of the mode.
    //
    // Each track is handed two bags of its own for the call, picture.uniforms and picture.final,
    // and what it leaves in them is put with the rest: the renderer gets one of each for the
    // frame, with every track's values in it (gather(), above).
    view(picture, alpha, dt) {
      hud.show(playing());
      const uniforms = {}, final = {};
      if (game.getMode() !== 'title') {
        const a = picture.playing ? alpha : 1;
        player.view(picture, a);
        combat.view(picture);
        for (const t of tracks) {
          if (!t.view) continue;
          picture.uniforms = {};
          picture.final = {};
          try { t.view(picture, a, dt); } catch (e) { complain(t, 'view', e); }
          gather(uniforms, picture.uniforms, t, 'uniforms');
          gather(final, picture.final, t, 'final');
        }
      }
      picture.uniforms = uniforms;
      picture.final = final;
      fx.view(picture);
    },
    // True while a track has the player's aim: the sandbox's blade is not to be drawn.
    busy: () => player.fallen !== null || tracks.some((t) => t.busy?.()),
    // Play has begun (the title was left).
    begin() {
      if (begun) return;
      begun = true;
      each('begin');
    },
    dispose() {
      each('dispose');
      keys.dispose();
      hud.dispose();
    },
  };
}
