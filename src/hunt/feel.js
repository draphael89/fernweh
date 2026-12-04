// What a strike, a miss, a wound and being found feel like (?hunt only). View and sound,
// except the short pause on contact and where a struck body comes to rest.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, V } from '../core/math.js';

const COAT = {
  deer: [0.42, 0.24, 0.1], hare: [0.5, 0.4, 0.26], wolf: [0.28, 0.28, 0.3], bear: [0.14, 0.09, 0.05], aurochs: [0.18, 0.12, 0.07],
  eagle: [0.3, 0.2, 0.1], raven: [0.04, 0.04, 0.06], flamingo: [0.92, 0.45, 0.52], fish: [0.72, 0.84, 0.95], follower: [0.07, 0.02, 0.12], person: [0.3, 0.05, 0.04],
  // The other wizard sheds the colour of its own health bar, so a blow on it is not taken for one on you.
  wizard: [1.0, 0.62, 0.53],
};
const FLIGHT = 0.55;     // seconds a struck body is off its feet

export function createFeel({ seed, effects, juice, audio, life, land, calm }) {
  const rng = createRng(hashInts(seed, 0xfee1));
  let stop = 0, flash = 0, dustIn = 0, chewIn = 0, shadeIn = 0;
  const thrown = new Map();          // creature id -> { vx, vy, vz, t, lift }
  const stats = { hits: 0, swings: 0, glances: 0, stopMs: 0, flash: 0, lastHit: null, lift: 0 };

  // `drift` is how the struck thing was moving: flecks from a bird on the wing go on with it for a
  // moment, or they are left behind before anyone has seen them.
  function burst(at, colour, n, speed, size = 0.07, drift = [0, 0, 0]) {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u), k = speed * (0.35 + rng());
      effects.emit([at[0], at[1] + 0.3, at[2]], [Math.cos(a) * r * k + drift[0], Math.abs(u) * k * 0.8 + 1 + drift[1], Math.sin(a) * r * k + drift[2]], colour, size * (0.5 + rng()), 0.5 + rng() * 0.8, 1.1);
    }
  }
  const heard = (name, me, x, z) => {
    const dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz);
    audio.event(name, { distance: d, pan: d > 1 ? clamp((dx * Math.cos(me.yaw) + dz * Math.sin(me.yaw)) / d, -1, 1) : 0 });
  };

  return {
    stats,
    // True while the world holds still on a contact.
    frozen(dt) {
      if (stop <= 0) return false;
      stop -= dt;
      return true;
    },
    // The reach, heard and seen the tick the hand moves.
    swing(me) {
      stats.swings++;
      audio.event('nearmiss', { side: 0, strength: 0.75 });
      const f = [Math.sin(me.yaw), -Math.cos(me.yaw)];
      for (let i = 0; i < 14; i++) {
        const s = rng() * 2 - 1;
        effects.emit([me.pos[0] + f[0] * 1.6 - f[1] * s * 1.8, me.pos[1] - 0.4 + rng() * 0.5, me.pos[2] + f[1] * 1.6 + f[0] * s * 1.8], [f[0] * me.speed * 0.8, -1, f[1] * me.speed * 0.8], [0.95, 0.97, 1.0], 0.05, 0.16, 0);
      }
    },
    hit(prey, me) {
      const heavy = clamp((prey.S.mass || 40) / 400, 0.15, 1);
      stop = 0.065 + 0.05 * heavy;
      stats.hits++;
      stats.stopMs = Math.round(stop * 1000);
      stats.lastHit = prey.sp;
      flash = calm ? 0.07 : 0.16;
      stats.flash = flash;
      juice.event('thud', { strength: 0.7 + 0.3 * heavy, surface: 'grass' });
      audio.event('thud', { strength: 0.6 + 0.4 * heavy });
      audio.event('kill', { distance: 0, pan: 0, sp: prey.sp });
      // Struck from the air the eye is far off: bigger flecks, or it reads as nothing.
      const far = clamp((me.pos[1] - prey.y) / 6, 0, 1);
      burst([prey.x, prey.y, prey.z], COAT[prey.coat] || COAT[prey.sp] || COAT.deer, Math.round(40 + 50 * heavy), 5 + 4 * heavy, prey.fleck || 0.09 + 0.14 * far, prey.drift);
      const v = Math.min(me.speed, 90) * (0.16 - 0.08 * heavy);
      thrown.set(prey.id, { vx: Math.sin(me.yaw) * v, vz: -Math.cos(me.yaw) * v, vy: 7.5 - 4 * heavy, t: 0 });
    },
    glance(prey) {
      stats.glances++;
      stop = 0.04;
      flash = calm ? 0.03 : 0.06;
      juice.event('thud', { strength: 0.35 });
      audio.event('thud', { strength: 0.35 });
      burst([prey.x, prey.y, prey.z], COAT[prey.coat] || COAT[prey.sp] || COAT.deer, 12, 3, prey.fleck, prey.drift);
    },
    // Something has been torn from you.
    torn(me, kind, drift) {
      stop = 0.1;
      flash = calm ? 0.08 : 0.22;
      juice.event('thud', { strength: 1 });
      audio.event('thud', { strength: 1 });
      audio.event('growl', { distance: 0, pan: 0 });
      burst(me.pos, COAT[kind] || COAT.person, 90, 6, 0.1, drift);
    },
    // A mouthful: flecks of what is being eaten, and a soft, wet knock.
    chew(dt, c) {
      chewIn -= dt;
      if (chewIn > 0 || !c) return;
      chewIn = 0.42;
      audio.event('thud', { strength: 0.14 });
      burst([c.x, c.y, c.z], COAT[c.sp] || COAT.deer, 7, 1.4, 0.06);
    },
    // The two with no body of their own yet: a column of motes where each one stands, dark for
    // what walks your path, pale for what walks up the wind. Ugly, but it can be seen coming.
    shade(dt, x, z, pale) {
      shadeIn -= dt;
      if (shadeIn > 0) return;
      shadeIn = 0.05;
      const g = Math.max(land.heightAt(x, z), 0);
      for (let i = 0; i < 4; i++) effects.emit([x + (rng() - 0.5) * 1.4, g + rng() * 5, z + (rng() - 0.5) * 1.4], [0, 0.4, 0], pale ? [0.9, 0.93, 1.0] : [0.09, 0.03, 0.16], pale ? 0.22 : 0.3, 0.45, 0);
    },
    change(me, kind) {
      burst(me.pos, COAT[kind] || [0.95, 0.9, 0.75], 70, 3.2);
      audio.event('transform', { to: 'human' });
    },
    called(sp, me, from) {
      heard({ wolf: 'howl', bear: 'roar', gleaner: 'chitter', follower: 'caw' }[sp] || 'cry', me, from.x, from.z);
    },
    update(dt, me) {
      flash = Math.max(0, flash - dt * 1.4);
      for (const [id, k] of thrown) {
        k.t += dt;
        if (k.t < FLIGHT) continue;
        // It comes down where it was seen to.
        const c = life.byId.get(id);
        if (c && !c.gone) {
          const x = c.x + k.vx * FLIGHT, z = c.z + k.vz * FLIGHT;
          if (land.heightAt(x, z) > -0.4 || c.S.realm === 'water') { c.x = c.px = x; c.z = c.pz = z; c.y = c.py = Math.max(land.heightAt(x, z), -1); }
          burst([c.x, c.y, c.z], [0.45, 0.37, 0.24], 16, 2.2);
        }
        thrown.delete(id);
      }
      // Anything running raises dust, so a herd reads as a smear and a hare as a stitch.
      dustIn -= dt;
      if (dustIn > 0) return;
      dustIn = 0.12;
      let n = 0;
      life.near(me.x, me.z, 420, (c) => {
        if (n > 28 || !c.alive || c.id === 0 || c.S.realm !== 'land' || c.speed < Math.max(4, c.S.trot * 1.2)) return;
        n++;
        const back = c.S.length * 0.5;
        effects.emit([c.x - Math.sin(c.heading) * back, c.y + 0.25, c.z + Math.cos(c.heading) * back], [0, 0.9 + rng(), 0], [0.66, 0.55, 0.36], 0.22 + rng() * 0.2, 1.1, 2.4);
      });
    },
    view(v) {
      v.flash = Math.max(v.flash, flash);
      if (!thrown.size) return;
      for (const o of v.creatures) {
        const k = thrown.get(o.id);
        if (!k) continue;
        const t = Math.min(k.t, FLIGHT);
        o.x += k.vx * t;
        o.z += k.vz * t;
        const lift = Math.max(0, k.vy * t - 13 * t * t);
        stats.lift = Math.max(stats.lift, lift);
        o.y += lift;
        o.pitch = t * 5;
        o.grounded = false;
      }
    },
  };
}
