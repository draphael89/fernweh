// Keyboard, pointer, gamepad and scripts all become the same few intentions.
import { clamp } from './math.js';

const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'flap', ShiftLeft: 'dive', ShiftRight: 'dive',
  KeyQ: 'rollLeft', KeyE: 'rollRight', KeyT: 'hurry',
  KeyF: 'transform', KeyC: 'crouch', KeyR: 'sing',
};

// The hunt's verbs (docs/wear-what-you-eat.md section 3), and who does each: one table for keys, mouse
// and pad. Nothing below reads it until the mode turns the verbs on, so today's game is today's code.
//   key, pad       what presses it (pad: button indexes)    held: true while held; otherwise true for the tick it was pressed
//   button, foot   mouse buttons, anywhere / on foot only   wheel: any turn of it
//   hold, double   the right button on foot: held this many seconds / pressed twice within them
const RIGHT = 2;
const HUNT = {
  bite:  { key: ['KeyG'], pad: [2], button: [1], foot: [0] },
  mouth: { key: ['KeyG'], pad: [2], button: [1], foot: [0], held: true },
  wear:  { key: ['KeyZ'], pad: [15], wheel: true },
  plain: { key: ['KeyX'], pad: [14], foot: [3] },
  back:  { key: ['KeyY'], pad: [13], held: true, hold: 0.15 },
  shed:  { key: ['KeyF'], pad: [1], double: 0.35 },
};

export function createInput(canvas) {
  const held = new Set();
  const scripted = new Map();   // action -> ticks left
  const taps = new Set();
  const touchHeld = new Set();
  const touchTaps = new Set();
  const touchStick = { x: 0, y: 0, active: false };
  const touchLook = { dx: 0, dy: 0 };
  const padWas = new Set();
  const stick = { x: 0, y: 0 };
  const mouse = { buttons: new Set(), dx: 0, dy: 0 };
  const listeners = [];
  let idle = 0;
  let invert = false;
  let sensitivity = 1;
  let lastTouchAt = -Infinity;

  const isSyntheticMouse = (e) => {
    if (e.sourceCapabilities?.firesTouchEvents) return true;
    return performance.now() - lastTouchAt < 750;
  };

  const emit = (key) => listeners.forEach((fn) => fn(key));

  addEventListener('touchstart', () => { lastTouchAt = performance.now(); }, { passive: true, capture: true });
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') lastTouchAt = performance.now();
  }, { passive: true, capture: true });

  function releaseAllTouch() {
    touchStick.x = 0;
    touchStick.y = 0;
    touchStick.active = false;
    touchHeld.clear();
    touchTaps.clear();
    touchLook.dx = 0;
    touchLook.dy = 0;
  }

  function resetAll() {
    held.clear();
    taps.clear();
    mouse.buttons.clear();
    mouse.dx = 0;
    mouse.dy = 0;
    stick.x = 0;
    stick.y = 0;
    releaseAllTouch();
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Title choices retain native Tab, Enter and Space activation.
    if (document.querySelector('#title:not([hidden]):not(.gone)') &&
        (e.code === 'Tab' || (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')))) return;
    const action = KEYS[e.code];
    if (action || e.code === 'Tab') e.preventDefault();
    if (!e.repeat) {
      emit(e.code);
      if (action) taps.add(action);
    }
    if (action) held.add(action);
    idle = 0;
  });
  addEventListener('keyup', (e) => {
    const action = KEYS[e.code];
    if (!action) return;
    // Another key may still hold the same action.
    held.delete(action);
  });
  addEventListener('blur', resetAll);
  addEventListener('pagehide', resetAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetAll();
  });
  addEventListener('mousemove', (e) => {
    if (isSyntheticMouse(e)) return;
    if (document.pointerLockElement !== canvas) return;
    mouse.dx += e.movementX;
    mouse.dy += e.movementY;
    idle = 0;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (isSyntheticMouse(e)) return;
    mouse.buttons.add(e.button);
    idle = 0;
  });
  addEventListener('mouseup', (e) => {
    if (isSyntheticMouse(e)) return;
    mouse.buttons.delete(e.button);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const down = (a) => held.has(a) || scripted.has(a) || touchHeld.has(a);
  const tapped = (a) => taps.has(a) || touchTaps.has(a);

  // ---- the hunt's verbs: asleep until the mode calls enableHunt(), with hands of their own
  let hunting = null;
  function enableHunt() {
    if (hunting) return;
    const h = hunting = { keys: new Set(), taps: new Set(), buttons: new Set(), clicks: new Set(), wheeled: false, wheelAt: -Infinity, time: 0, foot: false, padWas: [], right: { down: false, onFoot: false, held: 0, at: -Infinity, stamp: -Infinity, doubled: false } };
    const bare = (e) => !(e.metaKey || e.ctrlKey || e.altKey);
    addEventListener('keydown', (e) => {
      if (!bare(e)) return;
      h.keys.add(e.code);
      if (!e.repeat) h.taps.add(e.code);
    });
    addEventListener('keyup', (e) => h.keys.delete(e.code));
    // Losing the window or the pointer drops everything half done, so no press waits to pair with a later one.
    const drop = () => {
      for (const set of [h.keys, h.taps, h.buttons, h.clicks]) set.clear();
      h.wheeled = false;
      Object.assign(h.right, { down: false, held: 0, at: -Infinity, doubled: false });
    };
    addEventListener('blur', drop);
    addEventListener('pagehide', drop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas) drop(); });
    addEventListener('mousedown', (e) => {
      if (isSyntheticMouse(e)) return;
      h.buttons.add(e.button);
      h.clicks.add(e.button);
      const r = h.right;
      if (e.button === RIGHT) {
        // Count each press: two can land before one tick. Only a press that began on foot counts.
        // The second press must be close in the game's time, and not a pause later by the wall clock.
        r.doubled ||= h.foot && r.onFoot && h.time - r.at <= HUNT.shed.double && e.timeStamp - r.stamp <= 1000;
        r.at = r.doubled ? -Infinity : h.time;
        r.stamp = e.timeStamp;
        Object.assign(r, { down: true, onFoot: h.foot, held: 0 });
      }
    });
    addEventListener('mouseup', (e) => {
      if (isSyntheticMouse(e)) return;
      h.buttons.delete(e.button);
      if (e.button === RIGHT) { h.right.down = false; h.right.held = 0; }
    });
    // The middle button would scroll, and the side button would take the page back.
    for (const type of ['mousedown', 'mouseup', 'auxclick']) addEventListener(type, (e) => { if (e.button === 1 || e.button === 3) e.preventDefault(); });
    // One turn through the skins for one gesture: a trackpad sends a stream of these, and so does a spun wheel.
    addEventListener('wheel', () => {
      if (h.time - h.wheelAt > 0.25) h.wheeled = true;
      h.wheelAt = h.time;
    }, { passive: true });
  }

  // The six verbs for this tick. A held one is true while held; the rest for the one tick they were pressed.
  function huntVerbs(dt, foot, pad) {
    const h = hunting, r = h.right;
    h.time += dt;
    h.foot = foot;
    if (r.down && r.onFoot && foot) r.held += dt;
    const pressed = (i) => !!pad?.buttons[i]?.pressed;
    const fresh = (i) => pressed(i) && !h.padWas[i];
    const verbs = {};
    for (const [verb, v] of Object.entries(HUNT)) {
      const buttons = foot ? [...(v.button || []), ...(v.foot || [])] : v.button || [];
      verbs[verb] = !!(v.held
        ? down(verb) || v.key.some((k) => h.keys.has(k)) || v.pad.some(pressed) || buttons.some((b) => h.buttons.has(b)) || (foot && v.hold && r.down && r.held >= v.hold)
        : tapped(verb) || v.key.some((k) => h.taps.has(k)) || v.pad.some(fresh) || buttons.some((b) => h.clicks.has(b)) || (v.wheel && h.wheeled) || (foot && v.double && r.doubled));
    }
    h.padWas = pad ? pad.buttons.map((b) => b.pressed) : [];
    h.taps.clear();
    h.clicks.clear();
    h.wheeled = false;
    r.doubled = false;
    return verbs;
  }

  return {
    onKey: (fn) => listeners.push(fn),
    enableHunt,
    get idle() { return idle; },
    get invert() { return invert; },
    wake() { idle = 0; },
    toggleInvert() { invert = !invert; return invert; },
    set sensitivity(v) { sensitivity = v; },
    setTouchStick(x, y) {
      touchStick.x = clamp(Number.isFinite(x) ? x : 0, -1, 1);
      touchStick.y = clamp(Number.isFinite(y) ? y : 0, -1, 1);
      touchStick.active = Math.abs(touchStick.x) > 0 || Math.abs(touchStick.y) > 0;
      if (touchStick.active) idle = 0;
    },
    setTouchAction(name, active) {
      if (active) {
        if (!touchHeld.has(name)) touchTaps.add(name);
        touchHeld.add(name);
        idle = 0;
      } else {
        touchHeld.delete(name);
      }
    },
    pulseTouchAction(name) {
      touchTaps.add(name);
      idle = 0;
    },
    addTouchLook(dx, dy) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      touchLook.dx += dx;
      touchLook.dy += dy;
      idle = 0;
    },
    releaseAllTouch,
    reset: resetAll,
    getTouchState() {
      return {
        stick: { x: touchStick.x, y: touchStick.y, active: touchStick.active },
        held: [...touchHeld],
        taps: [...touchTaps],
      };
    },
    takeLook() {
      const out = [mouse.dx + touchLook.dx, mouse.dy + touchLook.dy];
      mouse.dx = 0;
      mouse.dy = 0;
      touchLook.dx = 0;
      touchLook.dy = 0;
      return out;
    },
    // Sampled once per simulation tick.
    sample(dt, { freeLook = false } = {}) {
      idle += dt;
      if (!freeLook) {
        stick.x = clamp(stick.x + mouse.dx * 0.0032 * sensitivity, -1, 1);
        stick.y = clamp(stick.y - mouse.dy * 0.0032 * sensitivity * (invert ? -1 : 1), -1, 1);
        mouse.dx = 0;
        mouse.dy = 0;
        touchLook.dx = 0;
        touchLook.dy = 0;
      }
      const ease = Math.exp(-dt * 1.35);
      stick.x *= ease;
      stick.y *= ease;
      let x = stick.x + (down('right') ? 1 : 0) - (down('left') ? 1 : 0) + touchStick.x;
      let y = stick.y + (down('up') ? 1 : 0) - (down('down') ? 1 : 0) + touchStick.y * (!freeLook && invert ? -1 : 1);
      let analogSteer = touchStick.active;
      let flap = down('flap') || mouse.buttons.has(0);
      let dive = down('dive') || mouse.buttons.has(2);
      let hurry = down('hurry');
      let rollLeft = tapped('rollLeft'), rollRight = tapped('rollRight');
      // On foot.
      let transform = tapped('transform');
      let jump = tapped('flap') || tapped('jump');
      let run = down('dive') || down('run');
      let crouch = down('crouch');
      let sing = down('sing');
      let lookX = 0, lookY = 0;
      const pad = navigator.getGamepads?.().find((p) => p && p.connected);
      if (pad) {
        const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
        const ax = dead(pad.axes[0] || 0), ay = dead(pad.axes[1] || 0);
        if (ax || ay) analogSteer = true;
        x += ax;
        y += ay * (invert ? 1 : -1);
        flap ||= !!(pad.buttons[0]?.pressed || pad.buttons[7]?.value > 0.3);
        dive ||= !!(pad.buttons[6]?.value > 0.3);
        rollLeft ||= !!pad.buttons[4]?.pressed;
        rollRight ||= !!pad.buttons[5]?.pressed;
        hurry ||= !!pad.buttons[3]?.pressed;
        const pressed = (i) => !!pad.buttons[i]?.pressed;
        const fresh = (i) => pressed(i) && !padWas.has(i);
        transform ||= fresh(1);
        jump ||= fresh(0);
        rollRight ||= fresh(2);
        run ||= pressed(10) || pad.buttons[7]?.value > 0.3;
        crouch ||= pressed(11);
        sing ||= pressed(8);
        lookX = dead(pad.axes[2] || 0);
        lookY = dead(pad.axes[3] || 0);
        padWas.clear();
        pad.buttons.forEach((b, i) => { if (b.pressed) padWas.add(i); });
        if (ax || ay || flap || dive || lookX || lookY || transform) idle = 0;
      }
      let hunt = null;
      if (hunting) {
        hunt = huntVerbs(dt, freeLook, pad);
        // The mouth is the left button on foot and the pad's X: neither also beats a wing or reads.
        if (freeLook && hunting.buttons.has(0)) flap = false;
        if (pad?.buttons[2]?.pressed && !pad.buttons[5]?.pressed) rollRight = false;
        if (Object.values(hunt).some(Boolean)) idle = 0;
      }
      if (held.size || mouse.buttons.size || scripted.size || touchHeld.size || touchStick.active) idle = 0;
      for (const [a, n] of scripted) {
        if (n <= 1) scripted.delete(a);
        else scripted.set(a, n - 1);
      }
      taps.clear();
      touchTaps.clear();
      const cmd = { x: clamp(x, -1, 1), y: clamp(y, -1, 1), analogSteer, flap, dive, hurry, rollLeft, rollRight, transform, jump, run, crouch, sing, lookX, lookY };
      return hunt ? { ...cmd, hunt } : cmd;
    },
    script: {
      hold: (a, ticks = Infinity) => {
        scripted.set(a, ticks);
        taps.add(a);
      },
      release: (a) => scripted.delete(a),
      tap: (a, ticks = 2) => {
        scripted.set(a, ticks);
        taps.add(a);
      },
      releaseAll: () => {
        scripted.clear();
        held.clear();
        stick.x = stick.y = 0;
        releaseAllTouch();
      },
    },
  };
}
