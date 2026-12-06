// Something looks down on this country. It has rules, and they can be learned: stones read
// on foot say them, figures cut into the hills draw them, and the beasts act them out.
//
//   the birds stop → every head turns one way → the eye opens → it looks for what moves
//
// Be still (as a person), or be blinded by rain. Sing to the first stone you ever read and
// it comes when called; keep singing while it looks, and it answers.
import { createSites, liesBelow } from './sites.js';
import { FRAGMENTS, FIGURES, DEEDS } from './lore.js';
import { createRng, hashInts } from '../core/rng.js';
import { clamp, damp, smoothstep, TAU } from '../core/math.js';

const LENGTHS = { hush: 17, turning: 19, opening: 8, watching: 38, closing: 12, answered: 24 };
const NEXT = { hush: 'turning', turning: 'opening', opening: 'watching', watching: 'closing', closing: 'quiet', answered: 'quiet' };
const REACH = 4.6;                 // metres within which a stone can be read
const MARKS = 4;

export function createMystery({ land, life, weather, seed, spawn, persist = true }) {
  const rng = createRng(hashInts(seed, 0x3e7e));
  // Where the stones and figures stand is decided from the land as it was made (src/world/habitat.js).
  const sites = createSites(land.asMade || land, seed, spawn);
  const key = `fernweh:${seed}:signs`;
  const m = {
    phase: 'quiet', t: 0, next: rng.range(330, 430), waited: 0,
    read: [], understood: [], deeds: [], sawWarning: false,
    attention: 0, noticed: false, rainedOut: false, song: 0, watched: 0,
    bearing: 0, lift: 0.3, point: [0, 0], presence: 0, eye: 0, dread: 0, hush: 0, glow: 0,
    walker: 0, walkerAt: 0, walked: 0,
    deep: null, deepWait: rng.range(60, 140),
    events: [],
  };
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved) {
        const deeds = saved.deeds || [];
        Object.assign(m, { read: saved.read || [], understood: saved.understood || [], deeds });
        m.sawWarning = saved.sawWarning ?? deeds.some(d => ['passed', 'answered', 'rained', 'walker'].includes(d));
      }
    } catch { /* nothing remembered */ }
  }
  const save = () => {
    if (!persist) return;
    try { localStorage.setItem(key, JSON.stringify({ read: m.read, understood: m.understood, deeds: m.deeds, sawWarning: m.sawWarning })); } catch { /* private window */ }
  };
  const push = (name, data = {}) => m.events.push([name, data]);

  function deed(name) {
    if (m.deeds.includes(name)) return;
    m.deeds.push(name);
    save();
    push('sign', { ...DEEDS[name], label: 'Written in your journal' });
  }

  // How high the land stands against the sky along a bearing, in radians.
  function ridge(body, bearing) {
    let top = 0;
    for (let r = 120; r < 2300; r += 70) {
      const h = land.height(body.x + Math.sin(bearing) * r, body.z - Math.cos(bearing) * r);
      top = Math.max(top, Math.atan2(h - body.y - 2, r));
    }
    return top;
  }
  // The most open of some bearings, with a preference for the ones listed first.
  function openest(body, bearings, favour) {
    let best = null;
    bearings.forEach((bearing, i) => {
      const r = ridge(body, bearing), score = r + (i / bearings.length) * favour;
      if (!best || score < best.score) best = { bearing, ridge: r, score };
    });
    return best;
  }

  // ------------------------------------------------------------ the visitation

  let soughtWitness = false;
  function firstWarning(body) {
    if (m.sawWarning || soughtWitness) return;
    soughtWitness = true;
    const herd = life.omenWitness(body);
    if (!herd) return;
    const ev = life.emit('omen', [], { x: m.point[0], z: m.point[1], by: 'unearthly' });
    life.omen = { x: m.point[0], z: m.point[1], stage: 1, ev, witness: herd.id };
    m.sawWarning = true;
    save();
  }

  function enter(phase, body) {
    m.phase = phase;
    m.t = 0;
    if (phase === 'hush') {
      soughtWitness = false;
      // It stands where the sky is open: ahead if it can, above the ridges if it must.
      const eye = openest(body, [0, -0.35, 0.35, -0.75, 0.75, -1.2, 1.2, 2.4].map((a) => body.yaw + a + rng.range(-0.12, 0.12)), 0.13);
      m.bearing = eye.bearing;
      m.lift = clamp(eye.ridge + 0.14, 0.29, 0.52);
      m.point = [body.x + Math.sin(m.bearing) * 620, body.z - Math.cos(m.bearing) * 620];
      m.walkerAt = openest(body, [-0.8, 0.8, -1.15, 1.15, -1.55, 1.55].map((a) => m.bearing + a), 0.02).bearing;
      m.attention = 0;
      m.noticed = false;
      m.rainedOut = false;
      m.watched = 0;
      push('omen', { stage: 0 });
      push('note', { text: 'The birds have stopped' });
    } else if (phase === 'turning') {
      firstWarning(body);
      const ev = life.omen?.ev ?? life.emit('omen', [], { x: m.point[0], z: m.point[1], by: 'unearthly' });
      life.omen = { x: m.point[0], z: m.point[1], stage: 1, ev };
      push('omen', { stage: 1 });
      push('note', { text: 'Everything is looking the same way' });
    } else if (phase === 'opening') {
      push('omen', { stage: 2 });
      push('arrival');
    } else if (phase === 'watching') {
      push('omen', { stage: 3 });
      m.song = 0;
    } else if (phase === 'closing') {
      life.omen = null;
      if (m.watched > 24) deed(m.rainedOut ? 'rained' : 'passed');
    } else if (phase === 'answered') {
      life.omen = null;
      m.attention = 0;
      push('answer');
      push('wake', { text: 'It answered, in your own voice.' });
    } else if (phase === 'quiet') {
      life.omen = null;
      m.next = rng.range(430, 700) * (m.deeds.includes('answered') ? 1.7 : 1);
      m.waited = 0;
    }
  }

  // Start a visitation now (from the first stone, or a test).
  m.begin = (body, phase = 'hush') => {
    if (m.phase !== 'quiet') return false;
    enter('hush', body);
    while (m.phase !== phase) enter(NEXT[m.phase], body);
    return true;
  };

  // The visitation ends at once (the traveller was taken).
  m.dismiss = () => {
    if (m.phase !== 'quiet' && m.phase !== 'closing') enter('closing', { yaw: 0, x: 0, z: 0 });
    m.attention = 0;
  };

  const heart = () => sites.stones.find((s) => s.id === m.read[0]);
  const nearest = (body, reach) => {
    let best = null, bd = reach;
    for (const s of sites.stones) {
      const d = Math.hypot(s.x - body.x, s.z - body.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  };

  // How strongly this body, doing this, catches the eye (per second).
  function conspicuous(body, singingHeart) {
    if (weather.rain > 0.28) return -0.6;
    // A bird coming down to land is doing what is asked. It is not still yet, so nothing is
    // forgiven, but nothing more is counted until it is on its feet or pulls out.
    if (body.landing) return 0;
    if (body.form !== 'human') return 0.17;
    if (singingHeart) return -0.5;
    const still = body.speed < 0.35 && !body.airborne;
    if (still) return -0.4;
    if (body.crouch) return 0.075;
    return body.speed > 4.5 ? 0.5 : 0.24;
  }

  function visit(dt, body, sky) {
    if (m.phase === 'quiet') {
      m.next -= dt;
      if (m.next <= 0) {
        m.waited += dt;
        // It likes the low light, but will not wait for it for ever.
        if (weather.phase === 'clear' && (sky.night > 0.35 || sky.low > 0.45 || m.waited > 150)) enter('hush', body);
      }
      return;
    }
    m.t += dt;
    if (m.phase === 'hush' && m.t > 2.5 && !m.sawWarning && !life.arena) firstWarning(body);
    if (m.phase === 'opening' && life.omen && m.t > 1.5) life.omen.stage = 2;
    if (m.phase === 'watching') {
      m.watched += dt;
      if (life.omen && m.t > 13) life.omen = null;
      if (weather.rain > 0.28) m.rainedOut = true;
      const first = heart();
      const singingHeart = !!(body.singing && first && Math.hypot(first.x - body.x, first.z - body.z) < REACH + 1.5);
      m.song = singingHeart ? m.song + dt : Math.max(0, m.song - dt * 0.7);
      if (m.song > 6) {
        enter('answered', body);
        deed('answered');
        return;
      }
      // A few seconds' grace while the lid is still lifting.
      const rate = m.t < 4 ? Math.min(0, conspicuous(body, singingHeart)) : conspicuous(body, singingHeart);
      const before = m.attention;
      m.attention = clamp(m.attention + rate * dt);
      if (before < 0.34 && m.attention >= 0.34) {
        push('gaze');
        m.noticed = true;
      }
      if (m.attention >= 1) {
        push('taken');
        enter('closing', body);
        return;
      }
    }
    if (m.t >= LENGTHS[m.phase]) enter(NEXT[m.phase], body);
  }

  // ------------------------------------------------------------ the one below

  function below(dt, body) {
    if (m.deep) {
      const d = m.deep;
      d.t += dt;
      // It crosses slowly, and for a while it keeps pace with you.
      const pace = d.t < 24 && body.form === 'bird' ? body.speed * 0.8 : 0;
      const vx = Math.sin(d.heading) * 17 + Math.sin(body.yaw) * pace, vz = -Math.cos(d.heading) * 17 - Math.cos(body.yaw) * pace;
      d.x += vx * dt;
      d.z += vz * dt;
      // It faces the way it is going, turning as heavily as anything that size would.
      const turn = Math.atan2(vx, -vz) - d.face;
      d.face += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 0.8);
      if (d.t > 10 && Math.hypot(d.x - body.x, d.z - body.z) < 260) deed('deep');
      if (d.t > 38) {
        m.deep = null;
        m.deepWait = rng.range(220, 420);
      }
      return;
    }
    if (m.phase !== 'quiet' || body.form !== 'bird' || body.agl > 260 || land.height(body.x, body.z) > -55) return;
    m.deepWait -= dt;
    if (m.deepWait <= 0) rouse(body);
  }

  function rouse(body) {
    const side = rng() < 0.5 ? -1 : 1;
    const heading = body.yaw + side * rng.range(1.15, 1.6);
    const ahead = [body.x + Math.sin(body.yaw) * 330, body.z - Math.cos(body.yaw) * 330];
    m.deep = { t: 0, heading, face: heading, x: ahead[0] - Math.sin(heading) * 300, z: ahead[1] + Math.cos(heading) * 300 };
  }
  m.rouse = rouse;

  // ------------------------------------------------------------ each tick

  let surveyAt = 0;
  let studying = 0;
  m.update = (dt, { body, sky, active = true }) => {
    surveyAt -= dt;
    if (surveyAt <= 0) {
      surveyAt = 0.5;
      sites.update(body.x, body.z, 1);
    }
    if (active) {
      visit(dt, body, sky);
      below(dt, body);
    }
    // A figure is understood only from above, and only if you look for a moment.
    let under = null;
    if (active && body.form === 'bird' && body.agl > 55 && body.agl < 800) {
      under = sites.figures.find((f) => liesBelow(f, body) && !m.understood.some((u) => u.id === f.id));
    }
    studying = under ? studying + dt : 0;
    if (studying > 1.6) {
      studying = 0;
      m.understood.push({ id: under.id, type: under.type });
      save();
      push('figure', { ...FIGURES[under.type], label: 'Seen from above' });
    }

    const ph = m.phase, k = m.t / (LENGTHS[ph] || 1);
    const presence = ph === 'hush' ? 0.25 * smoothstep(0, 1, k) : ph === 'turning' ? 0.25 + 0.4 * k : ph === 'opening' ? 0.65 + 0.35 * k : ph === 'watching' ? 1 : ph === 'closing' ? 1 - smoothstep(0, 1, k) : ph === 'answered' ? 1 - smoothstep(0.35, 1, k) : 0;
    m.presence = damp(m.presence, presence, 1.6, dt);
    const open = ph === 'opening' ? smoothstep(0.15, 1, k) : ph === 'watching' ? 0.92 + 0.5 * m.attention : ph === 'closing' ? 0.92 * (1 - smoothstep(0, 0.55, k)) : ph === 'answered' ? 1.5 * (1 - smoothstep(0.25, 0.7, k)) : 0;
    m.eye = damp(m.eye, open, 2.4, dt);
    const dread = ph === 'hush' ? 0.16 * k : ph === 'turning' ? 0.16 + 0.26 * k : ph === 'opening' ? 0.42 + 0.14 * k : ph === 'watching' ? 0.36 + 0.64 * m.attention : ph === 'closing' ? 0.3 * (1 - k) : 0;
    m.dread = damp(m.dread, Math.max(dread, m.deep ? 0.18 : 0), 2, dt);
    m.hush = damp(m.hush, ph === 'quiet' ? 0 : ph === 'answered' ? 0.3 : 1, 0.7, dt);
    m.glow = damp(m.glow, ph === 'answered' ? 1 : 0, 0.5, dt);
    // The tall one stands past the mountains while the eye is about.
    const tall = ph === 'watching' || ph === 'opening' ? 1 : ph === 'turning' ? k : 0;
    m.walker = damp(m.walker, tall, 0.45, dt);
    m.walked += dt;
    if (m.walker > 0.6 && ph === 'watching' && m.t > 9) deed('walker');
    m.singing = !!body.singing;
  };

  // The clock's account of the sky, bent by what stands in it: the light drains, the
  // clouds draw back, and the stars come out at the wrong hour.
  m.under = (sky) => {
    const p = m.presence;
    if (p < 0.005 && m.glow < 0.005) return sky;
    const dim = p * (m.phase === 'answered' ? 0.5 : 1);
    return {
      ...sky,
      sunE: sky.sunE * (1 - 0.66 * dim),
      // Keep a moving veil between the traveller and the opening.
      coverage: sky.coverage + (0.1 - sky.coverage) * dim * 0.64,
      night: Math.max(sky.night, 0.62 * dim),
      mist: sky.mist * (1 + dim * 0.5),
      exposure: sky.exposure * (1 + 0.28 * dim * (1 - sky.night)),
      aurora: Math.max(sky.aurora, m.glow * 0.95),
    };
  };
  // Where the eye stands in the sky.
  const nothing = [0, 0, 0, 0];
  m.view = () => {
    const c = Math.cos(m.lift);
    const sway = Math.sin(m.walked * 0.11) * 0.03 * (1 - m.attention);
    const d = m.deep;
    const below = d ? [d.x, d.z, d.face, smoothstep(0, 8, d.t) * (1 - smoothstep(29, 38, d.t))] : nothing;
    return {
      sky: [Math.sin(m.bearing + sway) * c, Math.sin(m.lift), -Math.cos(m.bearing + sway) * c, Math.min(m.eye, 1.45)],
      void: m.presence * (m.phase === 'answered' ? 0.2 : 1),
      calm: clamp(m.hush * 1.1),
      deep: below,
      meteor: m.glow,
      dread: clamp(m.dread),
      walker: [m.walkerAt, m.walker, m.walked, 0],
    };
  };

  // The sleeper's two figures are carved like the rest, but it reads and remembers them
  // itself (src/world/sleeper.js). Attach it before the places are first taken in.
  let sleeper = null;
  m.attach = (s) => {
    sleeper = s;
    sites.keepClear([{ x: s.place.x, z: s.place.z, r: s.place.radius + 40 }, ...s.clues.map((c) => ({ x: c.x, z: c.z, r: c.r + 60 }))]);
  };

  // The four figures nearest the eye of the viewer, for carving into the ground.
  const carved = new Float32Array(MARKS * 4);
  const shapes = new Float32Array(MARKS * 4);
  m.marks = (x, z) => {
    carved.fill(0);
    const list = sites.near(sites.figures, x, z, 5200);
    if (sleeper?.enabled) list.push(...sites.near(sleeper.clues, x, z, 5200));
    list.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    list.slice(0, MARKS).forEach((f, i) => {
      carved.set([f.x, f.z, f.rot, f.type + 1], i * 4);
      shapes.set([f.r, f.understood || m.understood.some((u) => u.id === f.id) ? 1 : 0, 0, 0], i * 4);
    });
    return { at: carved, size: shapes };
  };

  const shown = [];
  m.stonesNear = (x, z) => {
    shown.length = 0;
    for (const s of sites.stones) {
      if (Math.hypot(s.x - x, s.z - z) > 900) continue;
      shown.push({ ...s, read: m.read.includes(s.id) ? 1 : 0, heart: m.read[0] === s.id ? 1 : 0, answered: m.deeds.includes('answered') ? 1 : 0, song: clamp(m.song / 6) });
    }
    return shown;
  };

  m.blockers = (x, z) => sites.near(sites.stones, x, z, 6).map((s) => ({ x: s.x, z: s.z, r: 0.55 * s.scale }));
  // A stone close enough that the eye should make room for it.
  m.focus = (body) => nearest(body, 11);

  // Reading what is cut into a stone.
  m.reading = (body) => {
    if (body.form !== 'human') return false;
    const s = nearest(body, REACH);
    if (!s) return false;
    let index = m.read.indexOf(s.id);
    const first = index < 0;
    if (first) {
      index = m.read.length;
      m.read.push(s.id);
      save();
      // Having read, you will not wait long to see it for yourself.
      if (index === 1 || index === 2) m.next = Math.min(m.next, rng.range(70, 130));
    }
    const f = FRAGMENTS[index % FRAGMENTS.length];
    push('glyph', { index, title: f.title, text: f.text, first, label: index === 0 ? 'The first stone' : 'The stone says' });
    return true;
  };

  // Singing to the first stone calls it.
  let calling = 0;
  m.sing = (dt, body) => {
    const first = heart();
    const at = !!(first && body.singing && m.phase === 'quiet' && Math.hypot(first.x - body.x, first.z - body.z) < REACH + 1.5);
    calling = at ? calling + dt : 0;
    if (calling > 4) {
      calling = 0;
      m.begin(body);
    }
  };

  m.prompt = (body) => {
    if (m.phase === 'watching' && m.attention > 0.16) {
      // Already coming down: F would only call the landing off, so nothing is asked.
      if (body.landing) return null;
      if (body.form !== 'human') return m.read.length ? 'F — come down, and be still' : 'It sees you flying';
      return body.speed > 0.35 ? 'Be still' : null;
    }
    if (body.form !== 'human') return null;
    const s = nearest(body, REACH);
    if (!s) return null;
    if (m.read[0] === s.id) return m.phase === 'watching' ? 'R (hold) — call to the first stone' : 'E — read  ·  R (hold) — call';
    return 'E — read the stone';
  };

  // Places the compass may point to.
  m.places = (x, z) => [
    ...sites.near(sites.stones, x, z, 1700).filter((s) => !m.read.includes(s.id)).map((s) => ({ x: s.x, z: s.z, kind: 'stone', name: 'Standing stone', found: false })),
    ...sites.near(sites.stones, x, z, 9000).filter((s) => s.id === m.read[0]).map((s) => ({ x: s.x, z: s.z, kind: 'heart', name: 'The first stone', found: false })),
  ];

  // What the journal holds.
  m.journal = () => [
    ...(sleeper ? sleeper.journal() : []),
    ...m.deeds.map((d) => DEEDS[d]).filter(Boolean),
    ...m.understood.map((u) => FIGURES[u.type]),
    ...m.read.map((id, i) => FRAGMENTS[i % FRAGMENTS.length]),
  ];

  m.drain = () => m.events.splice(0);
  m.sites = sites;
  return m;
}
