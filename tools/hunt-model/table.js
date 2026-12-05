// R2. A body calls; you eat it where it lies; it is yours once it has settled.
// The runner-up rule. The game no longer plays it (docs/wizards.md); it stays here as the other arm of
// the study in docs/hunter/03-results.md.
import { SPECIES } from '../../src/life/species.js';
import { createRng, hashInts } from '../../src/core/rng.js';
import { clamp } from '../../src/core/math.js';
import { talons } from '../../src/hunt/rules/senses.js';
import { SPEED, CLASS } from '../../src/hunt/rules/skins.js';

const RATE = 0.12;               // meals eaten a second
const WHOLE = { hare: 0.8, deer: 3.6, aurochs: 10, wolf: 2, bear: 6, eagle: 0.6, raven: 0.2, flamingo: 0.7, fish: 0.2 };
const FLYING = { ...SPECIES.eagle, length: 0.6, mass: 70, run: 60 };

export function tableRules(w, { on = true, shapes = true } = {}) {
  const rng = createRng(hashInts(w.seed, 0x7ab1));
  const { life, traveller, flight } = w;
  const r = { name: 'R2', kinds: new Map(), eaten: {}, held: null, meal: null, plain: 'bird', fell: 0, striking: 0, lostFor: 0, first: {}, calls: new Map(), gleaner: null, settle: 0, wearing: null, grace: 0, torn: 0, follow: null };
  w.rules = r;
  const note = (t, d) => w.note(t, d);
  r.standing = () => [...r.kinds.keys()].reduce((s, k) => s + (CLASS[k] || 1), 0);
  r.holding = () => [...r.kinds.keys()];
  r.row = (p) => {
    const flying = traveller.form !== 'human';
    p.sp = flying ? 'bird' : 'human';
    if (flying) p.S = FLYING; else if (p.S === FLYING) p.S = { ...SPECIES.deer, height: 1.7, mass: 400 };
    p.state = 'calm';
  };
  const rawEagle = life.eagle.bind(life);
  life.eagle = (c, dt) => {
    const p = life.player;
    if (on && p && p.sp === 'bird' && r.held && r.held.amount > 0.3 && c.state === 'calm' && c.cool <= 0 && life.time > life.mercy && (w.eagleAt ?? -99) < w.time - 50) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d < 300 && rng() < 0.04) { w.eagleAt = w.time; life.setState(c, 'stoop'); c.target = 0; c.huntEv = life.emit('stoop', [c, p], {}); return; }
    }
    rawEagle(c, dt);
  };
  r.refuse = (by) => {
    if (w.time < r.grace) return true;
    if (by === 'eagle' && (flight.state.spinDir || flight.state.speed > 78)) { note('dodged', { by }); return true; }
    if ((by === 'deer' || by === 'aurochs') && w.body().agl > 6) return true;
    return false;
  };
  r.caught = (by) => {
    if (r.held) { note('lost', { kind: r.held.sp, why: by }); r.held = null; }
    if ((by === 'eye' || by === 'gleaner') && r.kinds.size) { const k = [...r.kinds.keys()][0]; r.kinds.delete(k); note('lost', { kind: k, why: by }); }
    r.meal = null;
    r.gleaner = null;
  };
  function take(c) {
    note('kill', { sp: c.sp, id: c.id, as: 'bird' });
    life.player.group = life.player.group || { hunt: null, fed: 0 };
    life.kill(life.player, c, null);
    flight.state.scrub += Math.max(0, flight.state.speed - 30);
    r.lostFor = 1.5;
    if (!r.first.kill) r.first.kill = w.time;
    if (c.sp === 'fish') { r.kinds.set('fish', 1); r.eaten.fish = (r.eaten.fish || 0) + 1; note('eat', { kind: 'fish' }); if (!r.first.eat) r.first.eat = w.time; }
    c.mine = true;
    if (c.sp === 'wolf') for (const m of c.group.members) if (m.alive) { m.tx = c.x; m.tz = c.z; life.setState(m, 'driven'); c.group.hunt = null; c.group.rest = life.time + 12; }
  }
  let p0 = null;
  r.before = () => {};
  r.after = (dt, cmd, me) => {
    if (traveller.caught) return;
    const s = flight.state, flying = traveller.form !== 'human';
    r.plain = flying ? 'bird' : 'horse';
    const p1 = flying ? [...s.pos] : [me.x, me.y + 0.8, me.z];
    r.lostFor = Math.max(0, r.lostFor - dt);
    // Arriving fast enough is the strike: no key. (The bots still mean it when they say so.)
    if (flying && p0 && s.speed > 50 && r.lostFor <= 0 && (s.tuck > 0.3 || cmd.strike)) {
      let best = null, bd = 1e9;
      life.near(p1[0], p1[2], 18, (c) => {
        if (!c.alive || c.id === 0 || c.sp === 'serpent' || c.sp === 'dolphin') return;
        const d = talons(w, p0, p1, c);
        if (d < 2.6 && d < bd) { bd = d; best = c; }
      });
      if (best) {
        const need = (SPEED[best.sp] ?? 1e9) * (best.health < 0.75 || best.size < 0.8 ? 0.82 : best.stamina < 0.2 ? 0.9 : 1);
        if (s.speed >= need) take(best);
        else { best.health = Math.min(best.health, 0.6); best.stamina = Math.min(best.stamina, 0.15); s.scrub += s.speed * 0.3; r.lostFor = 1; note('glance', { sp: best.sp }); }
      }
    }
    p0 = p1;
    // A full bird is slow off the ground.
    if (r.held && flying && traveller.lift > 0) s.speed = Math.min(s.speed, 30 - Math.min(12, r.held.amount * 4));
    if (cmd.eat && !flying) {
      const body = nearestBody(me, 3);
      if (body) {
        if (!r.meal || r.meal.id !== body.id) { r.meal = { id: body.id, sp: body.sp, t: 0 }; note('meal', { sp: body.sp }); }
        if (me.speed < 0.5) {
          const bite = Math.min(body.meat, RATE * dt);
          body.meat -= bite;
          r.held = r.held && r.held.sp === body.sp ? r.held : { sp: body.sp, amount: 0 };
          r.held.amount += bite;
          r.settle = 0;
        }
      }
    } else r.meal = null;
    // It settles aloft, or far from anything that means harm.
    if (r.held) {
      let bad = false;
      if (w.ticks % 15 === 0) { life.near(me.x, me.z, 150, (c) => { if (c.alive && c.id !== 0 && (c.group?.hunt?.id === 0 || (c.state === 'charge') || (c.state === 'stoop' && c.target === 0))) bad = true; }); r.bad = bad; }
      r.settle = r.bad || r.meal ? 0 : r.settle + dt;
      if (r.settle > 45) {
        const part = r.held.amount / (WHOLE[r.held.sp] || 1);
        if (part >= 0.55) { r.kinds.set(r.held.sp, 1); r.eaten[r.held.sp] = (r.eaten[r.held.sp] || 0) + 1; note('eat', { kind: r.held.sp }); if (!r.first.eat) r.first.eat = w.time; }
        r.held = null;
        r.settle = 0;
      }
    }
    if (on) calls(dt, me, flying);
  };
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
  // Every body with meat on it calls, farther the more there is.
  function calls(dt, me, flying) {
    if (w.ticks % 120 === 0) {
      for (const c of life.creatures) {
        if (c.alive || c.gone || !(c.meat > 0.3)) continue;
        const reach = 160 + 130 * c.meat;
        if (!c.called) c.called = {};
        if (c.deadFor > 4 && !c.called.wolf) { if (call('wolf', c, reach)) c.called.wolf = 1; }
        if (c.deadFor > 12 && !c.called.bear) { if (call('bear', c, reach * 1.2)) c.called.bear = 1; }
        if (shapes && c.mine && c.meat > 1.6 && c.deadFor > 38 && !c.called.gleaner && !r.gleaner) {
          c.called.gleaner = 1;
          const wv = life.wind;
          r.gleaner = { x: c.x + wv[0] * 240, z: c.z + wv[1] * 240, body: c, t: 0 };
          note('gleaner', {});
        }
      }
      // Whoever stands at the meat is a rival.
      if (!flying && r.meal) {
        const b = life.byId.get(r.meal.id);
        life.near(me.x, me.z, 60, (c) => {
          if (!c.alive || c.id === 0) return;
          if (c.sp === 'wolf' && c.group.alive >= 3 && !c.group.hunt && life.time > c.group.rest && life.time > life.mercy) {
            c.group.hunt = { id: 0, front: c.id, running: false, ev: life.emit('hunt', [c, life.player], {}) };
          }
          if (c.sp === 'bear' && c.state !== 'charge' && life.time > life.mercy) { c.hunger = Math.max(c.hunger, 0.4); life.setState(c, 'charge'); life.mark(c, life.emit('charge', [c, life.player], {})); }
        });
      }
    }
    const G = r.gleaner;
    if (G) {
      G.t += dt;
      const d = Math.hypot(G.body.x - G.x, G.body.z - G.z);
      if (d > 1) { G.x += ((G.body.x - G.x) / d) * 8 * dt; G.z += ((G.body.z - G.z) / d) * 8 * dt; }
      if (!flying && Math.hypot(me.x - G.x, me.z - G.z) < 4) { w.seize('gleaner', null); r.gleaner = null; }
      else if (d < 2 && G.t > 5) { G.body.meat = 0; r.gleaner = null; note('gleaned', {}); }
      else if (G.t > 60) r.gleaner = null;
    }
  }
  function call(sp, c, reach) {
    let best = null, bd = reach;
    for (const g of life.groups) {
      if (g.sp !== sp || !g.alive || g.hunt) continue;
      const d = Math.hypot(g.x - c.x, g.z - c.z);
      if (d < bd) { bd = d; best = g; }
    }
    if (!best) return false;
    best.gx = c.x; best.gz = c.z; best.next = life.time + 60; best.rest = 0;
    for (const m of best.members) m.hunger = Math.max(m.hunger, 0.45);
    note('called', { sp, d: Math.round(bd) });
    return true;
  }
  return r;
}
