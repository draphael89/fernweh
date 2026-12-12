// Judges hands on glass (docs/mobile.md, src/ui/touch.js) on a page shaped like a phone, with real
// touches sent through the browser: fingers are found and a desk is left alone; the stick steers as
// the keys do, asks nothing in its middle and follows a thumb past its rim; each thing held does
// what its key did, on the wing and on hooves; three fingers each keep their own; a touch taken
// away by the system lets everything go; nothing held is small, off the glass, under the notch or
// on another; the lines that named keys name what is under the thumb; and a finger reaches the
// very next frame. Controls: the same page on a desk, the same flight with no thumb, the same
// landing by key.
//   node tools/touch.mjs [--root DIR] [--only found,stick,held,foot,fingers,lift,layout,words,photo,lag]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = arg('--root', undefined);
const only = new Set(arg('--only', 'found,stick,held,foot,fingers,lift,layout,words,photo,lag').split(','));

const PHONE = { width: 852, height: 393, scale: 2, mobile: true };
const DESK = { width: 1280, height: 720 };
const SAFE = { left: 59, top: 0, right: 59, bottom: 21 };      // a phone on its side, notch and home bar
const UPRIGHT = { width: 393, height: 852, safe: { left: 0, top: 59, right: 0, bottom: 34 } };
const MEADOW = '{ x: -2250, y: 52, z: 2340, yaw: -1.9, pitch: 0, speed: 30 }';
const HIGH = '{ x: -2250, y: 420, z: 2340, yaw: -1.9, pitch: 0, speed: 43 }';

const LIB = `(() => {
  const F = __fernweh, D = F.debug, $ = (s) => [...document.querySelectorAll(s)];
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; };
  window.judge = {
    pads: () => $('#touch .pad').map((b) => ({ word: b.textContent, ...box(b), down: b.classList.contains('down'), on: b.classList.contains('on') })),
    more: () => box(document.getElementById('more')),
    stick: () => box(document.querySelector('#touch .stick')),
    shown: () => document.getElementById('ui').classList.contains('touch') && getComputedStyle(document.getElementById('touch')).display !== 'none',
    state() {
      const s = D.flight.state, t = D.traveller, b = t.body(), line = document.getElementById('prompt');
      return {
        form: t.form, yaw: s.yaw, pitch: s.pitch, roll: s.roll, speed: b.speed, y: b.pos[1], look: [t.look.yaw, t.look.pitch],
        thumb: D.input.thumb, flap: D.input.holding('flap'), dive: D.input.holding('dive'), crouch: D.input.holding('crouch'),
        line: line.classList.contains('show') ? line.textContent : '', touch: document.getElementById('ui').classList.contains('touch'), locked: !!document.pointerLockElement,
      };
    },
    // How far the eye stands from the body, and round to which side.
    eye() { const c = D.camera.pos, p = D.traveller.body().pos; return { far: Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]), round: Math.atan2(c[0] - p[0], c[2] - p[2]) }; },
    // Steps until the shape is the one asked for, or the seconds run out. Says how long it took.
    until(form, seconds) { for (let i = 0; i < seconds * 4; i++) { if (D.traveller.form === form) return i / 4; F.step(30); } return D.traveller.form === form ? seconds : -1; },
  };
})()`;

// Fingers, sent as the browser's own touches. Each has a number. All that are down go with a touch
// or a move; a lift names only the finger lifted.
function hands(send) {
  const down = new Map();
  const point = (id, [x, y]) => ({ id, x, y, radiusX: 11, radiusY: 11, force: 1 });
  const fire = (type) => send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, at]) => point(id, at)) });
  return {
    async put(id, x, y) { down.set(id, [x, y]); await fire('touchStart'); },
    async move(id, x, y, steps = 4) {
      const [x0, y0] = down.get(id);
      for (let i = 1; i <= steps; i++) { down.set(id, [x0 + ((x - x0) * i) / steps, y0 + ((y - y0) * i) / steps]); await fire('touchMove'); }
    },
    async lift(id) {
      const at = down.get(id);
      down.delete(id);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [point(id, at)] });
    },
    async tap(id, x, y) { await this.put(id, x, y); await this.lift(id); },
    async cancel() { down.clear(); await send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); },
  };
}

let failed = 0;
const say = (claim, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${claim}${detail ? `  —  ${detail}` : ''}`);
};
const f2 = (v) => Number(v).toFixed(2);

const server = await startServer({ quiet: true, root });
async function open(shape, query, run) {
  await withPage(shape, async (page) => {
    if (shape.mobile) await page.send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE }).catch(() => {});
    await page.send('Page.navigate', { url: `${server.url}index.html?seed=7&paused=1&quality=0.5${query}` });
    await page.waitFor('window.__fernweh && window.__fernweh.ready', 'the world to load');
    await page.evaluate(LIB);
    await page.evaluate('__fernweh.step(2)');
    const bad = () => page.logs.filter((l) => /^(exception|error)/.test(l));
    await run({ ...page, finger: hands(page.send), get: (expr) => page.evaluate(expr), state: () => page.evaluate('judge.state()'), step: (n) => page.evaluate(`__fernweh.step(${n})`), bad });
    say('the page said nothing was wrong', bad().length === 0, [...new Set(bad())].slice(0, 3).join(' | '));
  });
}

// Whether two round things overlap, and whether one is on the glass a phone leaves you.
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - (a.w + b.w) / 2;
function laidOut(pads, more, stick, { width, height }, safe, upright) {
  const all = [...pads, { word: 'the three bars', ...more }];
  const small = all.filter((p) => Math.min(p.w, p.h) < 44).map((p) => p.word);
  const off = all.filter((p) => p.x - p.w / 2 < safe.left - 0.5 || p.x + p.w / 2 > width - safe.right + 0.5 || p.y - p.h / 2 < safe.top - 0.5 || p.y + p.h / 2 > height - safe.bottom + 0.5).map((p) => p.word);
  let nearest = Infinity, pair = '';
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const d = apart(all[i], all[j]); if (d < nearest) { nearest = d; pair = `${all[i].word} and ${all[j].word}`; } }
  // On its side the left of the glass is the steering thumb's; upright the stick need only be clear where it waits.
  const onStick = upright ? pads.filter((p) => apart(p, stick) < 0).map((p) => p.word) : pads.filter((p) => p.x - p.w / 2 < width * 0.45).map((p) => p.word);
  return { ok: !small.length && !off.length && nearest >= 6 && !onStick.length, detail: `${pads.length} things, the nearest two ${nearest.toFixed(0)} px apart (${pair})${small.length ? `, too small: ${small}` : ''}${off.length ? `, off the glass: ${off}` : ''}${onStick.length ? `, on the steering thumb: ${onStick}` : ''}` };
}

try {
  await open(PHONE, '', async ({ send, waitFor, finger, get, state, step }) => {
    const pad = async (word) => (await get('judge.pads()')).find((p) => p.word === word);
    const words = async () => (await get('judge.pads()')).map((p) => p.word).join(' ');

    if (only.has('found')) say('a phone is given things to hold', (await get('judge.shown()')) && (await words()) === 'Beat Dive Plunge Call', await words());

    if (only.has('stick')) {
      const fly = async (act) => {
        await get(`__fernweh.teleport(${HIGH})`);
        const a = await state();
        await act();
        await step(120);
        const b = await state();
        return { yaw: b.yaw - a.yaw, pitch: b.pitch - a.pitch, roll: b.roll };
      };
      const none = await fly(async () => {});
      const thumb = await fly(async () => { await finger.put(1, 150, 250); await finger.move(1, 208, 250); });
      await finger.lift(1);
      const key = await fly(() => get("__fernweh.input.hold('right')"));
      await get('__fernweh.input.releaseAll()');
      const up = await fly(async () => { await finger.put(1, 150, 250); await finger.move(1, 150, 192); });
      await finger.lift(1);
      const upKey = await fly(() => get("__fernweh.input.hold('up')"));
      await get('__fernweh.input.releaseAll()');
      say('the stick pushed right turns as the right key does', Math.abs(thumb.yaw - key.yaw) < 0.02 * Math.abs(key.yaw) + 1e-4 && Math.abs(key.yaw) > 0.2, `a second of it turns ${f2(thumb.yaw)} rad, the key ${f2(key.yaw)}`);
      say('the stick pushed up climbs as the up key does', Math.abs(up.pitch - upKey.pitch) < 0.02 * Math.abs(upKey.pitch) + 1e-4 && upKey.pitch > 0.05, `pitch ${f2(up.pitch)} rad, the key ${f2(upKey.pitch)}`);
      say('control: with no thumb the bird flies on straight', Math.abs(none.yaw) < 0.1 * Math.abs(thumb.yaw), `turns ${f2(none.yaw)} rad`);
      await finger.put(1, 150, 250);
      await finger.move(1, 154, 250, 1);
      const middle = (await state()).thumb;
      await finger.move(1, 350, 250);
      const rim = (await state()).thumb;
      await finger.move(1, 292, 250);
      const followed = (await state()).thumb;
      await finger.lift(1);
      const let_ = (await state()).thumb;
      say('the stick asks nothing in its middle, all at its rim, and follows a thumb past it', middle[0] === 0 && rim[0] === 1 && Math.abs(followed[0]) < 1e-6 && let_[0] === 0, `4 px ${f2(middle[0])}, 200 px ${f2(rim[0])}, back where the rim was ${f2(followed[0])}, lifted ${f2(let_[0])}`);
    }

    if (only.has('held') || only.has('fingers') || only.has('lift')) {
      await get(`__fernweh.teleport(${HIGH})`);
      await step(2);
      const beat = await pad('Beat');
      if (only.has('held')) {
        await finger.put(2, beat.x, beat.y);
        const down = await state();
        await finger.move(2, beat.x - 160, beat.y - 90);
        const slid = await state();
        await finger.lift(2);
        const up = await state();
        say('Beat is held while the thumb is down, wherever it slides, and let go when it lifts', down.flap && slid.flap && !up.flap, `down ${down.flap}, slid away ${slid.flap}, lifted ${up.flap}`);
      }
      if (only.has('fingers')) {
        await finger.put(1, 150, 250);
        await finger.move(1, 208, 250);
        await finger.put(2, beat.x, beat.y);
        await finger.put(3, 540, 70);
        const all = await state();
        await finger.lift(2);
        const two = await state();
        await finger.lift(3);
        await finger.lift(1);
        const none = await state();
        say('three fingers each keep their own', all.thumb[0] === 1 && all.flap && two.thumb[0] === 1 && !two.flap && none.thumb[0] === 0, `stick and Beat with a third down: ${f2(all.thumb[0])} ${all.flap}; Beat lifted: ${f2(two.thumb[0])} ${two.flap}; all lifted: ${f2(none.thumb[0])}`);
      }
      if (only.has('lift')) {
        await finger.put(1, 150, 250);
        await finger.move(1, 208, 250);
        await finger.put(2, beat.x, beat.y);
        await finger.cancel();
        const taken = await state();
        await finger.put(1, 150, 250);
        await finger.move(1, 208, 250);
        await finger.put(2, beat.x, beat.y);
        const before = await state();
        await get("(dispatchEvent(new Event('blur')), 1)");
        const blurred = await state();
        await finger.cancel();
        say('a touch the system takes away lets everything go', !taken.flap && taken.thumb[0] === 0, `stick ${f2(taken.thumb[0])}, Beat ${taken.flap}`);
        say('leaving the page lets everything go', before.flap && before.thumb[0] === 1 && !blurred.flap && blurred.thumb[0] === 0, `before ${f2(before.thumb[0])} ${before.flap}, after ${f2(blurred.thumb[0])} ${blurred.flap}`);
        say('a finger does not come round again as a mouse', blurred.touch && !blurred.locked, `fingers still the hand in use: ${blurred.touch}, pointer taken: ${blurred.locked}`);
      }
    }

    if (only.has('layout')) {
      const flying = laidOut(await get('judge.pads()'), await get('judge.more()'), await get('judge.stick()'), PHONE, SAFE, false);
      say('on the wing, everything held is big enough, on the glass, apart, and off the steering thumb', flying.ok, flying.detail);
    }

    if (only.has('foot') || only.has('words')) {
      // Down by the thumb: Land, and then whatever the swoop and the glide take.
      await get(`__fernweh.teleport(${MEADOW})`);
      await step(2);
      const land = await pad('Land');
      await finger.tap(2, land.x, land.y);
      const took = await get("judge.until('human', 40)");
      await step(4);
      say('Land sets you down', took >= 0, took >= 0 ? `on hooves after ${took} s` : `still ${(await state()).form}`);
      if (only.has('words')) {
        const line = (await state()).line;
        say('the line that named keys names what is under the thumb', /Stick up to run/.test(line) && !/\b(W|S|F|C|R|Shift|Space)\b/.test(line), JSON.stringify(line));
      }
      if (only.has('foot')) {
        say('on hooves there are other things to hold', (await words()) === 'Call Spur Leap Fly Creep' || (await words()) === 'Spur Leap Fly Creep Call', await words());
        if (only.has('layout')) {
          const afoot = laidOut(await get('judge.pads()'), await get('judge.more()'), await get('judge.stick()'), PHONE, SAFE, false);
          say('on hooves, everything held is big enough, on the glass, apart, and off the steering thumb', afoot.ok, afoot.detail);
        }
        await step(240);
        const a = await state();
        await finger.put(3, 430, 60);
        await finger.move(3, 530, 110);
        await step(2);
        const b = await state();
        await finger.lift(3);
        const want = [100 * 2.4 * 0.0024, -50 * 2.4 * 0.002];
        say('a finger dragged on the picture turns the eyes', Math.abs(b.look[0] - a.look[0] - want[0]) < 0.03 && Math.abs(b.look[1] - a.look[1] - want[1]) < 0.03, `100 px across and 50 down turn ${f2(b.look[0] - a.look[0])} and ${f2(b.look[1] - a.look[1])} rad (${f2(want[0])} and ${f2(want[1])} meant)`);
        const spur = await pad('Spur');
        await finger.put(2, spur.x, spur.y);
        await finger.move(2, spur.x - 100, spur.y);
        await step(2);
        const c = await state();
        await finger.lift(2);
        say('the thumb that holds Spur can still turn the eyes', c.dive && Math.abs(c.look[0] - b.look[0] + want[0]) < 0.03, `Spur held ${c.dive}, eyes turned ${f2(c.look[0] - b.look[0])} rad`);
        await finger.put(1, 150, 250);
        await finger.move(1, 150, 192);
        await step(360);
        const run = await state();
        await finger.move(1, 208, 250);
        await step(120);
        const turned = await state();
        await finger.lift(1);
        say('the stick pushed up runs, and pushed aside turns', run.speed > 2 && turned.look[0] - run.look[0] > 0.5, `${f2(run.speed)} m/s after three seconds, then ${f2(turned.look[0] - run.look[0])} rad round in one`);
        const creep = await pad('Creep');
        await finger.tap(2, creep.x, creep.y);
        const on = await state();
        await finger.tap(2, creep.x, creep.y);
        const offNow = await state();
        say('Creep stays on at a touch and goes off at the next', on.crouch && !offNow.crouch, `${on.crouch} then ${offNow.crouch}`);
        const flyPad = await pad('Fly');
        await finger.tap(2, flyPad.x, flyPad.y);
        const rose = await get("judge.until('bird', 12)");
        say('Fly takes wing again', rose >= 0, rose >= 0 ? `on the wing after ${rose} s` : `still ${(await state()).form}`);
      }
    }

    if (only.has('layout')) {
      // Held upright: the same page turned, with the notch at the top.
      await send('Emulation.setSafeAreaInsetsOverride', { insets: UPRIGHT.safe }).catch(() => {});
      await send('Emulation.setDeviceMetricsOverride', { width: UPRIGHT.width, height: UPRIGHT.height, deviceScaleFactor: 2, mobile: true });
      await waitFor(`innerWidth === ${UPRIGHT.width} && __fernweh.info().size[0] < __fernweh.info().size[1]`, 'the page to turn upright', 8000).catch(() => {});
      await get(`__fernweh.teleport(${HIGH})`);
      await step(2);
      const upright = laidOut(await get('judge.pads()'), await get('judge.more()'), await get('judge.stick()'), UPRIGHT, UPRIGHT.safe, true);
      const size = await get('__fernweh.info().size');
      say('held upright, everything held is big enough, on the glass, apart, and clear of the stick', upright.ok && size[1] > size[0], `${upright.detail}; the picture is ${size.join('×')}`);
      await send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE }).catch(() => {});
      await send('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
      await waitFor(`innerWidth === ${PHONE.width} && __fernweh.info().size[0] > __fernweh.info().size[1]`, 'the page to turn back', 8000).catch(() => {});
      await step(2);
    }

    if (only.has('photo')) {
      await get(`__fernweh.teleport(${HIGH})`);
      await get("__fernweh.setMode('photo')");
      await step(1);
      const a = await get('judge.eye()');
      await finger.put(1, 330, 200);
      await finger.put(2, 530, 200);
      await finger.move(2, 630, 200);
      await finger.move(1, 230, 200);
      await step(1);
      const b = await get('judge.eye()');
      await finger.lift(2);
      await finger.lift(1);
      await finger.put(1, 400, 200);
      await finger.move(1, 500, 200);
      await step(1);
      const c = await get('judge.eye()');
      await finger.lift(1);
      say('on a held picture two fingers apart come nearer, and one dragged goes round', Math.abs(b.far / a.far - 0.5) < 0.06 && Math.abs(Math.abs(c.round - b.round) - 0.5) < 0.06, `twice as far apart: ${f2(b.far / a.far)} of the distance; 100 px: ${f2(c.round - b.round)} rad round`);
      await get("__fernweh.input.releaseAll(), __fernweh.debug.input.key('KeyP')");
      await step(2);
    }

    if (only.has('lag')) {
      // Nothing stands between a thumb and the bird: the move is in the very next tick, whole.
      await get(`__fernweh.teleport(${HIGH})`);
      const key = await get("(__fernweh.input.hold('right'), __fernweh.tick(1), __fernweh.input.releaseAll(), __fernweh.debug.flight.state.roll)");
      await get(`__fernweh.teleport(${HIGH})`);
      await finger.put(1, 150, 250);
      await finger.move(1, 208, 250, 1);
      const thumb = await get('(__fernweh.tick(1), __fernweh.debug.flight.state.roll)');
      await finger.lift(1);
      say('a move of the thumb is whole in the very next tick', Math.abs(key) > 1e-5 && Math.abs(thumb - key) < 1e-9, `one tick banks ${thumb.toExponential(2)} rad, the key ${key.toExponential(2)}`);
      // Live, as played: a thumb circling on the stick, and how long each move waits for the frame that
      // shows it. Most of that is the browser bringing the touch to the page, which on a busy machine
      // says more about the machine; the page's own share, from hearing of it to the frame, is judged.
      await get(`(__fernweh.teleport(${HIGH}), __fernweh.pause(false), __fernweh.probe.enable(true), 1)`);
      await finger.put(1, 150, 250);
      for (let i = 0; i < 60; i++) await finger.move(1, 150 + Math.cos(i / 6) * 50, 250 + Math.sin(i / 6) * 50, 1);
      await finger.lift(1);
      const r = await get('__fernweh.probe.report()');
      await get('(__fernweh.probe.enable(false), __fernweh.pause(true), 1)');
      say('once the page hears of a finger, its frame is the next one', !!r.touch && r.touch.n > 30 && r.touch.ours <= r.gap.p50 + 2, r.touch ? `${r.touch.n} moves: ${r.touch.ours} ms of the ${r.touch.p50} ms from finger to frame are the page's, with frames ${r.gap.p50} ms apart` : 'none were timed');
    }
  });

  if (only.has('layout')) {
    await open(PHONE, '&hunt=a', async ({ get, step }) => {
      const wing = laidOut(await get('judge.pads()'), await get('judge.more()'), await get('judge.stick()'), PHONE, SAFE, false);
      say('hunting on the wing, everything held is in its place', wing.ok && wing.detail.startsWith('4 '), wing.detail);
      // The hunt begins over the sea, where hooves would swim: stand in the meadow.
      await get('__fernweh.walk({ x: -2250, z: 2340, heading: -1.9 })');
      await step(2);
      const foot = laidOut(await get('judge.pads()'), await get('judge.more()'), await get('judge.stick()'), PHONE, SAFE, false);
      say('hunting on hooves, everything held is in its place', foot.ok && foot.detail.startsWith('9 '), foot.detail);
    });
  }

  if (only.has('words')) {
    // The duel's first notice names four keys. By thumb it names what is on the glass; by key, the keys.
    for (const [shape, name] of [[PHONE, 'a phone'], [DESK, 'control: a desk']]) {
      await open(shape, '&hunt=1&duel=1', async ({ get, step }) => {
        await get(`__fernweh.teleport(${HIGH})`);
        let told = '';
        for (let i = 0; i < 60 && !/wizard/.test(told); i++) { await step(10); told = await get("document.getElementById('toast').textContent"); }
        const keys = /\b(G|R|C|Q\/E)\b/.test(told);
        if (shape === PHONE) say('the duel announces itself in words for fingers', /Another wizard/.test(told) && /Bite strikes/.test(told) && !keys, JSON.stringify(told));
        else say(`${name} is told the keys`, /Another wizard/.test(told) && keys, JSON.stringify(told));
      });
    }
  }

  if (only.has('found') || only.has('words')) {
    await open(DESK, '', async ({ get, state, step }) => {
      if (only.has('found')) say('control: a desk is given nothing to hold', !(await get('judge.shown()')) && !(await state()).touch, `shown: ${await get('judge.shown()')}`);
      if (only.has('words')) {
        await get(`(__fernweh.teleport(${MEADOW}), __fernweh.step(2), __fernweh.input.tap('transform'), 1)`);
        const took = await get("judge.until('human', 40)");
        await step(4);
        const line = (await state()).line;
        say('control: by key the same line names the keys', took >= 0 && /W run/.test(line) && /Shift gallop/.test(line), JSON.stringify(line));
        // Every prompt in the sources that names a key, the hunt's and the duel's with them, put through
        // the words for fingers: none may still name one. (A and I are words, so they are let by, and
        // the line for a gamepad names its own buttons.)
        const said = await get(`(async () => {
          const { forFingers } = await import('/src/ui/touch.js');
          const key = /(?<![A-Za-z])(?:[B-HJ-Z]|Shift|Space)(?![A-Za-z'])/;
          const lines = new Set();
          for (const file of ['main.js', 'hunt/index.js', 'hunt/duel.js', 'mystery/mystery.js']) {
            const text = await (await fetch('/src/' + file)).text();
            for (const m of text.matchAll(/'((?:[^'\\\\\\n]|\\\\.)*)'/g)) if (/ — | {2}· {2}|wizard is in the sky/.test(m[1]) && key.test(m[1]) && !/Left stick/.test(m[1])) lines.add(m[1]);
          }
          const left = [];
          for (const line of lines) for (const shape of ['bird', 'swoop', 'human']) { const out = forFingers(line, shape); if (key.test(out)) left.push(out); }
          return { lines: lines.size, duel: [...lines].some((l) => /Skybolt/.test(l)), left: [...new Set(left)] };
        })()`);
        say('no prompt said for fingers still names a key', said.lines >= 12 && said.duel && !said.left.length, said.left.length ? JSON.stringify(said.left.slice(0, 3)) : `${said.lines} prompts that name keys, the duel's among them`);
      }
    });
  }
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
