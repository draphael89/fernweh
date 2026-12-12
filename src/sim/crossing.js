// One short journey in the open world. Only completed deeds survive a reload.
// The encounter, the two answers and the final crossing all run on sim time.
import { clamp, damp, smoothstep, V, wrap } from '../core/math.js';
import { readJson, writeJson } from '../core/storage.js';
import { createHollow } from './hollow.js';

const dist = (b, p) => Math.hypot(p[0] - b.x, p[2] - b.z);
const air = b => b.form === 'bird' && !b.landing;
const REEF = [0, -14, 0]; // The Gorgonian Gate, the submerged twin of the arch.
const sounding = b => b.form === 'dolphin' && !b.surfacing
  && (b.depth >= 120 || (b.depth >= 12 && dist(b, REEF) <= 62));
const REACH = 18;
const STILL = 0.7;
const ESCAPE = 42;
const VIGIL = 4.6;

export function createCrossing({ seed, persist, land, wonders, stones, emit }) {
  const key = `fernweh:${seed}:crossing`;
  const saved = persist ? readJson(key, {}) : {};
  const arch = wonders.list.find(w => w.id === 'home-arch');
  const { yaw } = wonders.departure;
  const gate = [arch.pos[0], Math.max(0, arch.pos[1]) + 56, arch.pos[2]];
  const surface = (px, pz) => Math.max(0, land.surfaceAt(px, pz));
  const done = {
    gate: saved.gate === true,
    stone: saved.gate === true && saved.stone === true,
    deep: saved.gate === true && saved.deep === true,
    home: false,
  };
  done.home = done.stone && done.deep && saved.home === true;
  // A refuge is identified by its original wonder, never by the order the
  // player visited the cells in. No target number of refuges to fill.
  const freed = new Set(done.home && Array.isArray(saved.refuges)
    ? saved.refuges.filter(id => typeof id === 'string' && /^(?:home-(?:isles|spire)|c-?\d+,-?\d+)$/.test(id)) : []);
  const c = {
    done, time: 0, fight: null, dark: 0, light: 0, bearing: yaw, watch: 0, listen: 0,
    mark: null, distance: 0, reply: null, canSound: false, cue: '', moment: null,
    run: null, tired: 0, beacon: 0, saved: true, retry: null, near: false, escape: null,
    refuges: [], sentry: null, routeTime: 0, freed, breach: 0,
  };
  let enemy = null, called = false, spinning = false, charging = 0, fail = 0, wait = 0;
  let stone = null, scan = 0, introduced = false, heard = 0;
  let rival = null, nearby = null, route = '', lastForm = '';
  const position = s => [s.x, surface(s.x, s.z), s.z];
  const ready = () => done.stone && done.deep && !done.home;

  function tell(title, line, duration = 5) {
    c.moment = { title, line, until: c.time + duration };
  }

  function save() {
    if (persist) c.saved = writeJson(key, { ...done, refuges: [...freed] });
  }

  function complete(deed, b) {
    done[deed] = true;
    save();
    c.beacon = 7;
    wait = 5;
    emit('deed', { deed, pos: [...b.pos] });
    if (deed === 'gate') tell('The Hollow breaks', 'Two notes are missing. One in stone, one in salt.');
    if (deed === 'stone') {
      openWind();
      if (!done.deep && homeStone) wonders.roost(-300, 275, -1330, 55);
      tell('The note in stone', done.deep || !homeStone ? 'The ground sang back through your bones.' : 'A road of wind opens over the sea.');
    }
    if (deed === 'deep') tell('The note in salt', 'A small voice lifts you. Call as you leave the sea to catch its wind.');
    if (deed === 'home') {
      wonders.whale.reunion = c.run = { pos: [...b.pos], yaw: b.yaw, speed: clamp(b.speed, 40, 90), time: 0 };
      tell('The Crossing', 'A calf answers. Then the whole sky does.', 4.5);
    }
  }

  const homeStone = stones.find(s => s.id === 'sjourney');
  // In the home valley the note opens a shortcut over the long stretch of
  // open water. Restore the same updrafts from the deed alone.
  function openWind() {
    if (!homeStone) return;
    const { x, z } = homeStone;
    wonders.layRings('tide', [x * 0.91, 108, z * 0.91], [0, 42, 0], 9);
  }
  if (done.stone) {
    openWind();
    if (homeStone && !done.home) wonders.roost(-300, 275, -1330);
  }
  function findStone(b) {
    let best = Infinity;
    for (const s of stones) {
      const range = Math.hypot(s.x - b.x, s.z - b.z);
      // Prefer the grove at home, but any one of the standing stones can sing.
      const cost = s === homeStone && range < 3300 ? range * 0.6 : range;
      if (cost < best) { best = cost; stone = s; }
    }
  }

  // Scan on the same slow beat as the standing stones. Only keep nearby
  // bodies in the render list, even after a very long expedition.
  function findRefuges(b) {
    c.refuges.length = 0;
    nearby = null;
    let best = 2400;
    for (const w of wonders.list) {
      if (w.kind !== 'isles' && w.kind !== 'spire') continue;
      const d = V.dist(b.pos, w.pos);
      if (d < 7200 && freed.has(w.id)) c.refuges.push(w);
      if (d < best) { best = d; nearby = w; }
    }
  }

  function visit(b, press) {
    if (!nearby || c.run) return;
    const free = freed.has(nearby.id);
    if (!free) c.sentry = nearby;
    if (V.dist(b.pos, nearby.pos) > 560) return;
    if (!press) c.cue = free ? 'wind' : 'wild';
    else if (free) {
      wait = 7;
      emit('wind', { pos: b.pos });
    } else {
      c.sentry = null;
      begin(b, true, nearby);
    }
  }

  function setMark(b) {
    const w = wonders.whale;
    if (!done.gate) c.mark = { kind: 'gate', pos: gate, name: arch.name };
    else if (ready()) c.mark = { kind: 'singer', pos: w.pos, name: w.name };
    else if (!done.deep && (done.stone || b.form === 'dolphin' || (air(b) && dist(b, REEF) < 800) || !stone)) {
      c.mark = { kind: 'deep', pos: REEF, name: 'The Gorgonian Gate' };
    } else if (!done.stone && stone) {
      c.mark = { kind: 'stone', pos: position(stone), name: 'The standing stone' };
    } else c.mark = null;
    c.distance = c.mark ? dist(b, c.mark.pos) : 0;
    c.near = stone && Math.hypot(stone.x - b.x, stone.z - b.z) < REACH;
  }

  function begin(b, elder, place = null) {
    rival = place;
    c.bearing = b.yaw;
    enemy = createHollow({ body: b, elder, surface, emit, haunt: place?.kind });
    c.fight = enemy.state;
    c.moment = null;
    emit('hollow', { pos: c.fight.pos, elder });
  }

  function taken(b, what) {
    c.retry = { what, pos: [...b.pos], yaw: b.yaw, place: rival };
    rival = null;
    enemy = c.fight = c.reply = c.escape = c.moment = null;
    wait = 7;
    charging = c.listen = c.watch = fail = 0;
    emit('taken', { pos: [...b.pos] });
  }

  function fight(dt, b, press, rolled) {
    if (!air(b)) {
      // The other shapes can break pursuit, but the heart heals in the meantime.
      tell('Below its reach', 'Return on the wing when you are ready.');
      wait = 5;
      enemy = c.fight = rival = null;
      return;
    }
    enemy.advance(dt, b, press, rolled, called);
    const h = c.fight;
    if (h.result === 'taken') taken(b, rival ? 'wild' : h.elder ? 'singer' : 'gate');
    if (h.result === 'won') {
      enemy = c.fight = null;
      if (rival) {
        wonders.discover(rival);
        freed.add(rival.id);
        save();
        scan = 0;
        tell(rival.name, 'A singer settles here. Call on your return and ride its wind.');
        emit('refuge', { pos: rival.pos, place: rival.name });
        rival = null;
        wait = 7;
        emit('wind', { pos: [...b.pos] });
      } else complete(h.elder ? 'home' : 'gate', b);
    }
  }

  // Let the voice build in the stone. At the first opening of the eye there is
  // time to let go. When it blinks, ride out of its reach in any direction.
  function listen(dt, b) {
    if (c.escape) {
      const f = c.escape;
      f.time += dt;
      f.remaining = Math.max(0, ESCAPE - dist(b, f.from));
      c.tired = smoothstep(1.2, 8, f.time);
      if (f.time > 8 || b.form !== 'human') taken(b, 'stone');
      else if (!f.remaining) {
        c.escape = null;
        complete('stone', b);
      }
      return;
    }
    if (c.watch > 0) {
      c.watch += dt;
      const still = b.form === 'human' && !b.singing && Math.abs(b.speed) < STILL && !b.airborne;
      if (c.watch > 1.65) fail = still ? Math.max(0, fail - dt * 2) : fail + dt;
      c.tired = clamp(fail / 1.2);
      if (fail > 1.2) taken(b, 'stone');
      else if (c.watch >= VIGIL && still) {
        c.watch = charging = c.listen = fail = 0;
        c.escape = { time: 0, from: [...b.pos], remaining: ESCAPE };
        emit('flee', { pos: b.pos });
      }
      return;
    }
    const singing = c.near && b.singing && Math.abs(b.speed) < STILL;
    charging = clamp(charging + dt * (singing ? 1 : -1.6), 0, 2);
    c.listen = charging / 2;
    if (c.listen >= 1) {
      c.watch = dt;
      c.bearing = b.yaw;
      emit('watch', { pos: b.pos });
    }
  }

  // The deep note is a call and response. Sound below the swell, then wait for
  // the pale pupil and answer before it reaches you. Surfacing breaks the link.
  function sound(dt, b, press) {
    if (!c.reply) {
      if (c.canSound && press) {
        c.reply = { time: 0, open: false, pos: [...b.pos], yaw: b.yaw };
        emit('listen', { pos: b.pos });
      }
      return;
    }
    if (b.form !== 'dolphin' || b.surfacing || b.depth < 3) {
      c.reply = null;
      return;
    }
    const r = c.reply;
    r.time += dt;
    if (!r.open && r.time >= 2.4) {
      r.open = true;
      emit('answer', { pos: r.pos });
    }
    // Approach out of the blue. Stop short of rock in very shallow water.
    const reach = 2 + 35 * (1 - smoothstep(0, 4.35, r.time));
    const dx = Math.sin(b.yaw), dz = -Math.cos(b.yaw);
    let range = 1;
    while (range < reach && land.heightAt(b.x + dx * range, b.z + dz * range) < b.y - 1) range += 1.5;
    r.pos = [b.x + dx * range, clamp(b.y + Math.sin(b.pitch) * range * 0.65, land.heightAt(b.x + dx * range, b.z + dz * range) + 1, -1.5), b.z + dz * range];
    r.yaw = b.yaw;
    if (r.open && press) {
      c.reply = null;
      complete('deep', b);
    } else if (r.time >= 4.35) taken(b, 'deep');
  }

  function explore(dt, b, press) {
    if (press) c.beacon = 6;
    if (done.gate && !done.stone && (b.form === 'human' || c.watch || c.escape)) listen(dt, b);
    else c.listen = charging = 0;
    if (c.watch || c.escape || c.retry) return;
    if (done.gate && !done.deep) sound(dt, b, press);
    if (!air(b)) return;
    if (c.breach && press) {
      c.breach = 0;
      emit('wind', { pos: b.pos });
      return;
    }
    if (wait > 0) return;
    if (!done.gate) {
      // Fly through the arch or call back from just outside its reach.
      const through = dist(b, gate) < 76 && Math.abs(b.y - gate[1]) < 79;
      if (through || (press && V.dist(b.pos, gate) < 390)) begin(b, false);
    } else if (ready() && V.dist(b.pos, wonders.whale.pos) < 394) begin(b, true);
    else if (done.home) visit(b, press);
  }

  function procession(dt) {
    c.run.time += dt;
    c.light = smoothstep(0, 3, c.run.time) * smoothstep(52, 27, c.run.time);
    if (c.run.time >= 52) {
      wonders.whale.reunion = c.run = null;
      tell('Beyond the bay', 'At towers and floating isles, other wings are waiting.', 6);
    }
  }

  function update(dt, b, { sing, spin, caught, quiet }) {
    const press = sing && !called, rolled = spin && !spinning;
    called = sing;
    spinning = spin;
    c.time += dt;
    c.tired = 0;
    // A fast entry can carry the dolphin past the arch in a second. Let the
    // player turn to look at the reef and still answer the sound they heard.
    const submerged = b.form === 'dolphin' && !b.surfacing && b.depth >= 3;
    heard = sounding(b) ? 9 : submerged ? Math.max(0, heard - dt) : 0;
    c.canSound = heard > 0;
    wait = Math.max(0, wait - dt);
    c.beacon = Math.max(0, c.beacon - dt);
    if (c.moment && c.time >= c.moment.until) c.moment = null;
    c.cue = '';
    c.sentry = null;
    // Once you know the sea note, a fresh call after breaching turns the
    // leap into a sustained gust. Holding Sound during the dive can't spend it.
    if (caught || !air(b) || c.fight) c.breach = 0;
    else if (lastForm === 'dolphin' && done.deep) c.breach = 6;
    else c.breach = Math.max(0, c.breach - dt);
    lastForm = b.form;
    if (c.run) procession(dt);
    if (caught) {
      enemy = rival = c.fight = c.reply = c.escape = null;
      charging = c.listen = c.watch = fail = 0;
      c.dark = damp(c.dark, 0, 1, dt);
      return;
    }
    if (scan <= 0) {
      if (done.home) findRefuges(b);
      else if (!done.stone) findStone(b);
      scan = 0.35;
    }
    scan -= dt;
    setMark(b);
    const old = c.dark;
    if (c.fight) fight(dt, b, press, rolled);
    else if (c.watch || c.escape || c.reply || quiet) explore(dt, b, press);
    if (!done.gate && !c.fight && c.time > 3 && !introduced && V.dist(b.pos, gate) < 1100) {
      introduced = true;
      tell('The Old Singer', 'She crossed this sea with a calf. She comes back alone.', 6);
      emit('singer', { pos: wonders.whale.pos });
    }
    const dread = c.fight ? (c.fight.elder ? 1 : 0.73) : c.watch || c.escape ? 1 : c.reply ? 0.66 : 0;
    c.dark = damp(old, dread, dread ? 1.1 : 0.83, dt);
    if (c.fight) c.bearing += wrap(b.yaw - c.bearing) * (1 - Math.exp(-dt * 0.56));
    setMark(b);
    const next = c.mark?.kind;
    c.routeTime = route === next ? c.routeTime + dt : 0;
    route = next;
  }

  // Recover close enough to try the same passage again. Land and sea deeds are
  // paid for only once. No hour jump that would hide the next cue in darkness.
  function recover() {
    const r = c.retry;
    c.retry = null;
    if (!r) return null;
    const reef = r.what === 'deep' && Math.hypot(r.pos[0], r.pos[2]) < 320;
    const p = r.what === 'gate' ? gate : r.what === 'singer' ? wonders.whale.pos
      : r.place ? r.place.pos : reef ? REEF : r.pos;
    const back = r.what === 'gate' ? 484 : r.what === 'singer' ? 725 : 346;
    // The arch only has one unobstructed flight line. Elsewhere keep the
    // player's last heading and put the place they lost in front of them.
    const heading = r.what === 'gate' ? yaw : r.yaw;
    const px = p[0] - Math.sin(heading) * back, pz = p[2] + Math.cos(heading) * back;
    return { x: px, y: Math.max(p[1] + 6, surface(px, pz) + 65), z: pz, yaw: heading, speed: 43, pitch: 0 };
  }

  return { state: c, update, recover, get busy() { return !!(c.fight || c.watch || c.escape || c.reply || c.listen); } };
}
