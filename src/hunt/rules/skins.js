// R1. You can wear what you have eaten; whatever eats that comes for it; what takes it keeps it.
import { SPECIES } from '../../life/species.js';
import { createRng, hashInts } from '../../core/rng.js';
import { clamp } from '../../core/math.js';
import { swept, talons } from './senses.js';

export const CLASS = { hare: 1, fish: 1, flamingo: 1, raven: 1, deer: 2, wolf: 2, eagle: 2, bear: 3, aurochs: 3, follower: 4 };
// The speed a folded bird must bring (a flat sprint tops out at 107).
export const SPEED = { fish: 45, hare: 45, flamingo: 45, raven: 45, eagle: 55, deer: 74, wolf: 74, bear: 110, aurochs: 122, follower: 80 };
export const EATING = { hare: 3, raven: 2, flamingo: 3, deer: 5, eagle: 3, wolf: 5, bear: 8, aurochs: 9, dolphin: 8 };
export const EATERS = { hare: ['wolf', 'bear', 'eagle'], deer: ['wolf', 'bear'], aurochs: ['wolf'], fish: ['eagle', 'bear'], bird: ['eagle'] };
const REACH = 800;
const BEAR_REAR_DIST = 120;
const APEX = new Set(['wolf', 'bear', 'eagle']);
const GROUND = new Set(['hare', 'deer', 'wolf', 'bear', 'aurochs']);
const AIR = new Set(['eagle']);
export const WEARABLE = new Set([...GROUND, ...AIR]);
const FLYING = { ...SPECIES.eagle, length: 0.6, mass: 70, run: 60 };

export function skinRules(w, { person = true, on = true, shapes = true } = {}) {
  const rng = createRng(hashInts(w.seed, 0x5ca1));
  const { life, traveller, flight } = w;
  const r = {
    name: person ? 'R1h' : 'R1', skins: new Map(), eaten: {}, wearing: null, plain: 'bird', meal: null, shift: null, torn: 0, top: 0, fell: 0,
    window: 0, lostFor: 0, heat: 0, follow: null, trail: [], bringAt: 1e9, worn: 0, warned: {}, first: {}, takers: new Map(), calls: [], raw: null, jink: 0, grace: 0, dropped: 0, striking: 0, roarCool: 0,
  };
  w.rules = r;
  const note = (type, d) => w.note(type, d);
  const body = () => w.body();
  const person0 = () => (person ? 'person' : 'horse');

  r.holding = () => [...r.skins.keys()].filter((k) => WEARABLE.has(k) && r.skins.get(k) === 'set');
  r.standing = () => r.holding().reduce((s, k) => s + (CLASS[k] || 1), 0);

  function goPlain(kind) {
    r.wearing = null;
    r.heat = Math.max(0, r.heat);
    if (kind === 'person') w.become('person');
    else if (kind === 'horse') w.hooves();
    r.plain = kind;
  }
  function wear(kind) {
    if (!WEARABLE.has(kind)) return;
    r.wearing = kind;
    r.worn = 0;
    if (GROUND.has(kind)) w.become(kind);
    note('wear', { kind });
    r.bringAt = w.time + 5 + rng() * 5;
  }
  function lose(kind, why) {
    r.skins.delete(kind);
    if (r.raw?.kind === kind) r.raw = null;
    if (r.wearing === kind) r.wearing = null;
    note('lost', { kind, why });
  }

  // ---------------------------------------------------------------- what they make of you
  r.row = (p, me) => {
    p.state = 'calm';
    p.stamina = me.breath ?? 1;
    p.size = 1;
    if (me.form === 'dolphin') return;
    const flying = !w.beast && (traveller.form !== 'human' || AIR.has(r.wearing));
    p.S = flying ? FLYING : p.S === FLYING ? SPECIES.deer : p.S;
    if (!on || !r.wearing) {
      p.sp = flying ? 'bird' : 'human';
      if (!flying) p.S = { ...SPECIES.deer, length: w.beast ? 0.6 : 2, height: 1.7, mass: 400, sight: 0 };
    } else {
      p.sp = r.wearing;
      p.S = SPECIES[r.wearing] || p.S;
      p.state = w.beast && w.beast.speed > 8 ? 'flee' : 'calm';
    }
  };
  const rawEagle = life.eagle.bind(life);
  life.eagle = (c, dt) => {
    const p = life.player;
    const prey = p && on && w.time > 60 && life.time > life.mercy && !(p.hidden > life.time) && p.sp === 'bird';
    if (c.state === 'stoop' && c.target === 0 && p && p.sp !== 'dolphin') {
      if (p.hidden > life.time) { life.setState(c, 'calm'); c.target = -1; return; }
      const sp = p.sp; p.sp = 'bird'; rawEagle(c, dt); if (life.player) p.sp = sp; return;
    }
    if (prey && c.state === 'calm' && c.cool <= 0 && c.hunger > 0.2 && (w.eagleAt ?? -99) < w.time - 85) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d < 320 && p.y < c.y + 80 && flight.state.speed < 62 && rng() < 0.05) {
        w.eagleAt = w.time;
        life.setState(c, 'stoop');
        c.target = 0;
        c.huntEv = life.emit('stoop', [c, p], {});
        return;
      }
    }
    rawEagle(c, dt);
  };

  // ---------------------------------------------------------------- being caught
  r.refuse = (by, e) => {
    if (w.time < r.grace) return true;
    const c = e ? life.byId.get(e.who[0]) : null;
    if (r.jink > 0.7 && by !== 'eye' && by !== 'follower') { if (c) c.cool = by === 'eagle' ? 45 : 1.2; note('dodged', { by }); return true; }
    if (by === 'eagle') {
      if (flight.state.spinDir || flight.state.speed > 78) { if (c) c.cool = 45; note('dodged', { by }); return true; }
    }
    if (by === 'eye' || by === 'serpent' || by === 'fire') {
      if (r.wearing) lose(r.wearing, by);
      if (r.follow) r.follow = null;
      return false;
    }
    if (by === 'deer' || by === 'aurochs') { if (me0().agl > 6) return true; }
    if (r.wearing) {
      const kind = r.wearing;
      lose(kind, by);
      if (c) r.takers.set(c.id, kind);
      note('torn', { by, kind });
      stun(c, 14);
      if (by === 'follower') r.follow = null;
      if (person) w.become('person'); else w.hooves();
      r.plain = person0();
      r.grace = w.time + 5;
      return true;
    }
    if (person && w.beast?.kind !== 'person') {
      // The bird or the horse is torn off, for a while.
      note('torn', { by, kind: traveller.form === 'human' ? 'horse' : 'bird' });
      stun(c, 10);
      const b = body();
      w.become('person', b);
      r.plain = 'person';
      r.torn = 40;
      r.grace = w.time + 5;
      return true;
    }
    if (r.follow) r.follow = null;
    return false;
  };
  function me0() { return body(); }
  function stun(c, s) {
    if (!c) return;
    const g = c.group;
    if (g) { g.hunt = null; g.rest = life.time + s; }
    for (const m of g?.members || [c]) { m.target = -1; m.cool = Math.max(m.cool, 3); if (m.state === 'chase' || m.state === 'charge' || m.state === 'stalk' || m.state === 'stoop') life.setState(m, 'calm'); }
    life.mercy = Math.max(life.mercy, life.time + s * 0.6);
  }
  r.caught = () => { if (r.raw) { r.skins.delete(r.raw.kind); r.raw = null; } r.meal = null; r.shift = null; r.wearing = null; r.plain = 'bird'; r.torn = 0; r.follow = null; r.trail.length = 0; };

  // ---------------------------------------------------------------- striking
  function close(me, d) { let yes = false; life.near(me.x, me.z, d, (c) => { if (c.alive && c.id !== 0 && (c.sp === 'wolf' || c.sp === 'bear')) yes = true; }); return yes; }
  function reachOf() { return w.beast ? (r.wearing === 'bear' ? 3.4 : r.wearing === 'wolf' ? 3.0 : r.wearing === 'aurochs' ? 2.8 : 2.6) : (r.wearing === 'eagle' ? 3.0 : 2.6); }
  function canTake(c) {
    if (w.beast) {
      if (r.wearing === 'wolf') return ['hare', 'deer', 'flamingo', 'raven'].includes(c.sp);
      if (r.wearing === 'bear') return ['hare', 'deer', 'wolf', 'flamingo', 'fish'].includes(c.sp);
      if (r.wearing === 'aurochs') return w.beast.speed > 6 && ['hare', 'deer', 'wolf', 'bear'].includes(c.sp);
      return false;
    }
    const need = (SPEED[c.sp] ?? 1e9) * (r.wearing === 'eagle' ? 0.8 : 1) * (c.health < 0.75 || c.size < 0.8 ? 0.82 : c.stamina < 0.2 ? 0.9 : 1);
    return flight.state.speed >= need;
  }
  function land(c) {
    note('kill', { sp: c.sp, id: c.id, as: r.wearing || r.plain });
    const p = life.player;
    if (!p) return;
    const back = r.takers.get(c.id);
    p.group = p.group || { hunt: null, fed: 0 };
    life.kill(p, c, null);
    if (c.S.realm !== 'water') r.calls.push({ kind: c.sp, x: c.x, z: c.z, at: w.time + 5 });
    if (r.calls.length > 12) r.calls.shift();
    if (back) { c.gives = back; r.takers.delete(c.id); }
    // Keep duel swing cooldown synced so mid-duel wildlife kills never silence player swings.
    if (!w.beast) {
      flight.state.scrub += Math.max(0, flight.state.speed - 30);
      r.lostFor = w.inDuel ? Math.min(r.lostFor, 0.75) : 1.1;
    }
    if (!r.first.kill) r.first.kill = w.time;
    if (c.sp === 'fish') { flight.state.breath = 1; eat('fish'); }
    // A pack whose own is taken breaks off, and comes back.
    if (c.group && c.sp === 'wolf') for (const m of c.group.members) if (m.alive) { m.tx = c.x; m.tz = c.z; life.setState(m, 'driven'); c.group.hunt = null; c.group.rest = life.time + 12; }
  }
  function glance(c) {
    c.health = Math.min(c.health, 0.6);
    c.stamina = Math.min(c.stamina, 0.15);
    flight.state.scrub += flight.state.speed * 0.3;
    note('glance', { sp: c.sp });
    if (c.group) c.group.alarm = { x: c.x, z: c.z, until: life.time + 10, ev: null };
  }

  function eat(kind) {
    r.eaten[kind] = (r.eaten[kind] || 0) + 1;
    note('eat', { kind });
    if (!r.first.eat) r.first.eat = w.time;
    // Food-only quarry (fish, flamingo, raven): restores breath/stamina without adding a dead skin.
    if (!WEARABLE.has(kind)) {
      flight.state.breath = 1;
      w.beast?.recoverBreath?.(1);
      return;
    }
    if (r.skins.get(kind) === 'set') return;
    // It is not yours until what eats it has come and failed.
    r.skins.set(kind, 'raw');
    r.raw = { kind, t: 0, hunted: 0, quiet: 0, wet: 0 };
  }
  function settle(kind, why) {
    if (!WEARABLE.has(kind)) return;
    r.skins.set(kind, 'set');
    if (r.raw?.kind === kind) r.raw = null;
    note('set', { kind, why });
    if (!r.first.set) r.first.set = w.time;
  }
  r.after2 = (dt, me, flying) => {
    const R = r.raw;
    if (!R) return;
    if (r.wearing !== R.kind) { lose(R.kind, 'left'); r.raw = null; return; }
    R.t += dt;
    let after = !!(r.follow && APEX.has(R.kind));
    if (!after) life.near(me.x, me.z, 240, (c) => {
      if (c.alive && c.id !== 0 && ((c.sp === 'wolf' && c.group.hunt?.id === 0) || (c.sp === 'bear' && c.state === 'charge') || (c.sp === 'eagle' && c.state === 'stoop' && c.target === 0))) after = true;
    });
    if (after) { R.hunted += dt; R.quiet = 0; } else R.quiet += dt;
    if (R.hunted > 1.5 && R.quiet > 5) return settle(R.kind, 'survived');
    if (R.t > 110 && !R.hunted) return settle(R.kind, 'nobody');
    // Water to the knee washes off what has not set.
    R.wet = w.land.heightAt(me.x, me.z) < -0.35 && !flying ? R.wet + dt : Math.max(0, R.wet - dt * 0.5);
    if (R.wet > 3) { const k = R.kind; lose(k, 'washed'); r.raw = null; goPlain(person ? 'person' : 'horse'); }
  };

  // Bear intimidation roar: rears up and scatters wolves and grazers within 120 m.
  function bearIntimidate(me) {
    r.roarCool = 4.5;
    w.beast?.triggerRear?.(1.4);
    let scared = 0;
    life.near(me.x, me.z, BEAR_REAR_DIST, (c) => {
      if (!c.alive || c.id === 0 || c.S.realm !== 'land') return;
      if (c.sp === 'wolf') {
        if (c.group) { c.group.hunt = null; c.group.rest = Math.max(c.group.rest || 0, life.time + 14); }
        c.tx = me.x; c.tz = me.z; c.fear = 1; c.target = -1;
        life.setState(c, 'driven');
        scared++;
      } else if (c.sp === 'deer' || c.sp === 'hare') {
        c.tx = me.x; c.tz = me.z; c.fear = 1;
        life.setState(c, 'flee');
        scared++;
      }
    });
    note('roar', { sp: 'bear', range: BEAR_REAR_DIST, scared });
  }

  // ---------------------------------------------------------------- each tick
  let p0 = null;
  r.before = (dt, cmd, me) => {
    r.jink = Math.max(0, r.jink - dt);
    r.roarCool = Math.max(0, r.roarCool - dt);
    // Hare / Deer dash-jink: physical lateral dash with blocker & slope checks (no raw teleport).
    if ((cmd.rollLeft || cmd.rollRight) && r.jink <= 0 && (r.wearing === 'hare' || r.wearing === 'deer') && w.beast) {
      r.jink = 1.3;
      const side = cmd.rollLeft ? -1 : 1;
      if (typeof w.beast.jink === 'function') {
        w.beast.jink(side);
      } else {
        const a = w.beast.heading + side * (Math.PI / 2);
        const nx = w.beast.x + Math.sin(a) * 2.5, nz = w.beast.z - Math.cos(a) * 2.5;
        if (w.land.heightAt(nx, nz) - w.land.heightAt(w.beast.x, w.beast.z) < 2.2) { w.beast.x = nx; w.beast.z = nz; }
      }
      note('jink', { side });
    }
    // Bear rear intimidate (R key while wearing bear).
    if (cmd.sing && r.roarCool <= 0 && r.wearing === 'bear' && w.beast && !r.shift) {
      bearIntimidate(me);
    }
    // Eagle stoop boost: steeper dives accelerate crisply and conserve soaring breath.
    if (!w.beast && traveller.form === 'bird' && r.wearing === 'eagle') {
      const fs = flight.state;
      if (fs.tuck > 0.35 && fs.pitch < -0.15 && fs.speed < 178) {
        fs.speed = Math.min(178, fs.speed + 16 * dt);
      }
      if (!cmd.flap) fs.breath = clamp(fs.breath + dt * 0.025);
    }
    if (life.player) {
      if (r.wearing === 'hare' && w.beast && cmd.crouch && me.speed < 0.4) { r.hid = (r.hid || 0) + dt; if (r.hid > 0.8 && !close(me, 14)) life.player.hidden = life.time + 1; } else r.hid = 0;
    }
    if (r.shift) {
      r.shift.t -= dt;
      cmd.x = cmd.y = 0; cmd.held = true; cmd.run = cmd.jump = cmd.transform = cmd.flap = false;
      if (r.shift.t <= 0) {
        const to = r.shift.to;
        r.shift = null;
        if (to === 'wing') { r.wearing = null; r.plain = 'bird'; w.wing(); }
        else if (to === 'horse') goPlain('horse');
        else if (to === 'person') goPlain(person ? 'person' : 'horse');
        else if (r.skins.has(to) && WEARABLE.has(to)) {
          if (AIR.has(to)) { r.plain = 'bird'; w.wing(); r.wearing = to; r.worn = 0; note('wear', { kind: to }); }
          else wear(to);
        }
      }
      return;
    }
    if (cmd.transform && w.beast) {
      cmd.transform = false;
      if (r.wearing) {
        // Thrown off: away at once, and it lies there for whatever was coming.
        const kind = r.wearing;
        lose(kind, 'thrown');
        for (const g of life.groups) if (g.hunt?.id === 0) { g.hunt = null; g.rest = life.time + 10; }
        if (r.follow) { r.follow = null; note('followEnd', { why: 'thrown' }); }
        r.plain = 'bird';
        w.wing();
      } else if (r.torn > 0) note('cannot', {});
      else r.shift = { to: 'wing', t: 0.8 };
    } else if (cmd.change && !r.shift && !r.raw) {
      if (cmd.change === 'person' && r.wearing && !r.raw) r.shift = { to: 'person', t: 1.0 };
      else if (cmd.change !== 'person' && WEARABLE.has(cmd.change) && r.skins.has(cmd.change) && (w.beast || traveller.form === 'human') && r.wearing !== cmd.change) r.shift = { to: cmd.change, t: w.beast?.kind === 'person' ? 0.6 : 1.0 };
      else if (cmd.change === 'horse' && w.beast && !r.wearing && r.torn <= 0) r.shift = { to: 'horse', t: 0.5 };
    }
    if (!w.beast && traveller.form === 'bird' && AIR.has(r.wearing)) { /* worn on the wing */ }
    else if (!w.beast && traveller.form === 'human') { r.plain = 'horse'; if (AIR.has(r.wearing) && !r.raw) r.wearing = null; }
    else if (!w.beast && traveller.form === 'bird') r.plain = 'bird';
  };

  r.after = (dt, cmd, me) => {
    if (traveller.caught) return;
    r.torn = Math.max(0, r.torn - dt);
    const s = flight.state;
    const flying = !w.beast && traveller.form !== 'human';
    const p1 = flying ? [...s.pos] : [me.x, me.y + 0.8, me.z];
    r.striking = Math.max(0, r.striking - dt);
    r.lostFor = Math.max(0, r.lostFor - dt);
    if (cmd.strike && r.striking <= 0 && r.lostFor <= 0) {
      r.striking = 0.4;
      r.lostFor = 0.75;
      w.lastSwingTick = w.ticks;
      if (w.beast && r.wearing) {
        if (r.wearing === 'wolf') w.beast.lunge?.(9.5, 0.22);
        else if (r.wearing === 'bear') w.beast.lunge?.(7.2, 0.24);
        else if (r.wearing === 'aurochs') w.beast.triggerAttack?.(0.45);
      }
      note('swing', { as: r.wearing || r.plain });
    }
    if (r.striking > 0 && p0 && (!w.beast || r.wearing)) {
      let best = null, bd = 1e9;
      const sideReach = r.wearing === 'eagle' ? 3.0 : 2.6;
      life.near(p1[0], p1[2], 18, (c) => {
        if (!c.alive || c.id === 0 || c.sp === 'serpent' || c.sp === 'dolphin') return;
        const d = flying ? talons(w, p0, p1, c, sideReach) : swept(w, p0, p1, c) - c.S.length * c.size * 0.35;
        if (d < reachOf() && d < bd) { bd = d; best = c; }
      });
      if (best) {
        r.striking = 0;
        if (canTake(best)) land(best); else if (flying) glance(best);
      }
      if (r.follow && r.follow.lag > 3) {
        const q = r.follow.at;
        const hit = q && Math.hypot(q[0] - p1[0], q[1] - p1[1], q[2] - p1[2]);
        if (q && ((flying && hit < 6 && s.speed >= SPEED.follower && p1[1] > q[1] - 1) || (!flying && hit < 3.5 && ['wolf', 'bear', 'aurochs'].includes(r.wearing)))) {
          note('kill', { sp: 'follower', as: r.wearing || r.plain });
          r.eaten.follower = (r.eaten.follower || 0) + 1;
          flight.state.breath = 1;
          w.beast?.recoverBreath?.(1);
          note('banish', { kind: 'follower' });
          r.follow = null;
        }
      }
    }
    p0 = p1;

    // Eating: as the person, kneeling, where it fell.
    if (cmd.eat && !flying && !r.shift && !r.raw && w.time > r.grace - 4) {
      const body = nearestBody(me, 3.2);
      if (body) {
        if (w.beast?.kind !== 'person' && person) { r.wearing = null; w.become('person'); r.plain = 'person'; }
        if (!r.meal || r.meal.id !== body.id) { r.meal = { id: body.id, sp: body.sp, t: 0 }; note('meal', { sp: body.sp }); }
        if (me.speed < 0.4) r.meal.t += dt;
        if (r.meal.t >= (EATING[body.sp] ?? 6)) {
          const kind = body.sp;
          body.meat = Math.max(0, body.meat - 1);
          r.meal = null;
          swallow(kind);
          if (body.gives && WEARABLE.has(body.gives)) { eat(body.gives); note('back', { kind: body.gives }); body.gives = null; }
        }
      }
    } else if (r.meal && !cmd.eat) r.meal = null;

    if (r.wearing) r.worn += dt;
    r.after2(dt, me, flying);
    if (on) bring(dt, me, flying);
    if (on && shapes) follower(dt, me, flying, p1);
  };
  function swallow(kind) {
    eat(kind);
    if (GROUND.has(kind)) wear(kind);
    else if (AIR.has(kind)) { r.plain = 'bird'; w.wing(); r.wearing = kind; r.worn = 0; note('wear', { kind }); r.bringAt = w.time + 4; }
  }
  r.swallow = swallow;
  r.putOn = (kind) => { if (!WEARABLE.has(kind)) return; r.skins.set(kind, 'set'); swallowOn(kind); };
  function swallowOn(kind) { if (GROUND.has(kind)) wear(kind); else if (AIR.has(kind)) { r.plain = 'bird'; w.wing(); r.wearing = kind; r.worn = 0; } }
  function nearestBody(me, reach) {
    let best = null, bd = reach;
    life.near(me.x, me.z, reach + 2, (c) => {
      if (c.alive || c.gone || !(c.meat > 0.05)) return;
      const d = Math.hypot(c.x - me.x, c.z - me.z) - c.S.length * 0.4;
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }
  r.nearestBody = nearestBody;

  // Whatever eats it comes for it: for the body where it fell, and for you while you wear it.
  // Those near enough to smell it hunt; those farther off are turned this way and lope.
  function bring(dt, me, flying) {
    for (const k of r.calls) {
      if (w.time < k.at || k.done) continue;
      k.done = true;
      call(k.kind, k.x, k.z, false);
    }
    if (w.time < r.bringAt) return;
    r.bringAt = w.time + 24 + rng() * 14;
    if (r.wearing && (!flying || AIR.has(r.wearing))) call(r.wearing, me.x, me.z, true);
  }
  function call(kind, x, z, you) {
    for (const sp of EATERS[kind] || []) {
      let best = null, bd = REACH;
      for (const g of life.groups) {
        if (g.sp !== sp || !g.alive || g.hunt || (sp === 'wolf' && kind === 'aurochs' && g.alive < 3)) continue;
        const d = Math.hypot(g.x - x, g.z - z);
        if (d < bd) { bd = d; best = g; }
      }
      if (!best) continue;
      best.gx = x + rng.range(-25, 25);
      best.gz = z + rng.range(-25, 25);
      best.next = life.time + 60;
      best.rest = 0;
      best.called = life.time + 60;
      for (const m of best.members) m.hunger = Math.max(m.hunger, 0.6);
      note('brought', { sp, d: Math.round(bd), you });
    }
  }
  const rawWolf = life.wolf.bind(life);
  life.wolf = (c, dt) => {
    const g = c.group, p = life.player;
    const wasHuntingPlayer = g.hunt?.id === 0;
    rawWolf(c, dt);
    // If a hiding hare broke the hunt inside rawWolf, pause the pack so it searches instead of spamming.
    if (wasHuntingPlayer && !g.hunt && p && p.hidden > life.time) {
      g.rest = Math.max(g.rest || 0, life.time + 8);
      return;
    }
    if (!on || !(g.called > life.time) || g.hunt || g.rest > life.time || !g.alive) return;
    if (c.state === 'calm') c.want = Math.max(c.want, c.S.trot * 1.9);
    // Route through life.detect() and respect p.hidden so stillness, wind and cover genuinely work!
    if (p && !(p.hidden > life.time) && r.wearing && (EATERS[r.wearing] || []).includes('wolf')
        && life.time > life.mercy && p.S.realm === 'land' && w.time > r.grace
        && Math.hypot(p.x - c.x, p.z - c.z) < 230 && life.detect(c, p) > 0) {
      g.hunt = { id: 0, front: c.id, running: false, ev: life.emit('hunt', [c, p], {}) };
      g.called = life.time + 5;
      g.rest = life.time + 12;
    }
  };
  const rawBear = life.bear.bind(life);
  life.bear = (c, dt) => {
    const p = life.player;
    const visible = p && !(p.hidden > life.time) && w.time > r.grace && p.S.realm === 'land';
    if (on && visible && r.wearing && (EATERS[r.wearing] || []).includes('bear') && life.time > life.mercy) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      // G9: bear stands up and roars from 120 m once it senses the wearer through life.detect().
      if (c.state === 'charge' || (c.group.called > life.time && d < BEAR_REAR_DIST && life.detect(c, p) > 0)) {
        if (c.state !== 'charge') { life.setState(c, 'charge'); life.mark(c, life.emit('charge', [c, p], {})); }
        c.target = 0;
        c.anim = c.stateT < 1.6 ? 'rear' : 'move';
        life.go(c, p.x, p.z, c.stateT < 1.6 ? 0 : c.S.run * (0.5 + 0.5 * c.stamina));
        if (d < 2.2) { life.emit('caught', [c, p], {}); life.setState(c, 'driven'); c.tx = p.x; c.tz = p.z; c.group.called = 0; }
        else if (c.stamina < 0.08 || d > 155) { life.setState(c, 'rest'); c.group.called = 0; note('gaveup', { by: 'bear' }); }
        return;
      }
    } else if (c.state === 'charge' && c.target === 0 && (!p || p.hidden > life.time)) {
      life.setState(c, 'calm');
      c.target = -1;
    }
    rawBear(c, dt);
    if (on && c.group.called > life.time && c.state === 'calm') c.want = Math.max(c.want, c.S.trot * 1.8);
  };

  // ---------------------------------------------------------------- the Follower
  function follower(dt, me, flying, p1) {
    if (w.ticks % 12 === 0) {
      r.trail.push({ t: w.time, p: p1, still: me.speed < 1 });
      if (r.trail.length > 1500) r.trail.shift();
    }
    if (r.follow || w.weather.rain > 0.28) r.heat = 0;
    else if (r.wearing && APEX.has(r.wearing)) r.heat += dt; else r.heat = Math.max(0, r.heat - dt * 0.15);
    const F = r.follow;
    if (!F) {
      if (r.heat > 22 && r.trail.length > 400) {
        r.follow = { lag: 62, at: null, skin: r.wearing, told: 0 };
        r.heat = 0;
        note('follow', { skin: r.wearing });
      }
      return;
    }
    const cursor = w.time - F.lag;
    let i = r.trail.length - 1;
    while (i > 0 && r.trail[i].t > cursor) i--;
    const k = r.trail[i];
    F.lag -= dt * (k.still ? 2.2 : 0.15);
    F.at = k.p;
    if (w.weather.rain > 0.28) { F.lag += dt * 1.5; if (F.lag > 90) { r.follow = null; note('followEnd', { why: 'rain' }); } }
    if (F.lag < 1.4) {
      r.follow = { ...F };
      w.seize('follower', null);
      if (traveller.caught || !r.wearing) r.follow = null;
    }
  }
  return r;
}
