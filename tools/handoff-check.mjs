// The hand-offs: what the title passes on to the flight, and what the horse passes on to the bird
// as it takes wing. Four rows, all stepped (paused=1), so the machine's speed changes none of them.
//   node tools/handoff-check.mjs [--root checkout] [--trace]
// --root judges another checkout with this file's rows. --trace prints the take-off tick by tick.
// Row 1 has a control in the same page: keys that must do nothing when pressed on the title must
// still do their work when pressed in flight, and so must the Space that begins, which is a wingbeat. Row 3 has one too: a horse moved three metres in one
// tick must be caught. Rows 2 and 4 need none here: the build before the fix fails them.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const trace = process.argv.includes('--trace');
const GAME = 'index.html?seed=42&paused=1&quality=1&compass=0';
const STEP = 1 / 120;
// Every key the game binds to an action (KEYS in src/core/input.js) but Space, which on the title
// is one of the two keys that begin, and is pressed last for that.
const KEYS = ['ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD', 'ArrowUp', 'KeyW', 'ArrowDown', 'KeyS', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE', 'KeyT', 'KeyF', 'KeyC', 'KeyR'];

// In the page.
function kit() {
  const F = window.__fernweh, D = F.debug, T = D.traveller;
  const press = (code) => {
    dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  };
  // The bird three ticks on: what it is, and whether anything has been asked of it. A wingbeat
  // three ticks old is an effort of 0.14; one long past fades towards nothing but never reaches it.
  const bird = () => {
    F.tick(3);
    const s = D.flight.state;
    return { mode: F.info().mode, form: T.form, swoop: !!T.swoop, landing: !!T.landing, roll: !!s.spinDir || s.spin !== 0, launch: !!T.launch, beat: s.flapEffort > 0.01 };
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // Where a point of the world falls in the picture: x and y from -1 to 1 across the frame, and
  // metres ahead of the eye. The eye's fov is its vertical angle.
  const seen = (p) => {
    const c = D.camera.sample(1), v = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const ahead = dot(v, c.forward), half = Math.tan(c.fov / 2);
    return [dot(v, c.right) / (ahead * half * innerWidth / innerHeight), dot(v, c.up) / (ahead * half), ahead];
  };

  window.H = {
    // Row 1: every action key on the title, then Space to begin.
    title(keys) {
      F.tick(30);
      keys.forEach(press);
      F.tick(30);
      const waiting = F.info().mode;
      press('Space');
      return { waiting, ...bird() };
    },
    // Its control: three of the same keys pressed in a flight that nothing has touched, E, Space and F.
    flying() {
      const fresh = () => { F.input.releaseAll(); F.teleport({}); F.tick(3); };
      fresh();
      press('KeyE');
      const rolled = bird().roll;
      // A teleport keeps the wings' effort, so wait out any earlier beat before this one.
      fresh();
      F.tick(240);
      const still = bird().beat;
      press('Space');
      const beat = bird().beat;
      fresh();
      press('KeyF');
      return { ...bird(), rolled, beat: beat && !still };
    },

    // One take-off, watched every tick. `gallop` comes down out of the air at a run and gallops on
    // for 270 ticks (the review's recipe, on the grass at 3330, 1470); otherwise the horse is stood
    // there and left alone. `shift` is the control: metres the horse is moved by hand on the fifth tick.
    takeOff(gallop, shift = 0) {
      F.input.releaseAll();
      F.setTime(15);
      if (gallop) {
        F.teleport({ x: 3330, y: D.land.surfaceAt(3330, 1470) + 16, z: 1470, yaw: 0.3, pitch: 0, speed: 45 });
        F.tick(20);
        F.input.tap('transform');
        F.tick(3);
        F.input.hold('dive');
        F.input.hold('up');
        for (let n = 0; T.form !== 'human' && n < 2400; n++) F.tick(1);
        F.tick(270);
      } else {
        F.walk({ x: 3330, z: 1470, heading: 0.3 });
        F.tick(120);
      }
      const look = () => {
        const f = T.figure(1, D.living.life.wind), b = D.flight.pose(1).pos;
        return f && { at: [f.x, f.y, f.z], spring: f.spring ?? 0, bird: [...b], seen: seen([f.x, f.y + 1, f.z]), hooves: seen([f.x, f.y, f.z]) };
      };
      const out = { form: T.form, speed: T.body().speed, ticks: [] };
      out.before = look();
      F.tick(1);
      out.stood = look();
      F.input.tap('transform');
      const limit = gallop ? 30 : 65;
      for (let i = 1; i <= limit; i++) {
        F.tick(1);
        if (i === 5 && shift && T.launch) T.launch.from = { ...T.launch.from, x: T.launch.from.x + shift };
        out.ticks.push(look());
        if (i === 1) out.wings = D.flight.state.speed;
      }
      out.after = T.form;
      F.input.releaseAll();
      return out;
    },
  };
  return true;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const num = (v, places = 2) => (v === null || v === undefined || Number.isNaN(v) ? 'none' : Number(v).toFixed(places));
const rows = [];
const row = (n, ok, text) => {
  rows.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${n}  ${text}`);
};

// What one take-off shows. The horse is drawn for the 22 ticks of the push-off (PUSH_OFF, 0.18 s).
function read(run) {
  const drawn = run.ticks.filter(Boolean), last = drawn[drawn.length - 1];
  const path = [run.stood, ...drawn];
  const moves = drawn.map((t, i) => dist(t.at, path[i].at));
  // What the gallop covered in the tick before the key, and where it alone would have carried the
  // horse by the end of the push-off.
  const stride = dist(run.stood.at, run.before.at);
  const onward = [0, 1, 2].map((k) => run.stood.at[k] + (run.stood.at[k] - run.before.at[k]) * drawn.length);
  // The largest move the rule itself allows in a tick. The horse is somewhere between its run and the
  // bird, so it goes no faster than the bird (the faster of the two), plus its share of the way to
  // the bird's underside (1.1 m below it), which the spring crosses in 0.66 of the push-off at up
  // to one and a half times its mean rate.
  const under = last ? [last.bird[0], last.bird[1] - 1.1, last.bird[2]] : run.stood.at;
  const gap = dist(under, onward), springTicks = 0.66 * 0.18 / STEP;
  const flown = Math.max(run.wings * STEP, stride);
  const bound = flown + 1.5 * gap / springTicks;
  // How far the horse is from where the rule before the fix would draw it: planted where the key was
  // pressed until the spring, then on the straight line to the bird's underside.
  const planted = drawn.map((t) => dist(t.at, [0, 1, 2].map((k) => run.stood.at[k] + ((k === 1 ? t.bird[k] - 1.1 : t.bird[k]) - run.stood.at[k]) * t.spring)));
  const gathering = drawn.map((t, i) => (t.spring === 0 ? moves[i] : null)).filter((m) => m !== null);
  const out = drawn.map((t, i) => ({ tick: i + 1, x: t.seen[0], y: t.seen[1], ahead: t.seen[2] })).filter((s) => !(s.ahead > 0.3 && Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1));
  const lowest = drawn.reduce((a, t, i) => (a === null || Math.abs(t.seen[1]) > Math.abs(a.y) ? { tick: i + 1, y: t.seen[1], ahead: t.seen[2] } : a), null);
  return { drawn, moves, stride, bound, planted, gathering, out, lowest, largest: Math.max(0, ...moves), jumpAt: moves.indexOf(Math.max(0, ...moves)) + 1 };
}

const server = await startServer({ quiet: true, root: arg('--root', undefined) });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    const boot = async (mode) => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${server.url}${GAME}&mode=${mode}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      await evaluate(`(${kit.toString()})()`);
    };
    const what = (b) => `${b.form === 'bird' ? 'a bird' : b.form === 'landing' ? 'a bird setting down' : b.form}${b.swoop ? ', swooping down' : ''}${b.roll ? ', rolling' : ''}${b.form !== 'bird' || b.swoop || b.roll ? '' : ', flying on'}`;

    // Row 1. The title returns before the keys are sampled, so anything pressed there waits. It must
    // not wait for the bird.
    await boot('title');
    const t = await evaluate(`H.title(${JSON.stringify(KEYS)})`);
    const live = await evaluate('H.flying()');
    const clean = t.waiting === 'title' && t.mode === 'fly' && t.form === 'bird' && !t.swoop && !t.landing && !t.roll && !t.launch && !t.beat;
    row(1, clean && (live.swoop || live.landing) && live.rolled && live.beat,
      `keys on the title: ${KEYS.length} action keys tapped there, then Space to begin; three ticks on, ${t.mode === 'fly' ? what(t) : 'still on the title'}${t.beat ? ', with a wingbeat from the Space that began' : ''} (bar: a bird, flying on, no wingbeat). Control, the same keys in flight: E ${live.rolled ? 'rolls it' : 'does nothing'}, Space ${live.beat ? 'beats the wings' : 'does not beat the wings'} and F leaves ${what(live)} (must roll, beat, and swoop or set down)`);

    // Rows 2 to 4 are three take-offs in one page: from a gallop, from a standstill, and from a
    // gallop again with the horse moved by hand for row 3's control.
    await boot('fly');
    const fast = await evaluate('H.takeOff(true)');
    const still = await evaluate('H.takeOff(false)');
    const moved = await evaluate('H.takeOff(true, 3)');
    const g = read(fast), s = read(still), c = read(moved);
    if (trace) {
      console.log('tick  spring  moved   body x      y   ahead   hooves y   off the old path');
      g.drawn.forEach((d, i) => console.log(`${String(i + 1).padStart(4)}  ${num(d.spring, 3)}  ${num(g.moves[i], 3)}  ${num(d.seen[0]).padStart(7)}  ${num(d.seen[1]).padStart(5)}  ${num(d.seen[2], 1).padStart(5)}  ${num(d.hooves[1]).padStart(9)}  ${num(g.planted[i]).padStart(8)}`));
    }
    const ran = fast.form === 'human' && fast.speed >= 40 && fast.after === 'bird' && g.drawn.length >= 20;

    // Row 2. The bird and the eye leave at once at the bird's speed. The horse still being drawn
    // must stay in the picture until it has become the bird: its body, a metre over its hooves.
    row(2, ran && g.out.length === 0,
      `in the picture: from a gallop of ${num(fast.speed, 1)} m/s (bar 40) the horse is drawn for ${g.drawn.length} ticks (bar 20) and its body is out of the frame on ${g.out.length ? `${g.out.length} of them, ticks ${g.out[0].tick} to ${g.out[g.out.length - 1].tick}` : 'none of them'} (bar none); lowest at tick ${g.lowest?.tick ?? '-'}, y ${num(g.lowest?.y)} (bar -1 to 1), ${num(g.lowest?.ahead, 1)} m ahead of the eye`);

    // Row 3. While it gathers it runs on as it was running, and at no tick does it jump.
    const least = Math.min(...g.gathering), most = Math.max(...g.gathering);
    const runsOn = g.gathering.length >= 6 && least >= 0.9 * g.stride && most <= 1.1 * g.stride;
    row(3, ran && runsOn && g.largest <= g.bound && c.largest > c.bound,
      `no stop and no jump: gathering, it covers ${num(least, 3)} to ${num(most, 3)} m a tick, and its gallop covered ${num(g.stride, 3)} (bar within a tenth of that); its largest move in one tick is ${num(g.largest, 3)} m at tick ${g.jumpAt} (bar ${num(g.bound, 3)}: the bird's ${num(fast.wings * STEP, 3)} m a tick at ${num(fast.wings, 1)} m/s and its share of the way up to it). Control, moved 3 m by hand at tick 5: ${num(c.largest, 3)} m at tick ${c.jumpAt} (bar ${num(c.bound, 3)}, must be over)`);

    // Row 4. Only a run is carried. From a standstill the horse takes wing after its peaceful windup
    // and is drawn where it was drawn before the fix; from a gallop it is carried forward.
    const off = Math.max(0, ...s.planted) * 1000, carried = Math.max(0, ...g.planted);
    row(4, still.form === 'human' && still.speed < 0.01 && still.after === 'bird' && s.drawn.length >= 20 && off <= 1 && ran && carried >= 1,
      `only a run is carried: from a standstill (${num(still.speed, 2)} m/s) it takes wing (${still.after}), the horse is drawn for ${s.drawn.length} ticks and is never more than ${num(off, 3)} mm from the old path, planted and then straight to the bird (bar 1 mm); from the gallop it is up to ${num(carried)} m from it (bar at least 1 m)`);

    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) {
      console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
      rows.push(false);
    }
  });
} finally {
  await server.close();
}
const good = rows.filter(Boolean).length;
console.log(`${good}/4 rows ok`);
process.exitCode = good === 4 && rows.length === 4 ? 0 : 1;
