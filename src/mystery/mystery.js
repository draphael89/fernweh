// Something looks down on this country. It has rules, and they can be learned: stones read
// on foot say them, figures cut into the hills draw them, and the beasts act them out.
//
//   the birds stop → every head turns one way → the eye opens → it looks for what moves
//
// Be still (as a person), or be blinded by rain. Sing to the first stone you ever read and
// it comes when called; keep singing while it looks, and it answers.
import { createSites, liesBelow } from './sites.js';
import { FRAGMENTS, FIGURES, DEEDS, WHISPERS } from './lore.js';
import { createRng, hashInts } from '../core/rng.js';
import { clamp, damp, smoothstep, TAU } from '../core/math.js';

const LENGTHS = { hush: 17, turning: 19, opening: 8, watching: 38, closing: 12, answered: 24 };
const NEXT = { hush: 'turning', turning: 'opening', opening: 'watching', watching: 'closing', closing: 'quiet', answered: 'quiet' };
const REACH = 4.6;                 // metres within which a stone can be read
const MARKS = 4;

export function createMystery({ land, life, weather, seed, spawn, persist = true }) {
  const rng = createRng(hashInts(seed, 0x3e7e));
  const sites = createSites(land, seed, spawn);
  const key = `fernweh:${seed}:signs`;
  const m = {
    phase: 'quiet', t: 0, next: rng.range(330, 430), waited: 0,
    read: [], extraStones: [], understood: [], deeds: [], sawWarning: false,
    firstStonePos: null,
    attention: 0, noticed: false, rainedOut: false, seized: false, song: 0, watched: 0,
    bearing: 0, lift: 0.3, point: [0, 0], presence: 0, eye: 0, dread: 0, hush: 0, glow: 0,
    walker: 0, walkerAt: 0, walked: 0,
    deep: null, deepWait: rng.range(60, 140),
    deepEye: { active: false, x: 0, z: 0, y: -120, open: 0, attention: 0, calm: 0, calmed: false, woken: false },
    convergence: 0, convergenceBurst: 0, pendingConvergence: false, convergenceDelay: 0,
    duetCharge: 0, duetCooldown: 0,
    events: [],
  };
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved) {
        const deeds = Array.isArray(saved.deeds) ? saved.deeds : [];
        const rawRead = Array.isArray(saved.read) ? [...new Set(saved.read)] : [];
        const read = rawRead.slice(0, FRAGMENTS.length);
        const extraStones = [...new Set([...(Array.isArray(saved.extraStones) ? saved.extraStones : []), ...rawRead.slice(FRAGMENTS.length)])];
        // Deduplicate saved hill figures by type (0..3) so legacy saves never keep duplicate rows.
        const seenTypes = new Set();
        const understood = [];
        for (const u of (Array.isArray(saved.understood) ? saved.understood : [])) {
          if (u && typeof u.type === 'number' && !seenTypes.has(u.type)) {
            seenTypes.add(u.type);
            understood.push(u);
          }
        }
        const firstStonePos = Array.isArray(saved.firstStonePos) && saved.firstStonePos.length === 2
          && Number.isFinite(saved.firstStonePos[0]) && Number.isFinite(saved.firstStonePos[1])
          ? [saved.firstStonePos[0], saved.firstStonePos[1]] : null;
        Object.assign(m, { read, extraStones, understood, deeds, firstStonePos });
        m.sawWarning = saved.sawWarning ?? deeds.some((d) => ['passed', 'answered', 'rained', 'walker'].includes(d));
        if (deeds.includes('deepCalmed')) {
          m.deepEye.calmed = true;
          m.deepEye.woken = true;
        }
        if (deeds.includes('converged')) m.convergence = 1.0;
      }
    } catch { /* nothing remembered */ }
  }
  const save = () => {
    if (!persist) return;
    try {
      localStorage.setItem(key, JSON.stringify({
        read: m.read, extraStones: m.extraStones, understood: m.understood,
        deeds: m.deeds, sawWarning: m.sawWarning, firstStonePos: m.firstStonePos,
      }));
    } catch { /* private window */ }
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
      m.seized = false;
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
      if (!m.seized && m.attention < 1 && m.watched > 24) deed(m.rainedOut ? 'rained' : 'passed');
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
    m.seized = true;
    if (m.phase !== 'quiet' && m.phase !== 'closing') enter('closing', { yaw: 0, x: 0, z: 0 });
    m.attention = 0;
  };

  const heart = () => {
    if (!m.read[0]) return null;
    const found = sites.stones.find((s) => s.id === m.read[0]);
    if (found) {
      if (!m.firstStonePos) {
        m.firstStonePos = [found.x, found.z];
        save();
      }
      return found;
    }
    return m.firstStonePos ? { id: m.read[0], x: m.firstStonePos[0], z: m.firstStonePos[1] } : null;
  };
  m.isRead = (id) => m.read.includes(id) || m.extraStones.includes(id);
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
      // After Convergence the watchful Eye rests in peace unless explicitly called at the First Stone.
      if (m.deeds.includes('converged')) return;
      m.next -= dt;
      if (m.next <= 0) {
        m.waited += dt;
        // It likes the low light, and will open into light rain (< 0.45) so Fragment 4 ("Blinded") works.
        if ((weather.rain ?? 0) < 0.45 && (sky.night > 0.35 || sky.low > 0.45 || m.waited > 150)) enter('hush', body);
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
        m.seized = true;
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

  // ------------------------------------------------------------ Act II: Sky Whale Duet & Deep Eye

  // Calling (R) within 260 m of The Old Singer triggers a musical duet.
  m.whaleDuet = (dt, body, whale, calling = false) => {
    m.duetCooldown = Math.max(0, m.duetCooldown - dt);
    if (!whale?.pos || !body || body.form === 'dolphin') {
      m.duetCharge = Math.max(0, m.duetCharge - dt);
      return false;
    }
    const dist = Math.hypot(body.x - whale.pos[0], body.y - whale.pos[1], body.z - whale.pos[2]);
    const isCalling = !!(calling || body.singing || body.callPulse);
    if (dist <= 260 && isCalling && m.duetCooldown <= 0) {
      m.duetCharge = body.callPulse ? 1 : m.duetCharge + dt * 2.8;
      if (m.duetCharge >= 1) {
        m.duetCharge = 0;
        m.duetCooldown = 18;
        const first = !m.deeds.includes('duet');
        push('whaleDuet', { x: whale.pos[0], y: whale.pos[1], z: whale.pos[2], distance: dist, first });
        deed('duet');
        return true;
      }
    } else {
      m.duetCharge = Math.max(0, m.duetCharge - dt * 1.5);
    }
    return false;
  };

  // Playable underwater Deep Eye (Fragment 6 fulfilled!): awakens when diving deep (y < -35 m)
  // after reading >= 3 stones (or completing 'answered' / 'duet'). Detectable on R echolocation at 240 m.
  function updateDeepEye(dt, body, calling = false) {
    const de = m.deepEye;
    const submerged = body.form === 'dolphin';
    if (!submerged) {
      if (de.active) {
        de.open = damp(de.open, 0, 2.0, dt);
        de.attention = damp(de.attention, 0, 2.0, dt);
        if (de.open < 0.01) de.active = false;
      }
      return;
    }
    const depth = body.depth ?? Math.max(0, -body.y);
    const eligible = m.read.length >= 3 || m.deeds.includes('answered') || m.deeds.includes('duet');
    if (!de.active) {
      if (body.y < -35 && eligible) {
        const bearings = [0, 0.4, -0.4, 0.8, -0.8, 1.4, -1.4, Math.PI];
        const distances = [85, 110, 140];
        const FLAT_SPAN = 25;
        let best = null;
        for (const off of bearings) {
          const a = body.yaw + off;
          const sx = Math.sin(a), cz = -Math.cos(a);
          for (const d of distances) {
            const px = body.x + sx * d;
            const pz = body.z + cz * d;
            const h = land.height(px, pz);
            if (!Number.isFinite(h) || h >= -45) continue;
            // Measure local relief across the eye's footprint so broad open basins beat narrow V-trenches.
            let maxDelta = 0;
            for (const [ox, oz] of [[FLAT_SPAN, 0], [-FLAT_SPAN, 0], [0, FLAT_SPAN], [0, -FLAT_SPAN]]) {
              const nh = land.height(px + ox, pz + oz);
              if (Number.isFinite(nh)) maxDelta = Math.max(maxDelta, Math.abs(nh - h));
            }
            const depthScore = Math.min(-h, 160) * 0.35 + Math.min(-h, 500) * 0.05;
            const score = depthScore - maxDelta * 2.4 + Math.cos(off) * 4;
            if (!best || score > best.score + 0.25) {
              best = { x: px, z: pz, bed: h, score };
            }
          }
        }
        if (!best) {
          const h = land.height(body.x, body.z);
          best = { x: body.x, z: body.z, bed: Number.isFinite(h) ? h : Math.min(body.y - 22, -55) };
        }
        de.x = best.x;
        de.z = best.z;
        de.y = Math.max(best.bed + 1.5, Math.min(best.bed + 4, body.y - 22, -55));
        de.active = true;
        de.open = 0.06;
        de.attention = 0.2;
        de.calm = de.calmed ? 1 : 0;
        const firstWake = !de.woken;
        de.woken = true;
        push('deepEye', { stage: 'wake', x: de.x, y: de.y, z: de.z, first: firstWake });
        if (firstWake && !de.calmed) push('note', { text: 'Something beneath the trench opens its eye' });
      }
      return;
    }
    const dx = de.x - body.x, dy = de.y - body.y, dz = de.z - body.z;
    const dist = Math.hypot(dx, dy, dz);
    if (depth < 14 || dist > 620) {
      de.open = damp(de.open, 0, 1.8, dt);
      de.attention = damp(de.attention, 0, 1.8, dt);
      if (de.open < 0.01) de.active = false;
      return;
    }
    const near = 1 - smoothstep(45, 240, dist);
    const targetOpen = de.calmed ? 0.25 * near : Math.max(0.25, near);
    de.open = damp(de.open, targetOpen, 1.2, dt);
    const singing = !!(calling || body.singing || body.callPulse);
    if (!de.calmed && dist <= 240) {
      const calmSwim = body.speed < 14 && dist < 175;
      const thrashing = body.speed > 24 && dist < 120 && !singing;
      if (singing || calmSwim) {
        de.calm = clamp(de.calm + dt * (singing ? 0.32 : 0.16));
        de.attention = damp(de.attention, (1 - de.calm) * near * 0.7, 1.4, dt);
      } else if (thrashing) {
        de.calm = Math.max(0, de.calm - dt * 0.08);
        de.attention = damp(de.attention, clamp(near * 1.1), 2.0, dt);
      } else {
        de.attention = damp(de.attention, near * 0.55 * (1 - de.calm * 0.6), 1.0, dt);
      }
      if (de.calm >= 1) {
        de.calmed = true;
        de.attention = 0;
        deed('deepCalmed');
        push('deepEye', { stage: 'calm', x: de.x, y: de.y, z: de.z });
        push('wake', { text: 'The deep eye closes in peace.' });
      }
    } else {
      de.attention = damp(de.attention, 0, 1.8, dt);
    }
  }

  m.deepEyeTarget = () => (m.deepEye.active
    ? { id: 'deep-eye', kind: 'deepEye', x: m.deepEye.x, y: m.deepEye.y, z: m.deepEye.z, name: 'The Deep Eye' }
    : null);

  // ------------------------------------------------------------ Act III: Convergence & Progress

  let attachedWonders = null;
  let attachedCalls = null;
  const synced = { litBeacons: null, allConstellationsLit: false, sleeperAwoke: false };
  m.sync = (patch = {}) => {
    if (patch.litBeacons !== undefined) synced.litBeacons = patch.litBeacons;
    if (patch.allConstellationsLit !== undefined) synced.allConstellationsLit = !!patch.allConstellationsLit;
    if (patch.sleeperAwoke !== undefined) synced.sleeperAwoke = !!patch.sleeperAwoke;
  };
  const getLitBeacons = () => synced.litBeacons ?? (attachedWonders?.litBeacons ?? 0);
  const getSleeperAwoke = () => Boolean(synced.sleeperAwoke || sleeper?.state?.woken || sleeper?.woken);
  const getAllConstellations = () => Boolean(synced.allConstellationsLit || attachedCalls?.allLit || attachedCalls?.stars?.().allLit);

  // ------------------------------------------------------------ each tick

  let surveyAt = 0;
  let studying = 0;
  m.update = (dt, { body, sky, active = true, calling = false, whale = null, litBeacons, allConstellationsLit } = {}) => {
    if (litBeacons !== undefined) synced.litBeacons = litBeacons;
    if (allConstellationsLit !== undefined) synced.allConstellationsLit = !!allConstellationsLit;
    surveyAt -= dt;
    if (surveyAt <= 0) {
      surveyAt = 0.5;
      sites.update(body.x, body.z, 1);
    }
    const submerged = body.form === 'dolphin';
    if (active && !submerged) {
      visit(dt, body, sky);
      below(dt, body);
      if (whale || attachedWonders?.whale) m.whaleDuet(dt, body, whale || attachedWonders.whale, calling);
    }
    // Keep mystery active underwater for the Act II Deep Eye encounter.
    updateDeepEye(dt, body, calling);

    // A figure is understood only from above, and deduplicated by type (0..3).
    let under = null;
    if (active && !submerged && body.form === 'bird' && body.agl > 55 && body.agl < 800) {
      under = sites.figures.find((f) => liesBelow(f, body) && !m.understood.some((u) => u.type === f.type));
    }
    studying = under ? studying + dt : 0;
    if (studying > 1.6) {
      studying = 0;
      m.understood.push({ id: under.id, type: under.type });
      save();
      push('figure', { ...FIGURES[under.type], label: 'Seen from above' });
    }

    function triggerConvergence() {
      m.pendingConvergence = false;
      m.convergenceDelay = 0;
      deed('converged');
      push('convergence', { stage: 'begin' });
      push('wake', { text: 'Sky, sea, and earth answer as one.' });
      m.convergenceBurst = 28;
      if (m.phase !== 'quiet') {
        life.omen = null;
        m.phase = 'quiet';
        m.t = 0;
        m.attention = 0;
        m.dread = 0;
      }
    }

    // Act III — The Convergence Ending: Sky Eye answered + Deep Eye calmed + (Sleeper awakened OR >=3 Beacons OR all 3 Constellations lit).
    // Hold Convergence if completed underwater so it never overwrites the Deep Eye finale or plays behind waterLp.
    if (!m.deeds.includes('converged')) {
      const hasSky = m.deeds.includes('answered');
      const hasDeep = m.deeds.includes('deepCalmed');
      const hasThird = getSleeperAwoke() || getLitBeacons() >= 3 || getAllConstellations();
      if (hasSky && hasDeep && hasThird) {
        if (submerged) {
          m.pendingConvergence = true;
          m.convergenceDelay = 1.5;
        } else if (active) {
          if (m.pendingConvergence) {
            m.convergenceDelay = Math.max(0, m.convergenceDelay - dt);
            if (m.convergenceDelay <= 0) triggerConvergence();
          } else {
            triggerConvergence();
          }
        }
      }
    }
    if (m.convergenceBurst > 0) m.convergenceBurst = Math.max(0, m.convergenceBurst - dt);
    m.convergence = damp(m.convergence, m.deeds.includes('converged') ? 1 : 0, 0.35, dt);

    const ph = m.phase, k = m.t / (LENGTHS[ph] || 1);
    const presence = ph === 'hush' ? 0.25 * smoothstep(0, 1, k) : ph === 'turning' ? 0.25 + 0.4 * k : ph === 'opening' ? 0.65 + 0.35 * k : ph === 'watching' ? 1 : ph === 'closing' ? 1 - smoothstep(0, 1, k) : ph === 'answered' ? 1 - smoothstep(0.35, 1, k) : 0;
    m.presence = damp(m.presence, presence, 1.6, dt);
    const open = ph === 'opening' ? smoothstep(0.15, 1, k) : ph === 'watching' ? 0.92 + 0.5 * m.attention : ph === 'closing' ? 0.92 * (1 - smoothstep(0, 0.55, k)) : ph === 'answered' ? 1.5 * (1 - smoothstep(0.25, 0.7, k)) : 0;
    m.eye = damp(m.eye, open, 2.4, dt);
    const dread = ph === 'hush' ? 0.16 * k : ph === 'turning' ? 0.16 + 0.26 * k : ph === 'opening' ? 0.42 + 0.14 * k : ph === 'watching' ? 0.36 + 0.64 * m.attention : ph === 'closing' ? 0.3 * (1 - k) : 0;
    m.dread = damp(m.dread, Math.max(dread, m.deep ? 0.18 : 0, m.deepEye.active ? m.deepEye.attention * 0.45 : 0), 2, dt);
    m.hush = damp(m.hush, ph === 'quiet' ? 0 : ph === 'answered' ? 0.3 : 1, 0.7, dt);
    m.glow = damp(m.glow, ph === 'answered' ? 1 : 0, 0.5, dt);

    // Retire the 2D horizon theTall silhouette whenever the 3D Sleeper is active so there is no duplicate giant.
    const sleeperActive = !!(sleeper && sleeper.enabled);
    m.walked += dt;
    const facing = body.yaw ?? body.heading ?? 0;
    if (sleeperActive) {
      m.walker = 0;
      // Award 'walker' when gazing within 45 deg of the waking/walking 3D Sleeper from afar.
      if (!submerged && sleeper.awake && !m.deeds.includes('walker')) {
        const sp = sleeper.pos;
        const dist = Math.hypot(sp[0] - body.x, sp[2] - body.z);
        if (dist > 450 && dist < 8000) {
          const toGiant = Math.atan2(sp[0] - body.x, -(sp[2] - body.z));
          const off = Math.abs(Math.atan2(Math.sin(facing - toGiant), Math.cos(facing - toGiant)));
          if (off <= Math.PI / 4) deed('walker');
        }
      }
    } else {
      const tall = ph === 'watching' || ph === 'opening' ? 1 : ph === 'turning' ? k : 0;
      m.walker = damp(m.walker, tall, 0.45, dt);
      const off = Math.abs(Math.atan2(Math.sin(facing - m.walkerAt), Math.cos(facing - m.walkerAt)));
      if (m.walker > 0.6 && ph === 'watching' && m.t > 9 && off <= Math.PI / 4) deed('walker');
    }
    m.singing = !!body.singing;
  };

  // The clock's account of the sky, bent by what stands in it — and persistently brightened after Convergence.
  m.under = (sky) => {
    const p = m.presence, conv = m.convergence;
    if (p < 0.005 && m.glow < 0.005 && conv < 0.005) return sky;
    const dim = p * (m.phase === 'answered' ? 0.5 : 1) * (1 - conv * 0.8);
    const burst = clamp(m.convergenceBurst / 6);
    return {
      ...sky,
      sunE: sky.sunE * (1 - 0.66 * dim) * (1 + 0.07 * conv),
      // Keep a moving veil between the traveller and the opening.
      coverage: sky.coverage + (0.1 - sky.coverage) * Math.max(dim * 0.64, conv * 0.22),
      night: Math.max(sky.night, 0.62 * dim),
      mist: sky.mist * (1 + dim * 0.5) * (1 - 0.12 * conv),
      exposure: sky.exposure * (1 + 0.28 * dim * (1 - sky.night)),
      aurora: Math.max(sky.aurora, m.glow * 0.95, conv * (0.42 + 0.58 * burst)),
    };
  };
  // Where the eye stands in the sky, plus Deep Eye & Convergence state for renderers.
  const nothing = [0, 0, 0, 0];
  m.view = () => {
    const c = Math.cos(m.lift);
    const sway = Math.sin(m.walked * 0.11) * 0.03 * (1 - m.attention);
    const d = m.deep;
    const below = d ? [d.x, d.z, d.face, smoothstep(0, 8, d.t) * (1 - smoothstep(29, 38, d.t))] : nothing;
    const burst = clamp(m.convergenceBurst / 5);
    const de = m.deepEye;
    return {
      sky: [Math.sin(m.bearing + sway) * c, Math.sin(m.lift), -Math.cos(m.bearing + sway) * c, Math.min(m.eye, 1.45)],
      void: m.presence * (m.phase === 'answered' ? 0.2 : 1) * (1 - m.convergence),
      calm: clamp(m.hush * 1.1),
      deep: below,
      meteor: Math.max(m.glow, m.convergence * (0.28 + 0.72 * burst)),
      dread: clamp(m.dread * (1 - m.convergence)),
      walker: [m.walkerAt, m.walker, m.walked, 0],
      deepEye: { active: de.active, x: de.x, z: de.z, y: de.y, open: de.open, attention: de.attention },
      convergence: m.convergence,
    };
  };

  // The sleeper's two figures are carved like the rest, but it reads and remembers them
  // itself (src/world/sleeper.js). Optionally accepts { wonders, calls } for Act III Convergence checks.
  let sleeper = null;
  m.attach = (s, refs = {}) => {
    sleeper = s;
    if (refs.wonders) attachedWonders = refs.wonders;
    if (refs.calls) attachedCalls = refs.calls;
    sites.keepClear([{ x: s.place.x, z: s.place.z, r: s.place.radius + 40 }, ...s.clues.map((c) => ({ x: c.x, z: c.z, r: c.r + 60 }))]);
  };

  m.progress = () => {
    const stonesRead = Math.min(m.read.length, FRAGMENTS.length);
    const figuresFound = m.understood.length;
    const litBeacons = getLitBeacons();
    const sleeperAwoke = getSleeperAwoke();
    const whaleDuetDone = m.deeds.includes('duet');
    const deepEyeCalmed = m.deeds.includes('deepCalmed');
    const converged = m.deeds.includes('converged');
    const skyAnswered = m.deeds.includes('answered');
    const act = converged || (skyAnswered && deepEyeCalmed) ? 3
      : (stonesRead >= 3 || skyAnswered || sleeperAwoke || whaleDuetDone || m.deepEye.woken) ? 2 : 1;
    return {
      act,
      stonesRead,
      stonesTotal: FRAGMENTS.length,
      figuresFound,
      figuresTotal: 4,
      deeds: [...m.deeds],
      litBeacons,
      sleeperAwoke,
      whaleDuetDone,
      deepEyeCalmed,
      converged,
    };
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
      shapes.set([f.r, f.understood || m.understood.some((u) => u.id === f.id || u.type === f.type) ? 1 : 0, 0, 0], i * 4);
    });
    return { at: carved, size: shapes };
  };

  const shown = [];
  m.stonesNear = (x, z) => {
    shown.length = 0;
    for (const s of sites.stones) {
      if (Math.hypot(s.x - x, s.z - z) > 900) continue;
      shown.push({ ...s, read: m.isRead(s.id) ? 1 : 0, heart: m.read[0] === s.id ? 1 : 0, answered: m.deeds.includes('answered') ? 1 : 0, song: clamp(m.song / 6) });
    }
    return shown;
  };

  m.blockers = (x, z) => sites.near(sites.stones, x, z, 6).map((s) => ({ x: s.x, z: s.z, r: 0.55 * s.scale }));
  // A stone close enough that the eye should make room for it.
  m.focus = (body) => nearest(body, 11);

  // Reading what is cut into a stone. Capped at 9 fragments; stones past #9 whisper quietly without duplicating Journal rows.
  m.reading = (body) => {
    if (body.form !== 'human') return false;
    const s = nearest(body, REACH);
    if (!s) return false;
    let index = m.read.indexOf(s.id);
    if (index >= 0) {
      const f = FRAGMENTS[index];
      push('glyph', { index, title: f.title, text: f.text, first: false, label: index === 0 ? 'The first stone' : 'The stone says' });
      return true;
    }
    if (m.read.length < FRAGMENTS.length) {
      index = m.read.length;
      m.read.push(s.id);
      if (index === 0) m.firstStonePos = [s.x, s.z];
      save();
      // Having read, you will not wait long to see it for yourself.
      if (index === 1 || index === 2) m.next = Math.min(m.next, rng.range(70, 130));
      const f = FRAGMENTS[index];
      push('glyph', { index, title: f.title, text: f.text, first: true, label: index === 0 ? 'The first stone' : 'The stone says' });
      return true;
    }
    const firstExtra = !m.extraStones.includes(s.id);
    if (firstExtra) {
      m.extraStones.push(s.id);
      save();
    }
    const h = Math.abs(hashInts(seed, Math.round(s.x), Math.round(s.z), 0x570e));
    const w = WHISPERS[h % WHISPERS.length];
    push('glyph', { index: FRAGMENTS.length, title: w.title, text: w.text, first: false, extra: true, label: 'A quiet stone' });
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
    if (body.form === 'dolphin') {
      const de = m.deepEye;
      if (de.active && !de.calmed && Math.hypot(de.x - body.x, de.y - body.y, de.z - body.z) < 175) {
        return 'Hold R — sing to the deep';
      }
      return null;
    }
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

  // Places the compass may point to (First Stone survives reload via persisted firstStonePos).
  m.places = (x, z) => {
    const out = [];
    if (m.read.length < FRAGMENTS.length) {
      for (const s of sites.near(sites.stones, x, z, 1700)) {
        if (!m.isRead(s.id)) out.push({ x: s.x, z: s.z, kind: 'stone', name: 'Standing stone', found: false });
      }
    }
    const first = heart();
    if (first && Math.hypot(first.x - x, first.z - z) < 9000) {
      out.push({ x: first.x, z: first.z, kind: 'heart', name: 'The first stone', found: false });
    }
    return out;
  };

  // What the journal holds (capped at 9 fragments and 4 deduplicated hill figures).
  m.journal = () => [
    ...(sleeper ? sleeper.journal() : []),
    ...m.deeds.map((d) => DEEDS[d]).filter(Boolean),
    ...m.understood.map((u) => FIGURES[u.type]).filter(Boolean),
    ...m.read.slice(0, FRAGMENTS.length).map((id, i) => FRAGMENTS[i]),
  ];

  m.drain = () => m.events.splice(0);
  m.sites = sites;
  return m;
}
