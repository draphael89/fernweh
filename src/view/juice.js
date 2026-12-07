// @ts-check
// How things feel, in the view only (docs/calling.md): nothing here is read by the simulation.
// A knock shakes the eye (trauma, squared, from smooth seeded noise, with a little roll); a
// ring, a leap into the air or a landing opens or closes the lens for a moment; the tailwind
// widens it slowly; and what happened is passed on to the particles. Calm mode keeps the
// particles and the light and takes away every movement of the eye.
import { noise3 } from '../core/rng.js';
import { V, clamp, damp, smoothstep } from '../core/math.js';

/** @typedef {import('../types/events.d.ts').EffectCueHandler} EffectCueHandler */
/** @typedef {import('../types/events.d.ts').EffectCueName} EffectCueName */
/** @typedef {import('../types/events.d.ts').JuiceEventMap} JuiceEventMap */
/** @typedef {import('../types/events.d.ts').JuiceEventName} JuiceEventName */

const FADE = 1.35;            // how fast trauma wears off, per second
const SPRING = 11;            // the lens kick's own frequency
const DAMPING = 0.8;
const RING = 0.75;            // seconds a ring takes to cross the picture
const TURN = { yaw: 0.03, pitch: 0.024, roll: 0.055, shift: 0.22 };   // at full trauma

/**
 * @param {{ calm?: boolean, onCue?: EffectCueHandler | null }} [opts]
 */
export function createJuice({ calm = false, onCue = null } = {}) {
  let time = 0, trauma = 0, kick = 0, kickSpeed = 0, wide = 0, flow = 0, shapedAt = -9;
  let warp = 0, ringAge = 9, ringPower = 0;
  /** @type {any} */
  let body = null;
  // A ring sent out through the picture from the point a run is heading for.
  /** @param {number} power */
  const ring = (power) => { ringAge = 0; ringPower = Math.min(1, power); };

  // One knock to the eye. Knocks add up, but never past what stays readable.
  /** @param {number} amount */
  const knock = (amount) => { trauma = Math.min(0.85, trauma + amount); };
  // One kick of the lens, peaking near `amount` radians a tenth of a second from now.
  /** @param {number} amount */
  const widen = (amount) => { kickSpeed = clamp(kickSpeed + amount * SPRING * 2.45, -2.6, 2.6); };

  /** @param {EffectCueName} name @param {Record<string, any>} [data] */
  function tell(name, data = {}) {
    const b = body;
    if (!b || !onCue) return;
    onCue(name, {
      x: b.x, y: b.y, z: b.z, yaw: b.form === 'human' ? b.heading : b.yaw, speed: b.speed, form: b.form,
      surface: data.surface, strength: data.strength, side: data.side, step: data.step, leg: data.leg, flow,
      what: data.what, through: data.through, at: data.what ? [data.x, data.y, data.z] : null, size: data.r,
      colour: data.colour, deflected: data.deflected, reach: data.reach, crimson: data.crimson,
    });
  }

  // Taking off and landing are each told twice (the change of shape, and perhaps the motion).
  /** @param {'takeoff' | 'landing'} name */
  function shape(name) {
    if (time - shapedAt < 0.5) return;
    shapedAt = time;
    if (name === 'takeoff') {
      widen(0.075);
      knock(0.2);
    } else {
      widen(-0.045);
      knock(0.3);
    }
    tell(name);
  }

  const juice = {
    calm,
    enabled: true,
    // Current amplitudes, for judging.
    get shake() { return this.enabled && !this.calm ? trauma * trauma : 0; },
    get kick() { return this.enabled && !this.calm ? kick : 0; },
    // How far a run on hooves bends the picture, 0..1 and never quite 1; and the ring going
    // out through it as [radius, width, power], in screen heights. Neither in calm mode.
    get warp() { return this.enabled && !this.calm ? warp : 0; },
    get ripple() {
      const t = ringAge / RING;
      return [0.04 + t * 1.25, 0.06 + t * 0.1, this.enabled && !this.calm && t < 1 ? ringPower * (1 - t) ** 1.6 : 0];
    },

    // Set down somewhere else at once: nothing of the old run stays in the picture.
    still() {
      warp = 0;
      ringAge = 9;
    },

    /**
     * @param {JuiceEventName | string} name
     * @param {Record<string, any>} [data]
     */
    event(name, data = {}) {
      if (!this.enabled) return;
      const s = data?.strength;
      switch (name) {
        case 'thud': {
          const k = clamp(s ?? 0.5);
          knock(0.32 + 0.45 * k);
          widen(-0.012 - 0.03 * k);
          tell('thud', data);
          break;
        }
        case 'splash': {
          const k = clamp(s ?? 0.5);
          if (body?.form !== 'human') {
            knock(0.18 + 0.3 * k);
            widen(-0.02 * k);
          }
          tell('splash', data);
          break;
        }
        case 'transform':
          shape(data.to === 'human' ? 'landing' : 'takeoff');
          break;
        case 'takeoff':
          shape('takeoff');
          break;
        case 'land':
          if (body?.form === 'human') {
            const k = clamp(s ?? 0.5);
            if (k > 0.2) knock(0.34 * k);
            if (time - shapedAt > 0.5) tell('land', data);
          } else shape('landing');
          break;
        case 'gate':
          widen(0.095);
          knock(0.24);
          tell('gate', data);
          break;
        case 'nearmiss': {
          const k = clamp(s ?? 0.6);
          knock(0.16 + 0.14 * k);
          widen(0.016 + 0.014 * k);
          tell('whip', data);
          break;
        }
        case 'roll':
          widen(0.018);
          tell('feathers', data);
          break;
        case 'launch': {
          const k = clamp(s ?? 1);
          widen(0.11 * k);
          knock(0.35 * k);
          tell('launch', data);
          break;
        }
        case 'visit':
          widen(0.045);
          tell('visit', data);
          break;
        case 'constellation':
          widen(0.06);
          knock(0.14);
          tell('constellation', data);
          break;
        case 'chime':
          widen(0.012);
          tell('chime', data);
          break;
        case 'light':
          tell('light', data);
          break;
        case 'break':
          if ((data.value ?? 0) > 0.2 && body?.form !== 'human') tell('shed', data);
          break;
        case 'hoof':
          if ((data.speed ?? 0) > 12) tell('hoof', data);
          break;
        // The horse ran into something: through it with a jolt, or stopped by it, hard.
        case 'impact': {
          const k = clamp(s ?? 0.5);
          knock(data.through ? 0.2 + 0.3 * k : 0.42 + 0.43 * k);
          widen(data.through ? -0.012 - 0.02 * k : -0.04 - 0.06 * k);
          ring(data.through ? 0.25 + 0.35 * k : 0.6 + 0.4 * k);
          tell('impact', data);
          break;
        }
        // Another doubling of its pace: the view leaps open.
        case 'surge':
          widen(0.05 + 0.012 * Math.min(data.step ?? 1, 6));
          knock(0.12);
          ring(0.55 + 0.08 * Math.min(data.step ?? 1, 5));
          tell('surge', data);
          break;
        case 'slingshot': {
          const k = clamp(s ?? 0.8);
          widen(0.085 * k);
          knock(0.18 * k);
          ring(0.45 * k);
          tell('slingshot', data);
          break;
        }
        case 'slopeSurf': {
          const k = clamp(s ?? 0.7);
          widen(0.055 * k);
          knock(0.16 * k);
          ring(0.35 * k);
          tell('surge', { ...data, step: 1 });
          break;
        }
        case 'worldEcho':
          widen(0.025);
          tell('worldEcho', data);
          break;
        case 'skybolt':
          widen(0.03);
          knock(0.1);
          tell('skybolt', data);
          break;
        case 'parry':
          widen(data.deflected ? 0.065 : 0.028);
          knock(data.deflected ? 0.32 : 0.1);
          if (data.deflected) ring(0.55);
          tell('parry', data);
          break;
        case 'perfectDodge':
          widen(0.055);
          knock(0.18);
          ring(0.4);
          tell('perfectDodge', data);
          break;
        case 'groundSlash':
          widen(0.022);
          knock(0.14);
          tell('groundSlash', data);
          break;
        case 'victory':
          widen(0.08);
          knock(0.3);
          ring(0.7);
          tell('victory', data);
          break;
        case 'caught':
          knock(0.7);
          break;
        // The land itself broken, somewhere off: the eye is knocked and nothing leaves the body.
        case 'cleave':
          knock(0.5 * (s ?? 1));
          if (!data.landing) widen(0.05 * (s ?? 1));
          break;
        default:
          break;
      }
    },

    // View time. `now` is the traveller's body after this tick, `tailwind` the flow value.
    /** @param {number} dt @param {any} now @param {number} [tailwind] */
    update(dt, now, tailwind = 0) {
      body = now;
      if (!this.enabled) {
        trauma = kick = kickSpeed = wide = flow = warp = 0;
        ringAge = 9;
        return;
      }
      time += dt;
      ringAge += dt;
      // Past a flat gallop the picture bends, more for each doubling of the pace.
      const run = now && now.form === 'human' ? now.run || 0 : 0;
      warp = damp(warp, Math.min(0.92, Math.max(0, run - 0.25) / 5.4), 2.2, dt);
      flow = tailwind;
      trauma = Math.max(0, trauma - FADE * dt);
      kickSpeed += (-SPRING * SPRING * kick - 2 * DAMPING * SPRING * kickSpeed) * dt;
      kick += kickSpeed * dt;
      // The tailwind opens the view a little, slowly, and only while there is pace to show.
      const pace = !now ? 0 : now.form === 'human' ? smoothstep(8, 17, now.speed) : smoothstep(28, 62, now.speed);
      wide = damp(wide, this.calm ? 0 : tailwind * pace * 0.08, 1.4, dt);
    },

    // The eye as drawn. Pure: asking again between ticks gives the same answer, and the
    // camera the simulation keeps is never touched.
    /** @param {any} eye */
    apply(eye) {
      if (!this.enabled || this.calm) return eye;
      const s = trauma * trauma;
      const fov = eye.fov + kick + wide;
      if (s < 1e-4) return Math.abs(fov - eye.fov) < 1e-5 ? eye : { ...eye, fov };
      const yaw = noise3(time * 13, 0.37, 0.71, 11) * TURN.yaw * s * 1.6;
      const pitch = noise3(0.19, time * 14.5, 0.53, 23) * TURN.pitch * s * 1.6;
      const roll = noise3(0.83, 0.29, time * 10.5, 37) * TURN.roll * s * 1.6;
      const forward = V.norm(V.mad(V.mad(eye.forward, eye.right, yaw), eye.up, pitch));
      const level = V.norm(V.cross(forward, eye.up));
      const over = V.cross(level, forward);
      const c = Math.cos(roll), n = Math.sin(roll);
      const right = V.sub(V.scale(level, c), V.scale(over, n));
      const up = V.add(V.scale(over, c), V.scale(level, n));
      const shift = TURN.shift * s;
      const pos = V.mad(V.mad(eye.pos, eye.right, noise3(time * 9, 0.11, 0.47, 41) * shift), eye.up, noise3(0.61, time * 11, 0.23, 43) * shift);
      return { ...eye, pos, forward, right, up, fov };
    },
  };
  return juice;
}
