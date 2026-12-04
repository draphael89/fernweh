// In the page: plays a grey box with real key events only, stepping the game tick by tick.
// The same hands as the model's bots (pilot.js), turned into keys.
import { flyTo, diveAt, canter } from './hunt-model/pilot.js';

const f = () => window.__fernweh;
const down = new Set();
const send = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
function keys(want) {
  for (const k of down) if (!want.has(k)) { send('keyup', k); down.delete(k); }
  for (const k of want) if (!down.has(k)) { send('keydown', k); down.add(k); }
}
const acc = { x: 0, y: 0 };
// A key is on or off; spread a wish between the two.
function axis(name, v, plus, minus, want) {
  acc[name] += Math.max(-1, Math.min(1, v));
  if (acc[name] >= 0.5) { want.add(plus); acc[name] -= 1; } else if (acc[name] <= -0.5) { want.add(minus); acc[name] += 1; }
}
function press(cmd, w, want) {
  if (!w.beast && w.traveller.form === 'bird') {
    axis('x', cmd.x, 'ArrowRight', 'ArrowLeft', want);
    axis('y', cmd.y, 'ArrowUp', 'ArrowDown', want);
    if (cmd.flap) want.add('Space');
    if (cmd.dive) want.add('ShiftLeft');
  } else {
    if (Number.isFinite(cmd.face)) {
      const d = Math.atan2(Math.sin(cmd.face - w.traveller.look.yaw), Math.cos(cmd.face - w.traveller.look.yaw));
      if (Math.abs(d) > 0.06) axis('x', d * 3, 'ArrowRight', 'ArrowLeft', want);
    }
    if (cmd.y > 0.2) want.add('ArrowUp');
    if (cmd.run) want.add('ShiftLeft');
    if (cmd.crouch) want.add('KeyC');
  }
}

export function play({ minutes = 8, trace = false, shots = false, whole = false } = {}) {
  // whole: run the full time, and note every meal and every time something takes after you (G10).
  const meals = [], threats = [];
  let hunted = false;
  const H = f().hunt, w = H.w, life = w.life, R = H.rules;
  // Box B has no skins: the meal is yours once you have eaten and got away for a while.
  const R2 = R.name === 'R2', BIG = { hare: 0.8, deer: 3.6 };
  const done = { find: null, strike: null, eat: null, found: null, escape: null, change: null, beyond: null };
  const at = (k) => { done[k] ??= Math.round(w.time); };
  const B = { phase: 'hunt', prey: null, body: null, t: 0, pulse: 0, run: 'climb', tries: new Map(), seen: 0 };
  const story = [];
  // With shots: a picture a moment after each thing worth seeing, once per kind.
  const pictures = [], pending = [], seen = new Set();
  let ticks = 0;
  const later = (name, after) => { if (shots && !seen.has(name)) { seen.add(name); pending.push({ at: ticks + after, name }); pending.sort((a, b) => a.at - b.at); } };
  const say = (s) => { story.push(`${Math.round(w.time)} ${s}`); };
  const dist = (o) => { const m = w.body(); return Math.hypot(o.x - m.x, o.z - m.z); };
  const go = (p) => { if (B.phase !== p) { say(p); B.phase = p; B.t = 0; } };
  const pick = () => {
    const m = w.body();
    let best = null, bv = 0;
    life.near(m.x, m.z, 1200, (c) => {
      if (!c.alive || c.id === 0 || c.gone || (B.tries.get(c.id) || 0) > 2) return;
      const worth = { hare: 3, deer: 1.5, flamingo: R2 ? 0 : 1.2, fish: 0 }[c.sp] || 0;
      const v = worth / (150 + dist(c));
      if (v > bv) { bv = v; best = c; }
    });
    return best;
  };
  const chasing = () => {
    const m = w.body();
    let worst = null;
    life.near(m.x, m.z, 220, (c) => {
      if (!c.alive || c.id === 0) return;
      const after = (c.sp === 'wolf' && c.group.hunt?.id === 0) || (c.sp === 'bear' && c.state === 'charge') || (c.sp === 'eagle' && c.state === 'stoop' && c.target === 0);
      if (after && (!worst || dist(c) < dist(worst))) worst = c;
    });
    return worst;
  };
  let seenLog = 0;
  const notes = () => {
    for (; seenLog < H.log.length; seenLog++) {
      const n = H.log[seenLog];
      if (n.type === 'swing') { at('strike'); later('swing', 8); }
      if (n.type === 'kill') { later('kill', 12); later('kill-landed', 120); }
      if (n.type === 'eat') later('after-eat', 60);
      if (n.type === 'meal' || n.type === 'wear') meals.push(Math.round(n.t));
      if (n.type === 'meal') later('eating', 90);
      if (n.type === 'wear' || n.type === 'gift') later('changed', 90);
      if (n.type === 'caught') later('caught', 30);
      if (n.type === 'torn') later('torn', 12);
      if (n.type === 'kill') { at('strike'); say(`kill ${n.sp}`); B.killed = n.id; }
      if (n.type === 'eat') { at('eat'); say(`eat ${n.kind}`); }
      if (n.type === 'brought' || n.type === 'called') say(`${n.type} ${n.sp} ${n.d} m`);
      if (n.type === 'wear' || n.type === 'gift') { at('change'); say(`${n.type} ${n.kind}`); }
      if (['set', 'lost', 'torn', 'caught', 'dodged', 'glance'].includes(n.type)) say(`${n.type} ${n.kind || n.sp || n.by || ''}`);
    }
  };

  const end = w.time + minutes * 60;
  let guard = 0;
  while (w.time < end && guard++ < minutes * 60 * 40) {
    notes();
    const m = w.body();
    const flying = !w.beast && w.traveller.form === 'bird', landing = w.traveller.form === 'landing';
    const want = new Set();
    B.t += 4 / 120;
    B.pulse += 4 / 120;
    const T = chasing();
    if (T) { at('found'); B.hunted = w.time; later('hunted', 240); }
    if (T && !hunted) threats.push(Math.round(w.time));
    hunted = !!T;
    const visit = w.mystery.phase;
    if (visit !== 'quiet') { at('beyond'); later('beyond', 600); }
    if (done.found !== null && !T && w.time - B.hunted > 5 && !w.traveller.caught) at('escape');
    if (trace && guard % 300 === 0) say(`.. ${B.phase} ${flying ? 'air' : landing ? 'landing' : 'ground'} h${Math.round(m.pos[1])} v${Math.round(m.speed)} ${B.prey ? B.prey.sp + ' ' + Math.round(dist(B.prey)) : ''}${B.body && B.phase !== 'hunt' ? ' body ' + Math.round(dist(B.body)) : ''}`);

    if (w.traveller.caught) {
      go('hunt');
    } else if (landing) {
      // Coming down: nothing to do but wait for the ground.
    } else if (visit === 'watching' || visit === 'opening') {
      // The one thing that cannot be beaten: be still on the ground.
      if (flying && !w.traveller.swoop && m.agl < 80 && B.pulse > 1) { want.add('KeyF'); B.pulse = 0; }
      else if (flying) press(flyTo(w, m.x + Math.sin(m.yaw) * 300, m.z - Math.cos(m.yaw) * 300, { agl: 30 }), w, want);
    } else if (flying && R2 && B.phase === 'away') {
      const o = B.body, from = o || m;
      const ax = m.x - from.x, az = m.z - from.z, l = Math.hypot(ax, az) || 1;
      press(l < 350 ? flyTo(w, from.x + (ax / l) * 500, from.z + (az / l) * 500 + 1, { agl: 90 }) : flyTo(w, from.x - (az / l) * 400, from.z + (ax / l) * 400, { agl: 90 }), w, want);
      if (R.kinds.size > B.had || B.t > 100) go('hunt');
    } else if (flying) {
      if (B.phase === 'hunt') {
        const c = B.prey;
        if (c && !c.alive) { B.body = c; B.prey = null; go('land'); } else {
          if (!c || c.gone || B.t > 50) { if (c) B.tries.set(c.id, (B.tries.get(c.id) || 0) + 3); B.prey = pick(); B.t = 0; B.run = 'climb'; if (B.prey) at('find'); }
          const p = B.prey;
          if (p) {
            const need = p.sp === 'deer' ? 78 : 48, h = need > 60 ? 100 : 55, room = need > 60 ? 380 : 220;
            const above = m.pos[1] - p.y, d = dist(p);
            if (B.run === 'climb') {
              if (above > h * 0.8 && d > room * 0.5 && d < room * 1.6) B.run = 'fall';
              const away = d < room * 0.7;
              const k = flyTo(w, away ? m.x * 2 - p.x : p.x, away ? m.z * 2 - p.z : p.z, { agl: h * 1.1 });
              if (above < h * 0.8) { k.y = Math.max(k.y, 0.35); k.flap = true; }
              press(k, w, want);
            } else {
              const v = { x: p.x, z: p.z, y: p.y + 0.4, vx: Math.sin(p.heading) * p.speed, vz: -Math.cos(p.heading) * p.speed };
              press(diveAt(w, v, { fold: d < 260, sprint: m.speed < need }), w, want);
              const d3 = Math.hypot(d, m.pos[1] - p.y);
              if (d3 < 14 + m.speed * 0.12 && B.pulse > 0.2) { want.add('KeyG'); B.pulse = 0; }
              if (above < -5 || (d < 40 && Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - m.x, m.z - p.z) - m.yaw), Math.cos(Math.atan2(p.x - m.x, m.z - p.z) - m.yaw))) > 1.5)) { B.run = 'climb'; B.tries.set(p.id, (B.tries.get(p.id) || 0) + 1); }
            }
          } else press(flyTo(w, m.x + Math.sin(m.yaw) * 400, m.z - Math.cos(m.yaw) * 400, { agl: 90 }), w, want);
        }
      } else if (B.phase === 'land') {
        const o = B.body;
        if (!o || o.gone || !(o.meat > 0.05) || B.t > 60) go('hunt');
        else {
          const d = dist(o);
          press(flyTo(w, o.x, o.z, { agl: 14 }), w, want);
          if (d < 40 && m.agl < 45 && !w.traveller.swoop && B.pulse > 1) { want.add('KeyF'); B.pulse = 0; }
        }
      } else go('hunt');
    } else {
      // On the ground, in whatever shape. Out of the water first.
      if (m.swimming) {
        let to = null;
        for (let r = 10; r < 300 && !to; r += 20) for (let a = 0; a < 6.28 && !to; a += 0.52) if (w.land.heightAt(m.x + Math.cos(a) * r, m.z + Math.sin(a) * r) > 0.6) to = [m.x + Math.cos(a) * r, m.z + Math.sin(a) * r];
        if (to) press(canter(w, to[0], to[1], { run: true }), w, want);
      } else if (R2 && B.phase === 'eat') {
        const o = B.body;
        if (T && dist(T) < 25) go('flee');
        else if (!o || o.gone || !(o.meat > 0.05) || B.t > 40 || (R.held && R.held.amount >= 0.62 * (BIG[o.sp] || 1))) { B.had = R.kinds.size; go('away'); }
        else if (dist(o) > 2.4 + o.S.length * 0.35) press(canter(w, o.x, o.z, { run: dist(o) > 20, stop: 2 }), w, want);
        else want.add('KeyG');
      } else if (R2 && (B.phase === 'away' || B.phase === 'flee')) {
        // Up and off: the wing is the fastest way out.
        if (B.pulse > 1.6) { want.add('KeyF'); B.pulse = 0; }
        if (B.phase === 'flee' && B.t > 3) { B.had ??= R.kinds.size; go('away'); }
      } else if (B.phase === 'eat' && R.wearing) {
        go('wear');
      } else if (B.phase === 'land' || (B.phase === 'eat' && B.body && B.body.meat > 0.05 && !B.body.gone)) {
        const o = B.body;
        if (T && dist(T) < 25) go('flee');
        else if (!o || o.gone || !(o.meat > 0.05) || B.t > 60) go('leave');
        else if (dist(o) > 2.4 + o.S.length * 0.35) press(canter(w, o.x, o.z, { run: dist(o) > 20, stop: 2 }), w, want);
        else { go('eat'); want.add('KeyG'); }
      } else if (B.phase === 'wear' || B.phase === 'flee') {
        if (T) {
          // Run from it, jinking; a hare that cannot be seen stays still.
          B.phase = 'flee';
          const ax = m.x - T.x, az = m.z - T.z, l = Math.hypot(ax, az) || 1;
          const k = canter(w, m.x + (ax / l) * 60, m.z + (az / l) * 60, { run: true, stop: 1 });
          k.run = true; k.y = 1;
          press(k, w, want);
          if (dist(T) < 6 && B.pulse > 1.4) { want.add('KeyQ'); B.pulse = 0; }
          if (R.wearing === 'hare' && dist(T) > 24) { want.clear(); want.add('KeyC'); }
        } else if (!R.raw && (done.escape !== null || B.t > 20)) go('leave');
        else if (R.raw && B.t > 140) go('leave');
        else if (R.wearing === 'hare' && R.raw) press({ face: w.traveller.look.yaw, y: 0 }, w, want);
        if (!R.wearing && B.phase !== 'flee') go('leave');
        if (!T && B.phase === 'flee' && w.time - B.hunted > 4) go('wear');
      } else if (B.phase === 'leave') {
        // A skin that is yours is folded away (X) and kept; then take wing.
        if (R.wearing && !R.raw) { if (B.pulse > 1.4) { want.add('KeyX'); B.pulse = 0; } }
        else if (B.pulse > 1.6) { want.add('KeyF'); B.pulse = 0; }
        if (B.t > 9) go('hunt');
      } else if (B.phase === 'hunt') {
        if (B.pulse > 1.2) { want.add('KeyF'); B.pulse = 0; }
      } else go('leave');
    }
    keys(want);
    f().tick(4);
    ticks += 4;
    while (pending.length && pending[0].at <= ticks) pictures.push([pending.shift().name, f().capture(2)]);
    if (!whole && Object.values(done).every((v) => v !== null) && visit === 'quiet' && done.beyond < w.time - 30) break;
  }
  keys(new Set());
  notes();
  return { done, seconds: Math.round(w.time), story: story.slice(0, 220), end: H.info(), pictures, meals, threats };
}
