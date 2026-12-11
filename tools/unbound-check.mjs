// Unbound (docs/unbound.md), judged in the running game with the keys and the mouse themselves,
// on seed 42.
//   node tools/unbound-check.mjs [--out out/unbound-check] [--only foundation|<track>] [--skip-live]
//
// Every claim is proved by real input: a key or a button sent to the browser as a hand would
// send it (CDP Input.dispatchKeyEvent / dispatchMouseEvent). The page's own handles
// (window.__fernweh) are used to set a scene (stand here, put a wolf there, take the wolves
// away) and to read what happened, never to do the thing being judged. Each claim is set beside
// a control that must come out the other way where there is one, and a control that does not
// is itself a failure: the judge could not have seen the claim fail. One line to a claim.
//
// 1. Without ?unbound, stepped by hand. The control for all the rest: the same scene and the
//    same keys and clicks change nothing, and none of the mode's files is fetched.
// 2. With ?unbound=1, stepped by hand, so that times are exact.
//    - The keys: no key does two things, and a verb cannot be given a key that is taken.
//    - The three bodies: 1, 2 and 3 change body within a tick, on the ground and in the air, and
//      the new body answers the hands within a quarter of a second.
//      Control: in the sea 2 and 3 change nothing, and 1 leaves it on the wing.
//    - Each body kills a wolf with its own attack. Control: the same attack at a wolf out of
//      reach takes nothing from it.
//    - A wolf and a bear each warn before they strike, and the strike takes health. Control: the
//      same strike at a player who left during the warning takes none.
//    - Health gone, the player falls, and rises again whole.
//    - Smite: a warning first, then a crater in the land, and what stood there dead and thrown.
//      U takes the crater back. Control: cast at the sky, nothing is cast.
//    - Held ground: the same spell on a guarded place is refused with the reason, the land is
//      not changed, and what stood there is still struck. Control: the cast on open ground was cut.
//    - The page loaded again: the crater is still in the land.
// 3. Live pages, from the title: the Unbound button opens the mode and keeps the rest of the
//    address; on an Unbound address, Take wing opens the calm game without the mode.
// 4. Each track's own check, if it has one: tools/unbound/<track>.mjs, `export default async (kit) => {}`.
import { writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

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
  const hudNow = () => evaluate(`({ mode: __fernweh.info().mode, shown: document.querySelector('#unbound-hud').dataset.shown })`);
  await tap('KeyP'); await step(2);
  const inPhoto = await hudNow();
  await tap('KeyP'); await step(2);
  const outOfIt = await hudNow();
  claim('a photograph has none of the HUD in it, and play has it back', inPhoto.mode === 'photo' && inPhoto.shown === '0' && outOfIt.mode === 'fly' && outOfIt.shown === '1', `in the ${inPhoto.mode}: ${inPhoto.shown === '1' ? 'shown' : 'away'}; back in play: ${outOfIt.shown === '1' ? 'shown' : 'away'}`);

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
  await tap('Digit1');
  let out = 0;
  for (; out < 1800 && (await kit.me()).form !== 'bird'; out += 20) await step(20);
  claim('and 1 leaves the sea on the wing', (await kit.me()).form === 'bird', `${r1(out / 120)} s`);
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
  n = 0;
  for (; n < 10 && (await kit.animal(wolf))?.alive; n++) {
    // A pass: the bird is put back low over the place with the wolf ahead of it, and strikes with the button.
    await kit.wing(); await step(1);
    await evaluate(`(() => { const l = __fernweh.debug.living.life, c = l.creatures.find((o) => o.id === ${wolf}), b = __fernweh.debug.traveller.body(); c.x = b.x + Math.sin(b.yaw) * 10; c.z = b.z - Math.cos(b.yaw) * 10; c.px = c.x; c.pz = c.z; return true; })()`);
    await step(1);
    await click(); await step(60);
  }
  w = await kit.animal(wolf);
  claim('the bird kills a wolf with the left button', w && !w.alive, `${n} passes`);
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
  await kit.shot('smite-after');
  await tap('KeyU'); await step(6);
  const h2 = (await evaluate(`${S}.terrain.query([[${look.at[0]}, ${look.at[1]}]])`))[0];
  claim('U takes the crater back', await kit.list() === list0 && Math.abs(h2 - h0) < 0.5, `${await kit.list()}, the ground ${r1(h2)} m`);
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
  await kit.open(BASE, { stepped: false });
  await ready('the title');
  const title = await evaluate(`({ begin: document.querySelector('#begin')?.textContent, unbound: document.querySelector('#unbound')?.textContent, shown: !document.querySelector('#unbound')?.hidden, first: document.querySelector('#title .ways button')?.id, mode: __fernweh.info().mode, fetched: ${FETCHED} })`);
  claim('the title offers Take wing, and Unbound beside it', title.begin === 'Take wing' && title.unbound === 'Unbound' && title.shown && title.first === 'begin' && title.mode === 'title');
  control('until it is chosen none of the mode is fetched', title.fetched.length === 0, `${title.fetched.length} files`);
  await evaluate('window.__gone = true');
  await press('#unbound');
  await waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && __fernweh.info().mode === 'fly'`, 'the mode, begun', BOOT);
  await sleep(1500);
  const opened = await evaluate(`({ search: location.search, unbound: !!${U}, mode: __fernweh.info().mode, hud: document.querySelector('#unbound-hud')?.dataset.shown, tick: __fernweh.info().tick })`);
  claim('the Unbound button opens the mode, already in play', opened.unbound && opened.mode === 'fly' && opened.hud === '1' && opened.tick > 0, `${opened.search}`);
  claim('and keeps the rest of the address', ['seed=42', 'quality=1', 'time=11', 'unbound=1'].every((p) => opened.search.includes(p)), opened.search);
  await kit.shot('live-unbound');

  // On an Unbound address, Take wing is the calm game.
  await kit.open(`${BASE}&unbound=1`, { stepped: false });
  await ready('the title of an Unbound address');
  await evaluate('window.__gone = true');
  await press('#begin');
  await waitFor(`!window.__gone && window.__fernweh && window.__fernweh.ready && __fernweh.info().mode === 'fly'`, 'the calm game, begun', BOOT);
  const calm = await evaluate(`({ search: location.search, unbound: !!${U}, fetched: ${FETCHED}, hud: !!document.querySelector('#unbound-hud') })`);
  claim('on an Unbound address, Take wing opens the calm game: no mode, none of its files', !calm.unbound && !calm.hud && calm.fetched.length === 0 && !calm.search.includes('unbound') && calm.search.includes('seed=42'), calm.search);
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
    await coop();
    await withPage({ width: W, height: H }, async (page) => {
      const kit = kitFor(server, page);
      await plain(kit);
      await foundation(kit);
    });
    if (!skipLive) await withPage({ width: W, height: H }, async (page) => { await live(kitFor(server, page)); });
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
