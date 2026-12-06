#!/usr/bin/env node
// Fernweh, held for a verifier: one supervised instance (its own server on a free port, its own headless
// browser on a throwaway profile), driven with real clicks and keys over the DevTools protocol.
//   fernweh.mjs launch <run> [--stepped] [--query "seed=7&time=12"] [--size 1280x720]
//   fernweh.mjs doctor <run>
//   fernweh.mjs drive  <run> <step> [, <step>]...
//   fernweh.mjs judge  <run> <name> -- <command...>      one of the repo's judges, its output kept with the run
//   fernweh.mjs stop   <run or pass>
//   fernweh.mjs list
//   fernweh.mjs prove-all [feature...] [--check] [--verbose]   every recipe in features/, in one report
// Steps: click <selector> [left|middle|right] · press <Code>... · down <Code>... · up <Code>...
//        mouse down|up <left|middle|right|side> · mouse wheel · drag <dx> <dy> [left|middle|right]
//        fly <x> <z> [within-m] [height]
//        ticks <n> (game time) · wait <ms> (wall clock) · until "<js>" [ms] · reload [query]
//        text <selector> · info · eval <js> · shot <name> ["what an eye must find"] · downloaded [ms] ["..."]
//        keep <name> (what the step before saw) · expect "<js>" (fails unless true; sees last, kept, num)
// Evidence goes to out/verify/<run>/ and outlives `stop`. Scratch (profile, server log) goes to the temp folder.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, statSync, openSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const OUT = process.env.FERNWEH_VERIFY_OUT ? resolve(process.env.FERNWEH_VERIFY_OUT) : join(ROOT, 'out', 'verify');
// prove-all keeps the runs of one pass in a folder of their own, and sets this for the commands it runs.
const PASS = process.env.FERNWEH_VERIFY_PASS || '';
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => { console.error(message); process.exit(1); };
const sha = (bytes) => createHash('sha1').update(bytes).digest('hex').slice(0, 12);

// ---- the run's record: what was started, so that only that is ever driven or killed
const dirOf = (run) => join(OUT, run);
const fileOf = (run) => join(dirOf(run), 'instance.json');
const save = (inst) => writeFileSync(fileOf(inst.run), JSON.stringify(inst, null, 2) + '\n');
const note = (inst, entry) => appendFileSync(join(dirOf(inst.run), 'steps.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
// A run is `name`, or `pass/name` when prove-all started it. Inside a pass the short name is enough.
function named(run) {
  const parts = String(run || '').split('/');
  if (parts.length > 2 || !parts.every((p) => NAME.test(p))) fail('Name the run: letters, digits, dot, dash, underscore. Example: fernweh.mjs launch flight-1');
  return parts.length === 1 && PASS ? `${PASS}/${run}` : parts.join('/');
}
function load(run, { running = true } = {}) {
  run = named(run);
  if (!existsSync(fileOf(run))) fail(`No run called "${run}" under ${relative(ROOT, OUT)}. Start one with: fernweh.mjs launch ${run}`);
  const inst = JSON.parse(readFileSync(fileOf(run), 'utf8'));
  if (running && inst.stopped) fail(`Run "${run}" was stopped at ${inst.stopped}. Its evidence is in ${relative(ROOT, dirOf(run))}. Launch a new run under another name.`);
  return inst;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// A pid is ours only while its command line still carries this run's scratch folder.
function ours(pid, inst) {
  if (!pid || !alive(pid)) return false;
  try { return execFileSync('ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).includes(inst.scratch); } catch { return false; }
}
function git(...args) {
  try { return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}
const checkout = () => ({ head: git('rev-parse', '--short', 'HEAD') || 'unknown', dirty: git('status', '--porcelain').split('\n').filter(Boolean).length });

// ---- the page, over the DevTools protocol
// Runs before the game's own scripts: remembers what went wrong between one call of this tool and the next.
const COLLECTOR = `(() => {
  if (window.__verify) return;
  const log = (window.__verify = { errors: [], loadedAt: Date.now() });
  const push = (kind, text) => { if (log.errors.length < 200) log.errors.push({ kind, text: String(text).slice(0, 600) }); };
  addEventListener('error', (e) => push(e.target && e.target !== window ? 'resource' : 'exception', e.error?.stack || e.message || e.target?.src || e.target?.href), true);
  addEventListener('unhandledrejection', (e) => push('rejection', e.reason?.stack || e.reason));
  for (const k of ['error', 'warn']) { const was = console[k].bind(console); console[k] = (...a) => { push(k, a.join(' ')); was(...a); }; }
})();`;
const STATE = `(() => {
  const f = window.__fernweh, shown = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && !el.classList.contains('gone'); };
  if (!f || !f.ready) return { ready: false, loading: document.querySelector('#loading p')?.textContent ?? null };
  const i = f.info(), me = f.debug.traveller.body();
  return { tick: i.tick, mode: i.mode, form: i.form, pos: i.body, speed: Math.round(me.speed), agl: Math.round(me.agl),
    screen: shown('title') ? 'title' : shown('journal') ? 'journal' : shown('keys') ? 'help' : shown('photo') ? 'photo' : 'world', hunt: !!f.hunt };
})()`;

async function connect(inst) {
  let targets;
  try { targets = await (await fetch(`http://127.0.0.1:${inst.cdp}/json/list`)).json(); } catch { fail(`The browser of run "${inst.run}" does not answer on port ${inst.cdp}. Run: fernweh.mjs doctor ${inst.run}`); }
  const target = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('could not attach to the page')); });
  let nextId = 1;
  const pending = new Map(), heard = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.j(new Error(msg.error.message)) : p.r(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') heard.push('exception: ' + (msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
    else if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) heard.push(`${msg.params.entry.level}: ${msg.params.entry.text}`);
  };
  const send = (method, params = {}) => new Promise((r, j) => {
    const id = nextId++;
    pending.set(id, { r, j });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    // -0, NaN and the infinities come back beside the value, not in it.
    return 'unserializableValue' in res.result ? Number(res.result.unserializableValue) : res.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  // What the page saves (a photograph) lands beside the rest of the evidence.
  const downloads = join(dirOf(inst.run), 'downloads');
  mkdirSync(downloads, { recursive: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }).catch(() => send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }).catch(() => {}));
  return { send, evaluate, heard, url: target.url, downloads, close: () => { ws.onmessage = null; ws.close(); } };
}

async function open(page, inst, url) {
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: COLLECTOR });
  await page.send('Page.navigate', { url });
  const t0 = Date.now();
  // Ready means usable: booted, the loading card gone, and in a live run the curtain up.
  const usable = `(() => { const f = window.__fernweh; return !!f && f.ready && !document.getElementById('loading') && (${inst.stepped} || f.info().tick >= 330); })()`;
  while (Date.now() - t0 < 240000) {
    if (await page.evaluate(usable).catch(() => false)) return Date.now() - t0;
    const broke = await page.evaluate(`(window.__verify?.errors || []).filter((e) => e.kind === 'exception' || /Boot failed/.test(e.text)).map((e) => e.text)[0] || ''`).catch(() => '');
    if (broke) throw new Error(`the page failed while booting: ${broke}`);
    await sleep(150);
  }
  throw new Error(`the page did not become usable in 240 s: ${JSON.stringify(await page.evaluate(STATE).catch(() => null))}`);
}

// ---- launch
async function launch(run, flags) {
  if (!run) fail('Name the run: fernweh.mjs launch <run> [--stepped] [--query "seed=7"] [--size 1280x720]');
  run = named(run);
  if (existsSync(fileOf(run))) {
    const old = JSON.parse(readFileSync(fileOf(run), 'utf8'));
    fail(old.stopped ? `"${run}" is a finished run with evidence in ${relative(ROOT, dirOf(run))}. Pick another name.` : `"${run}" is already running. Drive it, or stop it first: fernweh.mjs stop ${run}`);
  }
  const { findBrowser } = await import(pathToFileURL(join(ROOT, 'tools', 'browser.mjs')).href);
  const browserPath = findBrowser();
  if (browserPath.includes('Google Chrome.app')) fail(`Refusing to run ${browserPath} headless: it shares its app with the Chrome on this desk. Unset CHROME_HEADLESS and install Playwright's shell: npx playwright install chromium-headless-shell`);
  const [width, height] = (flags.size || '1280x720').split('x').map(Number);
  const stepped = !!flags.stepped;
  const query = [stepped ? 'paused=1&mode=title' : '', flags.query || ''].filter(Boolean).join('&');
  mkdirSync(dirOf(run), { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), 'fernweh-verify-'));
  const inst = { run, root: ROOT, ...checkout(), launched: new Date().toISOString(), stepped, query, size: [width, height], scratch, browserPath, held: [], kept: {}, shots: 0 };
  save(inst);
  let page;
  try {
    // The server: this checkout, on whatever port is free. 4377 belongs to `npm run play`.
    const log = join(scratch, 'server.log');
    const fd = openSync(log, 'a');
    const server = spawn(process.execPath, [join(ROOT, 'tools', 'serve.mjs'), '--port', '0', '--verify-scratch', scratch], { cwd: ROOT, detached: true, stdio: ['ignore', fd, fd] });
    let broke = null;   // a program that cannot be started says so later, not when it is asked
    server.on('error', (e) => { broke = e; });
    server.unref();
    closeSync(fd);
    inst.serverPid = server.pid;
    save(inst);
    for (let i = 0; i < 100 && !inst.url && !broke; i++) {
      inst.url = /Fernweh is at (http:\S+)/.exec(readFileSync(log, 'utf8'))?.[1];
      if (!inst.url) await sleep(100);
    }
    if (broke) throw new Error(`the server could not be started: ${broke.message}`);
    if (!inst.url) throw new Error(`the server did not start: ${readFileSync(log, 'utf8').trim() || 'no output'}`);
    // The browser: Playwright's headless shell with the real GPU, on a profile of its own.
    const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
    const profile = join(scratch, 'profile');
    const browser = spawn(browserPath, ['--headless', ...gpu, '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank'], { detached: true, stdio: 'ignore' });
    browser.on('error', (e) => { broke = e; });
    browser.unref();
    inst.browserPid = browser.pid;
    save(inst);
    for (let i = 0; i < 100 && !inst.cdp && !broke; i++) {
      try { inst.cdp = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ }
      if (!inst.cdp) await sleep(100);
    }
    if (broke) throw new Error(`the browser at ${browserPath} could not be started: ${broke.message}`);
    if (!inst.cdp) throw new Error('the headless browser did not start');
    inst.page = `${inst.url}index.html${query ? `?${query}` : ''}`;
    save(inst);
    page = await connect(inst);
    const took = await open(page, inst, inst.page);
    const state = await page.evaluate(STATE);
    note(inst, { step: 'launch', ok: true, page: inst.page, head: inst.head, dirty: inst.dirty, state });
    console.log(`launched "${run}" in ${(took / 1000).toFixed(1)} s  ${stepped ? 'stepped (game time passes only on `ticks` and `until`)' : 'live (the world runs between calls)'}`);
    console.log(`  page      ${inst.page}`);
    console.log(`  checkout  ${ROOT} at ${inst.head}${inst.dirty ? ` + ${inst.dirty} uncommitted` : ''}`);
    console.log(`  evidence  ${dirOf(run)}`);
    console.log(`  state     ${JSON.stringify(state)}`);
  } catch (e) {
    page?.close();
    note(inst, { step: 'launch', ok: false, error: e.message });
    await stop(inst, { quiet: true });
    rmSync(fileOf(run));   // the name is free again; what went wrong stays in steps.jsonl
    fail(`launch failed: ${e.message}`);
  }
  page.close();
}

// ---- doctor: read-only. Is this instance worth driving?
async function doctor(inst) {
  const rows = [];
  const row = (ok, name, detail) => rows.push([ok === null ? 'info' : ok ? 'ok  ' : 'FAIL', name.padEnd(9), detail]);
  const serverUp = ours(inst.serverPid, inst), browserUp = ours(inst.browserPid, inst);
  row(serverUp, 'server', serverUp ? `pid ${inst.serverPid} is ours, at ${inst.url}` : `pid ${inst.serverPid} is gone or is not this run's`);
  if (serverUp) {
    const disk = sha(readFileSync(join(ROOT, 'src', 'main.js')));
    const served = await fetch(`${inst.url}src/main.js`).then(async (r) => (r.ok ? sha(Buffer.from(await r.arrayBuffer())) : `HTTP ${r.status}`), (e) => e.message);
    const now = checkout();
    row(served === disk, 'checkout', served === disk ? `serves ${ROOT} (HEAD ${now.head}${now.dirty ? ` + ${now.dirty} uncommitted` : ''}${now.head !== inst.head ? `; was ${inst.head} at launch` : ''})` : `src/main.js from the server (${served}) is not this checkout's (${disk})`);
  }
  const shell = inst.browserPath.includes('ms-playwright') && !inst.browserPath.includes('Google Chrome.app');
  row(browserUp && shell, 'browser', browserUp ? `pid ${inst.browserPid} is ours, ${shell ? "Playwright's" : 'NOT Playwright\'s'} ${basename(dirname(dirname(inst.browserPath)))}` : `pid ${inst.browserPid} is gone or is not this run's`);
  if (browserUp) {
    const page = await connect(inst);
    try {
      const state = await page.evaluate(STATE);
      const view = await page.evaluate('[innerWidth, innerHeight]');
      const right = page.url.startsWith(inst.url);
      row(right && state.ready !== false, 'page', `${page.url}  ${state.ready === false ? `NOT READY (${state.loading})` : 'ready'}, ${inst.stepped ? 'stepped' : 'live'}, ${view.join('x')}`);
      if (state.ready !== false) {
        const loadedAt = await page.evaluate('window.__verify?.loadedAt || 0');
        const newer = [];
        const walk = (p) => { for (const e of readdirSync(p, { withFileTypes: true })) { const f = join(p, e.name); if (e.isDirectory()) walk(f); else if (statSync(f).mtimeMs > loadedAt) newer.push(relative(ROOT, f)); } };
        walk(join(ROOT, 'src'));
        if (statSync(join(ROOT, 'index.html')).mtimeMs > loadedAt) newer.push('index.html');
        row(!newer.length, 'fresh', newer.length ? `changed after the page loaded: ${newer.slice(0, 4).join(', ')}${newer.length > 4 ? ` and ${newer.length - 4} more` : ''}. Run: fernweh.mjs drive ${inst.run} reload` : 'no source file has changed since the page loaded');
        const t1 = state.tick;
        await sleep(400);
        const moving = (await page.evaluate('__fernweh.info().tick')) !== t1;
        row(moving === !inst.stepped, 'loop', inst.stepped ? (moving ? 'a stepped page is running on its own (something called pause(false) or perf())' : 'still, as a stepped page should be') : moving ? 'running' : 'STOPPED: something paused a live page (capture, step, tick, frame and bench all do). Run: reload');
        const gpu = await page.evaluate(`(() => { const gl = __fernweh.debug.renderer.gl, e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })()`).catch((e) => e.message);
        row(/swiftshader|llvmpipe/i.test(gpu) ? null : true, 'gpu', `${gpu}${/swiftshader|llvmpipe/i.test(gpu) ? '  (software: pictures and timings are not a player\'s)' : ''}`);
        const errors = await page.evaluate('window.__verify ? window.__verify.errors : null');
        row(errors !== null && !errors.some((e) => e.kind !== 'warn'), 'errors', errors === null ? 'the error collector is missing from this page' : errors.length ? errors.slice(0, 5).map((e) => `${e.kind}: ${e.text.split('\n')[0]}`).join(' | ') : 'none since the page loaded');
        row(null, 'state', JSON.stringify(state));
        row(null, 'held', inst.held.length ? `${inst.held.join(', ')} (down since an earlier call)` : 'no key or button is down');
      }
    } finally { page.close(); }
  }
  for (const r of rows) console.log(r.join('  '));
  const healthy = rows.every((r) => r[0] !== 'FAIL');
  note(inst, { step: 'doctor', ok: healthy, rows: rows.map((r) => r.map((s) => s.trim())) });
  console.log(healthy ? `"${inst.run}" is worth driving` : `"${inst.run}" is NOT worth driving: fix the FAIL rows, or stop it and launch again`);
  if (!healthy) process.exitCode = 1;
}

// ---- drive: real clicks and keys, then what the page shows
const CODES = /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Enter|Escape|Tab|Minus|Equal|Bracket(Left|Right))$/;
const keyOf = (code) => (code === 'Space' ? ' ' : /^Key/.test(code) ? code[3].toLowerCase() : /^Digit/.test(code) ? code[5] : code);
const BUTTONS = { left: ['left', 1], right: ['right', 2], middle: ['middle', 4], side: ['back', 8] };
// The handle's setters arrange a scene. They are never the action a proof is about.
// `debug.input` and `debug.touch` are the hands themselves: what they press, no player pressed.
const SETTERS = /\b(teleport|setMode|setTime|begin|openSheet|walk|visit|input\.(hold|tap|release|releaseAll|press|steer|look|key|letGo|clear)|touch\.update|drive|place|reset)\s*\(/;
const PAUSERS = /\b(step|tick|frame|capture|bench|pause|profile)\s*\(/;
// An expectation that writes (`=`, `+=`, `++`) changes what it claims to read. Words in quotes may hold an `=`.
const WRITES = (expression) => /(?:^|[^=!<>])=(?![=>])|\+\+|--/.test(expression.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''"));

async function drive(inst, steps) {
  if (!steps.length) fail('Nothing to do. Example: fernweh.mjs drive ' + inst.run + " click '#begin' , until \"__fernweh.info().mode === 'fly'\" , shot flying");
  if (!ours(inst.browserPid, inst)) fail(`The browser of run "${inst.run}" is gone. Run: fernweh.mjs doctor ${inst.run}`);
  const page = await connect(inst);
  const have = new Set(readdirSync(page.downloads));
  const until = async (expression, ms, what) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await page.evaluate(expression).catch(() => false);
      if (v) return v;
      if (inst.stepped) await page.evaluate('__fernweh.step(12), __fernweh.capture(1), true'); else await sleep(100);
    }
    throw new Error(`not reached in ${ms} ms: ${what}`);
  };
  const key = (type, code) => page.send('Input.dispatchKeyEvent', { type, code, key: keyOf(code) });
  const codes = (list) => { for (const c of list) if (!CODES.test(c)) throw new Error(`"${c}" is not a key code. Use KeyboardEvent.code names: KeyF, Space, ShiftLeft, ArrowUp, Enter, Escape, BracketLeft, Minus`); if (!list.length) throw new Error('name at least one key code'); return list; };
  const centre = async () => page.evaluate('[innerWidth / 2, innerHeight / 2]');
  const hold = (name, on) => { inst.held = inst.held.filter((k) => k !== name).concat(on ? [name] : []); save(inst); };
  let last;   // what the step before this one saw, for `keep` and `expect`

  const run = {
    async click([selector, button = 'left']) {
      if (!selector || !BUTTONS[button]) throw new Error('click <selector> [left|middle|right]');
      const [x, y] = await until(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y); return top && (top === el || el.contains(top)) ? [x, y] : false; })()`, 10000, `${selector} under the pointer`);
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: BUTTONS[button][0], buttons: BUTTONS[button][1], clickCount: 1 });
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: BUTTONS[button][0], buttons: 0, clickCount: 1 });
      return { at: [Math.round(x), Math.round(y)] };
    },
    async press(list) { for (const c of codes(list)) { await key('keyDown', c); await key('keyUp', c); } },
    async down(list) { for (const c of codes(list)) { await key('keyDown', c); hold(c, true); } },
    async up(list) { for (const c of codes(list)) { await key('keyUp', c); hold(c, false); } },
    async mouse([what, button = 'left']) {
      const [x, y] = await centre();
      if (what === 'wheel') return void await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 120 });
      if (!['down', 'up'].includes(what) || !BUTTONS[button]) throw new Error('mouse down|up <left|middle|right|side>, or mouse wheel');
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await page.send('Input.dispatchMouseEvent', { type: what === 'down' ? 'mousePressed' : 'mouseReleased', x, y, button: BUTTONS[button][0], buttons: what === 'down' ? BUTTONS[button][1] : 0, clickCount: 1 });
      hold(`mouse-${button}`, what === 'down');
    },
    // A drag across the picture with a button held, from its middle, in small moves as a hand makes it.
    async drag([dx, dy, button = 'left']) {
      [dx, dy] = [dx, dy].map(Number);
      if (![dx, dy].every(Number.isFinite) || !BUTTONS[button] || button === 'side') throw new Error('drag <dx> <dy> [left|middle|right]  (pixels across and down)');
      const [x, y] = await centre(), [name, bit] = BUTTONS[button], moves = 12;
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: name, buttons: bit, clickCount: 1 });
      for (let i = 1; i <= moves; i++) {
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + (dx * i) / moves, y: y + (dy * i) / moves, button: name, buttons: bit });
        await sleep(16);
      }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: name, buttons: 0, clickCount: 1 });
      return { from: [Math.round(x), Math.round(y)], to: [Math.round(x + dx), Math.round(y + dy)] };
    },
    // The wall clock, for what runs on it: the fading of words, the saving of a file. Game time is `ticks`.
    async wait([ms]) {
      if (!(Number(ms) > 0)) throw new Error('wait <ms>');
      await sleep(Number(ms));
    },
    // The bird, steered to a place with the arrow keys and Space as a player would by eye: toward it, holding
    // the height it had (or the one given), until it is within so many metres over the ground.
    async fly([x, z, within = 200, alt]) {
      [x, z, within] = [x, z, within].map(Number);
      if (![x, z, within].every(Number.isFinite)) throw new Error('fly <x> <z> [within-metres] [height]');
      const body = () => page.evaluate(`(() => { const t = __fernweh.debug.traveller, b = t.body(); return { form: t.form, x: b.x, y: b.y, z: b.z, yaw: b.yaw, pitch: b.pitch, speed: b.speed, tick: __fernweh.info().tick }; })()`);
      const first = await body(), mine = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
      const height = alt === undefined ? first.y : Number(alt);
      const set = async (want) => { for (const c of mine) { const on = inst.held.includes(c); if (want.has(c) !== on) { await key(want.has(c) ? 'keyDown' : 'keyUp', c); hold(c, want.has(c)); } } };
      try {
        for (let b = first; ; b = await body()) {
          if (b.form !== 'bird') throw new Error(`\`fly\` steers the bird, and this is ${b.form === 'human' ? 'the horse' : b.form}`);
          const far = Math.hypot(x - b.x, z - b.z);
          if (far <= within) return { within: Math.round(far), ticks: b.tick - first.tick, height: Math.round(b.y) };
          if (b.tick - first.tick > 36000) throw new Error(`still ${Math.round(far)} m away after five minutes of flying`);
          const off = Math.atan2(Math.sin(Math.atan2(x - b.x, -(z - b.z)) - b.yaw), Math.cos(Math.atan2(x - b.x, -(z - b.z)) - b.yaw));
          const climb = Math.max(-0.45, Math.min(0.4, (height - b.y) / 130));
          const want = new Set();
          if (off > 0.06) want.add('ArrowRight'); else if (off < -0.06) want.add('ArrowLeft');
          if (b.pitch < climb - 0.05) want.add('ArrowUp'); else if (b.pitch > climb + 0.05) want.add('ArrowDown');
          if (height > b.y + 15 || b.speed < 36) want.add('Space');
          await set(want);
          if (inst.stepped) await page.evaluate('__fernweh.step(6), true'); else await sleep(40);
        }
      } finally {
        await set(new Set());
        if (inst.stepped) await page.evaluate('__fernweh.capture(1), true');
      }
    },
    // Game time, whichever way the run was launched: 120 ticks are one second of it.
    async ticks([n]) {
      if (!(Number(n) > 0)) throw new Error('ticks <n>  (120 ticks are one second of game)');
      n = Math.round(Number(n));
      // A stepped page writes its gauge only when a picture is asked for, so one is: the words then match the tick.
      if (inst.stepped) return void await page.evaluate(`__fernweh.step(${n}), __fernweh.capture(1), true`);
      const from = await page.evaluate('__fernweh.info().tick'), t0 = Date.now();
      await until(`__fernweh.info().tick >= ${from + n}`, 15000 + n * 100, `${n} ticks of game`);
      return { took: Date.now() - t0 };
    },
    async until([expression, ms = 30000, ...more]) {
      if (!expression || more.length || !(Number(ms) > 0)) throw new Error('until "<js>" [ms]: put the expression in one pair of quotes');
      ms = Number(ms);
      const t0 = Date.now();
      const value = await until(expression, ms, expression);
      return { value, after: Date.now() - t0 };
    },
    async text([selector]) {
      const found = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const s = getComputedStyle(el); return { text: el.textContent.trim().replace(/\\s+/g, ' '), hidden: !!el.closest('[hidden]') || s.display === 'none' || s.visibility === 'hidden', show: el.classList.contains('show'), opacity: Number(Number(s.opacity).toFixed(2)) }; })()`);
      if (!found) throw new Error(`nothing matches ${selector}`);
      return found;
    },
    async info() {
      return page.evaluate(`(() => { const f = __fernweh, d = f.hunt?.duel; return { ...f.info(), hunt: f.hunt ? f.hunt.info() : null, duel: d ? { state: d.state, wizards: d.wizards.map((z) => ({ id: z.id, hp: z.hp, shown: z.shown, phase: z.phase })) } : null }; })()`);
    },
    async eval(words) {
      const expression = words.join(' ');
      if (!inst.stepped && PAUSERS.test(expression)) throw new Error('that call pauses the game, and this run is live. Use `ticks <n>` for game time and `shot <name>` for a picture');
      const value = await page.evaluate(expression);
      return SETTERS.test(expression) || WRITES(expression) ? { value, arranged: true, note: 'this used a setter of the debug handle or wrote to the game: it can arrange a scene, and is not proof of anything a player did' } : { value };
    },
    // What the step before saw, under a name, for a later `expect` to compare with. It outlives the call.
    async keep([name]) {
      if (!name || !/^[A-Za-z_]\w*$/.test(name)) throw new Error('keep <name>: a plain name, read later as kept.<name>');
      if (last === undefined) throw new Error('keep saves what the step before it saw: put it straight after text, info, eval, until or downloaded');
      (inst.kept ??= {})[name] = last;
      save(inst);
      return { kept: name };
    },
    // The claim itself, as something that can fail. It only looks: `last` is what the step before saw,
    // `kept.<name>` what `keep` saved, and num(s) reads the first number in a string like "149 km/h".
    async expect(words) {
      const expression = words.join(' ');
      if (!expression) throw new Error('expect "<js>": true when the claim holds. It sees last, kept.<name> and num(s)');
      if (SETTERS.test(expression) || PAUSERS.test(expression) || WRITES(expression)) throw new Error('an expectation only looks: it may not call a setter of the debug handle, write to the game, or pause it');
      const used = Object.fromEntries([...expression.matchAll(/\bkept\.([A-Za-z_]\w*)/g)].map((m) => [m[1], (inst.kept || {})[m[1]]]));
      const holds = await page.evaluate(`((last, kept, num) => (${expression}))(${JSON.stringify(last ?? null)}, ${JSON.stringify(inst.kept || {})}, (s) => Number((String(s).match(/-?\\d+(?:\\.\\d+)?/) || [NaN])[0]))`);
      if (!holds) throw new Error(`it is not so${last === undefined ? '' : `\n      last: ${JSON.stringify(last)}`}${Object.keys(used).length ? `\n      kept: ${JSON.stringify(used)}` : ''}`);
      return { holds: true };
    },
    async shot([name, ...eye]) {
      if (!name || !/^[A-Za-z0-9._-]+$/.test(name)) throw new Error('shot <name> ["what an eye must find in the picture"]');
      // A stepped page is drawn afresh first, with its gauge; a live one is shot as it runs.
      if (inst.stepped) await page.evaluate('__fernweh.capture(24), true');
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      inst.shots++;
      save(inst);
      const file = join(dirOf(inst.run), `${String(inst.shots).padStart(2, '0')}-${name}.png`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      return { file: relative(ROOT, file), ...(eye.length ? { eye: eye.join(' ') } : {}) };
    },
    async downloaded(words) {
      const ms = /^\d+$/.test(words[0] ?? '') ? Number(words.shift()) : 10000, eye = words.join(' ');
      const t0 = Date.now();
      while (Date.now() - t0 < Number(ms)) {
        const fresh = readdirSync(page.downloads).find((f) => !have.has(f) && !f.endsWith('.crdownload'));
        if (fresh) {
          have.add(fresh);
          const bytes = readFileSync(join(page.downloads, fresh));
          const png = bytes.subarray(1, 4).toString() === 'PNG';
          return { file: relative(ROOT, join(page.downloads, fresh)), bytes: bytes.length, ...(png ? { png: [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] } : {}), ...(eye ? { eye } : {}) };
        }
        await sleep(100);
      }
      throw new Error(`the page saved no file within ${ms} ms`);
    },
    async reload(words) {
      if (words.length) inst.query = [inst.stepped ? 'paused=1&mode=title' : '', words.join('')].filter(Boolean).join('&');
      inst.page = `${inst.url}index.html${inst.query ? `?${inst.query}` : ''}`;
      inst.held = [];
      save(inst);
      return { page: inst.page, took: await open(page, inst, inst.page) };
    },
  };
  const watching = new Set(['text', 'info', 'eval', 'shot', 'downloaded', 'keep', 'expect']);   // these look; the rest act, and are logged with the state they left
  let failed = false;
  for (let i = 0; i < steps.length; i++) {
    const [verb, ...rest] = steps[i];
    const label = steps[i].join(' ');
    try {
      if (!run[verb]) throw new Error(`no such step: ${verb}. Steps: ${Object.keys(run).join(', ')}`);
      const result = await run[verb](rest);
      if (!['keep', 'expect', 'shot'].includes(verb)) last = result;
      const state = watching.has(verb) ? undefined : await page.evaluate(STATE);
      note(inst, { step: label, ok: true, ...(result === undefined ? {} : { result }), ...(state ? { state } : {}) });
      console.log(`ok    ${label}${result === undefined ? '' : `\n      ${JSON.stringify(result)}`}${state ? `\n      -> ${JSON.stringify(state)}` : ''}`);
    } catch (e) {
      failed = true;
      const state = await page.evaluate(STATE).catch(() => null);
      note(inst, { step: label, ok: false, error: e.message, state });
      console.log(`FAIL  ${label}\n      ${e.message}\n      -> ${JSON.stringify(state)}`);
      if (i + 1 < steps.length) console.log(`      not run: ${steps.slice(i + 1).map((s) => s.join(' ')).join(' , ')}`);
      break;
    }
  }
  if (page.heard.length) {
    const unique = [...new Set(page.heard)];
    note(inst, { step: '(page)', ok: false, heard: unique.slice(0, 20) });
    console.log(`the page reported:\n      ${unique.slice(0, 8).join('\n      ')}`);
  }
  if (inst.held.length) console.log(`still down: ${inst.held.join(', ')}  (they stay down between calls)`);
  page.close();
  if (failed) process.exitCode = 1;
}

// ---- stop: only what this run started, and never the evidence
async function stop(inst, { quiet = false } = {}) {
  if (inst.stopped) return console.log(`"${inst.run}" was already stopped at ${inst.stopped}. Its evidence is in ${dirOf(inst.run)}`);
  const gone = [];
  if (ours(inst.browserPid, inst)) {
    try { process.kill(-inst.browserPid, 'SIGKILL'); } catch { try { process.kill(inst.browserPid, 'SIGKILL'); } catch { /* already gone */ } }
    gone.push(`browser ${inst.browserPid}`);
  }
  if (ours(inst.serverPid, inst)) {
    try { process.kill(inst.serverPid, 'SIGTERM'); } catch { /* already gone */ }
    gone.push(`server ${inst.serverPid}`);
  }
  for (let i = 0; i < 50 && (ours(inst.browserPid, inst) || ours(inst.serverPid, inst)); i++) await sleep(100);
  const left = [inst.browserPid, inst.serverPid].filter((pid) => ours(pid, inst));
  if (inst.scratch && basename(inst.scratch).startsWith('fernweh-verify-') && !left.length) rmSync(inst.scratch, { recursive: true, force: true });
  inst.stopped = new Date().toISOString();
  save(inst);
  note(inst, { step: 'stop', ok: !left.length, killed: gone, left });
  if (left.length) fail(`could not stop pid ${left.join(', ')} of run "${inst.run}"`);
  if (quiet) return;
  console.log(`stopped "${inst.run}": ${gone.length ? gone.join(', ') : 'nothing was still running'}; scratch removed`);
  const dir = dirOf(inst.run);
  const files = readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile());
  console.log(`evidence kept in ${dir}:\n${files.map((f) => `  ${f}  (${statSync(join(dir, f)).size} bytes)`).join('\n')}`);
}

// ---- judge: one of the repository's own judges, its output kept with the run and its verdict passed on
async function judge(inst, [name, dashes, ...command]) {
  if (!name || !NAME.test(name) || dashes !== '--' || !command.length) fail('fernweh.mjs judge <run> <name> -- <command...>   Example: fernweh.mjs judge hunt-1 hunt-loop -- node tools/hunt-loop.mjs --via title');
  const file = join(dirOf(inst.run), `${name}.txt`), t0 = Date.now(), heard = [];
  const child = spawn(command[0], command.slice(1), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { heard.push(d); process.stdout.write(d); });
  const code = await new Promise((r) => { child.on('error', (e) => { heard.push(Buffer.from(`${e.message}\n`)); r(127); }); child.on('close', (c) => r(c ?? 1)); });
  writeFileSync(file, Buffer.concat(heard));
  const seconds = Math.round((Date.now() - t0) / 1000), end = Buffer.concat(heard).toString().trimEnd().split('\n').slice(-2).join(' | ').slice(-400);
  note(inst, { step: `judge ${name}`, ok: code === 0, command: command.join(' '), ...(code === 0 ? { result: { exit: 0, seconds, file: relative(ROOT, file), end } } : { error: `exit ${code} after ${seconds} s: ${end}` }) });
  console.log(`${code === 0 ? 'ok   ' : 'FAIL '} judge ${name}: exit ${code} in ${seconds} s, output kept in ${relative(ROOT, file)}`);
  process.exitCode = code;
}

// Every run under the evidence folder: those launched by hand, and those inside a pass of prove-all.
function everyRun() {
  const found = [];
  for (const a of existsSync(OUT) ? readdirSync(OUT) : []) {
    if (existsSync(fileOf(a))) found.push(a);
    else if (statSync(join(OUT, a)).isDirectory()) for (const b of readdirSync(join(OUT, a))) if (existsSync(fileOf(`${a}/${b}`))) found.push(`${a}/${b}`);
  }
  return found;
}
function list() {
  const runs = everyRun();
  if (!runs.length) return console.log(`no runs under ${OUT}`);
  for (const r of runs) {
    const inst = JSON.parse(readFileSync(fileOf(r), 'utf8'));
    const up = [ours(inst.browserPid, inst) && 'browser', ours(inst.serverPid, inst) && 'server'].filter(Boolean);
    console.log(`${r.padEnd(34)} ${inst.stopped ? `stopped ${inst.stopped}` : up.length ? `RUNNING (${up.join(', ')}) since ${inst.launched}` : `DEAD since launch at ${inst.launched}: stop it to tidy up`}`);
  }
}

// ---- the command line
const [command, ...argv] = process.argv.slice(2);
const flags = {}, words = [];
for (let i = 0; i < argv.length; i++) {
  if (command === 'launch' && argv[i] === '--stepped') flags.stepped = true;
  else if (command === 'launch' && ['--query', '--size'].includes(argv[i])) flags[argv[i].slice(2)] = argv[++i];
  else words.push(argv[i]);
}
const [run, ...rest] = words;
if (command === 'launch') await launch(run, flags);
else if (command === 'doctor') await doctor(load(run));
else if (command === 'drive') {
  const steps = [[]];
  for (const w of rest) w === ',' ? steps.push([]) : steps.at(-1).push(w);
  await drive(load(run), steps.filter((s) => s.length));
} else if (command === 'judge') await judge(load(run, { running: false }), rest);
else if (command === 'stop') {
  // A pass of prove-all is stopped whole: every run in it that is still up.
  const inside = run && !run.includes('/') && !existsSync(fileOf(run)) ? everyRun().filter((r) => r.startsWith(`${run}/`)) : [];
  if (inside.length) for (const r of inside) await stop(JSON.parse(readFileSync(fileOf(r), 'utf8')));
  else await stop(load(run, { running: false }));
} else if (command === 'list') list();
else if (command === 'prove-all') await (await import('./prove.mjs')).proveAll({ ROOT, OUT, helper: fileURLToPath(import.meta.url), argv });
else fail(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((m) => m.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
