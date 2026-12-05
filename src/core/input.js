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
  const actionCodes = new Map(); // action -> Set of currently held key codes (fixes W+ArrowUp release)
  const scripted = new Map();    // action -> ticks left
  const taps = new Set();
  const padWas = new Set();
  const stick = { x: 0, y: 0 };
  const mouse = { buttons: new Set(), dx: 0, dy: 0, glanceX: 0, glanceY: 0, freeX: 0, freeY: 0 };
  const listeners = [];
  const settings = {
    directSteer: false,
    reticle: false,
    sensitivity: 1,
    invert: false,
    reducedMotion: false,
  };
  let idle = 0;
  let inWater = false, inFlight = false, padActive = false;
  let altHeld = false, walkToggle = false;
  let titleStick = 0, acceptHeld = false;

  const emit = (key) => listeners.forEach((fn) => fn(key));
  // Keys down now, and those that were down when the input was cleared. A spent key does
  // nothing until it is let go, so the Space that begins the flight is not also a wingbeat.
  const pressed = new Set(), spent = new Set();

  function holdCode(code, action) {
    let set = actionCodes.get(action);
    if (!set) actionCodes.set(action, (set = new Set()));
    set.add(code);
    held.add(action);
  }
  function releaseCode(code, action) {
    const set = actionCodes.get(action);
    if (set) {
      set.delete(code);
      if (set.size > 0) return;
      actionCodes.delete(action);
    }
    held.delete(action);
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey) return;
    padActive = false;
    const onTitle = !!document.querySelector('#title:not([hidden]):not(.gone)');
    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      altHeld = true;
      idle = 0;
      if (!onTitle) e.preventDefault();
      return;
    }
    const action = KEYS[e.code];
    if (e.altKey && !action) return;
    // Title choices retain native Tab, Enter and Space activation.
    if (onTitle && (e.code === 'Tab' || (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')))) return;
    if (action || e.code === 'Tab') e.preventDefault();
    pressed.add(e.code);
    idle = 0;
    if (!e.repeat) emit(e.code);
    if (spent.has(e.code)) return;
    if (!e.repeat && !onTitle && !hunting) {
      if (e.code === 'KeyZ') walkToggle = !walkToggle;
      else if (e.code === 'KeyX') taps.add('kick');
    }
    if (action && !e.repeat) taps.add(action);
    if (action) holdCode(e.code, action);
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'AltLeft' || e.code === 'AltRight') {
      altHeld = false;
      return;
    }
    pressed.delete(e.code);
    spent.delete(e.code);
    const action = KEYS[e.code];
    if (!action) return;
    // Keep the action held while another key bound to it is still down.
    releaseCode(e.code, action);
  });
  addEventListener('blur', () => {
    pressed.clear();
    spent.clear();
    held.clear();
    actionCodes.clear();
    taps.clear();
    mouse.buttons.clear();
    mouse.freeX = mouse.freeY = 0;
    altHeld = false;
  });
  addEventListener('mousemove', (e) => {
    if (!e.altKey) altHeld = false;
    const locked = document.pointerLockElement === canvas;
    if (inWater && held.has('crouch') && (locked || e.target === canvas)) {
      mouse.glanceX += e.movementX;
      mouse.glanceY += e.movementY;
    } else if (inFlight && (altHeld || (!hunting && mouse.buttons.has(1))) && (locked || e.target === canvas)) {
      mouse.freeX += e.movementX;
      mouse.freeY += e.movementY;
    } else if (locked) {
      mouse.dx += e.movementX;
      mouse.dy += e.movementY;
    } else return;
    padActive = false;
    idle = 0;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
    padActive = false;
    mouse.buttons.add(e.button);
    if (e.button === 0) taps.add('wingClick');
    idle = 0;
  });
  addEventListener('mouseup', (e) => mouse.buttons.delete(e.button));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const down = (a) => held.has(a) || scripted.has(a);

  // ---- the hunt's verbs: asleep until the mode calls enableHunt(), with hands of their own
  let hunting = null;
  function enableHunt() {
    if (hunting) return;
    const h = hunting = { keys: new Set(), taps: new Set(), buttons: new Set(), clicks: new Set(), wheeled: false, wheelAt: -Infinity, time: 0, foot: false, padWas: [], right: { down: false, onFoot: false, held: 0, at: -Infinity, stamp: -Infinity, doubled: false } };
    const bare = (e) => !(e.metaKey || e.ctrlKey || e.altKey);
    addEventListener('keydown', (e) => {
      if (!bare(e) || spent.has(e.code)) return;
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
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas) drop(); });
    addEventListener('mousedown', (e) => {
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
        : taps.has(verb) || v.key.some((k) => h.taps.has(k)) || v.pad.some(fresh) || buttons.some((b) => h.clicks.has(b)) || (v.wheel && h.wheeled) || (foot && v.double && r.doubled));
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
    clear() {
      for (const code of pressed) spent.add(code);
      scripted.clear();
      held.clear();
      actionCodes.clear();
      taps.clear();
      mouse.buttons.clear();
      stick.x = stick.y = mouse.dx = mouse.dy = mouse.freeX = mouse.freeY = 0;
      altHeld = false;
      const pad = navigator.getGamepads?.().find((p) => p?.connected);
      padWas.clear();
      pad?.buttons.forEach((b, i) => { if (b.pressed) padWas.add(i); });
      if (hunting) {
        for (const set of [hunting.keys, hunting.taps, hunting.buttons, hunting.clicks]) set.clear();
        hunting.wheeled = false;
        hunting.padWas = pad?.buttons.map((b) => b.pressed) || [];
        Object.assign(hunting.right, { down: false, held: 0, at: -Infinity, doubled: false });
      }
    },
    get idle() { return idle; },
    get usingPad() { return padActive; },
    get stick() { return [stick.x, stick.y]; },
    get settings() { return settings; },
    applySettings(patch = {}) {
      if (patch.directSteer !== undefined) settings.directSteer = !!patch.directSteer;
      if (patch.reticle !== undefined) settings.reticle = !!patch.reticle;
      if (patch.sensitivity !== undefined) settings.sensitivity = clamp(Number(patch.sensitivity) || 1, 0.2, 3);
      if (patch.invert !== undefined) settings.invert = !!patch.invert;
      if (patch.reducedMotion !== undefined) settings.reducedMotion = !!patch.reducedMotion;
      return settings;
    },
    wake() { idle = 0; },
    toggleInvert() { settings.invert = !settings.invert; return settings.invert; },
    get sensitivity() { return settings.sensitivity; },
    set sensitivity(v) { settings.sensitivity = clamp(Number(v) || 1, 0.2, 3); },
    takeLook() {
      const sens = clamp(Number(settings.sensitivity) || 1, 0.2, 3);
      const out = [mouse.dx * sens, mouse.dy * sens * (settings.invert ? -1 : 1)];
      mouse.dx = 0;
      mouse.dy = 0;
      return out;
    },
    // Sampled once per simulation tick.
    sample(dt, { freeLook = false, swimming = false, title = false } = {}) {
      idle += dt;
      inWater = swimming;
      inFlight = !freeLook && !swimming && !title;
      const sens = clamp(Number(settings.sensitivity) || 1, 0.2, 3);
      const inv = !!settings.invert;
      const pad = navigator.getGamepads?.().find((p) => p && p.connected);
      const glance = swimming && (down('crouch') || !!pad?.buttons[11]?.pressed);
      const flightFreeLook = inFlight && (altHeld || (!hunting && mouse.buttons.has(1)));
      if (glance) {
        stick.x = stick.y = 0;
      } else if (!freeLook) {
        if (flightFreeLook) {
          mouse.dx = 0;
          mouse.dy = 0;
          const ease = Math.exp(-dt * 1.35);
          stick.x *= ease;
          stick.y *= ease;
        } else if (settings.directSteer) {
          const fastEase = Math.exp(-dt * 14);
          stick.x = clamp(stick.x * fastEase + mouse.dx * 0.011 * sens, -1, 1);
          stick.y = clamp(stick.y * fastEase - mouse.dy * 0.011 * sens * (inv ? -1 : 1), -1, 1);
          mouse.dx = 0;
          mouse.dy = 0;
        } else {
          stick.x = clamp(stick.x + mouse.dx * 0.0032 * sens, -1, 1);
          stick.y = clamp(stick.y - mouse.dy * 0.0032 * sens * (inv ? -1 : 1), -1, 1);
          mouse.dx = 0;
          mouse.dy = 0;
          const ease = Math.exp(-dt * 1.35);
          stick.x *= ease;
          stick.y *= ease;
        }
      } else {
        const ease = Math.exp(-dt * 1.35);
        stick.x *= ease;
        stick.y *= ease;
      }
      let x = stick.x + (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
      const keyY = (down('up') ? 1 : 0) - (down('down') ? 1 : 0);
      // Invert Pitch flips W/S pitch in flight and swimming, while W always rides forward on horseback.
      let y = stick.y + (freeLook ? keyY : keyY * (inv ? -1 : 1));
      let flap = taps.has('flap') || down('flap') || mouse.buttons.has(0) || (!freeLook && taps.has('wingClick'));
      let dive = down('dive') || mouse.buttons.has(2);
      let hurry = down('hurry');
      let rollLeft = taps.has('rollLeft'), rollRight = taps.has('rollRight');
      // On foot.
      let transform = taps.has('transform');
      let jump = taps.has('flap');
      let run = down('dive');
      let crouch = down('crouch');
      let sing = down('sing');
      let kick = taps.has('kick');
      let lookX = 0, lookY = 0, titleAction = null, padRollRight = false;
      if (pad) {
        const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
        const ax = dead(pad.axes[0] || 0), ay = dead(pad.axes[1] || 0);
        x += ax;
        y += ay * (freeLook ? -1 : inv ? 1 : -1);
        const pressed = (i) => !!pad.buttons[i]?.pressed;
        const fresh = (i) => pressed(i) && !padWas.has(i);
        const axis = Math.abs(ay) > Math.abs(ax) ? ay : ax;
        const direction = title && Math.abs(axis) > .55 ? Math.sign(axis) : 0;
        if (title) {
          if (fresh(0) || fresh(9)) titleAction = 'accept';
          else if (fresh(12) || fresh(14) || (direction < 0 && direction !== titleStick)) titleAction = 'previous';
          else if (fresh(13) || fresh(15) || (direction > 0 && direction !== titleStick)) titleAction = 'next';
        }
        titleStick = direction;
        acceptHeld = pressed(0) && (acceptHeld || title);
        // RT flaps in flight and spurs a mount. Underwater it is independent
        // thrust, so a swimmer can sprint down a slope or hold a level course.
        flap ||= (!acceptHeld && pressed(0)) || (!swimming && pad.buttons[7]?.value > 0.3);
        dive ||= !!(pad.buttons[6]?.value > 0.3);
        // Edge-trigger LB/RB so holding a bumper never spams rolls or reads.
        rollLeft ||= fresh(4);
        padRollRight = fresh(5);
        rollRight ||= padRollRight;
        hurry ||= !!pad.buttons[3]?.pressed;
        transform ||= fresh(1);
        jump ||= !acceptHeld && fresh(0);
        rollRight ||= fresh(2);
        run ||= pressed(10) || pad.buttons[7]?.value > 0.3;
        crouch ||= pressed(11);
        sing ||= pressed(8);
        lookX = dead(pad.axes[2] || 0);
        lookY = dead(pad.axes[3] || 0) * (inv ? -1 : 1);
        padWas.clear();
        pad.buttons.forEach((b, i) => { if (b.pressed) padWas.add(i); });
        if (ax || ay || lookX || lookY || padWas.size) {
          idle = 0;
          padActive = true;
        }
      } else {
        padActive = acceptHeld = false;
        titleStick = 0;
        padWas.clear();
      }
      if (run) walkToggle = false;
      const walk = down('walk') || altHeld || (!hunting && walkToggle);
      let hunt = null;
      if (hunting) {
        hunt = huntVerbs(dt, freeLook, pad);
        // The mouth is the left button on foot and the pad's X: neither also beats a wing or reads.
        if (freeLook && hunting.buttons.has(0)) flap = false;
        if (pad?.buttons[2]?.pressed && !padRollRight) rollRight = false;
        if (Object.values(hunt).some(Boolean)) idle = 0;
      }
      if (held.size || mouse.buttons.size || scripted.size) idle = 0;
      for (const [a, n] of scripted) {
        if (n <= 1) scripted.delete(a);
        else scripted.set(a, n - 1);
      }
      taps.clear();
      const flightLook = flightFreeLook ? [
        mouse.freeX * 0.0032 * sens,
        -mouse.freeY * 0.0028 * sens * (inv ? -1 : 1),
      ] : null;
      mouse.freeX = mouse.freeY = 0;
      const cmd = { x: clamp(x, -1, 1), y: clamp(y, -1, 1), flap, dive, hurry, rollLeft, rollRight, transform, jump, run, walk, crouch, sing, kick, lookX, lookY, flightLook, titleAction };
      if (glance) {
        cmd.glance = [
          (mouse.dx + mouse.glanceX) * .0024 * sens + clamp(cmd.x + lookX, -1, 1) * dt * 2.35,
          -(mouse.dy + mouse.glanceY) * .002 * sens * (inv ? -1 : 1) + clamp(cmd.y - lookY, -1, 1) * dt * 1.65,
        ];
        mouse.dx = mouse.dy = 0;
        cmd.x = cmd.y = cmd.lookX = cmd.lookY = 0;
      }
      mouse.glanceX = mouse.glanceY = 0;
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
        actionCodes.clear();
        stick.x = stick.y = 0;
        altHeld = false;
      },
    },
  };
}
