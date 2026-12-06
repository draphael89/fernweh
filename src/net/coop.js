// Two travellers in one world. Nobody hosts it: each game goes on running its own animals just as
// it does alone, tells the other about the ones near them, and draws both sets. A piece of land
// (a cell of src/life/world.js) is kept by whoever woke it first, and the other leaves it asleep.
// One game keeps the sky (the hour, the weather, the bolts, the falling stars, the whale) and the
// others follow it. The relay in server/ only passes the frames along.
import { joinRoom } from './room.js';
import { inviteLink, meetingPlace, roomName, validRoom, worldOf } from './config.js';
import { animName, gaitName, pack, PACE_SPAN, phaseStep, POSE, poseSlots, unpack } from './wire.js';
import { SPECIES } from '../life/species.js';
import { clamp, Q, TAU } from '../core/math.js';

const SILENT = 3000;            // ms without a frame: that game has stopped (a hidden tab, a lost line)
const BEHIND = 120;             // ms behind a companion's body, to blend between two tellings
// How often a companion is told of this game's animals, by how far from them each one is: five
// times a second when close, once a second out to where it could still be seen. A hare or a fish
// cannot be seen from far off, and there are a great many of them.
const CLOSE = 250, FAR = 1600, SMALL_FAR = 350;
const HEARD = 2000;             // metres from a companion within which an animal's cry is passed on
const SMALL = new Set(['hare', 'fish']);
const COAT = { body: [1.0, 0.86, 0.62], tip: [0.5, 0.36, 0.26] };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clock0 = () => performance.now();

export function createCoop({ params, say = () => {} }) {
  const base = meetingPlace(params);
  const friends = new Map();    // seat -> what is known of that traveller
  const events = [];            // things to tell next: bolts, falling stars, cries
  const pool = [], poolFar = [], company = [];
  const slots = new Float32Array(16);
  let room = null, world = null, note = null;
  let opening = null;           // a room on its way to being opened: its name, and the way to it
  let life = null, living = null, population = null, weather = null, director = null, clock = null, wonders = null, traveller = null, flight = null;
  let onSkyJump = null;
  let age = 0;                  // seconds this sky has been running, in whichever game has kept it going
  let synced = false, humbleUntil = 0, lastTick = 0, sentSteps = -1, sends = 0, toldClaims = '', wantRoster = false;
  let signature = 0, mismatch = false, simMs = 0;
  const sent = { frames: 0, bytes: 0, since: clock0() };

  const live = (f, now = clock0()) => now - f.heardAt < (living ? SILENT : 20000);
  const shown = (f, now) => live(f, now) && f.present && f.samples.length > 0;
  const humble = () => clock0() < humbleUntil;

  function wire(r) {
    room = r;
    friends.clear();
    r.onJoin = (seat, order) => {
      friends.set(seat, { seat, order, samples: [], gaps: [], offset: 0, heardAt: -1e9, present: false, claims: new Set(), claimsAt: 0, theirsHumble: false, animals: new Map(), sky: null, here: false });
      toldClaims = '';
      wantRoster = true;
      if (living) say('A companion is on the way');
    };
    r.onLeave = (seat) => {
      const f = friends.get(seat);
      friends.delete(seat);
      if (f?.here) say('Your companion has gone');
    };
    r.onFrame = (buffer) => take(buffer);
    r.onLost = () => say('The way between you has closed');
    r.onBack = () => { toldClaims = ''; };
    // Whoever was here already when this seat was taken.
    for (const [seat, p] of r.peers) r.onJoin(seat, p.order);
  }

  // ---------------------------------------------------------------- hearing

  function take(buffer) {
    const f = unpack(buffer);
    const fr = f && friends.get(f.seat);
    if (!fr) return;
    const now = clock0();
    // Their clock against this one: the least delay seen lately is the line's own.
    const gap = now - f.time;
    if (fr.gaps.length && gap - fr.offset > 1000) fr.gaps.length = 0;
    fr.gaps.push(gap);
    if (fr.gaps.length > 30) fr.gaps.shift();
    fr.offset = Math.min(...fr.gaps);
    fr.heardAt = now;

    const last = fr.samples.at(-1);
    if (last && (f.time < last.time || f.time - last.time > 2000)) fr.samples.length = 0;
    const s = { time: f.time, form: f.form, v: f.slots, crouch: f.crouch, swimming: f.swimming, raw: 0 };
    const [at, span] = POSE[f.form].phase;
    s.raw = f.slots[at];
    const before = fr.samples.at(-1);
    if (before && before.form === f.form) s.v[at] = before.v[at] + phaseStep(before.raw, s.raw, span);
    fr.samples.push(s);
    if (fr.samples.length > 8) fr.samples.shift();
    if (f.present && !fr.present) wantRoster = true;
    fr.present = f.present;
    if (f.present && !fr.here && living) {
      fr.here = true;
      say('Your companion is here');
    }

    if (f.animals) {
      for (const c of f.animals) {
        const a = fr.animals.get(c.id);
        if (!a) fr.animals.set(c.id, { a: null, b: c, ta: f.time, tb: f.time, lag: 320, seen: f.time, out: {} });
        else if (f.time > a.tb) Object.assign(a, { a: a.b, ta: a.tb, b: c, tb: f.time, seen: f.time });
      }
      // The once-a-second telling is the whole list: whoever is not on it is theirs no longer.
      if (f.roster) for (const [id, a] of fr.animals) if (a.seen !== f.time) fr.animals.delete(id);
    }
    if (f.words) words(fr, f.words, now);
  }

  function words(fr, w, now) {
    if (Array.isArray(w.c)) {
      fr.claims = new Set(w.c.filter((k) => typeof k === 'string').slice(0, 80));
      fr.claimsAt = now;
      fr.theirsHumble = !!w.u;
      settle(fr);
    }
    if (w.k && typeof w.k === 'object') {
      fr.sky = w.k;
      if (living) followSky(fr);
    }
    if (Number.isFinite(w.g) && signature && w.g !== signature && !mismatch) {
      mismatch = true;
      console.warn('The two worlds differ: landmarks were placed differently on the other machine.');
    }
    if (!living || !Array.isArray(w.e)) return;
    for (const e of w.e.slice(0, 24)) {
      if (e[0] === 'b') living.strike({ x: e[1], z: e[2], seed: e[3], lit: !!e[4] });
      else if (e[0] === 'm') living.starfall(clamp(Number(e[1]) || 0, 0, 40));
      else if (e[0] === 'v') living.hear({ type: e[1], x: e[2], z: e[3], sp: e[4], n: e[5], y: e[6] ?? undefined });
    }
  }

  // ---------------------------------------------------------------- the land each holds

  // Whether another traveller's game is keeping this cell.
  function held(key) {
    for (const f of friends.values()) if (f.claims.has(key) && live(f)) return true;
    return false;
  }

  // Both hold the same cell (one arrived, or both woke it at once): whoever has just come back
  // from being away gives it up, and otherwise whoever came to the room later.
  function settle(fr) {
    if (!population) return;
    const mine = humble(), yielding = mine !== fr.theirsHumble ? mine : fr.order < room.order;
    if (!yielding) return;
    for (const key of population.awake()) if (fr.claims.has(key)) population.give(key);
  }

  // ---------------------------------------------------------------- the sky

  // The seat keeping the sky: of the games now running, the one longest in the room.
  function keeper() {
    let seat = room.seat, order = room.order;
    for (const f of friends.values()) if (live(f) && f.order < order) { seat = f.seat; order = f.order; }
    return seat;
  }

  const tellSky = () => {
    const w = weather.told(), o = wonders.whale;
    return { a: Math.round(age * 10) / 10, h: clock.hours, e: clock.elapsed, w: [w.phase, w.t, w.length, w.target, w.by || ''], o: [...o.centre, o.angle], m: director.meteors };
  };

  // Takes the sky from its keeper, a little at a time. A sky that has been running longer than
  // this one (this game slept, or has only just arrived) is taken whole, whoever tells of it.
  // Awake, that means a clear second longer, which no awake game's sky can be. Asleep or only just
  // back it means any longer at all, so that this game wakes level with the other: left most of a
  // second short, it would cross that line some seconds later, awake, on nothing but the rounding
  // of a telling, and take back a sky that was by then its own to keep.
  function followSky(fr) {
    const k = fr.sky;
    if (!k || !Array.isArray(k.w) || !Array.isArray(k.o) || ![k.a, k.h, k.e, ...k.o].every(Number.isFinite)) return;
    const away = !lastTick || clock0() - lastTick > 2500 || humble();
    const ahead = k.a > age + (away ? 0 : 1);
    // A keeper whose sky has run for less time than this one has been away, and is about to take
    // this one up: its own is not followed until it has.
    if (!ahead && (fr.seat !== keeper() || k.a < age - 1)) return;
    const whole = ahead || !synced;
    const dh = ((k.h - clock.hours + 36) % 24) - 12;
    const jumped = whole && Math.abs(dh) > 0.02;
    clock.hours = (clock.hours + (whole || Math.abs(dh) > 0.05 ? dh : dh * 0.3) + 24) % 24;
    clock.elapsed = whole ? k.e : clock.elapsed + (k.e - clock.elapsed) * 0.3;
    clock.wind = [3100 + clock.elapsed * 11, -1700 + clock.elapsed * 5.5];
    weather.adopt({ phase: String(k.w[0]), t: Number(k.w[1]) || 0, length: Math.max(1, Number(k.w[2]) || 1), target: clamp(Number(k.w[3]) || 0), by: k.w[4] || undefined });
    const o = wonders.whale;
    o.centre = [k.o[0], k.o[1], k.o[2]];
    o.angle = whole ? k.o[3] : o.angle + wrap(k.o[3] - o.angle) * 0.3;
    wonders.moveWhale(0);
    if (k.m > 0.5 && director.meteors <= 0) director.meteors = Math.min(40, k.m);
    age = Math.max(age, k.a);
    synced = true;
    if (jumped) onSkyJump?.();
  }

  // ---------------------------------------------------------------- a companion's body

  // Where a companion is now, blended between the last tellings a moment behind them.
  function poseOf(fr, now) {
    const S = fr.samples;
    const t = now - fr.offset - BEHIND;
    let i = S.length - 1;
    while (i > 0 && S[i - 1].time >= t) i--;
    const b = S[i], a = i > 0 && S[i].time >= t ? S[i - 1] : null;
    if (!a || a.form !== b.form) return b;
    const k = clamp((t - a.time) / Math.max(1, b.time - a.time), 0, 1);
    const spec = POSE[b.form], v = fr.blend || (fr.blend = new Float32Array(16));
    for (let j = 0; j < 16; j++) v[j] = a.v[j] + (b.v[j] - a.v[j]) * k;
    for (const j of spec.angles) v[j] = a.v[j] + wrap(b.v[j] - a.v[j]) * k;
    for (const j of spec.held || []) v[j] = b.v[j];
    const span = (b.time - a.time) / 1000;
    return { form: b.form, v, crouch: b.crouch, swimming: b.swimming, rollRate: b.form === 'bird' ? wrap(b.v[5] - a.v[5]) / span : 0, pitchRate: b.form === 'bird' ? (b.v[4] - a.v[4]) / span : 0 };
  }

  // The newest telling, undelayed: what the animals here react to, and where to arrive beside.
  function bodyOf(fr) {
    const s = fr.samples.at(-1), v = s.v;
    const speed = s.form === 'bird' ? v[10] : s.form === 'human' ? Math.abs(v[4]) : v[7];
    return { key: fr.seat, form: s.form, x: v[0], y: v[1], z: v[2], heading: v[3], yaw: v[3], speed, crouch: s.crouch, swimming: s.swimming };
  }

  // ---------------------------------------------------------------- joining and inviting

  const until = (test, ms) => new Promise((resolve) => {
    const t0 = clock0();
    const look = () => (test() || clock0() - t0 > ms ? resolve() : setTimeout(look, 40));
    look();
  });

  // With ?room= in the address: takes a seat before the world is made, and says which world to
  // make. Null when there is no room, nobody has made its world yet, or it cannot be reached.
  async function join() {
    const name = params.get('room');
    if (!name) return null;
    if (!validRoom(name) || !base) {
      note = base ? 'That invitation is not one this world knows' : 'No meeting place has been set up yet';
      return null;
    }
    try {
      wire(await joinRoom(base, name));
    } catch (e) {
      note = e.message === 'full' ? 'That world already holds two travellers' : 'Could not reach your companion';
      room = null;
      return null;
    }
    if (!room.meta && room.peers.size) await room.world(3000);
    const m = worldOf(room.meta);
    if (!m) {
      if (!room.meta && !room.peers.size) return null;      // the first one here: this room becomes this game's world
      note = 'Could not learn which world your companion is in';
      room.close();
      room = null;
      friends.clear();
      return null;
    }
    // Somebody is here already: a moment for their sky, and the land they hold, to arrive.
    if (room.peers.size) await until(() => [...friends.values()].some((f) => f.sky && f.claimsAt), 1500);
    const sky = [...friends.values()].map((f) => f.sky).filter(Boolean).sort((p, q) => q.a - p.a)[0];
    return { seed: m.seed >>> 0, spawn: m.spawn, hours: Number.isFinite(sky?.h) ? sky.h : m.hours };
  }

  // Once the world exists.
  function attach(w) {
    ({ living, clock, wonders, traveller, flight, onSkyJump } = w);
    ({ life, population, weather, director } = living);
    world = { seed: w.seed, spawn: { x: w.spawn.x, y: w.spawn.y, z: w.spawn.z, yaw: w.spawn.yaw || 0 } };
    // The same landmarks in the same places, as near as a number can say.
    let h = 2166136261;
    for (const o of wonders.list) for (const n of [o.pos[0], o.pos[2]]) h = Math.imul(h ^ (Math.round(n) & 0xffff), 16777619);
    signature = h >>> 0;
    if (room && !room.meta) room.found({ ...world, hours: clock.hours });
    for (const f of friends.values()) {
      if (f.sky) followSky(f);
      settle(f);
    }
  }

  // Puts text on the clipboard and says whether it got there. The old way first: it works only
  // while the key that asked is still being handled, and that is the one moment every browser
  // allows it. The newer way after, where the page has leave to.
  function copy(text) {
    let done = false;
    try {
      const t = document.createElement('textarea');
      t.value = text;
      t.readOnly = true;
      t.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none';
      document.body.appendChild(t);
      t.select();
      done = document.execCommand('copy');
      t.remove();
    } catch { /* not in this browser */ }
    if (done) return Promise.resolve(true);
    return navigator.clipboard?.writeText ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
  }

  // Opens a room on this world if there is none, and puts its address on the clipboard. A room's
  // name is made here, so its address is known, and copied, before the way to it is open. Asked
  // again before it is open, it is the same room that is waited for, not another.
  async function invite() {
    if (!base) return { ok: false, text: 'No meeting place has been set up yet' };
    if (!world) return { ok: false, text: 'Not yet' };
    const mine = { ...world, hours: clock.hours };
    if (!worldOf(mine)) return { ok: false, text: 'This world has no place for a companion to wake' };
    if (!room && !opening) {
      const name = roomName();
      const way = joinRoom(base, name).then((r) => {
        wire(r);
        r.found(mine);
        const q = new URLSearchParams(location.search);
        q.set('room', r.name);
        history.replaceState(null, '', `${location.pathname}?${q}`);
      }).finally(() => { opening = null; });
      opening = { name, way };
    }
    const link = inviteLink(room ? room.name : opening.name, params);
    const copying = copy(link);
    const way = room ? (room.open ? null : room.reopen().then((ok) => { if (!ok) throw new Error('shut'); })) : opening.way;
    try {
      await way;
    } catch {
      return { ok: false, text: 'Could not reach the meeting place' };
    }
    const copied = await copying;
    return { ok: true, link, copied, text: copied ? 'Invitation copied. Send it to a friend' : 'Your invitation is in the address bar' };
  }

  // ---------------------------------------------------------------- every tick

  // What the living world is given while a companion is here (src/life/living.js).
  const sharing = {
    keeper: true, herds: true, guests: company,
    onBolt: (b) => events.push(['b', Math.round(b.x), Math.round(b.z), b.seed, b.lit ? 1 : 0]),
    onMeteor: (seconds) => events.push(['m', Math.round(seconds)]),
    onVoice: (e) => {
      if (events.length < 24 && company.some((c) => Math.hypot(c.x - e.x, c.z - e.z) < HEARD)) events.push(['v', e.type, Math.round(e.x), Math.round(e.z), e.sp, e.n, e.y === undefined ? null : Math.round(e.y)]);
    },
  };

  // After the living world has stepped. `present`: this traveller is in the world to be seen.
  function update(dt, { me, present }) {
    if (!room) return;
    const now = clock0();
    simMs += dt * 1000;
    // The sky's age is counted by the clock on the wall, not by the steps taken. A game drawing
    // slowly takes less than a second of steps in a second; counted in steps its sky would seem to
    // a quicker companion to have fallen behind, as one does that slept, and the one keeping the
    // sky would be made to take it back from the one following. Only a real silence is left out.
    const since = now - lastTick;
    age += lastTick && since <= 2500 ? since / 1000 : dt;
    // Back from being away (a hidden tab holds the whole game still): the others carried on, and
    // what they did while this game slept stands. Land they woke meanwhile is theirs from now.
    if (lastTick && now - lastTick > 2500) {
      humbleUntil = now + 4000;
      toldClaims = '';
      wantRoster = true;
      for (const f of friends.values()) if (live(f, now)) settle(f);
    }
    lastTick = now;

    company.length = 0;
    let lead = true, herds = true, alone = true;
    for (const f of friends.values()) {
      if (!live(f, now)) {
        if (f.animals.size) f.animals.clear();
        continue;
      }
      alone = false;
      if (f.order < room.order) lead = false;
      if (!shown(f, now)) continue;
      const body = bodyOf(f);
      company.push(body);
      if (f.order < room.order && Math.hypot(body.x - me.x, body.z - me.z) < 2000) herds = false;
    }
    wonders.whale.led = !lead;
    sharing.keeper = lead;
    sharing.herds = herds;
    living.share(alone ? null : sharing);

    // One frame for each step of the living world: fifteen a second.
    if (life.steps === sentSteps || !room.open || !room.peers.size) return;
    sentSteps = life.steps;
    sends++;
    const form = me.form;
    if (form === 'human') poseSlots(form, { ...traveller.walker.pose(1), appear: traveller.appear }, slots);
    else if (form === 'dolphin') poseSlots(form, traveller.pose(1), slots);
    else poseSlots(form, { ...flight.pose(1), speed: flight.state.speed, agl: flight.state.agl, trim: flight.state.roll }, slots);

    let animals = null, roster = false;
    if (company.length && (sends % 3 === 0 || wantRoster)) {
      roster = wantRoster || sends % 15 === 0;
      wantRoster = false;
      animals = gather(company, roster ? FAR : CLOSE, roster ? poolFar : pool);
    }
    const said = {};
    let any = false;
    const claims = population.awake();
    const joined = claims.join(' ');
    if (joined !== toldClaims || sends % 30 === 0) {
      toldClaims = joined;
      said.c = claims;
      if (humble()) said.u = 1;
      any = true;
    }
    if (sends % 15 === 7 && !humble()) { said.k = tellSky(); any = true; }
    if (sends % 150 === 3) { said.g = signature; any = true; }
    if (events.length) { said.e = events.splice(0); any = true; }
    const buffer = pack({ time: simMs, form, present, crouch: me.crouch, swimming: me.swimming, slots, animals, roster, words: any ? said : null });
    room.send(buffer);
    sent.frames++;
    sent.bytes += buffer.byteLength;
  }

  // This game's animals within reach of any companion.
  function gather(company, radius, into) {
    life.records(1, company[0].x, company[0].z, radius, into);
    let found = into;
    if (company.length > 1) {
      const all = new Map(into.map((c) => [c.id, c]));
      for (const c of company.slice(1)) for (const o of life.records(1, c.x, c.z, radius, [])) all.set(o.id, o);
      found = [...all.values()];
    }
    if (radius <= CLOSE) return found;
    return found.filter((o) => !SMALL.has(o.sp) || company.some((c) => (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < SMALL_FAR * SMALL_FAR));
  }

  // ---------------------------------------------------------------- every picture

  // Adds the companions and their animals to what is about to be drawn.
  function view(picture, { submerged = false, wind = null } = {}) {
    if (!room || !friends.size) return;
    const now = clock0(), cam = picture.camera.pos, reach = submerged ? 900 : 2100, extra = [];
    for (const fr of friends.values()) {
      if (!live(fr, now)) continue;
      const lead = now - fr.offset;
      for (const a of fr.animals.values()) {
        const c = a.b;
        if ((c.x - cam[0]) ** 2 + (c.z - cam[2]) ** 2 > reach * reach) continue;
        if (submerged && SPECIES[c.sp].realm !== 'water') continue;
        extra.push(animalNow(a, fr, lead));
      }
      if (!shown(fr, now)) continue;
      const p = poseOf(fr, now), v = p.v;
      if (p.form === 'bird') {
        const pose = { pos: [v[0], v[1], v[2]], yaw: v[3], pitch: v[4], roll: v[5], quat: Q.euler(v[3], v[4], v[5]), flapPhase: v[6], flapAmp: v[7], tuck: v[8], sprint: v[9] };
        const bird = { speed: v[10], agl: v[11], roll: v[12], pitch: v[4], spin: 0, prev: { roll: v[12] - (p.rollRate || 0) / 120, pitch: v[4] - (p.pitchRate || 0) / 120 } };
        picture.friend = { pose, bird, time: picture.time, camera: picture.camera, coat: COAT };
      } else if (p.form === 'human') {
        picture.friendMount = {
          x: v[0], y: v[1], z: v[2], heading: v[3], speed: v[4], phase: v[5], lean: v[6], turn: v[7], vy: v[8], slope: v[9], skid: v[10], t: v[11], appear: v[12],
          gait: gaitName(v[13]), anim: animName(v[14]), crouch: p.crouch, breeze: wind,
        };
      } else {
        // In the water a companion is drawn as the pods are: there is one hero dolphin, and it is yours.
        extra.push({
          id: 0x7f000000 + fr.seat, look: 3 + fr.seat, sp: 'dolphin', x: v[0], y: v[1], z: v[2], grounded: false, heading: v[3], pitch: v[4],
          bank: clamp(v[6], -0.48, 0.48), speed: v[7], phase: v[8] / TAU, anim: 'move', t: 0, size: 1.3, tint: 0.85, coat: 0,
        });
      }
    }
    if (extra.length) picture.creatures = picture.creatures.concat(extra);
  }

  // One of a companion's animals as it is to be drawn now: between its last two tellings, as far
  // behind them as they are apart.
  function animalNow(a, fr, lead) {
    const b = a.b, o = a.out;
    const want = clamp((a.tb - a.ta) * 1.15 + 90, 200, 1500);
    a.lag += (want - a.lag) * 0.04;
    const from = a.a || b;
    const k = a.a ? clamp((lead - a.lag - a.ta) / Math.max(1, a.tb - a.ta), 0, 1.15) : 1;
    o.id = 0x40000000 + fr.seat * 0x1000000 + (b.id % 0x1000000);
    o.look = b.id;
    o.sp = b.sp;
    o.x = from.x + (b.x - from.x) * k;
    o.z = from.z + (b.z - from.z) * k;
    o.y = from.y + (b.y - from.y) * k;
    o.grounded = b.grounded;
    o.heading = from.heading + wrap(b.heading - from.heading) * Math.min(k, 1);
    o.pitch = b.pitch;
    o.bank = b.bank;
    o.speed = b.speed;
    o.phase = from.phase + phaseStep(from.phase, b.phase, PACE_SPAN) * k;
    o.anim = b.anim;
    o.t = b.t + Math.max(0, lead - a.lag - a.tb) / 1000;
    o.size = b.size;
    o.tint = b.tint;
    o.coat = b.coat;
    return o;
  }

  // Where the companions are, for the compass.
  function marks(px, pz) {
    const out = [], now = clock0();
    for (const f of friends.values()) {
      if (!shown(f, now)) continue;
      const b = bodyOf(f), dx = b.x - px, dz = b.z - pz;
      out.push({ x: b.x, z: b.z, kind: 'friend', name: 'Your companion', found: false, distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) });
    }
    return out;
  }

  // A companion to arrive beside, if one is in the world now.
  function beside() {
    const now = clock0();
    for (const f of friends.values()) if (shown(f, now)) return bodyOf(f);
    return null;
  }

  return {
    join, attach, invite, update, view, marks, beside, held,
    // The page is going. Nothing is said of the companions it leaves.
    leave() {
      room?.close();
      friends.clear();
    },
    // The page was put away whole and has been brought back as it was (the Back button): the seat
    // given up on the way out is taken again.
    back: () => (room && !room.open ? room.reopen() : Promise.resolve(!!room?.open)),
    // Why an invitation could not be taken up, to be said once the world is on the screen.
    get note() { return note; },
    // In a room at all.
    get active() { return !!room; },
    // In a room with somebody: the world no longer waits for one traveller.
    get company() { return !!room && friends.size > 0; },
    info() {
      const now = clock0();
      return {
        room: room?.name ?? null, world, open: !!room?.open, seat: room?.seat ?? -1, order: room?.order ?? 0, keeper: room ? keeper() === room.seat : true,
        age: Math.round(age * 10) / 10, mismatch, humble: humble(), claims: population ? population.awake() : [],
        sent: { frames: sent.frames, bytes: sent.bytes, perSecond: Math.round(sent.bytes / Math.max(1, (now - sent.since) / 1000)) },
        friends: [...friends.values()].map((f) => {
          const s = f.samples.at(-1);
          return {
            seat: f.seat, order: f.order, live: live(f, now), present: f.present, form: s?.form ?? null,
            pos: s ? [s.v[0], s.v[1], s.v[2]].map((n) => Math.round(n * 10) / 10) : null, animals: f.animals.size, claims: [...f.claims],
          };
        }),
      };
    },
    // For the checks: a companion's animal by the id it has in their game.
    animal(seat, id) {
      const f = friends.get(seat), a = f?.animals.get(id);
      return a ? { ...animalNow(a, f, clock0() - f.offset) } : null;
    },
    resetSent() { Object.assign(sent, { frames: 0, bytes: 0, since: clock0() }); },
  };
}
