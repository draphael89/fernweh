// @ts-check
// Centralized simulation-to-view/audio/UI event routers extracted from src/main.js.
import { clamp, smoothstep, TAU } from '../core/math.js';

/** @type {Record<string, [number, number, number]>} */
const HOOF_DUST = {
  sand: [0.62, 0.5, 0.33],
  snow: [0.9, 0.93, 0.97],
  rock: [0.36, 0.33, 0.3],
  forest: [0.14, 0.1, 0.05],
  grass: [0.2, 0.25, 0.07],
};

/**
 * @param {{
 *   land: any,
 *   flight: any,
 *   camera: any,
 *   traveller: any,
 *   plants: any,
 *   mystery: any,
 *   effects: any,
 *   juice: any,
 *   audio: any,
 *   ui: any,
 *   gates: { count: number, since: number },
 *   chance: import('../types/core.d.ts').Rng,
 *   getMode: () => string,
 *   getSheet: () => string | null,
 *   pushHappened: (name: string, data: any) => void,
 *   addFlash: (amount: number) => void,
 *   onTransform: (data: any) => void,
 *   onSplash: (data: any) => void,
 *   wakeElsewhere: (by: string) => void,
 * }} deps
 */
export function createEventRouter({
  land, flight, camera, traveller, plants, mystery, effects, juice, audio, ui,
  gates, chance, getMode, getSheet, pushHappened, addFlash, onTransform, onSplash, wakeElsewhere,
}) {
  const isSeen = () => getMode() === 'fly' && !getSheet();

  // What the places and their signs did.
  /** @param {string} name @param {any} [data] */
  function called(name, data = {}) {
    juice.event(name, data);
    pushHappened(name, data);
    if (isSeen()) ui.call?.(name, data);
    audio.event(name, data);
  }

  /** @param {string} name @param {any} [data] */
  function handle(name, data = {}) {
    pushHappened(name, data);
    // The Choir already has three spatial voices and a visible reveal. The
    // sighting is in the dive chart without an achievement flash across it.
    if (name === 'discover' && data.quiet) return;
    juice.event(name, data);
    if (name === 'whale') {
      // The old singer is where it sounds: left, right, or muffled behind.
      const cam = camera.sample(1), p = traveller.body().pos;
      const dx = data.x - p[0], dz = data.z - p[2], d = Math.hypot(dx, dz) || 1;
      data = { ...data, pan: (dx * cam.right[0] + dz * cam.right[2]) / d, behind: clamp(-(dx * cam.forward[0] + dz * cam.forward[2]) / d) };
    }
    if (name === 'gate') {
      flight.surge();
      gates.count = gates.since < 14 ? gates.count + 1 : 1;
      gates.since = 0;
      addFlash(0.12);
      ui.gate(gates.count);
      audio.event('gate', { index: gates.count - 1 });
      return;
    }
    if (name === 'discover') {
      addFlash(0.2);
      ui.discover(data);
    }
    audio.event(name, data);
  }

  // A hoof strikes: heard, and answered by the ground it struck.
  /** @param {{ leg: string, speed: number, surface: string, gait?: string }} data */
  function hoof({ leg, speed, surface, gait }) {
    audio.event('hoof', { speed, surface, gait });
    const w = traveller.walker.state;
    const fore = leg.endsWith('F') ? 0.68 : -0.62, side = leg.startsWith('L') ? -0.24 : 0.24;
    const fx = Math.sin(w.heading), fz = -Math.cos(w.heading);
    const at = [w.x + fx * fore - fz * side, Math.max(w.y, surface === 'water' ? 0 : -9) + 0.05, w.z + fz * fore + fx * side];
    const wet = surface === 'water';
    if (!wet && speed < 5) return;
    if (juice.enabled && effects.juicy && speed > 12) return; // juice throws its own at a gallop
    const dust = HOOF_DUST[surface] || [0.8, 0.86, 0.92];
    const many = wet ? 5 + Math.min(14, speed * 0.9) : Math.min(7, speed * 0.4);
    for (let i = 0; i < many; i++) {
      const a = chance() * TAU, out = 0.4 + chance() * (wet ? 2.2 : 1.4);
      const v = [Math.cos(a) * out + fx * speed * 0.16, 1 + chance() * (wet ? 3.8 : 2.4), Math.sin(a) * out + fz * speed * 0.16];
      effects.emit([...at], v, wet ? [0.86, 0.92, 0.98] : dust, wet ? 0.03 + chance() * 0.09 : 0.02 + chance() * 0.05, 0.35 + chance() * 0.6, wet ? 1.4 : 0);
    }
  }

  // The horse ran into something. A tree that gave way is down; the rest is felt and heard.
  /** @param {any} data */
  function struck(data) {
    if (data.through && data.what === 'tree') plants.fell(data.x, data.z);
    audio.event('thud', { strength: 0.35 + 0.65 * data.strength });
    if (data.what === 'tree') audio.event('land', { surface: 'forest', strength: 0.5 + 0.5 * data.strength });
    addFlash(data.through ? 0 : 0.1 * data.strength);
  }

  // What the traveller did this tick, for the ears and the words.
  /** @param {string} name @param {any} [data] */
  function travel(name, data = {}) {
    juice.event(name, data);
    pushHappened(name, data);
    switch (name) {
      case 'refuse':
        ui.toast(data.why);
        return;
      case 'relocate':
        wakeElsewhere(data.by);
        return;
      case 'transform':
        onTransform(data);
        break;
      case 'splash':
        onSplash(data);
        audio.event('splash', data);
        return;
      case 'hoof':
        hoof(data);
        return;
      case 'impact':
        struck(data);
        return;
      case 'surge':
        // Each doubling rings a step higher; the fourth is the speed of sound.
        audio.event('chime', { step: data.step });
        if (data.step >= 2) audio.event('gate', { index: data.step });
        if (data.step === 4) ui.toast('Faster than sound');
        return;
      case 'read':
        mystery.reading(traveller.body());
        return;
      case 'caught':
        mystery.dismiss();
        break;
      default:
        break;
    }
    audio.event(name, data);
  }

  // What the other thing did.
  /** @param {string} name @param {any} data */
  function mysterious(name, data) {
    const seen = isSeen();
    switch (name) {
      case 'taken':
        traveller.seize('eye');
        return;
      case 'note':
        if (seen) ui.toast(data.text);
        return;
      case 'wake':
        ui.wake(data.text);
        return;
      case 'sign':
        if (seen) ui.witness(data, data.label);
        return;
      case 'gaze':
        ui.warn('It is looking for you');
        break;
      case 'glyph':
        traveller.walker.hold('read', 2.4);
        ui.witness(data, data.label);
        break;
      case 'figure':
        addFlash(0.18);
        ui.witness(data, data.label);
        break;
      default:
        break;
    }
    audio.event(name, data);
  }

  // What the giant did: told, felt in the ground and heard.
  /** @param {string} name @param {any} [data] */
  function giant(name, data = {}) {
    const seen = isSeen();
    // Heard from where it is: how far, to which side, and whether the foot fell in water.
    const here = traveller.body().pos, eye = camera.sample(1);
    const dx = (data.x ?? here[0]) - here[0], dz = (data.z ?? here[2]) - here[2], flat = Math.hypot(dx, dz) || 1;
    audio.event('giant', {
      ...data, what: name, distance: Math.hypot(flat, (data.y ?? here[1]) - here[1]),
      pan: (dx * eye.right[0] + dz * eye.right[2]) / flat,
      wet: name === 'step' && land.heightAt(data.x, data.z) < 0,
    });
    if (name === 'clue' || name === 'wake') {
      addFlash(0.18);
      if (seen) ui.witness(data, data.label);
    }
    if (name === 'stir' && seen) ui.toast('Something stirs');
    if (name === 'step') {
      // A footfall shakes you less the further off you are; past 1.8 km not at all.
      const me = traveller.body(), near = 1 - smoothstep(250, 1800, Math.hypot(data.x - me.x, data.z - me.z));
      if (near > 0.02) juice.event('thud', { strength: (data.strength ?? 1) * near * 0.7 });
    }
  }

  return { called, handle, travel, mysterious, giant };
}
