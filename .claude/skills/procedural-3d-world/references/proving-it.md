# Proving it

A world like this is built by an agent that cannot see. Everything it knows about the
picture comes through a harness: a way to put the world in an exact state, draw it, and
get back numbers and frames. Fernweh's first commit already had the harness. This note is
how it works and how to use it, and it applies to any renderer.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. A loop that can be stepped
2. A handle on the page
3. A real GPU without a window
4. Fixed shots
5. Claims with controls
6. Targets before results
7. Judging pictures
8. Where the time goes
9. Traps

## 1. A loop that can be stepped

Simulation runs in fixed steps; drawing interpolates. `step(n)` pauses the clock, runs
exactly `n` ticks and draws once. With one seeded random source and no reads of the wall
clock in the simulation, the same seed and the same inputs give the same world.

**Verbatim.** The whole loop.

```js
// Fixed-step simulation with interpolated drawing. step(n) is the basis of repeatable tests.
export const STEP = 1 / 120;

// probe: src/core/probe.js, told how each frame went while it is awake.
// halted: asked each frame; while it says yes nothing is stepped or drawn (the picture is lost).
export function createLoop({ update, draw, probe = null, halted = null }) {
  let paused = false, acc = 0, last = null, tick = 0, raf = 0;
  const run = () => {
    update(STEP);
    tick++;
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = last === null ? STEP : Math.min((now - last) / 1000, 0.25);
    last = now;
    if (paused || halted?.()) return;
    const timed = probe?.on, t0 = timed ? performance.now() : 0;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 8) {
      run();
      acc -= STEP;
      n++;
    }
    if (n === 8) acc = 0;
    const t1 = timed ? performance.now() : 0;
    draw(acc / STEP, dt);
    if (timed) probe.frame(now, n, t1 - t0, performance.now() - t1);
  };
  return {
    get tick() { return tick; },
    get paused() { return paused; },
    start() { raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
    pause(on = true) {
      paused = on;
      last = null;
      acc = 0;
    },
    step(n = 1) {
      paused = true;
      for (let i = 0; i < n; i++) run();
      draw(1, Math.max(n, 1) * STEP);
    },
  };
}
```

## 2. A handle on the page

One global object lets a script drive the page: report state, step, draw, capture, set
the hour, move the camera, hold an input. Tests and capture tools use nothing else.

**Verbatim.** Part of it. `update` and `draw` are the game's own tick and frame.

```js
step: (n = 1) => loop.step(n),
// Ticks without drawing, for judges that only watch the simulation.
tick(n = 1) {
  loop.pause(true);
  for (let i = 0; i < n; i++) update(STEP);
},
// One frame as live play draws it (two ticks, then a draw that waits for nothing), for timing.
frame() {
  loop.pause(true);
  update(STEP);
  update(STEP);
  draw(1, STEP * 2, false);
},
pause: (on = true) => loop.pause(on),
capture(settle = 24) {
  loop.pause(true);
  for (let i = 0; i < settle; i++) draw(1, STEP);
  if (mode === 'fly') hud();
  return canvas.toDataURL('image/png');
},
```

- `capture(settle)` draws the same instant several times before reading the canvas.
  That is what lets the temporal filter, the cloud history and the planting catch up, so
  a capture shows what a player would see after standing still for a moment.
- Anything that streams in over frames (terrain levels, planting, shadow bakes) needs an
  **immediate** mode that finishes the work in one call. Captures and tests use it; live
  play does not. Without it, a capture taken straight after a teleport shows a world
  half arrived.
- A teleport or a change of hour must reset the temporal history, or the next frames
  blend the old view into the new one.
- `info()` returns plain numbers: position, hour, patches drawn, trees and grass drawn,
  resolution scale. Print it beside every capture. A picture with no numbers cannot be
  reproduced.

## 3. A real GPU without a window

The tools start a headless browser, speak the DevTools protocol to it over a socket and
evaluate expressions against the handle. No test framework is involved. The whole driver
is under a hundred lines and needs only Node's built-in `fetch` and `WebSocket`.

**Verbatim.** Finding a browser build made for automation. It imports `spawn` from
`node:child_process`, file helpers from `node:fs`, `tmpdir` and `homedir` from `node:os`
and `join` from `node:path`; `sleep` is a promise around `setTimeout`.

```js
export function findBrowser() {
  if (process.env.CHROME_HEADLESS) return process.env.CHROME_HEADLESS;
  for (const base of [join(homedir(), 'Library', 'Caches', 'ms-playwright'), join(homedir(), '.cache', 'ms-playwright')]) {
    const dirs = existsSync(base) ? readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
    for (const d of dirs) {
      for (const sub of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell-linux64']) {
        const p = join(base, d, sub, 'chrome-headless-shell');
        if (existsSync(p)) return p;
      }
    }
  }
  throw new Error('No headless Chromium found. Install one with `npx playwright install chromium-headless-shell`, or set CHROME_HEADLESS.');
}
```

**Verbatim.** Launching it with the real GPU, finding its debugging port from the file it
writes into its profile directory, opening the page's socket, and handing the caller
`send`, `evaluate` and `waitFor`. A software rasteriser would also run the shaders, but
slowly and with different precision, so the flags insist on the GPU.

```js
export async function withPage({ width = 1600, height = 900, scale = 1, mobile = false, flags = [] } = {}, run) {
  const profile = mkdtempSync(join(tmpdir(), 'fernweh-'));
  const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = spawn(findBrowser(), [
    '--headless', ...gpu, '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, ...flags, 'about:blank',
  ], { stdio: 'ignore' });
  const logs = [];
  let ws;
  try {
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      try { port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ }
      if (!port) await sleep(100);
    }
    if (!port) throw new Error('headless browser did not start');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let nextId = 1;
    const pending = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.j(new Error(msg.error.message)) : p.r(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        logs.push('exception: ' + (msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      } else if (msg.method === 'Log.entryAdded') {
        const e = msg.params.entry;
        const at = e.stackTrace?.callFrames?.[0];
        const where = at ? ` @ ${at.functionName || '?'} ${at.url.split('/').slice(3).join('/')}:${at.lineNumber + 1}` : e.url ? ` @ ${e.url.split('/').slice(3).join('/')}:${(e.lineNumber ?? -1) + 1}` : '';
        if (e.level === 'error' || e.level === 'warning') logs.push(`${e.level}: ${e.text}${where}`);
      }
    };
    const send = (method, params = {}) => new Promise((r, j) => {
      const id = nextId++;
      pending.set(id, { r, j });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expr) => {
      const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
      return res.result.value;
    };
    const waitFor = async (expr, what, ms = 90000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const v = await evaluate(expr).catch(() => false);
        if (v) return v;
        if (logs.some((l) => l.startsWith('exception') || l.startsWith('error: Boot failed'))) break;
        await sleep(150);
      }
      throw new Error(`did not reach: ${what}\n${logs.slice(-30).join('\n')}`);
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const result = await run({ send, evaluate, waitFor, logs, sleep });
    send('Browser.close').catch(() => {});
    await sleep(150);
    return result;
  } finally {
    if (ws) { ws.onmessage = null; ws.close(); }
    browser.kill('SIGKILL');
    await sleep(100);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}
```

Every tool is then a call to `withPage` that navigates to the page with `?paused=1`,
waits for the handle to report ready, and evaluates expressions against it.

Give each run its own profile directory and shut the browser down when the run ends,
even on failure. A headless browser left running holds the GPU and skews every later
timing.

## 4. Fixed shots

**Verbatim.** The capture tool's interface and its loop over shots.

```js
// Repeatable screenshots of the real renderer.
//   node tools/capture.mjs --out DIR [--shots shots.json] [--seed 7] [--query "time=12"] [--size 1600x900]
// A shot: {"name","time"?,"at"?:{x,y,z,yaw,pitch},"hold"?:["flap"],"ticks"?,"eval"?,"mode"?}
```

```js
for (const s of shots) {
  const t1 = Date.now();
  if (s.mode) await evaluate(`__fernweh.setMode(${JSON.stringify(s.mode)}), true`);
  if (s.time !== undefined) await evaluate(`__fernweh.setTime(${s.time}), true`);
  if (s.at) await evaluate(`__fernweh.teleport(${JSON.stringify(s.at)}), true`);
  if (s.eval) console.log(s.name, 'eval ->', JSON.stringify(await evaluate(s.eval)));
  for (const a of s.hold || []) await evaluate(`__fernweh.input.hold(${JSON.stringify(a)}), true`);
  if (s.ticks) await evaluate(`__fernweh.step(${s.ticks}), true`);
  const url = await evaluate(`__fernweh.capture(${s.settle ?? 24})`);
  await evaluate('__fernweh.input.releaseAll(), true');
  writeFileSync(join(out, `${s.name}.png`), Buffer.from(url.split(',')[1], 'base64'));
```

A shot is a name, an hour, a camera pose and optionally some ticks of held input. Keep a
list of around a dozen that between them cover the world's hard cases, commit it beside
the tool, and never change it while judging a change:

- sea level looking along the shore; high altitude looking at the horizon;
- inside the forest; the forest edge from 100 m up; the far canopy;
- under cloud, inside cloud, above cloud;
- toward the sun and away from it;
- each at noon, at a low sun, and at night.

Most lighting bugs show at only one hour. Most level-of-detail bugs show at only one
height.

## 5. Claims with controls

A check that cannot fail proves nothing, and a check written by the same agent that
wrote the code is often one that cannot fail. So every claim is paired with a **control**:
the same measurement taken where the claim must be false. The claim holds only if the
measurement passes and the control does not.

**Verbatim.**

```js
const claim = (name, passed, control, detail) => {
  const ok = passed && !control;
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}${control ? '  (the control also passed, so this check is broken)' : ''}`);
};
```

**Verbatim.** Determinism. Two sessions with one seed must match in state and in the hash
of the frame; a third session with another seed is the control and must differ.

```js
const flightRun = async ({ evaluate }) => {
  await evaluate(`(__fernweh.input.hold('flap'), __fernweh.step(240), __fernweh.input.release('flap'), __fernweh.input.hold('right'), __fernweh.step(180), __fernweh.input.releaseAll(), true)`);
  const info = await evaluate('JSON.stringify(__fernweh.info())');
  const frame = await evaluate('__fernweh.capture(12)');
  return { info, hash: createHash('sha1').update(frame).digest('hex').slice(0, 12) };
};
const a = await session(SEED, flightRun), b = await session(SEED, flightRun), c = await session(SEED + 1, flightRun);
const same = (x, y) => x.out.info === y.out.info && x.out.hash === y.out.hash;
claim('same seed, same flight and frame', same(a, b), same(a, c), `${a.out.hash} ${b.out.hash} control ${c.out.hash}`);
```

Other pairs from the same file and its neighbours:

| Claim | Control |
|---|---|
| terrain streamed in while moving equals terrain baked in one go, texel for texel | the area compared must not be uniform, since flat ground would match trivially |
| rough flying under random inputs never goes below the ground or the sea | a bird placed 40 m underground must be caught by the same measure |
| the gust in script equals the gust in the shader | a clock shifted by 0.8 s must disagree |

When a control passes, the check is broken. Fix the check before believing anything else
it says.

## 6. Targets before results

Before starting a piece of work, write down what will count as success, who or what will
judge it, and the control. Do not change the table afterwards. If the work shows a bar
was wrong, add a row and say why; leave the old one.

**Verbatim.** The first rows of one such table from Fernweh's notes.

```text
## Targets (written before any results; do not move them)

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| The new frames look better | the 11 fixed shots, before and after, unlabeled and shuffled: a fresh reviewer prefers the new one in at least 9 | fresh-context subagent | two identical pairs slipped in must be called identical |
| The gaits are right | walk, trot, canter and gallop put the feet down in the order and spacing of `src/sim/gaits.js` (each footfall within 0.07 of a stride) | `tools/gait.mjs` on the posed horse | a scrambled leg order must fail |
| Hooves hold the ground | stance slide at most 2% of stride length at each gait's nominal speed and a 17 m/s gallop, flat ground; soles measured from the bone matrices; leg bones keep length (2%) and joints stay together | `tools/gait.mjs` | planted hooves dragged along behind the body must fail |
```

The same file later records, against each row, what was measured and whether its control
failed as it should. Two of its rows were added after a control showed the original bar
could not fail.

## 7. Judging pictures

"Looks better" is a claim like any other and gets the same treatment.

1. Capture the fixed shots before and after, at the same seed, hour and pose.
2. Strip the labels and shuffle the order within each pair.
3. Slip in two or more pairs where both pictures are **the same build**.
4. Give the pairs to a judge that has seen none of the work: a fresh model context or a
   person. Ask which it prefers and why, or whether they are the same.
5. Throw the session away if the judge prefers one side of an identical pair. It is
   guessing or flattering.

For motion, do the same with short matched clips and ask a question about wanting, such
as "which makes you want to keep going?"

The judge must not be the context that did the work, and must not be told which is new.
A judge from another model family is stronger than one from the same family; say which
it was when reporting.

Some questions no script or model answers: whether the place makes a person want to
explore it. Fernweh keeps a written protocol for sitting someone down with it and noting
where they turn, where they stop, and what they remember. Keep such a question open in
the notes until people have answered it.

## 8. Where the time goes

- **Name every pass.** The renderer calls a probe at the start of each pass. Awake, the
  probe wraps the pass in a GPU timer query where the browser offers one, times the
  script that submits it, and counts draw calls and triangles. Asleep, it costs one test
  per pass.
- **Leave things out.** A table of skip flags lets a run omit one pass or one kind of
  solid. Frame time with it, minus frame time without, is its cost in context. This
  works where timer queries do not, and it includes knock-on costs the query misses.
- **Wait for the GPU.** Drawing calls return before the work is done. A timing loop has
  to force completion each frame (Fernweh reads one pixel back) or it measures only
  submission. Discard the first frames, then report the median and the 95th percentile.
- **Time in fixed scenes**, the heavy ones: low over grass, forest from above, inside
  cloud, high above everything.
- **On a machine that is doing other work**, absolute times are worthless. Alternate the
  two builds or settings in one page, several rounds, and report the difference as a
  share. Check first whether other headless browsers are running.

## 9. Traps

- **A capture that is all black** usually means the page was never drawn after pausing,
  or the canvas was read after the browser cleared it. Draw, then read, in the same task.
- **Hashes of frames differ between runs with one seed.** Something reads the wall clock,
  uses the unseeded random source, or depends on how many frames streaming took. Use the
  immediate mode and find the clock.
- **A check that waits on real time** (sleeping until something loads) is flaky on a busy
  machine. Wait on a condition of the handle.
- **Judging from one shot.** A change that fixes noon and breaks dusk looks like progress.
- **Reporting a pass.** Say what was run, on which seed, and what was not run. A reader
  cannot tell an unrun check from a passing one unless told.
