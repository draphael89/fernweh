// The far lands (src/world/provinces.js): home is still made by its own generator and by nothing
// else, every texel of the drawn land was written by one of the two, ground wholly about home is
// drawn by the shader it always was, the land keeps under its ceilings, a summit of 4 km or more stands in sight of where the world wakes, and the volcano
// stands where script says it does.
//   node tools/far-lands-check.mjs [--seeds 42,7] [root]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { HOME_RADIUS, FAR_FULL, LAND_CEILING, HOME_CEILING, homeVolcano } from '../src/world/provinces.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const seeds = arg('--seeds', '42,7').split(',').map(Number);
const root = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--seeds');

const probe = (vent) => `(() => {
  const F = __fernweh, land = F.debug.land, gl = F.debug.renderer.gl;
  const R = ${HOME_RADIUS}, FULL = ${FAR_FULL};
  let s = 4242;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const home = [], far = [];
  for (let i = 0; i < 6000; i++) { const r = R * Math.sqrt(rnd()), a = rnd() * 6.283185307; home.push([Math.cos(a) * r, Math.sin(a) * r]); }
  for (let i = 0; i < 1500; i++) { const r = R - rnd() * 40, a = rnd() * 6.283185307; home.push([Math.cos(a) * r, Math.sin(a) * r]); }
  for (let i = 0; i < 6000; i++) { const r = FULL + (58000 - FULL) * Math.sqrt(rnd()), a = rnd() * 6.283185307; far.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const flat = (rows) => { const a = new Float32Array(rows.length * 4); rows.forEach((r, i) => a.set([r.h, r.ridge, r.temp, r.moist], i * 4)); return new Uint32Array(a.buffer); };
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
  const out = { texels: [], levels: [], top: { home: -1e9, far: -1e9 } };
  for (const texel of [2, 16, 128]) {
    // Home and the far lands asked in the same rows, as the game asks them, against each asked
    // of home's own generator alone.
    const both = land.query(home.concat(far), texel);
    const mixed = flat(both);
    const alone = flat(land.query(home, texel, false, true)), farFirst = flat(land.query(far, texel, false, true));
    out.texels.push({ texel, home: differ(mixed.subarray(0, home.length * 4), alone), far: differ(mixed.subarray(home.length * 4), farFirst) });
    both.forEach((r, i) => { const k = i < home.length ? 'home' : 'far'; if (r.h > out.top[k]) out.top[k] = r.h; });
  }
  // The drawn land: a scatter of every level's texels against the land asked again.
  const px = new Float32Array(1024 * 1024 * 4);
  for (let l = 0; l < 7; l++) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, land.heightTargets[l].fb);
    gl.readPixels(0, 0, 1024, 1024, gl.RGBA, gl.FLOAT, px);
    const texel = 2 * 2 ** l, ox = land.clip[l * 4], oz = land.clip[l * 4 + 1];
    const pts = [], got = [];
    for (let j = 0; j < 1024; j++) for (let i = (j * 13) % 61; i < 1024; i += 61) { pts.push([ox + (i + 0.5) * texel, oz + (j + 0.5) * texel]); got.push(px[(j * 1024 + i) * 4]); }
    const asked = land.query(pts, texel, true);
    let stale = 0, worst = 0;
    asked.forEach((r, i) => { const d = Math.abs(r.h - got[i]); if (d > worst) worst = d; if (d > 2) stale++; });
    out.levels.push({ checked: pts.length, stale, worst });
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  // The skyline from where the world wakes: the highest ground that nothing nearer hides,
  // within the distance the far edge of the world begins to melt at.
  const eye = F.debug.flight.state.pos;
  const radii = [];
  for (let r = 300; r <= 38000; r *= 1.02) radii.push(r);
  out.sight = { h: 0 };
  for (let b = 0; b < 360; b += 1) {
    const a = b * Math.PI / 180, sx = Math.sin(a), sz = -Math.cos(a);
    const rows = land.query(radii.map((r) => [eye[0] + sx * r, eye[2] + sz * r]), 64);
    let horizon = -9;
    rows.forEach((row, i) => {
      const el = Math.atan2(Math.max(row.h, 0) - eye[1], radii[i]);
      if (el >= horizon && row.h > out.sight.h) out.sight = { h: row.h, bearing: b, away: radii[i], above: el * 180 / Math.PI };
      if (el > horizon) horizon = el;
      if (row.h > out.top.far && Math.hypot(eye[0] + sx * radii[i], eye[2] + sz * radii[i]) > R) out.top.far = row.h;
    });
  }
  // The volcano where script says it stands: a rim about a crater, and a cone falling away.
  const v = ${JSON.stringify(vent)}, rc = 0.05 * v.reach + 220;
  const ring = (r) => land.query(Array.from({ length: 96 }, (_, k) => [v.x + Math.cos(k / 96 * 6.283185307) * r, v.z + Math.sin(k / 96 * 6.283185307) * r]), 16).map((row) => row.h);
  const rim = ring(rc * 1.05), flank = ring(v.reach * 0.5);
  out.volcano = { rim: Math.max(...rim), low: Math.min(...rim), floor: land.query([[v.x, v.z]], 16)[0].h, flank: flank.reduce((a, b) => a + b, 0) / flank.length };
  out.eye = eye.slice();
  // The ground's two shaders: the one it always had, and its twin taught the far lands.
  const G = F.debug.renderer.ground;
  const fs = (p) => gl.getShaderSource(gl.getAttachedShaders(p.prog).find((sh) => gl.getShaderParameter(sh, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER));
  F.capture(2);
  out.ground = { home: fs(G.program).includes('farLands('), far: fs(G.programFar).includes('farLands('), patches: [G.countHome, G.countFar] };
  return out;
})()`;

let failed = 0;
const say = (ok, name, detail) => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`); };
const server = await startServer({ quiet: true, root });
try {
  for (const seed of seeds) {
    await withPage({ width: 640, height: 360 }, async ({ send, waitFor, evaluate, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1&quality=0.5` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
      const vent = homeVolcano(seed);
      const o = await evaluate(probe(vent));
      console.log(`far-lands-check (world ${seed})`);
      say(o.texels.every((t) => t.home === 0), 'home is made by its own generator alone', o.texels.map((t) => `texel ${t.texel}: ${t.home} of 30000 words differ`).join(', '));
      say(o.texels.every((t) => t.far > 0), 'the far lands are another land (control)', o.texels.map((t) => `texel ${t.texel}: ${t.far} of 24000 words differ`).join(', '));
      say(o.levels.every((l) => l.stale === 0), 'every texel of the drawn land was written', o.levels.map((l, i) => `level ${i}: ${l.stale} of ${l.checked} stale (worst ${l.worst.toFixed(3)} m)`).join(', '));
      say(o.top.home < HOME_CEILING && o.top.far < LAND_CEILING, 'the land keeps under its ceilings', `home ${o.top.home.toFixed(0)} m < ${HOME_CEILING}, far lands ${o.top.far.toFixed(0)} m < ${LAND_CEILING}`);
      say(o.sight.h >= 4000, 'a summit of 4 km or more in sight of the wake', `${o.sight.h.toFixed(0)} m on bearing ${o.sight.bearing}, ${(o.sight.away / 1000).toFixed(1)} km away, ${o.sight.above.toFixed(1)} degrees above the eye at ${o.eye.map(Math.round)}`);
      say(o.volcano.rim > 5000 && o.volcano.floor < o.volcano.rim - 250 && o.volcano.flank < o.volcano.rim - 2000, 'the volcano stands where script says', `vent ${Math.round(vent.x)}, ${Math.round(vent.z)}: rim ${o.volcano.rim.toFixed(0)} m (breached to ${o.volcano.low.toFixed(0)} m), crater floor ${o.volcano.floor.toFixed(0)} m, flank halfway out ${o.volcano.flank.toFixed(0)} m`);
      say(!o.ground.home && o.ground.far && o.ground.patches[0] > 0, 'ground wholly about home is drawn by the shader it always was', `home's shader knows the far lands: ${o.ground.home}; their twin does: ${o.ground.far}; patches in the waking view: ${o.ground.patches[0]} of home, ${o.ground.patches[1]} that reach past it`);
      const problems = logs.filter((l) => /^(exception|error):/.test(l));
      say(problems.length === 0, 'no errors on the page', problems.length ? [...new Set(problems)].slice(0, 3).join(' | ') : 'none');
    });
  }
} finally {
  await server.close();
}
console.log(failed ? `${failed} far-lands checks FAILED` : 'All far-lands checks passed.');
process.exit(failed ? 1 : 0);
