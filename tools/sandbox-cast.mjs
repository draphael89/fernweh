// The sandbox's hand on the Cleave (src/spell/sandbox.js), judged in the running game with the
// keys themselves, on the ridge at 4800, -5600 of seed 42.
//   node tools/sandbox-cast.mjs [--out out/sandbox-cast] [--time 11]
// Three pages are opened. Each claim is set beside a control that must come out the other way,
// and a control that does not is itself a failure: the judge could not have seen the claim fail.
//
// 1. Without ?sandbox, running at its own pace. The control for all the rest: B held slows
//    nothing, there is no caster, and none of its files is fetched.
// 2. With ?sandbox, running at its own pace, B, U, J and Escape sent to the browser as keys.
//    - B on the title does nothing.
//    - B held all but stops the world (ticks a second, held against not held) and says what
//      letting go will do. Control: page 1, and the same page before and after.
//    - The mouse moved while B is held does not turn the bird. Control: the same motion with
//      nothing held does.
//    - Letting go casts: the cleft is in the land at once and its rock is on its way.
//    - A page reloaded in mid-fall finds the cut finished. U takes it back, and a page reloaded
//      after that finds no cut: it is the list that is kept.
//    - A mark is ended by the journal, by the window losing the keys, by U and by Escape: the
//      world runs again with B still down, and letting go then casts nothing.
//    - Flying over the crest there is nothing to cut, and the line says so.
//    - A line the guards refuse is refused through the key, in the planner's own words.
//      Control: the same line with nothing guarded is taken.
//    - A world with no room for a cut says so. Control: the same mark before the list was filled.
// 3. With ?sandbox, stepped by hand, so that pictures can be set side by side.
//    - The mark is drawn while B is held and gone when it is let go. Control: two pictures
//      with no mark between them do not differ.
//    - The cut is real ground: the middle of the line stands lower at once, the heap's place
//      higher once the rock is down and not before, and U puts both back.
//    - U in mid-fall leaves no rock in the air.
//    - Flown low over the plain the mountain is too wide to cut, and a grey line and its words
//      say so; flown low up the mountain's own side a cut is taken. The floor of a cut never
//      lies under the ground the bird is over. Control: with that rule taken away (AIM.clear)
//      the line opens under the bird itself.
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

const S = '__fernweh.debug.spells';
const LIST = `import('/src/world/edits.js').then((m) => m.edits.list.map((e) => e.kind).join('+') || 'none')`;
const HOLD = 'Let go of B to cut  ·  U to leave it';
const RIDGE = { x: 4800, z: -5600 };

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1280, height: 720 }, async ({ evaluate, waitFor, send, logs, sleep }) => {
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code });
    const tap = async (code) => { await key(code, true); await key(code, false); };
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
    // On the wing a kilometre short of the ridge, heading at it, 150 m under its crest.
    const there = async (y = 277) => { await evaluate(`__fernweh.teleport({ x: ${RIDGE.x - 1300}, y: ${y}, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), true`); await sleep(350); };
    const shot = async (name) => writeFileSync(join(out, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const errors = (from) => logs.slice(from).filter((l) => /^exception|^error/.test(l));

    // 1. Without the flag.
    console.log('\nWithout ?sandbox');
    let seen = logs.length;
    await open('');
    await tap('Enter');
    await sleep(400);
    await there();
    const plain = await pace(1200);
    await key('KeyB', true);
    await sleep(150);
    const plainHeld = await pace(1200);
    await key('KeyB', false);
    const fetched = await evaluate(`performance.getEntriesByType('resource').map((r) => r.name.split('/').slice(3).join('/')).filter((n) => /spell\\/|seam-view|slab-view/.test(n))`);
    control('B held slows nothing', plainHeld > 0.8 * plain, `${plain.toFixed(0)} ticks a second, ${plainHeld.toFixed(0)} with B held`);
    control('there is no caster', await evaluate(`${S} == null`));
    control('none of its files is fetched', fetched.length === 0, fetched.join(', ') || 'none');
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);

    // 2. With it, at its own pace.
    console.log('\nWith ?sandbox, at its own pace');
    seen = logs.length;
    await open('&sandbox=1');
    await tap('KeyB');
    claim('B on the title does nothing', !(await evaluate(`${S}.aiming`)) && await evaluate(LIST) === 'none');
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
    await key('KeyB', true);
    await sleep(150);
    claim('B held marks a cut', await evaluate(`${S}.aiming && ${S}.aim.plan.ok && !!${S}.seam.mark`));
    claim('and says what letting go will do', await said() === HOLD, await said());
    const held = await pace(2500);
    claim('the world all but stops', held > 0.02 * free && held < 0.12 * free, `${free.toFixed(0)} ticks a second, ${held.toFixed(1)} with B held`);
    await shot('1-held');
    y0 = await yaw();
    await evaluate('__fernweh.debug.input.look(900, 0)');
    await sleep(200);
    await key('KeyB', false);
    await sleep(300);
    const kept = Math.abs(await yaw() - y0);
    claim('the mouse moved while marking does not turn the bird', kept < 0.02, `${kept.toFixed(3)} rad`);
    claim('letting go casts: the cleft is in the land and its rock on its way', await evaluate(LIST) === 'cleft' && await evaluate(`${S}.falling.length`) === 1 && !(await evaluate(`${S}.aiming`)), await evaluate(LIST));
    const after = await pace(1000);
    claim('and the world runs again', after > 0.8 * free, `${after.toFixed(0)} ticks a second`);
    await sleep(1500);
    await shot('2-cast');

    await open('&sandbox=1');
    claim('a page reloaded in mid-fall finds the cut finished', await evaluate(LIST) === 'cleft+heap' && await evaluate(`${S}.falling.length`) === 0, await evaluate(LIST));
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

    for (const [what, end] of [
      ['the journal', async () => { await tap('KeyJ'); await sleep(250); }],
      ['the window losing the keys', () => evaluate(`dispatchEvent(new Event('blur')), true`)],
      ['U', () => tap('KeyU')],
      ['Escape', () => tap('Escape')],
    ]) {
      await there();
      await key('KeyB', true);
      await sleep(150);
      const was = await evaluate(`${S}.aiming`);
      await end();
      await sleep(100);
      const ended = !(await evaluate(`${S}.aiming`)) && !(await evaluate(`!!${S}.seam.mark`));
      const runs = what === 'the journal' ? free : await pace(600);      // under the journal the world is held by the journal
      await key('KeyB', false);
      await sleep(100);
      claim(`${what} ends a mark, and letting go then casts nothing`, was && ended && runs > 0.8 * free && await evaluate(LIST) === 'none', `marked ${was}, ended ${ended}, ${runs.toFixed(0)} ticks a second, list ${await evaluate(LIST)}`);
      if (what === 'the journal') { await tap('KeyJ'); await sleep(250); }
    }

    await there(640);
    await key('KeyB', true);
    await sleep(150);
    const over = await said();
    await key('KeyB', false);
    await sleep(150);
    claim('over the crest there is nothing to cut, and the line says so', over === 'Nothing stands in your way at this height' && await toast() === over && await evaluate(LIST) === 'none', over);

    // A line the guards refuse: looked for about the waking place, as the bird would aim it.
    const guard = await evaluate(`(async () => {
      const { fitLine } = await import('/src/spell/aim.js'), { planCleave } = await import('/src/world/cleave.js');
      const land = __fernweh.debug.land, [sx, , sz] = __fernweh.info().body;
      for (let r = 600; r <= 4200; r += 400) for (let k = 0; k < 16; k++) for (const y of [90, 160, 260]) {
        const a = k * Math.PI / 8, at = [sx + Math.sin(a) * r, y, sz - Math.cos(a) * r], yaw = a + Math.PI;
        const line = fitLine(land, at, yaw);
        if (!line.fit) continue;
        const plan = planCleave(land, line.from, line.to);
        if (!plan.ok && plan.guard && planCleave(land, line.from, line.to, { guarded: () => [] }).ok) return { at, yaw, why: plan.why };
      }
      return null;
    })()`);
    if (!guard) claim('a line the guards refuse was found to try', false);
    else {
      await sleep(2600);      // the last claim's words leave the screen before the picture
      await evaluate(`__fernweh.teleport({ x: ${guard.at[0]}, y: ${guard.at[1]}, z: ${guard.at[2]}, yaw: ${guard.yaw}, pitch: 0 }), true`);
      await sleep(350);
      await key('KeyB', true);
      await sleep(200);
      const got = await evaluate(`(async () => {
        const a = ${S}.aim, { planCleave } = await import('/src/world/cleave.js');
        return { ok: a.plan.ok, why: a.plan.why || '', guard: !!a.plan.guard, free: a.line.fit && planCleave(__fernweh.debug.land, a.line.from, a.line.to, { guarded: () => [] }).ok };
      })()`);
      const line = await said();
      await shot('3-refused');
      await key('KeyB', false);
      await sleep(150);
      claim('a line the guards refuse is refused through the key, in the planner\'s words', !got.ok && got.guard && line === got.why && await evaluate(LIST) === 'none', `"${line}"`);
      control('the same line with nothing guarded is taken', got.free === true);
    }

    await there();
    await key('KeyB', true);
    await sleep(150);
    const roomy = await evaluate(`${S}.aim.plan.ok`);
    await key('KeyU', true); await key('KeyU', false);
    await key('KeyB', false);
    await evaluate(`import('/src/world/edits.js').then((m) => { m.edits.set(Array.from({ length: m.EDITS_MAX - 1 }, (_, i) => ({ kind: 'heap', at: [9e5 + i * 10, 9e5], dir: [1, 0], long: 1, wide: 1, high: 0, top: 0 }))); return true; })`);
    await there();
    await key('KeyB', true);
    await sleep(150);
    const full = await said();
    await key('KeyB', false);
    await sleep(150);
    const left = await evaluate(`import('/src/world/edits.js').then((m) => m.edits.list.length - (m.EDITS_MAX - 1))`);
    await evaluate(`${S}.reset()`);
    claim('a world with no room for a cut says so, and takes none', /no more cuts/.test(full) && left === 0, `"${full}"`);
    control('the same mark before the list was filled would cut', roomy === true);
    claim('no page errors', errors(seen).length === 0, errors(seen)[0]);

    // 3. Stepped by hand.
    console.log('\nWith ?sandbox, stepped by hand');
    seen = logs.length;
    await open('&sandbox=1&paused=1');
    await evaluate(`window.__pix = async (url) => { const i = new Image(); await new Promise((r) => { i.onload = r; i.src = url; }); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
      window.__differ = async (a, b) => { const [p, q] = [await __pix(a), await __pix(b)]; let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 60) n++; return n; };
      window.__shots = {}; true`);
    const take = async (name, save = true) => {
      const url = await evaluate(`__shots['${name}'] = __fernweh.capture(16)`);
      if (save) writeFileSync(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    };
    const differ = (a, b) => evaluate(`__differ(__shots['${a}'], __shots['${b}'])`);
    const ground = (p) => evaluate(`__fernweh.debug.land.query([${JSON.stringify(p)}], 2, true)[0].h`);
    const place = () => evaluate(`__fernweh.teleport({ x: ${RIDGE.x - 1300}, y: 277, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), __fernweh.step(2), true`);

    await place();
    await take('4-unmarked');
    await take('still', false);
    await key('KeyB', true);
    await take('5-marked');
    const plan = await evaluate(`(() => { const p = ${S}.aim.plan; return { mid: [(p.cleft.a[0] + p.cleft.b[0]) / 2, (p.cleft.a[1] + p.cleft.b[1]) / 2], heap: p.heap.at, high: p.heap.high, deepest: p.deepest }; })()`);
    const before = { mid: await ground(plan.mid), heap: await ground(plan.heap) };
    const [quiet, marked] = [await differ('4-unmarked', 'still'), await differ('4-unmarked', '5-marked')];
    claim('the mark is drawn while B is held', marked > 1500 && marked > 20 * Math.max(quiet, 1), `${marked} pixels differ`);
    control('two pictures with no mark between them do not differ', quiet < 100, `${quiet} pixels differ`);
    await key('KeyB', false);
    const lands = await evaluate(`${S}.falling[0]?.lands ?? 0`);
    const cut = { mid: await ground(plan.mid), heap: await ground(plan.heap) };
    claim('letting go cuts at once: the middle of the line stands lower', before.mid - cut.mid > 0.6 * plan.deepest, `${before.mid.toFixed(0)} m to ${cut.mid.toFixed(0)} m`);
    control('the heap has not risen while its rock is in the air', Math.abs(cut.heap - before.heap) < 0.01, `${before.heap.toFixed(1)} m to ${cut.heap.toFixed(1)} m`);
    await evaluate('__fernweh.step(420), true');
    await take('6-falling');
    await evaluate(`__fernweh.step(${lands} - 420 + 4), true`);
    const down = { mid: await ground(plan.mid), heap: await ground(plan.heap) };
    claim('when the rock is down the heap is in the land', await evaluate(LIST) === 'cleft+heap' && await evaluate(`${S}.falling.length`) === 0 && down.heap - before.heap > 0.5 * plan.high, `${before.heap.toFixed(0)} m to ${down.heap.toFixed(0)} m after ${lands} ticks`);
    await evaluate(`__fernweh.teleport({ x: ${RIDGE.x - 900}, y: 330, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), __fernweh.step(2), true`);
    await take('7-cut');
    await tap('KeyU');
    const back = { mid: await ground(plan.mid), heap: await ground(plan.heap) };
    claim('U puts the ground back', await evaluate(LIST) === 'none' && Math.abs(back.mid - before.mid) < 0.01 && Math.abs(back.heap - before.heap) < 0.01, `${back.mid.toFixed(0)} m, ${back.heap.toFixed(0)} m`);

    await place();
    await key('KeyB', true);
    await key('KeyB', false);
    await evaluate('__fernweh.step(300), true');
    const air = await evaluate(`${S}.slabs.casts.length`);
    await tap('KeyU');
    claim('U in mid-fall leaves no rock in the air', air === 1 && await evaluate(`${S}.slabs.casts.length`) === 0 && await evaluate(`${S}.falling.length`) === 0 && await evaluate(LIST) === 'none', `${air} cast of slabs before, ${await evaluate(`${S}.slabs.casts.length`)} after`);

    const low = async (x, up) => {
      const h = await ground([x, RIDGE.z]);
      await evaluate(`__fernweh.teleport({ x: ${x}, y: ${h + up}, z: ${RIDGE.z}, yaw: Math.PI / 2, pitch: 0 }), __fernweh.step(2), true`);
      await key('KeyB', true);
      const got = await evaluate(`(async () => {
        const { fitLine, AIM } = await import('/src/spell/aim.js'), a = ${S}.aim, b = __fernweh.debug.flight.state, land = __fernweh.debug.land;
        const ahead = (line) => (line.from ? Math.hypot(line.from[0] - b.pos[0], line.from[1] - b.pos[2]) : -1);
        const rule = AIM.clear;
        AIM.clear = -Infinity;
        const without = ahead(fitLine(land, b.pos, b.yaw));
        AIM.clear = rule;
        return { ok: a.plan.ok, why: a.plan.why || '', ahead: ahead(a.line), without, grey: !!${S}.seam.mark && ${S}.seam.mark.will === 0 };
      })()`);
      if (x === RIDGE.x - 1300) await take('8-low');
      await key('KeyB', false);
      return got;
    };
    const plainLow = await low(RIDGE.x - 1300, 25);
    claim('flown low over the plain it is too wide to cut, and a grey line and its words say so', !plainLow.ok && plainLow.grey && plainLow.why === 'Too wide to cut through this low. Fly higher' && await evaluate(LIST) === 'none', `"${plainLow.why}"`);
    claim('the line does not open under the bird itself', plainLow.ahead >= 8, `${plainLow.ahead.toFixed(0)} m ahead`);
    control('with the floor let lie under the ground the bird is over, it does', plainLow.without >= 0 && plainLow.without < 4, `${plainLow.without.toFixed(0)} m ahead`);
    const slopeLow = await low(RIDGE.x - 500, 25);
    claim('flown low up the mountain\'s own side a cut is taken', slopeLow.ok && await evaluate(LIST) === 'cleft', slopeLow.why || 'cut');
    await evaluate(`${S}.reset()`);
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
