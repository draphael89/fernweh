// Track 3, controls (docs/unbound.md, docs/unbound/controls.md): the three bodies and the hands
// on them.
//
// The bodies themselves are the game's own (src/sim/flight.js, mount.js, wanderer.js), made quick
// by the numbers in ./tune.js, which the player service puts on every command (`cmd.agile`). What
// stands here is what the hands ask of them:
//   1 2 3   change body at once, wherever you are, keeping what the old one was doing
//   X       dodge: the bird rolls aside, the horse springs aside, the wizard rolls. Paid for in wind
//   Z       the bird brakes in the air (held), the horse bolts, the wizard blinks
// and where the eye leans (the aim hook: a foe is kept in the picture softly, and never locked
// to), and what the view feels of it all (the eye hook).
import { BUFFER, AIM, SOFT, FEEL, BIRD, HORSE, WIZARD, SHIFT, SAFE, WIND } from './tune.js';
import { damp, lerp, smoothstep } from '../../core/math.js';

const BODIES = [
  ['bird', 'Digit1', 'Bird'],
  ['horse', 'Digit2', 'Horse'],
  ['wizard', 'Digit3', 'Wizard, on foot'],
];
// What X and Z are in each body, as the key card says it.
const VERBS = {
  dodge: { bird: 'Roll aside', horse: 'Spring aside', wizard: 'Roll clear' },
  second: { bird: 'Hold: brake in the air', horse: 'Bolt', wizard: 'Blink' },
};
const HANDS = {
  bird: 'Space beat  ·  Shift dive  ·  X roll aside  ·  Z brake',
  horse: 'W ride  ·  Shift gallop  ·  Space leap  ·  X spring aside  ·  Z bolt',
  wizard: 'W walk  ·  Shift run  ·  Space leap, hold to glide  ·  X roll  ·  Z blink',
};
// Seconds a body's own keys are said after a change to it. Longer than the game says its own
// line after one (10 s, src/main.js): that line names the horse's keys whatever stands on the
// ground, and must never be read under the wizard.
const SAID = 10.5;
// The sandbox's own keys, which the card lists beside Unbound's (src/spell/sandbox.js).
const BLADE = [['B', 'Hold: the blade, drawn'], ['U', 'Take back a cut']];
const GUIDE = [
  ['1 · 2 · 3', 'Shift into a bird, a horse or a wizard. In the sea, press 1 to surface and take wing.'],
  ['W A S D · Mouse', 'Steer in flight. On land, move and turn your view.'],
  ['Space · Shift', 'Beat your wings or dive. On land, leap or run. Hold Space as a wizard to glide.'],
  ['F', 'Set down on land, plunge into the sea or take wing again.'],
  ['X · Z', 'Dodge with X. Hold Z to brake in flight, or tap Z to bolt on hooves or blink on foot.'],
  ['Left button · G · Y', 'Attack, use a heavy move or use your special. As a wizard, hold the left button to charge an orb or hold Y to ward.'],
  ['4 · 5 · 6 · 7 · 8', 'Aim at the ground for Smite, Starfall, Sunder, Maw or Pyre. Leave the sea to cast.'],
  ['Right button or B', 'Hold to draw the blade and slow time. Drag with the left button to mark a cut. Release the blade to break the land.'],
  ['U', 'Undo the latest cut.'],
  ["O · '", 'Call the dragon or send it home.'],
  ['K · ;', 'Call a storm or its lightning with K. Toggle the weather list with the semicolon key.'],
  ['E · R', 'Read a nearby stone on land. Hold R to call. In the sea, R sounds for discoveries.'],
  ['In the sea', 'Turn with A and D, dive with S and rise with W or Space. Hold Shift to swim faster.'],
  ['J · P · V', 'Open the journal, take a photograph or change the view.'],
  ['T · I · M · N', 'Hold T to hurry the sun. Invert pitch, toggle sound or hide the compass.'],
  ['− · =', 'Make the picture lighter or sharper.'],
  ['` · H', 'Toggle the key card or close this guide.'],
];

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, hud, bus, time, combat, fx, game } = S;
  const { traveller, flight, canvas } = game;
  game.ui.keyGuide('Unbound', 'H for controls · J for your journal', GUIDE);
  for (const [form, code, says] of BODIES) keys.bind(form, { codes: [code], owner: 'controls', says });
  keys.bind('dodge', { codes: ['KeyX'], owner: 'controls', says: 'Dodge' });
  keys.bind('second', { codes: ['KeyZ'], owner: 'controls', says: 'Brake, bolt or blink' });
  keys.bind('card', { codes: ['Backquote'], owner: 'controls', says: 'Show or hide these keys' });

  // ------------------------------------------------------------ the hands
  // A press made while the body cannot answer (mid-roll, staggered, a tick too soon) waits a
  // moment for it rather than being lost. The body says when it has done the thing.
  const want = { dodge: 0, second: 0 };
  let snapAt = -99, beating = false, struckAt = -99;
  bus.on('controls:dodge', () => { want.dodge = 0; });
  bus.on('controls:blink', () => { want.second = 0; });
  bus.on('controls:bolt', () => { want.second = 0; });
  bus.on('controls:winded', ({ what }) => {
    if (what === 'blink') want.second = 0; else want.dodge = 0;
    S.say('Winded', 1.2);
  });
  bus.on('attack', ({ form }) => { if (form === 'wizard') struckAt = time.now; });

  // A drag turns the view where the pointer is not held (src/main.js); the bodies do not see that
  // for themselves, so it is said for them: a hand is on the view.
  const dragged = (e) => { if (document.pointerLockElement !== canvas && (e.buttons & 1) && e.pointerType !== 'touch') player.hand(); };
  canvas.addEventListener('pointermove', dragged);

  // The side away from whatever is being fought, as the body faces: -1 left, +1 right.
  function away(heading) {
    if (!framed) return 1;
    const at = player.feet(), c = framed.c;
    return (c.x - at[0]) * Math.cos(heading) + (c.z - at[2]) * Math.sin(heading) > 0 ? -1 : 1;
  }

  function hands(cmd, dt) {
    const form = player.form, tune = player.TUNE[form];
    if (!tune || !player.alive || player.plain) return cmd;
    if (keys.tapped('dodge')) want.dodge = BUFFER;
    if (keys.tapped('second')) want.second = BUFFER;
    const A = { ...tune };
    // The way the keys ask, in the world: across and along the eyes (the nose, on the wing).
    const yaw = form === 'bird' ? flight.state.yaw : traveller.look.yaw;
    const ax = Math.sin(yaw), az = -Math.cos(yaw), len = Math.hypot(cmd.x, cmd.y);
    const dir = len > 0.2 ? [(ax * cmd.y - az * cmd.x) / len, (az * cmd.y + ax * cmd.x) / len] : null;
    if (form === 'bird') {
      // The roll is the bird's dodge: to the hand that is steering, else away from the foe.
      if (want.dodge > 0 && !flight.state.spinDir) {
        const side = Math.abs(cmd.x) > 0.2 ? Math.sign(cmd.x) : away(yaw);
        cmd = { ...cmd, rollLeft: side < 0, rollRight: side > 0 };
      }
      if (keys.held('second')) A.brake = true;
      // A fresh beat of the wings snaps them: a little speed at once, and not again for a moment.
      if (cmd.flap && !beating && time.now - snapAt >= BIRD.snapEvery) { A.surge = BIRD.snap; snapAt = time.now; open(FEEL.kick.boost); }
    } else if (form === 'horse') {
      if (want.dodge > 0) {
        const h = traveller.walker.state.heading, across = dir ? dir[0] * Math.cos(h) + dir[1] * Math.sin(h) : 0;
        A.dodge = Math.abs(across) > 0.3 ? Math.sign(across) : away(h);
      }
      if (want.second > 0) A.bolt = true;
    } else {
      // The roll goes the way the keys ask, or back from where the eyes look; the blink the way
      // the keys ask, or on along the eyes.
      if (want.dodge > 0) A.dodge = dir ?? [-ax, -az];
      if (want.second > 0) A.blink = dir ?? [ax, az];
      // In a fight it faces where it looks, and steps aside and back without turning from it.
      if (player.engaged || time.now - struckAt < SOFT.facing) A.face = yaw;
    }
    beating = !!cmd.flap;
    want.dodge = Math.max(0, want.dodge - dt);
    want.second = Math.max(0, want.second - dt);
    return { ...cmd, agile: A };
  }

  // ------------------------------------------------------------ where the eye leans
  // What is being fought: whatever is winding up to strike the player or has just struck (the
  // combat track says so on the bus), whatever the player has just struck, and, on the ground,
  // any hunter near enough to be one soon. Of those in front of where the player LOOKS, the one
  // winding up, else the nearest, is kept in the picture. It is judged against the look and never
  // against the picture, so the lean cannot hold itself up; one the player turns from is let go;
  // and a hand on the view has most of it. Nothing here turns the look, the body or the aim.
  /** @type {Map<any, number>} */
  const fought = new Map();
  /** @type {Map<any, number>} when each one's strike is due */
  const due = new Map();
  const winding = (c) => (due.get(c) ?? -1) >= time.now;
  bus.on('windup', ({ c, lands }) => { const foe = combat.of(c); if (foe) { due.set(foe, lands); fought.set(foe, time.now); } });
  bus.on('strike', ({ c }) => { const foe = combat.of(c); if (foe) { due.delete(foe); fought.set(foe, time.now); } });
  bus.on('hit', ({ target, hit }) => {
    const me = player.combatant;
    if (hit.by === me && target !== me && combat.hostile(me, target)) fought.set(target, time.now);
    else if (target === me && hit.by) fought.set(hit.by, time.now);
  });
  bus.on('respawn', () => { fought.clear(); due.clear(); });
  // One that has left the fight altogether is not looked for where it stood.
  bus.on('combatant', ({ c, added }) => {
    if (added) return;
    fought.delete(c);
    due.delete(c);
    if (last?.c === c) last = null;
  });

  let soft = true, give = 0;
  /** @type {{ c: any, winding: boolean, far: number, front: number } | null} */
  let framed = null;
  /** @type {{ c: any, until: number } | null} */
  let last = null;

  // The best of them in front of the look (front > 0), and failing that the nearest of them all.
  function choose(form) {
    const me = player.combatant, at = player.feet(), wing = form === 'bird';
    const yaw = wing ? flight.state.yaw : traveller.look.yaw, ax = Math.sin(yaw), az = -Math.cos(yaw);
    const reach = wing ? SOFT.wing : SOFT.far;
    let best = null, least = Infinity, nearest = null, nearer = Infinity;
    const weigh = (c) => {
      if (!c.alive || c === me) return;
      const dx = c.x - at[0], dz = c.z - at[2], far = Math.hypot(dx, dz);
      if (far > reach || far < 0.05) return;
      if (far < nearer) { nearer = far; nearest = c; }
      const front = smoothstep(SOFT.front[0], SOFT.front[1], (dx * ax + dz * az) / far);
      if (front <= 0) return;
      const score = far - (winding(c) ? 12 : 0) - (fought.has(c) ? 6 : 0);
      if (score < least) { least = score; best = { c, winding: winding(c), far, front }; }
    };
    for (const [c, t] of fought) {
      if (time.now - t > SOFT.keep || !c.alive) { fought.delete(c); due.delete(c); } else weigh(c);
    }
    // On the wing only what is being fought: the bird is not turned to every wolf it passes over.
    if (!wing) for (const { c } of combat.sphere(at, reach, { where: (o) => !fought.has(o) && combat.hostile(me, o) })) weigh(c);
    return { best, nearest };
  }

  function lean(opts) {
    const form = player.form;
    framed = null;
    if (!soft || form === 'dolphin' || !player.alive || player.plain) { player.engaged = false; last = null; return; }
    const { best, nearest } = choose(form);
    framed = best;
    player.engaged = !!best && form !== 'bird';
    if (form === 'bird') {
      // On the wing the game's own lean for a duel does it (src/sim/camera.js frame()): it gives
      // way to a hand on the view and to a turn away, and never moves the bird's aim.
      if (best && !opts.foe) opts.foe = { pos: combat.middle(best.c), phase: best.winding ? 'stoop' : 'chase' };
      return;
    }
    // A hand on the view has most of it, and the lean comes back as the hand rests.
    give = best ? best.front * lerp(SOFT.hand, 1, smoothstep(0, AIM.hand, player.sinceHand)) : 0;
    if (best) last = { c: best.c, until: time.now + SOFT.out };
    // One let go is still named to the eye for a moment, with nothing asked of it, so the lean
    // eases off instead of dropping; and while a hunter is near at all the eye is told of it from
    // here, with as much or as little asked, so nothing else leans it at one the player turned from.
    const named = best?.c ?? (last && time.now < last.until && last.c.alive ? last.c : nearest);
    if (!named) return;
    opts.focus = { x: named.x, y: named.y, z: named.z };
    opts.soft = { near: SOFT.near, far: SOFT.far, most: SOFT.most, back: SOFT.back, wide: SOFT.wide, give };
  }

  // ------------------------------------------------------------ what the view feels of it
  // The lens is kicked open by what the body does and closes again; a landing drops the eye a
  // little and shakes it; pace and the air brake open and draw in the view. None of it calm.
  let kick = 0, dip = 0, pace = 0;
  const open = (amount) => { if (!time.calm) kick = Math.min(0.2, kick + amount); };
  bus.on('controls:dodge', ({ form }) => open(form === 'bird' ? FEEL.kick.roll : FEEL.kick.dodge));
  bus.on('controls:blink', () => open(FEEL.kick.blink));
  bus.on('controls:bolt', () => open(FEEL.kick.bolt));
  bus.on('controls:leap', () => open(FEEL.kick.leap));
  bus.on('shift', () => open(FEEL.kick.shift));
  bus.on('controls:landed', ({ fell }) => {
    const hard = smoothstep(FEEL.thud[0], FEEL.thud[1], fell);
    if (hard < 0.02 || time.calm) return;
    dip = Math.max(dip, hard * FEEL.dip);
    fx.shake(FEEL.shake * hard, { tight: true });
  });
  function feel(dt) {
    kick = damp(kick, 0, FEEL.kickOut, dt);
    dip = damp(dip, 0, FEEL.dipOut, dt);
    let to = 0;
    const form = player.form;
    if (time.calm || !player.alive) to = 0;
    else if (form === 'bird') to = FEEL.brake * flight.state.brake;
    else if (form === 'wizard' && player.legs) {
      const s = player.legs.man.state;
      to = s.onGround ? FEEL.run * smoothstep(5, 9, s.speed) : Math.max(FEEL.glide * s.glide, FEEL.fall * smoothstep(12, WIZARD.fall, -s.vy));
    }
    pace = damp(pace, to, 4, dt);
  }

  // ------------------------------------------------------------ what is shown
  const panel = hud.panel('keys', 'bottom-left');
  // Under the health, whichever of the two panels was asked for first.
  const lungs = hud.panel('wind', 'top-left');
  lungs.style.order = '1';
  const breath = hud.bar(lungs, { label: 'Wind' });
  breath.el.hidden = true;
  let shown = true, drawn = '', was = '';
  // Asked every tick; made again only when what it says has changed.
  function card() {
    const form = player.form, now = `${shown}|${form}|${keys.verbs.size}`;
    if (now === was) return;
    was = now;
    hud.root.dataset.form = form;
    if (!shown) { panel.innerHTML = drawn = ''; return; }
    // The card says what no other part of the HUD does. The spells are named on their own bar at
    // the foot of the picture and the body's three attacks on the chips under its health, so the
    // spells get one row between them and the attacks none: a card that lists every key covers
    // a quarter of the picture.
    const swimming = form === 'dolphin';
    const all = keys.card().filter((k) => k.verb !== 'card' && k.owner !== 'combat' && !(k.verb in VERBS && !VERBS[k.verb][form])
      && !(swimming && (k.owner === 'spells' || k.verb === 'horse' || k.verb === 'wizard')));
    const cast = all.filter((k) => k.owner === 'spells');
    const rows = all.filter((k) => k.owner !== 'spells' || k === cast[0]).map((k) => (k === cast[0]
      ? `<div class="more"><kbd>${cast.length > 1 ? `${k.keys} – ${cast.at(-1).keys}` : k.keys}</kbd>Spells</div>`
      : `<div class="${k.verb === form ? 'on' : k.owner === 'controls' ? '' : 'more'}"><kbd>${k.keys}</kbd>${VERBS[k.verb]?.[form] ?? k.says}</div>`));
    const html = `<div class="ub-card"><h4>Unbound · H help</h4>${rows.join('')}` +
      `<div><kbd>F</kbd>${form === 'bird' ? 'Set down' : swimming ? 'Surface and fly' : 'Take wing'}</div>` +
      (swimming ? '' : BLADE.map(([k, says]) => `<div class="more"><kbd>${k}</kbd>${says}</div>`).join('')) +
      '<div><kbd>`</kbd>Hide these keys</div></div>';
    if (html !== drawn) panel.innerHTML = drawn = html;
  }

  return {
    name: 'controls',
    input(cmd, dt) {
      const form = player.form;
      if (form === 'dolphin') {
        // In the sea the bodies rest, bar one: 1 sends the dolphin up to leave the water on the
        // wing, the game's own way out of it (F does the same).
        if (keys.tapped('bird') && !player.body().surfacing) cmd = { ...cmd, transform: true };
        else if (keys.tapped('horse') || keys.tapped('wizard')) S.say('Not in the sea  ·  1 leaves it on the wing', 3);
      } else {
        // Between the two bodies of the ground the eyes stay where the player had them.
        const eyes = form === 'bird' ? {} : { yaw: traveller.look.yaw, pitch: traveller.look.pitch };
        for (const [to] of BODIES) if (keys.tapped(to)) player.shift(to, eyes);
        // On foot or on hooves, F takes wing before hands() chooses this tick's movement
        // settings. Consume it here so the new bird doesn't start a landing on the same tick.
        if (cmd.transform && player.form !== 'bird' && !player.staggered && player.shift('bird')) cmd = { ...cmd, transform: false };
      }
      if (keys.tapped('card')) shown = !shown;
      return hands(cmd, dt);
    },
    aim(opts) { lean(opts); },
    step(dt) { feel(dt); },
    eye(eye) {
      if (Math.abs(kick + pace) > 1e-4) eye.fov += kick + pace;
      if (dip > 1e-3) eye.pos = [eye.pos[0], eye.pos[1] - dip, eye.pos[2]];
    },
    after() {
      card();
      const wind = player.wind;
      breath.el.hidden = wind >= WIND.full - 1e-3 || player.form === 'dolphin';
      if (!breath.el.hidden) breath.set(wind / WIND.full, wind < WIND.dodge ? 'Winded' : 'Wind');
    },
    // Each body's own keys, said for a while after a change to it.
    prompt: () => (player.alive && player.sinceShift < SAID ? HANDS[player.form] ?? null : null),
    begin() { S.say('Unbound  ·  1 bird  ·  2 horse  ·  3 wizard  ·  X dodge', 6); },
    dispose() { canvas.removeEventListener('pointermove', dragged); },
    // For the track's own check (tools/unbound/controls.mjs): what is read, and the switch its
    // control turns (the framing off; the bodies as they were is player.plain).
    check: {
      TUNE: { BUFFER, AIM, SOFT, FEEL, BIRD, HORSE, WIZARD, SHIFT, SAFE, WIND },
      get cardShown() { return shown; },
      get framed() { return framed ? { id: framed.c.id, kind: framed.c.kind, x: framed.c.x, z: framed.c.z, far: framed.far, front: framed.front, winding: framed.winding } : null; },
      get give() { return give; },
      get kick() { return kick; },
      get dip() { return dip; },
      get waiting() { return { ...want }; },
      get soft() { return soft; },
      set soft(on) { soft = !!on; },
    },
  };
}
