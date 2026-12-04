import { createWorld } from './world.js';
import { skinRules } from '../../src/hunt/rules/skins.js';
import { tableRules } from '../../src/hunt/rules/table.js';
import { createBot } from './bots.js';

export const RULES = {
  R1h: (w, o = {}) => skinRules(w, { person: true, ...o }),
  R1: (w, o = {}) => skinRules(w, { person: false, ...o }),
  R2: (w, o = {}) => tableRules(w, o),
};

// One session: what happened, and how the minutes were spent.
export function session(gl, { seed, rules = 'R1h', bot = 'skilled', minutes = 20, on = true, blind = false, dice = 1, at = null, hours = 17.9, keep = false, closed = false, sixfold = false } = {}) {
  const t0 = performance.now();
  const w = createWorld(gl, seed, { at, hours, closed });
  const census = () => { const n = {}; for (const c of w.life.creatures) if (c.alive && !c.gone && c.id !== 0) n[c.sp] = (n[c.sp] || 0) + 1; return n; };
  const before = closed ? census() : null;
  if (sixfold) {
    // The control for the web: every take costs five more of its kind.
    const kill = w.life.kill.bind(w.life);
    w.life.kill = (hunter, prey, cause) => {
      const ev = kill(hunter, prey, cause);
      if (hunter.id !== 0) return ev;
      const same = w.life.creatures.filter((c) => c.alive && c.id !== 0 && c.sp === prey.sp).sort((p, q) => Math.hypot(p.x - prey.x, p.z - prey.z) - Math.hypot(q.x - prey.x, q.z - prey.z));
      for (const c of same.slice(0, 5)) w.life.die(c, 'kill', { ev });
      return ev;
    };
  }
  const r = RULES[rules](w, { on });
  const b = createBot(w, bot, { seed: dice, blind });
  const states = [], src = [], foot = [];
  const came = [];
  w.life.on((e) => {
    if (e.who.length > 1 && e.who[1] === 0 && ['hunt', 'charge', 'stoop', 'rise'].includes(e.type)) came.push({ t: w.time, by: e.sp[0], type: e.type });
  });
  const steps = Math.round(minutes * 60 * 120);
  const low = closed ? census() : null;
  for (let i = 0; i < steps; i++) {
    w.step(b.decide());
    if (low && i % 1200 === 0) { const n = census(); for (const sp in low) low[sp] = Math.min(low[sp], n[sp] || 0); }
    if (i % 30 === 0) { const v = state(w, r, b); states.push(v.s); src.push(v.src); foot.push(v.foot); }
  }
  for (const l of w.log) if (l.type === 'follow') came.push({ t: l.t, by: 'follower', type: 'follow' });
  for (const l of w.log) if (l.type === 'gleaner') came.push({ t: l.t, by: 'gleaner', type: 'gleaner' });
  came.sort((x, y) => x.t - y.t);
  const share = (k) => Number((states.filter((s) => s === k).length / states.length).toFixed(3));
  // Spells: hunted runs of at least two seconds, a minute apart to count as another.
  let spells = 0, fresh = false, last = -999, run = 0, longest = 0, calm = 0;
  const firstEat = r.first.eat ?? Infinity;
  states.forEach((s, i) => {
    const t = i * 0.25;
    if (s === 'hunted') {
      if (run === 0 && t - last > 60) fresh = true;
      run += 0.25;
      if (run === 2 && fresh) { spells++; fresh = false; }
      last = t;
    } else run = 0;
    calm = s === 'calm' ? calm + 0.25 : 0;
    if (t > firstEat) longest = Math.max(longest, calm);
  });
  // Hunted runs while on foot or hoof, gaps of two seconds or less joined.
  const ground = [];
  let start = -1, end = -1;
  states.forEach((s, i) => {
    if (s !== 'hunted' || !foot[i]) return;
    if (start < 0 || i - end > 9) { if (start >= 0) ground.push((end - start + 1) * 0.25); start = i; }
    end = i;
  });
  if (start >= 0) ground.push((end - start + 1) * 0.25);
  const log = w.log;
  const count = (type, f = () => true) => log.filter((l) => l.type === type && f(l)).length;
  const meals = log.filter((l) => l.type === 'wear' || (rules === 'R2' && l.type === 'meal')).map((l) => l.t);
  const found = meals.filter((t) => came.some((c) => c.t > t && c.t < t + 180)).length;
  return {
    log: keep ? log : undefined,
    seed, rules, bot, on, ms: Math.round(performance.now() - t0), before, low, after: closed ? census() : null,
    firstKill: r.first.kill ?? null, firstEat: r.first.eat ?? null, firstThreat: came[0]?.t ?? null,
    kills: count('kill'), glances: count('glance'), swings: count('swing'), eaten: r.eaten, held: r.holding(), standing: r.standing(),
    caught: count('caught') + count('torn'), caughtBy: log.filter((l) => l.type === 'caught' || l.type === 'torn').map((l) => `${l.by}${l.kind ? ':' + l.kind : ''}@${Math.round(l.t)}`),
    lost: log.filter((l) => l.type === 'lost').map((l) => `${l.kind}/${l.why}`),
    came: came.map((c) => `${c.by}@${Math.round(c.t)}`), meals: meals.length, found,
    shares: { calm: share('calm'), hunting: share('hunting'), hunted: share('hunted'), dreading: share('dreading') }, spells, longestCalm: Math.round(longest),
    byEye: Number((src.filter((x) => x === 'eye').length / src.length).toFixed(3)),
    groundSpells: ground.length, groundSpellMean: ground.length ? Number((ground.reduce((a, x) => a + x, 0) / ground.length).toFixed(1)) : 0,
    foot: Number((foot.filter(Boolean).length / foot.length).toFixed(3)),
  };
}
function state(w, r, b) {
  const me = w.body();
  const foot = !!w.beast || w.traveller.form === 'human';
  let hunted = !!w.traveller.caught;
  w.life.near(me.x, me.z, 240, (c) => {
    if (!c.alive || c.id === 0) return;
    if ((c.sp === 'wolf' && c.group.hunt?.id === 0) || (c.sp === 'bear' && (c.state === 'charge' || (c.state === 'chase' && c.target === 0))) || (c.state === 'stoop' && c.target === 0) || (c.state === 'rise' && c.target === 0)) hunted = true;
  });
  if (r.follow && r.follow.lag < 25) hunted = true;
  if (r.gleaner && Math.hypot(r.gleaner.x - me.x, r.gleaner.z - me.z) < 60) hunted = true;
  const eye = w.mystery.phase === 'watching' && w.mystery.attention > 0.2;
  if (hunted || eye) return { s: 'hunted', src: hunted ? 'beast' : 'eye', foot };
  if (w.mystery.phase !== 'quiet' || w.mystery.deep || r.follow || r.gleaner) return { s: 'dreading', src: null, foot };
  if (b.mode === 'dive' || b.mode === 'fetch' || r.meal || (r.wearing && b.prey)) return { s: 'hunting', src: null, foot };
  return { s: 'calm', src: null, foot };
}

export function makeRunner(gl) {
  return { session: (o) => session(gl, o), gl };
}
