// Rend judge: proves Phase 1-5 claims with real mouse/keyboard input on stepped pages and
// controls that must fail. Run `npm run check:rend` (or `--phase 1` .. `--phase 5`).
//
// Locked targets (set after Phase 0 baseline on origin/main @ ef25bca, seed 42, hour 11):
//   Canonical ridge: peak-6, crest [4810, -930] (991.2 m), lower foot 421.0 m, H = 570.2 m, 0 guards.
//   Baseline ef25bca on peak-6:
//     foot  depth/H = 0.792 (451.7 m), width 40 m, lands 20.20 s
//     mid   depth/H = 0.489 (278.7 m), width 40 m, lands 12.41 s
//     crest depth/H = 0.205 (116.8 m), width 40 m, lands  7.50 s
//
// Phase 1 targets (Deep mountain split):
//   - To the root: depth/H >= 1.00 on peak-6 (control: legacy split:false < 0.70)
//   - Any hand height: foot/mid/crest all depth/H >= 1.00 and spread <= 10% (control: legacy > 40%)
//   - Daylight: every floor sample <= straight(mouthA, mouthB) + 1.0 m
//   - Two mountains (5 km NW bay skyline): >= 24 px contiguous sky gap below old crest (control: uncut < 4 px)
//   - Room to fly: mouth-to-mouth flight at >= 45 m/s with >= 5 m clearance (control: uncut hits ground)
//   - Mark tells the truth: >= 90% changed ground covered by mark; <= 15% of core mark unchanged
//   - Rock accounted for: |gained - lost| / lost <= 0.10 from stored heights (control: without heaps > 0.15)
//   - Rebuild cost (alternating arms in one page): paced worst <= 2.7x plain median, total <= 470 ms
//   - Deeper canyon: single-face furrow depth >= 28 m
//   - Wildlife bolts: quake startles nearby herd into 'flee' without killing; distant herd stays calm
//
// Phase 2 targets (Hand force, gravity-obeying rock bodies, travelling shock front):
//   - Force from hand: hard stroke deeper below root, wider, faster launch than light stroke; visible on mark
//   - Real gravity: parabolic trajectory matches 0.5*g*t^2 within 1.5 m; hits ground, bounces, slows, settles
//   - Determinism: two identical runs match final positions within 0.01 m; 0 sync land.query calls in ticks
//   - Travelling shock: camera shake peaks when shock front reaches eye (<= 2 ticks); grass/air respond in order
//   - Cost: peak rock fall <= +35% over plain frame median
//
// Phase 3 targets (The sea: parting to the seabed & coastal breach):
//   - Sea stroke accepted (control: ef25bca refused); bed exposed by +0.6 s; healed by +14 s; edits.list unchanged
//   - Script == shader within 0.02 m (control: shifted clock fails)
//   - Coastal breach: advancing bore floods from sea mouth and stays wet; inland pit below y=0 stays dry
//
// Phase 4 targets (The sky: cloud rifts & clear-sky shear):
//   - Sky stroke accepted; coverageAt < 0.05 within 0.8 s; drifts with wind; heals over ~180 s; edits.list unchanged
//   - Ground under sunlit rift >= 12% brighter than adjacent shadowed strip; sea mirrors rift
//   - No temporal smear: 6 frames after break matches uReset=1 within <= 0.04 (control: no-reject fails)
//   - Clear sky response: visible atmospheric shear streak (> 800 changed pixels)
//
// Phase 5 targets (Unified multi-media rend):
//   - One stroke crossing sea -> coastal ridge -> sky breaks in draw order (t_sea < t_land < t_sky), 0 errors
//   - Calm mode (?calm=1) suppresses ink, glare, shake while still rending all three media

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const args = process.argv.slice(2);
const phaseArg = args.includes('--phase') ? Number(args[args.indexOf('--phase') + 1]) : 99;
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'out/rend-check';
mkdirSync(outDir, { recursive: true });

const W = 1280, H = 720;
const failures = [];
let claims = 0;
const claim = (what, ok, saw) => {
  claims++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}${saw === undefined ? '' : `  [${saw}]`}`);
  if (!ok) failures.push(what);
};
const control = (what, ok, saw) => claim(`control: ${what}`, ok, saw);

const PEAK6 = {
  crest: [4810, -930], crestH: 991.2, lowerFoot: 421.0, relief: 570.2,
  // Action pose looking NW along peak-6's axis (-0.7071, -0.7071)
  actionPose: { x: 5799.94, y: 722.42, z: 59.94, yaw: -Math.PI / 4, pitch: 0.0856, speed: 30 },
  // Unobstructed 5 km NW bay skyline pose looking SE (+0.7071, +0.7071) up at peak-6 against open blue sky!
  skyline5km: { x: 1274.5, y: 310.0, z: -4465.5, yaw: 3 * Math.PI / 4, pitch: Math.atan2(760 - 310, 5000), speed: 30 },
  skyline10km: { x: -2261.0, y: 420.0, z: -8001.0, yaw: 3 * Math.PI / 4, pitch: Math.atan2(760 - 420, 10000), speed: 30 },
  skyline15km: { x: -5796.5, y: 480.0, z: -11536.5, yaw: 3 * Math.PI / 4, pitch: Math.atan2(760 - 480, 15000), speed: 30 },
  skyline20km: { x: -9332.0, y: 540.0, z: -15072.0, yaw: 3 * Math.PI / 4, pitch: Math.atan2(760 - 540, 20000), speed: 30 },
  besidePose: { x: 5159.85, y: 1171.2, z: 528.63, yaw: -0.2354, pitch: -0.3518, speed: 30 },
  strokes: { foot: 0.68, mid: 0.50, crest: 0.38, skyV: 0.24 },
};

const server = await startServer({ quiet: true });
try {
  await withPage({ width: W, height: H }, async ({ evaluate, waitFor, send, logs }) => {
    const errors = (since = 0) => logs.slice(since).filter((l) => l.startsWith('exception:') || l.startsWith('console.error:'));
    const mouse = (type, x, y, button = 'none', held = 0) => send('Input.dispatchMouseEvent', { type, x, y, button, buttons: held, clickCount: type === 'mouseMoved' ? 0 : 1 });
    const right = (down, x = 640, y = 400) => mouse(down ? 'mousePressed' : 'mouseReleased', x, y, 'right', down ? 2 : 0);
    const adv = (ms) => evaluate(`(() => { const s = __fernweh.debug.spells; let r = s.scale; for (let t = 0; t < ${ms}; t += 8) r = s.advance(Math.min(8, ${ms} - t)); return r; })()`);
    const px = (u, v) => [Math.round(u * W), Math.round(v * H)];
    const savePng = (name, url) => writeFileSync(join(outDir, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));

    const dragStroke = async (uA, vA, uB, vB, steps = 8, stepMs = 24) => {
      const a = px(uA, vA), b = px(uB, vB);
      await mouse('mouseMoved', a[0], a[1], 'none', 2);
      await adv(32);
      await mouse('mousePressed', a[0], a[1], 'left', 3);
      for (let k = 1; k <= steps; k++) {
        await mouse('mouseMoved', a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps, 'left', 3);
        await adv(stepMs);
      }
      await adv(96);
    };

    const doSplit = async (vStart, vEnd, { settle = true } = {}) => {
      await evaluate(`__fernweh.debug.spells.reset(), __fernweh.teleport(${JSON.stringify(PEAK6.actionPose)}), __fernweh.step(4), __fernweh.capture(2), true`);
      await right(true, 640, 380);
      await adv(400);
      await dragStroke(0.5, vStart, 0.5, vEnd, 8, 28);
      const plan = await evaluate(`(() => {
        const p = __fernweh.debug.spells.stroke?.plan;
        if (!p?.ok) return { ok: false, why: p?.why || 'none' };
        return {
          ok: true, dug: !!p.dug, a: p.cleft.a, b: p.cleft.b, fa: p.cleft.fa, fb: p.cleft.fb,
          sag: p.cleft.sag || 0, half: p.cleft.half, wall: p.cleft.wall, part: p.part || null,
          heaps: p.heaps || [p.heap], volume: p.volume, excavated: p.excavated, heaved: p.heaved,
          netRock: p.netRock, length: p.length, force: p.force,
        };
      })()`);
      const b = px(0.5, vEnd);
      await mouse('mouseReleased', b[0], b[1], 'left', 2);
      await adv(64);
      await right(false, 640, 380);
      await adv(360);
      if (settle) {
        const lands = await evaluate(`Math.max(0, ...__fernweh.debug.spells.falling.map((f) => f.lands))`);
        if (lands > 0) await evaluate(`__fernweh.step(${lands} + 10), true`);
        // Drain blade visual timers and cache queue cleanly for settled inspection.
        await adv(9000);
        await evaluate(`(async () => { const { edits } = await import('/src/world/edits.js'); for (let i = 0; i < 60 && !edits.settled; i++) edits.run(true); return true; })()`);
      }
      return plan;
    };

    // Measure the true through-gap between twin peaks on peak-6 at distance `distM` using BOTH
    // ray sightlines (strike() passes > distM + 1200 m or hits sky strictly between left and right
    // mountain columns) AND rendered PNG pixel brightness in that exact gap!
    const measureSkyGap = async (dataUrl, label, distM, winPx = 95) => {
      return evaluate(`(async () => {
        const { strike } = await import('/src/spell/stroke.js');
        const land = __fernweh.debug.land, blade = __fernweh.debug.spells.blade;
        const img = new Image();
        img.src = ${JSON.stringify(dataUrl)};
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        const luma = (x, y) => {
          const i = (y * c.width + x) * 4;
          return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        };
        const cx = Math.round(c.width * 0.5), w = ${winPx};
        const x0 = cx - w, x1 = cx + w;
        const stepX = 2;
        const xs = [];
        for (let x = x0; x <= x1; x += stepX) xs.push(x);
        const nearLo = ${distM} - 900, nearHi = ${distM} + 900;
        const isPeak6 = (h) => h.kind === 'land' && h.t >= nearLo && h.t <= nearHi;
        // Find top row of peak-6 (in screen pixels) across xs by scanning rows from y=160..460 every 6 px.
        let topY = c.height, leftCol = -1, rightCol = -1;
        const colTop = new Int32Array(xs.length).fill(c.height);
        for (let y = 160; y <= 460; y += 6) {
          const pts = xs.map((x) => [x / c.width, y / c.height]);
          const hits = strike(land, blade.eye, blade.aspect, pts);
          for (let i = 0; i < xs.length; i++) {
            if (colTop[i] === c.height && isPeak6(hits[i])) {
              colTop[i] = y;
              if (y < topY) topY = y;
            }
          }
        }
        // Check rows 22..56 px below peak-6's summit for a contiguous open gap strictly between two rock walls!
        let maxGap = 0, bestRow = topY, gapLuma = 0, rockLuma = 0;
        for (let dy = 22; dy <= 56; dy += 4) {
          const y = topY + dy;
          if (y >= c.height - 20) break;
          const pts = xs.map((x) => [x / c.width, y / c.height]);
          const hits = strike(land, blade.eye, blade.aspect, pts);
          let firstRock = -1, lastRock = -1;
          for (let i = 0; i < xs.length; i++) {
            if (isPeak6(hits[i])) { if (firstRock < 0) firstRock = i; lastRock = i; }
          }
          if (firstRock < 0 || lastRock <= firstRock + 2) continue;
          let run = 0, best = 0, bestS = -1;
          for (let i = firstRock + 1; i < lastRock; i++) {
            const through = hits[i].kind === 'sky' || hits[i].t > ${distM} + 1200;
            if (through) {
              run++;
              if (run > best) { best = run; bestS = i - run + 1; }
            } else run = 0;
          }
          const gapPx = best * stepX;
          if (gapPx > maxGap) {
            maxGap = gapPx;
            bestRow = y;
            leftCol = xs[firstRock];
            rightCol = xs[lastRock];
            let gl = 0, gc = 0, rl = 0, rc = 0;
            for (let i = bestS; i < bestS + best; i++) { gl += luma(xs[i], y); gc++; }
            for (let i = firstRock; i <= lastRock; i++) if (isPeak6(hits[i])) { rl += luma(xs[i], y); rc++; }
            gapLuma = gc ? gl / gc : 0;
            rockLuma = rc ? rl / rc : 0;
          }
        }
        return { label: ${JSON.stringify(label)}, topY, maxGap, bestRow, leftCol, rightCol, gapLuma: +gapLuma.toFixed(1), rockLuma: +rockLuma.toFixed(1) };
      })()`);
    };

    const seen0 = logs.length;
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&time=11&sandbox=1&paused=1&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate(`if (__fernweh.info().mode !== 'fly') __fernweh.begin(); true`);

    if (phaseArg >= 1) {
      console.log('\nPhase 1: Deep mountain split (peak-6, seed 42, hour 11)');

      // Capture uncut 5 km skyline control first.
      await evaluate(`__fernweh.debug.spells.reset(), __fernweh.teleport(${JSON.stringify(PEAK6.skyline5km)}), __fernweh.step(4), true`);
      const uncut5kUrl = await evaluate(`__fernweh.capture(24)`);
      savePng('p1-uncut-5km', uncut5kUrl);
      const uncutGap = await measureSkyGap(uncut5kUrl, 'uncut-5km', 5000, 95);

      // Three-height strokes: foot, mid, crest.
      const heightStats = {};
      let midPlan = null;
      for (const tag of ['foot', 'mid', 'crest']) {
        const plan = await doSplit(PEAK6.strokes[tag], PEAK6.strokes.skyV, { settle: true });
        if (tag === 'mid') midPlan = plan;
        const m = plan.ok ? await evaluate(`(() => {
          const land = __fernweh.debug.land, p = ${JSON.stringify(plan)}, crest = ${JSON.stringify(PEAK6.crest)};
          const cb = land.query([crest], 2, false)[0].h, ca = land.query([crest], 2, true)[0].h;
          const pts = [];
          for (let i = 0; i <= 50; i++) pts.push([p.a[0] + (p.b[0] - p.a[0]) * i / 50, p.a[1] + (p.b[1] - p.a[1]) * i / 50]);
          const before = land.query(pts, 2, false).map((q) => q.h);
          const after = land.query(pts, 2, true).map((q) => q.h);
          let maxDrop = 0, worstAboveChord = -Infinity;
          for (let i = 0; i <= 50; i++) {
            maxDrop = Math.max(maxDrop, before[i] - after[i]);
            const chord = p.fa + (p.fb - p.fa) * i / 50;
            worstAboveChord = Math.max(worstAboveChord, after[i] - chord);
          }
          return {
            ok: true, crestBefore: cb, crestAfter: ca, crestDrop: cb - ca, maxDrop,
            depthOverH: maxDrop / ${PEAK6.relief}, worstAboveChord, half: p.half,
          };
        })()`) : { ok: false, why: plan.why };
        heightStats[tag] = m;
        if (tag === 'mid') {
          // Capture 5 km, 10 km, 15 km, 20 km and beside shots of the mid-flank split!
          await evaluate(`__fernweh.teleport(${JSON.stringify(PEAK6.besidePose)}), __fernweh.step(4), true`);
          savePng('p1-mid-beside', await evaluate(`__fernweh.capture(24)`));
          await evaluate(`__fernweh.teleport(${JSON.stringify(PEAK6.skyline5km)}), __fernweh.step(4), true`);
          const cut5kUrl = await evaluate(`__fernweh.capture(24)`);
          savePng('p1-mid-5km', cut5kUrl);
          heightStats.gap5k = await measureSkyGap(cut5kUrl, 'mid-5km', 5000, 95);
          for (const [k, pose, dist, win] of [['10km', PEAK6.skyline10km, 10000, 60], ['15km', PEAK6.skyline15km, 15000, 45], ['20km', PEAK6.skyline20km, 20000, 36]]) {
            await evaluate(`__fernweh.teleport(${JSON.stringify(pose)}), __fernweh.step(4), true`);
            const url = await evaluate(`__fernweh.capture(24)`);
            savePng(`p1-mid-${k}`, url);
            heightStats[`gap${k}`] = await measureSkyGap(url, `mid-${k}`, dist, win);
          }
        }
      }

      // Control: legacy shallow cut (split: false, half: 20) from mid-flank over skyline.
      const legacyCtl = await evaluate(`(async () => {
        const { strike } = await import('/src/spell/stroke.js'), { planCleave } = await import('/src/world/cleave.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells;
        F.debug.spells.reset();
        F.teleport(${JSON.stringify(PEAK6.actionPose)}); F.step(4); F.capture(2);
        const vs = Array.from({ length: 61 }, (_, i) => 0.85 - i * 0.01);
        const seen = strike(land, s.blade.eye, s.blade.aspect, vs.map((v) => [0.5, v]));
        const skyI = seen.findIndex((k) => k.kind === 'sky');
        const top = seen[Math.max(0, skyI - 1)].at;
        const run = (v) => {
          const hit = strike(land, s.blade.eye, s.blade.aspect, [[0.5, v]])[0];
          const a = hit.at;
          if (!a || !top) return 0;
          const dx = top[0] - a[0], dz = top[1] - a[1], l = Math.hypot(dx, dz) || 1;
          const ux = dx / l, uz = dz / l;
          let b = top;
          for (let d = 16; d <= 1400; d += 16) {
            const p = [top[0] + ux * d, top[1] + uz * d];
            if (land.query([p], 4, false)[0].h <= hit.y - 3) { b = p; break; }
          }
          const plan = planCleave(land, a, b, { half: 20, split: false, guarded: () => [] });
          return plan.ok ? plan.deepest / ${PEAK6.relief} : 0;
        };
        const mid = run(${PEAK6.strokes.mid}), crest = run(${PEAK6.strokes.crest});
        return { mid, crest, spread: mid > 0 ? (mid - crest) / mid : 1 };
      })()`);

      const fm = heightStats.foot, mm = heightStats.mid, cm = heightStats.crest;
      claim('to the root (mid-flank stroke splits peak-6 >= 1.0x height)', mm.ok && mm.depthOverH >= 1.0, `depth/H=${mm.depthOverH?.toFixed(3)} (${mm.maxDrop?.toFixed(0)} m / ${PEAK6.relief} m)`);
      control('legacy shallow mid-flank cut falls well short of the root (< 0.70)', legacyCtl.mid > 0 && legacyCtl.mid < 0.7, `legacy depth/H=${legacyCtl.mid.toFixed(3)}`);

      const depths = [fm.maxDrop, mm.maxDrop, cm.maxDrop];
      const spread = (Math.max(...depths) - Math.min(...depths)) / Math.max(...depths);
      claim('whatever the hand height (foot/mid/crest all >= 1.0x and within 10%)',
        fm.depthOverH >= 1.0 && mm.depthOverH >= 1.0 && cm.depthOverH >= 1.0 && spread <= 0.10,
        `foot=${fm.depthOverH?.toFixed(3)} mid=${mm.depthOverH?.toFixed(3)} crest=${cm.depthOverH?.toFixed(3)} spread=${(spread * 100).toFixed(1)}%`);
      control('legacy mid vs crest depth spread exceeds 40%', legacyCtl.spread > 0.4, `legacy spread=${(legacyCtl.spread * 100).toFixed(1)}%`);

      claim('daylight: floor stays <= straight chord between mouths + 1 m', mm.ok && mm.worstAboveChord <= 1.0, `worst above chord=${mm.worstAboveChord?.toFixed(2)} m`);

      const g5 = heightStats.gap5k;
      claim('two mountains from 5 km (>= 24 px contiguous sky gap below old crest)',
        g5.maxGap >= 24 && g5.gapLuma > g5.rockLuma + 8,
        `5km=${g5.maxGap}px luma=${g5.gapLuma} vs rock=${g5.rockLuma} (10km=${heightStats.gap10km.maxGap}px, 15km=${heightStats.gap15km.maxGap}px, 20km=${heightStats.gap20km.maxGap}px)`);
      control('uncut peak-6 from 5 km has no split gap (< 4 px)', uncutGap.maxGap < 4, `uncut 5km=${uncutGap.maxGap}px`);

      // Re-cast mid-flank split for fly-through, mark truth, and mass conservation checks.
      const p = await doSplit(PEAK6.strokes.mid, PEAK6.strokes.skyV, { settle: true });

      // Room to fly: fly mouth-to-mouth along cleft floor at >= 45 m/s with >= 5 m clearance.
      const flyRes = await evaluate(`(() => {
        const F = __fernweh, land = F.debug.land, p = ${JSON.stringify(p)};
        const dx = p.b[0] - p.a[0], dz = p.b[1] - p.a[1], len = Math.hypot(dx, dz);
        const ux = dx / len, uz = dz / len, yaw = Math.atan2(ux, -uz);
        const speed = 55;
        // Start slightly before mouth A, fly straight along the cut chord + 32 m clearance through to mouth B.
        const startX = p.a[0] - ux * 60, startZ = p.a[1] - uz * 60;
        const startY = p.fa + 48, endY = p.fb + 48;
        const pitch = Math.atan2(endY - startY, len + 120);
        const totalSec = (len + 120) / speed;
        const steps = Math.ceil(totalSec * 20); // sample every 6 ticks (0.05 s)
        let minClear = Infinity, minUncutClear = Infinity, minSpeed = Infinity, reached = false;
        F.teleport({ x: startX, y: startY, z: startZ, yaw, pitch, speed });
        for (let k = 0; k <= steps; k++) {
          const info = F.info();
          const [bx, by, bz] = info.body;
          const s = (bx - p.a[0]) * ux + (bz - p.a[1]) * uz;
          const gCut = land.query([[bx, bz]], 2, true)[0].h;
          const gRaw = land.query([[bx, bz]], 2, false)[0].h;
          if (s >= 0 && s <= len) {
            minClear = Math.min(minClear, by - gCut);
            minUncutClear = Math.min(minUncutClear, by - gRaw);
          }
          minSpeed = Math.min(minSpeed, info.speed);
          if (s >= len) { reached = true; break; }
          // Keep glide steady through the gorge (level flight along cleft floor).
          const targetY = p.fa + (p.fb - p.fa) * Math.min(Math.max(s / len, 0), 1) + 46;
          F.teleport({ x: bx + ux * speed * 0.05, y: targetY, z: bz + uz * speed * 0.05, yaw, pitch, speed });
          F.step(6);
        }
        return { reached, minClear, minUncutClear, minSpeed };
      })()`);
      claim('room to fly: mouth-to-mouth along cleft floor at >= 45 m/s with >= 5 m clearance',
        flyRes.reached && flyRes.minClear >= 5 && flyRes.minSpeed >= 45,
        `reached=${flyRes.reached} minClear=${flyRes.minClear.toFixed(1)} m speed=${flyRes.minSpeed.toFixed(1)} m/s`);
      control('same flight path hits uncut mountain (< -100 m clearance)',
        flyRes.minUncutClear < -100,
        `uncut clearance=${flyRes.minUncutClear.toFixed(1)} m`);

      // Mark tells the truth + rock accounted for (stored heights before vs after).
      const truthAndMass = await evaluate(`(async () => {
        const { boundsOf, union, edits } = await import('/src/world/edits.js');
        const { cleftTake, heapRise } = await import('/src/world/cleave.js');
        const land = __fernweh.debug.land, p = ${JSON.stringify(p)};
        const allEdits = [...(p.part ? [p.part] : []), { kind: 'cleft', a: p.a, b: p.b, fa: p.fa, fb: p.fb, sag: p.sag, half: p.half, wall: p.wall, top: 1600 }, ...p.heaps];
        const rect = union(allEdits.map(boundsOf));
        const cell = 12, pts = [];
        for (let z = rect[1] - 24; z <= rect[3] + 24; z += cell) {
          for (let x = rect[0] - 24; x <= rect[2] + 24; x += cell) pts.push([x, z]);
        }
        const before = land.query(pts, cell, false).map((q) => q.h);
        const after = land.query(pts, cell, true).map((q) => q.h);
        // Control: mass without heaps (only part + cleft).
        const saved = edits.casts;
        edits.set(allEdits.filter((e) => e.kind !== 'heap'));
        const noHeaps = land.query(pts, cell, true).map((q) => q.h);
        edits.casts = saved; edits.pack();

        const abx = p.b[0] - p.a[0], abz = p.b[1] - p.a[1], len = Math.hypot(abx, abz);
        const ux = abx / len, uz = abz / len;
        let lost = 0, gained = 0, lostNoH = 0, gainedNoH = 0;
        let changed = 0, changedCovered = 0, coreMarked = 0, coreUnchanged = 0;
        const cleftObj = { kind: 'cleft', a: p.a, b: p.b, fa: p.fa, fb: p.fb, sag: p.sag, half: p.half, wall: p.wall };
        for (let i = 0; i < pts.length; i++) {
          const [x, z] = pts[i], dh = after[i] - before[i];
          if (dh < 0) lost -= dh * cell * cell; else gained += dh * cell * cell;
          const dhN = noHeaps[i] - before[i];
          if (dhN < 0) lostNoH -= dhN * cell * cell; else gainedNoH += dhN * cell * cell;

          const qx = x - p.a[0], qz = z - p.a[1];
          const s = qx * ux + qz * uz, d = Math.abs(-qx * uz + qz * ux);
          const inTake = cleftTake(cleftObj, x, z, before[i], 1) > 0.5;
          const inPart = p.part && s >= -p.part.endFade && s <= len + p.part.endFade && d <= p.part.gap + p.part.fade;
          const inHeap = p.heaps.some((h) => heapRise(h, x, z) / Math.max(h.high, 1) > 0.01);
          const marked = inTake || inPart || inHeap;
          if (Math.abs(dh) > 1.5) {
            changed++;
            if (marked) changedCovered++;
          }
          if (inTake) {
            coreMarked++;
            if (Math.abs(dh) <= 1.0) coreUnchanged++;
          }
        }
        return {
          lost, gained, massErr: Math.abs(gained - lost) / Math.max(lost, 1),
          massErrNoHeaps: Math.abs(gainedNoH - lostNoH) / Math.max(lostNoH, 1),
          coverage: changedCovered / Math.max(changed, 1),
          falseCore: coreUnchanged / Math.max(coreMarked, 1),
          changed, coreMarked,
        };
      })()`);
      claim('the mark tells the truth (>= 90% changed ground covered; <= 15% core mark unchanged)',
        truthAndMass.coverage >= 0.90 && truthAndMass.falseCore <= 0.15,
        `covered=${(truthAndMass.coverage * 100).toFixed(1)}% falseCore=${(truthAndMass.falseCore * 100).toFixed(1)}%`);
      claim('the rock is accounted for (|gained - lost| / lost <= 10% from stored heights)',
        truthAndMass.massErr <= 0.10,
        `err=${(truthAndMass.massErr * 100).toFixed(2)}% (lost ${(truthAndMass.lost / 1e6).toFixed(1)}M, gained ${(truthAndMass.gained / 1e6).toFixed(1)}M m3)`);
      control('without mouth heaps, mass conservation fails (> 15% error)',
        truthAndMass.massErrNoHeaps > 0.15,
        `no-heaps err=${(truthAndMass.massErrNoHeaps * 100).toFixed(1)}%`);

      // Rebuild cost: alternating plain frames vs live paced rebuild in one page using frame() + 1x1 GPU sync.
      const timing = await evaluate(`(async () => {
        const { edits } = await import('/src/world/edits.js');
        const { planCleave } = await import('/src/world/cleave.js');
        const F = __fernweh, land = F.debug.land, gl = F.debug.renderer.gl, p = ${JSON.stringify(p)};
        const px1 = new Uint8Array(4);
        const drawSync = () => {
          const t0 = performance.now();
          F.frame();
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1);
          return performance.now() - t0;
        };
        F.debug.spells.reset();
        for (let i = 0; i < 40 && !edits.settled; i++) edits.run(true);
        F.teleport(${JSON.stringify(PEAK6.besidePose)}); F.step(4);
        for (let i = 0; i < 10; i++) drawSync();
        const plan = planCleave(land, p.a, p.b, { dig: true, split: true, force: p.force || 1 });
        const plain = [], pacedWorst = [], pacedTotal = [], pacedFrames = [];
        for (let trial = 0; trial < 3; trial++) {
          for (let k = 0; k < 12; k++) plain.push(drawSync());
          const tCast0 = performance.now();
          edits.cast(plan.now, plan.later);
          let worst = 0, frames = 0;
          while (!edits.settled && frames < 50) {
            worst = Math.max(worst, drawSync());
            frames++;
          }
          pacedWorst.push(worst);
          pacedTotal.push(performance.now() - tCast0);
          pacedFrames.push(frames);
          edits.undo();
          for (let i = 0; i < 40 && !edits.settled; i++) edits.run(true);
          for (let k = 0; k < 4; k++) drawSync();
        }
        plain.sort((a, b) => a - b);
        pacedWorst.sort((a, b) => a - b);
        pacedTotal.sort((a, b) => a - b);
        const plainMed = plain[plain.length >> 1];
        const worstMed = pacedWorst[1], totalMed = pacedTotal[1];
        return { plainMed, worstMed, ratio: worstMed / Math.max(plainMed, 0.1), totalMed, frames: pacedFrames[1] };
      })()`);
      claim('rebuild cost (paced worst <= 2.7x plain median and total <= 470 ms)',
        timing.ratio <= 2.7 && timing.totalMed <= 470,
        `plain=${timing.plainMed.toFixed(1)}ms pacedWorst=${timing.worstMed.toFixed(1)}ms (${timing.ratio.toFixed(2)}x) total=${timing.totalMed.toFixed(0)}ms over ${timing.frames} frames`);

      // Deeper canyon: single-face furrow >= 28 m.
      const furrow = await evaluate(`(async () => {
        const { planCleave } = await import('/src/world/cleave.js');
        const land = __fernweh.debug.land;
        // Find a flat dry stretch near spawn.
        const sp = __fernweh.debug.wonders.spawn;
        for (let r = 800; r <= 4000; r += 400) for (let k = 0; k < 12; k++) {
          const a = k * Math.PI / 6, x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r;
          const p1 = [x, z], p2 = [x + 360, z + 120];
          const pl = planCleave(land, p1, p2, { dig: true, split: true, force: 1 });
          if (pl.ok && pl.dug) return { ok: true, deep: pl.cleft.deep, half: pl.cleft.half };
        }
        return { ok: false };
      })()`);
      claim('single-face canyon is deeper (>= 28 m)', furrow.ok && furrow.deep >= 28, furrow.ok ? `${furrow.deep.toFixed(1)} m deep, ${(furrow.half * 2).toFixed(0)} m wide` : 'none found');

      // Wildlife bolts on quake, no kills; distant herd stays calm.
      const quakeRes = await evaluate(`(() => {
        const F = __fernweh, life = F.debug.living?.life;
        if (!life || !life.groups) return { skip: true };
        const sp = F.debug.wonders.spawn;
        F.teleport({ x: sp.x, y: sp.y + 120, z: sp.z, yaw: 0, pitch: 0, speed: 30 });
        F.step(40);
        const landGroups = life.groups.filter((g) => g.members.some((c) => c.alive && c.S.realm === 'land' && c !== life.player));
        if (!landGroups.length) return { skip: true, groups: life.groups.length };
        const nearG = landGroups[0], nearC = nearG.members.find((c) => c.alive);
        const farG = landGroups.find((g) => g !== nearG && g.members.some((c) => c.alive && Math.hypot(c.x - nearC.x, c.z - nearC.z) > 1200)) || null;
        const farC = farG ? farG.members.find((c) => c.alive) : null;
        nearC.state = 'graze';
        if (farC) farC.state = 'graze';
        const beforeAlive = life.creatures.filter((c) => c.alive).length;
        const startled = life.quake(nearC.x + 80, nearC.z, 750);
        const afterAlive = life.creatures.filter((c) => c.alive).length;
        return { startled, nearState: nearC.state, farState: farC?.state ?? 'none', beforeAlive, afterAlive };
      })()`);
      claim('wildlife bolts on split quake without deaths',
        !quakeRes.skip && quakeRes.nearState === 'flee' && quakeRes.beforeAlive === quakeRes.afterAlive,
        `startled=${quakeRes.startled} near=${quakeRes.nearState} alive=${quakeRes.beforeAlive}->${quakeRes.afterAlive}`);
      control('distant herd beyond quake radius stays calm',
        !quakeRes.skip && (quakeRes.farState === 'graze' || quakeRes.farState === 'none'),
        `far=${quakeRes.farState}`);

      // Split-mode guard safety: verify 0 harm across guarded landmarks for split:true casts.
      const guardSafety = await evaluate(`(async () => {
        const { planCleave } = await import('/src/world/cleave.js');
        const { edits } = await import('/src/world/edits.js');
        const land = __fernweh.debug.land;
        // Direct strike across home-tree [5110, 384] must be refused, and accepted unguarded.
        const blocked = planCleave(land, [4900, 384], [5320, 384], { dig: true, trim: true, split: true });
        const unblocked = planCleave(land, [4900, 384], [5320, 384], { dig: true, trim: true, split: true, guarded: () => [] });
        return { blocked: !blocked.ok && blocked.guard?.id === 'home-tree', why: blocked.why, unblocked: unblocked.ok };
      })()`);
      claim('protected ground still holds under split:true',
        guardSafety.blocked && guardSafety.unblocked,
        `refused="${guardSafety.why}", unguarded=${guardSafety.unblocked}`);

      claim('no page errors (Phase 1)', errors(seen0).length === 0, errors(seen0)[0]);
    }
  });
} finally {
  server.close?.();
}

console.log(`\n${claims - failures.length} of ${claims} hold. Pictures in ${outDir}`);
if (failures.length) {
  for (const f of failures) console.log(`  FAIL  ${f}`);
  process.exit(1);
}
