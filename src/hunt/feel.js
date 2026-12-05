// What a strike, a miss, a wound and being found feel like (?hunt only). View and sound,
// except the short pause on contact and where a struck body comes to rest.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, V } from '../core/math.js';
import { SPARK } from '../render/effects.js';

const COAT = {
  deer: [0.42, 0.24, 0.1], hare: [0.5, 0.4, 0.26], wolf: [0.28, 0.28, 0.3], bear: [0.14, 0.09, 0.05], aurochs: [0.18, 0.12, 0.07],
  eagle: [0.3, 0.2, 0.1], raven: [0.04, 0.04, 0.06], flamingo: [0.92, 0.45, 0.52], fish: [0.72, 0.84, 0.95], follower: [0.04, 0.045, 0.06], person: [0.3, 0.05, 0.04],
  // The other wizard sheds the colour of its own health bar, so a blow on it is not taken for one on you.
  wizard: [1.0, 0.62, 0.53],
  // And you, struck by it, shed a cold pale blue: nothing of the other wizard's is cold.
  you: [0.4, 0.68, 1.0],
  // A golden parry spark for Perfect Deflect, and silver-gold for the player's own swing arc.
  gold: [1.0, 0.84, 0.34],
  silverGold: [1.0, 0.9, 0.6],
};
const FLIGHT = 0.55;     // seconds a struck body is off its feet

export function createFeel({ seed, effects, juice, audio, life, land, calm }) {
  const rng = createRng(hashInts(seed, 0xfee1));
  let stop = 0, flash = 0, dustIn = 0, chewIn = 0, shadeIn = 0, scentIn = 0, sightIn = 0;
  const thrown = new Map();          // creature id -> { vx, vy, vz, t, lift }
  const stats = { hits: 0, swings: 0, glances: 0, deflects: 0, stopMs: 0, flash: 0, lastHit: null, lift: 0 };
  // Between wizards (duel.js) a blow has a stop of its own, luck of its own, so that what it throws
  // moves nothing the hunt throws, and things to throw once the world moves again.
  const luck = createRng(hashInts(seed, 0xb10e));
  const mix = ([a, b], k) => a + (b - a) * k;
  let hold = 0, loose = [], lit = 0, told = null, shadePhase = 0;

  // `drift` is how the struck thing was moving: flecks from a bird on the wing go on with it for a
  // moment, or they are left behind before anyone has seen them.
  function burst(at, colour, n, speed, size = 0.07, drift = [0, 0, 0]) {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u), k = speed * (0.35 + rng());
      effects.emit([at[0], at[1] + 0.3, at[2]], [Math.cos(a) * r * k + drift[0], Math.abs(u) * k * 0.8 + 1 + drift[1], Math.sin(a) * r * k + drift[2]], colour, size * (0.5 + rng()), 0.5 + rng() * 0.8, 1.1);
    }
  }
  const spatial = (me, x, z) => {
    const dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz);
    return { distance: d, pan: d > 1 ? clamp((dx * Math.cos(me.yaw) + dz * Math.sin(me.yaw)) / d, -1, 1) : 0 };
  };
  const heard = (name, me, x, z, extra = {}) => {
    audio.event(name, { ...spatial(me, x, z), ...extra });
  };

  return {
    stats,
    // True while the world holds still on a contact.
    frozen(dt) {
      // A blow between wizards: while the world is held its light goes on, and nothing else does.
      if (hold > 1e-6) {
        hold -= dt;
        effects.flare(dt);
        return true;
      }
      if (loose.length) {
        for (const fly of loose) fly();
        loose = [];
      }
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
    // ---- Between wizards (duel.js). `T` is duel-tune.js, handed in with every call: this file is
    // loaded for any hunt and that one only for a fight.
    //
    // The blows that landed this tick, each { on: 0 you or 1 the rival, damage, glanced, clash, at: where
    // it landed, way: the way it was going, vel: how the one struck was moving }. A blow weighs what
    // it cost. Two in one tick are one knock, as hard as the harder, and each has its own light.
    blow(blows, T) {
      let weight = 0, still = 0;
      const isClash = blows.length > 1 || blows.some((b) => b.clash);
      for (const b of blows) {
        const w = clamp(b.damage / T.max), S = T.spark, tint = b.on ? COAT.wizard : COAT.you;
        weight = Math.max(weight, w);
        if (!b.glanced && b.damage >= T.heavy) still = Math.max(still, mix(T.stop, (b.damage - T.heavy) / (T.max - T.heavy)));
        // Light first, the tick it lands: a hot point where it landed and a star of rays thrown out
        // from it, both facing the eye. They stay where they are through any stop and then go on
        // with the one struck.
        const drift = V.scale(b.vel, S.carry), reach = mix(S.rays, w), size = mix(S.core[0], w);
        effects.ring('blow', b.at, null, drift, { from: reach * S.start, to: reach, life: mix(S.life, w), colour: tint, power: mix(S.power, w), heat: S.heat[0], disc: true, rays: 1, sudden: true, through: true });
        effects.ring('blow', b.at, null, drift, { from: size, to: size * S.core[1], life: mix(S.coreLife, w), colour: tint, power: mix(S.corePower, w), heat: S.heat[1], disc: true, sudden: true, through: true });
        // Then what it knocked loose: points of light and bits of the one struck, thrown out round
        // the way the blow went and on with them.
        loose.push(() => {
          const side = V.norm(V.cross(b.way, [0.3, 1, 0.2])), up = V.cross(side, b.way);
          const out = (speed) => {
            const a = luck() * Math.PI * 2, along = (luck() - 0.3) * 0.7, k = speed * (0.4 + luck());
            return [0, 1, 2].map((c) => drift[c] + (side[c] * Math.cos(a) + up[c] * Math.sin(a) + b.way[c] * along) * k);
          };
          const M = S.mote, K = S.fleck;
          for (let i = Math.round(mix(S.motes, w)); i > 0; i--) {
            const v = out(mix(M.speed, w));
            effects.bit(SPARK, b.at[0], b.at[1], b.at[2], v[0], v[1], v[2], mix(M.size, luck()), mix(M.life, luck()), tint, 1, M.drag, M.fall, 0, M.glow);
          }
          for (let i = Math.round(mix(S.flecks, w)); i > 0; i--) {
            effects.emit([...b.at], out(mix(K.speed, w)), tint, K.size[b.on] * (0.5 + luck()), mix(K.life, luck()), K.grow);
          }
        });
      }
      if (!blows.length) return;
      // One knock for the tick: felt in the eye as hard as it was, and heard with dedicated duel events.
      juice.event('thud', { strength: weight });
      audio.event('thud', { strength: mix(T.thump, weight) });
      if (isClash) {
        audio.event('duelClash', { strength: weight, distance: 0, pan: 0 });
      } else {
        const clean = blows.filter((b) => !b.glanced);
        const primary = clean[0] || blows[0];
        audio.event('duelHit', { strength: weight, on: primary.on, glanced: !clean.length, distance: (1 - weight) * T.cry, pan: 0 });
      }
      const lift = mix(T.flash, weight) * (calm ? T.calm : 1);
      flash = Math.max(flash, lift);
      hold = Math.max(hold, still);
      Object.assign(stats, { blows: (stats.blows || 0) + blows.length, blow: { weight, stopMs: Math.round(still * 1000), flash: lift, calm: !!calm } });
      // With no stop there is nothing to wait for.
      if (hold <= 0) {
        for (const fly of loose) fly();
        loose = [];
      }
    },
    // Perfect Deflect: golden counter-parry burst, brief crisp hitstop, and crystalline chime.
    deflect(at, way, vel, T, by = 0) {
      const S = T.spark, drift = V.scale(vel, S.carry);
      stats.deflects = (stats.deflects || 0) + 1;
      effects.ring('deflect', at, way, drift, { from: 0.9, to: 5.4, life: 0.34, band: 0.25, colour: COAT.gold, power: 1.35, heat: 3.4, sudden: true, through: true });
      effects.ring('blow', at, null, drift, { from: 1.2, to: 3.6, life: 0.24, colour: COAT.gold, power: 1.3, heat: 5.2, disc: true, rays: 1, sudden: true, through: true });
      loose.push(() => {
        const side = V.norm(V.cross(way, [0.3, 1, 0.2])), up = V.cross(side, way);
        const M = S.mote;
        for (let i = 0; i < 20; i++) {
          const a = luck() * Math.PI * 2, along = (luck() - 0.2) * 0.6, k = mix(M.speed, 0.9) * (0.45 + luck());
          const v = [0, 1, 2].map((c) => drift[c] + (side[c] * Math.cos(a) + up[c] * Math.sin(a) + way[c] * along) * k);
          effects.bit(SPARK, at[0], at[1], at[2], v[0], v[1], v[2], mix(M.size, luck()) * 1.15, mix(M.life, luck()), COAT.gold, 1, M.drag, M.fall * 0.6, 0, M.glow * 1.2);
        }
      });
      juice.event('thud', { strength: 0.55 });
      audio.event('duelDeflect', { strength: 1, by, distance: 0, pan: 0 });
      const lift = (T.deflectFlash ?? 0.055) * (calm ? T.calm : 1);
      flash = Math.max(flash, lift);
      hold = Math.max(hold, T.deflectStop ?? 0.065);
      if (hold <= 0) {
        for (const fly of loose) fly();
        loose = [];
      }
    },
    // Dedicated air-duel stoop tell whistle (replaces recycled crow 'caw').
    tell(me, from) {
      heard('duelTell', me, from.x, from.z, { strength: 1 });
    },
    // The other wizard's wingtips leave threads of its red in the air while a fight is on, brighter
    // while it stoops (`stooping`). Asked every tick, after it has moved: the ring of its tell, if
    // that is still closing, is kept about it wherever its stoop has taken it.
    wake(pose, bird, time, dt, stooping, T) {
      const L = T.trail;
      if (told && told.ring.live && told.ring.n === told.n) told.ring.at = [...pose.pos];
      else told = null;
      lit += ((stooping ? L.glow[1] : L.glow[0]) - lit) * Math.min(1, dt * L.ease);
      effects.thread(pose, bird, time, dt, { strength: lit, colour: T.coat.tip, life: L.life, reach: L.reach, every: L.every, keep: T.trailMax, width: L.width, far: L.far, heat: L.heat });
    },
    // It is coming: a wide ring of its red closes on it for as long as its tell lasts, stood across
    // the line from it to you (`gap` metres) and sized by that, so that it can be read from there.
    coming(at, toYou, gap, T) {
      const R = T.ring.tell;
      const ring = effects.ring('tell', at, toYou, [0, 0, 0], { from: Math.max(gap * R.from, R.least), to: R.to, life: T.tell, band: R.band, colour: T.coat.tip, power: R.power, heat: R.heat });
      told = { ring, n: ring.n };
    },
    // It strikes now: a small bright ring thrown out across its beak the tick its swing opens.
    striking(at, vel, face, T) {
      const R = T.ring.swing;
      effects.ring('swing', at, face, vel, { from: R.from, to: R.to, life: R.life, band: R.band, colour: T.coat.tip, power: R.power, heat: R.heat, sudden: true });
    },
    // Player strike arc ring (silver-gold, distinct tag so rival swing ring counts stay clean).
    playerSwing(at, vel, face, T) {
      const R = T?.ring?.swing || { from: 1.0, to: 4.0, life: 0.26, band: 0.28, power: 1.05, heat: 2.2 };
      effects.ring('playerSwing', at, face, vel, { from: R.from * 0.9, to: R.to * 0.95, life: R.life, band: R.band, colour: COAT.silverGold, power: R.power, heat: R.heat, sudden: true });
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
    // What walks your path: an eerie ground-hugging shadow-wisp cluster swirling low over your tracks.
    shade(dt, x, z) {
      shadeIn -= dt;
      shadePhase += dt * 2.4;
      if (shadeIn > 0) return;
      shadeIn = 0.065;
      const g = Math.max(land.heightAt(x, z), 0);
      // Swirling low dark tendrils hugging the ground, rather than a tall purple column.
      for (let i = 0; i < 3; i++) {
        const a = shadePhase + i * 2.094 + (rng() - 0.5) * 0.5;
        const rad = 0.45 + rng() * 1.15;
        const px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
        const py = g + 0.18 + rng() * 1.55;
        effects.emit([px, py, pz], [-Math.sin(a) * 0.8, 0.35 + rng() * 0.35, Math.cos(a) * 0.8], [0.022, 0.024, 0.036], 0.32 + rng() * 0.22, 0.65 + rng() * 0.35, 1.5);
      }
      // A single cold spectral core wisp gliding through the dark smoke.
      effects.bit(SPARK, x + (rng() - 0.5) * 0.6, g + 0.7 + rng() * 0.9, z + (rng() - 0.5) * 0.6,
        (rng() - 0.5) * 0.6, 0.45 + rng() * 0.35, (rng() - 0.5) * 0.6,
        0.11 + rng() * 0.07, 0.55 + rng() * 0.3, [0.16, 0.26, 0.34], 0.85, 0.8, -0.2, 0.2, 1.8);
    },
    // Wolf scent sense: wind-carried amber scent wisps rising from nearby prey and fresh carcasses.
    scent(dt, me) {
      scentIn -= dt;
      if (scentIn > 0) return;
      scentIn = 0.16;
      const wx = life.wind[0] * 2.2, wz = life.wind[1] * 2.2;
      let n = 0;
      life.near(me.x, me.z, 165, (c) => {
        if (n >= 10 || c.id === 0 || c.gone) return;
        const prey = c.alive && (c.sp === 'hare' || c.sp === 'deer' || c.sp === 'aurochs');
        const meat = !c.alive && c.meat > 0.05;
        if (!prey && !meat) return;
        n++;
        const col = meat ? [0.95, 0.42, 0.22] : [0.96, 0.76, 0.34];
        effects.emit([c.x + (rng() - 0.5) * 0.8, c.y + 0.5 + rng() * 0.6, c.z + (rng() - 0.5) * 0.8],
          [wx + (rng() - 0.5) * 0.5, 0.65 + rng() * 0.4, wz + (rng() - 0.5) * 0.5],
          col, 0.18 + rng() * 0.12, 1.3 + rng() * 0.5, 1.6);
      });
    },
    // Eagle far prey sense: subtle sunlit golden sight-glints over quarry up to 360 m below.
    eagleSense(dt, me) {
      sightIn -= dt;
      if (sightIn > 0) return;
      sightIn = 0.22;
      let n = 0;
      life.near(me.x, me.z, 360, (c) => {
        if (n >= 12 || !c.alive || c.id === 0 || c.gone || c.sp === 'serpent' || c.sp === 'dolphin') return;
        if (c.S.realm === 'land' && c.speed < 0.2 && rng() > 0.35) return;
        n++;
        const col = c.sp === 'wolf' || c.sp === 'bear' ? [1.0, 0.52, 0.3] : [1.0, 0.86, 0.42];
        effects.bit(SPARK, c.x, c.y + (c.S.height || 0.6) + 1.1, c.z,
          (rng() - 0.5) * 0.4, 1.4 + rng() * 0.8, (rng() - 0.5) * 0.4,
          0.26 + rng() * 0.12, 0.55 + rng() * 0.25, col, 0.9, 0.6, -0.3, 0.15, 2.2);
      });
    },
    jink(me) {
      audio.event('nearmiss', { side: 0, strength: 0.45 });
      burst([me.x, me.y + 0.2, me.z], [0.68, 0.58, 0.4], 14, 3.2, 0.08);
    },
    lunge(me) {
      audio.event('nearmiss', { side: 0, strength: 0.6 });
      burst([me.x, me.y + 0.3, me.z], [0.64, 0.54, 0.36], 10, 2.6, 0.07);
    },
    roar(me) {
      juice.event('thud', { strength: 0.55 });
      audio.event('roar', { distance: 0, pan: 0 });
      burst([me.x, me.y + 0.3, me.z], [0.52, 0.44, 0.3], 24, 4.2, 0.12);
    },
    change(me, kind) {
      burst(me.pos, COAT[kind] || [0.95, 0.9, 0.75], 70, 3.2);
      audio.event('transform', { to: kind === 'eagle' ? 'bird' : 'human' });
    },
    called(sp, me, from) {
      if (sp === 'follower') {
        const s = spatial(me, from.x, from.z);
        audio.event('omen', { stage: 0, ...s, dread: clamp(1 - s.distance / 160) });
        return;
      }
      heard({ wolf: 'howl', bear: 'roar' }[sp] || 'cry', me, from.x, from.z);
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
