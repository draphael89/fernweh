import { cascade } from './cascade.js';
import { createWorld } from './world.js';
import { skinRules } from './skins.js';
import { tableRules } from './table.js';
import { createBot } from './bots.js';

export const RULES = {
  R1h: (w, o = {}) => skinRules(w, { person: true, ...o }),
  R1: (w, o = {}) => skinRules(w, { person: false, ...o }),
  R2: (w, o = {}) => tableRules(w, o),
};

// One session: what happened, and how the minutes were spent.
export function session(gl, { seed, rules = 'R1h', bot = 'skilled', minutes = 20, on = true, blind = false, dice = 1, at = null, hours = 17.9, keep = false } = {}) {
  const t0 = performance.now();
  const w = createWorld(gl, seed, { at, hours });
  const r = RULES[rules](w, { on });
  const b = createBot(w, bot, { seed: dice, blind });
  const states = [];
  const came = [];
  w.life.on((e) => {
    if (e.who.length > 1 && e.who[1] === 0 && ['hunt', 'charge', 'stoop', 'rise'].includes(e.type)) came.push({ t: w.time, by: e.sp[0], type: e.type });
  });
  const steps = Math.round(minutes * 60 * 120);
  for (let i = 0; i < steps; i++) {
    w.step(b.decide());
    if (i % 30 === 0) states.push(state(w, r, b));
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
  const log = w.log;
  const count = (type, f = () => true) => log.filter((l) => l.type === type && f(l)).length;
  const meals = log.filter((l) => l.type === 'wear' || (rules === 'R2' && l.type === 'meal')).map((l) => l.t);
  const found = meals.filter((t) => came.some((c) => c.t > t && c.t < t + 180)).length;
  return {
    log: keep ? log : undefined,
    seed, rules, bot, on, ms: Math.round(performance.now() - t0),
    firstKill: r.first.kill ?? null, firstEat: r.first.eat ?? null, firstThreat: came[0]?.t ?? null,
    kills: count('kill'), glances: count('glance'), swings: count('swing'), eaten: r.eaten, held: r.holding(), standing: r.standing(),
    caught: count('caught') + count('torn'), caughtBy: log.filter((l) => l.type === 'caught' || l.type === 'torn').map((l) => `${l.by}${l.kind ? ':' + l.kind : ''}@${Math.round(l.t)}`),
    lost: log.filter((l) => l.type === 'lost').map((l) => `${l.kind}/${l.why}`),
    came: came.map((c) => `${c.by}@${Math.round(c.t)}`), meals: meals.length, found,
    shares: { calm: share('calm'), hunting: share('hunting'), hunted: share('hunted'), dreading: share('dreading') }, spells, longestCalm: Math.round(longest),
    groundHunted: Number((states.filter((s) => s === 'hunted').length * 0.25).toFixed(0)),
  };
}
function state(w, r, b) {
  const me = w.body();
  let hunted = w.traveller.caught ? true : false;
  w.life.near(me.x, me.z, 240, (c) => {
    if (!c.alive || c.id === 0) return;
    if ((c.sp === 'wolf' && c.group.hunt?.id === 0) || (c.sp === 'bear' && (c.state === 'charge' || (c.state === 'chase' && c.target === 0))) || (c.state === 'stoop' && c.target === 0) || (c.state === 'rise' && c.target === 0)) hunted = true;
  });
  if (r.follow && r.follow.lag < 25) hunted = true;
  if (r.gleaner && Math.hypot(r.gleaner.x - me.x, r.gleaner.z - me.z) < 60) hunted = true;
  if (w.mystery.phase === 'watching' && w.mystery.attention > 0.2) hunted = true;
  if (hunted) return 'hunted';
  if (w.mystery.phase !== 'quiet' || w.mystery.deep || r.follow || r.gleaner) return 'dreading';
  if (b.mode === 'dive' || b.mode === 'fetch' || r.meal || (r.wearing && b.prey)) return 'hunting';
  return 'calm';
}

export function makeRunner(gl) {
  return { cascade: (seed, o) => cascade(gl, seed, o), session: (o) => session(gl, o), gl };
}
