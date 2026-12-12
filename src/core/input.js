// Keyboard, pointer, gamepad, touch and scripts all become the same few intentions.
import { clamp } from './math.js';

const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'flap', ShiftLeft: 'dive', ShiftRight: 'dive',
  KeyQ: 'rollLeft', KeyE: 'rollRight', KeyT: 'hurry',
  KeyF: 'transform', KeyC: 'crouch', KeyR: 'sing',
};
const JOURNEY = { Digit1: 'wing', Digit2: 'gallop', Digit3: 'walk', KeyX: 'dodge', KeyG: 'spell', KeyZ: 'wind' };

// The hunt's verbs (docs/wear-what-you-eat.md section 3), and who does each: one table for keys, mouse
// and pad. Nothing below reads it until the mode turns the verbs on, so today's game is today's code.
//   key, pad       what presses it (pad: button indexes)    held: true while held; otherwise true for the tick it was pressed
//   button, foot   mouse buttons, anywhere / on foot only   wheel: any turn of it
//   hold, double   the right button on foot: held this many seconds / pressed twice within them
const RIGHT = 2;
const HUNT = {
  bite:  { key: ['KeyG'], pad: [2], button: [1], foot: [0] },
  mouth: { key: ['KeyG'], pad: [2], button: [1], foot: [0], held: true },
  cast:  { key: ['KeyR'], pad: [3] },
  ward:  { key: ['KeyC'], pad: [11] },
  wear:  { key: ['KeyZ'], pad: [15], wheel: true },
  plain: { key: ['KeyX'], pad: [14], foot: [3] },
  back:  { key: ['KeyY'], pad: [13], held: true, hold: 0.15 },
  shed:  { key: ['KeyF'], pad: [1], double: 0.35 },
};

export function createInput(canvas) {
  const held = new Set();
  const scripted = new Map();   // action -> ticks left
  const taps = new Set();
  const padWas = new Set();
  const stick = { x: 0, y: 0 };
  const thumb = { x: 0, y: 0 };   // the stick drawn under a thumb (src/ui/touch.js)
  const mouse = { buttons: new Set(), dx: 0, dy: 0, glanceX: 0, glanceY: 0 };
  // Fingers are the hand in use where they are all there is, until a key or a mouse says otherwise.
  let touch = !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches;
  let fingerAt = -Infinity;       // when a finger last came down or lifted
  const hands = [];               // told when the hand in use changes
  const listeners = [];
  let idle = 0;
  let invert = false;
  let sensitivity = 1;
  let inWater = false, padActive = false;
  let titleStick = 0, acceptHeld = false;
  // Set by a mode that aims with the mouse on the wing (Unbound, src/unbound/controls): the mouse is
  // then left for whoever asks with takeLook(), and is no stick. Never set, nothing here changes.
  let mouseAim = false;
  let keeper = false;
  const actionOf = code => KEYS[code] || (keeper && JOURNEY[code]);

  const emit = (key) => listeners.forEach((fn) => fn(key));
  // Keys down now, and those that were down when the input was cleared. A spent key does
  // nothing until it is let go, so the Space that begins the flight is not also a wingbeat.
  const pressed = new Set(), spent = new Set();
  const setTouch = (on) => {
    if (on === touch) return;
    touch = on;
    hands.forEach((fn) => fn(on));
  };
  // A finger's touch comes round again as a mouse's, a moment after it lifts. That echo is not a mouse.
  for (const type of ['pointerdown', 'pointerup']) {
    addEventListener(type, (e) => {
      if (e.pointerType !== 'touch') return;
      fingerAt = e.timeStamp;
      idle = 0;
      setTouch(true);
    }, true);
  }
  const echo = (e) => e.timeStamp - fingerAt < 800;

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    padActive = false;
    // Title choices retain native Tab, Enter and Space activation.
    if (document.querySelector('#title:not([hidden]):not(.gone)') &&
        (e.code === 'Tab' || (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')))) return;
    const action = actionOf(e.code);
    if (action || e.code === 'Tab') e.preventDefault();
    pressed.add(e.code);
    idle = 0;
    setTouch(false);
    if (!e.repeat) emit(e.code);
    if (spent.has(e.code)) return;
    if (action && !e.repeat) taps.add(action);
    if (action) held.add(action);
  });
  addEventListener('keyup', (e) => {
    pressed.delete(e.code);
    spent.delete(e.code);
    const action = actionOf(e.code);
    if (!action) return;
    // Another key may still hold the same action.
    held.delete(action);
  });
  const letGo = () => {
    pressed.clear();
    spent.clear();
    held.clear();
    taps.clear();
    mouse.buttons.clear();
    thumb.x = thumb.y = 0;
  };
  addEventListener('blur', letGo);
  // A phone that is locked or turned to another page sends no blur and lifts no finger.
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
  addEventListener('mousemove', (e) => {
    const locked = document.pointerLockElement === canvas;
    if (inWater && held.has('crouch') && (locked || e.target === canvas)) {
      mouse.glanceX += e.movementX;
      mouse.glanceY += e.movementY;
    } else if (locked) {
      mouse.dx += e.movementX;
      mouse.dy += e.movementY;
    } else return;
    padActive = false;
    idle = 0;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (echo(e)) return;
    padActive = false;
    mouse.buttons.add(e.button);
    if (e.button === 0) taps.add('wingClick');
    if (keeper && e.button === 2) taps.add('dodge');
    idle = 0;
    setTouch(false);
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
      if (echo(e)) return;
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

  function padMenu(fresh, ax, ay) {
    const axis = Math.abs(ay) > Math.abs(ax) ? ay : ax;
    const direction = Math.abs(axis) > .55 ? Math.sign(axis) : 0;
    const step = direction === titleStick ? 0 : direction;
    titleStick = direction;
    if (fresh(0) || fresh(9)) return 'accept';
    if (fresh(12) || fresh(14) || step < 0) return 'previous';
    if (fresh(13) || fresh(15) || step > 0) return 'next';
    return null;
  }

  function padPage(fresh, book) {
    if (fresh(9)) return 'KeyH';
    if (fresh(8)) return 'KeyJ';
    if (!book) return null;
    if (fresh(1)) return 'Escape';
    if (fresh(14)) return 'ArrowLeft';
    if (fresh(15)) return 'ArrowRight';
    return null;
  }

  // A held bumper rolls continuously in free flight. In the story a roll
  // must be a fresh press, like a dodge. X is the Keeper's strike and call.
  function padActions(cmd, pressed, fresh, journey) {
    if (journey) {
      cmd.rollLeft ||= fresh(4);
      cmd.rollRight ||= fresh(5);
      cmd.spell ||= fresh(3);
      cmd.wind ||= fresh(15);
      cmd.walk ||= fresh(13);
      cmd.sing ||= pressed(2);
    } else {
      cmd.rollLeft ||= pressed(4);
      cmd.rollRight ||= pressed(5) || fresh(2);
      cmd.hurry ||= pressed(3);
      cmd.sing ||= pressed(8);
    }
  }

  function readPad(cmd, pad, title, journey, book, swimming) {
    if (!pad) {
      padActive = acceptHeld = false;
      titleStick = 0;
      padWas.clear();
      return;
    }
    const dead = v => Math.abs(v) < .14 ? 0 : v;
    const ax = dead(pad.axes[0] || 0), ay = dead(pad.axes[1] || 0);
    cmd.x += ax;
    cmd.y += ay * (invert ? 1 : -1);
    const pressed = i => !!pad.buttons[i]?.pressed;
    const fresh = i => pressed(i) && !padWas.has(i);
    if (title) cmd.titleAction = padMenu(fresh, ax, ay);
    else {
      titleStick = 0;
      if (journey) cmd.pageAction = padPage(fresh, book);
    }
    acceptHeld = pressed(0) && (acceptHeld || title);
    // RT beats wings and spurs a mount. A swimmer can thrust independently.
    const trigger = pad.buttons[7]?.value > .3;
    cmd.flap ||= (!acceptHeld && pressed(0)) || (!swimming && trigger);
    cmd.dive ||= pad.buttons[6]?.value > .3;
    cmd.transform ||= fresh(1);
    cmd.jump ||= !acceptHeld && fresh(0);
    cmd.run ||= pressed(10) || trigger;
    cmd.crouch ||= pressed(11);
    padActions(cmd, pressed, fresh, journey);
    cmd.lookX = dead(pad.axes[2] || 0);
    cmd.lookY = dead(pad.axes[3] || 0);
    padWas.clear();
    pad.buttons.forEach((b, i) => { if (b.pressed) padWas.add(i); });
    if (ax || ay || cmd.lookX || cmd.lookY || padWas.size) {
      idle = 0;
      padActive = true;
      setTouch(false);
    }
  }

  function readHands(freeLook, journey) {
    const onFoot = journey && freeLook;
    const cmd = {
      x: stick.x + thumb.x + (down('right') ? 1 : 0) - (down('left') ? 1 : 0),
      y: stick.y + thumb.y * (invert && !freeLook ? -1 : 1) + (down('up') ? 1 : 0) - (down('down') ? 1 : 0),
      flap: taps.has('flap') || down('flap') || (!onFoot && mouse.buttons.has(0)) || (!freeLook && taps.has('wingClick')),
      dive: down('dive') || (!onFoot && mouse.buttons.has(2)),
      hurry: down('hurry'), rollLeft: taps.has('rollLeft'), rollRight: taps.has('rollRight'),
      transform: taps.has('transform'), jump: taps.has('flap'), run: down('dive'), crouch: down('crouch'),
      // A brief tap can land wholly between two ticks, especially on glass.
      sing: down('sing') || taps.has('sing') || (onFoot && (mouse.buttons.has(0) || taps.has('wingClick'))),
      lookX: 0, lookY: 0, titleAction: null,
    };
    if (journey) Object.assign(cmd, {
      pageAction: null, spell: taps.has('spell'), walk: taps.has('walk'), wind: taps.has('wind'),
      dodge: taps.has('dodge'), wing: taps.has('wing'), gallop: taps.has('gallop'),
    });
    return cmd;
  }

  return {
    onKey: (fn) => listeners.push(fn),
    // A key pressed by something that is not a key: a word tapped in a menu.
    key: (code) => { idle = 0; emit(code); },
    enableHunt,
    journey(on) { keeper = on; },
    clear() {
      for (const code of pressed) spent.add(code);
      scripted.clear();
      held.clear();
      taps.clear();
      mouse.buttons.clear();
      stick.x = stick.y = mouse.dx = mouse.dy = 0;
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
    // The two motors feel different. A glance off a shield uses the
    // quicker, light motor. Wounds and finishing blows hit the heavy one.
    async rumble(duration, strongMagnitude, weakMagnitude) {
      if (document.hidden) return;
      try {
        if (padActive) {
          const pad = navigator.getGamepads?.().find(p => p?.connected);
          await pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration, strongMagnitude, weakMagnitude });
        } else if (touch && navigator.userActivation?.hasBeenActive) {
          navigator.vibrate?.(Math.round(duration * .36));
        }
      } catch {
        // The pad may have disconnected, or the browser disabled feedback.
      }
    },
    wake() { idle = 0; },
    // The hands that are not keys speak through these four (src/ui/touch.js): a thing held down
    // and let go, the stick under a thumb, and a finger dragged to look, in the mouse's own units.
    get touch() { return touch; },
    // For judges: where the thumb's stick stands, and whether a thing is held down.
    get thumb() { return [thumb.x, thumb.y]; },
    holding: (action) => held.has(action),
    onHands: (fn) => hands.push(fn),
    press(action) {
      held.add(action);
      taps.add(action);
      idle = 0;
    },
    release(action) { held.delete(action); },
    steer(x, y) {
      thumb.x = x;
      thumb.y = y;
      if (x || y) idle = 0;
    },
    look(dx, dy) {
      mouse.dx += dx;
      mouse.dy += dy;
      idle = 0;
    },
    letGo,
    toggleInvert() { invert = !invert; return invert; },
    set sensitivity(v) { sensitivity = v; },
    get sensitivity() { return sensitivity; },
    get inverted() { return invert; },
    /** The mouse aims and does not steer a stick (see mouseAim, above). @param {boolean} on */
    set mouseAim(on) { mouseAim = !!on; },
    get mouseAim() { return mouseAim; },
    takeLook() {
      const out = [mouse.dx, mouse.dy];
      mouse.dx = 0;
      mouse.dy = 0;
      return out;
    },
    // Sampled once per simulation tick.
    sample(dt, { freeLook = false, swimming = false, title = false, journey = false, book = false } = {}) {
      idle += dt;
      inWater = swimming;
      const pad = navigator.getGamepads?.().find((p) => p && p.connected);
      const glance = swimming && (down('crouch') || !!pad?.buttons[11]?.pressed);
      if (glance) {
        stick.x = stick.y = 0;
      } else if (!freeLook && !(mouseAim && !swimming)) {
        stick.x = clamp(stick.x + mouse.dx * 0.0032 * sensitivity, -1, 1);
        stick.y = clamp(stick.y - mouse.dy * 0.0032 * sensitivity * (invert ? -1 : 1), -1, 1);
        mouse.dx = 0;
        mouse.dy = 0;
      }
      const ease = Math.exp(-dt * 1.35);
      stick.x *= ease;
      stick.y *= ease;
      const cmd = readHands(freeLook, journey);
      readPad(cmd, pad, title, journey, book, swimming);
      cmd.x = clamp(cmd.x, -1, 1);
      cmd.y = clamp(cmd.y, -1, 1);
      let hunt = null;
      if (hunting) {
        hunt = huntVerbs(dt, freeLook, pad);
        // The mouth is the left button on foot and the pad's X: neither also beats a wing or reads.
        if (freeLook && hunting.buttons.has(0)) cmd.flap = false;
        if (pad?.buttons[2]?.pressed && !pad.buttons[5]?.pressed) cmd.rollRight = false;
        if (Object.values(hunt).some(Boolean)) idle = 0;
      }
      if (held.size || mouse.buttons.size || scripted.size) idle = 0;
      for (const [a, n] of scripted) {
        if (n <= 1) scripted.delete(a);
        else scripted.set(a, n - 1);
      }
      taps.clear();
      if (glance) {
        cmd.glance = [
          (mouse.dx + mouse.glanceX) * .0024 * sensitivity + clamp(cmd.x + cmd.lookX, -1, 1) * dt * 2.35,
          -(mouse.dy + mouse.glanceY) * .002 * sensitivity * (invert ? -1 : 1) + clamp(cmd.y - cmd.lookY, -1, 1) * dt * 1.65,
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
        stick.x = stick.y = 0;
        thumb.x = thumb.y = 0;
      },
    },
  };
}
