// The sound of the world being broken (docs/unbound/fx.md): made here from sines and noise, not
// played from recordings. A blast is a crack, a blow in the chest and a long rumble; a collapse
// grinds; thunder tears and then rolls; fire roars; a whirlwind howls; things flung past whoosh;
// a blow lands.
//
// Every voice is a function of (k, t, how): k is where it goes (the game's sound, handed over by
// src/audio/audio.js voice(); or an OfflineAudioContext's, when tools/unbound/fx.mjs writes each
// to a file to be measured), t is when in that context's time, so the same code is heard and
// judged. Each keeps weight between 60 and 300 Hz as well as below it: the deepest part alone
// is silent on a small speaker.
//
// Sound is slow. A blast a kilometre off is seen at once and heard three seconds later, and by
// then it is mostly its low end: placed() works that out from the distance.

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, k) => a + (b - a) * k;
const step = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };

export const SOUND_SPEED = 343;      // m/s
export const LATE_MOST = 5;          // s: no sound comes later than this, however far

/** How long after it is seen a thing `distance` metres off is heard. */
export const lateBy = (distance) => Math.min(Math.max(distance, 0) / SOUND_SPEED, LATE_MOST);

const curves = new WeakMap();
function curveOf(ctx) {
  let c = curves.get(ctx);
  if (!c) {
    c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    curves.set(ctx, c);
  }
  return c;
}

// The small things every voice is built from. Whatever is made is kept in `nodes`, to be let go.
function maker(k, nodes) {
  const { ctx } = k;
  const add = (n) => (nodes.push(n), n);
  return {
    gain: (v = 0) => { const g = add(ctx.createGain()); g.gain.value = v; return g; },
    filter: (type, f, q = 0.7) => { const b = add(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; },
    osc: (type, f, from, to) => { const o = add(ctx.createOscillator()); o.type = type; o.frequency.value = f; o.start(from); o.stop(to); return o; },
    noise: (buffer, rate, from, to) => {
      const s = add(ctx.createBufferSource());
      s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
      s.start(from, k.chance() * 4);
      s.stop(to);
      return s;
    },
    shaper: () => { const w = add(ctx.createWaveShaper()); w.curve = curveOf(ctx); return w; },
    // [[seconds after t, value], ...] joined by straight lines.
    line: (param, t, points) => {
      param.setValueAtTime(points[0][1], t + points[0][0]);
      for (let i = 1; i < points.length; i++) param.linearRampToValueAtTime(points[i][1], t + points[i][0]);
    },
    // Up at once and then dying away: `peak` after `rise` seconds, a thousandth of it `fall` later.
    hit: (param, t, peak, rise, fall) => {
      param.setValueAtTime(0.0001, t);
      param.linearRampToValueAtTime(Math.max(peak, 0.0002), t + rise);
      param.exponentialRampToValueAtTime(Math.max(peak * 0.001, 0.0001), t + rise + fall);
      param.linearRampToValueAtTime(0, t + rise + fall + 0.02);
    },
  };
}

// Where it comes from. Distance takes the level and the top end, and gives it to the hall; the
// low end travels. Returns the node to play into, and how late it is.
function placed(k, how, { loud = 1, reach = 400, bright = 14000, floor = 0.02, hall = 0 } = {}) {
  const { ctx, buses } = k, d = clamp(how.distance ?? 100, 0, 30000);
  const input = ctx.createGain();
  input.gain.value = loud * Math.max(floor, 1 / (1 + d / reach));
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = lerp(bright, Math.min(bright, 420), step(150, 5000, d));
  lp.Q.value = 0.5;
  const pan = ctx.createStereoPanner();
  pan.pan.value = clamp(how.pan ?? 0, -1, 1) * lerp(0.8, 0.4, step(200, 3000, d));
  const dry = ctx.createGain(), wet = ctx.createGain(), away = step(120, 3000, d);
  dry.gain.value = 1 - 0.4 * away;
  wet.gain.value = clamp(0.12 + 0.55 * away + hall);
  input.connect(lp).connect(pan);
  pan.connect(dry).connect(buses.near);
  pan.connect(wet).connect(buses.far);
  return { input, pan, nodes: [input, lp, pan, dry, wet], late: lateBy(d), d };
}

const done = (k, name, end, nodes) => { k.voices?.add(name, end, nodes); return { end, nodes }; };
const many = (k, name, most) => (k.voices?.count(name) ?? 0) >= most;

/**
 * A blast. size: 0.3 a burst at your feet, 1 a smiting, 2 and over the end of a hill.
 * @param {any} k @param {number} t @param {{ distance?: number, pan?: number, size?: number }} [how]
 */
function blast(k, t, how = {}) {
  if (many(k, 'ub-blast', 5)) return null;
  const size = clamp(how.size ?? 1, 0.25, 3), p = placed(k, how, { loud: 0.95 + 0.3 * Math.min(size, 2), reach: 520 + 420 * size, bright: 15000, floor: 0.03, hall: 0.1 });
  const at = t + p.late, tail = 3.2 + 2.6 * size, end = at + tail + 0.4, m = maker(k, p.nodes);
  const near = 1 - step(80, 1400, p.d);
  // The blow in the chest: a sine falling from a drum's note to the floor of hearing.
  const sub = m.osc('sine', 80, at, at + 2.4 + size), subG = m.gain(0), subS = m.shaper();
  sub.frequency.setValueAtTime(92 / size ** 0.3, at);
  sub.frequency.exponentialRampToValueAtTime(31, at + 0.5 + 0.2 * size);
  m.hit(subG.gain, at, 1.15, 0.008, 1.5 + 0.8 * size);
  sub.connect(subG).connect(subS).connect(p.input);
  // Its body, an octave up, driven hard so that a small speaker has something to say.
  const body = m.osc('triangle', 150, at, at + 1.2), bodyG = m.gain(0), bodyS = m.shaper();
  body.frequency.setValueAtTime(176 / size ** 0.25, at);
  body.frequency.exponentialRampToValueAtTime(54, at + 0.32);
  m.hit(bodyG.gain, at, 0.85, 0.004, 0.7 + 0.3 * size);
  body.connect(bodyG).connect(bodyS).connect(p.input);
  // The crack that leads it, only near at hand.
  if (near > 0.02) {
    const crack = m.noise(k.noise.white, 1, at, at + 0.4), hp = m.filter('highpass', 1500, 0.6), cg = m.gain(0);
    m.hit(cg.gain, at, 0.85 * near, 0.002, 0.16);
    crack.connect(hp).connect(cg).connect(p.input);
  }
  // The air torn: noise that begins wide and closes down.
  const air = m.noise(k.noise.pink, 0.9, at, at + 1.8), alp = m.filter('lowpass', 2600, 0.6), ag = m.gain(0);
  alp.frequency.setValueAtTime(2600, at);
  alp.frequency.exponentialRampToValueAtTime(170, at + 0.9);
  m.hit(ag.gain, at, 0.95, 0.006, 1.2);
  air.connect(alp).connect(ag).connect(p.input);
  // And the long roll after, swelling and failing, as it comes back off the land.
  const roll = m.noise(k.noise.brown, 0.8, at, end), rlp = m.filter('lowpass', 150, 0.7), rhp = m.filter('highpass', 28, 0.7), rg = m.gain(0), wob = m.gain(1);
  const pts = [[0, 0], [0.12, 0.9]];
  for (let s = 0.5; s < tail; s += 0.42) pts.push([s, 0.9 * (1 - s / tail) ** 1.6 * (0.55 + 0.45 * k.chance())]);
  pts.push([tail, 0]);
  m.line(rg.gain, at, pts);
  roll.connect(rlp).connect(rhp).connect(rg).connect(wob).connect(p.input);
  const mid = m.noise(k.noise.pink, 0.5, at, end), mbp = m.filter('bandpass', 210, 0.8), mg = m.gain(0);
  m.line(mg.gain, at, [[0, 0], [0.1, 0.5], [tail * 0.5, 0.16], [tail, 0]]);
  mid.connect(mbp).connect(mg).connect(p.input);
  return { ...done(k, 'ub-blast', end, p.nodes), late: p.late, tail };
}

/**
 * The ground giving way: grinding, with stones striking in it.
 * @param {any} k @param {number} t @param {{ distance?: number, pan?: number, seconds?: number, strength?: number }} [how]
 */
function collapse(k, t, how = {}) {
  if (many(k, 'ub-collapse', 3)) return null;
  const secs = clamp(how.seconds ?? 4, 1, 12), s = clamp(how.strength ?? 1, 0.2, 2);
  const p = placed(k, how, { loud: 0.8 * s, reach: 600, bright: 9000, floor: 0.03, hall: 0.1 });
  const at = t + p.late, end = at + secs + 0.5, m = maker(k, p.nodes);
  const low = m.noise(k.noise.brown, 0.7, at, end), lp = m.filter('lowpass', 130, 0.8), lg = m.gain(0);
  const pts = [[0, 0], [0.25, 0.9]];
  for (let x = 0.6; x < secs; x += 0.33) pts.push([x, (0.45 + 0.55 * k.chance()) * (1 - (x / secs) ** 2)]);
  pts.push([secs, 0]);
  m.line(lg.gain, at, pts);
  low.connect(lp).connect(lg).connect(p.input);
  // Gravel: noise in the middle, let through in bursts.
  const grit = m.noise(k.noise.pink, 1.3, at, end), bp = m.filter('bandpass', 620, 0.7), gg = m.gain(0);
  const gp = [[0, 0]];
  for (let x = 0.05; x < secs; x += 0.07 + 0.1 * k.chance()) gp.push([x, k.chance() ** 2 * 0.55 * (1 - x / secs)]);
  gp.push([secs, 0]);
  m.line(gg.gain, at, gp);
  grit.connect(bp).connect(gg).connect(p.input);
  // Stones striking.
  for (let x = 0.1; x < secs * 0.9; x += 0.18 + 0.5 * k.chance()) {
    const f = 60 + 90 * k.chance(), o = m.osc('sine', f, at + x, at + x + 0.5), g = m.gain(0), sh = m.shaper();
    o.frequency.setValueAtTime(f * 1.8, at + x);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, at + x + 0.2);
    m.hit(g.gain, at + x, 0.5 * (0.4 + 0.6 * k.chance()) * (1 - x / secs), 0.004, 0.3);
    o.connect(g).connect(sh).connect(p.input);
  }
  return done(k, 'ub-collapse', end, p.nodes);
}

/**
 * Thunder from a bolt: it tears, and then it rolls.
 * @param {any} k @param {number} t @param {{ distance?: number, pan?: number, power?: number }} [how]
 */
function thunder(k, t, how = {}) {
  if (many(k, 'ub-thunder', 4)) return null;
  const power = clamp(how.power ?? 1, 0.2, 2), p = placed(k, how, { loud: 0.85 * power, reach: 700, bright: 16000, floor: 0.04, hall: 0.2 });
  const at = t + p.late, tail = 2.6 + 1.6 * power, end = at + tail + 0.3, m = maker(k, p.nodes), near = 1 - step(100, 1500, p.d);
  // The tear: a handful of cracks on each other's heels.
  let x = 0;
  for (let i = 0; i < 5 && near > 0.02; i++) {
    const c = m.noise(k.noise.white, 1 + 0.4 * k.chance(), at + x, at + x + 0.2), hp = m.filter('highpass', 2200 - 300 * i, 0.7), g = m.gain(0);
    m.hit(g.gain, at + x, (0.9 - 0.12 * i) * near, 0.001, 0.07 + 0.03 * i);
    c.connect(hp).connect(g).connect(p.input);
    x += 0.018 + 0.05 * k.chance();
  }
  const rip = m.noise(k.noise.pink, 1.2, at, at + 0.9), bp = m.filter('bandpass', 3200, 0.9), rg = m.gain(0);
  bp.frequency.setValueAtTime(3200, at);
  bp.frequency.exponentialRampToValueAtTime(260, at + 0.55);
  m.hit(rg.gain, at, 0.9, 0.004, 0.75);
  rip.connect(bp).connect(rg).connect(p.input);
  const thump = m.osc('sine', 70, at, at + 1), tg = m.gain(0), ts = m.shaper();
  thump.frequency.setValueAtTime(120, at);
  thump.frequency.exponentialRampToValueAtTime(40, at + 0.3);
  m.hit(tg.gain, at, 0.9, 0.005, 0.7);
  thump.connect(tg).connect(ts).connect(p.input);
  // The roll: low noise in three or four slow swells.
  const roll = m.noise(k.noise.brown, 0.9, at, end), lp = m.filter('lowpass', 230, 0.6), g = m.gain(0);
  const pts = [[0, 0], [0.08, 0.8]];
  for (let s = 0.4; s < tail; s += 0.5) pts.push([s, (0.35 + 0.65 * k.chance()) * (1 - s / tail) ** 1.3]);
  pts.push([tail, 0]);
  m.line(g.gain, at, pts);
  roll.connect(lp).connect(g).connect(p.input);
  return { ...done(k, 'ub-thunder', end, p.nodes), late: p.late };
}

// A sound that lasts as long as its cause, and is carried about with it: returns
// { place(distance, pan), stop(), end }.
function standing(k, t, how, name, most, opts, build) {
  if (many(k, name, most)) return null;
  const secs = clamp(how.seconds ?? 6, 0.5, 40), p = placed(k, how, opts), m = maker(k, p.nodes);
  const at = t + Math.min(p.late, 1), end = at + secs + 0.6, env = m.gain(0);
  m.line(env.gain, at, [[0, 0], [Math.min(0.5, secs * 0.25), 1], [secs * 0.7, 0.8], [secs, 0]]);
  env.connect(p.input);
  build(m, env, at, end, secs);
  const v = done(k, name, end, p.nodes);
  return {
    ...v,
    place(distance, pan) {
      const now = k.ctx.currentTime;
      p.input.gain.setTargetAtTime(opts.loud * Math.max(opts.floor ?? 0.02, 1 / (1 + distance / opts.reach)), now, 0.2);
      p.pan.pan.setTargetAtTime(clamp(pan, -1, 1) * 0.7, now, 0.2);
    },
    stop() {
      const now = k.ctx.currentTime;
      env.gain.cancelScheduledValues(now);
      env.gain.setTargetAtTime(0, now, 0.25);
    },
  };
}

/** Fire: a roar under, a flutter over it, and the snap of what burns. how: { distance, pan, seconds, power } */
function fire(k, t, how = {}) {
  const power = clamp(how.power ?? 1, 0.2, 2.5);
  return standing(k, t, how, 'ub-fire', 3, { loud: 0.5 + 0.28 * power, reach: 140 + 110 * power, bright: 11000, floor: 0.01 }, (m, out, at, end) => {
    const roar = m.noise(k.noise.brown, 1.1, at, end), lp = m.filter('lowpass', 260 + 90 * power, 0.9), rg = m.gain(0.95);
    roar.connect(lp).connect(rg).connect(out);
    // The flutter of the flames: the middle, pushed up and down a dozen times a second.
    const flut = m.noise(k.noise.pink, 0.8, at, end), bp = m.filter('bandpass', 520, 0.6), fg = m.gain(0.3), lfo = m.osc('sine', 11.3, at, end), depth = m.gain(0.2), lfo2 = m.osc('sine', 4.1, at, end), depth2 = m.gain(0.12);
    lfo.connect(depth).connect(fg.gain);
    lfo2.connect(depth2).connect(fg.gain);
    flut.connect(bp).connect(fg).connect(out);
    if (k.noise.crackle) {
      const snap = m.noise(k.noise.crackle, 1, at, end), hp = m.filter('highpass', 1400, 0.7), sg = m.gain(0.5);
      snap.connect(hp).connect(sg).connect(out);
    }
  });
}

/** A whirlwind or a dark star: a howl that wavers, and a drone under it. how: { distance, pan, seconds, power, dark } */
function howl(k, t, how = {}) {
  const power = clamp(how.power ?? 1, 0.2, 2.5), dark = !!how.dark;
  return standing(k, t, how, 'ub-howl', 2, { loud: 0.55 + 0.25 * power, reach: 260 + 160 * power, bright: 9000, floor: 0.012 }, (m, out, at, end, secs) => {
    const wind = m.noise(k.noise.pink, dark ? 0.5 : 1, at, end);
    for (const [f, q, level, rate] of dark ? [[92, 5, 1.1, 0.13], [184, 7, 0.55, 0.21], [61, 3, 0.9, 0.09]] : [[330, 3.2, 0.8, 0.31], [540, 4.5, 0.42, 0.47], [170, 2, 0.8, 0.19]]) {
      const bp = m.filter('bandpass', f, q), g = m.gain(level), lfo = m.osc('sine', rate * (0.8 + 0.4 * k.chance()), at, end), depth = m.gain(f * 0.3);
      lfo.connect(depth).connect(bp.frequency);
      wind.connect(bp).connect(g).connect(out);
    }
    const drone = m.noise(k.noise.brown, 0.6, at, end), lp = m.filter('lowpass', dark ? 110 : 150, 1.2), dg = m.gain(dark ? 1.3 : 0.8);
    drone.connect(lp).connect(dg).connect(out);
    if (dark) {
      // It sings one low falling note the whole time it is there.
      const o = m.osc('sawtooth', 46, at, end), og = m.gain(0.2), olp = m.filter('lowpass', 240, 2), sh = m.shaper();
      o.frequency.setValueAtTime(52, at);
      o.frequency.linearRampToValueAtTime(40, at + secs);
      o.connect(olp).connect(og).connect(sh).connect(out);
    }
  });
}

/** Something flung past, or the air itself arriving. how: { distance, pan, power, seconds } */
function whoosh(k, t, how = {}) {
  if (many(k, 'ub-whoosh', 6)) return null;
  const power = clamp(how.power ?? 1, 0.1, 2), secs = clamp(how.seconds ?? 0.6, 0.15, 3);
  const p = placed(k, how, { loud: 0.55 * power, reach: 220, bright: 12000, floor: 0.02 });
  const at = t + Math.min(p.late, 1.2), end = at + secs + 0.1, m = maker(k, p.nodes);
  const n = m.noise(k.noise.pink, 1.1, at, end), bp = m.filter('bandpass', 300, 1.1), g = m.gain(0);
  bp.frequency.setValueAtTime(240, at);
  bp.frequency.exponentialRampToValueAtTime(1500 + 500 * power, at + secs * 0.45);
  bp.frequency.exponentialRampToValueAtTime(280, at + secs);
  m.line(g.gain, at, [[0, 0], [secs * 0.4, 1], [secs, 0]]);
  n.connect(bp).connect(g).connect(p.input);
  const low = m.noise(k.noise.brown, 1, at, end), lp = m.filter('lowpass', 190, 0.7), lg = m.gain(0);
  m.line(lg.gain, at, [[0, 0], [secs * 0.5, 0.8], [secs, 0]]);
  low.connect(lp).connect(lg).connect(p.input);
  return done(k, 'ub-whoosh', end, p.nodes);
}

/** A blow landed. how: { distance, pan, heavy, killed, kind: 'melee' | 'spell' | 'fire' } */
function hit(k, t, how = {}) {
  if (many(k, 'ub-hit', 8)) return null;
  const heavy = how.heavy ? 1 : 0, spell = how.kind === 'spell';
  const p = placed(k, how, { loud: 0.62 + 0.3 * heavy, reach: 90, bright: 13000, floor: 0.01 });
  const at = t + Math.min(p.late, 0.6), end = at + 0.7 + 0.5 * heavy, m = maker(k, p.nodes);
  const f = 150 + 60 * k.chance(), o = m.osc('sine', f, at, end), g = m.gain(0), sh = m.shaper();
  o.frequency.setValueAtTime(f * 1.7, at);
  o.frequency.exponentialRampToValueAtTime(f * (heavy ? 0.33 : 0.5), at + 0.11 + 0.1 * heavy);
  m.hit(g.gain, at, 0.95, 0.003, 0.2 + 0.4 * heavy);
  o.connect(g).connect(sh).connect(p.input);
  const c = m.noise(k.noise.white, 1, at, at + 0.2), bp = m.filter(spell ? 'highpass' : 'bandpass', spell ? 3000 : 2300, 0.9), cg = m.gain(0);
  m.hit(cg.gain, at, 0.6, 0.001, spell ? 0.14 : 0.06);
  c.connect(bp).connect(cg).connect(p.input);
  if (spell) {
    // A struck glass note over it.
    const r = m.osc('sine', 880 + 440 * k.chance(), at, at + 0.5), rg = m.gain(0);
    m.hit(rg.gain, at, 0.16, 0.002, 0.4);
    r.connect(rg).connect(p.input);
  }
  if (heavy) {
    const low = m.osc('sine', 60, at, end), lg = m.gain(0), ls = m.shaper();
    low.frequency.setValueAtTime(84, at);
    low.frequency.exponentialRampToValueAtTime(38, at + 0.3);
    m.hit(lg.gain, at, 1, 0.005, 0.8);
    low.connect(lg).connect(ls).connect(p.input);
  }
  return done(k, 'ub-hit', end, p.nodes);
}

/** A thrown stone come down. how: { distance, pan, size (m), hard (m/s) } */
function thud(k, t, how = {}) {
  if (many(k, 'ub-thud', 7)) return null;
  const size = clamp(how.size ?? 1, 0.2, 5), hard = clamp((how.hard ?? 20) / 40, 0.15, 1.3);
  const p = placed(k, how, { loud: 0.5 * hard * (0.6 + 0.25 * size), reach: 120, bright: 7000, floor: 0.008 });
  const at = t + Math.min(p.late, 1.5), end = at + 0.6, m = maker(k, p.nodes);
  const f = 150 / size ** 0.5, o = m.osc('sine', f, at, end), g = m.gain(0), sh = m.shaper();
  o.frequency.setValueAtTime(f * 1.5, at);
  o.frequency.exponentialRampToValueAtTime(f * 0.5, at + 0.12);
  m.hit(g.gain, at, 0.9, 0.003, 0.28);
  o.connect(g).connect(sh).connect(p.input);
  const n = m.noise(k.noise.pink, 1.4, at, at + 0.25), bp = m.filter('bandpass', 900, 0.8), ng = m.gain(0);
  m.hit(ng.gain, at, 0.4, 0.002, 0.12);
  n.connect(bp).connect(ng).connect(p.input);
  return done(k, 'ub-thud', end, p.nodes);
}

/** A bolt's own snap and buzz, at the hand that threw it. how: { distance, pan, power } */
function zap(k, t, how = {}) {
  if (many(k, 'ub-zap', 4)) return null;
  const power = clamp(how.power ?? 1, 0.2, 2), p = placed(k, how, { loud: 0.5 * power, reach: 160, bright: 15000, floor: 0.01 });
  const at = t + Math.min(p.late, 0.5), end = at + 0.6, m = maker(k, p.nodes);
  const o = m.osc('sawtooth', 110, at, end), bp = m.filter('bandpass', 1900, 2.5), g = m.gain(0), sh = m.shaper();
  o.frequency.setValueAtTime(140, at);
  o.frequency.linearRampToValueAtTime(92, at + 0.4);
  m.line(g.gain, at, [[0, 0], [0.004, 0.9], [0.06, 0.25], [0.11, 0.7], [0.16, 0.2], [0.2, 0.5], [0.5, 0]]);
  o.connect(sh).connect(bp).connect(g).connect(p.input);
  const c = m.noise(k.noise.white, 1, at, at + 0.3), hp = m.filter('highpass', 3500, 0.7), cg = m.gain(0);
  m.line(cg.gain, at, [[0, 0], [0.002, 0.8], [0.05, 0.1], [0.11, 0.5], [0.15, 0.05], [0.2, 0.3], [0.3, 0]]);
  c.connect(hp).connect(cg).connect(p.input);
  return done(k, 'ub-zap', end, p.nodes);
}

/** Power gathering: a note and its breath climbing. how: { seconds, power } */
function charge(k, t, how = {}) {
  if (many(k, 'ub-charge', 2)) return null;
  const secs = clamp(how.seconds ?? 0.6, 0.2, 4), p = placed(k, { distance: 0, pan: 0 }, { loud: 0.36 * clamp(how.power ?? 1, 0.3, 2), reach: 100, bright: 12000 });
  const end = t + secs + 0.2, m = maker(k, p.nodes);
  const n = m.noise(k.noise.pink, 1, t, end), bp = m.filter('bandpass', 300, 3), g = m.gain(0);
  bp.frequency.setValueAtTime(260, t);
  bp.frequency.exponentialRampToValueAtTime(2600, t + secs);
  m.line(g.gain, t, [[0, 0], [secs * 0.9, 1], [secs + 0.05, 0]]);
  n.connect(bp).connect(g).connect(p.input);
  const o = m.osc('sine', 70, t, end), og = m.gain(0), sh = m.shaper();
  o.frequency.setValueAtTime(55, t);
  o.frequency.exponentialRampToValueAtTime(220, t + secs);
  m.line(og.gain, t, [[0, 0], [secs * 0.9, 0.55], [secs + 0.05, 0]]);
  o.connect(og).connect(sh).connect(p.input);
  return done(k, 'ub-charge', end, p.nodes);
}

export const VOICES = { blast, collapse, thunder, fire, howl, whoosh, hit, thud, zap, charge };
