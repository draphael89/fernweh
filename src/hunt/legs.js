// A person or a worn skin under the player's hand. The person's own controller, at the pace
// of whatever is worn, with a breath that runs out, physical dash-jinks, and attack/rear poses.
import { createWanderer } from '../sim/wanderer.js';
import { clamp } from '../core/math.js';

// run: m/s; stamina: seconds of running; turn: how fast the body comes round.
export const GAIT = {
  person: { walk: 3.1, run: 7.6, stamina: 40, turn: 10 },
  hare: { walk: 3.4, run: 14.5, stamina: 14, turn: 14, leap: 5.4 },
  deer: { walk: 3.4, run: 16.5, stamina: 22, turn: 7, leap: 8.5 },
  wolf: { walk: 3.4, run: 15.5, stamina: 40, turn: 7, leap: 5.2 },
  bear: { walk: 2.8, run: 12.6, stamina: 16, turn: 5, leap: 4 },
  aurochs: { walk: 2.8, run: 13, stamina: 30, turn: 3, leap: 3 },
};
export const GROUND_SKINS = new Set(Object.keys(GAIT).filter((k) => k !== 'person'));

function paceLabel(kind, s, G, attacking, rearing) {
  if (rearing) return `${kind} · rear`;
  if (attacking) return kind === 'bear' ? 'bear · maul' : kind === 'wolf' ? 'wolf · lunge' : kind === 'aurochs' ? 'aurochs · gore' : `${kind} · strike`;
  if (s.swimming) return `${kind} · swim`;
  if (!s.onGround) return `${kind} · leap`;
  if (s.crouch && s.speed < 0.5) return kind === 'hare' ? 'hare · hide' : `${kind} · crouch`;
  if (s.crouch) return `${kind} · stalk`;
  if (s.speed < 0.3) return `${kind} · still`;
  if (s.speed > G.walk * 1.8) return kind === 'hare' ? 'hare · bound' : kind === 'bear' ? 'bear · charge' : `${kind} · sprint`;
  if (s.speed > G.walk * 1.1) return kind === 'wolf' ? 'wolf · lope' : kind === 'bear' ? 'bear · amble' : `${kind} · trot`;
  return `${kind} · walk`;
}

export function createLegs(land, kind, from, deckAt = null) {
  const G = GAIT[kind] || GAIT.person;
  let activeDeckFn = deckAt;
  let onDeck = null;
  const terrain = (x, z) => land.footingAt?.(x, z) ?? land.heightAt(x, z);
  let refY = from.y ?? terrain(from.x, from.z);
  const deckInfo = (x, z, y = refY) => {
    if (!activeDeckFn) return null;
    const d = activeDeckFn(x, z, y);
    if (!d || !Number.isFinite(d.h) || d.h > y + 2.6) return null;
    return d;
  };
  const ground = (x, z, y = refY) => {
    const h = terrain(x, z);
    const d = deckInfo(x, z, y);
    return d && d.h > h ? d.h : h;
  };
  const deckLand = {
    footingAt: (x, z) => ground(x, z),
    heightAt: (x, z) => land.heightAt(x, z),
    iceDraftAt: (x, z) => land.iceDraftAt?.(x, z) ?? 0,
    infoAt: (x, z) => land.infoAt(x, z),
  };
  const man = createWanderer(deckLand, G);
  man.place({ x: from.x, z: from.z, heading: from.heading ?? from.yaw ?? 0 });
  let breath = 1, winded = false;
  let attackT = 0, rearT = 0;
  const impulse = { vx: 0, vz: 0, t: 0, dur: 0.18, kind: null };
  const s = man.state;
  refY = s.y;
  {
    const d0 = deckInfo(s.x, s.z, s.y);
    const th0 = terrain(s.x, s.z);
    onDeck = d0 && d0.h >= th0 && s.y >= d0.h - 0.8 ? d0 : null;
  }
  const skipsBlocker = (b) => {
    if (b.id && onDeck?.id && b.id === onDeck.id) return true;
    if (b.y === undefined) return false;
    const ry = b.ry ?? b.r;
    if (b.y + ry <= s.y + 0.85) return true;
    if (b.y - ry >= s.y + 2.4) return true;
    if (onDeck && b.y + ry <= onDeck.h + 2.0) return true;
    return false;
  };

  // Move along a short physics impulse (jink or lunge) with slope sliding and blocker checks,
  // never teleporting through trees, boulders, cliffs, or carcasses.
  function applyImpulse(dt, blockers) {
    if (impulse.t <= 0) return;
    const frac = Math.min(dt, impulse.t);
    const weight = clamp(impulse.t / Math.max(impulse.dur, 0.05), 0.2, 1);
    const dx = impulse.vx * weight * frac;
    const dz = impulse.vz * weight * frac;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / 0.35));
    let cx = s.x, cz = s.z;
    let vx = dx / steps, vz = dz / steps;
    for (let i = 0; i < steps; i++) {
      let nx = cx + vx, nz = cz + vz;
      const here = ground(cx, cz), there = ground(nx, nz);
      const step = Math.hypot(nx - cx, nz - cz);
      // Steep face check: slide along contour instead of punching into cliffs.
      if (step > 1e-4 && there - Math.max(here, -1.15) > step * 1.45 && there > s.y + 0.12) {
        const gx = ground(nx + 0.8, nz) - ground(nx - 0.8, nz);
        const gz = ground(nx, nz + 0.8) - ground(nx, nz - 0.8);
        const gl = Math.hypot(gx, gz) || 1;
        const into = (vx * gx + vz * gz) / gl;
        if (into > 0) { vx -= (gx / gl) * into; vz -= (gz / gl) * into; }
        nx = cx + vx; nz = cz + vz;
        if (ground(nx, nz) - s.y > step * 1.9 + 0.1) { nx = cx; nz = cz; }
      }
      // Keep out of trunks, stones, carcasses, and large beasts.
      for (const b of blockers) {
        if (skipsBlocker(b)) continue;
        if (b.y !== undefined && Math.abs(b.y - s.y) > (b.ry ?? b.r) + 2) continue;
        const bx = nx - b.x, bz = nz - b.z, d = Math.hypot(bx, bz), min = b.r + 0.38;
        if (d < min && d > 1e-3) { nx = b.x + (bx / d) * min; nz = b.z + (bz / d) * min; }
      }
      cx = nx; cz = nz;
    }
    const moved = Math.hypot(cx - s.x, cz - s.z);
    s.x = cx;
    s.z = cz;
    const floor = ground(s.x, s.z);
    if (s.onGround && !s.swimming) s.y = Math.max(floor, -1.15);
    else s.y = Math.max(s.y, floor);
    if (dt > 1e-5) s.speed = Math.max(s.speed, moved / dt);
    impulse.t = Math.max(0, impulse.t - dt);
  }

  return {
    kind, man,
    get x() { return s.x; }, set x(v) { s.x = v; },
    get z() { return s.z; }, set z(v) { s.z = v; },
    get y() { return s.y; },
    get vy() { return s.vy; },
    get onGround() { return s.onGround; },
    get crouch() { return s.crouch; },
    get heading() { return s.heading; }, set heading(v) { s.heading = v; },
    get speed() { return s.speed; },
    get breath() { return breath; },
    get winded() { return winded; },
    get attacking() { return attackT > 0; },
    get rearing() { return rearT > 0; },
    get jinking() { return impulse.t > 0 && impulse.kind === 'jink'; },
    get onDeck() { return onDeck; },
    get pace() { return paceLabel(kind, s, G, attackT > 0, rearT > 0); },
    jink(side = 1) {
      const a = s.heading + (side < 0 ? -Math.PI / 2 : Math.PI / 2);
      impulse.vx = Math.sin(a) * 22;
      impulse.vz = -Math.cos(a) * 22;
      impulse.t = impulse.dur = 0.22;
      impulse.kind = 'jink';
      if (s.onGround && !s.swimming) { s.vy = Math.max(s.vy, 3.2); s.onGround = false; }
      breath = clamp(breath - 0.08);
    },
    lunge(speed = 9.5, dur = 0.22) {
      impulse.vx = Math.sin(s.heading) * speed;
      impulse.vz = -Math.cos(s.heading) * speed;
      impulse.t = impulse.dur = dur;
      impulse.kind = 'lunge';
      attackT = Math.max(attackT, dur + 0.28);
    },
    triggerAttack(seconds = 0.45) {
      attackT = Math.max(attackT, seconds);
    },
    triggerRear(seconds = 1.4) {
      rearT = Math.max(rearT, seconds);
    },
    recoverBreath(amount = 1) {
      breath = clamp(breath + amount);
      if (breath > 0.35) winded = false;
    },
    update(dt, cmd, yaw, blockers = [], opts = {}) {
      if (opts.deckAt !== undefined) activeDeckFn = opts.deckAt;
      refY = s.y;
      attackT = Math.max(0, attackT - dt);
      rearT = Math.max(0, rearT - dt);
      if (s.speed > G.walk * 1.6 && !s.swimming) breath -= dt / G.stamina;
      else breath += dt / (s.crouch && s.speed < 0.4 ? 9 : 14);
      breath = clamp(breath);
      if (breath <= 0.02) winded = true;
      else if (breath > 0.35) winded = false;
      const moveCmd = rearT > 0
        ? { x: 0, y: 0, run: false, jump: false, crouch: false }
        : { x: cmd.x, y: cmd.y, run: cmd.run && !winded, jump: cmd.jump, crouch: cmd.crouch };
      const activeBlockers = blockers?.length ? blockers.filter((b) => !skipsBlocker(b)) : blockers;
      man.update(dt, moveCmd, yaw, activeBlockers);
      refY = s.y;
      applyImpulse(dt, activeBlockers);
      refY = s.y;
      const dHere = deckInfo(s.x, s.z, s.y);
      const thHere = terrain(s.x, s.z);
      onDeck = dHere && dHere.h >= thHere && s.y >= dHere.h - 0.8 ? dHere : null;
    },
    body(look, appear = 1) {
      const label = paceLabel(kind, s, G, attackT > 0, rearT > 0);
      return {
        form: 'human', beast: kind, pos: [s.x, s.y + 1.4, s.z], x: s.x, y: s.y, z: s.z, yaw: look.yaw, heading: s.heading, pitch: look.pitch,
        speed: s.speed, vy: s.vy, agl: 2, roll: s.lean, skim: 0, tuck: 0, flapEffort: 0, crouch: s.crouch, swimming: s.swimming, surface: s.surface,
        gait: label, pace: label, breath, winded, airborne: !s.onGround && !s.swimming, singing: false, appear, onDeck,
      };
    },
  };
}
