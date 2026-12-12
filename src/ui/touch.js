// Hands on glass (docs/mobile.md). The left thumb lands anywhere on its side and a stick is under it;
// the right thumb has a few named things to hold, and on foot whatever else it does turns the eyes.
// Everything here only says what a key would have said, through src/core/input.js, so the game
// below cannot tell fingers from keys. Nothing is shown until fingers are the hand in use.

const REACH = 58;            // how far the stick travels under a thumb, in CSS pixels
const DEAD = 0.1;            // the middle of it that asks for nothing
const SIDE = 0.45;           // the share of the width that belongs to the steering thumb
const LOOK = 2.4;            // a dragged pixel is worth this many of a mouse's: a third of a degree of turn
const FLICK = { far: 46, within: 240 };   // a roll: this far sideways, in pixels, inside this many ms

// What the right thumb can hold, by the shape you are in. Each: where it sits (a letter the
// stylesheet places), the word on it, what it says to the input (two things where one key did two),
// and how it is held.   hold: down while the finger is; tap: once; toggle: on, and off at the next touch
const SHAPES = ['bird', 'sea', 'swoop', 'human', 'dolphin', 'keeper', 'shifter', 'rider', 'steed', 'knight', 'singer', 'tidal', 'oath'];
const walking = shape => ['human', 'keeper', 'shifter', 'rider', 'steed', 'knight', 'oath'].includes(shape);
const CHANGE = { bird: 'Land', sea: 'Plunge', swoop: 'Rise', human: 'Fly', dolphin: 'Surface' };
const BEAT = { at: 'a', word: 'Beat', act: ['flap'], kind: 'hold' }, DIVE = { at: 'b', word: 'Dive', act: ['dive'], kind: 'hold' };
const CALL = { at: 'e', word: 'Call', act: ['sing'], kind: 'hold' };
const wing = word => [BEAT, DIVE, { at: 'c', word, act: ['transform'], kind: 'tap' }, CALL];
const tap = (at, word, action) => ({ at, word, act: [action], kind: 'tap' });
const WIND = tap('f', 'Dash', 'wind');
const READ = tap('f', 'Read', 'rollRight');
const WARD = tap('d', 'Ward', 'spell');
const feet = [
  { at: 'a', word: 'Strike', act: ['sing'], kind: 'hold' },
  tap('b', 'Dodge', 'dodge'), { at: 'd', word: 'Leap', act: ['flap'], kind: 'hold' },
  { at: 'e', word: 'Run', act: ['dive'], kind: 'hold' },
];
const ride = [
  { at: 'a', word: 'Spur', act: ['dive'], kind: 'hold' },
  { at: 'b', word: 'Leap', act: ['flap'], kind: 'hold' },
  tap('d', 'Flare', 'spell'), CALL,
];
const steed = [...ride, tap('c', 'Fly', 'transform'), tap('g', 'Human', 'walk')];
const SIDESTEP = tap('h', 'Dodge', 'dodge');
const PADS = {
  keeper: feet,
  shifter: [...feet, tap('c', 'Horse', 'transform'), tap('g', 'Flare', 'spell')],
  oath: [tap('a', 'Spare', 'sing'), tap('b', 'Take', 'spell')],
  rider: [...ride, tap('c', 'Human', 'walk'), SIDESTEP],
  steed,
  knight: [...steed, SIDESTEP],
  singer: [...wing('Land'), WARD],
  tidal: [...wing('Plunge'), WARD],
  bird: wing(CHANGE.bird),
  sea: wing(CHANGE.sea),
  swoop: [BEAT, DIVE, { at: 'c', word: CHANGE.swoop, act: ['transform'], kind: 'tap' }],
  dolphin: [
    { at: 'a', word: 'Rise', act: ['flap'], kind: 'hold' },
    { at: 'b', word: 'Sprint', act: ['dive'], kind: 'hold' },
    { at: 'c', word: CHANGE.dolphin, act: ['transform'], kind: 'tap' },
    { at: 'd', word: 'Look', act: ['crouch'], kind: 'hold' },
    { at: 'e', word: 'Sound', act: ['sing'], kind: 'hold' },
  ],
  human: [
    { at: 'a', word: 'Spur', act: ['dive'], kind: 'hold' },
    { at: 'b', word: 'Leap', act: ['flap'], kind: 'hold' },
    { at: 'c', word: CHANGE.human, act: ['transform'], kind: 'tap' },
    { at: 'd', word: 'Creep', act: ['crouch'], kind: 'toggle' },
    CALL,
    { at: 'f', word: 'Read', act: ['rollRight'], kind: 'tap', when: 'read' },
  ],
  // The hunt's verbs (src/core/input.js): the mouth is one thing to press, struck with or held to eat.
  hunt: [
    { at: 'g', word: 'Bite', act: ['bite', 'mouth'], kind: 'hold' },
    { at: 'h', word: 'Skin', act: ['wear'], kind: 'tap', foot: true },
    { at: 'i', word: 'Plain', act: ['plain'], kind: 'tap', foot: true },
    { at: 'j', word: 'Back', act: ['back'], kind: 'hold', foot: true },
  ],
};

// The lines that name a key, said for fingers: the word on the thing to press.
const SAID = [
  [/^F take wing {2}· {2}W run.*$/, 'Stick up to run  ·  Spur to gallop  ·  Fly to take wing'],
  [/\(hold Shift to keep your speed, S to halt\)/, '(hold Dive to keep your speed, stick down halts)'],
  [/^S dive {2}· {2}W rise.*$/, 'Stick down to dive  ·  Sound for echoes  ·  Surface to fly'],
  // The duel's spells (R, C) and the dash on foot (Q/E) have nothing on the glass yet, so a line said
  // for fingers leaves them out and names only what can be done: Bite strikes, a stroke aside rolls.
  [/^(Another wizard is in the sky\.).*$/, '$1 Bite strikes  ·  a quick stroke to the side rolls'],
  [/(^| {2}· {2})(?:R|C|Q\/E) — .*?(?= {2}· {2}|$)/g, ''],
  [/^ {2}· {2}/, ''],
  [/\bHold G\b/g, 'Hold Bite'],
  [/\bG(?= —)/g, 'Bite'],
  [/\bR \(hold\)/g, 'Hold Call'],
  [/\bE(?= —)/g, 'Read'],
  [/\bZ(?= —)/g, 'Skin'],
  [/\bX(?= —)/g, 'Plain'],
];
export function forFingers(text, shape) {
  let out = text;
  for (const [from, to] of SAID) out = out.replace(from, to);
  return out.replace(/\bF(?= —| to )/g, CHANGE[shape] || CHANGE.bird);
}

export function createTouch({ canvas, root, input, onOrbit = () => {}, onFinger = () => {} }) {
  const box = document.createElement('div');
  box.id = 'touch';
  box.innerHTML = '<div class="stick"><i></i></div><div class="pads"></div><button type="button" id="more" aria-label="Menu"><i></i><i></i><i></i></button>';
  root.append(box);
  const stickEl = box.querySelector('.stick'), knob = stickEl.firstElementChild, pads = box.querySelector('.pads');

  const fingers = new Map();        // pointer id -> what that finger on the picture is doing
  const held = new Map();           // pointer id -> the thing it holds down, and where the finger was last
  let steer = null, eyes = null;    // the finger on the stick, and the one turning the eyes
  let playing = false, photo = false;
  let shape = 'bird', hunt = false, read = false, wind = false;
  let laid = -1;                    // what is laid out now, as one number

  const lift = (id) => {
    const h = held.get(id);
    if (!h) return;
    held.delete(id);
    for (const a of h.pad.act) input.release(a);
    h.button.classList.remove('down');
  };
  const liftAll = () => {
    for (const id of [...held.keys()]) lift(id);
    for (const b of pads.querySelectorAll('.on')) {
      b.classList.remove('on');
      for (const a of b.pad.act) input.release(a);
    }
  };

  function place(f) {
    stickEl.style.transform = `translate(${f.ox}px, ${f.oy}px)`;
    knob.style.transform = `translate(${f.x - f.ox}px, ${f.y - f.oy}px)`;
  }

  // The stick follows a thumb that strays past its rim, so the thumb never has to find it again.
  function push(f) {
    let dx = f.x - f.ox, dy = f.y - f.oy;
    const d = Math.hypot(dx, dy);
    if (d > REACH) {
      f.ox += (dx / d) * (d - REACH);
      f.oy += (dy / d) * (d - REACH);
      dx = f.x - f.ox;
      dy = f.y - f.oy;
    }
    const m = Math.min(1, Math.hypot(dx, dy) / REACH);
    // Nothing in the middle, then all the way to full by the rim, a little gentler near the middle.
    const k = m <= DEAD ? 0 : Math.pow((m - DEAD) / (1 - DEAD), 1.2) / m;
    input.steer((dx / REACH) * k, (-dy / REACH) * k);
    place(f);
  }

  function drop(id) {
    const f = fingers.get(id);
    if (!f) return;
    fingers.delete(id);
    if (f === steer) {
      steer = null;
      input.steer(0, 0);
      stickEl.classList.remove('held');
      stickEl.style.transform = knob.style.transform = '';
    }
    if (f === eyes) eyes = null;
  }
  const dropAll = () => {
    for (const id of [...fingers.keys()]) drop(id);
    liftAll();
  };

  // Two fingers on a held picture: how far apart they are, for pinching nearer and further.
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !(playing || photo)) return;
    onFinger(e);
    const f = { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, rolled: false };
    if (photo) {
      if (fingers.size >= 2) return;
    } else if (!steer && e.clientX < innerWidth * SIDE) {
      steer = f;
      stickEl.classList.add('held');
      place(f);
    } else if (!eyes) eyes = f;
    else return;
    fingers.set(e.pointerId, f);
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const was = photo && fingers.size === 2 ? spread() : 0;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (photo) return fingers.size === 2 ? onOrbit(0, 0, was / Math.max(1, spread())) : onOrbit(dx, dy, 1);
    onFinger(e);
    if (f === steer) return push(f);
    // On foot a dragged finger turns the eyes. On the wing a quick stroke to one side is a roll.
    if (walking(shape)) input.look(dx * LOOK, dy * LOOK);
    else if (!f.rolled && e.timeStamp - f.t0 < FLICK.within && Math.abs(f.x - f.x0) > FLICK.far && Math.abs(f.x - f.x0) > 1.6 * Math.abs(f.y - f.y0)) {
      f.rolled = true;
      const roll = f.x > f.x0 ? 'rollRight' : 'rollLeft';
      input.press(roll);
      input.release(roll);
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => drop(e.pointerId));
  // A finger on the picture or on a thing to hold is only ever a finger: it comes round as no
  // mouse, selects nothing, and pulls no page about.
  for (const el of [canvas, box]) {
    for (const type of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  // The things to hold. The thumb that holds one can still turn the eyes by sliding where it is.
  pads.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    e.preventDefault();
    onFinger(e);
    const pad = button.pad;
    if (pad.kind === 'toggle') {
      const on = button.classList.toggle('on');
      for (const a of pad.act) on ? input.press(a) : input.release(a);
    } else {
      button.setPointerCapture?.(e.pointerId);
      for (const a of pad.act) input.press(a);
      if (pad.kind === 'tap') for (const a of pad.act) input.release(a);
      else held.set(e.pointerId, { pad, button, x: e.clientX, y: e.clientY });
      button.classList.toggle('down', pad.kind === 'hold');
    }
    // A tick in the hand, where the phone has one to give and has been touched before.
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8);
  });
  pads.addEventListener('pointermove', (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    if (walking(shape)) input.look((e.clientX - h.x) * LOOK, (e.clientY - h.y) * LOOK);
    h.x = e.clientX;
    h.y = e.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pads.addEventListener(type, (e) => lift(e.pointerId));
  // The three bars open the menu on the way down, as the things beside them act on the way down.
  box.querySelector('#more').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    input.key('Menu');
  });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('blur', dropAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dropAll(); });
  // The page itself is never pinched.
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault());

  // Lays out what there is to hold now. What was already there stays as it is, with the thumb on it.
  function lay() {
    const on = input.touch && playing;
    const next = on ? 1 + SHAPES.indexOf(shape) * 8 + (wind ? 4 : 0) + (hunt ? 2 : 0) + (read ? 1 : 0) : 0;
    if (next === laid) return;
    laid = next;
    box.classList.toggle('idle', !on);
    if (!on) dropAll();
    const set = on ? [...PADS[shape], ...(hunt ? PADS.hunt.filter((p) => !p.foot || shape === 'human') : [])]
      .filter(p => (!p.when || read) && !(hunt && p === CALL && shape !== 'human')) : [];
    if (on && ['shifter', 'steed', 'knight', 'singer', 'tidal'].includes(shape)) {
      if (read && walking(shape)) set.push(READ);
      else if (wind) set.push(WIND);
    }
    for (const b of [...pads.children]) {
      if (set.includes(b.pad)) continue;
      for (const [id, h] of held) if (h.button === b) lift(id);
      if (b.classList.contains('on')) for (const a of b.pad.act) input.release(a);
      b.remove();
    }
    const there = [...pads.children].map((b) => b.pad);
    for (const p of set) {
      if (there.includes(p)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pad ${p.at}`;
      b.textContent = p.word;
      b.pad = p;
      if (p.act[0] === 'spell' || p.act[0] === 'wind') b.dataset.cast = p.act[0];
      pads.append(b);
    }
  }
  const hands = (on) => {
    root.classList.toggle('touch', on);
    lay();
  };
  input.onHands(hands);
  hands(input.touch);

  return {
    // Told each frame what there is to hold: the shape you are in, whether the hunt is on and whether
    // there is something to read; whether you are in the world with nothing open over it; and
    // whether the moment is held for a photograph, when fingers move the eye instead.
    update(as, hunting, reading, inWorld, still = false, windstep = false) {
      if (photo !== still && fingers.size) dropAll();
      playing = inWorld;
      photo = still;
      shape = as;
      hunt = hunting;
      read = reading;
      wind = windstep;
      lay();
    },
    get fingers() { return fingers.size + held.size; },
  };
}
