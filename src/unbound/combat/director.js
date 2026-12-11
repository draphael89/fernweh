// The encounter director: there is always a fight worth having near by, each harder than the
// last, and calm between them.
//
//   calm   nothing is sent. The world's own wolves and bears may still find the player.
//   omen   a fight is coming: it is said in words, heard, and marked at the place it will come
//          from, for a few seconds before anything stands there.
//   fight  what came is alive and after the player. It ends when all of it is dead or has run,
//          or when the player has left it far behind (then it is taken away and not counted).
//
// Won, a fight mends the player a little and the next is a step harder (tune.js DIRECTOR.waves;
// past the last, they come round again with more health). On a stepped page (?paused=1, the
// checks) the director is off unless the page asks for it with ?fights=1, so that a check finds
// only what it put there; check.director.force() starts a named fight at once.
import { TAU, bearingTo, clamp } from '../../core/math.js';
import { DIRECTOR, FLOW, RIVAL, HIGH } from './tune.js';

/** @param {any} S the shared services @param {{ foes: any, rivals: any, rivalView: any }} parts */
export function createDirector(S, { foes, rivals, rivalView }) {
  const { game, player, life, time, bus, audio, fx, terrain, combat } = S;
  const rng = S.rng('combat:director');
  const D = DIRECTOR, asked = game.params?.get('fights');
  const st = {
    on: asked === '1' || (asked !== '0' && !game.stepped),
    state: 'calm', t: 0, next: D.first, won: 0, lost: 0, round: 0,
    /** @type {any} */ wave: null,
    /** @type {number[] | null} */ at: null,
    /** @type {number[]} */ sent: [],
    /** @type {any[]} */ wizards: [],
    total: 0, leftFor: 0, quietFor: 0, air: false,
  };
  bus.on('hit', ({ target, hit }) => {
    st.quietFor = 0;
    // Strike from the sky and the sky answers: a bird that rakes what walks from out of its
    // reach is hunted in its turn. (Without this the bird takes nothing from a fight on the ground.)
    const c = target.native;
    if (!c || hit.by !== player.combatant || player.form !== 'bird' || player.clear() <= HIGH) return;
    if ((c.sp !== 'wolf' && c.sp !== 'bear') || time.now - skyAt < D.sky.every) return;
    if (foes.list().filter((f) => f.sp === 'eagle').length >= D.sky.most) return;
    sky();
  });
  bus.on('fallen', () => { if (st.state !== 'calm') end(false, true); });

  // An eagle out of the sky for the bird, said and heard before it is near.
  let skyAt = -99;
  /** @type {{ id: number, until: number }[]} */
  const answered = [];
  function sky() {
    const m = player.middle(), face = player.facing();
    const a = Math.atan2(face[0], -face[2]) + rng.sign() * rng.range(0.5, 1.1);
    const x = m[0] + Math.sin(a) * D.sky.far, z = m[2] - Math.cos(a) * D.sky.far;
    const c = life.spawn('eagle', x, z, { size: 1, hunger: 0.9 });
    c.y = c.py = c.alt = Math.max(m[1] + D.sky.above, Math.max(terrain.height(x, z), 0) + 30);
    c.heading = bearingTo(x, z, m[0], m[2]);
    combat.adopt(c);
    foes.send(c);
    skyAt = time.now;
    answered.push({ id: c.id, until: time.now + D.sky.stay });
    S.say('The sky answers.', 3);
    audio.at('cry', [x, c.y, z], { size: 0.9, sp: 'eagle' }, 900);
    fx.light([x, c.y, z], { colour: fx.HUES.blood, power: 18, reach: 80, life: 2.5, rise: 2 });
    bus.emit('combat:sky', { c, at: [x, c.y, z] });
  }

  const members = () => {
    let n = 0;
    for (const id of st.sent) { const c = life.byId.get(id); if (c?.alive && foes.fledUntil(id) <= time.now) n++; }
    for (const r of st.wizards) if (r.c.alive) n++;
    return n;
  };

  // Dry ground a way off, to one side of where the player is heading rather than behind them.
  function place() {
    const f = player.feet(), face = player.facing(), a0 = Math.atan2(face[0], -face[2]);
    for (let i = 0; i < 14; i++) {
      const a = a0 + (i < 9 ? rng.range(-D.aside, D.aside) : rng.range(0, TAU)), d = rng.range(...D.far) * (i < 9 ? 1 : 0.8);
      const x = f[0] + Math.sin(a) * d, z = f[2] - Math.cos(a) * d, h = terrain.height(x, z);
      if (h > 0.6 && Math.abs(h - terrain.height(x + 6, z)) < 5 && Math.abs(h - terrain.height(x, z + 6)) < 5) return [x, h, z];
    }
    return null;
  }

  function omen(wave, air) {
    const at = place();
    if (!at && !air) { st.next = 6; return false; }
    const f = player.feet();
    Object.assign(st, { state: 'omen', t: 0, wave, at: at ?? [f[0], f[1], f[2]], air, sent: [], wizards: [], leftFor: 0, quietFor: 0 });
    S.say(wave.say, D.omen + 1.5);
    const where = [st.at[0], st.at[1] + (wave.eagle && !wave.wolf && !wave.bear && !wave.rival ? 60 : 2), st.at[2]];
    audio.at(wave.rival ? 'thunder' : wave.bear ? 'roar' : wave.eagle && !wave.wolf ? 'cry' : 'howl', where, { size: 0.9, sp: wave.bear ? 'bear' : wave.eagle && !wave.wolf ? 'eagle' : 'wolf' }, 900);
    audio.play('omen', {});
    fx.light(where, { colour: wave.rival ? fx.HUES.ember : fx.HUES.blood, power: 22, reach: 90, life: D.omen + 0.6, rise: D.omen });
    fx.ring([st.at[0], st.at[1] + 0.3, st.at[2]], { from: 26, to: 2, life: D.omen, width: 0.9, colour: wave.rival ? fx.HUES.ember : fx.HUES.blood, power: 3 });
    fx.column?.(where, { radius: 3, height: 26, life: D.omen + 1.5, kind: wave.rival ? 'ash' : 'dust', rise: 7 });
    if (wave.rival) rivalView.warm();
    bus.emit('combat:omen', { wave, at: st.at, lands: time.now + D.omen });
    return true;
  }

  function arrive() {
    const wave = st.wave, [x, , z] = /** @type {number[]} */ (st.at), f = player.feet();
    const tough = 1 + Math.min(D.growMost, D.grow * Math.max(0, st.won - D.waves.length + 1));
    const around = (i, n, r) => { const a = (i / Math.max(n, 1)) * TAU + rng() * 0.6, d = r * (0.5 + 0.5 * rng()); return [x + Math.sin(a) * d, z + Math.cos(a) * d]; };
    const send = (sp, n, size, r) => {
      for (let i = 0; i < n; i++) {
        const [px, pz] = around(i, n, r);
        if (terrain.height(px, pz) < 0.3 && sp !== 'eagle') continue;
        const c = life.spawn(sp, px, pz, { size: typeof size === 'function' ? size(i) : size, hunger: 0.9 });
        c.heading = bearingTo(px, pz, f[0], f[2]);
        if (sp === 'eagle') { c.y = c.py = c.alt = Math.max(terrain.height(px, pz), 0) + 70 + 8 * i; }
        st.sent.push(c.id);
        // What the director sends is as hard as the round asks.
        const cc = combat.adopt(c);
        if (cc && tough > 1) { cc.maxHp *= tough; cc.hp = cc.maxHp; }
        foes.send(c);
      }
    };
    if (wave.wolf) send('wolf', wave.wolf, (i) => (i < (wave.alpha ?? 0) ? 1.35 : rng.range(0.9, 1.08)), 9);
    if (wave.bear) send('bear', wave.bear, () => rng.range(1, 1.15), 12);
    if (wave.eagle) send('eagle', wave.eagle, 1, 40);
    for (let i = 0; i < (wave.rival ?? 0); i++) {
      const [px, pz] = wave.rival > 1 ? around(i, wave.rival, 10) : [x, z];
      const r = rivals.spawn(px, pz, { tier: Math.floor(st.won / 3), hp: RIVAL.hp * tough });
      if (!r) continue;
      st.wizards.push(r);
      if (st.air) rivals.shift(r, 'bird');
    }
    Object.assign(st, { state: 'fight', t: 0, total: st.sent.length + st.wizards.length, round: st.round + 1 });
    bus.emit('combat:fight', { wave, at: st.at, total: st.total });
  }

  // The fight is over: won, or left behind and taken away.
  function end(won, fell = false) {
    for (const id of st.sent) {
      foes.recall(id);
      const c = life.byId.get(id);
      if (!won && !fell && c?.alive) life.remove(c);
    }
    for (const r of st.wizards) if (r.c.alive) rivals.remove(r);
    if (won) {
      st.won++;
      player.heal(FLOW.won);
      S.say(st.won % 3 === 0 ? 'Calm. For now.' : 'Calm.', 3);
      audio.play('victory', {});
      const at = player.middle();
      fx.ring(at, { from: 0.6, to: 9, life: 0.8, width: 0.8, colour: fx.HUES.gold, power: 2, soft: 1 });
    } else if (fell) st.lost++;
    bus.emit('combat:calm', { won, fell, round: st.round, wonSoFar: st.won });
    Object.assign(st, { state: 'calm', t: 0, next: fell ? D.calm[1] : rng.range(...D.calm), wave: null, at: null, sent: [], wizards: [], total: 0 });
  }

  function pick() {
    const air = player.form === 'bird' && player.clear() > HIGH * 4;
    const table = air ? D.air : D.waves, i = air ? Math.min(Math.floor(st.won / 2), table.length - 1) : st.won < table.length ? st.won : table.length - 4 + ((st.won - table.length) % 4);
    return { wave: table[clamp(i, 0, table.length - 1)], air };
  }

  function step(dt) {
    st.t += dt;
    // An eagle that answered does not hunt for ever.
    for (let i = answered.length - 1; i >= 0; i--) {
      const a = answered[i], c = life.byId.get(a.id);
      if (c?.alive && time.now < a.until) continue;
      if (c?.alive) foes.recall(a.id);
      answered.splice(i, 1);
    }
    if (st.state === 'calm') {
      if (!st.on || !player.alive || player.form === 'dolphin' || player.fallen !== null) return;
      // Nothing is sent while the world's own hunters already have the player.
      if (foes.size || rivals.count) { st.next = Math.max(st.next, 5); return; }
      st.next -= dt;
      if (st.next <= 0) { const p = pick(); omen(p.wave, p.air); }
      return;
    }
    if (st.state === 'omen') { if (st.t >= D.omen) arrive(); return; }
    // The fight.
    const left = members();
    if (!left) return end(true);
    const f = player.feet();
    let nearest = Infinity;
    for (const id of st.sent) { const c = life.byId.get(id); if (c?.alive) nearest = Math.min(nearest, Math.hypot(c.x - f[0], c.z - f[2])); }
    for (const r of st.wizards) if (r.c.alive) nearest = Math.min(nearest, Math.hypot(r.c.x - f[0], r.c.z - f[2]));
    st.leftFor = nearest > D.leave ? st.leftFor + dt : 0;
    st.quietFor += dt;
    if (st.leftFor > D.left || st.quietFor > D.stale) end(false);
  }

  return {
    step, state: st,
    /** What the HUD shows of it: { state, say, at, left, total, lands } */
    get shown() {
      if (st.state === 'calm') return null;
      return { state: st.state, say: st.wave?.say ?? '', at: st.at, left: st.state === 'fight' ? members() : 0, total: st.total, lands: st.state === 'omen' ? D.omen - st.t : 0, round: st.round + (st.state === 'omen' ? 1 : 0) };
    },
    check: {
      get state() { return st.state; },
      get on() { return st.on; },
      set on(v) { st.on = !!v; },
      get next() { return st.next; },
      set next(v) { st.next = v; },
      get won() { return st.won; },
      set won(v) { st.won = v; },
      get round() { return st.round; },
      get left() { return st.state === 'fight' ? members() : 0; },
      get total() { return st.total; },
      get at() { return st.at; },
      get sent() { return [...st.sent]; },
      get wave() { return st.wave; },
      get answered() { return answered.map((a) => a.id); },
      /** Starts a fight at once: a wave by its place in the table, or one made up ({ wolf: 3 }). @param {number | object} what @param {boolean} [air] */
      force(what, air = false) {
        if (st.state !== 'calm') end(false);
        const wave = typeof what === 'number' ? (air ? D.air : D.waves)[what] : { say: 'It comes.', ...what };
        return omen(wave, air);
      },
      end: () => { if (st.state !== 'calm') end(false); },
    },
  };
}
