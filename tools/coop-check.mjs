// Two travellers in one world. Starts the meeting place (server/) and two games on this machine,
// joins them by an invitation, and checks what each sees of the other. The games run live, as
// they are played, so the numbers move a little from run to run. Each claim has a control that
// must fail. Needs `npm install` in server/ once.
//   node tools/coop-check.mjs [--seed 42] [--shots <folder for pictures>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { startRooms } from './rooms.mjs';
import { withPage } from './browser.mjs';
import { worldOf } from '../src/net/config.js';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const SEED = Number(arg('--seed') ?? 42);
const SHOTS = arg('--shots');
const SIZE = { width: 800, height: 450 };
const STAND = 704;              // metres along the first one's flight: where the two set down
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
const claim = (name, passed, control, detail) => {
  const ok = !!passed && !control;
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}${control ? '  (the control also passed, so this check is broken)' : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const shared = (a, b) => a.filter((k) => b.includes(k));
const HEAD = 'const F = window.__fernweh, D = F.debug, C = D.coop, L = D.living.life;';
const run = (page, body) => page.evaluate(`(async () => { ${HEAD} ${body} })()`);
const until = (page, test, what, ms = 20000) => page.waitFor(`(() => { ${HEAD} return ${test}; })()`, what, ms);
const READY = 'window.__fernweh && window.__fernweh.ready';
const body = (page) => run(page, 'const b = D.traveller.body(); return [b.x, b.y, b.z];');
const save = (name, url) => { if (SHOTS && url) writeFileSync(join(SHOTS, name), Buffer.from(url.split(',')[1], 'base64')); };

// How far X's latest telling of Y is from where Y is. The two are asked a moment apart, so this
// is the middle of several looks.
async function told(X, Y) {
  const errors = [];
  for (let i = 0; i < 7; i++) {
    const [truth, heard] = await Promise.all([body(Y), run(X, 'return C.info().friends[0]?.pos || null;')]);
    if (heard) errors.push(dist(truth, heard));
    await sleep(110);
  }
  return errors.length ? median(errors) : Infinity;
}

// The invited one's picture of the first: both games are held still, the invited one is put
// where `arrange` says (given where the first is), and the picture is made with the companion's
// body drawn, then twice without it. Counts, in the part of the picture where the companion
// stands, the pixels their body changes, and those that change between the two pictures without.
async function picture(A, B, arrange) {
  const at = await run(A, 'F.pause(true); const b = D.traveller.body(); return { x: b.x, y: b.y, z: b.z, yaw: b.heading };');
  await sleep(250);
  const SHOT = `
    let c = null;
    const shot = async (bodies) => {
      const view = C.view;
      if (!bodies) C.view = (p, o) => { view(p, o); p.friend = p.friendMount = null; p.creatures = p.creatures.filter((c) => c.id < 0x7f000000); };
      const url = F.capture(16);
      C.view = view;
      const img = new Image();
      img.src = url;
      await img.decode();
      c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { url, data: g.getImageData(0, 0, c.width, c.height).data };
    };`;
  // The first is held still only for the one picture it is in, so it is never away for long.
  const url = await run(B, `
    ${arrange(at)}
    F.pause(true);
    ${SHOT}
    const first = await shot(true);
    window.__first = first.data;
    window.__where = C.info().friends[0].pos;
    return first.url;`);
  await run(A, 'F.pause(false); return true;');
  const shot = await run(B, `
    ${SHOT}
    const a = window.__first, b = (await shot(false)).data, again = (await shot(false)).data;
    // Where on the picture the companion is: three metres around them.
    // Quality scales the intermediate buffers. capture() returns the full
    // drawing buffer, so project into the decoded image's coordinate system.
    const eye = D.camera.sample(1), at = window.__where, W = c.width, H = c.height;
    const v = at.map((n, i) => n - eye.pos[i]), dot = (u) => v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
    const deep = dot(eye.forward), tan = Math.tan(eye.fov / 2);
    const cx = W / 2 * (1 + dot(eye.right) / (deep * tan * W / H)), cy = H / 2 * (1 - dot(eye.up) / (deep * tan));
    const r = Math.max(14, 3 * H / 2 / (deep * tan));
    const differ = (p, q) => {
      let n = 0;
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(W, cx + r); x++) {
        const i = (y * W + x) * 4;
        if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 36) n++;
      }
      return n;
    };
    F.pause(false);
    const gl = D.renderer.gl;
    return { body: differ(a, b), noise: differ(b, again), ahead: deep,
      sized: W === gl.drawingBufferWidth && H === gl.drawingBufferHeight && a.length === b.length };`);
  return { ...shot, url };
}

// Ground to stand on, or water to swim in, near where this traveller is. With `along`, near the
// point that many metres along the straight line it has flown from where the world wakes: how
// far it has got by now depends on how quick the machine is, and twenty metres on can be a steep
// bank where the one who rides up to look sees sky and sea and no horse.
const place = (page, wet, along = 0) => run(page, `
  const o = D.wonders.departure, b = D.traveller.body(), far = Math.hypot(b.x - o.x, b.z - o.z) || 1, k = ${along} ? ${along} / far : 1;
  const me = { x: o.x + (b.x - o.x) * k, z: o.z + (b.z - o.z) * k }, H = D.living.habitat, ok = (x, z) => H.covers(x, z) && (${wet ? 'H.height(x, z) < -14' : 'H.height(x, z) > 5 && H.height(x, z) < 400'});
  for (let r = 60; r < 2400; r += 60) for (let a = 0; a < 6.28; a += 0.3) {
    const x = me.x + Math.cos(a) * r, z = me.z + Math.sin(a) * r;
    if (!(ok(x, z) && ok(x + 30, z) && ok(x - 30, z) && ok(x, z + 30) && ok(x, z - 30))) continue;
    // The second rider looks north from eight metres south. A ridge in this
    // gap can hide the whole first horse even with all five samples on land.
    if (${!wet} && [2, 4, 6, 8, 10, 12].some(d => Math.abs(H.height(x, z + d) - H.height(x, z)) > 1.3)) continue;
    return { x, z };
  }
  return null;`);
const DIVE = (x, z, more = '') => `
  D.land.update(${x}, ${z}, D.clock.state().key, { all: true, immediate: true });
  D.traveller.dive({ x: ${x}, y: -4, z: ${z}, yaw: 0, pitch: 0, speed: 3, quiet: true });
  D.living.relocate(${x}, ${z});
  D.camera.snap();
  ${more}
  D.renderer.resetHistory();`;
// The cells of land this traveller's game wants awake (src/life/world.js).
const WANTED = `(() => { const me = D.traveller.body(), want = []; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const i = Math.floor(me.x / 640) + di, j = Math.floor(me.z / 640) + dj; if (Math.hypot((i + 0.5) * 640 - me.x, (j + 0.5) * 640 - me.z) < 1150) want.push(i + ',' + j); } return want; })()`;
const lands = (page) => run(page, `const i = C.info(); return { claims: i.claims, theirs: i.friends[0]?.claims || [], want: ${WANTED}, told: i.friends[0]?.animals ?? 0, own: L.creatures.filter((c) => !c.gone).length, homes: [...new Set(L.creatures.filter((c) => !c.gone && c.group.home).map((c) => c.group.home))], humble: i.humble };`);

const rooms = await startRooms();
const site = await startServer({ quiet: true });
const errors = [];
let fetched = 0;
try {
  // ---- the relay keeps only a whole world. Asked from here, as a hand-made client would: the
  // game itself never tells of half a one.
  {
    const name = Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz234567'[Math.floor(Math.random() * 32)]).join('');
    const seat = () => new Promise((resolve, reject) => {
      const ws = new WebSocket(`${rooms.url}/room/${name}`), heard = [];
      ws.onmessage = (m) => {
        if (typeof m.data === 'string') heard.push(JSON.parse(m.data));
        if (heard.length === 1) resolve({ ws, heard });
      };
      ws.onerror = () => reject(new Error('the relay did not answer'));
    });
    const tell = (to, meta) => to.ws.send(JSON.stringify({ t: 'meta', meta }));
    const one = await seat();
    tell(one, { seed: SEED, hours: 9 });
    tell(one, { seed: SEED, hours: 9, spawn: { x: 1, y: 'high', z: 3, yaw: 0 } });
    await sleep(400);
    const two = await seat();
    const whole = { seed: SEED, hours: 9.5, spawn: { x: 10, y: 62, z: -20, yaw: 1 }, more: 'and something else' };
    tell(one, whole);
    await sleep(400);
    const kept = two.heard.find((m) => m.t === 'meta')?.meta ?? null;
    one.ws.close();
    two.ws.close();
    claim('the relay keeps only a whole world, and the game wakes in no other', two.heard[0].meta === null && kept && JSON.stringify(kept) === JSON.stringify(worldOf(whole)) && !('more' in kept) && worldOf({ seed: SEED, hours: 9 }) === null && worldOf(null) === null,
      one.heard[0].meta !== null,
      `told of a world with no place to wake and one whose height is a word, the room still had ${JSON.stringify(two.heard[0].meta)}; told of a whole one it keeps ${JSON.stringify(kept)}`);
  }

  await withPage(SIZE, async (A) => {
    // The host is already in free flight. The Crossing checks the locked
    // invitation before a new Keeper earns wings.
    await A.send('Page.navigate', { url: `${site.url}index.html?roam=1&seed=${SEED}&server=${encodeURIComponent(rooms.url)}&quality=0.6` });
    await A.waitFor(READY, 'the first traveller to boot');
    await run(A, 'F.setTime(9); F.begin(); return true;');
    // Before there is a room: how many bodies this game can draw, and a count of the ways it opens out of the page.
    const bodies = await run(A, 'window.__ways = 0; const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__ways++; } }; return D.renderer.solids.length;');
    // The L key, as it is pressed, and pressed again before the room has answered: a room is
    // opened, one room, its name goes into the address, and the game says so.
    await run(A, "for (let i = 0; i < 2; i++) { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyL' })); } return true;");
    await until(A, "new URLSearchParams(location.search).get('room') && /nvitation/.test(document.querySelector('#toast').textContent)", 'the L key to open a room');
    const said = await run(A, "return document.querySelector('#toast').textContent;");
    const made = await run(A, 'return F.invite();');
    if (!made.ok || !made.link.includes(await run(A, "return new URLSearchParams(location.search).get('room');"))) throw new Error(`no invitation: ${JSON.stringify(made)}`);
    const opened = await run(A, 'return { ways: window.__ways, bodies: D.renderer.solids.length };');
    fetched = opened.bodies - bodies;
    claim('L pressed twice before the room answers opens one room', opened.ways === 1, opened.ways < 1,
      `two presses, ${opened.ways} way${opened.ways === 1 ? '' : 's'} opened to the meeting place`);
    // Far enough from where a traveller starts that arriving beside them is plain.
    await until(A, 'Math.hypot(D.traveller.body().x - D.wonders.departure.x, D.traveller.body().z - D.wonders.departure.z) > 500', 'the first to fly on', 60000);

    await withPage(SIZE, async (B) => {
      await B.send('Page.navigate', { url: `${made.link}&quality=0.6` });
      await B.waitFor(READY, 'the invited traveller to boot');
      const world = (p) => run(p, `const i = C.info(); return { seed: F.info().seed, hours: D.clock.hours, spawn: i.world.spawn, room: i.room, order: i.order, seat: i.seat, mismatch: i.mismatch, keeper: i.keeper };`);
      const [wa, wb] = await Promise.all([world(A), world(B)]);
      const sameSpawn = dist([wa.spawn.x, wa.spawn.y, wa.spawn.z], [wb.spawn.x, wb.spawn.y, wb.spawn.z]) < 0.01;
      claim('an invitation opens the same world at the same hour', wa.room && wa.room === wb.room && wb.seed === wa.seed && sameSpawn && Math.abs(wa.hours - wb.hours) < 0.03 && !wa.mismatch && !wb.mismatch,
        Math.abs(wb.hours - 17.9) < 0.5,
        `L said “${said}”; world ${wb.seed}, the hours ${wa.hours.toFixed(3)} and ${wb.hours.toFixed(3)} (alone it would wake at 17.9)`);

      // ---- on the wing
      const early = await run(A, 'return { present: C.info().friends.some((f) => f.present), guests: L.guests.length };');
      await run(B, 'F.begin(); return true;');
      await until(A, 'C.info().friends[0]?.present && L.guests.length === 1', 'the first to see the invited one');
      await until(B, 'C.info().friends[0]?.present && L.guests.length === 1', 'the invited one to see the first');
      const [pa, pb, depart] = await Promise.all([body(A), body(B), run(B, 'return [D.wonders.departure.x, D.wonders.departure.z];')]);
      const [ab, ba] = [await told(B, A), await told(A, B)];
      const forms = await Promise.all([A, B].map((p) => run(p, 'return C.info().friends[0].form;')));
      const fromStart = Math.hypot(pb[0] - depart[0], pb[2] - depart[1]);
      const needle = await run(B, 'const b = D.traveller.body(), m = C.marks(b.x, b.z); return { marks: m.length, kind: m[0]?.kind, distance: m[0]?.distance };');
      claim('each sees the other on the wing, and the invited one arrives beside the first', ab < 45 && ba < 45 && forms.join() === 'bird,bird' && dist(pa, pb) < 260 && needle.marks === 1 && needle.kind === 'friend' && needle.distance < 400,
        early.present || early.guests > 0 || fromStart < 260,
        `each told of the other to within ${ab.toFixed(1)} m and ${ba.toFixed(1)} m at 43 m/s; ${dist(pa, pb).toFixed(0)} m apart on arrival, ${fromStart.toFixed(0)} m from where a lone traveller starts`);
      const flying = await picture(A, B, (at) => `F.teleport({ x: ${at.x - Math.sin(at.yaw) * 13}, y: ${at.y + 1}, z: ${at.z + Math.cos(at.yaw) * 13}, yaw: ${at.yaw}, pitch: 0, speed: 43 });`);
      save('companion-bird.png', flying.url);

      // ---- on hooves: the first sets down and stands; the other rides up to look
      const ground = await place(A, false, STAND);
      await run(A, `F.walk({ x: ${ground.x}, z: ${ground.z} }); return true;`);
      await until(B, "C.info().friends[0]?.form === 'human'", 'the invited one to see a horse');
      await sleep(400);
      const horseAt = await told(B, A);
      const horse = await picture(A, B, (at) => `F.walk({ x: ${at.x}, z: ${at.z + 8}, heading: 0 });`);
      save('companion-horse.png', horse.url);

      // ---- in the sea: both dive, a few lengths apart
      const sea = await place(A, true);
      await run(A, `${DIVE(sea.x, sea.z)} return true;`);
      await until(B, "C.info().friends[0]?.form === 'dolphin'", 'the invited one to see a dolphin');
      await sleep(900);
      const dolphinAt = await told(B, A);
      const dolphin = await picture(A, B, (at) => DIVE(at.x, at.z + 9, 'for (let i = 0; i < 80; i++) D.traveller.aim(1 / 30);'));
      save('companion-dolphin.png', dolphin.url);
      await until(A, "C.info().friends[0]?.form === 'dolphin'", 'the first to see a dolphin');
      const drawn = (p) => p.sized && p.ahead > 0 && p.body > 60 && p.body > p.noise * 3;
      claim('a companion is drawn as a bird, a horse and a dolphin', drawn(flying) && drawn(horse) && drawn(dolphin) && horseAt < 2 && dolphinAt < 12,
        [flying, horse, dolphin].some((p) => p.noise >= p.body),
        `pixels their body changes where they stand in the picture: bird ${flying.body}, horse ${horse.body}, dolphin ${dolphin.body} (between two pictures without it: ${flying.noise}, ${horse.noise}, ${dolphin.noise}); the standing horse told to ${horseAt.toFixed(2)} m, the dolphin to ${dolphinAt.toFixed(1)} m`);

      // ---- one sky
      // Each was held still a moment for the pictures: wait until they agree whose sky has run longest.
      for (let i = 0; ; i++) {
        const [a, b] = await Promise.all([A, B].map((p) => run(p, 'const i = C.info(); return { age: i.age, humble: i.humble, keeper: i.keeper };')));
        if (Math.abs(a.age - b.age) < 0.8 && !a.humble && !b.humble && a.keeper && !b.keeper) break;
        if (i > 80) throw new Error(`the two skies did not settle: ${JSON.stringify([a, b])}`);
        await sleep(200);
      }
      const calm = await run(B, `window.__bolts = []; window.__stars = []; window.__cries = [];
        const s = D.living.strike, sf = D.living.starfall, hr = D.living.hear;
        D.living.strike = (b) => { window.__bolts.push(b); return s(b); };
        D.living.starfall = (n) => { window.__stars.push(n); return sf(n); };
        D.living.hear = (v) => { window.__cries.push({ ...v, at: performance.now() }); return hr(v); };
        return { phase: D.living.weather.phase, follows: D.living.weather.follow };`);
      const brewed = await run(A, "const me = D.traveller.body(), x = Math.round(me.x) + 300, z = Math.round(me.z); const ok = D.living.weather.brew(1, 'check'); D.living.weather.strikeAt(x, z, 4242); return { ok, x, z, follows: D.living.weather.follow };");
      await until(B, "D.living.weather.phase === 'gathering' && window.__bolts.length > 0", 'the storm and its lightning to cross');
      const sky = (p) => run(p, 'return { hours: D.clock.hours, phase: D.living.weather.phase, whale: D.wonders.whale.pos, bolts: window.__bolts || [] };');
      const [sa, sb] = await Promise.all([sky(A), sky(B)]);
      const bolt = sb.bolts[0];
      const whaleApart = dist(sa.whale, sb.whale);
      claim('one sky: the hour, a storm, its lightning and the whale', brewed.ok && sb.phase === 'gathering' && bolt.seed === 4242 && bolt.x === brewed.x && bolt.z === brewed.z && Math.abs(sa.hours - sb.hours) < 0.01 && whaleApart < 40 && calm.follows && !brewed.follows,
        calm.phase === 'gathering',
        `the storm the first brewed is ${sb.phase} for the other (it was ${calm.phase}); the bolt fell at the same place; hours ${Math.abs(sa.hours - sb.hours).toFixed(4)} apart, the whale ${whaleApart.toFixed(1)} m apart`);

      // ---- the same animals: the first stands on land it holds, the other stands near
      await run(A, `F.walk({ x: ${ground.x}, z: ${ground.z} }); return true;`);
      await run(B, `F.walk({ x: ${ground.x + 45}, z: ${ground.z + 10} }); return true;`);
      await until(B, 'C.info().friends[0]?.animals > 0 && !C.info().humble', 'the invited one to be told of animals');
      await until(A, '!C.info().humble && C.info().claims.length > 4', 'the first to settle');
      await sleep(2500);
      const [la, lb] = await Promise.all([lands(A), lands(B)]);
      // The invited one takes wing and passes over a herd the first one keeps: the largest
      // gathering anywhere on the land it has awake, however far across it that has wandered.
      const herd = await run(A, `const me = D.traveller.body(), land = L.creatures.filter((c) => !c.gone && c.alive && !(c.hidden > L.time) && c.S.realm === 'land' && c.group.home);
        let best = null, most = 0;
        for (const c of land) {
          const d = Math.hypot(c.x - me.x, c.z - me.z);
          if (d < 120 || d > 1400) continue;
          let n = 0;
          for (const o of land) if ((o.x - c.x) ** 2 + (o.z - c.z) ** 2 < 150 * 150) n++;
          if (n > most) { most = n; best = c; }
        }
        return best && { x: best.x, y: best.y, z: best.z, n: most, sp: best.sp, from: Math.round(Math.hypot(best.x - me.x, best.z - me.z)) };`);
      const overHerd = `F.teleport({ x: ${herd.x}, y: ${herd.y + 80}, z: ${herd.z + 170}, yaw: 0, pitch: 0, speed: 24 }); return true;`;
      await run(B, overHerd);
      await until(B, 'C.info().friends[0]?.animals > 5', 'the invited one to be told of the herd');
      // However long the telling took, the look is taken from the same place: over the herd, not past it.
      await run(B, overHerd);
      await sleep(1600);
      const over = await body(B);
      const ids = await run(A, `const b = ${JSON.stringify(over)}, near = [], far = [];
        for (const c of L.creatures) {
          if (c.gone || !c.alive || c.hidden > L.time) continue;
          const d = Math.hypot(c.x - b[0], c.z - b[2]);
          if (d < 230 && near.length < 40) near.push(c.id);
          else if (d > 600 && (c.sp === 'hare' || c.sp === 'fish') && far.length < 40) far.push(c.id);
        }
        return { near, far };`);
      const [truth, seen, drawnAnimals] = await Promise.all([
        run(A, `return ${JSON.stringify(ids.near)}.map((id) => { const c = L.byId.get(id); return c && !c.gone ? [c.x, c.y, c.z, c.sp] : null; });`),
        run(B, `const known = (id) => { const a = C.animal(${wa.seat}, id); return a ? [a.x, a.y, a.z, a.sp, a.look === id && a.id >= 0x40000000] : null; }; return { near: ${JSON.stringify(ids.near)}.map(known), far: ${JSON.stringify(ids.far)}.map(known).filter(Boolean).length };`),
        run(B, 'return new Promise((resolve) => { const R = D.renderer, real = R.render; R.render = function (p) { R.render = real; resolve(p.creatures.filter((c) => c.id >= 0x40000000 && c.id < 0x7f000000).length); return real.call(R, p); }; });'),
      ]);
      const pairs = ids.near.map((_, i) => [truth[i], seen.near[i]]).filter(([t, s]) => t && s);
      const off = pairs.length ? pairs.map(([t, s]) => dist(t.slice(0, 3), s.slice(0, 3))) : [Infinity];
      const likeness = pairs.every(([t, s]) => t[3] === s[3] && s[4]);
      claim('the invited one is shown the first one’s animals, where they are', pairs.length >= ids.near.length * 0.8 && pairs.length >= 4 && median(off) < 4 && likeness && drawnAnimals > 0,
        !ids.far.length || seen.far >= ids.far.length * 0.8,
        `flying over a gathering of ${herd.n} about a ${herd.sp}, ${herd.from} m from the first, the invited one knows ${pairs.length} of the first one’s ${ids.near.length} animals within 230 m, the middle one ${median(off).toFixed(2)} m from where it is, and ${drawnAnimals} are in their picture; of ${ids.far.length} hares and fish far off, too small to see, they are told of ${seen.far}`);
      claim('land is kept by whoever woke it first, and no animal lives twice', shared(la.claims, lb.claims).length === 0 && shared(lb.homes, la.claims).length === 0 && la.claims.length > 0,
        shared(lb.want, la.claims).length === 0,
        `the first keeps ${la.claims.length} cells with ${la.own} animals; the invited one, standing 46 m away, wants ${lb.want.length} cells, ${shared(lb.want, la.claims).length} of them the first one’s, and keeps ${lb.claims.length} with ${lb.own} animals of its own`);

      // ---- herds flee a companion
      const prey = await run(A, `const me = D.traveller.body(); const c = ['deer', 'hare'].flatMap((sp) => L.creatures.filter((c) => c.sp === sp && c.alive && !c.gone && !(c.hidden > L.time) && c.state !== 'flee' && c.group.home && !c.group.alarm && Math.hypot(c.x - me.x, c.z - me.z) > 170 && Math.hypot(c.x - me.x, c.z - me.z) < 900))[0]; return c ? { id: c.id, sp: c.sp, x: c.x, z: c.z, state: c.state, from: Math.hypot(c.x - me.x, c.z - me.z) } : null;`);
      let fled = null, cry = { before: 0, after: [] };
      if (prey) {
        const alarms = (from) => `window.__cries.slice(${from}).filter((v) => v.type === 'alarm' && v.sp === '${prey.sp}' && Math.hypot(v.x - ${prey.x}, v.z - ${prey.z}) < 400)`;
        const mark = await run(B, `return { n: window.__cries.length, before: ${alarms(0)}.filter((v) => v.at > performance.now() - 12000).length };`);
        cry.before = mark.before;
        await run(B, `F.walk({ x: ${prey.x + 34}, z: ${prey.z}, heading: ${Math.atan2(-34, 0)} }); F.input.hold('up'); return true;`);
        await until(A, `(() => { const c = L.byId.get(${prey.id}); return !c || c.gone || c.state === 'flee' || c.group.alarm; })()`, 'the animal to notice the invited one', 15000).catch(() => {});
        fled = await run(A, `const c = L.byId.get(${prey.id}); return c ? { state: c.state, from: c.group.alarm?.from ?? null, guest: L.guests[0]?.id ?? null, sp: L.guests[0]?.sp } : null;`);
        await run(B, 'F.input.releaseAll(); return true;');
        cry.after = await run(B, `return ${alarms(mark.n)};`);
      }
      claim('the first one’s animals flee the invited one', prey && fled && fled.from === fled.guest && fled.guest < 0,
        !prey || prey.state === 'flee',
        prey ? `a ${prey.sp} ${prey.from.toFixed(0)} m from the first traveller was ${prey.state}; the invited one rode at it and its herd took alarm from them (it is now ${fled?.state})` : 'no deer or hare to try it on');

      // ---- what is heard and seen besides: that herd's alarm, and stars the first one's sky lets fall
      const dark = await run(B, 'return { stars: window.__stars.length, falling: D.living.director.meteors, cries: window.__cries.length };');
      await run(A, "D.living.director.meteors = 25; D.living.director.events.push(['meteor']); return true;");
      await until(B, 'window.__stars.length > 0', 'the falling stars to cross', 8000).catch(() => {});
      const stars = await Promise.all([run(A, 'return D.living.director.meteors;'), run(B, 'return { told: window.__stars, falling: D.living.director.meteors };')]);
      const heardAt = cry.after[0] ? Math.hypot(cry.after[0].x - prey.x, cry.after[0].z - prey.z) : Infinity;
      claim('the herd’s alarm and falling stars cross to the other game', cry.after.length > 0 && stars[1].told.length === 1 && Math.abs(stars[1].told[0] - 25) <= 1 && Math.abs(stars[0] - stars[1].falling) < 2 && stars[1].falling > 15,
        cry.before > 0 || dark.stars > 0 || dark.falling > 0,
        `the invited one heard the ${prey?.sp}s’ alarm from the first one’s game, ${heardAt.toFixed(0)} m from the one it rode at (${dark.cries} cries had crossed by then); the first one’s sky was made to drop stars for 25 s and the other was told ${JSON.stringify(stars[1].told)}, with ${stars[1].falling.toFixed(1)} s left to fall there and ${stars[0].toFixed(1)} s here (before: ${dark.falling})`);

      // ---- a world of two does not wait under a sheet
      const under = async (page, open, shut) => {
        await run(page, `${open} return true;`);
        const s0 = await run(page, 'return L.steps;');
        await sleep(1500);
        const s1 = await run(page, 'return L.steps;');
        const seen = await run(page === B ? A : B, 'const f = C.info().friends[0]; return !!(f && f.live && f.present);');
        await run(page, `${shut} return true;`);
        return { steps: s1 - s0, seen };
      };
      const journal = await under(B, "F.openSheet('journal');", 'F.openSheet(null);');
      const photo = await under(B, "F.setMode('photo');", "dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyP' }));");
      const backToFlying = await run(B, 'return F.info().mode;');

      // ---- one game goes quiet (a hidden tab holds it still), and comes back
      await run(B, `F.teleport({ x: ${ground.x + 3200}, y: 260, z: ${ground.z}, yaw: 1.57, pitch: 0, speed: 20 }); return true;`);
      await until(B, 'C.info().claims.length > 2', 'the invited one to wake land of its own', 30000);
      const apart = await Promise.all([lands(A), lands(B)]);
      const theirLand = apart[1].claims;
      await run(B, 'F.pause(true); return true;');
      await until(A, 'C.info().friends[0] && !C.info().friends[0].live && L.guests.length === 0 && C.info().friends[0].animals === 0', 'the first to notice the quiet');
      await run(A, `F.teleport({ x: ${ground.x + 3200}, y: 260, z: ${ground.z}, yaw: 1.57, pitch: 0, speed: 20 }); return true;`);
      await until(A, `${JSON.stringify(theirLand)}.some((k) => C.info().claims.includes(k))`, 'the first to wake the quiet one’s land', 30000);
      const taken = shared((await lands(A)).claims, theirLand).length;
      await run(B, 'F.pause(false); return true;');
      await until(B, 'C.info().friends[0]?.live && C.info().friends[0].claims.length > 0', 'the quiet one to hear the first again');
      await sleep(2500);
      const back = await Promise.all([lands(A), lands(B)]);
      claim('a game that goes quiet gives up its land, and takes none back on waking', taken > 0 && shared(back[0].claims, back[1].claims).length === 0 && shared(back[1].homes, back[0].claims).length === 0 && shared(apart[0].claims, apart[1].claims).length === 0,
        shared(apart[0].claims, theirLand).length > 0,
        `far apart the two kept ${apart[0].claims.length} and ${apart[1].claims.length} cells, none shared; while the invited one was held still the first woke ${taken} of its cells; afterwards the two share ${shared(back[0].claims, back[1].claims).length}`);

      // ---- what it costs: the two fly on together over land the first one keeps
      const rate = async (page) => { await run(page, 'C.resetSent(); return true;'); await sleep(5000); return run(page, 'return { ...C.info().sent, told: C.info().friends[0]?.animals ?? 0 };'); };
      const [ra, rb] = await Promise.all([rate(A), rate(B)]);
      claim('what the two send each other stays small', ra.perSecond < 24000 && rb.perSecond < 24000 && ra.frames > 50 && rb.frames > 50,
        ra.perSecond < 300,
        `over five seconds flying together: ${(ra.perSecond / 1000).toFixed(1)} kB/s from the one keeping the land (${Math.round(ra.frames / 5)} frames/s, ${rb.told} animals told of), ${(rb.perSecond / 1000).toFixed(1)} kB/s from the other`);

      // ---- the one who opened the room goes quiet too (they turn away to send the link), and
      // comes back to find the other has woken the land it held. It came first, so by that alone
      // the land would be its own again: it is having been away that makes it give way.
      await run(A, `F.walk({ x: ${ground.x}, z: ${ground.z} }); return true;`);
      await until(A, 'C.info().claims.length > 4 && !C.info().humble', 'the first to wake land to stand on', 30000);
      await run(B, `F.walk({ x: ${ground.x + 45}, z: ${ground.z + 10} }); return true;`);
      await sleep(2500);
      const [ha, hb] = await Promise.all([lands(A), lands(B)]);
      await run(A, 'F.pause(true); return true;');
      const since = Date.now();
      await until(B, `${JSON.stringify(ha.claims)}.filter((k) => C.info().claims.includes(k)).length > 2 && L.guests.length === 0`, 'the invited one to wake the quiet one’s land', 30000);
      await sleep(1500);
      const took = shared((await lands(B)).claims, ha.claims);
      const both = shared((await lands(A)).claims, took).length;
      const away = (Date.now() - since) / 1000;
      await run(A, 'F.pause(false); return true;');
      await until(A, 'C.info().humble', 'the first to know it has been away', 5000);
      const atOnce = shared((await lands(A)).claims, took).length;
      await until(A, '!C.info().humble && C.info().friends[0]?.live', 'the first to be itself again', 20000);
      let skies = [];
      for (let i = 0; i < 60; i++) {
        skies = await Promise.all([A, B].map((p) => run(p, 'const i = C.info(); return { age: i.age, keeper: i.keeper, humble: i.humble, hours: D.clock.hours, phase: D.living.weather.phase };')));
        if (Math.abs(skies[0].age - skies[1].age) < 0.8 && skies[0].keeper && !skies[1].keeper) break;
        await sleep(200);
      }
      await sleep(2500);
      const [qa, qb] = await Promise.all([lands(A), lands(B)]);
      claim('the one who opened the room can go quiet too: what the other woke stays theirs, under one sky',
        wa.order < wb.order && took.length > 0 && took.every((k) => qb.claims.includes(k)) && shared(qa.claims, qb.claims).length === 0 && shared(qa.homes, qb.claims).length === 0
          && both === took.length && atOnce === 0 && away > 3 && Math.abs(skies[0].age - skies[1].age) < 1 && Math.abs(skies[0].hours - skies[1].hours) < 0.01 && skies[0].phase === skies[1].phase && skies[0].keeper && !skies[1].keeper,
        shared(hb.claims, ha.claims).length > 0 || shared(hb.homes, ha.claims).length > 0,
        `the first, who came to the room before the other (${wa.order} and ${wb.order}), kept ${ha.claims.length} cells and was held still for ${away.toFixed(1)} s; the invited one, standing beside, woke ${took.length} of them (the sleeper still held ${both}) and keeps ${shared(qb.claims, took).length} afterwards; the first, back, let go of all but ${atOnce} at once and now keeps ${qa.claims.length} cells (${shared(qa.claims, took).length} of those) with ${qa.own} animals; the two skies have run ${Math.abs(skies[0].age - skies[1].age).toFixed(1)} s apart, the hours are ${Math.abs(skies[0].hours - skies[1].hours).toFixed(4)} apart, and the first keeps the sky again`);

      // ---- the one keeping the sky draws slowly (a phone beside a desk): about ten pictures a
      // second, at which the game takes only two thirds of a second's steps in a second. Its sky
      // must stay its own to keep: a storm it brews stands, and reaches the quicker one.
      const SKY = 'D.living.weather';
      const cleared = () => until(B, `${SKY}.phase === 'clear'`, 'both skies to clear', 8000).then(() => true, () => false);
      await run(A, `${SKY}.clear(); return true;`);
      await cleared();
      const slow0 = await run(A, `
        window.__adopts = 0;
        const adopt = window.__adopt = ${SKY}.adopt;
        ${SKY}.adopt = (s) => { window.__adopts++; return adopt(s); };
        const raf = window.__raf = window.requestAnimationFrame;
        window.requestAnimationFrame = (f) => setTimeout(() => raf(f), 90);
        return { steps: L.steps, at: performance.now() };`);
      await sleep(5000);
      const brewedSlow = await run(A, `return ${SKY}.brew(0.9, 'director');`);
      await sleep(6000);
      const [slowA, slowB] = await Promise.all([A, B].map((p) => run(p, `const w = ${SKY}, i = C.info(); return { phase: w.phase, target: w.target, age: i.age, keeper: i.keeper, steps: L.steps, at: performance.now(), adopts: window.__adopts ?? null };`)));
      await run(A, `window.requestAnimationFrame = window.__raf; ${SKY}.adopt = window.__adopt; ${SKY}.clear(); return true;`);
      await cleared();
      const pace = (slowA.steps - slow0.steps) / ((slowA.at - slow0.at) / 1000) / 15;
      claim('the one keeping the sky keeps it however slowly it draws', brewedSlow && slowA.keeper && !slowB.keeper && slowA.adopts === 0 && slowA.phase === 'gathering' && slowB.phase === 'gathering' && Math.abs(slowA.target - slowB.target) < 0.01 && Math.abs(slowA.age - slowB.age) < 1,
        pace > 0.85,
        `over eleven seconds the first took ${pace.toFixed(2)} of a second's steps each second and was made to take the sky back ${slowA.adopts} times; the storm it brewed is ${slowA.phase} there and ${slowB.phase} for the other; the two skies have run ${Math.abs(slowA.age - slowB.age).toFixed(1)} s apart`);

      // ---- a room holds two: a third who follows the link wakes in a world of their own, and is told why
      const third = await withPage(SIZE, async (T) => {
        await T.send('Page.navigate', { url: `${made.link}&quality=0.6` });
        await T.waitFor(READY, 'a third traveller to boot');
        const out = await run(T, 'return { note: C.note, active: C.active, friends: C.info().friends.length };');
        errors.push(...T.logs.filter((l) => /^(exception|error)/.test(l)).map((l) => `third: ${l}`));
        return out;
      });
      const still = await Promise.all([A, B].map((p) => run(p, 'const f = C.info().friends; return f.length === 1 && f[0].live;')));
      claim('a third traveller is turned away and told why', /two travellers/.test(third.note || '') && !third.active && still.every(Boolean),
        third.friends > 0,
        `the third was told “${third.note}” and flies alone; the two are still together`);

      // ---- the Back button: the invited one's page is put away whole and brought back as it was.
      // The events are made here, as a browser sends them; no page is really put away.
      await run(B, "window.__said = []; const toast = D.ui.toast; D.ui.toast = (t) => { window.__said.push(String(t?.text ?? t)); return toast(t); }; dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); return true;");
      const parted = await until(A, 'C.info().friends.length === 0 && L.guests.length === 0', 'the first to see the page put away', 8000).then(() => true, () => false);
      const shut = await run(B, 'return { open: C.info().open };');
      await run(B, "dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); return true;");
      const met = await Promise.all([
        until(A, 'C.info().friends.length === 1 && C.info().friends[0].present && L.guests.length === 1', 'the first to see the invited one back', 12000),
        until(B, 'C.info().open && C.info().friends.length === 1 && C.info().friends[0].present && L.guests.length === 1', 'the invited one to be back in the room', 12000),
      ]).then(() => true, () => false);
      await sleep(1500);
      const again = await run(B, 'const made = await F.invite(); const i = C.info(); return { ok: made.ok, link: made.link || "", open: i.open, room: i.room, said: window.__said };');
      const seats = await run(A, 'return C.info().friends.filter((f) => f.live).length;');
      claim('a page put away and brought back by the Back button takes its seat again', parted && !shut.open && met && seats === 1 && again.ok && again.open && again.room === wb.room && again.link.includes(wb.room) && !again.said.some((t) => /closed/.test(t)),
        shut.open,
        `put away, the first saw it go${parted ? '' : ' (it did not)'}; brought back, ${met ? 'the two see each other again' : 'they do not see each other'}, the first counts ${seats} companion, and L there says “${again.said.at(-1)}”`);

      errors.push(...B.logs.filter((l) => /^(exception|error)/.test(l)).map((l) => `invited: ${l}`));
      return { journal, photo, backToFlying };
    }).then(async ({ journal, photo, backToFlying }) => {
      // ---- the invited one has gone (their page is shut)
      await until(A, 'C.info().friends.length === 0 && L.guests.length === 0', 'the first to see the other leave');
      await run(A, "F.openSheet('journal'); return true;");
      const s0 = await run(A, 'return L.steps;');
      await sleep(1200);
      const alone = (await run(A, 'return L.steps;')) - s0;
      await run(A, 'F.openSheet(null); return true;');
      claim('with a companion the world goes on under the journal and the camera', journal.steps > 8 && journal.seen && photo.steps > 8 && photo.seen && backToFlying === 'fly',
        alone > 0,
        `the living world stepped ${journal.steps} times in 1.5 s under the invited one’s journal and ${photo.steps} under their camera, and the first still saw them; alone again, the first one’s journal held it at ${alone}`);
    });
    errors.push(...A.logs.filter((l) => /^(exception|error)/.test(l)).map((l) => `first: ${l}`));
  });
  // ---- no way to a companion (the meeting place cannot be reached): L says so, and nothing of
  // a companion's is fetched to draw them with.
  const lone = await withPage(SIZE, async (U) => {
    await U.send('Page.navigate', { url: `${site.url}index.html?roam=1&seed=${SEED}&server=${encodeURIComponent('ws://127.0.0.1:1')}&quality=0.6` });
    await U.waitFor(READY, 'a traveller with no meeting place to boot');
    return run(U, 'F.begin(); const before = D.renderer.solids.length; const made = await F.invite(); await new Promise((r) => setTimeout(r, 1200)); return { before, after: D.renderer.solids.length, ok: made.ok, active: C.active, said: document.querySelector("#toast").textContent };');
  });
  claim('with no way to a companion, nothing of theirs is fetched', !lone.ok && !lone.active && lone.after === lone.before,
    fetched < 1,
    `L said “${lone.said}” and the game can draw ${lone.after - lone.before} more bodies than before; where the room opened it could draw ${fetched} more`);

  claim('two games run together without page errors', errors.length === 0, false, errors.slice(0, 4).join(' | ') || 'none');
} finally {
  await site.close();
  await rooms.close();
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
if (results.some((ok) => !ok)) process.exitCode = 1;
