// G2, G3 and G4: the strike answers the hand, every verb from every hand, and calm holds.
//   node tools/hunt-feel.mjs [--box a]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const box = process.argv.includes('--box') ? process.argv[process.argv.indexOf('--box') + 1] : 'a';
const server = await startServer({ quiet: true });
const PAGE = async (calm) => {
  let out;
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&mode=fly&quality=1&at=3500,200,1500,0&hunt=${box}${calm ? '&calm=1' : ''}` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
    out = await evaluate(`(${inPage.toString()})(${JSON.stringify(box)})`);
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log(bad.slice(0, 5).join('\n'));
  });
  return out;
};

function inPage(box) {
  const f = window.__fernweh, d = f.debug, H = f.hunt, w = H.w, life = w.life, flight = d.flight;
  const sounds = [];
  let tick = 0;
  const say = d.audio.event.bind(d.audio);
  d.audio.event = (name, data) => { sounds.push([tick, name]); say(name, data); };
  const step = (n = 1) => { for (let i = 0; i < n; i++) { f.tick(1); tick++; } };
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  const mouse = (type, button) => dispatchEvent(new MouseEvent(type, { button, bubbles: true }));
  const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const usePad = (on) => { navigator.getGamepads = () => (on ? [pad] : []); };
  usePad(false);
  const padSet = (i, v) => { pad.buttons[i] = { pressed: v, value: v ? 1 : 0 }; };

  // Put the bird just short of an animal, on a line to it.
  const lineUp = (sp, speed = 70) => {
    const me = flight.state.pos;
    const near = [];
    life.near(3500, 1500, 900, (c) => { if (c.alive && c.sp === sp) near.push(c); });
    const c = near[0];
    if (!c) return null;
    const yaw = 0;
    flight.place({ x: c.x, z: c.z + 14, y: c.y + c.S.height + 2.2, yaw, pitch: 0, speed });
    return c;
  };
  const strike = (hand) => {
    const swings0 = H.stats.swings;
    if (hand === 'key') key('keydown', 'KeyG');
    if (hand === 'mouse') mouse('mousedown', 1);
    if (hand === 'pad') { usePad(true); padSet(2, true); }
    step(1);
    const swung = H.stats.swings > swings0;
    key('keyup', 'KeyG'); mouse('mouseup', 1); padSet(2, false);
    return swung;
  };

  // ---- G2: one clean hit, measured.
  let g2 = null;
  for (let i = 0; i < 8 && !g2; i++) {
    const prey = lineUp(i % 2 ? 'flamingo' : 'hare');
    if (!prey) continue;
    H.stats.hits = 0; H.stats.lift = 0;
    const before = flight.state.speed, s0 = sounds.length, t0 = tick, p0 = d.effects.parts.filter(Boolean).length;
    key('keydown', 'KeyG');
    step(1);
    const seen = d.effects.parts.filter(Boolean).length > p0 || sounds.length > s0;
    let hitTick = null;
    for (let k = 0; k < 40 && hitTick === null; k++) { if (H.stats.hits) hitTick = tick; else step(1); }
    key('keyup', 'KeyG');
    if (hitTick === null) { step(60); continue; }
    const sound = sounds.slice(s0).some(([t, n]) => n === 'kill' && Math.abs(t - hitTick) <= 1);
    // The kick at its peak, not after it has died away.
    let shake = 0, kick = 0;
    const peak = () => { shake = Math.max(shake, d.juice.shake); kick = Math.max(kick, Math.abs(d.juice.kick)); };
    // Hitstop: ticks after the hit in which nothing moved.
    let still = 0;
    const at = flight.state.pos.join();
    while (flight.state.pos.join() === at && still < 60) { step(1); still++; peak(); }
    let low = flight.state.speed;
    for (let k = 0; k < 40; k++) { f.step(3); tick += 3; low = Math.min(low, flight.state.speed); peak(); }
    g2 = { prey: prey.sp, responseTicks: seen ? 1 : null, hitstopMs: Math.round((still / 120) * 1000), soundSameTick: sound, speed: [Math.round(before), Math.round(low)], liftMetres: Number(H.stats.lift.toFixed(2)), flash: H.stats.flash, shake: Number(shake.toFixed(3)), kick: Number(kick.toFixed(4)) };
  }
  // The control: the same key with nothing in reach.
  flight.place({ x: 3500, z: 1500, y: 600, yaw: 0, pitch: 0, speed: 60 });
  step(200);
  H.stats.hits = 0;
  const c0 = sounds.length;
  strike('key');
  step(40);
  const control = { hits: H.stats.hits, hitSound: sounds.slice(c0).some(([, n]) => n === 'kill'), swung: true };

  // ---- G3: each verb from each hand.
  const air = () => { w.beast = null; d.traveller.reset(); flight.place({ x: 3500, z: 1500, y: 500, yaw: 0, pitch: 0, speed: 60 }); step(150); };
  // Box A stands as a person; box B has only the horse on the ground, and no skins to change.
  const foot = () => { f.walk({ x: 3560, z: 1450 }); if (box === 'a') { w.become('person'); Object.assign(H.rules, { plain: 'person', wearing: null, shift: null, raw: null, torn: 0 }); } step(30); };
  const verbs = {};
  for (const hand of ['key', 'mouse', 'pad']) {
    usePad(hand === 'pad');
    const v = {};
    air();
    v.strike = strike(hand);
    // eat: a body at the feet
    foot();
    const me = w.body();
    const body = life.spawn('hare', me.x + 1, me.z);
    life.die(body, 'kill', { ev: life.emit('kill', [body, body], {}) });
    let log0 = H.log.length;
    if (hand === 'key') key('keydown', 'KeyG');
    if (hand === 'mouse') mouse('mousedown', 0);
    if (hand === 'pad') padSet(2, true);
    step(60);
    v.eat = H.log.slice(log0).some((e) => e.type === 'meal');
    key('keyup', 'KeyG'); mouse('mouseup', 0); padSet(2, false);
    life.remove(body);
    // look back: the key, the pad, and the right button held (on foot, a few ticks)
    const lookBack = () => {
      foot();
      if (hand === 'key') key('keydown', 'KeyY');
      if (hand === 'mouse') mouse('mousedown', 2);
      if (hand === 'pad') padSet(13, true);
      step(30);
      const back = !!H.info().back;
      key('keyup', 'KeyY'); mouse('mouseup', 2); padSet(13, false);
      step(2);
      return back;
    };
    if (box !== 'a') {
      v.lookBack = lookBack();
      verbs[hand] = v;
      continue;
    }
    // wear: a skin already yours
    H.rules.skins?.clear(); H.rules.raw = null;
    foot();
    H.rules.skins?.set('deer', 'set');
    log0 = H.log.length;
    if (hand === 'key') key('keydown', 'KeyZ');
    if (hand === 'mouse') dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    if (hand === 'pad') padSet(15, true);
    step(2); key('keyup', 'KeyZ'); padSet(15, false);
    // From the person the next shape is the horse, then the deer.
    step(120);
    if (hand === 'key') { key('keydown', 'KeyZ'); step(2); key('keyup', 'KeyZ'); }
    if (hand === 'mouse') { dispatchEvent(new WheelEvent('wheel', { deltaY: 100 })); step(2); }
    if (hand === 'pad') { padSet(15, true); step(2); padSet(15, false); }
    step(150);
    v.wear = H.log.slice(log0).some((e) => e.type === 'wear');
    // throw it off: F, B, or the right button twice
    log0 = H.log.length;
    if (hand === 'key') key('keydown', 'KeyF');
    if (hand === 'mouse') { mouse('mousedown', 2); step(5); mouse('mouseup', 2); step(5); mouse('mousedown', 2); step(2); mouse('mouseup', 2); }
    if (hand === 'pad') padSet(1, true);
    step(3); key('keyup', 'KeyF'); padSet(1, false);
    step(20);
    v.throwOff = H.log.slice(log0).some((e) => e.type === 'lost' && e.why === 'thrown');
    // go plain: from the horse, to the person
    foot();
    w.hooves();
    const was = H.info().body;
    if (hand === 'key') key('keydown', 'KeyX');
    if (hand === 'mouse') mouse('mousedown', 3);
    if (hand === 'pad') padSet(14, true);
    step(2); key('keyup', 'KeyX'); mouse('mouseup', 3); padSet(14, false);
    step(5);
    v.plain = was === 'horse' && H.info().body === 'person';
    v.lookBack = lookBack();
    verbs[hand] = v;
  }
  // Every body must move under real keys: walk, run and hop, three seconds each.
  usePad(false);
  const moved = {};
  for (const kind of box === 'a' ? ['person', 'hare', 'deer', 'wolf', 'bear', 'aurochs', 'horse'] : ['horse']) {
    f.walk({ x: 3560, z: 1450, heading: 0 });
    if (kind !== 'horse') w.become(kind);
    step(30);
    const from = w.body();
    const x0 = from.x, z0 = from.z;
    key('keydown', 'ArrowUp'); step(180);
    key('keydown', 'ShiftLeft'); step(120);
    key('keydown', 'Space'); step(60);
    key('keyup', 'Space'); key('keyup', 'ShiftLeft'); key('keyup', 'ArrowUp');
    const to = w.body();
    moved[kind] = Number(Math.hypot(to.x - x0, to.z - z0).toFixed(1));
    step(60);
  }

  // The two that only the hunt has must be able to take you, and not break the game doing it.
  const taken = {};
  {
    f.walk({ x: 3560, z: 1450, heading: 0 });
    if (box === 'a') { w.become('wolf'); H.rules.wearing = 'wolf'; H.rules.plain = 'person'; }
    step(30);
    const me = w.body();
    if (box === 'a') {
      key('keydown', 'ArrowUp'); for (let i = 0; i < 20; i++) { key('keydown', 'ArrowLeft'); step(30); key('keyup', 'ArrowLeft'); step(210); } key('keyup', 'ArrowUp');
      H.rules.follow = { lag: 25, at: null, skin: 'wolf', told: 0 };
    } else H.rules.gleaner = { x: me.x + 60, z: me.z, body: { x: me.x, z: me.z, meat: 3 }, t: 0 };
    const n = H.log.length;
    for (let i = 0; i < 600 && !taken[box === 'a' ? 'follower' : 'gleaner']; i++) {
      step(30);
      for (const e of H.log.slice(n)) if (e.type === 'caught' || e.type === 'torn') taken[e.by] = true;
    }
  }

  // The control: a key, a mouse button and a pad button nothing is bound to, from the horse (where a stray plain would show).
  usePad(true);
  foot();
  w.hooves();
  const log0 = H.log.length, body0 = H.info().body;
  key('keydown', 'KeyU'); mouse('mousedown', 4); padSet(12, true);
  step(60);
  key('keyup', 'KeyU'); mouse('mouseup', 4); padSet(12, false);
  let unbound = H.log.slice(log0).filter((e) => ['swing', 'meal', 'wear', 'lost'].includes(e.type)).length + (H.info().back ? 1 : 0) + (H.info().body !== body0 ? 1 : 0);
  // The right button's gestures, too short (83 ms) or too slow (483 ms between presses) on foot, and either of them in the
  // air, where the button is the dive: a look back or a change of shape would be a thing done.
  const right = (hold, gap) => { mouse('mousedown', 2); step(hold); const back = !!H.info().back; mouse('mouseup', 2); if (gap) { step(gap); mouse('mousedown', 2); step(2); mouse('mouseup', 2); } step(150); return back; };
  foot(); w.hooves();
  if (right(10) || right(3, 55) || d.traveller.form !== 'human') unbound++;
  air();
  if (right(30) || right(3, 2) || d.traveller.form !== 'bird' || d.traveller.swoop) unbound++;
  return { g2, control, verbs, unbound, moved, taken };
}

try {
  const a = await PAGE(false), c = await PAGE(true);
  console.log('G2 strike      ', JSON.stringify(a.g2));
  console.log('G2 control     ', JSON.stringify(a.control), '(a hit sound or a hit here would be a fail)');
  const g = a.g2;
  const ok = g && g.responseTicks <= 4 && g.hitstopMs >= 50 && g.hitstopMs <= 120 && g.soundSameTick && g.speed[1] <= g.speed[0] * 0.75 && g.liftMetres > 0.3;
  console.log('G2', ok && !a.control.hits && !a.control.hitSound ? 'pass' : 'FAIL');
  for (const [hand, v] of Object.entries(a.verbs)) console.log(`G3 ${hand.padEnd(6)}`, ['strike', 'eat', 'wear', 'plain', 'throwOff', 'lookBack'].filter((k) => k in v).map((k) => `${k}:${v[k] ? 'yes' : 'NO'}`).join('  '));
  console.log('G3 control     an unbound key, button and mouse button, and a hold or a double click that is too short, too slow or in flight, did', a.unbound, 'things');
  console.log('G3 move       ', Object.entries(a.moved).map(([k, m]) => `${k}:${m} m`).join('  '), Object.values(a.moved).every((m) => m > 5) ? 'all move' : 'SOME DO NOT');
  console.log('taken by       ', Object.keys(a.taken).join(' ') || 'NOTHING');
  console.log('G4 calm        ', JSON.stringify(c.g2));
  const calm = c.g2;
  console.log('G4', calm && calm.shake === 0 && calm.kick === 0 && a.g2?.shake > 0.05 && calm.flash <= 0.1 && calm.soundSameTick && calm.hitstopMs >= 50 && calm.speed[1] <= calm.speed[0] * 0.75 ? 'pass' : 'FAIL', `(control, calm off: shake ${a.g2?.shake}, kick ${a.g2?.kick})`);
} finally { await server.close(); }
