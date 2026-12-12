// Unbound (docs/unbound.md), judged in the running game with the keys and the mouse themselves,
// on seed 42.
//   node tools/unbound-check.mjs [--out out/unbound-check] [--only foundation|live|<track>] [--skip-live]
//
// Every claim is proved by real input: a key or a button sent to the browser as a hand would
// send it (CDP Input.dispatchKeyEvent / dispatchMouseEvent). The page's own handles
// (window.__fernweh) are used to set a scene (stand here, put a wolf there, take the wolves
// away) and to read what happened, never to do the thing being judged. Each claim is set beside
// a control that must come out the other way where there is one, and a control that does not
// is itself a failure: the judge could not have seen the claim fail. One line to a claim.
//
// 0. Without a browser: every line of someone else's shader that a splice hangs on is found
//    (tools/splice-check.mjs), its owner may retune it, and one that has gone is said.
// 1. Without ?unbound, stepped by hand. The control for all the rest: the same scene and the
//    same keys and clicks change nothing, and none of the mode's files is fetched.
// 2. With ?unbound=1, stepped by hand, so that times are exact.
//    - The keys: no key does two things, and a verb cannot be given a key that is taken.
//    - What each track feeds its shaders reaches the renderer, whichever way it was written;
//      a photograph has none of the HUD and all of the world, the wizard in it.
//    - The three bodies: 1, 2 and 3 change body within a tick, on the ground and in the air, and
//      the new body answers the hands within a quarter of a second.
//      Control: in the sea 2 and 3 change nothing, and 1 leaves it on the wing.
//    - Each body kills a wolf with its own attack. Controls: the same attack at a wolf out of
//      reach takes nothing from it, and the same wolf with the button not pressed loses nothing.
//    - A wolf and a bear each warn before they strike, and the strike takes health, from the
//      wizard and from the horse. Control: the same strike at a player who left during the
//      warning takes none.
//    - A seizing of the calm game's is a wound and never a death.
//    - Health gone, the player falls, and rises again whole.
//    - Smite: a warning first, then a crater in the land, and what stood there dead and thrown.
//      The land as drawn and as walked on is the land as cut, from the middle out past the rim.
//      U takes the crater back. A crater weighed before another cut landed under it is weighed
//      again as it is dug. Control: cast at the sky, nothing is cast. A blow that falls far off
//      kills what stands there too.
//    - Held ground: the same spell on a guarded place is refused with the reason, the land is
//      not changed, and what stood there is still struck. Control: the cast on open ground was cut.
//    - The page loaded again: the crater is still in the land.
// 3. Live pages, from the title: the Unbound button opens the mode and keeps the rest of the
//    address; a crater cut in play is kept under the mode's own key and is there after a reload,
//    and not in the sandbox's world; on an Unbound address, Take wing opens the calm game
//    without the mode. The two journals keep their own tales, burns and surveyed land across
//    those changes of mode. On a phone the title does not offer Unbound: it has no verbs for thumbs.
// 4. Each track's own check, if it has one: tools/unbound/<track>.mjs, `export default async (kit) => {}`.
import { writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { splices, FLAGS } from './splice-check.mjs';
import { FIRE_CELL } from '../src/life/fire.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', 'out/unbound-check'), only = arg('--only', null), skipLive = process.argv.includes('--skip-live');
mkdirSync(out, { recursive: true });

const failures = [];
let claims = 0;
const claim = (what, ok, saw) => { claims++; console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}${saw === undefined ? '' : `  [${saw}]`}`); if (!ok) failures.push(what); return !!ok; };
const control = (what, fails, saw) => claim(`control: ${what}`, fails, saw);

const W = 1280, H = 720, BOOT = 240000;
const U = '__fernweh.debug.unbound', S = `${U}.services`;
const BASE = 'seed=42&quality=1&time=11';
const PLAIN = { x: -1480, z: 6330, heading: 3.4 };       // open grass among the herds, far from anything held
const LIST = `import('/src/world/edits.js').then((m) => m.edits.list.map((e) => e.kind).join('+') || 'none')`;
const FETCHED = `performance.getEntriesByType('resource').map((r) => r.name.split('/').slice(3).join('/')).filter((n) => n.startsWith('src/unbound/'))`;
const r1 = (v) => Math.round(v * 10) / 10;
// The land's own stores about a crater, each against the land as it is cut (land() itself, asked
// of the GPU): the finest level the ground is drawn from, and the window the body walks on.
// Sampled at the middle and on four sides at five distances, out past the rim.
// (What it reads of the land is listed in docs/unbound.md, rule 8: the finest level's texels are
// DRAWN_TEXEL metres, as TEXEL0 in src/world/terrain-map.js has them.)
const DRAWN_TEXEL = 2;
const STORES = (cx, cz, r) => `(() => {
  const land = __fernweh.debug.land, gl = land.gl, px = new Float32Array(4), out = [];
  const stores = [
    { name: 'drawn', size: land.heightTargets[0].w, texel: ${DRAWN_TEXEL}, origin: [land.clip[0], land.clip[1]], at: (i, j) => { gl.bindFramebuffer(gl.FRAMEBUFFER, land.heightTargets[0].fb); gl.readPixels(i, j, 1, 1, gl.RGBA, gl.FLOAT, px); return px[0]; } },
    { name: 'walked', size: land.fine.size, texel: land.fine.texel, origin: land.fine.origin, at: (i, j) => land.fine.data[(j * land.fine.size + i) * 4] },
  ];
  for (const q of [0, 0.35, 0.7, 0.95, 1.1, 1.35]) for (const [dx, dz] of q ? [[1, 0], [0, 1], [-1, 0], [0, -1]] : [[0, 0]]) {
    const x = ${cx} + dx * q * ${r}, z = ${cz} + dz * q * ${r};
    for (const s of stores) {
      const i = Math.floor((x - s.origin[0]) / s.texel), j = Math.floor((z - s.origin[1]) / s.texel);
      if (i < 0 || j < 0 || i >= s.size || j >= s.size) { out.push({ store: s.name, q, missing: true }); continue; }
      out.push({ store: s.name, q, held: s.at(i, j), cut: land.query([[s.origin[0] + (i + 0.5) * s.texel, s.origin[1] + (j + 0.5) * s.texel]], s.texel, true)[0].h });
    }
  }
  return out;
})()`;
const SETTLED = `import('/src/world/edits.js').then((m) => { const land = __fernweh.debug.land; return m.edits.queue.length === 0 && !land.fine.pending && !land.wide.pending; })`;

// What a check is handed: the page, the hands, and the ways to set a scene and read it.
function kitFor(server, { evaluate, waitFor, send, logs, sleep }) {
  const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Digit') ? code.slice(5) : code });
  const mouse = (type, x, y, button = 'none', held = 0) => send('Input.dispatchMouseEvent', { type, x, y, button, buttons: held, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const kit = {
    server, evaluate, waitFor, send, logs, sleep, claim, control, out, U, S, PLAIN,
    key,
    tap: async (code) => { await key(code, true); await key(code, false); },
    mouse,
    // The left button pressed and let go over a point of the picture.
    click: async (x = W / 2, y = H / 2) => { await mouse('mousePressed', x, y, 'left', 1); await mouse('mouseReleased', x, y, 'left', 0); },
    // A stepped page moves only when told: n ticks, a 120th of a second each, and a frame drawn.
    step: (n = 1) => evaluate(`__fernweh.step(${n}), true`),
    // A key held for n ticks.
    hold: async (codes, n) => { for (const c of [].concat(codes)) await key(c, true); await kit.step(n); for (const c of [].concat(codes)) await key(c, false); },
    open: async (query, { stepped = true } = {}) => {
      await evaluate('window.__gone = true').catch(() => {});
      await send('Page.navigate', { url: `${server.url}index.html?${query}${stepped ? '&paused=1' : ''}` });
      await waitFor('!window.__gone && window.__fernweh && window.__fernweh.ready', 'boot', BOOT);
    },
    shot: async (name) => { await sleep(150); writeFileSync(join(out, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); },
    errors: (from = 0) => logs.slice(from).filter((l) => /^exception|^error/.test(l) && !/WebSocket|ERR_CONNECTION_REFUSED/.test(l)),

    // ---- setting a scene (never the thing judged)
    stand: (at = PLAIN) => evaluate(`__fernweh.walk(${JSON.stringify(at)}), true`),
    // On the wing low over a place, level, heading the way given.
    wing: (at = PLAIN, up = 4, speed = 45) => evaluate(`(() => { const land = __fernweh.debug.land; __fernweh.teleport({ x: ${at.x}, y: Math.max(land.heightAt(${at.x}, ${at.z}), 0) + ${up}, z: ${at.z}, yaw: ${at.heading}, pitch: 0, speed: ${speed} }); return true; })()`),
    // Every wolf and bear of the living world taken away, so that only those put there are met.
    clearHunters: () => evaluate(`(() => { const l = __fernweh.debug.living.life; let n = 0; for (const c of [...l.creatures]) if ((c.sp === 'wolf' || c.sp === 'bear') && !c.gone) { l.remove(c); n++; } return n; })()`),
    // An animal put d metres ahead of the player, along the way the body faces. Returns its id.
    ahead: (sp, d) => evaluate(`(() => { const l = __fernweh.debug.living.life, b = __fernweh.debug.traveller.body(), h = b.heading ?? b.yaw; const c = l.spawn('${sp}', b.x + Math.sin(h) * ${d}, b.z - Math.cos(h) * ${d}, { size: 1 }); c.hunger = 0.4; return c.id; })()`),
    at: (sp, x, z) => evaluate(`(() => { const c = __fernweh.debug.living.life.spawn('${sp}', ${x}, ${z}, { size: 1 }); c.hunger = 0.4; return c.id; })()`),
    gone: (id) => evaluate(`(() => { const l = __fernweh.debug.living.life, c = l.byId.get(${id}); if (c) l.remove(c); return true; })()`),
    // ---- reading it
    animal: (id) => evaluate(`(() => { const l = __fernweh.debug.living.life, c = l.creatures.find((o) => o.id === ${id}), b = __fernweh.debug.traveller.body(); return c ? { alive: c.alive && !c.gone, health: c.health, x: c.x, z: c.z, far: Math.hypot(c.x - b.x, c.z - b.z), anim: c.anim, state: c.state } : null; })()`),
    me: () => evaluate(`(() => { const p = ${S}.player, b = p.body(), f = p.feet(); return { form: p.form, hp: p.hp, alive: p.alive, x: f[0], y: f[1], z: f[2], clear: p.clear(), speed: b.speed, yaw: b.yaw, roll: b.roll || 0, safe: p.isSafe, shifts: p.shifts, fallen: p.fallen }; })()`),
    list: () => evaluate(LIST),
    said: () => evaluate(`document.querySelector('#prompt').dataset.text || ''`),
  };
  return kit;
}

// ---------------------------------------------------------------------------------------------
// 0. The lines a splice hangs on (docs/unbound.md has the list), built without a browser.
function spliced() {
  console.log('\nThe lines a splice hangs on');
  const rows = splices(), bad = rows.filter((r) => !r.ok);
  claim('every splice of the sandbox and of Unbound finds its line, and every lit shader still says where it is', rows.length >= 30 && bad.length === 0, bad.length ? bad.map((r) => `${r.flag} ${r.what}: ${r.saw}`).join(' | ') : `${rows.length} under ${FLAGS.join(' and ')}`);
  for (const trial of ['the terrain\'s albedo, retuned', 'the sea\'s foam, retuned']) {
    const t = splices({ trial }), off = t.filter((r) => !r.ok);
    claim(`a line a splice is put after may be retuned by its owner (${trial}): it is still found`, t.length >= 30 && off.length === 0, off.length ? off[0].saw : 'found');
  }
  const gone = splices({ trial: 'the terrain\'s ridge, renamed' }).filter((r) => !r.ok);
  control('a line a splice cannot do without, renamed, is said at once, with the file it was in', gone.length === FLAGS.length && gone.every((r) => /terrain's ridge/.test(r.saw) && r.saw.includes('src/shaders/terrain.js')), gone[0]?.saw ?? 'nothing was said');
}

// ---------------------------------------------------------------------------------------------
// 1. Without the flag: the control for everything else.
async function plain(kit) {
  const { evaluate, tap, click, step } = kit;
  console.log('\nWithout ?unbound (the same scene, the same hands)');
  await kit.open(BASE);
  await step(30);
  await kit.stand();
  await step(30);
  await kit.clearHunters();
  const wolf = await kit.ahead('wolf', 9);
  const before = await evaluate(`(() => { const b = __fernweh.debug.traveller.body(); return { form: __fernweh.debug.traveller.form, x: b.x, z: b.z }; })()`);
  await tap('Digit3'); await step(5);
  await click(); await step(45);
  await click(); await step(45);
  await tap('Digit4'); await step(100);
  await tap('Digit1'); await step(5);
  await tap('Digit2'); await step(5);
  await tap('Backquote'); await step(5);
  const after = await evaluate(`(() => { const b = __fernweh.debug.traveller.body(); return { form: __fernweh.debug.traveller.form, x: b.x, z: b.z }; })()`);
  const w = await kit.animal(wolf);
  const seen = await evaluate(`({ unbound: !!${U}, hud: !!document.querySelector('#unbound-hud'), fetched: ${FETCHED}, search: location.search })`);
  control('1, 2 and 3 change no body', after.form === before.form && Math.hypot(after.x - before.x, after.z - before.z) < 0.5, `${before.form} before, ${after.form} after`);
  control('the left button hurts nothing', w?.alive && w.health > 0.99, `the wolf 9 m ahead: health ${w?.health?.toFixed(2)}`);
  control('4 cuts nothing', await kit.list() === 'none', await kit.list());
  control('there is no mode, no HUD of it, and none of its files was fetched', !seen.unbound && !seen.hud && seen.fetched.length === 0, `${seen.fetched.length} files`);
  claim('nothing was thrown or logged as an error', kit.errors().length === 0, kit.errors().slice(0, 2).join(' | ') || 'none');
}

// ---------------------------------------------------------------------------------------------
// 2. The mode, stepped by hand.
async function foundation(kit) {
  const { evaluate, tap, click, step, hold, key } = kit;
  const QUERY = `${BASE}&unbound=1&edits=keep`;
  console.log('\nWith ?unbound=1, stepped by hand');
  const from = kit.logs.length;
  await kit.open(QUERY);
  await step(30);
  await kit.stand();
  await step(40);
  await kit.clearHunters();
  // What happened, as the mode itself tells it: a listener that only writes down.
  await evaluate(`(() => { const S = ${S}; window.__told = []; for (const name of ['windup', 'strike', 'hurt', 'fallen', 'respawn', 'shift', 'cast', 'blast']) S.bus.on(name, (e) => __told.push({ name, tick: S.time.ticks, lands: e?.lands, hp: S.player.hp })); return true; })()`);
  const told = (name, since = 0) => evaluate(`__told.filter((e) => e.name === '${name}' && e.tick >= ${since})`);
  const ticks = () => evaluate(`${S}.time.ticks`);
  const combat = () => evaluate(`(() => { const c = ${U}.tracks.combat.check; return { last: c.last, swings: c.swings, foes: c.foes.map((f) => f.sp + ':' + f.phase) }; })()`);
  // The tracks' own numbers. A claim is held to what a track says of itself (how hard a wolf
  // bites, how long a spell warns), so a track may retune without this file changing; only the
  // owner's rules are numbers of this file's own (WARNING, below).
  const T = await evaluate(`(() => { const t = ${U}.tracks; return { FOES: t.combat.check.FOES, ATTACKS: t.combat.check.ATTACKS, SMITE: t.spells.check.SMITE, maxHp: ${S}.player.maxHp }; })()`);
  const WARNING = 0.4;      // s: nothing strikes the player without at least this much warning
  const whole = () => evaluate(`${S}.player.heal(1e6), true`);

  // ---- the mode is there, and says what its keys are
  const shown = await evaluate(`(() => { const hud = document.querySelector('#unbound-hud'); return { hud: hud?.dataset.shown, card: [...document.querySelectorAll('#unbound-keys .ub-card div')].map((d) => d.textContent), bar: !!document.querySelector('#unbound-health .ub-bar') }; })()`);
  claim('the mode is made, with its seven tracks', (await evaluate(`Object.keys(${U}.tracks).join(' ')`)) === 'controls combat spells fx world beasts living');
  claim('its HUD is shown in play: a health bar and the key card', shown.hud === '1' && shown.bar && shown.card.length >= 6, `${shown.card.length} keys on the card`);
  const card = await evaluate(`${S}.keys.card()`);
  const codes = await evaluate(`[...${S}.keys.verbs.values()].flatMap((v) => v.codes)`);
  const keymap = await import(pathToFileURL(join(HERE, '../src/unbound/keymap.js')).href);
  const reserved = Object.values(keymap.RESERVED).flat();
  claim('no key does two things: every verb has keys of its own, none of them the game\'s', new Set(codes).size === codes.length && codes.every((c) => !(c in keymap.BASE)), card.map((k) => `${k.keys} ${k.verb}`).join(', '));
  claim('no key is kept for two tracks, and none kept is the game\'s own', new Set(reserved).size === reserved.length && reserved.every((c) => !(c in keymap.BASE)), `${reserved.length} kept`);
  const refused = await evaluate(`(() => { const k = ${S}.keys, out = []; for (const [verb, how] of [['a', { codes: ['KeyW'], owner: 'controls', says: '' }], ['b', { codes: ['Digit4'], owner: 'spells', says: '' }], ['c', { codes: ['KeyO'], owner: 'combat', says: '' }]]) { try { k.bind(verb, how); out.push('taken'); } catch (e) { out.push('refused'); } } return out; })()`);
  control('a verb cannot be given the game\'s own key, a key another verb has, or another track\'s key', refused.every((r) => r === 'refused'), refused.join(', '));
  await tap('Backquote'); await step(2);
  const hidden = await evaluate(`document.querySelectorAll('#unbound-keys .ub-card').length`);
  await tap('Backquote'); await step(2);
  claim('` hides the key card and shows it again', hidden === 0 && (await evaluate(`document.querySelectorAll('#unbound-keys .ub-card').length`)) === 1);

  // ---- what a frame is drawn with
  // What the renderer is handed each frame is written down (read only), and three tracks are
  // each given something to feed a shader, in the ways a track might write it. A track that has
  // a view hook of its own keeps it: the check's is run after it, what the track itself fed is
  // kept, and the hook is put back as it was when the check is done with it.
  await evaluate(`(() => { const r = __fernweh.debug.renderer, draw = r.render; r.render = function (p) { window.__pic = p; return draw.call(this, p); }; return true; })()`);
  await evaluate(`(() => {
    const t = ${U}.tracks, was = new Map();
    window.__feed = (fns) => { for (const [n, fn] of Object.entries(fns)) {
      if (!was.has(n)) was.set(n, t[n].view);
      const own = was.get(n);
      t[n].view = !own ? fn : (p, a, dt) => { own.call(t[n], p, a, dt); const u = p.uniforms, f = p.final; fn(p); p.uniforms = { ...u, ...p.uniforms }; p.final = { ...f, ...p.final }; };
    } return true; };
    window.__unfeed = () => { for (const [n, own] of was) { if (own) t[n].view = own; else delete t[n].view; } was.clear(); return true; };
    window.__three = {
      world: (p) => { p.uniforms = { uCheckWorld: 1 }; p.final = { uCheckLast: 4 }; },
      beasts: (p) => { Object.assign(p.uniforms, { uCheckBeasts: 2 }); },
      living: (p) => { p.uniforms = { uCheckLiving: 3 }; },
    };
    return __feed(__three); })()`);
  await step(1);
  const fed = await evaluate(`({ uniforms: { ...__pic.uniforms }, final: { ...__pic.final } })`);
  claim('three tracks each feed a shader a value of their own, and every one reaches the renderer', fed.uniforms.uCheckWorld === 1 && fed.uniforms.uCheckBeasts === 2 && fed.uniforms.uCheckLiving === 3 && fed.final.uCheckLast === 4, JSON.stringify(fed));
  const bare = await evaluate(`(() => { const p = { uniforms: {}, final: {} }; for (const n of ['world', 'beasts', 'living']) __three[n](p); return { ...p.uniforms }; })()`);
  control('the same three run one after another on one bag, with nothing between them, leave only the last one\'s', bare.uCheckWorld === undefined && bare.uCheckBeasts === undefined && bare.uCheckLiving === 3, JSON.stringify(bare));

  const picNow = () => evaluate(`({ mode: __fernweh.info().mode, shown: document.querySelector('#unbound-hud').dataset.shown, playing: __pic.playing, wizard: !!__pic.wanderer, fed: __pic.uniforms?.uCheckLiving ?? null })`);
  await tap('KeyP'); await step(2);
  const inPhoto = await picNow();
  await tap('KeyP'); await step(2);
  const outOfIt = await picNow();
  claim('a photograph has none of the HUD in it, and play has it back', inPhoto.mode === 'photo' && inPhoto.shown === '0' && outOfIt.mode === 'fly' && outOfIt.shown === '1', `in the ${inPhoto.mode}: ${inPhoto.shown === '1' ? 'shown' : 'away'}; back in play: ${outOfIt.shown === '1' ? 'shown' : 'away'}`);
  control('on hooves there is no wizard in the photograph', inPhoto.mode === 'photo' && !inPhoto.wizard, `wizard in the picture: ${inPhoto.wizard}`);
  await tap('Digit3'); await step(20);
  await tap('KeyP'); await step(2);
  const wizardPhoto = await picNow();
  await kit.shot('photo-wizard');
  await tap('KeyP'); await step(2);
  claim('a photograph of the wizard on foot has the wizard in it, and what the tracks feed their shaders', wizardPhoto.mode === 'photo' && wizardPhoto.playing === false && wizardPhoto.wizard && wizardPhoto.fed === 3, `mode ${wizardPhoto.mode}, wizard in the picture: ${wizardPhoto.wizard}, a track's value: ${wizardPhoto.fed}`);
  await evaluate(`__unfeed()`);
  await tap('Digit2'); await step(20);

  // ---- the three bodies
  console.log('  The three bodies');
  let a = await kit.me();
  await tap('Backslash'); await step(2);
  control('a key that is nobody\'s changes no body', (await kit.me()).form === a.form && (await kit.me()).shifts === a.shifts, a.form);
  await tap('Digit2'); await step(2);
  control('the key of the body you are in changes nothing', (await kit.me()).shifts === a.shifts, `on hooves, 2: ${(await kit.me()).shifts} changes`);
  await tap('Digit3'); await step(1);
  let b = await kit.me();
  claim('3: the wizard is on foot within one tick, where the horse stood', b.form === 'wizard' && Math.hypot(b.x - a.x, b.z - a.z) < 0.5, `${b.form}, ${r1(Math.hypot(b.x - a.x, b.z - a.z))} m off`);
  await hold('KeyW', 30);
  let c = await kit.me();
  claim('and answers the hands within a quarter of a second (W, 30 ticks: it has walked)', Math.hypot(c.x - b.x, c.z - b.z) > 0.3, `${r1(Math.hypot(c.x - b.x, c.z - b.z))} m`);
  await step(20);
  a = await kit.me();
  await tap('Digit2'); await step(1);
  b = await kit.me();
  claim('2: the horse within one tick', b.form === 'horse' && Math.hypot(b.x - a.x, b.z - a.z) < 0.5, b.form);
  await hold('KeyW', 30);
  c = await kit.me();
  claim('and answers the hands within a quarter of a second (W, 30 ticks: it is moving)', c.speed > 0.5, `${r1(c.speed)} m/s`);
  await tap('Digit1'); await step(1);
  b = await kit.me();
  claim('1: the bird within one tick', b.form === 'bird', b.form);
  await hold('KeyD', 30);
  c = await kit.me();
  claim('and answers the hands within a quarter of a second (D, 30 ticks: it has banked or turned)', Math.abs(c.roll) > 0.03 || Math.abs(c.yaw - b.yaw) > 0.01, `roll ${c.roll.toFixed(2)}, turned ${(c.yaw - b.yaw).toFixed(3)}`);
  await step(150);
  a = await kit.me();
  await tap('Digit3'); await step(1);
  b = await kit.me();
  claim('3 in the air: the wizard is where the bird was, not on the ground under it', b.form === 'wizard' && a.clear > 4 && b.clear > a.clear - 4, `the bird ${r1(a.clear)} m up, the wizard ${r1(b.clear)} m up`);
  let down = 0;
  for (; down < 2400 && (await kit.me()).clear > 0.05; down += 20) await step(20);
  const legs = await evaluate(`${S}.player.legs?.man.state.anim`);
  b = await kit.me();
  await hold('KeyW', 30);
  c = await kit.me();
  claim('and comes down on its feet, walking as it lands', b.clear <= 0.05 && legs !== 'hurt' && Math.hypot(c.x - b.x, c.z - b.z) > 0.3, `down in ${r1(down / 120)} s, ${legs}, then ${r1(Math.hypot(c.x - b.x, c.z - b.z))} m in 30 ticks`);
  // The sea: there the bodies rest, bar the game's own way out of it.
  await kit.wing({ x: 2670, z: 700, heading: 0 }, 6, 30); await step(2);
  await tap('Digit3');
  let wet = 0;
  for (; wet < 1200 && (await kit.me()).form !== 'dolphin'; wet += 20) await step(20);
  a = await kit.me();
  await tap('Digit2'); await step(4);
  await tap('Digit3'); await step(4);
  b = await kit.me();
  control('in the sea 2 and 3 change no body', a.form === 'dolphin' && b.form === 'dolphin' && b.shifts === a.shifts, `a wizard let fall into the bay is a ${a.form} ${r1(wet / 120)} s later, and after 2 and 3 a ${b.form}`);
  const spellsVisible = () => evaluate(`document.querySelector('#unbound-spells').getClientRects().length > 0`);
  claim('the dolphin sees how to fly again and no unavailable spells', !(await spellsVisible()) && await evaluate(`document.querySelector('.ub-card').innerText.includes('Surface and fly')`));
  await tap('Digit1');
  let out = 0;
  for (; out < 1800 && (await kit.me()).form !== 'bird'; out += 20) await step(20);
  claim('and 1 leaves the sea on the wing', (await kit.me()).form === 'bird', `${r1(out / 120)} s`);
  claim('the spells return on the wing', await spellsVisible());
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');

  // ---- the wizard's bolt
  console.log('  The wizard on foot');
  await kit.stand(); await step(20);
  await kit.clearHunters();
  await tap('Digit3'); await step(40);
  const A = T.ATTACKS;
  const beyond = { wizard: (A.wizard?.range ?? 70) + 130, horse: ((A.horse?.ahead ?? 2.6) + (A.horse?.radius ?? 4.6)) * 4 + 12, bird: (A.bird?.range ?? 15) * 10 };
  let far = await kit.ahead('wolf', beyond.wizard);
  await step(10);
  await click(); await step(3);
  let saw = await combat(), w = await kit.animal(far);
  control(`a bolt at a wolf ${Math.round(beyond.wizard)} m off takes nothing from it`, saw.last?.form === 'wizard' && saw.last.hits === 0 && w.health > 0.99, `${saw.last?.hits} hit, its health ${w.health.toFixed(2)}`);
  await kit.gone(far);
  let wolf = await kit.ahead('wolf', 9);
  await step(10);
  await step(90);
  control('with the button not pressed the wolf 9 m ahead of the wizard loses nothing', (await kit.animal(wolf))?.health > 0.99, `its health ${(await kit.animal(wolf))?.health?.toFixed(2)} after 100 ticks`);
  let n = 0;
  for (; n < 12 && (await kit.animal(wolf))?.alive; n++) { await click(); await step(Math.round((A.wizard?.cool ?? 0.34) * 120) + 5); }
  w = await kit.animal(wolf);
  claim('the wizard kills a wolf with the left button', w && !w.alive, `${n} bolts`);

  // ---- what comes for the player
  console.log('  What comes for you');
  for (const sp of ['wolf', 'bear']) {
    const harm = T.FOES[sp].hit, warn = Math.max(WARNING, T.FOES[sp].windup - 0.06);
    await kit.clearHunters();
    await whole();
    let t0 = await ticks();
    const id = await kit.ahead(sp, 12);
    let hurtAt = null, windAt = null, hpAtWind = null, animAtWind = null;
    for (let i = 0; i < 300 && hurtAt === null; i++) {
      await step(4);
      const wind = (await told('windup', t0))[0], hurt = (await told('hurt', t0))[0];
      if (wind && windAt === null) { windAt = wind.tick; hpAtWind = wind.hp; await step(8); animAtWind = (await kit.animal(id)).anim; if (sp === 'bear') await kit.shot('bear-winds-up'); }
      if (hurt) hurtAt = hurt.tick;
    }
    const me = await kit.me();
    claim(`a ${sp} comes for the wizard and warns before it strikes`, windAt !== null && hurtAt !== null && (hurtAt - windAt) / 120 >= warn && hpAtWind === T.maxHp, `${animAtWind}, ${r1(((hurtAt ?? 0) - (windAt ?? 0)) / 120 * 100) / 100} s of warning (it says ${T.FOES[sp].windup} s; never under ${WARNING} s), health ${hpAtWind} through it`);
    claim(`and its strike takes health`, harm > 0 && Math.abs(T.maxHp - me.hp - harm) < 1.5, `${r1(T.maxHp - me.hp)} taken (it says ${harm})`);
    // The same again, and this time the player leaves while it winds up.
    await kit.gone(id);
    await kit.clearHunters();
    await whole();
    await kit.stand(); await step(10);
    await tap('Digit3'); await step(30);
    t0 = await ticks();
    const again = await kit.ahead(sp, 12);
    let struck = null;
    for (let i = 0; i < 300 && !struck; i++) {
      await step(4);
      if ((await told('windup', t0)).length && !(await told('strike', t0)).length) { await key('KeyS', true); await key('ShiftLeft', true); }
      struck = (await told('strike', t0))[0] ?? null;
    }
    await key('KeyS', false); await key('ShiftLeft', false);
    control(`the ${sp}'s strike misses a wizard who ran from it during the warning (S and Shift)`, struck && struck.lands === false && (await kit.me()).hp === T.maxHp, `lands: ${struck?.lands}, health ${(await kit.me()).hp}`);
    await kit.gone(again);
    await kit.stand(); await step(10);
    await tap('Digit3'); await step(30);
  }

  // On hooves the same wolf: it warns, and its strike takes health.
  {
    const harm = T.FOES.wolf.hit, warn = Math.max(WARNING, T.FOES.wolf.windup - 0.06);
    await kit.clearHunters();
    await kit.stand(); await step(30);
    await whole();
    const t0 = await ticks(), form = (await kit.me()).form;
    const id = await kit.ahead('wolf', 12);
    let hurtAt = null, windAt = null;
    for (let i = 0; i < 300 && hurtAt === null; i++) {
      await step(4);
      const wind = (await told('windup', t0))[0], hurt = (await told('hurt', t0))[0];
      if (wind && windAt === null) windAt = wind.tick;
      if (hurt) hurtAt = hurt.tick;
    }
    const me = await kit.me();
    claim('a wolf comes for the horse too, warns, and its strike takes health', form === 'horse' && me.form === 'horse' && windAt !== null && hurtAt !== null && (hurtAt - windAt) / 120 >= warn && Math.abs(T.maxHp - me.hp - harm) < 1.5, `on the ${form}: ${r1(((hurtAt ?? 0) - (windAt ?? 0)) / 120 * 100) / 100} s of warning, ${r1(T.maxHp - me.hp)} taken (it says ${harm})`);
    await kit.gone(id);
  }

  // ---- what the calm game would have carried you off for
  // A stampede, a stoop, a fire stood in: the calm game seizes the traveller for these, with none
  // of Unbound's warnings. Here the game is told to seize, as its living world tells it.
  {
    await kit.clearHunters();
    await whole();
    await step(200);
    const seized = await evaluate(`import('/src/unbound/services/player.js').then((m) => m.PLAYER.seized)`);
    const t0 = await ticks();
    await evaluate(`__fernweh.debug.traveller.seize('fire'), true`); await step(2);
    const wounded = await kit.me();
    control(`a seizing at full health does take health (${seized}), and carries nobody off`, T.maxHp - wounded.hp === seized && wounded.alive && !(await evaluate(`!!__fernweh.debug.traveller.caught`)), `${T.maxHp - wounded.hp} taken`);
    await step(200);
    await evaluate(`(() => { ${S}.player.combatant.hp = ${Math.min(10, seized - 1)}; return true; })()`);
    await evaluate(`__fernweh.debug.traveller.seize('fire'), true`); await step(2);
    const left = await kit.me();
    claim('with less health left than a seizing takes, it leaves the last of it: nothing unwarned kills', left.alive && left.hp === 1 && left.fallen === null && (await told('fallen', t0)).length === 0, `health ${Math.min(10, seized - 1)} before, ${left.hp} after, ${left.alive ? 'standing' : 'fallen'}`);
    await whole();
    await step(200);
  }

  // ---- the horse
  console.log('  The horse');
  await kit.stand(); await step(30);
  await kit.clearHunters();
  far = await kit.ahead('wolf', beyond.horse);
  await step(10);
  await click(); await step(3);
  saw = await combat(); w = await kit.animal(far);
  control(`the hooves at a wolf ${Math.round(beyond.horse)} m off take nothing from it`, saw.last?.form === 'horse' && saw.last.hits === 0 && w.health > 0.99, `${saw.last?.hits} hit, its health ${w.health.toFixed(2)}`);
  await kit.gone(far);
  wolf = await kit.ahead('wolf', 3.2);
  await step(10);
  await step(74);
  control('with the button not pressed the wolf beside the horse loses nothing', (await kit.animal(wolf))?.health > 0.99, `its health ${(await kit.animal(wolf))?.health?.toFixed(2)} after 84 ticks`);
  n = 0;
  for (let i = 0; i < 60 && (await kit.animal(wolf))?.alive; i++) {
    if ((await kit.animal(wolf)).far < 6) { await click(); n++; await step(74); } else await step(12);
  }
  w = await kit.animal(wolf);
  claim('the horse kills a wolf with the left button', w && !w.alive, `${n} blows of the hooves`);

  // ---- the bird
  console.log('  The bird');
  await kit.clearHunters();
  await kit.wing(); await step(2);
  far = await kit.ahead('wolf', beyond.bird);
  await step(9);
  await click(); await step(2);
  saw = await combat(); w = await kit.animal(far);
  control(`the talons at a wolf ${Math.round(beyond.bird)} m off take nothing from it`, saw.last?.form === 'bird' && saw.last.hits === 0 && w.health > 0.99, `${saw.last?.hits} hit, its health ${w.health.toFixed(2)}`);
  await kit.gone(far);
  await kit.wing(); await step(2);
  wolf = await kit.ahead('wolf', 13);
  await step(9);
  // A pass: the bird is put back low over the place with the wolf 10 m ahead of it, and strikes
  // with the button, or does not. (Its talons reach 15 m and a little to each side of its beak:
  // from level flight higher than some 8 m they do not reach the ground. docs/unbound.md says so.)
  const pass = async (strike) => {
    await kit.wing(); await step(1);
    await evaluate(`(() => { const l = __fernweh.debug.living.life, c = l.creatures.find((o) => o.id === ${wolf}), b = __fernweh.debug.traveller.body(); c.x = b.x + Math.sin(b.yaw) * 10; c.z = b.z - Math.cos(b.yaw) * 10; c.px = c.x; c.pz = c.z; return true; })()`);
    await step(1);
    if (strike) await click();
    await step(60);
  };
  await pass(false);
  control('a pass with the button not pressed takes nothing from the wolf', (await kit.animal(wolf))?.health > 0.99, `its health ${(await kit.animal(wolf))?.health?.toFixed(2)}`);
  n = 0;
  for (; n < 10 && (await kit.animal(wolf))?.alive; n++) await pass(true);
  w = await kit.animal(wolf);
  claim('the bird kills a wolf with the left button (each pass begun low, the wolf 10 m ahead)', w && !w.alive, `${n} passes`);
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');

  // ---- falling and rising
  console.log('  Falling and rising');
  await kit.stand(); await step(10);
  await kit.clearHunters();
  await tap('Digit3'); await step(30);
  await evaluate(`(() => { const c = ${S}.player.combatant; c.hp = ${Math.min(3, T.FOES.wolf.hit * 0.5)}; return true; })()`);
  let t0 = await ticks();
  const killer = await kit.ahead('wolf', 8);
  let fell = null;
  for (let i = 0; i < 300 && !fell; i++) { await step(4); fell = (await told('fallen', t0))[0] ?? null; }
  const lying = await kit.me();
  await step(40);
  await kit.shot('fallen');
  let rose = null;
  for (let i = 0; i < 200 && !rose; i++) { await step(4); rose = (await told('respawn', t0))[0] ?? null; }
  const up = await kit.me();
  claim('health gone, the player falls', fell && !lying.alive && lying.fallen !== null, `health ${lying.hp}`);
  claim('and rises again whole, and safe for a moment', rose && up.alive && up.hp === T.maxHp && up.safe, `${r1(((rose?.tick ?? 0) - (fell?.tick ?? 0)) / 120)} s later, as the ${up.form}, health ${up.hp}`);
  await kit.gone(killer);

  await step(620);      // the peace after rising, let pass

  // ---- Smite
  console.log('  Smite');
  await kit.stand(); await step(20);
  await kit.clearHunters();
  await tap('Digit3'); await step(60);
  const look = await evaluate(`${S}.terrain.look()`);
  const h0 = (await evaluate(`${S}.terrain.query([[${look.at[0]}, ${look.at[1]}]])`))[0];
  const R = T.SMITE.crater.r, RIM = T.SMITE.crater.rim ?? 0;
  const lip = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dz]) => [look.at[0] + dx * R * 1.05, look.at[1] + dz * R * 1.05]);
  const lip0 = await evaluate(`${S}.terrain.query(${JSON.stringify(lip)})`);
  const stood = await kit.at('wolf', look.at[0] + 2, look.at[1]);
  await step(9);
  const list0 = await kit.list();
  await kit.shot('smite-before');
  const warnTicks = Math.round(T.SMITE.warn * 120), landsIn = warnTicks + 80;
  t0 = await ticks();
  await tap('Digit4'); await step(6);
  const pending = await evaluate(`!!${U}.tracks.spells.check.pending`);
  claim('4: a warning first. A moment after the key nothing is cut and nothing is dead', T.SMITE.warn >= WARNING && pending && await kit.list() === list0 && (await kit.animal(stood)).alive, `pending, ${list0}; it says ${T.SMITE.warn} s of warning (never under ${WARNING} s)`);
  await kit.shot('smite-warning');
  await step(warnTicks - 16);
  const before = await kit.animal(stood);
  await step(12);
  await kit.shot('smite-lands');
  await step(24);
  await kit.shot('smite-blast');
  await step(50);
  let last = await evaluate(`${U}.tracks.spells.check.last`);
  const h1 = (await evaluate(`${S}.terrain.query([[${look.at[0]}, ${look.at[1]}]])`))[0];
  w = await kit.animal(stood);
  claim('then the land is cut: a crater where the eye looked', last?.cut && /crater/.test(await kit.list()) && h0 - h1 > T.SMITE.crater.deep * 0.5, `the ground there ${r1(h0)} m before, ${r1(h1)} m after`);
  claim('and what stood there is dead and thrown', w && !w.alive && last.killed >= 1 && Math.hypot(w.x - before.x, w.z - before.z) > 3, `thrown ${r1(Math.hypot(w.x - before.x, w.z - before.z))} m`);
  await step(200);
  for (let i = 0; i < 80 && !(await evaluate(SETTLED)); i++) await step(1);
  await kit.shot('smite-after');
  // One height asked of land() is not the land the player sees. Every store of it is asked too.
  const stores = await evaluate(STORES(look.at[0], look.at[1], R));
  const off = stores.filter((p) => p.missing || Math.abs(p.held - p.cut) > 0.05);
  const worst = stores.reduce((m, p) => (p.missing ? m : Math.max(m, Math.abs(p.held - p.cut))), 0);
  claim('the land as it is drawn and as it is walked on is the land as cut, from the crater\'s middle out past its rim', stores.length === 42 && off.length === 0, off.length ? `${off.length} of ${stores.length} samples differ, the worst by ${r1(worst)} m (${off.slice(0, 3).map((p) => `${p.store} at ${p.q} r: ${p.missing ? 'not held' : `${r1(p.held)} m held, ${r1(p.cut)} m cut`}`).join('; ')})` : `${stores.length} samples of the drawn level and the walked window, the worst ${Math.round(worst * 1000) / 1000} m out`);
  const lip1 = await evaluate(`${S}.terrain.query(${JSON.stringify(lip)})`);
  const raised = lip1.reduce((sum, h, i) => sum + h - lip0[i], 0) / lip.length;
  claim('and its rim stands above the ground that was there', RIM > 0 && raised > RIM * 0.5, `${r1(raised)} m higher on four sides (it says a rim of ${RIM} m)`);
  await tap('KeyU'); await step(6);
  const h2 = (await evaluate(`${S}.terrain.query([[${look.at[0]}, ${look.at[1]}]])`))[0];
  claim('U takes the crater back', await kit.list() === list0 && Math.abs(h2 - h0) < 0.5, `${await kit.list()}, the ground ${r1(h2)} m`);

  // A cut is weighed while its warning is shown and dug when the blow lands. If the land is
  // changed in between, the weighing is of land that is no longer there. Here another cut lands
  // under the Smite during its warning (set by the page's handle: it is the scene, not the thing
  // judged), deep enough that the Smite as first weighed would dig through to the sea.
  {
    const DRY = await evaluate(`import('/src/world/cleave.js').then((m) => m.CRATER.dry)`);
    const at = `[${look.at[0]}, ${look.at[1]}]`, under = h0 - DRY - T.SMITE.crater.deep * 0.4;
    const middle = async () => (await evaluate(`${S}.terrain.query([${at}])`))[0];
    const back = async () => { for (let i = 0; i < 4 && await kit.list() !== list0; i++) await evaluate(`(${S}.terrain.undo(), true)`); await step(6); };
    await tap('Digit4'); await step(6);
    const first = await evaluate(`${S}.terrain.dig({ at: ${at}, r: ${R}, deep: ${under}, rim: 0 }).ok`);
    const between = await middle();
    await step(landsIn);
    const struck = await evaluate(`${U}.tracks.spells.check.last`), floor = await middle();
    claim('a crater weighed before another cut landed under it is weighed again as it is dug: its floor stays out of the sea', first && between - DRY < T.SMITE.crater.deep && floor >= DRY - 0.05 && (struck.cut ? floor < between - 0.5 : /sea/i.test(struck.why ?? '')), `the ground ${r1(between)} m when the blow landed, ${r1(floor)} m after it (${struck.cut ? 'cut' : `refused: ${struck.why}`}); the dry line is ${DRY} m`);
    await back();
    const stale = await evaluate(`(async () => { const t = ${S}.terrain, m = await import('/src/world/edits.js'); const plan = t.planCrater({ at: ${at}, r: ${R}, deep: ${T.SMITE.crater.deep}, rim: ${RIM} }); t.dig({ at: ${at}, r: ${R}, deep: ${under}, rim: 0 }); m.edits.cast([plan.crater]); return t.query([${at}])[0]; })()`);
    control('the same crater dug as it was first weighed goes through to the sea', stale < DRY - 1, `its floor at ${r1(stale)} m`);
    await back();
    await kit.stand(); await step(20);
    await tap('Digit3'); await step(60);
  }

  // And once more, to leave one in the land for the page that is loaded next.
  await tap('Digit4'); await step(landsIn);
  last = await evaluate(`${U}.tracks.spells.check.last`);
  const kept = last?.cut ? last.at : null;
  const keptH = kept ? (await evaluate(`${S}.terrain.query([[${kept[0]}, ${kept[2]}]])`))[0] : null;

  // The sky.
  await tap('Digit1'); await step(2);
  await hold('KeyW', 220);
  const sky = await evaluate(`${S}.terrain.look().kind`);
  const casts = await evaluate(`${U}.tracks.spells.check.casts`), listSky = await kit.list();
  await tap('Digit4'); await step(90);
  control('cast at the sky, nothing is cast and nothing is cut', sky === 'sky' && (await evaluate(`${U}.tracks.spells.check.casts`)) === casts && await kit.list() === listSky, `looking at the ${sky}`);

  // ---- a blow that falls far off
  // From high on the wing the eye meets the ground a long way ahead: farther than the animals
  // about the player are kept as things that can be hit (the combat service keeps those near).
  {
    await kit.clearHunters();
    let met = null, off = 0;
    for (const pitch of [-0.26, -0.2, -0.3, -0.16, -0.36, -0.12]) {
      await evaluate(`(() => { const land = __fernweh.debug.land; __fernweh.teleport({ x: ${PLAIN.x}, y: Math.max(land.heightAt(${PLAIN.x}, ${PLAIN.z}), 0) + 190, z: ${PLAIN.z}, yaw: ${PLAIN.heading}, pitch: ${pitch}, speed: 32 }); return true; })()`);
      await step(30);
      const seen = await evaluate(`${S}.terrain.look()`), me = await kit.me();
      off = seen.at ? Math.hypot(seen.at[0] - me.x, seen.at[1] - me.z) : 0;
      if (seen.kind === 'land' && off > 620 && off < 1700) { met = seen; break; }
    }
    if (claim('from high on the wing the eye meets the land a long way off', !!met, `${Math.round(off)} m off`)) {
      const castsFar = await evaluate(`${U}.tracks.spells.check.casts`);
      await tap('Digit4'); await step(3);
      // Where the blow will fall is the spell's to say; a wolf is stood there, and another well clear of it.
      const at = await evaluate(`${U}.tracks.spells.check.pending?.at ?? null`), me = await kit.me();
      const gap = at ? Math.hypot(at[0] - me.x, at[2] - me.z) : 0;
      const there = at ? await kit.at('wolf', at[0] + 2, at[2]) : 0;
      const aside = at ? await kit.at('wolf', at[0] + T.SMITE.radius + 70, at[2]) : 0;
      await step(landsIn);
      const hit = await kit.animal(there), spared = await kit.animal(aside), cast = (await evaluate(`${U}.tracks.spells.check.casts`)) - castsFar;
      claim('Smite cast there kills what stands there, however far that is', cast === 1 && gap > 540 && hit && !hit.alive, `the blow ${Math.round(gap)} m from the bird; the wolf there: ${!hit ? 'none' : hit.alive ? `alive, health ${hit.health.toFixed(2)}` : 'dead'}`);
      control(`a wolf ${T.SMITE.radius + 70} m from the blow is not touched`, spared?.alive && spared.health > 0.99, `health ${spared?.health?.toFixed(2)}`);
      if (there) await kit.gone(there);
      if (aside) await kit.gone(aside);
    }
  }

  // ---- held ground
  console.log('  Held ground');
  const guard = await evaluate(`import('/src/world/edits.js').then((m) => { const land = __fernweh.debug.land, sp = __fernweh.debug.traveller.body(); const all = m.edits.guarded([sp.x - 4500, sp.z - 4500, sp.x + 4500, sp.z + 4500]).filter((g) => !g.above && g.r >= 90); return all.map((g) => ({ kind: g.kind, id: g.id, say: g.say, r: g.r, x: (g.a[0] + g.b[0]) / 2, z: (g.a[1] + g.b[1]) / 2 })); })`);
  let place = null;
  for (const g of guard) {
    await kit.stand({ x: g.x, z: g.z, heading: 0 }); await step(10);
    const me = await kit.me();
    if (Math.hypot(me.x - g.x, me.z - g.z) < 30 && (await evaluate(`__fernweh.debug.traveller.form`)) === 'human' && me.y > 3) { place = g; break; }
  }
  if (!claim('a held place on dry land is found to stand in', !!place, place ? `${place.kind} ${place.id}, held for ${place.r} m` : `${guard.length} guards, none on dry land`)) return;
  await kit.clearHunters();
  await tap('Digit3'); await step(60);
  const aim = await evaluate(`${S}.terrain.look()`);
  const heldThere = aim.at ? await evaluate(`${S}.terrain.held(${aim.at[0]}, ${aim.at[1]}, 39).map((g) => g.kind + ' ' + g.id)`) : [];
  const hh0 = aim.at ? (await evaluate(`${S}.terrain.query([[${aim.at[0]}, ${aim.at[1]}]])`))[0] : 0;
  const prey = aim.at ? await kit.at('wolf', aim.at[0] + 2, aim.at[1]) : 0;
  await step(9);
  const listHeld = await kit.list();
  await tap('Digit4'); await step(landsIn);
  last = await evaluate(`${U}.tracks.spells.check.last`);
  const shownWhy = await kit.said();
  const hh1 = aim.at ? (await evaluate(`${S}.terrain.query([[${aim.at[0]}, ${aim.at[1]}]])`))[0] : 0;
  w = await kit.animal(prey);
  claim('the same spell on held ground is refused, and the reason is on the screen', heldThere.length > 0 && last && last.cut === false && typeof last.why === 'string' && last.why.length > 3 && shownWhy === last.why, `held by ${heldThere[0]}: "${last?.why}"; at the foot of the picture: "${shownWhy}"`);
  claim('the held land is not changed', await kit.list() === listHeld && Math.abs(hh1 - hh0) < 0.05, `${listHeld}, the ground ${r1(hh0)} m and ${r1(hh1)} m`);
  claim('and what stood on it is struck all the same', w && !w.alive, `the wolf there: ${w?.alive ? 'alive' : 'dead'}`);
  await kit.shot('held-ground');
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');

  // ---- two tracks that feed a shader the same name are told so
  const SAID = /both feed picture\.uniforms\.uCheckSame/;
  const quiet = !kit.logs.slice(from).some((l) => SAID.test(l));
  await evaluate(`__feed({ world: (p) => { p.uniforms.uCheckSame = 1; }, living: (p) => { p.uniforms.uCheckSame = 2; } })`);
  await step(3);
  const sameSaid = kit.logs.slice(from).filter((l) => SAID.test(l)), sameGot = await evaluate(`__pic.uniforms?.uCheckSame ?? null`);
  await evaluate(`__unfeed()`);
  claim('one name fed by two tracks is said on the console, once, and the later of them reaches the shader', quiet && sameSaid.length === 1 && sameGot === 2, `${sameSaid.length} line: ${sameSaid[0] ?? 'nothing said'}`);

  // ---- the page loaded again
  console.log('  The page loaded again');
  await kit.open(QUERY);
  await step(10);
  const again = await kit.list();
  const keptNow = kept ? (await evaluate(`${U}.services.terrain.query([[${kept[0]}, ${kept[2]}]])`))[0] : null;
  claim('the crater left in the land is still there', !!kept && /crater/.test(again) && Math.abs(keptNow - keptH) < 0.5 && kept[1] - keptNow > T.SMITE.crater.deep * 0.5, kept ? `${again}; the ground there was ${r1(kept[1])} m, cut to ${r1(keptH)} m, now ${r1(keptNow)} m` : 'no crater was left');
}

// ---------------------------------------------------------------------------------------------
// 3. Live, from the title.
async function live(kit) {
  const { evaluate, waitFor, mouse, sleep } = kit;
  console.log('\nFrom the title, running at its own pace');
  const press = async (selector) => {
    const at = await evaluate(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await mouse('mouseMoved', at[0], at[1]);
    await mouse('mousePressed', at[0], at[1], 'left', 1);
    await mouse('mouseReleased', at[0], at[1], 'left', 0);
  };
  const ready = (what) => waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && document.querySelector('#begin')`, what, BOOT);
  // The two sandbox choices live on the free-flight title. The journey
  // starts on foot and keeps the shortcut hidden until the reunion.
  await kit.open(BASE + '&roam=1', { stepped: false });
  await ready('the title');
  const title = await evaluate(`({ begin: document.querySelector('#begin')?.textContent, unbound: document.querySelector('#unbound')?.textContent, shown: !document.querySelector('#unbound')?.hidden, first: document.querySelector('#title .ways button')?.id, mode: __fernweh.info().mode, fetched: ${FETCHED} })`);
  claim('the title offers Take wing, and Unbound beside it', title.begin === 'Take wing' && title.unbound === 'Unbound' && title.shown && title.first === 'begin' && title.mode === 'title');
  control('until it is chosen none of the mode is fetched', title.fetched.length === 0, `${title.fetched.length} files`);
  // An existing Take wing journal, on the same origin and seed. Use actual navigations throughout:
  // only a live page keeps tales on witnessing a story and flushes the chart when it goes away.
  await evaluate(`localStorage.setItem('fernweh:42:tales', JSON.stringify([{ title: 'Old flight', text: 'Before the storm.' }]));
    localStorage.setItem('fernweh:42:tales:burns', JSON.stringify(['1200,-200']));
    localStorage.setItem('fernweh:42:coast', JSON.stringify([['120,-20', 54.2]]))`);
  const journal = () => evaluate(`(() => {
    const { living, survey } = __fernweh.debug;
    return { stories: living.stories.map(s => s.title), burns: [...living.fire.scars],
      old: survey.samples.get('120,-20'), plain: survey.samples.get('-19,80') };
  })()`);
  const hasOld = j => j.stories.includes('Old flight') && j.burns.includes('1200,-200') && j.old === 54.2;
  const noOld = j => !j.stories.includes('Old flight') && !j.burns.includes('1200,-200') && j.old === undefined;
  await evaluate('window.__gone = true');
  await press('#unbound');
  await waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && __fernweh.info().mode === 'fly'`, 'the mode, begun', BOOT);
  await sleep(1500);
  const opened = await evaluate(`({ search: location.search, unbound: !!${U}, mode: __fernweh.info().mode, hud: document.querySelector('#unbound-hud')?.dataset.shown, tick: __fernweh.info().tick })`);
  claim('the Unbound button opens the mode, already in play', opened.unbound && opened.mode === 'fly' && opened.hud === '1' && opened.tick > 0, `${opened.search}`);
  claim('and keeps the rest of the address', ['seed=42', 'quality=1', 'time=11', 'unbound=1'].every((p) => opened.search.includes(p)), opened.search);
  control('Unbound does not inherit the old Take wing story, burn or chart', noOld(await journal()));
  await kit.shot('live-unbound');

  // The crater is kept where a world of Unbound's is kept: under its own key, by the page as a
  // player has it (nothing stepped, no ?edits=keep), and it is there when the page is loaded again.
  const KEY = 'fernweh:unbound:42:edits', SANDBOX = 'fernweh:sandbox:42:edits';
  const kept = () => evaluate(`({ unbound: localStorage.getItem('${KEY}'), sandbox: localStorage.getItem('${SANDBOX}') })`);
  const before = await kept();
  control('before anything is cut, nothing is kept for this world', before.unbound === null && before.sandbox === null && await kit.list() === 'none', `${before.unbound === null ? 'no' : 'a'} list kept, the land: ${await kit.list()}`);
  // Aim across a sample on the journal's 80 m grid. Both travellers will survey this same spot.
  const overlook = { x: -1515, z: 6371, heading: 3.4 };
  await kit.stand(overlook);
  const uncut = await evaluate('__fernweh.debug.living.habitat.height(-1520, 6400)');
  await sleep(600);
  await kit.tap('Digit3');
  await sleep(900);
  const spot = await evaluate(`${S}.terrain.look()`);
  const spotH = spot.at ? (await evaluate(`${S}.terrain.query([[${spot.at[0]}, ${spot.at[1]}]])`))[0] : 0;
  await kit.tap('Digit4');
  const struck = await waitFor(`(() => { const c = ${U}.tracks.spells.check; return c.last && !c.pending ? c.last : null; })()`, 'the Smite, landed', 20000).catch(() => null);
  const after = await kept();
  claim('a crater cut in play is kept under Unbound\'s own key, and not under the sandbox\'s', spot.kind === 'land' && struck?.cut && /"crater"/.test(after.unbound ?? '') && after.sandbox === null, `looking at the ${spot.kind}; cut: ${struck?.cut}; ${KEY}: ${after.unbound ? `${after.unbound.length} characters` : 'nothing'}; ${SANDBOX}: ${after.sandbox ? 'something' : 'nothing'}`);
  await waitFor(SETTLED, 'the survey to notice the cut');
  // A named story after the strike makes the game save the real burns from Smite.
  await evaluate(`${S}.game.recordTale({ title: 'The strike', text: 'A flash on the plain.' })`);
  await kit.tap('KeyJ');
  const cut = await journal();
  const scar = struck?.at && [struck.at[0], struck.at[2]].map(v => Math.floor(v / FIRE_CELL)).join(',');
  const hasCut = j => j.stories.includes('The strike') && j.burns.includes(scar) && Number.isFinite(j.plain) && j.plain === cut.plain;
  claim('the strike leaves a story, a burn at its centre and a lower sample on the chart', hasCut(cut) && uncut - cut.plain > 3, `cell ${scar}, ${r1(uncut)} m to ${cut.plain} m`);
  await kit.open(`${BASE}&unbound=1`, { stepped: false });
  await ready('the title, loaded again');
  const reloaded = await journal();
  claim('Unbound reloads its own story, burn and chart', hasCut(reloaded) && noOld(reloaded));
  const again = await kit.list();
  const againH = spot.at ? (await evaluate(`__fernweh.debug.land.query([[${spot.at[0]}, ${spot.at[1]}]], 4, true)[0].h`)) : 0;
  claim('loaded again, the world still has it', /crater/.test(again) && spotH - againH > 3, `${again}; the ground there ${r1(spotH)} m before the cut, ${r1(againH)} m now`);
  await kit.open(`${BASE}&sandbox`, { stepped: false });
  await ready('the title of the sandbox');
  const sandbox = await kit.list();
  const sandboxH = spot.at ? (await evaluate(`__fernweh.debug.land.query([[${spot.at[0]}, ${spot.at[1]}]], 4, true)[0].h`)) : 0;
  control('the sandbox\'s world of the same seed has no such crater', sandbox === 'none' && Math.abs(sandboxH - spotH) < 0.5, `${sandbox}; the ground there ${r1(sandboxH)} m`);

  // On an Unbound address, Take wing is the calm game.
  await kit.open(`${BASE}&unbound=1`, { stepped: false });
  await ready('the title of an Unbound address');
  await evaluate('window.__gone = true');
  await press('#begin');
  await waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && __fernweh.info().mode === 'fly'`, 'the calm game, begun', BOOT);
  const calm = await evaluate(`({ search: location.search, unbound: !!${U}, fetched: ${FETCHED}, hud: !!document.querySelector('#unbound-hud') })`);
  claim('on an Unbound address, Take wing opens the calm game: no mode, none of its files', !calm.unbound && !calm.hud && calm.fetched.length === 0 && !calm.search.includes('unbound') && calm.search.includes('seed=42'), calm.search);
  const returned = await journal();
  claim('Take wing still has its original journal', hasOld(returned));
  control('Take wing did not inherit the strike or its crater', !returned.stories.includes('The strike') && !returned.burns.includes(scar) && returned.plain !== cut.plain);

  // Survey the same place and witness a different fire in Take wing. Saving it must not change Unbound.
  await kit.stand(overlook);
  await evaluate(`(() => {
    const { living } = __fernweh.debug;
    living.fire.char(-1440, 6320);
    living.sifter.onStory({ title: 'West wind', text: 'Smoke on the ridge.', x: -1440, z: 6320, involvesPlayer: true });
  })()`);
  await kit.tap('KeyJ');
  const intact = await journal();
  claim('Take wing charts the original height at the crater site', Math.abs(intact.plain - uncut) < 0.1, `${intact.plain} m`);
  await kit.open(`${BASE}&unbound=1`, { stepped: false });
  const saved = await evaluate(`(() => {
    const read = k => JSON.parse(localStorage.getItem('fernweh:42:' + k) || '[]');
    return { stories: read('tales').map(s => s.title), burns: read('tales:burns'), plain: new Map(read('coast')).get('-19,80') };
  })()`);
  claim('Take wing saved the new story, burn and survey on its original keys', saved.stories.includes('West wind') && saved.burns.includes('-180,790') && saved.plain === intact.plain);
  const back = await journal();
  control('returning to Unbound keeps the strike and nothing from either Take wing flight', hasCut(back) && noOld(back) && !back.stories.includes('West wind') && !back.burns.includes('-180,790'));
}

// A phone held sideways. Unbound has no verbs for thumbs, so its button is not offered there.
// (The live section above is the control: with keys and a mouse the same title offers it.)
async function thumbs(kit) {
  const { evaluate, waitFor } = kit;
  console.log('\nIn the hand');
  await kit.open(BASE + '&roam=1', { stepped: false });
  await waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && document.querySelector('#begin')`, 'the title, in the hand', BOOT);
  const title = await evaluate(`({ coarse: matchMedia('(hover: none) and (pointer: coarse)').matches, begin: document.querySelector('#begin')?.textContent, hidden: document.querySelector('#unbound')?.hidden, seen: (() => { const r = document.querySelector('#unbound').getBoundingClientRect(); return r.width * r.height > 0; })(), mode: __fernweh.info().mode, fetched: ${FETCHED} })`);
  claim('where there are thumbs and no keys the title offers Take wing and not Unbound', title.coarse && title.begin === 'Take wing' && title.hidden === true && !title.seen && title.mode === 'title' && title.fetched.length === 0, `a touch screen: ${title.coarse}; the Unbound button: ${title.seen ? 'on the screen' : 'not offered'}`);
}

// With a companion there is no Unbound: the flag is read as unset. Judged on the module that
// reads it, since a page with ?room= would go looking for a relay.
async function coop() {
  console.log('\nWith a companion');
  const read = async (search, tag) => {
    globalThis.location = /** @type {any} */ ({ search });
    return import(`${pathToFileURL(join(HERE, '../src/world/edits.js')).href}?${tag}`);
  };
  const alone = await read('?unbound=1', 'alone'), shared = await read('?unbound=1&room=abc', 'shared');
  control('alone, ?unbound=1 is the mode', alone.UNBOUND === true && alone.SANDBOX === true);
  claim('with ?room= it is not: no mode, no sandbox powers', shared.UNBOUND === false && shared.SANDBOX === false);
}

// ---------------------------------------------------------------------------------------------
const server = await startServer({ quiet: true });
try {
  if (!only || only === 'foundation') {
    spliced();
    await coop();
    await withPage({ width: W, height: H }, async (page) => {
      const kit = kitFor(server, page);
      await plain(kit);
      await foundation(kit);
    });
  }
  if (only === 'live' || (!skipLive && (!only || only === 'foundation'))) {
    await withPage({ width: W, height: H }, async (page) => { await live(kitFor(server, page)); });
    await withPage({ width: 852, height: 393, scale: 2, mobile: true }, async (page) => { await thumbs(kitFor(server, page)); });
  }
  // 4. Each track's own.
  const dir = join(HERE, 'unbound');
  const theirs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort() : [];
  for (const file of theirs) {
    const name = file.replace(/\.mjs$/, '');
    if (only && only !== name) continue;
    console.log(`\nTrack: ${name}`);
    const check = (await import(pathToFileURL(join(dir, file)).href)).default;
    await withPage({ width: W, height: H }, async (page) => { await check(kitFor(server, page)); });
  }
} catch (e) {
  claim(`the check ran to its end`, false, String(e?.message ?? e).split('\n')[0]);
} finally {
  await server.close();
}

console.log(`\n${claims - failures.length} of ${claims} claims hold${failures.length ? `; ${failures.length} do not:\n  ${failures.join('\n  ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
