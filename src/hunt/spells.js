// Arcane spells, projectiles, Gale Ward deflection, and ground combat arcs (?hunt / ?duel=1).
// Purely deterministic: all particle jitter uses seeded PRNG.
import { createRng, hashInts } from '../core/rng.js';
import { forwardOf } from '../sim/flight.js';
import { clamp, V } from '../core/math.js';
import { SPARK, FLAME } from '../render/effects.js';

const AZURE = [0.46, 0.80, 1.0];
const GOLD = [1.0, 0.84, 0.36];
const CRIMSON = [1.0, 0.24, 0.12];
const VIOLET = [0.76, 0.45, 1.0];

export function createSpells({ seed, land, flight = null, effects, juice, audio }) {
  const rng = createRng(hashInts(seed, 0x5be11));
  const bolts = [];
  const state = {
    castCd: 0,
    wardCd: 0,
    wardTime: 0,
    riposte: 0,
    slashCd: 0,
    dashCd: 0,
    dashTime: 0,
    farSightPulse: 0,
    power: 1,
  };

  function spawnBolt({ owner, kind, pos, dir, speed, damage, homing = 0, radius = 3.8, life = 3.2, colour, heat = 3.4, deflected = false }) {
    const vel = V.scale(V.norm(dir), speed);
    bolts.push({
      owner, kind, pos: [...pos], prev: [...pos], vel, speed, damage, homing, radius, life, age: 0,
      colour: colour || (owner === 0 ? AZURE : CRIMSON),
      heat, deflected, live: true, trailAcc: 0,
    });
  }

  function castSkybolt(me, { targetPos = null, power = 1 } = {}) {
    if (state.castCd > 0) return false;
    const empowered = consumeRiposte();
    state.castCd = Math.max(1.5, 2.55 / Math.sqrt(power));
    const fwd = forwardOf(me.yaw, me.pitch ?? 0);
    let dir = fwd;
    if (targetPos) {
      const to = V.sub(targetPos, me.pos);
      const d = V.len(to);
      if (d > 4 && V.dot(fwd, to) / d > 0.72) dir = V.norm(V.lerp(fwd, V.scale(to, 1 / d), 0.55));
    }
    const start = V.mad(me.pos, dir, 3.2);
    const dmg = (empowered ? 29 : 20) * power;
    spawnBolt({
      owner: 0, kind: 'skybolt', pos: start, dir, speed: empowered ? 195 : 172,
      damage: dmg, homing: empowered ? 2.8 : 2.1, radius: 4.6, life: 3.0,
      colour: empowered ? GOLD : AZURE, heat: empowered ? 5.2 : 3.8,
    });
    effects.ring('spell', start, dir, V.scale(dir, 24), {
      from: 0.6, to: empowered ? 5.8 : 4.2, life: 0.34, band: 0.3,
      colour: empowered ? GOLD : AZURE, power: 1.25, heat: 3.2, sudden: true,
    });
    juice.event('skybolt', { colour: empowered ? GOLD : AZURE });
    audio.event('skybolt', { empowered });
    return true;
  }

  function castCinderbolt(fromPos, targetPos, { speed = 122, damage = 20, homing = 0.85, crimson = true } = {}) {
    const to = V.sub(targetPos, fromPos);
    const dir = V.len(to) > 1e-3 ? V.norm(to) : [0, 0, -1];
    const start = V.mad(fromPos, dir, 3.0);
    spawnBolt({
      owner: 1, kind: 'cinderbolt', pos: start, dir, speed, damage, homing,
      radius: 4.2, life: 4.0, colour: crimson ? CRIMSON : VIOLET, heat: 4.2,
    });
    effects.ring('spell', start, dir, V.scale(dir, 14), {
      from: 0.8, to: 4.6, life: 0.36, band: 0.28, colour: CRIMSON, power: 1.15, heat: 3.4, sudden: true,
    });
    audio.event('cinderbolt', { charge: false });
  }

  function triggerWard(me) {
    if (state.wardCd > 0) return false;
    state.wardCd = 2.1;
    state.wardTime = 0.40;
    const fwd = forwardOf(me.yaw, me.pitch ?? 0);
    effects.ring('ward', me.pos, fwd, [0, 0, 0], {
      from: 1.4, to: 6.2, life: 0.36, band: 0.24, colour: AZURE, power: 1.05, heat: 2.6, sudden: true,
    });
    juice.event('parry', { deflected: false });
    audio.event('parry', { deflected: false });
    return true;
  }

  function triggerRiposte(me) {
    state.riposte = 4.2;
    if (flight?.state?.events) flight.state.events.push(['perfectDodge', {}]);
    else juice.event('perfectDodge', {});
    audio.event('parry', { perfect: true });
    effects.ring('ward', me.pos, null, [0, 0, 0], {
      from: 1.4, to: 11, life: 0.48, band: 0.24, colour: GOLD, power: 1.35, heat: 4.0, sudden: true,
    });
  }

  function consumeRiposte() {
    if (state.riposte <= 0) return false;
    state.riposte = 0;
    return true;
  }

  function triggerGroundSlash(me, { colour = GOLD, reach = 6.2, crimson = false } = {}) {
    if (state.slashCd > 0) return false;
    state.slashCd = 0.52;
    const fwd = [Math.sin(me.heading ?? me.yaw), 0, -Math.cos(me.heading ?? me.yaw)];
    effects.ring('spell', [me.x + fwd[0] * 1.8, me.y + 1.1, me.z + fwd[2] * 1.8], [0, 1, 0], V.scale(fwd, 5), {
      from: 0.9, to: reach * 1.05, life: 0.30, band: 0.32, colour, power: 1.25, heat: 3.5, sudden: true,
    });
    juice.event('groundSlash', { colour, reach, crimson });
    audio.event('groundSlash', { heavy: crimson });
    return true;
  }

  function triggerGroundNova(me, { colour = GOLD, radius = 14 } = {}) {
    if (state.castCd > 0) return false;
    state.castCd = 2.8;
    effects.halo(me.x, me.y + 0.6, me.z, 1.5, radius * 1.8, 0.85, 1.4, colour, 1.15, 'flat');
    effects.halo(me.x, me.y + 0.5, me.z, 3, 180, 1.8, 3.6, colour, 0.32, 'wave');
    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2 + rng() * 0.1;
      const spd = 8 + rng() * 14;
      effects.bit(SPARK, me.x, me.y + 1.1, me.z, Math.cos(a) * spd, 1.8 + rng() * 4.5, Math.sin(a) * spd,
        0.10 + rng() * 0.12, 0.6 + rng() * 0.6, i % 3 === 0 ? AZURE : colour, 1, 0.8, 0.3, 0, 4.0);
    }
    juice.event('skybolt', { colour });
    audio.event('skybolt', { empowered: true });
    return true;
  }

  function update(dt, { me, rivalPos = null, rivalLive = false, onHitRival = null, onHitPlayer = null, onHitCreature = null, creatures = null, followerAt = null, onHitFollower = null }) {
    state.castCd = Math.max(0, state.castCd - dt);
    state.wardCd = Math.max(0, state.wardCd - dt);
    state.wardTime = Math.max(0, state.wardTime - dt);
    state.riposte = Math.max(0, state.riposte - dt);
    state.slashCd = Math.max(0, state.slashCd - dt);
    state.dashCd = Math.max(0, state.dashCd - dt);
    state.dashTime = Math.max(0, state.dashTime - dt);
    state.farSightPulse = Math.max(0, state.farSightPulse - dt);

    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.age += dt;
      if (!b.live || b.age >= b.life) {
        bolts.splice(i, 1);
        continue;
      }
      b.prev = [...b.pos];

      // Gentle steering toward intended target.
      let aimPos = null;
      if (b.owner === 0 && rivalLive && rivalPos) aimPos = rivalPos;
      else if (b.owner === 1 && me) aimPos = me.pos;
      if (aimPos && b.homing > 0) {
        const to = V.sub(aimPos, b.pos);
        const d = V.len(to);
        if (d > 2 && d < 420) {
          const curDir = V.norm(b.vel);
          const wantDir = V.scale(to, 1 / d);
          if (V.dot(curDir, wantDir) > 0.35) {
            const steered = V.norm(V.lerp(curDir, wantDir, clamp(b.homing * dt, 0, 0.45)));
            b.vel = V.scale(steered, b.speed);
          }
        }
      }

      for (let c = 0; c < 3; c++) b.pos[c] += b.vel[c] * dt;

      // Ground impact check.
      const g = Math.max(land.heightAt(b.pos[0], b.pos[2]), 0);
      if (b.pos[1] < g + 0.4) {
        burst(b.pos, b.colour, 22);
        b.live = false;
        bolts.splice(i, 1);
        continue;
      }

      // Luminous comet core & trailing sparks.
      b.trailAcc += dt * 100;
      while (b.trailAcc >= 1) {
        b.trailAcc -= 1;
        const jitter = () => (rng() - 0.5) * 0.75;
        const kind = b.owner === 1 && !b.deflected && rng() < 0.45 ? FLAME : SPARK;
        effects.bit(kind, b.pos[0] + jitter(), b.pos[1] + jitter(), b.pos[2] + jitter(),
          -b.vel[0] * 0.08 + jitter() * 3, -b.vel[1] * 0.08 + jitter() * 3, -b.vel[2] * 0.08 + jitter() * 3,
          kind === FLAME ? 0.30 + rng() * 0.24 : 0.16 + rng() * 0.16, 0.28 + rng() * 0.28,
          b.deflected ? GOLD : b.colour, 1, 0.8, 0, 0, 4.4);
      }
      if (Math.floor(b.age * 36) !== Math.floor((b.age - dt) * 36)) {
        effects.ring('spell', b.pos, null, V.scale(b.vel, 0.18), {
          from: b.deflected ? 2.1 : 1.5, to: 0.3, life: 0.13, colour: b.deflected ? GOLD : b.colour,
          power: 1.45, heat: b.heat, disc: true, rays: 0.85, sudden: true,
        });
      }

      // Gale Ward deflection of incoming rival Cinderbolts!
      if (b.owner === 1 && state.wardTime > 0 && me && V.dist(b.pos, me.pos) < 18) {
        b.owner = 0;
        b.deflected = true;
        b.colour = GOLD;
        b.damage = Math.max(36, b.damage * 1.75);
        b.speed = 215;
        b.homing = 4.0;
        b.age = 0;
        b.life = 3.2;
        const back = rivalPos ? V.norm(V.sub(rivalPos, b.pos)) : V.scale(V.norm(b.vel), -1);
        b.vel = V.scale(back, b.speed);
        state.wardTime = 0;
        state.riposte = Math.max(state.riposte, 3.5);
        effects.ring('ward', b.pos, back, [0, 0, 0], {
          from: 1.5, to: 16, life: 0.45, band: 0.26, colour: GOLD, power: 1.55, heat: 5.0, sudden: true,
        });
        burst(b.pos, GOLD, 36);
        juice.event('parry', { deflected: true });
        audio.event('clash', { strength: 1 });
        continue;
      }

      // Segment-to-point distance helper for high-speed projectiles.
      const segDist = (pt) => {
        const ab = V.sub(b.pos, b.prev);
        const l2 = V.dot(ab, ab);
        const t = l2 > 1e-6 ? clamp(V.dot(V.sub(pt, b.prev), ab) / l2) : 0;
        return V.dist(V.mad(b.prev, ab, t), pt);
      };

      // Check hit on Rival Wizard.
      if (b.owner === 0 && rivalLive && rivalPos && segDist(rivalPos) < b.radius + 3.6) {
        burst(b.pos, b.deflected ? GOLD : b.colour, b.deflected ? 55 : 34);
        onHitRival?.(b);
        b.live = false;
        bolts.splice(i, 1);
        continue;
      }

      // Check hit on Player (from Rival Cinderbolt).
      if (b.owner === 1 && me) {
        const d = segDist(me.pos);
        if (d < b.radius + 2.4) {
          burst(b.pos, CRIMSON, 32);
          onHitPlayer?.(b);
          b.live = false;
          bolts.splice(i, 1);
          continue;
        }
      }

      // Check hit on Follower.
      if (b.owner === 0 && followerAt && segDist(followerAt) < b.radius + 3.2) {
        burst(b.pos, GOLD, 44);
        onHitFollower?.(b);
        b.live = false;
        bolts.splice(i, 1);
        continue;
      }

      // Check hit on wild creatures (Hunt).
      if (b.owner === 0 && creatures && onHitCreature) {
        let struck = null;
        creatures.near(b.pos[0], b.pos[2], 14, (c) => {
          if (struck || !c.alive || c.id === 0 || c.sp === 'serpent' || c.sp === 'dolphin') return;
          if (segDist([c.x, c.y + c.S.height * 0.5, c.z]) < b.radius + c.S.length * c.size * 0.55) struck = c;
        });
        if (struck) {
          burst(b.pos, b.colour, 28);
          onHitCreature(struck, b);
          b.live = false;
          bolts.splice(i, 1);
        }
      }
    }
  }

  function burst(at, colour, n = 28) {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u);
      const spd = 6 + rng() * 14;
      effects.bit(SPARK, at[0], at[1], at[2], Math.cos(a) * r * spd, u * spd, Math.sin(a) * r * spd,
        0.10 + rng() * 0.14, 0.35 + rng() * 0.45, i % 4 === 0 ? [1, 0.96, 0.85] : colour, 1, 1.1, 0.5, 0, 4.0);
    }
  }

  function clear() {
    bolts.length = 0;
    Object.assign(state, { castCd: 0, wardCd: 0, wardTime: 0, riposte: 0, slashCd: 0, dashCd: 0, dashTime: 0, farSightPulse: 0 });
  }

  return {
    state,
    bolts,
    castSkybolt,
    castCinderbolt,
    triggerWard,
    triggerRiposte,
    consumeRiposte,
    triggerGroundSlash,
    triggerGroundNova,
    update,
    clear,
  };
}
