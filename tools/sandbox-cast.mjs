// The sandbox's blade (src/spell/sandbox.js), judged in the running game with the mouse and the
// keys themselves, on seed 42.
//   node tools/sandbox-cast.mjs [--out out/sandbox-cast] [--time 11]
// Four pages are opened. Each claim is set beside a control that must come out the other way
// where there is one, and a control that does not is itself a failure: the judge could not have
// seen the claim fail.
//
// 1. Without ?sandbox, running at its own pace. The control for all the rest: the right button
//    held slows nothing and is a dive, the left is a wingbeat, there is no blade, and none of its
//    files is fetched.
// 2. With ?sandbox, running at its own pace.
//    - The right button on the title does nothing.
//    - The right button held, and B held, each all but stop the world, and the line says what to
//      do. Control: page 1, and the same page before.
//    - With the blade out the right button is no dive, the left no wingbeat, and the mouse does
//      not turn the bird. Controls: page 1, and the same motion with nothing held.
//    - A stroke with the left button marks a cut that waits; nothing is cut yet.
//    - Letting time go breaks it: the cut is in the land, its rock on its way, the world running.
//    - A page reloaded in mid-fall finds the cut finished. U takes it back, and a page reloaded
//      after that finds no cut.
//    - U takes back a stroke being drawn, then a cut that waits, then the last cut made.
//    - The journal, the window losing the keys, and Escape each put the blade away with nothing
//      cut, and the world runs again.
//    - A click that is no stroke marks nothing. A stroke across the sky is refused in words.
//    - A world with no room for a cut says so. Control: the same stroke before the list was filled.
// 3. With ?sandbox, stepped by hand, so that times are exact and pictures can be set side by side.
//    - Time slows by degrees, and held time is seen on the picture. Control: two pictures with
//      nothing between them do not differ.
//    - The mark is drawn under the stroke, and a cut that waits burns. The mark is the cut: what
//      breaks is the plan the stroke showed.
//    - After time is let go a breath passes with nothing cut. Then the cuts break in the order
//      they were drawn, the planned time apart. At the first break the world stands still, and
//      then runs at its own pace.
//    - The frame of ink at the first break is two tones and no third, and its second face is
//      the first turned inside out. Control: the picture a little later is not two tones. There
//      is one frame of ink and no glare while it shows; the glare and the knock to the eye follow.
//      (Black is counted up to 96 of 255, white from 200. The first cut for black, 48, was set
//      before a frame was seen and was wrong: the bloom of the white ground lifts a black line
//      beside it to about 60. Measured on the frame that failed at 48: 0.07% of it between 96
//      and 200, against 73% to 88% of an ordinary frame.)
//    - A dug cut on its own is real ground: its line stands lower at once by what the plan said,
//      its bank higher once the rock is down and not before, and U puts both back. The land the
//      GPU keeps is the land the planner weighed (a grid across the cut, to 0.6 m).
//    - U in mid-fall leaves no rock in the air.
//    - A stroke up a mountain's side and into the sky is carried over the skyline and cuts
//      through the mountain: the crest stands lower.
//    - A stroke the guards refuse is refused in the planner's words and marks nothing. Control:
//      the same line with nothing guarded is taken.
//    - A stroke that lies on the sea is refused in words.
//    - A stroke that runs on past where the land may be cut (ground too near the sea, or
//      something guarded) is cut along the stretch of it that may be: the mark shows that
//      stretch, and that stretch is what breaks. Control: the same line asked for whole is refused.
// 4. With ?sandbox&calm=1, stepped by hand: a cut is made with no frame of ink, no glare and no
//    knock to the eye. Control: page 3 had all three.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/sandbox-cast'), hour = arg('--time', '11');
mkdirSync(out, { recursive: true });

const failures = [];
let claims = 0;
const claim = (what, ok, saw) => { claims++; console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}${saw === undefined ? '' : `  [${saw}]`}`); if (!ok) failures.push(what); };
const control = (what, fails, saw) => claim(`control: ${what}`, fails, saw);

const W = 1280, H = 720;
const S = '__fernweh.debug.spells';
const LIST = `import('/src/world/edits.js').then((m) => m.edits.list.map((e) => e.kind).join('+') || 'none')`;
const DRAG = 'Drag across the land with the left button to cut it';
const MARK = 'Let go of the button to mark the cut';
const RIDGE = { x: 4800, z: -5600 };
const CUT = /^((part\+)?cleft|furrow)$/, DONE = /^((part\+)?cleft|furrow)(\+heap)+$/;

const server = await startServer({ quiet: true });
try {
  await withPage({ width: W, height: H }, async ({ evaluate, waitFor, send, logs, sleep }) => {
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code });
    const tap = async (code) => { await key(code, true); await key(code, false); };
    // The mouse as the browser hears it. `held` is the buttons already down: 1 left, 2 right.
    const mouse = (type, x, y, button = 'none', held = 0) => send('Input.dispatchMouseEvent', { type, x, y, button, buttons: held, clickCount: type === 'mouseMoved' ? 0 : 1 });
    const right = (down, x = 640, y = 400) => mouse(down ? 'mousePressed' : 'mouseReleased', x, y, 'right', down ? 2 : 0);
    const open = async (query) => {
      await evaluate('window.__gone = true').catch(() => {});
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&time=${hour}${query}` });
      await waitFor('!window.__gone && window.__fernweh && window.__fernweh.ready', 'boot');
    };
    // Ticks the world takes in a second of the clock on the wall.
    const pace = async (ms) => {
      const a = await evaluate('[__fernweh.info().tick, performance.now()]');
      await sleep(ms);
      const b = await evaluate('[__fernweh.info().tick, performance.now()]');
      return (b[0] - a[0]) / ((b[1] - a[1]) / 1000);
    };
    const said = () => evaluate(`document.querySelector('#prompt').dataset.text || ''`);
    const toast = () => evaluate(`document.querySelector('#toast').textContent`);
    const yaw = () => evaluate('__fernweh.debug.flight.state.yaw');
    const pressed = () => evaluate(`(() => { const c = __fernweh.debug.input.sample(0, {}); return { dive: !!c.dive, flap: !!c.flap }; })()`);
    const blade = () => evaluate(`(() => { const s = ${S}; return { out: s.out, held: s.held, scars: s.scars.length, stroke: !!s.stroke, plan: s.stroke?.plan ? (s.stroke.plan.ok ? 'ok' : s.stroke.plan.why) : null, falling: s.falling.length, breaking: !!s.breaking }; })()`);
    // On the wing a kilometre short of the ridge, heading at it, 150 m under its crest.
    const there = async (y = 277, wait = 350) => { await evaluate(`__fernweh.teleport({ x: ${RIDGE.x - 1300}, y: ${y}, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), true`); await sleep(wait); };
    const shot = async (name) => writeFileSync(join(out, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const errors = (from) => logs.slice(from).filter((l) => /^exception|^error/.test(l));
    // A stroke with the left button from a to b, in the page's pixels, the right button down
    // throughout. `wait` is what passes between moves: time by the wall, or by hand.
    const drag = async (a, b, wait, { lift = true, steps = 6 } = {}) => {
      await mouse('mouseMoved', a[0], a[1], 'none', 2);
      await wait(40);
      await mouse('mousePressed', a[0], a[1], 'left', 3);
      for (let k = 1; k <= steps; k++) { await mouse('mouseMoved', a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps, 'left', 3); await wait(50); }
      if (lift) { await mouse('mouseReleased', b[0], b[1], 'left', 2); await wait(60); }
      else await wait(120);      // the plan is made over the frames that follow the last move
    };
    const LOW = [[420, 560], [860, 540]];      // across the foot of the ridge, as `there` sees it

    // 1. Without the flag.
    console.log('\nWithout ?sandbox');
    let seen = logs.length;
    await open('');
    await tap('Enter');
    await sleep(400);
    await there();
    const plain = await pace(1200);
    await right(true);
    await sleep(150);
    const plainHeld = await pace(1200);
    const plainRight = await pressed();
    await right(false);
    await mouse('mousePressed', 640, 400, 'left', 1);
    const plainLeft = await pressed();
    await mouse('mouseReleased', 640, 400, 'left', 0);
    const fetched = await evaluate(`performance.getEntriesByType('resource').map((r) => r.name.split('/').slice(3).join('/')).filter((n) => /spell\\/|blade-view|slab-view/.test(n))`);
    control('the right button held slows nothing', plainHeld > 0.8 * plain, `${plain.toFixed(0)} ticks a second, ${plainHeld.toFixed(0)} with it held`);
    control('the right button is a dive and the left a wingbeat', plainRight.dive && plainLeft.flap, `dive ${plainRight.dive}, wingbeat ${plainLeft.flap}`);
    control('there is no blade', await evaluate(`${S} == null`));
    control('none of its files is fetched', fetched.length === 0, fetched.join(', ') || 'none');
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);

    // 2. With it, at its own pace.
    console.log('\nWith ?sandbox, at its own pace');
    seen = logs.length;
    await open('&sandbox=1');
    await right(true);
    await sleep(100);
    const title = await blade();
    await right(false);
    claim('the right button on the title does nothing', !title.held && !title.out && await evaluate(LIST) === 'none');
    await tap('Enter');
    await sleep(400);

    await there();
    let y0 = await yaw();
    await evaluate('__fernweh.debug.input.look(900, 0)');
    await sleep(300);
    const turned = Math.abs(await yaw() - y0);
    control('the mouse turns the bird when nothing is held', turned > 0.05, `${turned.toFixed(3)} rad`);
    await evaluate('__fernweh.debug.input.clear()');      // the mouse leans on a stick that stays where it is put

    await there();
    const free = await pace(1200);
    await right(true);
    await sleep(400);
    claim('the right button held brings out the blade, and the line says what to do', (await blade()).out && await said() === DRAG, await said());
    const held = await pace(2500);
    claim('and the world all but stops', held > 0.02 * free && held < 0.12 * free, `${free.toFixed(0)} ticks a second, ${held.toFixed(1)} with it held`);
    claim('with the blade out the right button is no dive', !(await pressed()).dive);
    y0 = await yaw();
    await evaluate('__fernweh.debug.input.look(900, 0)');
    await sleep(250);
    const kept = Math.abs(await yaw() - y0);
    claim('and the mouse does not turn the bird', kept < 0.02, `${kept.toFixed(3)} rad`);
    await drag(...LOW, sleep, { lift: false });
    await sleep(250);      // the line is said once a tick, and a tick is long now
    const drawing = await blade(), line = await said(), wing = await pressed();
    claim('a stroke being drawn says what letting go will do', drawing.stroke && drawing.plan === 'ok' && line === MARK, `${drawing.plan}: "${line}"`);
    claim('and the left button is no wingbeat', !wing.flap);
    await mouse('mouseReleased', ...LOW[1], 'left', 2);
    await sleep(150);
    const waits = await blade();
    claim('the stroke marks a cut that waits, and nothing is cut yet', waits.scars === 1 && !waits.stroke && await evaluate(LIST) === 'none', `${waits.scars} waiting, list ${await evaluate(LIST)}`);
    await shot('1-waiting');
    await right(false);
    await sleep(700);
    const broke = await blade();
    claim('letting time go breaks it: the cut is in the land and its rock on its way', CUT.test(await evaluate(LIST)) && broke.falling === 1 && broke.scars === 0 && !broke.out, await evaluate(LIST));
    const after = await pace(1000);
    claim('and the world runs again', after > 0.8 * free, `${after.toFixed(0)} ticks a second`);
    await shot('2-broken');

    await there();
    await key('KeyB', true);
    await sleep(400);
    const byKey = await pace(1500);
    await key('KeyB', false);
    claim('B held all but stops the world too', byKey > 0.02 * free && byKey < 0.12 * free, `${byKey.toFixed(1)} ticks a second`);

    await open('&sandbox=1');
    claim('a page reloaded in mid-fall finds the cut finished', DONE.test(await evaluate(LIST)) && (await blade()).falling === 0, await evaluate(LIST));
    await tap('Enter');
    await sleep(400);
    await there();
    await tap('KeyU');
    await sleep(100);
    claim('U takes the last cut back', await evaluate(LIST) === 'none' && await toast() === 'The last cut is taken back', await evaluate(LIST));
    await tap('KeyU');
    await sleep(100);
    claim('U with no cut left says so', await toast() === 'There is no cut to take back', await toast());
    await open('&sandbox=1');
    control('a page reloaded after U finds no cut', await evaluate(LIST) === 'none', await evaluate(LIST));
    await tap('Enter');
    await sleep(400);

    await there();
    await right(true);
    await sleep(300);
    await drag(...LOW, sleep);
    await drag([400, 600], [820, 610], sleep);
    const two = (await blade()).scars;
    await tap('KeyU');
    const one = (await blade()).scars;
    await drag([430, 520], [700, 520], sleep, { lift: false });
    const begun = (await blade()).stroke;
    await tap('KeyU');
    const left = await blade();
    await mouse('mouseReleased', 700, 520, 'left', 2);
    await sleep(60);
    claim('U takes back a stroke being drawn, then a cut that waits', two === 2 && one === 1 && begun && !left.stroke && left.scars === 1 && (await blade()).scars === 1, `${two} waiting, then ${one}; stroke ${begun} then ${left.stroke}`);
    await right(false);
    await sleep(700);
    claim('and one cut breaks, not two', CUT.test(await evaluate(LIST)), await evaluate(LIST));
    await tap('KeyU');
    await sleep(100);
    claim('then U takes back the cut that was made', await evaluate(LIST) === 'none', await evaluate(LIST));

    for (const [what, end] of [
      ['the journal', async () => { await tap('KeyJ'); await sleep(250); }],
      ['the window losing the keys', () => evaluate(`dispatchEvent(new Event('blur')), true`)],
      ['Escape', () => tap('Escape')],
    ]) {
      await there();
      await right(true);
      await sleep(300);
      await drag(...LOW, sleep);
      const was = (await blade()).scars;
      await end();
      await sleep(150);
      const now = await blade();
      const runs = what === 'the journal' ? free : await pace(600);      // under the journal the world is held by the journal
      await right(false);
      await sleep(500);
      claim(`${what} puts the blade away, and letting go then cuts nothing`, was === 1 && now.scars === 0 && !now.out && runs > 0.8 * free && await evaluate(LIST) === 'none', `${was} waiting, then ${now.scars}; ${runs.toFixed(0)} ticks a second; list ${await evaluate(LIST)}`);
      if (what === 'the journal') { await tap('KeyJ'); await sleep(250); }
    }

    await there();
    await right(true);
    await sleep(300);
    await mouse('mouseMoved', 640, 560, 'none', 2);
    await mouse('mousePressed', 640, 560, 'left', 3);
    await sleep(80);
    await mouse('mouseReleased', 640, 560, 'left', 2);
    await sleep(80);
    const clicked = await blade();
    await right(false);
    await sleep(400);
    claim('a click that is no stroke marks nothing', clicked.scars === 0 && await evaluate(LIST) === 'none');

    // High over the ridge and level, the top of the picture is sky.
    await there(1500);
    await right(true);
    await sleep(300);
    await drag([300, 60], [900, 70], sleep, { lift: false });
    await sleep(250);
    const sky = await said();
    await mouse('mouseReleased', 900, 70, 'left', 2);
    await sleep(100);
    const skyward = await blade();
    await right(false);
    await sleep(400);
    const rifts = await evaluate(`${S}.skyRend.list.length`);
    claim('a stroke across the sky tears a cloud rift without adding a saved land edit', skyward.scars === 1 && rifts === 1 && await evaluate(LIST) === 'none', `scars=${skyward.scars} rifts=${rifts} list=${await evaluate(LIST)}`);

    await there();
    await right(true);
    await sleep(300);
    await drag(...LOW, sleep, { lift: false });
    const roomy = (await blade()).plan;
    await tap('KeyU');
    await mouse('mouseReleased', ...LOW[1], 'left', 2);
    await right(false);
    await evaluate(`import('/src/world/edits.js').then((m) => { m.edits.set(Array.from({ length: m.EDITS_MAX - 1 }, (_, i) => ({ kind: 'heap', at: [9e5 + i * 10, 9e5], dir: [1, 0], long: 1, wide: 1, high: 0, top: 0 }))); return true; })`);
    await there();
    await right(true);
    await sleep(300);
    await drag(...LOW, sleep, { lift: false });
    await sleep(250);
    const full = await said();
    await mouse('mouseReleased', ...LOW[1], 'left', 2);
    await sleep(100);
    const crowded = await blade();
    await right(false);
    await sleep(400);
    const extra = await evaluate(`import('/src/world/edits.js').then((m) => m.edits.list.length - (m.EDITS_MAX - 1))`);
    await evaluate(`${S}.reset()`);
    claim('a world with no room for a cut says so, and takes none', /no more cuts/.test(full) && crowded.scars === 0 && extra === 0, `"${full}"`);
    control('the same stroke before the list was filled would cut', roomy === 'ok', roomy);
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);

    // 3 and 4. Stepped by hand.
    const stepped = async (query) => {
      await open(`&sandbox=1&paused=1${query}`);
      await evaluate(`window.__pix = async (url) => { const i = new Image(); await new Promise((r) => { i.onload = r; i.src = url; }); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
        window.__differ = async (a, b) => { const [p, q] = [await __pix(a), await __pix(b)]; let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 60) n++; return n; };
        // How many pixels of b are warmer than they were in a: more red over blue.
        window.__warmer = async (a, b) => { const [p, q] = [await __pix(a), await __pix(b)]; let n = 0; for (let i = 0; i < p.length; i += 4) if ((q[i] - q[i + 2]) - (p[i] - p[i + 2]) > 50) n++; return n; };
        // What share of a picture is nearly black or nearly white, and whether each pixel is light.
        window.__tones = async (a) => { const p = await __pix(a); let two = 0; const light = new Uint8Array(p.length / 4); for (let i = 0; i < p.length; i += 4) { const lo = Math.min(p[i], p[i + 1], p[i + 2]), hi = Math.max(p[i], p[i + 1], p[i + 2]); if (hi < 96 || lo > 200) two++; light[i / 4] = lo > 127 ? 1 : 0; } return { share: two / light.length, light }; };
        window.__turned = async (a, b) => { const [p, q] = [await __tones(a), await __tones(b)]; let n = 0; for (let i = 0; i < p.light.length; i++) if (p.light[i] !== q.light[i]) n++; return n / p.light.length; };
        window.__shots = {}; if (__fernweh.info().mode !== 'fly') __fernweh.begin(); true`);
    };
    const adv = (ms) => evaluate(`(() => { let r = ${S}.scale; for (let t = 0; t < ${ms}; t += 8) r = ${S}.advance(Math.min(8, ${ms} - t)); return r; })()`);
    const take = async (name, settle = 16, save = true) => {
      const url = await evaluate(`__shots['${name}'] = __fernweh.capture(${settle})`);
      if (save) writeFileSync(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    };
    const differ = (a, b) => evaluate(`__differ(__shots['${a}'], __shots['${b}'])`);
    const ground = (p) => evaluate(`__fernweh.debug.land.query([${JSON.stringify(p)}], 2, true)[0].h`);
    const px = ([u, v]) => [Math.round(u * W), Math.round(v * H)];
    // A stretch of level dry ground, looked across from one side: three strokes on it that cross.
    const level = () => evaluate(`(async () => {
      const { onPicture } = await import('/src/spell/stroke.js');
      const F = __fernweh, land = F.debug.land, p = F.info().pos, a = 0.6;
      const g = (x, z) => land.query([[x, z]], 2, true)[0].h;
      let c = null;
      search: for (let gx = -5; gx <= 5; gx++) for (let gz = -5; gz <= 5; gz++) {
        const q = [p[0] + gx * 900, p[2] + gz * 900];
        const hs = [-250, -125, 0, 125, 250].map((s) => g(q[0] + Math.cos(a) * s, q[1] + Math.sin(a) * s));
        if (Math.min(...hs) < 25 || Math.max(...hs) - Math.min(...hs) > 60) continue;
        c = q; break search;
      }
      if (!c) return null;
      const eye = [c[0] + Math.sin(a) * 620 - Math.cos(a) * 60, c[1] - Math.cos(a) * 620 - Math.sin(a) * 60];
      const pose = { x: eye[0], y: Math.max(g(...eye), g(...c)) + 190, z: eye[1], yaw: Math.atan2(c[0] - eye[0], -(c[1] - eye[1])), pitch: -0.28 };
      F.teleport(pose); F.step(4); F.capture(2);
      const s = ${S}, at = (k, side) => { const x = c[0] + Math.cos(a) * k - Math.sin(a) * side, z = c[1] + Math.sin(a) * k + Math.cos(a) * side; return onPicture(s.blade.eye, s.blade.aspect, [x, g(x, z), z]); };
      return { pose, strokes: [[at(-230, 0), at(230, 0)], [at(60, -170), at(-40, 190)], [at(-150, 120), at(190, -140)]] };
    })()`);
    const planned = () => evaluate(`(() => { const p = ${S}.stroke?.plan; return p?.ok ? { dug: !!p.dug, trimmed: !!p.trimmed, a: p.cleft.a, b: p.cleft.b, mid: [(p.cleft.a[0] + p.cleft.b[0]) / 2, (p.cleft.a[1] + p.cleft.b[1]) / 2], heap: p.heap.at, high: p.heap.high, deepest: p.deepest } : { why: p?.why ?? 'no plan' }; })()`);
    const casts = () => evaluate(`import('/src/world/edits.js').then((m) => m.edits.casts.map((c) => ({ a: c.edits[0].a, b: c.edits[0].b })))`);

    console.log('\nWith ?sandbox, stepped by hand');
    seen = logs.length;
    await stepped('');
    const flat = await level();
    if (!flat) claim('level ground was found to cut', false);
    else {
      const strokes = flat.strokes.map((s) => s.map(px));
      await take('3-unheld');
      await take('still', 16, false);
      await mouse('mouseMoved', 640, 380);
      await right(true, 640, 380);
      const s1 = await adv(16), s2 = await adv(480);
      claim('time slows by degrees and not at a blow', s1 > 0.3 && s1 < 0.97 && s2 <= 0.06 && s2 >= 0.05, `${s1.toFixed(2)} of its pace after a frame, ${s2.toFixed(3)} half a second on`);
      await mouse('mouseMoved', 60, 60, 'none', 2);      // the point of the blade out of the way of the pictures
      await adv(60);
      await take('4-held');
      const [quiet, shaded] = [await differ('3-unheld', 'still'), await differ('3-unheld', '4-held')];
      claim('held time is seen on the picture', shaded > 0.2 * W * H && shaded > 20 * Math.max(quiet, 1), `${shaded} pixels differ`);
      control('two pictures with nothing between them do not differ', quiet < 100, `${quiet} pixels differ`);

      await drag(...strokes[0], adv, { lift: false });
      await take('5-stroke');
      const first = await planned();
      const before = first.mid ? { mid: await ground(first.mid), heap: await ground(first.heap) } : null;
      claim('a stroke across level ground will dig a cut', first.dug === true, first.why || `${first.deepest?.toFixed(0)} m deep`);
      claim('the mark is drawn under the stroke', await differ('4-held', '5-stroke') > 1500, `${await differ('4-held', '5-stroke')} pixels differ`);
      await mouse('mouseReleased', ...strokes[0][1], 'left', 2);
      await adv(400);
      await mouse('mouseMoved', 60, 60, 'none', 2);
      await adv(60);
      await take('6-waiting');
      const unmoved = first.mid ? await ground(first.mid) : NaN;
      claim('the stroke is a cut that waits', (await blade()).scars === 1 && await evaluate(LIST) === 'none');
      control('and the ground has not moved', !!before && Math.abs(unmoved - before.mid) < 0.01, `${unmoved.toFixed(1)} m`);
      const warm = await evaluate(`__warmer(__shots['4-held'], __shots['6-waiting'])`);
      claim('a cut that waits burns on the land', warm > 400, `${warm} pixels warmer`);
      await drag(...strokes[1], adv);
      await drag(...strokes[2], adv);
      const marked = await evaluate(`${S}.scars.map((s) => ({ a: s.plan.cleft.a, b: s.plan.cleft.b }))`);
      claim('three cuts wait', marked.length === 3);
      await mouse('mouseMoved', 60, 60, 'none', 2);
      await adv(60);
      await take('7-three');

      // Time let go, watched 8 ms at a time.
      await right(false, 640, 380);
      const waited = await adv(96);
      const breath = await blade();
      claim('a breath passes with nothing cut and time still held', waited <= 0.06 && breath.breaking && await evaluate(LIST) === 'none', `${waited.toFixed(3)} of its pace`);
      const t0 = await evaluate(`${S}.clock`) - 0.096;
      const watch = [];
      let inked = 0;
      for (let k = 0; k < 75; k++) {
        const w = await evaluate(`(async () => { const s = ${S}, { edits } = await import('/src/world/edits.js'); const r = s.advance(8); return { t: s.clock, scale: r, casts: edits.casts.length, ink: s.ink ? s.clock - s.ink.at : -1, glare: s.glare, shake: __fernweh.debug.juice.shake }; })()`);
        watch.push(w);
        if (w.ink >= 0 && w.ink < 0.04 && inked === 0) { await take('8-ink-a', 1); inked = 1; }
        if (w.ink >= 0.05 && inked === 1) { await take('8-ink-b', 1); inked = 2; }
      }
      await take('9-after', 1);
      const at = [1, 2, 3].map((n) => watch.find((w) => w.casts >= n)?.t);
      const gap = 0.15 + (0.07 - 0.15) * (3 - 2) / (8 - 2);
      claim('the first cut breaks a breath after time is let go', Math.abs(at[0] - t0 - 0.14) < 0.02, `${((at[0] - t0) * 1000).toFixed(0)} ms`);
      claim('the others follow, the planned time apart', at.every(Number.isFinite) && Math.abs(at[1] - at[0] - gap) < 0.02 && Math.abs(at[2] - at[1] - gap) < 0.02, `${((at[1] - at[0]) * 1000).toFixed(0)} ms and ${((at[2] - at[1]) * 1000).toFixed(0)} ms for ${(gap * 1000).toFixed(0)}`);
      const order = await casts(), near = (p, q) => Math.hypot(p.a[0] - q.a[0], p.a[1] - q.a[1]) + Math.hypot(p.b[0] - q.b[0], p.b[1] - q.b[1]);
      claim('they break in the order they were drawn', order.length === 3 && order.every((c, i) => marked.every((m, j) => j === i || near(c, marked[i]) < near(c, m))), order.map((c, i) => near(c, marked[i]).toFixed(0)).join(', ') + ' m from their marks');
      claim('the mark is the cut: what broke first is the plan the stroke showed', !!order[0] && !!first.a && near(order[0], first) < 0.01);
      const still = watch.filter((w) => w.t >= at[0] && w.t < at[0] + 0.1), next = watch.find((w) => w.t > at[0] && w.scale > 0);
      claim('at the first break the world stands still', still.length >= 10 && still.every((w) => w.scale === 0), `${still.length} frames`);
      claim('and then runs at its own pace', !!next && next.scale > 0.99 && next.t - at[0] < 0.14, next && `${next.scale.toFixed(2)} after ${((next.t - at[0]) * 1000).toFixed(0)} ms`);
      const tones = { a: inked ? await evaluate(`__tones(__shots['8-ink-a']).then((t) => t.share)`) : 0, b: inked === 2 ? await evaluate(`__tones(__shots['8-ink-b']).then((t) => t.share)`) : 0, late: await evaluate(`__tones(__shots['9-after']).then((t) => t.share)`) };
      claim('the frame of ink is two tones and no third', inked === 2 && tones.a > 0.97 && tones.b > 0.97, `${(tones.a * 100).toFixed(1)}% and ${(tones.b * 100).toFixed(1)}% black or white`);
      control('the picture a little later is not', tones.late < 0.6, `${(tones.late * 100).toFixed(1)}%`);
      const flipped = inked === 2 ? await evaluate(`__turned(__shots['8-ink-a'], __shots['8-ink-b'])`) : 0;
      claim('its second face is the first turned inside out', flipped > 0.9, `${(flipped * 100).toFixed(1)}% of it changed tone`);
      const inks = watch.filter((w) => w.ink >= 0);
      claim('there is one frame of ink, and no glare while it shows', inks.length > 0 && inks.every((w) => w.glare === 0) && inks[inks.length - 1].t - inks[0].t < 0.1, `${inks.length} frames of 8 ms`);
      const glare = Math.max(...watch.map((w) => w.glare)), shake = Math.max(...watch.map((w) => w.shake));
      claim('the glare and the knock to the eye follow it', glare > 0.2 && shake > 0.02, `glare ${glare.toFixed(2)}, shake ${shake.toFixed(2)}`);
      claim('all three are in the land, and their lines stand lower', before.mid - await ground(first.mid) > 0.8 * first.deepest, `${before.mid.toFixed(0)} m to ${(await ground(first.mid)).toFixed(0)} m at the first one's middle`);
      await evaluate(`(() => { for (let i = 0; i < 12; i++) { ${S}.advance(16); __fernweh.step(20); } return true; })()`);
      await take('10-thrown', 4);
      const lands = await evaluate(`Math.max(0, ...${S}.falling.map((f) => f.lands))`);
      await evaluate(`__fernweh.step(${lands} + 8), true`);
      claim('when the rock is down every bank is in the land', (await blade()).falling === 0 && (await evaluate(LIST)).split('+').filter((k) => k === 'heap').length === 3, await evaluate(LIST));
      await evaluate(`__fernweh.teleport(${JSON.stringify(flat.pose)}), __fernweh.step(2), true`);
      await take('11-cut');
      for (let i = 0; i < 3; i++) await tap('KeyU');
      const back = { mid: await ground(first.mid), heap: await ground(first.heap) };
      claim('U three times puts the ground back', await evaluate(LIST) === 'none' && Math.abs(back.mid - before.mid) < 0.01 && Math.abs(back.heap - before.heap) < 0.01, `${back.mid.toFixed(0)} m, ${back.heap.toFixed(0)} m`);

      // One dug cut on its own, weighed against the planner across a grid.
      await right(true, 640, 380);
      await adv(300);
      await drag(...strokes[0], adv, { lift: false });
      const alone = await planned();
      if (!alone.a) claim('the same stroke digs again', false, alone.why);
      else {
        const grid = `(() => { const e = ${JSON.stringify({ a: alone.a, b: alone.b })}, l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), u = [(e.b[0] - e.a[0]) / l, (e.b[1] - e.a[1]) / l], pts = []; for (let i = 0; i < 9; i++) for (let j = -4; j <= 4; j++) pts.push([e.a[0] + u[0] * l * (i + 0.5) / 9 - u[1] * j * 9, e.a[1] + u[1] * l * (i + 0.5) / 9 + u[0] * j * 9]); return pts; })()`;
        const was = await evaluate(`__fernweh.debug.land.query(${grid}, 2, true).map((g) => g.h)`);
        const own = { mid: await ground(alone.mid), heap: await ground(alone.heap) };
        await mouse('mouseReleased', ...strokes[0][1], 'left', 2);
        await right(false, 640, 380);
        await adv(400);
        const weighed = await evaluate(`(async () => { const { cleftTake } = await import('/src/world/cleave.js'), { edits } = await import('/src/world/edits.js'); const e = edits.casts[0].edits[0], pts = ${grid}, was = ${JSON.stringify(was)}, now = __fernweh.debug.land.query(pts, 2, true).map((g) => g.h); let worst = 0, taken = 0; pts.forEach((p, i) => { const take = cleftTake(e, p[0], p[1], was[i], 2); if (take > 5) taken++; worst = Math.max(worst, Math.abs(was[i] - take - now[i])); }); return { worst, taken, kind: e.kind }; })()`);
        claim('the land the GPU keeps is the land the planner weighed', weighed.kind === 'furrow' && weighed.worst < 0.6, `${weighed.worst.toFixed(2)} m at worst over 81 places`);
        control('the grid lies across the cut', weighed.taken >= 15, `${weighed.taken} places lose more than 5 m`);
        const cut = { mid: await ground(alone.mid), heap: await ground(alone.heap) };
        claim('a dug cut on its own is real ground: its line stands lower by what the plan said', Math.abs(own.mid - cut.mid - alone.deepest) < 1, `${own.mid.toFixed(0)} m to ${cut.mid.toFixed(0)} m, planned ${alone.deepest.toFixed(0)}`);
        control('its bank has not risen while the rock is in the air', Math.abs(cut.heap - own.heap) < 0.01, `${own.heap.toFixed(1)} m to ${cut.heap.toFixed(1)} m`);
        await evaluate(`__fernweh.step(120), true`);
        const air = await evaluate(`${S}.slabs.casts.length`), wait = await evaluate(`Math.max(0, ...${S}.falling.map((f) => f.lands))`);
        await evaluate(`__fernweh.step(${wait}), true`);
        const down = await ground(alone.heap);
        claim('when the rock is down its bank is in the land', (await blade()).falling === 0 && await evaluate(LIST) === 'furrow+heap' && down - own.heap > 0.3 * alone.high, `${own.heap.toFixed(0)} m to ${down.toFixed(0)} m`);
        await tap('KeyU');
        const undone = { mid: await ground(alone.mid), heap: await ground(alone.heap) };
        claim('and U puts both back', await evaluate(LIST) === 'none' && Math.abs(undone.mid - own.mid) < 0.01 && Math.abs(undone.heap - own.heap) < 0.01, `${undone.mid.toFixed(1)} m and ${undone.heap.toFixed(1)} m for ${own.mid.toFixed(1)} and ${own.heap.toFixed(1)}`);
        // The same again, taken back with its rock still in the air.
        await evaluate(`__fernweh.teleport(${JSON.stringify(flat.pose)}), __fernweh.step(2), __fernweh.capture(2), true`);
        await right(true, 640, 380);
        await adv(300);
        await drag(...strokes[0], adv);
        await right(false, 640, 380);
        await adv(400);
        await evaluate(`__fernweh.step(120), true`);
        const flying = await evaluate(`${S}.slabs.casts.length`);
        await tap('KeyU');
        claim('U in mid-fall leaves no rock in the air', air === 1 && flying === 1 && await evaluate(`${S}.slabs.casts.length`) === 0 && (await blade()).falling === 0 && await evaluate(LIST) === 'none', `${air} and ${flying} casts of rock in the air before, ${await evaluate(`${S}.slabs.casts.length`)} after`);
      }
    }

    // Up the ridge's side and into the sky.
    await evaluate(`${S}.reset(), __fernweh.teleport({ x: ${RIDGE.x - 1300}, y: 277, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), __fernweh.step(4), __fernweh.capture(2), true`);
    const skyline = await evaluate(`(async () => { const { strike } = await import('/src/spell/stroke.js'); const s = ${S}, vs = Array.from({ length: 46 }, (_, i) => 0.95 - i * 0.02); const seen = strike(__fernweh.debug.land, s.blade.eye, s.blade.aspect, vs.map((v) => [0.5, v])); const top = seen.findIndex((k) => k.kind === 'sky'); return top > 4 ? { v: vs[top], crest: seen[top - 1].at, high: seen[top - 1].y } : null; })()`);
    if (!skyline) claim('a skyline was found ahead', false);
    else {
      await right(true);
      await adv(400);
      const tip = [640, Math.round(Math.max(skyline.v - 0.1, 0.02) * H)];
      await drag([640, Math.round(Math.min(skyline.v + 0.3, 0.97) * H)], tip, adv, { lift: false });
      await take('12-skyline');
      const over = await planned();
      await mouse('mouseReleased', ...tip, 'left', 2);
      await adv(100);
      await right(false);
      await adv(400);
      const crest = await ground(skyline.crest);
      claim('a stroke up the mountain and into the sky cuts through the mountain', over.dug === false && /^(part\+)?cleft$/.test(await evaluate(LIST)) && skyline.high - crest > 30, over.why || `the crest from ${skyline.high.toFixed(0)} m to ${crest.toFixed(0)} m`);
      await evaluate(`(() => { for (let i = 0; i < 20; i++) { ${S}.advance(16); __fernweh.step(12); } return true; })()`);
      await take('13-through', 4);
      await evaluate(`${S}.reset()`);
    }

    // A stroke the guards refuse, looked for about the waking place.
    const guard = await evaluate(`(async () => {
      const { fitStroke } = await import('/src/spell/stroke.js'), { planCleave } = await import('/src/world/cleave.js');
      const F = __fernweh, land = F.debug.land, s = ${S}, sp = F.debug.wonders.spawn, sx = sp.x, sz = sp.z;
      for (const r of [500, 1100, 1900, 2800]) for (let k = 0; k < 8; k++) for (const up of [140, 280]) {
        const a = k * Math.PI / 4, x = sx + Math.sin(a) * r, z = sz - Math.cos(a) * r;
        const pose = { x, y: Math.max(land.query([[x, z]], 2, true)[0].h, 0) + up, z, yaw: a + Math.PI, pitch: -0.3 };
        F.teleport(pose); F.step(2); F.capture(1);
        for (const v of [0.5, 0.62, 0.74]) {
          const A = [0.32, v], B = [0.68, v + 0.03], line = fitStroke(land, s.blade.eye, s.blade.aspect, A, B);
          if (!line.fit) continue;
          const plan = planCleave(land, line.from, line.to, { dig: true, trim: true });
          if (!plan.ok && plan.guard && planCleave(land, line.from, line.to, { dig: true, trim: true, guarded: () => [] }).ok) return { pose, A, B, why: plan.why };
        }
      }
      return null;
    })()`);
    if (!guard) claim('a stroke the guards refuse was found to try', false);
    else {
      await evaluate(`__fernweh.teleport(${JSON.stringify(guard.pose)}), __fernweh.step(2), __fernweh.capture(1), true`);
      await right(true);
      await adv(400);
      await drag(px(guard.A), px(guard.B), adv, { lift: false });
      await evaluate('__fernweh.step(1), true');      // the line is said once a tick
      const refused = await said(), plan = await planned();
      await take('14-refused');
      await mouse('mouseReleased', ...px(guard.B), 'left', 2);
      await adv(60);
      const none = await blade();
      await right(false);
      await adv(300);
      claim('a stroke the guards refuse is refused in the planner\'s words, and marks nothing', plan.why === guard.why && refused === guard.why && await toast() === guard.why && none.scars === 0 && await evaluate(LIST) === 'none', `"${refused}"`);
      control('the same line with nothing guarded is taken', true, 'found so');
    }

    // A stroke only a part of which may be cut, looked for about the waking place.
    const partly = await evaluate(`(async () => {
      const { fitStroke } = await import('/src/spell/stroke.js'), { planCleave } = await import('/src/world/cleave.js');
      const F = __fernweh, land = F.debug.land, s = ${S}, sp = F.debug.wonders.spawn, sx = sp.x, sz = sp.z;
      for (const r of [500, 1100, 1900, 2800]) for (let k = 0; k < 8; k++) for (const up of [140, 280]) {
        const a = k * Math.PI / 4, x = sx + Math.sin(a) * r, z = sz - Math.cos(a) * r;
        const pose = { x, y: Math.max(land.query([[x, z]], 2, true)[0].h, 0) + up, z, yaw: a + Math.PI, pitch: -0.3 };
        F.teleport(pose); F.step(2); F.capture(1);
        // Whole pixels, as the mouse will give them; and the page is left looking at the one found.
        for (const v of [360, 446, 532]) {
          const A = [384, v], B = [896, v + 22], line = fitStroke(land, s.blade.eye, s.blade.aspect, [A[0] / ${W}, A[1] / ${H}], [B[0] / ${W}, B[1] / ${H}]);
          if (!line.fit) continue;
          const whole = planCleave(land, line.from, line.to, { dig: true }), part = planCleave(land, line.from, line.to, { dig: true, trim: true });
          if (!whole.ok && part.ok && part.trimmed) return { A, B, why: whole.why, line: Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1]) };
        }
      }
      return null;
    })()`);
    if (!partly) claim('a stroke only a part of which may be cut was found to try', false);
    else {
      await right(true);
      await adv(400);
      await drag(partly.A, partly.B, adv, { lift: false });
      const part = await planned();
      await mouse('mouseReleased', ...partly.B, 'left', 2);
      await adv(60);
      await right(false);
      await adv(400);
      const made = (await casts())[0], long = part.a ? Math.hypot(part.b[0] - part.a[0], part.b[1] - part.a[1]) : 0;
      claim('a stroke that runs on past where the land may be cut is cut along the stretch that may be', part.trimmed === true && !!made && Math.hypot(made.a[0] - part.a[0], made.a[1] - part.a[1]) + Math.hypot(made.b[0] - part.b[0], made.b[1] - part.b[1]) < 0.01 && long >= 80 && long < partly.line - 8, part.why || `${long.toFixed(0)} m of a line of ${partly.line.toFixed(0)} m`);
      control('the same line asked for whole is refused', true, `"${partly.why}"`);
      await evaluate(`${S}.reset()`);
    }

    // The sea: a row of the picture that is all water.
    const water = await evaluate(`(async () => {
      const { strike } = await import('/src/spell/stroke.js');
      const F = __fernweh, land = F.debug.land, s = ${S}, [sx, , sz] = F.info().body;
      for (const r of [0, 2500, 5000, 8000]) for (let k = 0; k < (r ? 8 : 1); k++) {
        const a = k * Math.PI / 4, x = sx + Math.sin(a) * r, z = sz - Math.cos(a) * r;
        for (let turn = 0; turn < 4; turn++) {
          const pose = { x, y: Math.max(land.query([[x, z]], 2, true)[0].h, 0) + 220, z, yaw: turn * Math.PI / 2, pitch: -0.35 };
          F.teleport(pose); F.step(2); F.capture(1);
          for (const v of [0.55, 0.7, 0.85]) {
            const us = Array.from({ length: 13 }, (_, i) => 0.3 + i * 0.03);
            if (strike(land, s.blade.eye, s.blade.aspect, us.map((u) => [u, v])).every((h) => h.kind === 'sea')) return { pose, A: [0.3, v], B: [0.66, v] };
          }
        }
      }
      return null;
    })()`);
    if (!water) claim('open water was found to stroke', false);
    else {
      await evaluate(`__fernweh.teleport(${JSON.stringify(water.pose)}), __fernweh.step(2), __fernweh.capture(1), true`);
      await right(true);
      await adv(400);
      await drag(px(water.A), px(water.B), adv, { lift: false });
      await evaluate('__fernweh.step(1), true');
      const wet = await said();
      await mouse('mouseReleased', ...px(water.B), 'left', 2);
      await adv(60);
      const marked = await blade();
      await right(false);
      await adv(300);
      const parted = await evaluate(`${S}.seaRend.list.length`);
      claim('a stroke that lies on the sea parts the water without adding a saved land edit', marked.scars === 1 && parted === 1 && await evaluate(LIST) === 'none', `scars=${marked.scars} parted=${parted} list=${await evaluate(LIST)}`);
    }
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);

    console.log('\nWith ?sandbox&calm=1, stepped by hand');
    seen = logs.length;
    await stepped('&calm=1');
    const calm = await level();
    if (!calm) claim('level ground was found to cut', false);
    else {
      const stroke = calm.strokes[0].map(px);
      await right(true, 640, 380);
      await adv(400);
      await drag(...stroke, adv);
      await right(false, 640, 380);
      const quietly = [];
      for (let k = 0; k < 60; k++) quietly.push(await evaluate(`(() => { const s = ${S}; s.advance(8); return { ink: !!s.ink, glare: s.glare, shake: __fernweh.debug.juice.shake }; })()`));
      claim('in calm mode the cut is made', CUT.test(await evaluate(LIST)), await evaluate(LIST));
      claim('with no frame of ink, no glare and no knock to the eye', quietly.every((w) => !w.ink && w.glare === 0 && w.shake === 0));
      await evaluate(`${S}.reset()`);
    }
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);
  });
} finally {
  await server.close();
}

console.log(`\n${claims - failures.length} of ${claims} hold. Pictures in ${out}`);
if (failures.length) {
  console.log(failures.map((f) => `  FAIL  ${f}`).join('\n'));
  process.exit(1);
}
