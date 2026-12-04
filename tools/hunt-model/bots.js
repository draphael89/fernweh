// Players. They see what a person could, notice it late, and mean well or badly.
import { createRng, hashInts } from '../../src/core/rng.js';
import { clamp } from '../../src/core/math.js';
import { idle, flyTo, diveAt, canter, bearing } from '../../src/hunt/pilot.js';
import { SPEED, CLASS, EATING } from '../../src/hunt/rules/skins.js';
import { shown } from '../../src/hunt/rules/senses.js';

const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const KINDS = {
  careless: { delay: 2.5, miss: 0.33, leave: 'done', aim: 0.5, wants: 'near' },
  cautious: { delay: 1.0, miss: 0.05, leave: 'first', aim: 0.75, wants: 'small' },
  skilled: { delay: 0.4, miss: 0.0, leave: 'late', aim: 0.95, wants: 'next', fight: true },
  slow: { delay: 2.5, miss: 0.33, leave: 'late', aim: 0.95, wants: 'next', fight: true },   // skilled hands, dull eyes
  greedy: { delay: 0.8, miss: 0.1, leave: 'never', aim: 0.8, wants: 'big' },
  peaceful: { delay: 1.0, miss: 0.1, leave: 'first', aim: 0, wants: null },
  hover: { delay: 0.6, miss: 0, leave: 'first', aim: 0.9, wants: 'next', high: true },
  hare: { delay: 0.6, miss: 0, leave: 'first', aim: 0.9, wants: 'hare' },
  raven: { delay: 0.6, miss: 0, leave: 'first', aim: 0.9, wants: 'next', last: 'raven' },
  wader: { delay: 0.6, miss: 0, leave: 'wade', aim: 0.9, wants: 'next' },
  hopper: { delay: 0.6, miss: 0, leave: 'first', aim: 0.9, wants: 'near', hop: true },
  flier: { delay: 0.2, miss: 0, leave: 'first', aim: 0.9, wants: 'next' },
};
const ORDER = ['hare', 'flamingo', 'deer', 'wolf', 'eagle', 'bear', 'aurochs'];

export function createBot(w, kind, { seed = 1, blind = false } = {}) {
  const K = KINDS[kind], rng = createRng(hashInts(w.seed, seed, 0xb07));
  const r = w.rules, { life, flight, traveller } = w;
  const b = { kind, mode: 'roam', t: 0, prey: null, way: null, avoid: new Map(), threat: null, seen: new Map(), body: null, missed: new Set(), swings: 0, resting: 0, hidden: blind };
  const night = () => w.night > 0.5;
  const dist = (o) => { const m = w.body(); return Math.hypot(o.x - m.x, o.z - m.z); };
  const setMode = (m) => { if (b.mode !== m) { b.mode = m; b.t = 0; } };

  // ------------------------------------------------ what it can make out
  function visible(c, d, me) {
    const herd = c.group.members.length >= 5;
    const far = (c.sp === 'hare' ? 110 : c.sp === 'raven' || c.sp === 'eagle' ? 260 : c.sp === 'fish' ? 130 : herd ? 420 : 230) * (night() ? 0.55 : 1);
    if (d > far) return false;
    const off = Math.abs(turn(me.yaw, bearing(me.x, me.z, c.x, c.z)));
    return off < 1.1 || d < 40;
  }
  function worth(c, d) {
    if (b.avoid.get(c.id) > w.time) return 0;
    const own = r.holding(), cls = CLASS[c.sp] || 0;
    if (!cls) return 0;
    const ease = 1 / (60 + d);
    if (c.sp === 'fish' && own.includes('fish') && K.wants !== 'near') return 0;
    if (c.sp === 'fish' && w.time - (b.fished ?? -999) < 240) return 0;
    if (K.wants === 'hare') return c.sp === 'hare' ? ease : c.sp === 'fish' && !own.length ? ease * 0.1 : 0;
    if (K.wants === 'near') return ease * (c.sp === 'fish' && r.eaten.fish ? 0.05 : 1) * (c.sp === 'aurochs' || c.sp === 'bear' || c.sp === 'eagle' ? 0.1 : 1);
    if (K.wants === 'small') return c.sp === 'aurochs' || c.sp === 'bear' ? 0 : ease * (own.includes(c.sp) ? 0.06 : 1);
    if (K.wants === 'big') return ease * cls * cls * (c.sp === 'fish' ? 0.1 : 1) * (own.includes(c.sp) && cls < 3 ? 0.5 : 1);
    // next: something not yet held; hunters only from above
    if (own.includes(c.sp)) return c.sp === 'fish' ? 0 : ease * 0.02;
    return ease * (0.6 + cls * 0.5);
  }
  function look() {
    if (b.hidden || !K.wants) return null;
    const me = w.body();
    let best = null, bv = 0;
    life.near(me.x, me.z, 430, (c) => {
      if (!c.alive || c.id === 0 || c.gone || c.hidden > life.time || c.sp === 'serpent' || c.sp === 'dolphin') return;
      if (c.sp === 'eagle' && c.y > me.y + 10) return;
      const d = Math.hypot(c.x - me.x, c.z - me.z);
      if (!visible(c, d, me)) return;
      const v = worth(c, d);
      if (v > bv) { bv = v; best = c; }
    });
    return bv > 0.00002 ? best : null;
  }
  function threats(me) {
    let worst = null;
    const add = (kind, d, c, where) => { if (!worst || d < worst.d) worst = { kind, d, c, x: where.x, z: where.z }; };
    life.near(me.x, me.z, 260, (c) => {
      if (!c.alive || c.id === 0) return;
      const d = Math.hypot(c.x - me.x, c.z - me.z);
      const after = (c.sp === 'wolf' && c.group.hunt?.id === 0) || (c.sp === 'bear' && (c.state === 'charge' || (c.state === 'chase' && c.target === 0))) || (c.sp === 'eagle' && c.state === 'stoop' && c.target === 0) || (c.sp === 'serpent' && c.state === 'rise' && c.target === 0);
      if (!after) return;
      const sight = (night() ? 60 : 130) * (c.state === 'stalk' ? 0.6 : 1) * (r.meal ? 0.6 : 1);
      if (c.sp !== 'eagle' && c.sp !== 'serpent' && d > sight && c.state !== 'chase') return;
      add(c.sp, d, c, c);
    });
    if (r.follow?.at && r.follow.lag < 25) { const q = r.follow.at; add('follower', Math.hypot(q[0] - me.x, q[2] - me.z), null, { x: q[0], z: q[2] }); }
    if (r.gleaner) { const d = Math.hypot(r.gleaner.x - me.x, r.gleaner.z - me.z); if (d < 70) add('gleaner', d, null, r.gleaner); }
    if (!worst) { b.threat = null; return null; }
    const key = worst.kind;
    if (b.missed.has(key)) { if (worst.d > 25) return null; }
    const first = b.seen.get(key);
    if (first === undefined || w.time - first > 40) {
      b.seen.set(key, w.time);
      if (rng() < K.miss) b.missed.add(key); else b.missed.delete(key);
      return null;
    }
    if (w.time - first < K.delay) return null;
    b.threat = worst;
    return worst;
  }

  function roam(me, flying) {
    const A = w.arena;
    if (A && Math.hypot(me.x - A.x, me.z - A.z) > A.r) return flyTo(w, A.x, A.z, { agl: K.high ? 130 : 75 });
    if (!b.way || Math.hypot(b.way[0] - me.x, b.way[1] - me.z) < 160 || b.t > 60) {
      b.t = 0;
      let best = null, bv = -1;
      for (let i = 0; i < 12; i++) {
        const a = me.yaw + (rng() - 0.5) * 3, d = A ? 200 + rng() * 500 : 700 + rng() * 1500;
        const x = me.x + Math.sin(a) * d, z = me.z - Math.cos(a) * d, h = w.land.heightAt(x, z);
        const v = (h > 2 && h < 420 ? 1 : h > -2 ? 0.5 : 0.1) + rng() * 0.4;
        if (v > bv) { bv = v; best = [x, z]; }
      }
      b.way = best;
    }
    return flyTo(w, b.way[0], b.way[1], { agl: K.high ? 130 : 75 });
  }

  // ------------------------------------------------ a decision, each tick
  b.decide = () => {
    const me = w.body(), dt = 1 / 120;
    b.t += dt;
    const flying = !w.beast && traveller.form === 'bird', landing = traveller.form === 'landing';
    const cmd = idle();
    if (traveller.caught || landing) { setMode('roam'); b.prey = null; return cmd; }
    const every = w.ticks % 6 === 0;
    if (every) b.now = threats(me);
    const T = b.now;
    const vis = w.mystery.phase;
    // The eye: come down and be still.
    if ((vis === 'watching' || vis === 'opening') && kind !== 'careless' && kind !== 'greedy') {
      if (flying) { if (me.agl < 80 && !traveller.swoop && w.land.heightAt(me.x, me.z) > -1) cmd.transform = w.ticks % 90 === 0; return Object.assign(flyTo(w, b.way?.[0] ?? me.x, b.way?.[1] ?? me.z, { agl: 35 }), { transform: cmd.transform || (w.ticks % 120 === 0 && !traveller.swoop && me.agl < 90) }); }
      if (!T) return cmd;
    }

    if (flying) {
      b.lastForm = 'f';
      if (T && T.kind === 'eagle') {
        // Roll as it arrives; otherwise sprint.
        const c = flyTo(w, me.x + Math.sin(me.yaw) * 400, me.z - Math.cos(me.yaw) * 400, { agl: 60, sprint: true });
        if (T.d < 26 && K.delay < 2) c.rollLeft = true;
        // Skilled: above it and behind, it is prey.
        if (K.fight && T.c && T.d < 120 && me.pos[1] > T.c.y + 20 && r.name !== 'R2x') { const q = { ...shown(w, T.c), vx: 0, vz: 0 }; return Object.assign(diveAt(w, q), { strike: T.d < 14, rollLeft: T.d < 20 && rng() < 0.02 }); }
        return c;
      }
      if (T && T.kind === 'serpent') return flyTo(w, me.x + Math.sin(me.yaw) * 400, me.z - Math.cos(me.yaw) * 400, { agl: 60, sprint: true });
      if (r.follow && K.fight && !b.hidden && r.follow.at && r.follow.lag < 45) return fightFollower(me);
      if (b.mode === 'fetch' && b.body) {
        // Down to the body.
        const o = b.body;
        if (o.gone || !(o.meat > 0.05) || b.t > 40) { w.note('fetchfail', { sp: o.sp, d: Math.round(dist(o)), why: o.gone ? 'gone' : o.meat > 0.05 ? 'time' : 'nomeat' }); setMode('roam'); b.body = null; return roam(me, true); }
        const d = Math.hypot(o.x - me.x, o.z - me.z);
        const c = flyTo(w, o.x, o.z, { agl: 14 });
        c.flap = d > 60;
        c.y = clamp(c.y - (me.speed > 45 ? 0 : 0), -1, 1);
        if (d < 34 && me.agl < 40 && !traveller.swoop && w.ticks % 30 === 0) { c.transform = true; c.y = -1; }
        if (d < 90) c.y = Math.min(c.y, me.speed > 60 ? 0.35 : c.y);
        return c;
      }
      if (r.raw && r.wearing === r.raw.kind) return roam(me, true);
      if (K.wants) {
        if (b.mode === 'roam' && w.ticks % 60 === 0 && w.time > 4 && w.time > (b.restUntil ?? 0)) {
          const p = look();
          if (p) { b.prey = p; setMode('dive'); b.phase = 'climb'; w.note('choose', { sp: p.sp, d: Math.round(dist(p)) }); }
        }
        if (b.mode === 'dive') return dive(me, cmd);
      }
      return roam(me, true);
    }

    // On the ground.
    return ground(me, T, cmd);
  };

  function dive(me, cmd) {
    const c = b.prey;
    if (c && !c.alive && !c.gone) {
      if (c.sp === 'fish') b.fished = w.time;
      b.restUntil = w.time + 14 + rng() * 22;
      b.prey = null;
      const want = c.meat > 0.05 && (K.wants === 'hare' || !r.holding().includes(c.sp) || K.last === c.sp || c.gives);
      if (want) { b.body = c; setMode('fetch'); return flyTo(w, c.x, c.z, { agl: 14 }); }
      setMode('roam');
      return roam(me, true);
    }
    if (!c || !c.alive || c.gone || b.t > 60 || dist(c) > 1100) { if (c) b.avoid.set(c.id, w.time + 25); b.prey = null; setMode('roam'); return roam(me, true); }
    const q = shown(w, c);
    const v = { x: q.x, z: q.z, y: q.y + c.S.height * 0.4, vx: Math.sin(c.heading) * c.speed, vz: -Math.cos(c.heading) * c.speed };
    const d3 = Math.hypot(q.x - me.x, q.y - me.pos[1], q.z - me.z), d = Math.hypot(q.x - me.x, q.z - me.z);
    const speed = SPEED[c.sp] ?? 60;
    // Height to fall from, and room for a run at it.
    const h = speed > 105 ? (speed > 115 ? 170 : 110) : speed > 70 ? 95 : 60, room = speed > 105 ? 620 : speed > 70 ? 380 : 220;
    const above = me.pos[1] - q.y;
    const ahead = Math.abs(turn(me.yaw, bearing(me.x, me.z, q.x, q.z)));
    if (b.phase === 'climb') {
      if (above > h * 0.8 && d > room * 0.55 && d < room * 1.6 && ahead < 0.35 && (speed < 105 || me.breath > 0.5)) b.phase = 'fall';
      const away = d < room * 0.75;
      const tx = away ? me.x + (me.x - q.x) : q.x, tz = away ? me.z + (me.z - q.z) : q.z;
      const k = flyTo(w, tx, tz, { agl: h * 1.1, sprint: false });
      if (above < h * 0.8) { k.y = Math.max(k.y, 0.3); k.flap = true; }
      if (b.t > 40) { b.avoid.set(c.id, w.time + 20); b.prey = null; setMode('roam'); }
      return k;
    }
    b.nearest = Math.min(b.nearest ?? 99, d3);
    const k = diveAt(w, v, { lead: 0.55 + K.aim * 0.45, fold: d < 260 || me.speed > 100, sprint: me.speed < Math.max(speed + 6, 70) });
    if (d3 < 16 + me.speed * 0.12 && w.ticks % 4 === 0 && rng() < 0.15 + K.aim * 0.6) k.strike = true;
    if ((d3 < 60 && ahead > 1.4) || above < -6) {
      // Past it.
      w.note('past', { sp: c.sp, near: Number((b.nearest ?? 99).toFixed(1)), fell: Math.round(r.fell), v: Math.round(me.speed) });
      b.nearest = 99;
      const body = deadNear(me, 70);
      b.swings++;
      if (body) { b.body = body; setMode('fetch'); } else if (!c.alive) { b.prey = null; setMode('roam'); } else { b.phase = 'climb'; b.t = Math.min(b.t, 6); if (rng() < 0.3) { b.avoid.set(c.id, w.time + 12); b.prey = null; setMode('roam'); } }
    }
    if (!c.alive) { if (c.sp === 'fish') b.fished = w.time; b.restUntil = w.time + 14 + rng() * 22; b.body = c.meat > 0.05 ? c : null; b.prey = null; setMode(b.body ? 'fetch' : 'roam'); }
    return k;
  }
  function deadNear(me, reach) {
    let best = null, bd = reach;
    life.near(me.x, me.z, reach, (c) => { if (c.alive || c.gone || !(c.meat > 0.05) || b.avoid.get(c.id) > w.time) return; const d = dist(c); if (d < bd) { bd = d; best = c; } });
    return best;
  }

  function fightFollower(me) {
    // It comes where I have been: climb, come round, and fall on it.
    const q = r.follow.at;
    const above = me.pos[1] - q[1], d = Math.hypot(q[0] - me.x, q[2] - me.z);
    const i = r.trail.findIndex((k) => k.t > w.time - r.follow.lag);
    const next = r.trail[Math.min(r.trail.length - 1, Math.max(0, i) + 2)] || { p: q };
    if (b.falling && (above < -4 || d > 420)) b.falling = false;
    if (!b.falling && above >= 60 && d <= 320) b.falling = true;
    if (!b.falling) { const k = flyTo(w, next.p[0], next.p[2], { agl: 150, sprint: above < 60 }); if (above < 60) k.y = 0.5; return k; }
    const k = diveAt(w, { x: next.p[0], y: next.p[1], z: next.p[2] }, { sprint: me.speed < 86 });
    if (Math.hypot(d, above) < 24 && w.ticks % 6 === 0) k.strike = true;
    return k;
  }

  function ambush(me) {
    const i = r.trail.findIndex((k) => k.t > w.time - r.follow.lag);
    const at = r.trail[Math.min(r.trail.length - 1, Math.max(0, i + 15))] || { p: r.follow.at };
    const q = r.follow.at;
    const near = Math.hypot(q[0] - me.x, q[2] - me.z);
    const k = near < 30 ? canter(w, q[0], q[2], { run: true, stop: 0.2 }) : canter(w, at.p[0], at.p[2], { run: true, stop: 3 });
    if (near < 4.5) k.strike = true;
    return k;
  }
  function ground(me, T, cmd) {
    if (b.lastForm !== 'g') { b.lastForm = 'g'; w.note('down', { d: b.body ? Math.round(dist(b.body)) : -1 }); }
    const wearing = r.wearing;
    // A threat on the ground.
    if (K.fight && r.follow?.at && r.follow.lag < 50 && r.follow.lag > 3 && ['wolf', 'bear', 'aurochs'].includes(wearing) && (!T || T.kind === 'follower')) return ambush(me);
    if (wearing && r.raw && T) {
      // It is only mine if I come through this in it. Run, jink, hide; or give it up.
      const giveUp = K.leave === 'first' || (K.leave === 'late' && T.kind !== 'eagle' && T.d < 5 && me.breath < 0.3);
      if (T.d < 60 && giveUp && kind !== 'wader') { cmd.transform = w.ticks % 20 === 0; setMode('roam'); return cmd; }
      if (K.leave === 'wade') { const shore = findWater(me); if (shore) return w.land.heightAt(me.x, me.z) < -0.55 ? cmd : canter(w, shore[0], shore[1], { run: true, stop: 0.2 }); }
      if (K.leave !== 'never' && K.leave !== 'done') {
        if (wearing === 'hare' && T.kind !== 'eagle' && T.d > 22) return { ...cmd, crouch: true };
        if (['wolf', 'bear', 'aurochs'].includes(wearing) && T.kind === 'wolf' && wearing !== 'wolf') return melee(me, T.c);
        const ax = me.x - T.x, az = me.z - T.z, l = Math.hypot(ax, az) || 1;
        let k = null;
        for (const o of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) { const c = Math.cos(o), sn = Math.sin(o), x = me.x + ((ax * c - az * sn) / l) * 40, z = me.z + ((ax * sn + az * c) / l) * 40; if (w.land.heightAt(x, z) > 0.5) { k = canter(w, x, z, { run: true, stop: 1 }); break; } }
        k = k || canter(w, me.x + ax, me.z + az, { run: true, stop: 1 });
        k.run = true; k.y = 1;
        if (T.d < (T.kind === 'eagle' ? 12 : 5) && K.delay < 1.5) k.rollLeft = w.ticks % 2 === 0;
        return k;
      }
    }
    if (T && T.kind !== 'eagle' && !(wearing && r.raw)) {
      const eta = T.d / 14;
      if (K.leave === 'wade') {
        const shore = findWater(me);
        if (shore) { if (w.land.heightAt(me.x, me.z) < -0.55) return cmd; return canter(w, shore[0], shore[1], { run: true, stop: 0.2 }); }
      }
      const meal = r.meal && (r.meal.t ?? 0) / (EATING[r.meal.sp] ?? 6);
      const stay = K.leave === 'never' || (K.leave === 'done' && r.meal) || (K.leave === 'late' && (T.d > 22 || (r.meal && meal > 0.75 && T.d > 14)));
      if (!stay) {
        if (K.fight && wearing && T.kind === 'wolf' && ['bear', 'aurochs'].includes(wearing)) return melee(me, T.c);
        // With time, fold the skin away first and go as a person; without, throw it.
        if (wearing && r.skins && T.d > 34 && K.delay < 1.5) { cmd.change = 'person'; return cmd; }
        cmd.transform = w.ticks % 20 === 0;
        b.prey = K.fight && T.c && ['wolf', 'bear'].includes(T.kind) ? T.c : null;
        if (b.prey) { setMode('dive'); b.phase = 'climb'; } else setMode('roam');
        return cmd;
      }
    }
    // Worn and hungry for more: a hunter's skin hunts.
    if (wearing && ['wolf', 'bear', 'aurochs'].includes(wearing) && !r.meal && b.mode !== 'fetch' && r.worn < 60) {
      if (!b.prey || !b.prey.alive || dist(b.prey) > 160) { b.prey = null; let bv = 0; life.near(me.x, me.z, 140, (c) => { if (!c.alive || c.id === 0 || !CLASS[c.sp] || c.S.realm !== 'land' || c.sp === wearing) return; const v = (r.holding().includes(c.sp) ? 0.2 : 1) * CLASS[c.sp] / (20 + dist(c)); if (v > bv) { bv = v; b.prey = c; } }); }
      if (b.prey) { const o = melee(me, b.prey); if (!b.prey.alive) { b.body = b.prey; b.prey = null; setMode('fetch'); } return o; }
    }
    const body = b.body && b.body.meat > 0.05 && !b.body.gone ? b.body : deadNear(me, 60);
    const already = body && r.skins && r.holding().includes(body.sp) && K.last !== body.sp && K.wants !== 'hare' && !body.gives;
    if (body && b.t < 120 && !already && !r.raw) {
      b.body = body;
      const d = dist(body);
      if (d > 2.6 + body.S.length * 0.35) return canter(w, body.x, body.z, { run: d > 25, stop: 2.2 });
      cmd.eat = true;
      if (r.meal && (body.meat <= 0.1 || (r.name === 'R2' && r.held && r.held.amount > 0.75 * ({ hare: 0.8, deer: 3.6, aurochs: 10, wolf: 2, bear: 6 }[body.sp] || 1)))) { b.avoid.set(body.id, w.time + 999); b.body = null; cmd.eat = false; }
      return cmd;
    }
    b.body = null;
    // Nothing more here: some stay in the skin a while, then take wing.
    if (wearing && r.raw) { b.resting = 0; if (r.raw.t < 150) return Object.assign(canter(w, me.x + Math.sin(w.time * 0.1) * 30, me.z + Math.cos(w.time * 0.1) * 30, {})); }
    b.resting += 1 / 120;
    const stayFor = K.wants === null ? 25 : wearing ? (K.leave === 'first' ? 35 : 75) : 1.5;
    if (b.resting > stayFor) {
      b.resting = 0;
      if (wearing) {
        // Off the ground the careful way: fold it, then fly. The careless way: throw it.
        if (kind === 'careless') cmd.transform = true; else { cmd.change = 'person'; }
        b.resting = wearing && kind !== 'careless' ? stayFor - 0.2 : 0;
      } else cmd.transform = true;
      setMode('roam');
      b.restUntil = w.time + 10 + rng() * 25;
      return cmd;
    }
    if (wearing && !r.shift) return Object.assign(canter(w, me.x + Math.sin(b.resting) * 30, me.z + Math.cos(b.resting) * 30, {}), {});
    return cmd;
  }
  function melee(me, c) {
    const k = canter(w, c.x, c.z, { run: true, stop: 0.6 });
    if (dist(c) < 4) k.strike = true;
    if (!c.alive) b.body = c;
    return k;
  }
  function findWater(me) {
    for (let rr = 6; rr < 90; rr += 10) for (let a = 0; a < 8; a++) { const x = me.x + Math.cos(a * 0.785) * rr, z = me.z + Math.sin(a * 0.785) * rr, h = w.land.heightAt(x, z); if (h < -0.6 && h > -1.1) return [x, z]; }
    return null;
  }
  return b;
}
