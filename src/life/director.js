// A gentle hand on the world's pacing. It never writes an outcome: it only brings things
// near (a storm, a herd on the march, a hungry pack) and then lets the creatures do as
// they will. Its own events are marked, so the story sifter will not count them.
import { createRng, hashInts } from '../core/rng.js';
import { TAU } from '../core/math.js';

export function createDirector({ life, weather, seed }) {
  const rng = createRng(hashInts(seed, 0xd12));
  const d = {
    quiet: 0, tension: 0, nextMigration: rng.range(70, 160), nextStorm: rng.range(260, 420),
    nextMeteors: rng.range(40, 90), meteors: 0, events: [],
  };

  // What counts as something happening near the traveller.
  const STIRRING = new Set(['kill', 'stampede', 'hunt', 'clash', 'rise', 'flush', 'steal', 'stand', 'charge', 'fire_flee', 'caught']);
  life.on((e) => {
    const p = life.player;
    if (!p || !STIRRING.has(e.type)) return;
    const near = Math.hypot(e.x - p.x, e.z - p.z);
    if (near < 260) d.quiet = 0;
    if (near < 90 && (e.type === 'charge' || (e.type === 'hunt' && e.sp[1] === 'human'))) d.tension = 1;
    if (e.type === 'caught') {
      d.tension = 0;
      life.mercy = life.time + 150;
    }
  });

  // A great herd crossing the land upwind, with hunters on its trail.
  d.migrate = (x, z) => {
    const sp = rng() < 0.6 ? 'aurochs' : 'deer';
    for (let tries = 0; tries < 14; tries++) {
      const a = rng() * TAU;
      const sx = x + Math.cos(a) * 620, sz = z + Math.sin(a) * 620;
      const tx = x - Math.cos(a) * 520 + rng.range(-200, 200), tz = z - Math.sin(a) * 520 + rng.range(-200, 200);
      if (life.land.height(sx, sz) < 4 || life.land.height((sx + x) / 2, (sz + z) / 2) < 3) continue;
      const before = life.groups.length;
      life.caps[sp] = Math.max(life.caps[sp] || 0, (life.counts[sp] || 0) + 40);
      const placed = life.settle(sp, sp === 'aurochs' ? 34 : 24, sx, sz, 90);
      if (placed < 8) continue;
      for (const g of life.groups.slice(before)) {
        g.gx = tx;
        g.gz = tz;
        g.march = life.time + 130;
        g.next = life.time + 140;
      }
      if (!life.removed.has('wolf')) {
        const k = life.groups.length;
        life.caps.wolf = Math.max(life.caps.wolf || 0, (life.counts.wolf || 0) + 6);
        life.settle('wolf', 4, sx + Math.cos(a) * 110, sz + Math.sin(a) * 110, 50);
        for (const g of life.groups.slice(k)) { g.gx = sx; g.gz = sz; g.next = life.time + 25; for (const w of g.members) w.hunger = 0.55; }
      }
      life.emit('migration', [life.groups[before].members[0]], { by: 'director', data: { sp, n: placed } });
      return true;
    }
    return false;
  };

  // When nothing has stirred for a while, a hungry pack finds its way nearer.
  function stir(p) {
    let best = null, bd = 1e9;
    for (const g of life.groups) {
      if (g.sp !== 'wolf' || !g.alive) continue;
      const k = Math.hypot(g.x - p.x, g.z - p.z);
      if (k > 90 && k < bd) { bd = k; best = g; }
    }
    if (!best) return;
    best.gx = p.x + rng.range(-120, 120);
    best.gz = p.z + rng.range(-120, 120);
    best.next = life.time + 40;
    best.rest = 0;
    for (const w of best.members) w.hunger = Math.max(w.hunger, 0.5);
  }

  // `sky` and `herds`: in a shared world only one traveller's game brews the storms and drops the
  // stars, and only one sends a herd across when two are together (src/net/coop.js).
  d.update = (dt, { x, z, night = 0, sky = true, herds = true }) => {
    d.quiet += dt;
    d.tension = Math.max(0, d.tension - dt / 40);
    if (herds) d.nextMigration -= dt;
    if (sky) {
      d.nextStorm -= dt;
      d.nextMeteors -= dt;
    }
    if (herds && d.nextMigration <= 0) {
      d.nextMigration = d.migrate(x, z) ? rng.range(260, 420) : 40;
    }
    if (sky && d.nextStorm <= 0 && d.tension < 0.3) {
      d.nextStorm = rng.range(380, 640);
      weather.brew(rng.range(0.7, 1), 'director');
    }
    if (sky && night > 0.7 && d.nextMeteors <= 0 && weather.gloom < 0.3) {
      d.nextMeteors = rng.range(120, 260);
      d.meteors = rng.range(18, 34);
      d.events.push(['meteor']);
    }
    d.meteors = Math.max(0, d.meteors - dt);
    if (d.quiet > 65 && d.tension < 0.2 && life.player) {
      d.quiet = 20;
      stir(life.player);
    }
  };
  d.drain = () => d.events.splice(0);
  return d;
}
