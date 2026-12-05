// Automated Playwright CDP verification suite for Fernweh mobile controls, touch ergonomics,
// multi-touch safety, portrait framing, touch Photo mode, sheets, Hunt/Duel touch UI, and desktop parity.
//   node tools/mobile-controls-check.mjs [--screenshots DIR]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SHOT_DIR = arg('--screenshots', null);
if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const shots = [];
function check(name, ok, detail = '') {
  results.push(!!ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const touchStart = (send, touchPoints) => send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
const touchMove = (send, touchPoints) => send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints });
const touchEnd = (send, touchPoints = []) => send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints });
const touchCancel = (send) => send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });

async function rectOf(evaluate, sel) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return null;
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, right: r.right, bottom: r.bottom };
  })()`);
}

async function tapSelector(send, evaluate, sleep, sel) {
  const r = await rectOf(evaluate, sel);
  if (!r) throw new Error(`Element not visible for tap: ${sel}`);
  const x = Math.round(r.cx), y = Math.round(r.cy);
  await touchStart(send, [{ x, y, id: 1 }]);
  await sleep(55);
  await touchEnd(send, []);
  await sleep(80);
  return r;
}

async function saveShot(send, name) {
  if (!SHOT_DIR) return;
  const png = await send('Page.captureScreenshot', { format: 'png' });
  const p = join(SHOT_DIR, name);
  writeFileSync(p, Buffer.from(png.data, 'base64'));
  shots.push(p);
}

async function auditLayout(evaluate, selectors, { minBtn = 44 } = {}) {
  return evaluate(`(() => {
    const sels = ${JSON.stringify(selectors)};
    const vw = innerWidth, vh = innerHeight;
    const items = [];
    const outOfBounds = [];
    const tooSmall = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      items.push({ sel, r });
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        outOfBounds.push({ sel, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), vw, vh });
      }
      if (el.tagName === 'BUTTON' && (r.width < ${minBtn} - 0.5 || r.height < ${minBtn} - 0.5)) {
        tooSmall.push({ sel, w: Math.round(r.width), h: Math.round(r.height) });
      }
    }
    const overlaps = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 1.5 && oy > 1.5) {
          overlaps.push([a.sel, b.sel, Math.round(ox), Math.round(oy)]);
        }
      }
    }
    return { checked: items.length, outOfBounds, tooSmall, overlaps };
  })()`);
}

const server = await startServer({ quiet: true });

try {
  // ============================================================
  // 1. Desktop 1280x720 parity (zero touch DOM visible)
  // ============================================================
  await withPage({ width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, hasTouch: false }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&mode=fly` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'desktop boot');
    await sleep(400);
    const desk = await evaluate(`(() => {
      const ui = document.getElementById('ui');
      const hiddenAll = ['#touch', '#t-top', '#t-drawer', '#t-photo-bar'].every((s) => {
        const el = document.querySelector(s);
        return el && getComputedStyle(el).display === 'none';
      });
      const compass = document.getElementById('compass');
      const gauge = document.getElementById('gauge');
      return {
        touchActive: __fernweh.debug.touch.active,
        touchClass: ui.classList.contains('touch-mode'),
        hiddenAll,
        compassVisible: compass && getComputedStyle(compass).display !== 'none' && compass.width > 200,
        gaugeVisible: gauge && getComputedStyle(gauge).display !== 'none',
        helpText: document.querySelector('#keys dl').textContent,
      };
    })()`);
    const errs = logs.filter((l) => /^(exception|error)/.test(l));
    check(
      'desktop 1280x720 parity: touch UI hidden & desktop HUD intact',
      !desk.touchActive && !desk.touchClass && desk.hiddenAll && desk.compassVisible && desk.gaugeVisible && desk.helpText.includes('Mouse, W A S D') && errs.length === 0,
      `touchActive=${desk.touchActive}, hiddenAll=${desk.hiddenAll}, errs=${errs.length}`,
    );
  });

  // ============================================================
  // 2. Mobile Portrait 390x844 @3x (?touch=1)
  // ============================================================
  await withPage({ width: 390, height: 844, deviceScaleFactor: 3, mobile: true, hasTouch: true }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&touch=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'portrait boot');
    await sleep(1500); // let loading curtain fade cleanly

    // Title framing & touch target sizes
    const titleCheck = await evaluate(`(() => {
      const b = document.getElementById('begin').getBoundingClientRect();
      const h = document.getElementById('hunt').getBoundingClientRect();
      const w = document.querySelector('#title .words').getBoundingClientRect();
      const fov = __fernweh.debug.camera.fov;
      return {
        beginH: Math.round(b.height), huntH: Math.round(h.height),
        wordsTop: Math.round(w.top), wordsBottom: Math.round(w.bottom),
        vh: innerHeight, vw: innerWidth,
        inBounds: b.left >= 0 && b.right <= innerWidth && h.bottom <= innerHeight,
        fov: Number(fov.toFixed(2)),
      };
    })()`);
    check(
      'portrait title: lower-third framing & >=48px targets',
      titleCheck.beginH >= 48 && titleCheck.huntH >= 48 && titleCheck.wordsTop > titleCheck.vh * 0.42 && titleCheck.inBounds,
      `begin=${titleCheck.beginH}px, hunt=${titleCheck.huntH}px, wordsTop=${titleCheck.wordsTop}/${titleCheck.vh}`,
    );
    await saveShot(send, 'mobile-portrait-title.png');

    // Tap Take wing -> live Bird flight
    await tapSelector(send, evaluate, sleep, '#begin');
    await sleep(1600); // let title fade out completely
    const afterBegin = await evaluate(`({
      mode: __fernweh.info().mode,
      touchActive: __fernweh.debug.touch.active,
      pointerLocked: !!document.pointerLockElement,
      touchVisible: getComputedStyle(document.getElementById('touch')).display !== 'none',
    })`);
    check(
      'portrait tap Take wing enters flight with touch UI & no pointer lock',
      afterBegin.mode === 'fly' && afterBegin.touchActive && !afterBegin.pointerLocked && afterBegin.touchVisible,
      JSON.stringify(afterBegin),
    );
    await saveShot(send, 'mobile-portrait-bird.png');

    // Floating stick steering (left thumb zone) + zero decay lag on release
    const yawBefore = await evaluate('__fernweh.debug.flight.state.yaw');
    await touchStart(send, [{ x: 75, y: 710, id: 1 }]);
    await sleep(40);
    await touchMove(send, [{ x: 138, y: 655, id: 1 }]);
    await sleep(260);
    const stickHeld = await evaluate(`({
      ringVisible: !document.getElementById('t-stick-ring').hidden,
      state: __fernweh.debug.input.getTouchState(),
      yaw: __fernweh.debug.flight.state.yaw,
      roll: __fernweh.debug.flight.state.roll,
    })`);
    await touchEnd(send, []);
    await sleep(30);
    const stickReleased = await evaluate('__fernweh.debug.input.getTouchState()');
    const dyaw = Math.abs(Math.atan2(Math.sin(stickHeld.yaw - yawBefore), Math.cos(stickHeld.yaw - yawBefore)));
    check(
      'bird floating compass stick steers smoothly & zeros immediately on release',
      stickHeld.ringVisible && stickHeld.state.stick.active && stickHeld.state.stick.x > 0.3 && stickHeld.state.stick.y > 0.2
      && (dyaw > 0.03 || Math.abs(stickHeld.roll) > 0.05)
      && !stickReleased.stick.active && stickReleased.stick.x === 0 && stickReleased.stick.y === 0,
      `stick=(${stickHeld.state.stick.x.toFixed(2)},${stickHeld.state.stick.y.toFixed(2)}) dyaw=${dyaw.toFixed(2)} roll=${stickHeld.roll.toFixed(2)}`,
    );

    // Beat & Fold buttons
    const beatRect = await rectOf(evaluate, '#t-primary');
    await touchStart(send, [{ x: Math.round(beatRect.cx), y: Math.round(beatRect.cy), id: 2 }]);
    await sleep(160);
    const beatState = await evaluate('__fernweh.debug.input.getTouchState()');
    await touchEnd(send, []);
    await sleep(40);
    const foldRect = await rectOf(evaluate, '#t-secondary');
    await touchStart(send, [{ x: Math.round(foldRect.cx), y: Math.round(foldRect.cy), id: 3 }]);
    await sleep(220);
    const foldState = await evaluate('({ held: __fernweh.debug.input.getTouchState().held, tuck: __fernweh.debug.flight.state.tuck })');
    await touchEnd(send, []);
    await sleep(40);
    check(
      'bird Beat & Fold buttons respond and release cleanly',
      beatState.held.includes('flap') && foldState.held.includes('dive') && foldState.tuck > 0.05,
      `beat=${beatState.held.join(',')}, fold=${foldState.held.join(',')}, tuck=${foldState.tuck.toFixed(2)}`,
    );

    // Roll flick gesture on open right canvas
    await touchStart(send, [{ x: 225, y: 310, id: 4 }]);
    await touchMove(send, [{ x: 270, y: 312, id: 4 }]);
    await touchMove(send, [{ x: 335, y: 314, id: 4 }]);
    await touchEnd(send, []);
    const rolled = await evaluate(`new Promise((resolve) => {
      let seen = 0, frames = 0;
      const poll = () => {
        if (__fernweh.debug.flight.state.spinDir) seen = __fernweh.debug.flight.state.spinDir;
        if (seen || ++frames >= 4) resolve(seen);
        else requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    })`);
    await sleep(120);
    check('bird right-canvas horizontal flick triggers barrel roll', rolled !== 0, `spinDir=${rolled}`);

    // Multi-touch simultaneous Stick + Beat + pointercancel -> zero stuck inputs
    await touchStart(send, [{ x: 75, y: 710, id: 10 }]);
    await touchMove(send, [{ x: 125, y: 670, id: 10 }]);
    await touchStart(send, [
      { x: 125, y: 670, id: 10 },
      { x: Math.round(beatRect.cx), y: Math.round(beatRect.cy), id: 11 },
    ]);
    await sleep(100);
    const both = await evaluate('__fernweh.debug.input.getTouchState()');
    await touchCancel(send);
    await sleep(60);
    const afterCancel = await evaluate('__fernweh.debug.input.getTouchState()');
    check(
      'multi-touch Stick + Beat simultaneous & pointercancel clears all inputs',
      both.stick.active && both.held.includes('flap') && !afterCancel.stick.active && afterCancel.held.length === 0,
      `both=(stick:${both.stick.active},held:[${both.held}]) afterCancel=(stick:${afterCancel.stick.active},held:[${afterCancel.held}])`,
    );

    // Set down / Swoop -> Pull out
    await tapSelector(send, evaluate, sleep, '#t-tertiary');
    await sleep(160);
    const swoopState = await evaluate(`({
      form: __fernweh.debug.traveller.form,
      swoop: !!__fernweh.debug.traveller.swoop,
      primaryLabel: document.querySelector('#t-primary .t-label').textContent,
    })`);
    let swoopOk = swoopState.swoop || swoopState.form === 'landing' || swoopState.form === 'human';
    if (swoopState.swoop) {
      await tapSelector(send, evaluate, sleep, '#t-primary');
      await sleep(120);
      const pulledOut = await evaluate('!__fernweh.debug.traveller.swoop');
      swoopOk = swoopOk && swoopState.primaryLabel === 'Pull out' && pulledOut;
    }
    check('Set down enters swoop/landing & Pull out cancels swoop', swoopOk, JSON.stringify(swoopState));

    // Horse mode on dry meadow land: touch look drag (NO NaN!), analog stick + Spur, Leap, Creep toggle, visibilitychange reset, Take wing
    await evaluate('(__fernweh.walk({ x: 1566, z: 5354, heading: -1.45, pitch: -0.06 }), true)');
    await sleep(300);
    const horseBefore = await evaluate(`({
      form: __fernweh.debug.traveller.form,
      yaw: __fernweh.debug.traveller.look.yaw,
      pitch: __fernweh.debug.traveller.look.pitch,
      labels: ['#t-primary', '#t-secondary', '#t-tertiary', '#t-aux-a', '#t-aux-b'].map((s) => document.querySelector(s + ' .t-label').textContent),
    })`);
    // Touch look drag on right canvas
    await touchStart(send, [{ x: 225, y: 310, id: 20 }]);
    await sleep(20);
    await touchMove(send, [{ x: 295, y: 270, id: 20 }]);
    await sleep(25);
    await touchMove(send, [{ x: 340, y: 250, id: 20 }]);
    await sleep(40);
    await touchEnd(send, []);
    await sleep(80);
    const horseLookAfter = await evaluate(`({
      yaw: __fernweh.debug.traveller.look.yaw,
      pitch: __fernweh.debug.traveller.look.pitch,
    })`);
    const lookDeltaYaw = Math.abs(horseLookAfter.yaw - horseBefore.yaw);
    const lookDeltaPitch = Math.abs(horseLookAfter.pitch - horseBefore.pitch);
    check(
      'horse touch look drag rotates camera smoothly with finite yaw/pitch (no NaN)',
      Number.isFinite(horseLookAfter.yaw) && Number.isFinite(horseLookAfter.pitch) && lookDeltaYaw > 0.15 && lookDeltaPitch > 0.04,
      `labels=[${horseBefore.labels.join(',')}] dYaw=${lookDeltaYaw.toFixed(2)} dPitch=${lookDeltaPitch.toFixed(2)}`,
    );

    // Horse analog stick + Spur + Leap (align look with trail heading so horse accelerates straight down path)
    const horseStart = await evaluate(`(() => {
      const w = __fernweh.debug.traveller.walker.state;
      __fernweh.debug.traveller.look.yaw = w.heading;
      return { x: w.x, z: w.z };
    })()`);
    const spurRect = await rectOf(evaluate, '#t-primary');
    await touchStart(send, [{ x: 80, y: 710, id: 21 }]);
    await touchMove(send, [{ x: 82, y: 630, id: 21 }]);
    await touchStart(send, [
      { x: 82, y: 630, id: 21 },
      { x: Math.round(spurRect.cx), y: Math.round(spurRect.cy), id: 22 },
    ]);
    await sleep(900);
    const horseRun = await evaluate(`(() => {
      const w = __fernweh.debug.traveller.walker.state;
      return {
        speed: w.speed,
        gait: w.gait,
        dist: Math.hypot(w.x - ${horseStart.x}, w.z - ${horseStart.z}),
        touch: __fernweh.debug.input.getTouchState(),
      };
    })()`);
    await touchEnd(send, []);
    await sleep(60);

    // Leap
    await tapSelector(send, evaluate, sleep, '#t-secondary');
    const leapt = await evaluate('(!__fernweh.debug.traveller.walker.state.onGround || __fernweh.debug.traveller.walker.state.vy > 0.5)');
    await sleep(260);
    check(
      'horse analog stick + Spur runs & Leap jumps',
      horseRun.touch.stick.active && horseRun.touch.held.includes('run') && horseRun.speed > 3.5 && horseRun.dist > 1 && leapt,
      `speed=${horseRun.speed.toFixed(1)} m/s (${horseRun.gait}), dist=${horseRun.dist.toFixed(1)} m, leapt=${leapt}`,
    );

    // Creep toggle & auto-clear on Spur
    await tapSelector(send, evaluate, sleep, '#t-aux-a');
    const creepActive = await evaluate('__fernweh.debug.input.getTouchState().held.includes("crouch")');
    await tapSelector(send, evaluate, sleep, '#t-primary');
    const creepCleared = await evaluate('!__fernweh.debug.input.getTouchState().held.includes("crouch")');
    check('horse Creep toggle engages & auto-clears on Spur', creepActive && creepCleared, `active=${creepActive}, cleared=${creepCleared}`);

    // visibilitychange while holding Spur -> zero stuck inputs
    await touchStart(send, [{ x: Math.round(spurRect.cx), y: Math.round(spurRect.cy), id: 25 }]);
    await sleep(60);
    const beforeVis = await evaluate('__fernweh.debug.input.getTouchState().held.includes("run")');
    await evaluate(`(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    })()`);
    await sleep(40);
    const afterVis = await evaluate('__fernweh.debug.input.getTouchState()');
    await touchEnd(send, []);
    check(
      'visibilitychange while holding Spur clears all stuck inputs',
      beforeVis && afterVis.held.length === 0 && !afterVis.stick.active,
      `before=${beforeVis}, afterHeld=[${afterVis.held}]`,
    );

    // Take wing
    await tapSelector(send, evaluate, sleep, '#t-tertiary');
    await sleep(160);
    const tookWing = await evaluate('__fernweh.debug.traveller.form === "bird"');
    check('horse Take wing transforms back to bird', tookWing);

    // Portrait HUD bounding-box overlap & safe-area check (with duel + warn visible)
    await evaluate('(__fernweh.debug.ui.duel([0.8, 0.6]), __fernweh.debug.ui.warn("Something is hunting you"), true)');
    await sleep(120);
    const portraitAudit = await auditLayout(evaluate, [
      '#compass', '#gauge', '#duel', '#warn',
      '#t-sun', '#t-menu-btn', '#t-stick-hint',
      '#t-primary', '#t-secondary', '#t-tertiary', '#t-aux-a', '#t-aux-b',
    ]);
    await evaluate('(__fernweh.debug.ui.duel(null), true)');
    check(
      'portrait 390x844 HUD zero overlap, >=44px targets & in-bounds',
      portraitAudit.overlaps.length === 0 && portraitAudit.outOfBounds.length === 0 && portraitAudit.tooSmall.length === 0,
      `checked=${portraitAudit.checked}, overlaps=${JSON.stringify(portraitAudit.overlaps)}, oob=${JSON.stringify(portraitAudit.outOfBounds)}, small=${JSON.stringify(portraitAudit.tooSmall)}`,
    );
    const errs = logs.filter((l) => /^(exception|error)/.test(l));
    check('portrait session zero page errors', errs.length === 0, errs.slice(0, 2).join(' | ') || 'none');
  });

  // ============================================================
  // 3. Mobile Landscape 844x390 @3x (?touch=1): Flight, Horse, Drawer, Sheets, Photo Mode, Latency
  // ============================================================
  await withPage({ width: 844, height: 390, deviceScaleFactor: 3, mobile: true, hasTouch: true }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&mode=fly&touch=1&perf=0` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'landscape boot');
    await sleep(1500);

    await saveShot(send, 'mobile-landscape-bird.png');

    // Landscape HUD overlap & safe-area check
    await evaluate('(__fernweh.debug.ui.duel([0.9, 0.7]), __fernweh.debug.ui.warn("An eagle is falling toward you"), true)');
    await sleep(120);
    const landAudit = await auditLayout(evaluate, [
      '#compass', '#gauge', '#duel', '#warn',
      '#t-sun', '#t-journal-btn', '#t-menu-btn', '#t-stick-hint',
      '#t-primary', '#t-secondary', '#t-tertiary', '#t-aux-a', '#t-aux-b',
    ]);
    await evaluate('(__fernweh.debug.ui.duel(null), document.getElementById("warn").classList.remove("show"), true)');
    check(
      'landscape 844x390 HUD zero overlap, >=44px targets & in-bounds',
      landAudit.overlaps.length === 0 && landAudit.outOfBounds.length === 0 && landAudit.tooSmall.length === 0,
      `checked=${landAudit.checked}, overlaps=${JSON.stringify(landAudit.overlaps)}, oob=${JSON.stringify(landAudit.outOfBounds)}, small=${JSON.stringify(landAudit.tooSmall)}`,
    );

    // Horse screenshot on sunlit dry land
    await evaluate('(__fernweh.walk({ x: 1566, z: 5354, heading: -1.45, pitch: -0.05 }), true)');
    await sleep(550);
    await saveShot(send, 'mobile-landscape-horse.png');

    // Return to bird flight for Photo / Drawer / Journal checks
    await tapSelector(send, evaluate, sleep, '#t-tertiary');
    await sleep(220);

    // Utility drawer & Journal / Help sheets
    await tapSelector(send, evaluate, sleep, '#t-menu-btn');
    await sleep(120);
    const drawerVisible = await evaluate('!document.getElementById("t-drawer").hidden');
    await saveShot(send, 'mobile-landscape-drawer.png');

    // Open Journal from drawer
    await tapSelector(send, evaluate, sleep, '#t-drawer button[data-act="journal"]');
    await sleep(180);
    const journalOpen = await evaluate('!document.getElementById("journal").hidden');
    await saveShot(send, 'mobile-landscape-journal.png');
    // Close via sticky X button
    await tapSelector(send, evaluate, sleep, '#journal .sheet-close');
    await sleep(120);
    const closedByX = await evaluate('document.getElementById("journal").hidden');
    // Re-open via direct top-right Journal shortcut & close via backdrop tap
    await tapSelector(send, evaluate, sleep, '#t-journal-btn');
    await sleep(120);
    const reopened = await evaluate('!document.getElementById("journal").hidden');
    await touchStart(send, [{ x: 8, y: 195, id: 30 }]);
    await sleep(40);
    await touchEnd(send, []);
    await sleep(120);
    const closedByBackdrop = await evaluate('document.getElementById("journal").hidden');
    check(
      'utility drawer & Journal open/close via X and backdrop',
      drawerVisible && journalOpen && closedByX && reopened && closedByBackdrop,
      `drawer=${drawerVisible}, open=${journalOpen}, closeX=${closedByX}, reopen=${reopened}, closeBg=${closedByBackdrop}`,
    );

    // Help sheet shows Touch Ways copy
    await tapSelector(send, evaluate, sleep, '#t-menu-btn');
    await sleep(80);
    await tapSelector(send, evaluate, sleep, '#t-drawer button[data-act="help"]');
    await sleep(120);
    const helpCheck = await evaluate(`({
      open: !document.getElementById('keys').hidden,
      touchCopy: document.querySelector('#keys dl').textContent.includes('Left thumb'),
    })`);
    await tapSelector(send, evaluate, sleep, '#keys .sheet-close');
    await sleep(100);
    const helpClosed = await evaluate('document.getElementById("keys").hidden');
    check('Help sheet displays Touch Ways copy & closes cleanly', helpCheck.open && helpCheck.touchCopy && helpClosed);

    // Touch Photo mode: 1-finger orbit, 2-finger pinch zoom, lift guard, sun step, Fly on exit
    await tapSelector(send, evaluate, sleep, '#t-menu-btn');
    await sleep(80);
    await tapSelector(send, evaluate, sleep, '#t-drawer button[data-act="photo"]');
    await sleep(250);
    const photoIn = await evaluate(`({
      mode: __fernweh.info().mode,
      barVisible: getComputedStyle(document.getElementById('t-photo-bar')).display !== 'none',
      deskPhotoHidden: getComputedStyle(document.getElementById('photo')).display === 'none',
      orbit: { ...__fernweh.debug.orbit },
      hours: __fernweh.debug.clock.hours,
    })`);
    await saveShot(send, 'mobile-landscape-photo.png');

    // 1-finger orbit drag
    await touchStart(send, [{ x: 420, y: 160, id: 40 }]);
    await sleep(25);
    await touchMove(send, [{ x: 520, y: 120, id: 40 }]);
    await sleep(40);
    await touchEnd(send, []);
    await sleep(60);
    const afterOrbit = await evaluate('({ ...__fernweh.debug.orbit })');

    // 2-finger pinch zoom + 1-finger lift guard (no snap!)
    await touchStart(send, [{ x: 340, y: 160, id: 41 }]);
    await touchStart(send, [{ x: 340, y: 160, id: 41 }, { x: 500, y: 160, id: 42 }]);
    await sleep(30);
    await touchMove(send, [{ x: 260, y: 160, id: 41 }, { x: 580, y: 160, id: 42 }]);
    await sleep(40);
    const afterPinch = await evaluate('({ ...__fernweh.debug.orbit })');
    // Lift finger 42, then move finger 41 slightly -> must NOT snap yaw/pitch!
    await touchEnd(send, [{ x: 260, y: 160, id: 41 }]);
    await sleep(20);
    await touchMove(send, [{ x: 300, y: 190, id: 41 }]);
    await sleep(30);
    const afterLift = await evaluate('({ ...__fernweh.debug.orbit })');
    await touchEnd(send, []);
    await sleep(40);

    // Sun + button
    await tapSelector(send, evaluate, sleep, '#t-sun-plus');
    const hoursAfter = await evaluate('__fernweh.debug.clock.hours');
    // Fly on exit
    await tapSelector(send, evaluate, sleep, '#t-photo-exit');
    await sleep(160);
    const modeAfterExit = await evaluate('__fernweh.info().mode');

    const orbitMoved = Math.abs(afterOrbit.yaw - photoIn.orbit.yaw) > 0.25;
    const pinchZoomed = afterPinch.distance < afterOrbit.distance * 0.75;
    const noLiftSnap = Math.abs(afterLift.yaw - afterPinch.yaw) < 0.005 && Math.abs(afterLift.pitch - afterPinch.pitch) < 0.005;
    const sunTurned = Math.abs(((hoursAfter - photoIn.hours + 24) % 24) - 0.25) < 0.02;
    check(
      'touch Photo mode: 1-finger orbit, 2-finger pinch w/ lift guard, sun step & Fly on exit',
      photoIn.mode === 'photo' && photoIn.barVisible && photoIn.deskPhotoHidden && orbitMoved && pinchZoomed && noLiftSnap && sunTurned && modeAfterExit === 'fly',
      `orbitMoved=${orbitMoved}, pinch=${afterOrbit.distance.toFixed(1)}->${afterPinch.distance.toFixed(1)}, noSnap=${noLiftSnap}, sunTurned=${sunTurned}, exit=${modeAfterExit}`,
    );

    // Touch-to-input & touch-to-frame responsiveness check
    const latency = await evaluate(`new Promise((resolve) => {
      const btn = document.getElementById('t-primary');
      const r = btn.getBoundingClientRect();
      const inputSamples = [];
      const frameSamples = [];
      let n = 0;
      const run = () => {
        const t0 = performance.now();
        btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 90 + n, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
        const engaged = __fernweh.debug.input.getTouchState().held.includes('flap');
        inputSamples.push(engaged ? performance.now() - t0 : 999);
        requestAnimationFrame(() => {
          frameSamples.push(performance.now() - t0);
          btn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 90 + n, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
          if (++n < 5) setTimeout(run, 40);
          else {
            inputSamples.sort((a, b) => a - b);
            frameSamples.sort((a, b) => a - b);
            resolve({
              inputMedian: Number(inputSamples[2].toFixed(2)),
              frameMedian: Number(frameSamples[2].toFixed(1)),
              frameMax: Number(frameSamples[4].toFixed(1)),
            });
          }
        });
      };
      run();
    })`);
    check(
      'touch-to-input instant & touch-to-frame responsive',
      latency.inputMedian < 5 && latency.frameMedian < 200,
      `input=${latency.inputMedian}ms, frameMedian=${latency.frameMedian}ms, max=${latency.frameMax}ms`,
    );

    const errs = logs.filter((l) => /^(exception|error)/.test(l));
    check('landscape session zero page errors', errs.length === 0, errs.slice(0, 2).join(' | ') || 'none');
  });

  // ============================================================
  // 4. Hunt & Duel touch extensions (?hunt=a&duel=1&touch=1)
  // ============================================================
  await withPage({ width: 390, height: 844, deviceScaleFactor: 3, mobile: true, hasTouch: true }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&mode=fly&hunt=a&duel=1&touch=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'hunt duel boot');
    await sleep(450);

    const huntUi = await evaluate(`({
      strikeVisible: !document.getElementById('t-strike').hidden,
      backVisible: !document.getElementById('t-back').hidden,
    })`);
    const backRect = await rectOf(evaluate, '#t-back');
    await touchStart(send, [{ x: Math.round(backRect.cx), y: Math.round(backRect.cy), id: 50 }]);
    await sleep(120);
    const lookingBack = await evaluate('__fernweh.hunt.info().back');
    await touchEnd(send, []);
    await sleep(80);
    const backReleased = await evaluate('!__fernweh.hunt.info().back');
    // Tap Strike and verify swing logged
    const swingsBefore = await evaluate('__fernweh.hunt.log.filter((e) => e.type === "swing").length');
    await tapSelector(send, evaluate, sleep, '#t-strike');
    await sleep(100);
    const swingsAfter = await evaluate('__fernweh.hunt.log.filter((e) => e.type === "swing").length');

    // Check #duel fits portrait 390px and sits above #warn
    await evaluate('(__fernweh.debug.ui.duel([0.85, 0.65]), __fernweh.debug.ui.warn("An eagle is falling toward you"), true)');
    await sleep(100);
    const duelGeom = await evaluate(`(() => {
      const d = document.getElementById('duel').getBoundingClientRect();
      const w = document.getElementById('warn').getBoundingClientRect();
      return { duelW: Math.round(d.width), duelBottom: Math.round(d.bottom), warnTop: Math.round(w.top), vw: innerWidth };
    })()`);
    const errs = logs.filter((l) => /^(exception|error)/.test(l));
    check(
      'Hunt & Duel touch controls (Strike, Look back) & portrait duel bar geometry',
      huntUi.strikeVisible && huntUi.backVisible && lookingBack && backReleased && swingsAfter > swingsBefore
      && duelGeom.duelW <= duelGeom.vw - 16 && duelGeom.duelBottom <= duelGeom.warnTop && errs.length === 0,
      `strike=${swingsBefore}->${swingsAfter}, back=${lookingBack}/${backReleased}, duelW=${duelGeom.duelW}/${duelGeom.vw}, gap=${duelGeom.warnTop - duelGeom.duelBottom}px`,
    );
  });

  // ============================================================
  // 5. Dynamic touch <-> desktop handover (without ?touch=1)
  // ============================================================
  await withPage({ width: 960, height: 540, deviceScaleFactor: 1, mobile: false, hasTouch: true }, async ({ send, evaluate, waitFor, sleep }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&mode=fly` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'handover boot');
    await sleep(250);
    const initial = await evaluate('__fernweh.debug.touch.active');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w' });
    await sleep(80);
    const afterKey = await evaluate('__fernweh.debug.touch.active');
    await touchStart(send, [{ x: 480, y: 270, id: 60 }]);
    await sleep(40);
    await touchEnd(send, []);
    await sleep(80);
    const afterTouch = await evaluate('__fernweh.debug.touch.active');
    check(
      'coarse-pointer auto-activates, physical keydown restores desktop & touch re-activates',
      initial && !afterKey && afterTouch,
      `initial=${initial}, afterKey=${afterKey}, afterTouch=${afterTouch}`,
    );
  });
} finally {
  await server.close();
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} mobile controls checks passed`);
if (shots.length) {
  console.log('Screenshots captured:');
  for (const p of shots) console.log(`  ${p}`);
}
if (passed !== results.length) process.exitCode = 1;
