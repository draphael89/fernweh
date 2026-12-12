// The judge of the journey: one trip through seed 42 using nothing but the input actions a
// player has, from Take wing to the standing stone and back into the air.
//   node tools/journey.mjs [--time] [--frames DIR] [--calm] [--no-handoff] [--size 2429x1366]
// --time measures every frame; --frames saves a picture every fourth tick for a video.
// --calm and --no-handoff are the controls, and must fail.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const has = (k) => process.argv.includes(k);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const [width, height] = arg('--size', has('--time') ? '2429x1366' : arg('--frames', null) ? '1280x720' : '800x450').split('x').map(Number);
const frames = arg('--frames', null);
const root = arg('--root', undefined);
// Where the trip starts. It is where seed 42 woke when the route below and its bars were settled,
// and the bird is put there before Take wing, so that the trip goes on judging the journey and not
// wherever the game has since chosen to wake. (The address's at= would not do: it moves the survey
// that lays the whole land out, and the arch, the mark and the stone with it.)
const START = { x: 2169.5678925397833, y: 62, z: 2738.9680027786235, yaw: -2.9075431984873896 };
const place = (p) => `x ${p.x.toFixed(1)}, y ${p.y.toFixed(1)}, z ${p.z.toFixed(1)}, yaw ${p.yaw.toFixed(3)}`;

// Runs inside the page. Each frame it looks at where it is and holds the keys a person would.
const BOT = `(() => {
  const F = __fernweh, D = F.debug, H = D.land;
  // Into the carving on the western bank: over its north side, and onto the cut coil there.
  const MARK = { gate: [262, 5612], entry: [186, 5672] };
  const PLACES = { arch: [929, 4896], ridgeIn: [1735, 5560], ridgeOut: [1760, 6150], turn: [1745, 5990], ford: [1712, 5879], bank: [1622, 5886], stone: [1548, 5352] };
  const SHORE = [[1634, 5850], [1648, 5760], [1664, 5660], [1680, 5540], [1688, 5440], [1662, 5384], [1634, 5369], [1610, 5360], [1580, 5356]];
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const NOTCH = 1.26;
  const held = new Set();
  const hold = (a, on) => { if (on && !held.has(a)) { F.input.hold(a); held.add(a); } else if (!on && held.has(a)) { F.input.release(a); held.delete(a); } };
  const tap = (a) => F.input.tap(a, 2);
  const J = { stage: 'arch', t: 0, since: 0, done: {}, times: [], change: 0, log: [], wp: 0, passes: 0 };
  const mark = (k, v) => { if (J.done[k] === undefined) { J.done[k] = v; J.log.push([+(J.t / 120).toFixed(1), k, v]); } };
  const next = (s) => { J.stage = s; J.since = 0; };
  const toward = (b, p) => Math.atan2(p[0] - b.x, -(p[1] - b.z));
  const dist = (b, p) => Math.hypot(p[0] - b.x, p[1] - b.z);
  function fly(b, p, alt, { still = false } = {}) {
    const e = wrap(toward(b, p) - b.yaw);
    hold('right', e > 0.06); hold('left', e < -0.06);
    const want = Math.max(-0.45, Math.min(0.4, (alt - b.y) / 130));
    if (still) { hold('up', false); hold('down', false); hold('flap', false); return; }
    hold('up', b.pitch < want - 0.05); hold('down', b.pitch > want + 0.05);
    hold('flap', alt > b.y + 15 || b.speed < 36);
  }
  // Steering the horse: the eyes lead and the legs follow.
  function ride(b, heading, gallop, go = true) {
    const e = wrap(heading - D.traveller.look.yaw);
    hold('right', e > 0.09); hold('left', e < -0.09);
    hold('up', go); hold('dive', gallop);
  }
  // Along a shore: toward the mark, but around whatever is steep or deep.
  function feel(b, p) {
    const base = toward(b, p);
    let best = base, score = -1e9;
    for (const off of [0, -0.35, 0.35, -0.7, 0.7, -1.1, 1.1]) {
      let s = -Math.abs(off) * 3;
      for (const r of [5, 11, 19]) {
        const h = H.heightAt(b.x + Math.sin(base + off) * r, b.z - Math.cos(base + off) * r);
        const rise = (h - Math.max(b.y, -1)) / r;
        s -= (h < -1.2 ? 4 : 0) + Math.max(0, rise - 0.35) * 14;
      }
      if (s > score) { score = s; best = base + off; }
    }
    return best;
  }
  J.tick = () => {
    const b = D.traveller.body();
    J.t += 2; J.since += 2;
    if (J.stage === 'arch') {
      const d = dist(b, PLACES.arch);
      fly(b, PLACES.arch, 150);
      J.arch = Math.min(J.arch ?? 1e9, d);
      if (d < 330 || J.since > 120 * 90) { mark('passed the arch', Math.round(J.arch)); next('tomark'); }
    } else if (J.stage === 'tomark') {
      fly(b, MARK.gate, 95);
      if (dist(b, MARK.gate) < 110) next('markfinal');
      else if (J.since > 120 * 60) next('toridge');
    } else if (J.stage === 'markfinal') {
      fly(b, MARK.entry, 52);
      if (dist(b, MARK.entry) < 105 && b.agl < 32) { for (const a of ['flap', 'up', 'down', 'left', 'right']) hold(a, false); tap('transform'); next('marktouch'); }
      else if (J.since > 120 * 20) next('tomark');
    } else if (J.stage === 'marktouch') {
      if (D.traveller.form === 'human') next('tocut');
      else if (J.since > 120 * 6) next('tomark');
    } else if (J.stage === 'tocut') {
      ride(b, toward(b, MARK.entry), false, true);
      if (H.cutAt(b.x, b.z) > 0.35) { for (const a of ['left', 'right']) hold(a, false); mark('rode into the carved cut', +H.cutAt(b.x, b.z).toFixed(2)); next('inmark'); }
      else if (J.since > 120 * 40) { J.log.push([J.t / 120, 'never found the cut', Math.round(dist(b, MARK.entry))]); next('leave'); }
    } else if (J.stage === 'inmark') {
      // Creep along the coil so the horse can stop before the path bends away
      // from the notch. The player leaves both steering and looking alone.
      hold('left', false); hold('right', false); hold('dive', false); hold('crouch', true); hold('up', true);
      const off = Math.abs(wrap(D.traveller.look.yaw - NOTCH)) * 180 / Math.PI;
      if (J.since > 240 && off < 9 && H.cutAt(b.x, b.z) > 0.35) { J.facing = 0; next('breath'); }
      else if (J.since > 120 * 30) { J.log.push([J.t / 120, 'the eyes never came round (deg off)', Math.round(off)]); next('leave'); }
    } else if (J.stage === 'breath') {
      hold('up', false);
      const off = Math.abs(wrap(D.traveller.look.yaw - NOTCH)) * 180 / Math.PI;
      if (J.since > 90 && b.speed < 0.3 && off <= 20 && H.cutAt(b.x, b.z) > 0.25) J.facing += 2 / 120;
      if (J.since > 120 * 5.5) { mark('a breath in the mark, facing the notch (s)', +J.facing.toFixed(1)); next('leave'); }
    } else if (J.stage === 'leave') {
      for (const a of ['up', 'dive', 'left', 'right', 'crouch']) hold(a, false);
      if (J.since === 20 && D.traveller.form === 'human') tap('transform');
      // Out over the headland first, so the ridge is met running along it, not across it.
      if (J.since > 120 * 3) next('around');
    } else if (J.stage === 'toridge') {
      fly(b, PLACES.ridgeIn, 70);
      // The climb is measured from where the ridge is met, until the bird is lower than that.
      if (dist(b, PLACES.ridgeIn) < 130) { next('ridge'); J.low = b.y; J.climb = 0; J.entry = [+b.speed.toFixed(0), +b.pitch.toFixed(2)]; }
    } else if (J.stage === 'ridge') {
      // Wings still, level, along the windward wall: whatever climb there is, the wind gave.
      fly(b, PLACES.ridgeOut, 0, { still: true });
      const energy = b.y + (b.speed * b.speed) / 31;
      if (J.e0 === undefined) { J.e0 = energy; J.e0at = J.since; }
      if (J.since - J.e0at >= 120 * 12) mark('ridge energy gained in 12 s (m)', Math.round(energy - J.e0));
      const wing = D.flight.state;
      if (b.y <= J.low) { J.air = 0; J.nose = 0; J.entry = [+b.speed.toFixed(0), +b.pitch.toFixed(2)]; }
      J.air = (J.air || 0) + wing.updraft * 2 / 120;
      J.nose = (J.nose || 0) + Math.sin(wing.pitch) * wing.speed * 2 / 120;
      J.low = Math.min(J.low, b.y);
      J.climb = Math.max(J.climb, b.y - J.low);
      if (J.climb >= 30) { if (J.done['lifted on the ridge (m)'] === undefined) J.log.push([+(J.t / 120).toFixed(1), 'that climb, from its lowest point', 'rising air ' + J.air.toFixed(0) + ' m, nose-up flight ' + J.nose.toFixed(0) + ' m, from ' + J.entry[0] + ' m/s at pitch ' + J.entry[1]]); mark('rising air in that climb (m)', Math.round(J.air)); mark('lifted on the ridge (m)', Math.round(J.climb)); if (J.ridgeOnly) next('end'); }
      if (J.done['lifted on the ridge (m)'] !== undefined && J.done['ridge energy gained in 12 s (m)'] !== undefined) next('descend');
      else if (J.done['ridge energy gained in 12 s (m)'] !== undefined && (b.z > 6080 || J.since > 120 * 22)) { J.passes++; J.log.push([+(J.t / 120).toFixed(1), 'ridge pass ' + J.passes + ', best climb so far (m)', Math.round(J.climb)]); if (J.passes >= 3) { J.log.push([J.t / 120, 'no lift: best climb (m)', Math.round(J.climb)]); next(J.control ? 'end' : 'descend'); } else next('around'); }
    } else if (J.stage === 'around') {
      fly(b, [1560, 5000], 90);
      if (dist(b, [1560, 5000]) < 220 || J.since > 120 * 60) next('toridge');
    } else if (J.stage === 'descend') {
      // Come round north of the ford and slide down onto it.
      fly(b, [1730, 5560], 45);
      if (dist(b, [1730, 5560]) < 90 || J.since > 120 * 60) next('final');
    } else if (J.stage === 'final') {
      fly(b, PLACES.ford, 9);
      const d = dist(b, PLACES.ford);
      if (d < 125 && b.agl < 32 && Math.abs(wrap(toward(b, PLACES.ford) - b.yaw)) < 0.5) { hold('dive', true); hold('down', false); hold('flap', false); tap('transform'); next('touch'); }
      else if (J.since > 120 * 25) next('descend');
    } else if (J.stage === 'touch') {
      hold('left', false); hold('right', false);
      hold('dive', true);
      if (D.traveller.form === 'human') { next('landed'); J.at = [b.x, b.z]; J.wet = 0; }
      else if (J.since > 120 * 6) next('descend');
    } else if (J.stage === 'landed') {
      ride(b, toward(b, PLACES.bank), true);
      if (J.since <= 240 && J.since % 20 === 0) J.log.push([+(J.t / 120).toFixed(2), 'after landing', [+b.speed.toFixed(1), b.gait, +H.heightAt(b.x, b.z).toFixed(1), Math.round(b.x), Math.round(b.z), +b.heading.toFixed(2), +D.traveller.look.yaw.toFixed(2), +(D.traveller.walker.state.slope).toFixed(2)].join(' ')]);
      if (J.since >= 120 && J.done['speed a second after landing'] === undefined) mark('speed a second after landing', +b.speed.toFixed(1));
      const under = H.heightAt(b.x, b.z);
      if (under < -0.05 && b.speed > 7) J.wet += Math.hypot(b.x - J.at[0], b.z - J.at[1]);
      J.at = [b.x, b.z];
      if (J.wet >= 40) mark('galloped through the ford (m)', Math.round(J.wet));
      if (dist(b, PLACES.bank) < 16 || J.since > 120 * 30) { mark('ford water crossed (m)', Math.round(J.wet)); next('shore'); J.wp = 0; }
    } else if (J.stage === 'shore') {
      const p = J.wp < SHORE.length ? SHORE[J.wp] : PLACES.stone;
      // Releasing Shift while still holding forward keeps accelerating. Come down to
      // a canter at the grove entrance and follow the path between its trunks.
      const inGrove = dist(b, PLACES.stone) < 115;
      hold('crouch', inGrove && b.speed > 8);
      ride(b, inGrove ? toward(b, p) : feel(b, p), !inGrove && b.speed < 30);
      if (dist(b, p) < (inGrove ? 8 : 22)) J.wp++;
      if (dist(b, PLACES.stone) < 26) next('approach');
      else if (J.since > 120 * 150) { J.log.push([J.t / 120, 'lost on the shore', Math.round(dist(b, PLACES.stone))]); next('end'); }
    } else if (J.stage === 'approach') {
      const d = dist(b, PLACES.stone);
      hold('dive', false);
      hold('crouch', true);
      ride(b, toward(b, PLACES.stone), false, d > 3.6);
      if (d <= 4.4 && b.speed <= 0.5) { mark('halted at the stone (m)', +d.toFixed(1)); next('read'); }
      else if (J.since > 120 * 40) { J.log.push([J.t / 120, 'never halted', +d.toFixed(1)]); next('end'); }
    } else if (J.stage === 'read') {
      for (const a of ['up', 'left', 'right', 'crouch']) hold(a, false);
      if (J.since === 40) tap('rollRight');
      hold('sing', J.since > 420 && J.since < 1260);
      if (D.mystery.read.length && J.since > 60) mark('read the stone', D.mystery.read[0]);
      if (D.mystery.phase !== 'quiet') mark('the hush came', D.mystery.phase);
      if (J.since > 1300) next('away');
    } else if (J.stage === 'away') {
      ride(b, toward(b, [1380, 5240]), J.since > 120);
      if ((b.speed > 16 && J.since > 480) || J.since > 120 * 14) { J.ground = b.speed; tap('transform'); next('wing'); }
    } else if (J.stage === 'wing') {
      for (const a of ['left', 'right', 'dive', 'up']) hold(a, false);
      if (J.since === 6) mark('lift-off speed', +b.speed.toFixed(1));
      if (J.since === 120) mark('ground speed kept at takeoff', +(b.speed / Math.max(J.ground, 0.1)).toFixed(2));
      if (J.since === 120) J.log.push([J.t / 120, 'takeoff', 'from ' + J.ground.toFixed(1) + ' m/s to ' + b.speed.toFixed(1)]);
      if (J.since > 480) next('end');
    } else if (J.stage === 'end') {
      for (const a of [...held]) hold(a, false);
      J.over = true;
    }
    return D.traveller.form + ':' + J.stage;
  };
  window.journey = J;
  J.run = (n, timed) => {
    const gl = D.renderer.gl, px = new Uint8Array(4);
    let last = D.traveller.form;
    for (let i = 0; i < n && !J.over; i++) {
      J.tick();
      const t0 = performance.now();
      // Timed frames are drawn as live play draws them; step() is the capture path, which
      // redraws every shadow map and loads everything at once, every frame.
      if (timed) F.frame(); else F.step(2);
      if (timed) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const now = D.traveller.form;
        if (now !== last) J.change = 90;
        last = now;
        const made = D.renderer.land.regens || 0;
        J.times.push([performance.now() - t0, J.change > 0 ? 1 : 0, J.stage, made - (J.made ?? made), D.renderer.shadows.stats.drawn]);
        J.made = made;
        J.change--;
      }
    }
    return !!J.over;
  };
  return true;
})()`;

const server = await startServer({ quiet: true, root });
let failed = 0;
try {
  await withPage({ width, height }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&roam=1&mode=title&compass=0&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    const woke = await evaluate(`(() => {
      const flight = __fernweh.debug.flight, s = flight.state;
      const woke = { x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw };
      flight.place(${JSON.stringify(START)});
      return woke;
    })()`);
    // Not a bar: a moved start is no fault of the journey. It is said, so that nobody takes this
    // trip for the game's own first minutes.
    console.log(['x', 'y', 'z', 'yaw'].every((k) => woke[k] === START[k])
      ? `note  the trip starts from the pinned place (${place(START)}), and the game still wakes there`
      : `note  the trip starts from the pinned place (${place(START)}), but the game no longer wakes there: it wakes ${Math.hypot(woke.x - START.x, woke.y - START.y, woke.z - START.z).toFixed(1)} m away (${place(woke)}). This trip judges the journey from the old place, not from the game's own start`);
    await evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' })), window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter' })), true)`);
    await evaluate(BOT);
    // The no-wind control has only the climb to answer, and ends once it has.
    if (has('--calm')) await evaluate(`import('/src/world/gust.js').then((m) => (m.stillAir(true), journey.control = true))`);
    // --ridge stops once the climb is answered, to look into it.
    if (has('--ridge')) await evaluate('(journey.ridgeOnly = journey.control = true)');
    if (has('--no-handoff')) await evaluate('(__fernweh.debug.traveller.handoff = false, true)');
    if (frames) mkdirSync(frames, { recursive: true });
    let n = 0, luma = null;
    // A filmed run takes one turn of this loop per frame, so it needs room for the whole trip.
    for (let k = 0; k < (frames ? 13000 : 4000); k++) {
      let over;
      if (frames) {
        // Run and read the picture in one turn: afterwards the canvas has been handed on and reads black.
        const shot = await evaluate("(() => { const over = journey.run(2, false); return { over, url: document.getElementById('world').toDataURL('image/jpeg', 0.9) }; })()");
        over = shot.over;
        const url = shot.url;
        writeFileSync(join(frames, `f${String(n++).padStart(5, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
      } else over = await evaluate(`journey.run(300, ${has('--time')})`);
      if (luma === null && (await evaluate("journey.stage === 'read'"))) {
        luma = await evaluate(`(async () => {
          const img = new Image();
          img.src = __fernweh.capture(8);
          await img.decode();
          const c = document.createElement('canvas'); c.width = 320; c.height = 180;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0, 320, 180);
          const d = g.getImageData(0, 0, 320, 180).data;
          let s = 0;
          for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          return s / (d.length / 4);
        })()`);
        console.log(`mean luma at the stone: ${luma.toFixed(1)} (clock ${(await evaluate('__fernweh.info().hours')).toFixed(2)} h)`);
      }
      if (over || (await evaluate('journey.t')) > 120 * 420) break;
    }
    const J = JSON.parse(await evaluate('JSON.stringify({ done: journey.done, log: journey.log, t: journey.t, stage: journey.stage })'));
    for (const [t, what, v] of J.log) console.log(`${String(t).padStart(6)} s  ${what}: ${v}`);
    const d = J.done;
    const bars = [
      ['passed within 400 m of the arch', d['passed the arch'] <= 400],
      ['stood in the carved cut facing the notch for a breath (3.5 s)', d['a breath in the mark, facing the notch (s)'] >= 3.5],
      ['climbed 30 m on the ridge with wings still', d['lifted on the ridge (m)'] >= 30],
      // The climb alone can be had without any wind, by nosing up and trading speed; energy height
      // (docs/calling.md) cannot.
      ['the wind adds at least 20 m of energy height in 12 s on the ridge', d['ridge energy gained in 12 s (m)'] >= 20],
      ['still 12 m/s a second after the skim landing', d['speed a second after landing'] >= 12],
      ['galloped 40 m through the ford', d['galloped through the ford (m)'] >= 40],
      ['halted within 6 m of the stone', d['halted at the stone (m)'] <= 6],
      ['read it, and calling brought the hush', d['read the stone'] !== undefined && d['the hush came'] !== undefined],
      ['takeoff kept 80% of ground speed', d['ground speed kept at takeoff'] >= 0.8],
      // The bar above cannot fail for a bird, which is always the faster: this one can.
      ['a gallop lifts off at least 10 m/s faster than a standing start (23)', d['lift-off speed'] >= 33],
      ['within six minutes', J.t <= 120 * 360 && J.stage === 'end'],
    ];
    for (const [name, ok] of bars) { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; }
    console.log(`trip of ${(J.t / 120 / 60).toFixed(1)} minutes of game time, ending at "${J.stage}"`);
    if (has('--time')) {
      const times = JSON.parse(await evaluate('JSON.stringify(journey.times)'));
      const all = times.map((x) => x[0]).sort((a, b) => a - b), at = (q) => all[Math.floor(all.length * q)].toFixed(1);
      const worst = Math.max(...times.filter((x) => x[1]).map((x) => x[0]));
      console.log(`${all.length} frames at ${width}x${height}: median ${at(0.5)} ms, 95th ${at(0.95)} ms, worst while changing shape ${worst.toFixed(1)} ms`);
      if (all[all.length >> 1] > 16.7 || all[Math.floor(all.length * 0.95)] > 22 || worst > 50) failed++;
      // Where the slow frames are, and what else the frame was doing.
      const group = (key) => {
        const g = new Map();
        for (const x of times) { const k = key(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x[0]); }
        return [...g].map(([k, v]) => { v.sort((a, b) => a - b); return `${k} ${v[v.length >> 1].toFixed(1)}/${v[Math.floor(v.length * 0.95)].toFixed(1)} (${v.length}, ${v.filter((t) => t > 22).length} slow)`; });
      };
      console.log(['by stage (median/95th ms):', ...group((x) => x[2])].join(' | '));
      console.log('by ground rebuilt this frame: ' + group((x) => 'levels ' + x[3]).join('; '));
      console.log('by shadow maps drawn: ' + group((x) => 'maps ' + x[4]).join('; '));
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 8).join('\n  ')); failed++; }
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
