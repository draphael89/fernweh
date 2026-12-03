// Keyboard, pointer, gamepad and scripts all become the same few intentions.
import { clamp } from './math.js';

const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'flap', ShiftLeft: 'dive', ShiftRight: 'dive',
  KeyQ: 'rollLeft', KeyE: 'rollRight', KeyT: 'hurry',
  KeyF: 'transform', KeyC: 'crouch', KeyR: 'sing',
};

export function createInput(canvas) {
  const held = new Set();
  const scripted = new Map();   // action -> ticks left
  const taps = new Set();
  const padWas = new Set();
  const stick = { x: 0, y: 0 };
  const mouse = { buttons: new Set(), dx: 0, dy: 0 };
  const listeners = [];
  let idle = 0;
  let invert = false;
  let sensitivity = 1;

  const emit = (key) => listeners.forEach((fn) => fn(key));

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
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
  addEventListener('blur', () => {
    held.clear();
    mouse.buttons.clear();
  });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    mouse.dx += e.movementX;
    mouse.dy += e.movementY;
    idle = 0;
  });
  canvas.addEventListener('mousedown', (e) => {
    mouse.buttons.add(e.button);
    idle = 0;
  });
  addEventListener('mouseup', (e) => mouse.buttons.delete(e.button));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const down = (a) => held.has(a) || scripted.has(a);

  return {
    onKey: (fn) => listeners.push(fn),
    get idle() { return idle; },
    wake() { idle = 0; },
    toggleInvert() { invert = !invert; return invert; },
    set sensitivity(v) { sensitivity = v; },
    takeLook() {
      const out = [mouse.dx, mouse.dy];
      mouse.dx = 0;
      mouse.dy = 0;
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
      }
      const ease = Math.exp(-dt * 1.35);
      stick.x *= ease;
      stick.y *= ease;
      let x = stick.x + (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
      let y = stick.y + (down('up') ? 1 : 0) - (down('down') ? 1 : 0) * 1;
      let flap = down('flap') || mouse.buttons.has(0);
      let dive = down('dive') || mouse.buttons.has(2);
      let hurry = down('hurry');
      let rollLeft = taps.has('rollLeft'), rollRight = taps.has('rollRight');
      // On foot.
      let transform = taps.has('transform');
      let jump = taps.has('flap');
      let run = down('dive');
      let crouch = down('crouch');
      let sing = down('sing');
      let lookX = 0, lookY = 0;
      const pad = navigator.getGamepads?.().find((p) => p && p.connected);
      if (pad) {
        const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
        const ax = dead(pad.axes[0] || 0), ay = dead(pad.axes[1] || 0);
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
      if (held.size || mouse.buttons.size || scripted.size) idle = 0;
      for (const [a, n] of scripted) {
        if (n <= 1) scripted.delete(a);
        else scripted.set(a, n - 1);
      }
      taps.clear();
      return { x: clamp(x, -1, 1), y: clamp(y, -1, 1), flap, dive, hurry, rollLeft, rollRight, transform, jump, run, crouch, sing, lookX, lookY };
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
      },
    },
  };
}
