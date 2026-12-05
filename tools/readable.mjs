// How far off can each kind of place be read? For places of every kind, the camera is set at
// growing distances with a clear line to them, and the frame is drawn with and without the
// place and its sign. Range: the farthest distance where at least 60 pixels change (a channel
// by 12 or more) in a 960×540 frame, counted around where the place stands on screen. The same
// frame drawn twice must change nothing. Writes tools/ranges.json for tools/explore.mjs.
//   node tools/readable.mjs [--world 42] [--out tools/ranges.json] [--pictures DIR] [--root DIR]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { PIXELS, CHANNEL } from './readable-bars.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const world = Number(arg('--world', '42'));
const out = arg('--out', new URL('./ranges.json', import.meta.url).pathname);
const pictures = arg('--pictures', null);
const root = arg('--root', undefined);
const DISTANCES = [150, 300, 500, 800, 1200, 1700, 2300, 3000, 4000, 5200, 6500];


const LIB = `(() => {
  const F = __fernweh, D = F.debug, H = D.land;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const surface = (x, z) => Math.max(H.heightAt(x, z), 0);
  // Every kind of place the build has, with where it stands and how tall it is.
  const all = () => {
    if (D.calls && D.calls.places.length) return D.calls.places.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, z: p.z }));
    const out = D.wonders.list.map((w) => ({ id: w.id, kind: w.kind, x: w.pos[0], y: w.pos[1] + (w.kind === 'arch' ? 90 : w.kind === 'tree' ? 170 : w.kind === 'spire' ? 110 : 0), z: w.pos[2] }));
    for (const s of D.mystery.sites.stones) out.push({ id: s.id, kind: 'stone', x: s.x, y: surface(s.x, s.z) + 3, z: s.z });
    for (const f of D.mystery.sites.figures) out.push({ id: f.id, kind: 'figure', x: f.x, y: surface(f.x, f.z) + 1, z: f.z });
    return out;
  };
  // Only the kind being judged is taken away (with the signs), so nothing else in the box counts.
  const hide = (kind, on, id) => {
    if (D.signs) D.signs.without = on ? id : null;
    const R = D.renderer;
    R.skip.solid1 = on && ['arch', 'tree', 'isles', 'spire'].includes(kind);   // wonder structures
    R.skip.solid5 = on && kind === 'stone';                                   // standing stones
    window.hidMarks = on && kind === 'figure';
  };
  const marks = D.mystery.marks.bind(D.mystery);
  D.mystery.marks = (x, z) => (window.hidMarks ? { at: new Float32Array(16), size: new Float32Array(16) } : marks(x, z));
  let real = null;
  // Counters that colour a still frame are rewound, so the same frame always comes out the same.
  const draw = () => { D.renderer.frameCount = 0; D.renderer.shadows.frame = 0; D.renderer.resetHistory(); return F.capture(24); };
  const pixels = (url) => new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      done({ w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data });
    };
    img.src = url;
  });
  window.readable = {
    kinds() { return [...new Set(all().map((p) => p.kind))]; },
    of(kind, n) { const me = D.traveller.body(); return all().filter((p) => p.kind === kind).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)).slice(0, n); },
    // A viewpoint d metres off with a clear line to the place, or null.
    async look(p, d) {
      F.teleport({ x: p.x, y: Math.max(p.y, 0) + 600, z: p.z, yaw: 0, pitch: 0, speed: 40 });
      for (let i = 0; i < 4; i++) (F.tick || F.step)(30);
      // Things standing on the ground take their height from the ground, now that it is loaded.
      if (p.kind === 'stone' || p.kind === 'figure') p.y = surface(p.x, p.z) + (p.kind === 'stone' ? 3 : 1);
      for (let k = 0; k < 16; k++) {
        const a = k * 0.3927, x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d;
        F.teleport({ x, y: 900, z, yaw: a + Math.PI, pitch: 0, speed: 40 });
        const y = Math.max(surface(x, z) + 50, p.y + 20);
        let clear = true;
        for (let s = 1; s < 24 && clear; s++) { const f = s / 24 * 0.93; clear = surface(x + (p.x - x) * f, z + (p.z - z) * f) < y + (p.y - y) * f - 1; }
        if (clear) return { eye: [x, y, z], d, y: p.y };
      }
      return null;
    },
    // Changed pixels around the place when it and its sign are hidden, and when nothing changes.
    async measure(p, v) {
      p.y = v.y;
      const f = unit([p.x - v.eye[0], p.y - v.eye[1], p.z - v.eye[2]]), r = unit(cross(f, [0, 1, 0])), u = cross(r, f);
      F.teleport({ x: v.eye[0] - f[0] * 60, y: v.eye[1] + 40, z: v.eye[2] - f[2] * 60, yaw: Math.atan2(f[0], -f[2]), pitch: 0, speed: 40 });
      (F.tick || F.step)(2);
      const cam = D.camera;
      real = real || cam.sample;
      cam.sample = () => ({ pos: v.eye, forward: f, right: r, up: u, fov: 1.0, mode: 'chase' });
      hide(p.kind, false, p.id); draw();                  // let the place finish arriving
      const a = await pixels(draw()); const again = await pixels(draw());
      hide(p.kind, true, p.id); const url = draw(); const b = await pixels(url);
      hide(p.kind, false, p.id);
      const shown = draw();
      cam.sample = real;
      // The place stands at the middle of the frame; its sign may rise well above it.
      const count = (m, n) => {
        let c = 0;
        for (let y = Math.max(0, m.h / 2 - 220 | 0); y < Math.min(m.h, m.h / 2 + 80); y++) {
          for (let x = m.w / 2 - 110 | 0; x < m.w / 2 + 110; x++) {
            const i = (y * m.w + x) * 4;
            if (Math.abs(m.d[i] - n.d[i]) >= ${CHANNEL} || Math.abs(m.d[i + 1] - n.d[i + 1]) >= ${CHANNEL} || Math.abs(m.d[i + 2] - n.d[i + 2]) >= ${CHANNEL}) c++;
          }
        }
        return c;
      };
      return { changed: count(a, b), same: count(a, again), shown };
    },
  };
  return true;
})()`;

const server = await startServer({ quiet: true, root });
const ranges = {};
let failed = 0;
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${world}&paused=1&quality=1&compass=0` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate("(__fernweh.setMode('fly'), __fernweh.setTime(15), true)");
    await evaluate(LIB);
    // Let the sites be surveyed round the waking place.
    await evaluate('(__fernweh.tick || __fernweh.step)(240), true');
    let worstSame = 0;
    for (const kind of await evaluate('readable.kinds()')) {
      const places = await evaluate(`readable.of('${kind}', 3)`);
      const best = [];
      for (const [i, p] of places.entries()) {
        let range = 0, missed = 0;
        const row = [];
        for (const d of DISTANCES) {
          const v = await evaluate(`readable.look(${JSON.stringify(p)}, ${d})`);
          if (!v) { row.push(`${d}:blocked`); continue; }
          const m = await evaluate(`readable.measure(${JSON.stringify(p)}, ${JSON.stringify(v)})`);
          worstSame = Math.max(worstSame, m.same);
          row.push(`${d}:${m.changed}`);
          if (m.changed >= PIXELS) { range = d; missed = 0; } else if (++missed >= 2) break;
          if (pictures && i === 0) { mkdirSync(pictures, { recursive: true }); writeFileSync(join(pictures, `${kind}-${d}.png`), Buffer.from(m.shown.split(',')[1], 'base64')); }
        }
        best.push(range);
        console.log(`${kind.padEnd(7)} ${p.id.padEnd(16)} range ${String(range).padStart(5)} m   ${row.join(' ')}`);
      }
      best.sort((a, b) => a - b);
      ranges[kind] = best[best.length >> 1] ?? 0;     // the middle of the places tried
    }
    console.log('ranges (m):', JSON.stringify(ranges));
    const ok = worstSame === 0;
    console.log(`${ok ? 'pass' : 'FAIL'}  control: the same frame twice changes nothing  (${worstSame} pixels)`);
    if (!ok) failed++;
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) { console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  ')); failed++; }
  });
  writeFileSync(out, JSON.stringify(ranges, null, 1) + '\n');
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
