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

    if (phaseArg >= 2) {
      console.log('\nPhase 2: Hand force, gravity-obeying rock bodies, and travelling shock front');
      const seen2 = logs.length;

      // 1. Hand force: light slow stroke vs hard fast long stroke on peak-6.
      const runForceArm = async (vStart, vEnd, steps, stepMs, tag) => {
        await evaluate(`__fernweh.debug.spells.reset(), __fernweh.teleport(${JSON.stringify(PEAK6.actionPose)}), __fernweh.step(4), __fernweh.capture(2), true`);
        await right(true, 640, 380);
        await adv(360);
        await dragStroke(0.5, vStart, 0.5, vEnd, steps, stepMs);
        const markUrl = await evaluate(`__fernweh.capture(4)`);
        savePng(`p2-mark-${tag}`, markUrl);
        const planInfo = await evaluate(`(() => {
          const s = __fernweh.debug.spells, p = s.stroke?.plan, r = s.stroke?.rend;
          return p?.ok ? { ok: true, force: r?.force ?? p.force, sag: p.cleft.sag || 0, half: p.cleft.half, gap: p.part?.gap || 0 } : { ok: false, why: p?.why };
        })()`);
        const b = px(0.5, vEnd);
        await mouse('mouseReleased', b[0], b[1], 'left', 2);
        await adv(64);
        await right(false, 640, 380);
        await adv(360);
        const launch = await evaluate(`(() => {
          const sim = __fernweh.debug.spells.falling[0]?.sim;
          if (!sim) return null;
          const cores = sim.bodies.filter((q) => q.kind === 'core');
          const meanV = cores.reduce((a, q) => a + Math.hypot(q.vx, q.vy, q.vz), 0) / Math.max(cores.length, 1);
          const meanVy = cores.reduce((a, q) => a + q.vy, 0) / Math.max(cores.length, 1);
          return { count: sim.bodies.length, meanV, meanVy };
        })()`);
        return { planInfo, launch, markUrl };
      };

      const lightArm = await runForceArm(0.42, 0.24, 24, 28, 'light');
      const hardArm = await runForceArm(0.76, 0.22, 5, 16, 'hard');
      const markDiff = await evaluate(`(async () => {
        const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const a = await load(${JSON.stringify(lightArm.markUrl)}), b = await load(${JSON.stringify(hardArm.markUrl)});
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) diff++;
        return diff;
      })()`);
      claim('hand force scales split depth, width, launch speed, and preview mark',
        lightArm.planInfo.ok && hardArm.planInfo.ok && !!lightArm.launch && !!hardArm.launch
        && hardArm.planInfo.force > lightArm.planInfo.force + 0.35
        && hardArm.planInfo.sag > lightArm.planInfo.sag + 6
        && hardArm.planInfo.half > lightArm.planInfo.half + 10
        && hardArm.launch.meanV > lightArm.launch.meanV * 1.25
        && markDiff > 1200,
        `force ${lightArm.planInfo.force?.toFixed(2)}->${hardArm.planInfo.force?.toFixed(2)}, sag ${lightArm.planInfo.sag?.toFixed(0)}->${hardArm.planInfo.sag?.toFixed(0)}m, half ${lightArm.planInfo.half?.toFixed(0)}->${hardArm.planInfo.half?.toFixed(0)}m, v0 ${lightArm.launch?.meanV.toFixed(0)}->${hardArm.launch?.meanV.toFixed(0)}m/s, markDiff=${markDiff}px`);

      // 2. Capture mid-air rockfall strip (+0.35 s, +1.0 s, +2.0 s, +3.5 s) from besidePose on hardArm & test gravity, bounces, zero query in ticks!
      await evaluate(`__fernweh.teleport(${JSON.stringify(PEAK6.besidePose)}), true`);
      const physRes = await evaluate(`(async () => {
        const { ROCKFALL } = await import('/src/world/rockfall.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells;
        const fall = s.falling[0], sim = fall?.sim;
        if (!sim) return { ok: false };
        // Instrument land.query to prove ZERO calls during simulation ticks!
        const origQuery = land.query.bind(land);
        let queryCalls = 0;
        land.query = (...a) => { queryCalls++; return origQuery(...a); };

        // Step 24 ticks so early core bodies are released, then track pure free-flight parabola over 36 ticks (0.30 s).
        F.step(24); s.advance(200);
        const tracked = sim.bodies.filter((b) => b.active && !b.asleep && b.bounces === 0 && b.kind === 'core').slice(0, 8)
          .map((b) => ({ b, y0: b.y, vy0: b.vy }));
        let worstGravErr = 0, worstLinearErr = 0, freeTracked = 0;
        const shots = [];
        const takeShot = (tag) => shots.push({ tag, url: F.capture(4) });
        for (let k = 1; k <= 36; k++) {
          F.step(1);
          if (k === 18) { s.advance(150); takeShot('035s'); }
        }
        const T = 36 * ROCKFALL.dt;
        for (const tr of tracked) {
          if (tr.b.bounces > 0) continue;
          freeTracked++;
          // Discrete Euler y(N) = y0 + N*vy0*dt - 0.5*g*dt^2*N*(N+1) matches continuous parabola within ~0.04 m.
          const predGrav = tr.y0 + tr.vy0 * T - 0.5 * ROCKFALL.gravity * T * T;
          const predNoGrav = tr.y0 + tr.vy0 * T;
          worstGravErr = Math.max(worstGravErr, Math.abs(tr.b.y - predGrav));
          worstLinearErr = Math.max(worstLinearErr, Math.abs(tr.b.y - predNoGrav));
        }

        // Continue stepping to +1.0 s, +2.0 s, +3.5 s while capturing frames and recording bounce/fracture/sleep metrics.
        for (let stepTo of [[120, '100s'], [240, '200s'], [420, '350s']]) {
          const need = stepTo[0] - sim.elapsed;
          if (need > 0) {
            F.step(need);
            s.advance(Math.round(need / 120 * 1000));
          }
          takeShot(stepTo[1]);
        }
        const snap240 = sim.bodies.slice(0, 40).map((b) => [b.x, b.y, b.z]);
        const bounced = sim.bodies.filter((b) => b.bounces > 0).length;
        const fractured = sim.bodies.filter((b) => b.splitGen > 0).length;
        const asleep = sim.bodies.filter((b) => b.asleep).length;
        const totalBodies = sim.bodies.length;

        land.query = origQuery;
        return { ok: true, queryCalls, freeTracked, worstGravErr, worstLinearErr, bounced, fractured, asleep, totalBodies, shots, snap240 };
      })()`);
      for (const sh of physRes.shots || []) savePng(`p2-fall-${sh.tag}`, sh.url);
      claim('falling boulders obey single gravity g=48 m/s^2 (< 0.5 m error over 0.30 s free flight)',
        physRes.ok && physRes.freeTracked >= 3 && physRes.worstGravErr < 0.5,
        `tracked=${physRes.freeTracked} worstErr=${physRes.worstGravErr?.toFixed(3)} m`);
      control('zero-gravity linear flight diverges (> 1.8 m over 0.30 s)',
        physRes.ok && physRes.worstLinearErr > 1.8,
        `no-grav err=${physRes.worstLinearErr?.toFixed(3)} m`);
      claim('boulders hit terrain, bounce, fracture on violent impact, and come to rest',
        physRes.ok && physRes.bounced >= 15 && physRes.asleep >= 10,
        `total=${physRes.totalBodies} bounced=${physRes.bounced} fractured=${physRes.fractured} asleep=${physRes.asleep}`);
      claim('zero land.query calls during rockfall simulation ticks',
        physRes.ok && physRes.queryCalls === 0,
        `land.query calls=${physRes.queryCalls}`);

      // 3. Determinism: exact replay of the same hard stroke matches body positions bit-for-bit.
      const detRes = await evaluate(`(async () => {
        const { createRockfall, stepRockfall } = await import('/src/world/rockfall.js');
        const { planCleave } = await import('/src/world/cleave.js');
        const { planRockfall } = await import('/src/world/rockfall.js');
        const land = __fernweh.debug.land;
        const p1 = planCleave(land, [5200, -540], [4383, -1357], { dig: true, split: true, force: 1.4 });
        const p2 = planCleave(land, [5200, -540], [4383, -1357], { dig: true, split: true, force: 1.4 });
        planRockfall(land, p1); planRockfall(land, p2);
        const s1 = createRockfall(p1, 0), s2 = createRockfall(p2, 0);
        for (let t = 0; t < 240; t++) { stepRockfall(s1); stepRockfall(s2); }
        let worst = 0;
        const n = Math.min(s1.bodies.length, s2.bodies.length);
        for (let i = 0; i < n; i++) {
          worst = Math.max(worst, Math.hypot(s1.bodies[i].x - s2.bodies[i].x, s1.bodies[i].y - s2.bodies[i].y, s1.bodies[i].z - s2.bodies[i].z));
        }
        return { sameLen: s1.bodies.length === s2.bodies.length, n, worst };
      })()`);
      claim('rockfall replay is deterministic (<= 0.001 m across identical runs)',
        detRes.sameLen && detRes.n >= 50 && detRes.worst <= 0.001,
        `n=${detRes.n} worstDelta=${detRes.worst.toFixed(6)} m`);

      // 4. Travelling shock front: arrival timing at eye, gustAt ordering, bird push, and JS==GLSL parity!
      const shockRes = await evaluate(`(async () => {
        const { shock, shockAt, SHOCK, SHOCK_GLSL } = await import('/src/world/shock.js');
        const { gustAt } = await import('/src/world/gust.js');
        const { program, texture, target, bindTarget, fullscreen } = await import('/src/gl/gl.js');
        const F = __fernweh, s = F.debug.spells, gl = F.debug.renderer.gl;
        s.reset();
        // Cast from actionPose (~1150 m from peak-6 cut centerline) and step tick by tick watching camera shake & bird speed.
        F.teleport(${JSON.stringify(PEAK6.actionPose)}); F.step(4); F.capture(2);
        const speedBefore = F.info().speed;
        const tStart = F.info().time;
        // Inject a clean wave at peak-6 and check gustAt arrival times at 500 m, 1000 m, 1500 m perpendicular to the cut.
        const a = [5200, -540], b = [4383, -1357];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const ux = (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]), uz = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
        const px = -uz, pz = ux;
        shock.clear();
        shock.add(a, b, 10.0, 1.4);
        const peakTimeAt = (dist) => {
          const x = mid[0] + px * dist, z = mid[1] + pz * dist;
          let bestT = 0, bestV = -1;
          for (let dt = 0.05; dt <= 4.0; dt += 0.02) {
            const v = shockAt(x, z, 10.0 + dt);
            if (v > bestV) { bestV = v; bestT = dt; }
          }
          return { t: bestT, v: bestV };
        };
        const p500 = peakTimeAt(500), p1000 = peakTimeAt(1000), p1500 = peakTimeAt(1500);
        const gustBoost = gustAt(mid[0] + px * 600, mid[1] + pz * 600, 10.0 + 1.0);

        // GPU vs JS parity check for SHOCK_GLSL on the page's WebGL2 context!
        const fs = \`\${SHOCK_GLSL}
        uniform vec4 uPts[32];
        out vec4 o;
        void main() { vec4 q = uPts[int(gl_FragCoord.x)]; o = vec4(shockAt(q.xy, q.z), 0.0, 0.0, 1.0); }\`;
        const prog = program(gl, 'shock-parity', null, fs);
        const tex = texture(gl, { w: 32, h: 1, format: 'rgba32f', filter: 'nearest' });
        const fb = target(gl, [tex]);
        const pts = [];
        for (let i = 0; i < 32; i++) {
          const d = 100 + i * 75, t = 10.0 + d / SHOCK.speed + ((i % 5) - 2) * 0.12;
          pts.push([mid[0] + px * d, mid[1] + pz * d, t, 0]);
        }
        const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        const prevVp = gl.getParameter(gl.VIEWPORT);
        bindTarget(gl, fb);
        prog.use(shock.uniforms, { uPts: new Float32Array(pts.flat()) });
        fullscreen(gl);
        const out = new Float32Array(32 * 4);
        gl.readPixels(0, 0, 32, 1, gl.RGBA, gl.FLOAT, out);
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
        gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
        let same = 0, shifted = 0;
        for (let i = 0; i < 32; i++) {
          same = Math.max(same, Math.abs(shockAt(pts[i][0], pts[i][1], pts[i][2]) - out[i * 4]));
          shifted = Math.max(shifted, Math.abs(shockAt(pts[i][0], pts[i][1], pts[i][2] + 0.5) - out[i * 4]));
        }
        shock.clear();
        return { p500, p1000, p1500, gustBoost, same, shifted, speedBefore, tStart };
      })()`);
      claim('shock wave travels outward at 600 m/s in order (500 m -> 1000 m -> 1500 m)',
        shockRes.p500.v > 0.8 && shockRes.p1000.v > 0.5
        && Math.abs((shockRes.p1000.t - shockRes.p500.t) - 500 / 600) < 0.08
        && Math.abs((shockRes.p1500.t - shockRes.p1000.t) - 500 / 600) < 0.08
        && shockRes.gustBoost > 0.9,
        `peaks at ${shockRes.p500.t.toFixed(2)}s, ${shockRes.p1000.t.toFixed(2)}s, ${shockRes.p1500.t.toFixed(2)}s; gustBoost=${shockRes.gustBoost.toFixed(2)}`);
      claim('shock field script == shader (<= 0.005)', shockRes.same <= 0.005, `worst=${shockRes.same.toFixed(5)}`);
      control('shock shader with 0.5 s shifted clock disagrees (> 0.15)', shockRes.shifted > 0.15, `shifted=${shockRes.shifted.toFixed(3)}`);

      // Live camera shake arrival at eye from ~900 m away.
      await doSplit(PEAK6.strokes.mid, PEAK6.strokes.skyV, { settle: false });
      const arrivalRes = await evaluate(`(() => {
        const F = __fernweh, s = F.debug.spells;
        let maxShakeBefore = 0, maxShakeAtHit = 0, speedBefore = F.info().speed, speedAfter = speedBefore;
        for (let t = 0; t < 360; t++) {
          const had = !!s.lastArrival;
          F.step(1);
          const sh = F.debug.juice.shake;
          if (!had && !s.lastArrival) { maxShakeBefore = Math.max(maxShakeBefore, sh); speedBefore = F.info().speed; }
          if (!had && s.lastArrival) {
            maxShakeAtHit = sh;
            speedAfter = F.info().speed;
            break;
          }
        }
        return { arrival: s.lastArrival, maxShakeBefore, maxShakeAtHit, speedBefore, speedAfter };
      })()`);
      const arr = arrivalRes.arrival;
      claim('camera shake & bird push arrive when shock front reaches eye (<= 2 ticks)',
        !!arr && Math.abs(arr.actualTicks - arr.expectedTicks) <= 2 && arrivalRes.maxShakeAtHit > arrivalRes.maxShakeBefore * 2.5,
        arr ? `dEye=${arr.dEye.toFixed(0)}m actual=${arr.actualTicks}t expected=${arr.expectedTicks}t shake=${arrivalRes.maxShakeBefore.toFixed(2)}->${arrivalRes.maxShakeAtHit.toFixed(2)} speed=${arrivalRes.speedBefore.toFixed(1)}->${arrivalRes.speedAfter.toFixed(1)}` : 'no arrival');

      // 5. Peak rockfall frame cost (alternating arms in one page: plain vs ~110 flying boulders + dust trails + shock).
      const rfCost = await evaluate(`(async () => {
        const { edits } = await import('/src/world/edits.js');
        const { planCleave } = await import('/src/world/cleave.js');
        const { planRockfall, createRockfall, stepRockfall } = await import('/src/world/rockfall.js');
        const { shock } = await import('/src/world/shock.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells, gl = F.debug.renderer.gl;
        const px1 = new Uint8Array(4);
        const drawSync = () => {
          const t0 = performance.now();
          F.frame();
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1);
          return performance.now() - t0;
        };
        s.reset();
        for (let i = 0; i < 40 && !edits.settled; i++) edits.run(true);
        F.teleport(${JSON.stringify(PEAK6.besidePose)}); F.step(4);
        for (let i = 0; i < 8; i++) drawSync();
        const plan = planCleave(land, [5200, -540], [4383, -1357], { dig: true, split: true, force: 1.5 });
        planRockfall(land, plan);
        const plain = [], active = [];
        for (let trial = 0; trial < 3; trial++) {
          for (let k = 0; k < 10; k++) plain.push(drawSync());
          const sim = createRockfall(plan, 0);
          for (let t = 0; t < 45; t++) stepRockfall(sim); // mid-eruption peak: ~110 airborne boulders + trails
          const cast = s.slabs.add(plan, 0, sim);
          shock.add(plan.cleft.a, plan.cleft.b, F.info().time - 0.5, 1.5);
          for (let k = 0; k < 10; k++) { stepRockfall(sim); active.push(drawSync()); }
          s.slabs.remove(cast);
          shock.clear();
        }
        plain.sort((a, b) => a - b); active.sort((a, b) => a - b);
        const pMed = plain[plain.length >> 1], aMed = active[active.length >> 1];
        return { pMed, aMed, ratio: aMed / Math.max(pMed, 0.1), bodies: plan.rockfall.bodyCount };
      })()`);
      claim('peak rockfall + shock cost <= +35% over plain frame median',
        rfCost.ratio <= 1.35,
        `plain=${rfCost.pMed.toFixed(1)}ms active=${rfCost.aMed.toFixed(1)}ms (${((rfCost.ratio - 1) * 100).toFixed(1)}%, ${rfCost.bodies} bodies)`);

      claim('no page errors (Phase 2)', errors(seen2).length === 0, errors(seen2)[0]);
    }

    if (phaseArg >= 3) {
      console.log('\nPhase 3: The sea — parting to the seabed, coastal breach, and dry inland pit');
      const seen3 = logs.length;

      // 1. Find clean open water (~12-40 m deep) and stroke across it with real mouse events.
      const seaPose = await evaluate(`(async () => {
        const { strike } = await import('/src/spell/stroke.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells;
        s.reset();
        const cands = [
          { x: 1274, y: 185, z: -4465, yaw: 0.4, pitch: -0.34, speed: 30 },
          { x: 2600, y: 185, z: -3800, yaw: -0.5, pitch: -0.34, speed: 30 },
          { x: -1200, y: 185, z: -2600, yaw: 1.0, pitch: -0.34, speed: 30 },
        ];
        for (const pose of cands) {
          F.teleport(pose); F.step(4); F.capture(2);
          const pts = Array.from({ length: 11 }, (_, i) => [0.28 + i * 0.044, 0.58]);
          const hits = strike(land, s.blade.eye, s.blade.aspect, pts);
          if (hits.every((h) => h.kind === 'sea' && h.at)) {
            const midH = land.query([hits[5].at], 4, false)[0].h;
            if (midH < -5 && midH > -65) return { pose, mid: hits[5].at, midH };
          }
        }
        return null;
      })()`);

      if (!seaPose) {
        claim('open water bay found to test sea parting', false);
      } else {
        await evaluate(`__fernweh.teleport(${JSON.stringify(seaPose.pose)}), __fernweh.step(4), true`);
        const seaUncutUrl = await evaluate(`__fernweh.capture(12)`);
        savePng('p3-sea-uncut', seaUncutUrl);

        await right(true, 640, 380);
        await adv(360);
        await dragStroke(0.28, 0.60, 0.72, 0.56, 8, 20);
        savePng('p3-sea-mark', await evaluate(`__fernweh.capture(4)`));
        const seaPlan = await evaluate(`(() => { const p = __fernweh.debug.spells.stroke?.plan; return p ? { ok: p.ok, medium: p.medium, force: p.force, why: p.why } : null; })()`);
        const bPx = px(0.72, 0.56);
        await mouse('mouseReleased', bPx[0], bPx[1], 'left', 2);
        await adv(64);
        await right(false, 640, 380);
        await adv(300);

        const seaCheck = await evaluate(`(async () => {
          const { seaRendAt } = await import('/src/world/sea-rend.js');
          const { edits } = await import('/src/world/edits.js');
          const F = __fernweh, land = F.debug.land, s = F.debug.spells;
          const sr = s.seaRend.list[0];
          if (!sr) return { ok: false, editsLen: edits.list.length };
          const mid = [(sr.a[0] + sr.b[0]) * 0.5, (sr.a[1] + sr.b[1]) * 0.5];
          const abx = sr.b[0] - sr.a[0], abz = sr.b[1] - sr.a[1], l = Math.hypot(abx, abz) || 1;
          const px = -abz / l, pz = abx / l;
          const midH = land.query([mid], 4, false)[0].h;
          const wallPt = [mid[0] + px * (sr.half + 11), mid[1] + pz * (sr.half + 11)];
          const wallH = land.query([wallPt], 4, false)[0].h;
          const shots = {};
          const stepSec = (sec) => {
            const ticks = Math.round(sec * 120);
            F.step(ticks);
            s.advance(Math.round(sec * 1000));
          };
          const tBase = sr.t0;
          // +0.65 s: parted wide open down to the seabed!
          stepSec(0.65);
          const t06 = tBase + 0.65;
          const at06 = seaRendAt(mid[0], mid[1], t06, midH);
          const wall06 = seaRendAt(wallPt[0], wallPt[1], t06, wallH);
          const surf06 = land.surfaceAt(mid[0], mid[1]);
          shots.open = F.capture(4);
          // +2.2 s: towering walls right before dam-break collapse
          stepSec(1.55);
          shots.hold = F.capture(4);
          // +6.5 s: walls crashing together in a white spray plume
          stepSec(4.3);
          shots.close = F.capture(4);
          // +16 s: healed whole again!
          stepSec(9.5);
          const t16 = tBase + 16.0;
          const at16 = seaRendAt(mid[0], mid[1], t16, midH);
          shots.healed = F.capture(4);
          return { ok: true, editsLen: edits.list.length, half: sr.half, midH, at06, wall06, surf06, at16, shots };
        })()`);
        if (seaCheck.shots) {
          savePng('p3-sea-06s', seaCheck.shots.open);
          savePng('p3-sea-22s', seaCheck.shots.hold);
          savePng('p3-sea-65s', seaCheck.shots.close);
          savePng('p3-sea-16s', seaCheck.shots.healed);
        }
        const seaPixelDiff = seaCheck.shots ? await evaluate(`(async () => {
          const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
          const a = await load(${JSON.stringify(seaUncutUrl)}), b = await load(${JSON.stringify(seaCheck.shots.open)});
          let diff = 0;
          for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 22) diff++;
          return diff;
        })()`) : 0;

        claim('sea stroke accepted, parted to seabed by +0.65 s, and temporary (edits.list unchanged)',
          seaPlan?.ok && seaPlan.medium === 'sea' && seaCheck.ok && seaCheck.editsLen === 0
          && seaCheck.at06.dry > 0.8 && seaCheck.wall06.y > 5.0 && seaCheck.surf06 < -2.0 && seaPixelDiff > 4000,
          `dry=${seaCheck.at06?.dry.toFixed(2)} wallY=+${seaCheck.wall06?.y.toFixed(1)}m surfAt=${seaCheck.surf06?.toFixed(1)}m (bed ${seaCheck.midH?.toFixed(1)}m) edits=${seaCheck.editsLen} pxDiff=${seaPixelDiff}`);
        claim('parted sea closes and heals cleanly by +16 s',
          seaCheck.ok && seaCheck.at16.dry < 0.05 && Math.abs(seaCheck.at16.y) < 2.0,
          `at +16s: dry=${seaCheck.at16?.dry.toFixed(2)} y=${seaCheck.at16?.y.toFixed(2)}m`);
      }

      // 2. Script == shader parity for SEA_REND_GLSL (<= 0.02 m) with shifted-clock control.
      const seaParity = await evaluate(`(async () => {
        const { seaRend, seaRendAt, SEA_REND_GLSL } = await import('/src/world/sea-rend.js');
        const { program, texture, target, bindTarget, fullscreen } = await import('/src/gl/gl.js');
        const gl = __fernweh.debug.renderer.gl;
        seaRend.clear();
        seaRend.add([1000, -4000], [1800, -4000], 20.0, 1.3);
        const fs = \`vec4 terrainAt(vec2 p, float lod) { return vec4(0.0); }
        float finestLod(vec2 p) { return 0.0; }
        uniform float uTime;
        \${SEA_REND_GLSL}
        uniform vec4 uPts[32];
        out vec4 o;
        void main() { vec4 q = uPts[int(gl_FragCoord.x)]; o = seaRendAt(q.xy, q.z, q.w); }\`;
        const prog = program(gl, 'sea-parity', null, fs);
        const tex = texture(gl, { w: 32, h: 1, format: 'rgba32f', filter: 'nearest' });
        const fb = target(gl, [tex]);
        const pts = [];
        for (let i = 0; i < 32; i++) {
          const x = 1100 + (i % 8) * 90;
          const d = (Math.floor(i / 8)) * 28; // 0 (trench), 28, 56 (wall), 84 (outer wave)
          const t = 20.0 + [0.8, 2.5, 5.5, 9.0][i % 4];
          const landH = -18.0;
          pts.push([x, -4000 + d, t, landH]);
        }
        const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING), prevVp = gl.getParameter(gl.VIEWPORT);
        bindTarget(gl, fb);
        prog.use(seaRend.uniforms, { uPts: new Float32Array(pts.flat()) });
        fullscreen(gl);
        const out = new Float32Array(32 * 4);
        gl.readPixels(0, 0, 32, 1, gl.RGBA, gl.FLOAT, out);
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
        gl.viewport(prevVp[0], prevVp[1], prevVp[2], prevVp[3]);
        let worstY = 0, worstDry = 0, shiftedY = 0;
        for (let i = 0; i < 32; i++) {
          const js = seaRendAt(pts[i][0], pts[i][1], pts[i][2], pts[i][3]);
          const sh = seaRendAt(pts[i][0], pts[i][1], pts[i][2] + 3.0, pts[i][3]);
          worstY = Math.max(worstY, Math.abs(js.y - out[i * 4]));
          worstDry = Math.max(worstDry, Math.abs(js.dry - out[i * 4 + 1]));
          shiftedY = Math.max(shiftedY, Math.abs(sh.y - out[i * 4]));
        }
        seaRend.clear();
        return { worstY, worstDry, shiftedY };
      })()`);
      claim('sea-rend script == shader (<= 0.02 m across trench, wall, plume, and waves)',
        seaParity.worstY <= 0.02 && seaParity.worstDry <= 0.01,
        `worstY=${seaParity.worstY.toFixed(5)}m worstDry=${seaParity.worstDry.toFixed(5)}`);
      control('sea-rend shader with 3.0 s shifted clock disagrees (> 4.0 m)',
        seaParity.shiftedY > 4.0,
        `shiftedY=${seaParity.shiftedY.toFixed(2)}m`);

      // 3. Coastal breach (advancing bore that floods & stays flooded) + dry inland pit below y = 0.
      const breachAndPit = await evaluate(`(async () => {
        const { planCleave } = await import('/src/world/cleave.js');
        const { edits } = await import('/src/world/edits.js');
        const { seaRend, seaRendAt } = await import('/src/world/sea-rend.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells;
        s.reset();

        // A. Find a coastal shoreline segment where a furrow crosses from beach (h ~ 1 m) inland (h ~ 18 m) so floor < 0 & sea connects!
        let breachPlan = null;
        for (let ang = 0; ang < 16 && !breachPlan; ang++) {
          const ux = Math.cos(ang * Math.PI / 8), uz = Math.sin(ang * Math.PI / 8);
          // Search outward from NW bay [1600, -4200]
          for (let r = 200; r <= 3200 && !breachPlan; r += 120) {
            const x = 1600 + ux * r, z = -4200 + uz * r;
            const h0 = land.query([[x, z]], 4, false)[0].h;
            if (h0 > -3 && h0 < 3) {
              const p1 = [x - ux * 20, z - uz * 20], p2 = [x + ux * 360, z + uz * 360];
              const hEnd = land.query([p2], 4, false)[0].h;
              if (hEnd > 8 && hEnd < 45) {
                const pl = planCleave(land, p1, p2, { dig: true, split: true, force: 1.2, allowBreach: true, guarded: () => [] });
                if (pl.ok && pl.cleft.breach) breachPlan = pl;
              }
            }
          }
        }
        let breachOut = { found: false };
        if (breachPlan) {
          const cast = edits.cast(breachPlan.now, breachPlan.later);
          for (let i = 0; i < 30 && !edits.settled; i++) edits.run(true);
          seaRend.syncEdits();
          const c = breachPlan.cleft;
          const abx = c.b[0] - c.a[0], abz = c.b[1] - c.a[1], len = Math.hypot(abx, abz);
          const nearMouth = c.breach.mouth < 0
            ? [c.a[0] + abx * 0.12, c.a[1] + abz * 0.12]
            : [c.a[0] + abx * 0.88, c.a[1] + abz * 0.88];
          const farInland = c.breach.mouth < 0
            ? [c.a[0] + abx * 0.82, c.a[1] + abz * 0.82]
            : [c.a[0] + abx * 0.18, c.a[1] + abz * 0.18];
          const hNear = land.query([nearMouth], 4, true)[0].h;
          const hFar = land.query([farInland], 4, true)[0].h;
          // Step 2.5 s: bore should have passed nearMouth (wet!) while farInland is still ahead of bore (dry!).
          for (let k = 0; k < 300; k++) seaRend.step(F.info().time + k / 120, 1 / 120);
          const reachedMid = seaRend.breaches[0]?.reached ?? 0;
          const atNearMid = seaRendAt(nearMouth[0], nearMouth[1], F.info().time, hNear);
          const atFarMid = seaRendAt(farInland[0], farInland[1], F.info().time, hFar);
          // Step another 18 s: bore reaches full length -> farInland permanently flooded (dry === 0)!
          for (let k = 0; k < 2160; k++) seaRend.step(F.info().time + 2.5 + k / 120, 1 / 120);
          const reachedEnd = seaRend.breaches[0]?.reached ?? 0;
          const atFarEnd = seaRendAt(farInland[0], farInland[1], F.info().time, hFar);
          breachOut = { found: true, len, reachedMid, reachedEnd, hNear, hFar, nearWetMid: atNearMid.dry < 0.2, farDryMid: atFarMid.dry > 0.8, farWetEnd: atFarEnd.dry < 0.1 };
          edits.undo();
          for (let i = 0; i < 30 && !edits.settled; i++) edits.run(true);
          seaRend.syncEdits();
        }

        // B. Dry inland pit: dig a deep furrow on a level inland meadow (h ~ 15..65 m, floor < -10 m, no sea connection).
        let pitPlan = null;
        const sp = F.debug.wonders.spawn;
        for (let r = 200; r <= 4800 && !pitPlan; r += 260) {
          for (let k = 0; k < 16 && !pitPlan; k++) {
            const a = k * Math.PI / 8, x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r;
            const p1 = [x, z], p2 = [x + Math.cos(a + 1.2) * 420, z + Math.sin(a + 1.2) * 420];
            const mid = [(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5];
            const hs = land.query([p1, mid, p2], 4, false).map((q) => q.h);
            if (hs.every((v) => v > 12 && v < 65) && Math.max(...hs) - Math.min(...hs) < 22) {
              const pl = planCleave(land, p1, p2, { dig: true, split: true, force: 1.6, allowBreach: true, guarded: () => [] });
              if (pl.ok && pl.cleft.dryPit) pitPlan = pl;
            }
          }
        }
        let pitOut = { found: false };
        if (pitPlan) {
          edits.cast(pitPlan.now, pitPlan.later);
          for (let i = 0; i < 30 && !edits.settled; i++) edits.run(true);
          seaRend.syncEdits();
          const c = pitPlan.cleft, mid = [(c.a[0] + c.b[0]) * 0.5, (c.a[1] + c.b[1]) * 0.5];
          const midH = land.query([mid], 4, true)[0].h;
          const atPit = seaRendAt(mid[0], mid[1], F.info().time, midH);
          const atOcean = seaRendAt(1274, -4465, F.info().time, -18);
          pitOut = { found: true, midH, pitDry: atPit.dry > 0.8, oceanDry: atOcean.dry < 0.1 };
          edits.undo();
          for (let i = 0; i < 30 && !edits.settled; i++) edits.run(true);
          seaRend.syncEdits();
        }
        return { breachOut, pitOut };
      })()`);

      const bo = breachAndPit.breachOut, po = breachAndPit.pitOut;
      claim('coastal breach floods from sea mouth as advancing bore and stays flooded',
        bo.found && bo.reachedMid > 20 && bo.reachedEnd >= bo.len - 2 && bo.nearWetMid && bo.farDryMid && bo.farWetEnd,
        bo.found ? `len=${bo.len.toFixed(0)}m reached=${bo.reachedMid.toFixed(0)}->${bo.reachedEnd.toFixed(0)}m nearWet=${bo.nearWetMid} farDryMid=${bo.farDryMid} farWetEnd=${bo.farWetEnd}` : 'no coastal breach site found');
      claim('inland pit cut below y=0 with no sea path stays dry',
        po.found && po.midH < -2 && po.pitDry && po.oceanDry,
        po.found ? `pitFloor=${po.midH.toFixed(1)}m pitDry=${po.pitDry} (oceanControlDry=${!po.oceanDry})` : 'no dry pit site found');

      claim('no page errors (Phase 3)', errors(seen3).length === 0, errors(seen3)[0]);
    }

    if (phaseArg >= 4) {
      console.log('\nPhase 4: The sky — cloud rifts, ground sunbeams, steady rejection, and clear-sky shear');
      const seen4 = logs.length;

      // 1. Sky stroke across a dense cloud deck: tears rift (cov < 0.05 in 0.7 s), drifts with wind, heals over ~185 s, edits.list unchanged.
      // Altitude 1200 m clears peak-6 (991 m) cleanly so the camera looks up into the thick cloud deck (1500..3500 m).
      const skyPose = { x: 4810, y: 1200, z: -930, yaw: 0.25, pitch: 0.48, speed: 30 };
      const setOvercast = (g) => `(() => { const w = __fernweh.debug.living.weather; w.follow = true; w.phase = ${g > 0 ? "'gathering'" : "'clear'"}; w.t = 35; w.length = 35; w.target = ${g}; w.gloom = ${g}; w.rain = 0; __fernweh.debug.renderer.clouds.reset = true; return true; })()`;
      await evaluate(`__fernweh.debug.spells.reset(), __fernweh.teleport(${JSON.stringify(skyPose)}), ${setOvercast(0.78)}, __fernweh.step(4), true`);
      const skyUncutUrl = await evaluate(`__fernweh.capture(18)`);
      savePng('p4-sky-uncut', skyUncutUrl);

      await right(true, 640, 380);
      await adv(360);
      await dragStroke(0.20, 0.34, 0.80, 0.28, 8, 18);
      savePng('p4-sky-mark', await evaluate(`__fernweh.capture(4)`));
      const skyPlan = await evaluate(`(() => { const p = __fernweh.debug.spells.stroke?.plan; return p ? { ok: p.ok, medium: p.medium, force: p.force } : null; })()`);
      const sbPx = px(0.80, 0.28);
      await mouse('mouseReleased', sbPx[0], sbPx[1], 'left', 2);
      await adv(64);
      await right(false, 640, 380);
      await adv(280);

      const skyCheck = await evaluate(`(async () => {
        const { skyRend, skyRendMod, SKY_REND_GLSL } = await import('/src/world/sky-rend.js');
        const { edits } = await import('/src/world/edits.js');
        const { program, fullscreen } = await import('/src/gl/gl.js');
        const F = __fernweh, s = F.debug.spells, gl = F.debug.renderer.gl;
        const r = skyRend.list[0];
        if (!r) return { ok: false };
        const mid = [(r.a[0] + r.b[0]) * 0.5, (r.a[1] + r.b[1]) * 0.5];
        // Step +0.75 s so rift tears wide open cleanly!
        F.step(90); s.advance(750);
        const covOpen = skyRendMod(mid[0], mid[1], r.t0 + 0.75, r.wind0, 0.88);
        const openUrl = F.capture(12);
        // Wind drift check at +22 s (still full hold) and +60 s: wind shifts by [11*dt, 5.5*dt] -> rift moves by -dWind!
        const dW = [22 * 11, 22 * 5.5]; // wait: shift perpendicular to rift by 2200 m to confirm old spot closes while drifted spot stays open!
        const abx = r.b[0] - r.a[0], abz = r.b[1] - r.a[1], abL = Math.max(Math.hypot(abx, abz), 1);
        const nx = -abz / abL, nz = abx / abL;
        const shiftW = [nx * 2400, nz * 2400];
        const windDrift = [r.wind0[0] + shiftW[0], r.wind0[1] + shiftW[1]];
        const covDrifted = skyRendMod(mid[0] - shiftW[0], mid[1] - shiftW[1], r.t0 + 22, windDrift, 0.88);
        const covOldSpot = skyRendMod(mid[0], mid[1], r.t0 + 22, windDrift, 0.88);
        // Heal check at +190 s: cloud coverage restored!
        const covHealed = skyRendMod(mid[0] - 190 * 11, mid[1] - 190 * 5.5, r.t0 + 190, [r.wind0[0] + 190 * 11, r.wind0[1] + 190 * 5.5], 0.88);

        // JS == GLSL verification for skyRendMod (1x1 float render target using fullscreen triangle), plus shifted-wind control!
        const fs = 'uniform vec2 uP, uWind; uniform float uBase; ' + SKY_REND_GLSL + 'out vec4 o; void main(){ o = vec4(skyRendMod(uP, uBase), 0.0, 0.0, 1.0); }';
        const prog = program(gl, 'sky-test', null, fs);
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, null);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.viewport(0, 0, 1, 1);
        const sampleGpu = (pt, wind, tEval, base) => {
          const prevT = skyRend.uniforms.uSkyTime;
          skyRend.uniforms.uSkyTime = tEval;
          prog.use(skyRend.uniforms, { uP: pt, uWind: wind, uBase: base });
          fullscreen(gl);
          const buf = new Float32Array(4);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, buf);
          skyRend.uniforms.uSkyTime = prevT;
          return buf[0];
        };
        let maxDiff = 0, ctrlDiff = 0;
        const pts = [mid, [mid[0] + nx * r.half * 0.85, mid[1] + nz * r.half * 0.85], [mid[0] + nx * r.half * 1.4, mid[1] + nz * r.half * 1.4], [r.a[0], r.a[1]]];
        for (const pt of pts) {
          const tEval = r.t0 + 1.2;
          const js = skyRendMod(pt[0], pt[1], tEval, r.wind0, 0.78);
          const gpu = sampleGpu(pt, r.wind0, tEval, 0.78);
          maxDiff = Math.max(maxDiff, Math.abs(js - gpu));
          const gpuShift = sampleGpu(pt, [r.wind0[0] + nx * 2600, r.wind0[1] + nz * 2600], tEval, 0.78);
          ctrlDiff = Math.max(ctrlDiff, Math.abs(js - gpuShift));
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
        gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
        return { ok: true, editsLen: edits.list.length, half: r.half, covOpen, covDrifted, covOldSpot, covHealed, maxDiff, ctrlDiff, openUrl };
      })()`);
      if (skyCheck.openUrl) savePng('p4-sky-open', skyCheck.openUrl);
      const skyDiff = skyCheck.openUrl ? await evaluate(`(async () => {
        const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const a = await load(${JSON.stringify(skyUncutUrl)}), b = await load(${JSON.stringify(skyCheck.openUrl)});
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 18) diff++;
        return diff;
      })()`) : 0;

      claim('sky stroke tears cloud rift (< 0.05 cov within 0.75 s), drifts with wind, heals by 190 s, and is temporary',
        skyPlan?.ok && skyPlan.medium === 'sky' && skyCheck.ok && skyCheck.editsLen === 0
        && skyCheck.covOpen < 0.05 && skyCheck.covDrifted < 0.05 && skyCheck.covOldSpot > 0.70 && skyCheck.covHealed > 0.80 && skyDiff > 6000,
        `open=${skyCheck.covOpen?.toFixed(3)} drifted=${skyCheck.covDrifted?.toFixed(3)} oldSpot=${skyCheck.covOldSpot?.toFixed(3)} healed=${skyCheck.covHealed?.toFixed(3)} edits=${skyCheck.editsLen} pxDiff=${skyDiff}`);
      claim('skyRendMod JS matches SKY_REND_GLSL (diff < 0.002)',
        skyCheck.ok && skyCheck.maxDiff < 0.002,
        `maxDiff=${skyCheck.maxDiff?.toFixed(6)}`);
      control('shifted wind breaks skyRendMod JS==GLSL match (> 0.30)',
        skyCheck.ok && skyCheck.ctrlDiff > 0.30,
        `ctrlDiff=${skyCheck.ctrlDiff?.toFixed(3)}`);

      // 2. Ground sunbeam under sunlit cloud rift (>= 12% brighter than adjacent shadowed ground) + sea mirror reflection!
      const sunbeamRes = await evaluate(`(async () => {
        const { skyRend } = await import('/src/world/sky-rend.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells, clock = F.debug.clock;
        s.reset();
        const w = F.debug.living.weather;
        w.follow = true; w.phase = 'gathering'; w.t = 35; w.length = 35; w.target = 0.82; w.gloom = 0.82; w.rain = 0;
        // Overlook an open meadow from above looking down at [3500, -2500]
        const lookAt = [3500, -2500];
        const gH = land.query([lookAt], 4, false)[0].h;
        const pose = { x: 3500, y: Math.max(gH, 20) + 480, z: -1700, yaw: 0, pitch: -0.52, speed: 30 };
        F.teleport(pose); F.debug.renderer.clouds.reset = true; F.step(4);
        const beforeUrl = F.capture(12);
        // Project sun ray from ground [3500, gH, -2500] up to cloudShadow height (1500 + 480 = 1980 m) so direct sun hits lookAt!
        const st = clock.state();
        const sd = st.sun;
        const rise = Math.max(1500 + 480 - gH, 400);
        const cx = lookAt[0] + sd[0] * rise / Math.max(sd[1], 0.14);
        const cz = lookAt[1] + sd[2] * rise / Math.max(sd[1], 0.14);
        const nowT = skyRend.uniforms.uSkyTime || 10;
        skyRend.add([cx - 1400, cz], [cx + 1400, cz], nowT, 1.6, clock.wind);
        skyRend.step(nowT + 1.0);
        const afterUrl = F.capture(12);

        // Sea mirror check: find genuine open sea (depth < -10 m for 1200 m ahead) and tear a rift right along its reflected ray!
        skyRend.clear();
        let seaEye = null;
        for (let ox = 200; ox <= 5600 && !seaEye; ox += 450) {
          for (let oz = -5800; oz <= -1600 && !seaEye; oz += 450) {
            const pts = [[ox, oz], [ox, oz - 500], [ox, oz - 950], [ox - 300, oz - 600], [ox + 300, oz - 600]];
            if (land.query(pts, 4, false).every((q) => q.h < -10)) {
              seaEye = { x: ox, y: 180, z: oz, yaw: 0, pitch: -0.32, speed: 30 };
            }
          }
        }
        if (!seaEye) seaEye = { x: 2200, y: 180, z: -3600, yaw: 0, pitch: -0.32, speed: 30 };
        F.teleport(seaEye); F.debug.renderer.clouds.reset = true; F.step(4);
        const seaRefBefore = F.capture(10);
        // Compute exact reflection intersection on y = CLOUD_BASE + 520 (2020 m) from camera forward ray hitting y = 0!
        const eye = s.blade.eye;
        const f = eye.forward;
        const tWater = f[1] < -0.05 ? -eye.pos[1] / f[1] : 600;
        const hitX = eye.pos[0] + f[0] * tWater, hitZ = eye.pos[2] + f[2] * tWater;
        const rY = Math.max(-f[1], 0.12);
        const refX = hitX + f[0] * (1500 + 520) / rY;
        const refZ = hitZ + f[2] * (1500 + 520) / rY;
        skyRend.add([refX - 2800, refZ], [refX + 2800, refZ], nowT, 1.6, clock.wind);
        skyRend.step(nowT + 1.0);
        const seaRefAfter = F.capture(10);

        const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const a = await load(beforeUrl), b = await load(afterUrl);
        const sa = await load(seaRefBefore), sb = await load(seaRefAfter);
        const meanLuma = (buf, x0, x1, y0, y1) => {
          let sum = 0, n = 0;
          for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
            const i = (y * 1280 + x) * 4;
            sum += 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2];
            n++;
          }
          return sum / Math.max(n, 1);
        };
        let seaRefDiff = 0;
        for (let y = 320; y < 680; y += 2) for (let x = 200; x < 1080; x += 2) {
          const i = (y * 1280 + x) * 4;
          if (Math.abs(sa[i] - sb[i]) + Math.abs(sa[i + 1] - sb[i + 1]) + Math.abs(sa[i + 2] - sb[i + 2]) > 14) seaRefDiff++;
        }
        const beforeCenter = meanLuma(a, 460, 820, 320, 560);
        const afterCenter = meanLuma(b, 460, 820, 320, 560);
        const gain = (afterCenter - beforeCenter) / Math.max(beforeCenter, 1);
        skyRend.clear();
        return { beforeCenter, afterCenter, gain, seaRefDiff, beforeUrl, afterUrl, seaRefBefore, seaRefAfter };
      })()`);
      savePng('p4-ground-overcast', sunbeamRes.beforeUrl);
      savePng('p4-ground-sunbeam', sunbeamRes.afterUrl);
      savePng('p4-sea-mirror-before', sunbeamRes.seaRefBefore);
      savePng('p4-sea-mirror-after', sunbeamRes.seaRefAfter);
      claim('ground under sunlit cloud rift brightens cleanly (>= 12% brighter than overcast)',
        sunbeamRes.gain >= 0.12,
        `luma ${sunbeamRes.beforeCenter.toFixed(1)} -> ${sunbeamRes.afterCenter.toFixed(1)} (+${(sunbeamRes.gain * 100).toFixed(1)}%)`);
      claim('sea reflects the torn cloud rift via shared coverageAt()',
        sunbeamRes.seaRefDiff > 1500,
        `changedSeaSamples=${sunbeamRes.seaRefDiff}`);

      // 3. No temporal cloud smear: 6 rendered frames after break matches uReset=1 within <= 0.04; control (no rejection) fails!
      const steadyRes = await evaluate(`(async () => {
        const { skyRend } = await import('/src/world/sky-rend.js');
        const { lookThrough } = await import('/src/spell/stroke.js');
        const F = __fernweh, clouds = F.debug.renderer.clouds, clock = F.debug.clock, s = F.debug.spells;
        s.reset();
        const w = F.debug.living.weather;
        w.follow = true; w.phase = 'gathering'; w.t = 35; w.length = 35; w.target = 0.85; w.gloom = 0.85; w.rain = 0;
        F.teleport(${JSON.stringify(skyPose)}); F.step(4);
        const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const diffSkyBand = (a, b) => {
          let sum = 0, n = 0;
          for (let y = 80; y < 340; y += 2) for (let x = 200; x < 1080; x += 2) {
            const i = (y * 1280 + x) * 4;
            sum += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / (3 * 255);
            n++;
          }
          return sum / Math.max(n, 1);
        };
        const runArm = async (rejectOn) => {
          skyRend.clear();
          clouds.disableSkyReject = !rejectOn;
          clouds.reset = true;
          F.capture(16); // prime steady history with thick unbroken clouds
          const eye = s.blade.eye, aspect = s.blade.aspect;
          const nowT = skyRend.uniforms.uSkyTime || 10;
          // Project upper-band rays (u=0.15..0.85, v=0.25) onto cloud deck (y = 2150 m) so the rift tears right across y=80..340!
          const dA = lookThrough(eye, aspect, [0.15, 0.25]), dB = lookThrough(eye, aspect, [0.85, 0.25]);
          const tA = (2150 - eye.pos[1]) / Math.max(dA[1], 0.08);
          const tB = (2150 - eye.pos[1]) / Math.max(dB[1], 0.08);
          const pA = [eye.pos[0] + dA[0] * tA, eye.pos[2] + dA[2] * tA];
          const pB = [eye.pos[0] + dB[0] * tB, eye.pos[2] + dB[2] * tB];
          skyRend.add(pA, pB, nowT, 1.6, clock.wind);
          // Animate the rift tearing open across 6 frames (real-time opening edge) without resetting history!
          let url6 = null;
          for (let f = 1; f <= 6; f++) {
            skyRend.step(nowT + 0.08 + f * 0.09);
            url6 = F.capture(1);
          }
          clouds.reset = true;
          const urlReset = F.capture(1); // ground truth fresh frame (uReset = 1)
          const d = diffSkyBand(await load(url6), await load(urlReset));
          return { d, url6, urlReset };
        };
        const withReject = await runArm(true);
        const withoutReject = await runArm(false);
        clouds.disableSkyReject = false;
        skyRend.clear();
        return { withReject: withReject.d, withoutReject: withoutReject.d, url6: withReject.url6, urlNoRej: withoutReject.url6 };
      })()`);
      savePng('p4-steady-6f', steadyRes.url6);
      savePng('p4-steady-norej', steadyRes.urlNoRej);
      claim('reactive cloud history rejection prevents smear (6 frames after break <= 0.04 vs uReset=1)',
        steadyRes.withReject <= 0.04,
        `meanDiff=${steadyRes.withReject.toFixed(4)} (<= 0.04)`);
      control('without history rejection, cloud smear exceeds reactive pass (> 1.5x worse)',
        steadyRes.withoutReject > steadyRes.withReject * 1.5,
        `noRejectDiff=${steadyRes.withoutReject.toFixed(4)} vs rejectDiff=${steadyRes.withReject.toFixed(4)} (${(steadyRes.withoutReject / Math.max(steadyRes.withReject, 1e-5)).toFixed(2)}x)`);

      // 4. Clear-sky atmospheric shear streak (> 800 pixels changed even with zero clouds!).
      await evaluate(`__fernweh.debug.spells.reset(), ${setOvercast(0)}, __fernweh.teleport({ x: 4810, y: 1200, z: -930, yaw: 2.2, pitch: 0.62, speed: 30 }), __fernweh.debug.renderer.clouds.reset = true, __fernweh.step(4), true`);
      const clearUncutUrl = await evaluate(`__fernweh.capture(12)`);
      savePng('p4-clear-uncut', clearUncutUrl);
      await right(true, 640, 380);
      await adv(320);
      await dragStroke(0.26, 0.34, 0.74, 0.28, 8, 18);
      const cbPx = px(0.74, 0.28);
      await mouse('mouseReleased', cbPx[0], cbPx[1], 'left', 2);
      await adv(64);
      await right(false, 640, 380);
      await adv(550);
      await evaluate(`__fernweh.step(60), true`);
      const clearShearUrl = await evaluate(`__fernweh.capture(6)`);
      savePng('p4-clear-shear', clearShearUrl);
      const clearDiff = await evaluate(`(async () => {
        const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const a = await load(${JSON.stringify(clearUncutUrl)}), b = await load(${JSON.stringify(clearShearUrl)});
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 16) diff++;
        return diff;
      })()`);
      claim('clear sky responds with visible atmospheric shear ribbon (> 800 changed pixels)',
        clearDiff > 800,
        `changed=${clearDiff} px`);

      claim('no page errors (Phase 4)', errors(seen4).length === 0, errors(seen4)[0]);
    }

    if (phaseArg >= 5) {
      console.log('\nPhase 5: Unified multi-media rend (sea -> coastal ridge -> sky in one stroke)');
      const seen5 = logs.length;

      // Find a coastal mountain pose where ONE continuous vertical drag crosses sea -> land -> sky in order!
      const triPose = await evaluate(`(async () => {
        const { strike } = await import('/src/spell/stroke.js');
        const { buildRend } = await import('/src/spell/rend.js');
        const { planCleave } = await import('/src/world/cleave.js');
        const F = __fernweh, land = F.debug.land, s = F.debug.spells;
        s.reset();
        const w = F.debug.living.weather;
        w.follow = true; w.phase = 'gathering'; w.t = 35; w.length = 35; w.target = 0.60; w.gloom = 0.60; w.rain = 0;
        // Overlook peak-6 from over the NW bay looking SE at peak-6 with sea in foreground, mountain mid, sky top!
        const cands = [
          { x: 2600, y: 240, z: -3140, yaw: 3 * Math.PI / 4, pitch: 0.04, speed: 30 },
          { x: 2100, y: 210, z: -3640, yaw: 3 * Math.PI / 4, pitch: 0.02, speed: 30 },
          { x: 3100, y: 240, z: -2640, yaw: 3 * Math.PI / 4, pitch: 0.06, speed: 30 },
          { x: 1650, y: 190, z: -4090, yaw: 3 * Math.PI / 4, pitch: 0.01, speed: 30 },
        ];
        for (const pose of cands) {
          F.teleport(pose); F.step(4); F.capture(2);
          const rend = buildRend(land, s.blade.eye, s.blade.aspect, [0.5, 0.88], [0.5, 0.14], { force: 1.4, allowBreach: true });
          const meds = rend.runs.map((r) => r.medium);
          const iSea = meds.indexOf('sea'), iLand = meds.indexOf('land'), iSky = meds.indexOf('sky');
          if (iSea >= 0 && iLand > iSea && iSky > iLand && rend.landRun) {
            const pl = planCleave(land, rend.landRun.from, rend.landRun.to, { dig: true, trim: true, split: true, force: 1.4, allowBreach: true });
            if (pl.ok) return { pose, meds };
          }
        }
        return null;
      })()`);

      if (!triPose) {
        claim('coastal mountain pose crossing sea -> land -> sky found', false);
      } else {
        await evaluate(`__fernweh.debug.spells.reset(), __fernweh.teleport(${JSON.stringify(triPose.pose)}), __fernweh.debug.renderer.clouds.reset = true, __fernweh.step(4), true`);
        savePng('p5-tri-uncut', await evaluate(`__fernweh.capture(12)`));

        await right(true, 640, 380);
        await adv(360);
        await dragStroke(0.5, 0.88, 0.5, 0.14, 10, 18);
        savePng('p5-tri-mark', await evaluate(`__fernweh.capture(4)`));
        const tbPx = px(0.5, 0.14);
        await mouse('mouseReleased', tbPx[0], tbPx[1], 'left', 2);
        await adv(64);
        await right(false, 640, 380);
        // Advance 450 ms + 75 ticks so sea, land, and sky all fire in order!
        await adv(450);
        await evaluate(`__fernweh.step(75), true`);
        savePng('p5-tri-06s', await evaluate(`__fernweh.capture(6)`));
        await adv(1400);
        await evaluate(`__fernweh.step(180), true`);
        savePng('p5-tri-20s', await evaluate(`__fernweh.capture(6)`));

        const triCheck = await evaluate(`(async () => {
          const { edits } = await import('/src/world/edits.js');
          const s = __fernweh.debug.spells;
          const ord = s.lastBreakOrder;
          const iSea = ord.findIndex((o) => o.medium === 'sea');
          const iLand = ord.findIndex((o) => o.medium === 'land');
          const iSky = ord.findIndex((o) => o.medium === 'sky');
          return {
            ord, iSea, iLand, iSky,
            seaCount: s.seaRend.list.length,
            landCount: edits.list.length,
            skyCount: s.skyRend.list.length,
          };
        })()`);
        claim('one stroke rends sea -> land -> sky in exact draw order',
          triCheck.iSea >= 0 && triCheck.iLand > triCheck.iSea && triCheck.iSky > triCheck.iLand
          && triCheck.seaCount >= 1 && triCheck.landCount >= 1 && triCheck.skyCount >= 1,
          `order=${triCheck.ord.map((o) => o.medium).join('->')} counts(sea=${triCheck.seaCount}, land=${triCheck.landCount}, sky=${triCheck.skyCount})`);
      }

      claim('no page errors (Phase 5)', errors(seen5).length === 0, errors(seen5)[0]);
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
