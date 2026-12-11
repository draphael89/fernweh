// The player as Unbound sees them (docs/unbound.md): which of the three bodies they are in, where
// they are and where they look, their health, and the few things that may be done to them.
//
// The three bodies are the game's own. The bird is its flight (src/sim/flight.js) and the horse
// its mount (src/sim/mount.js); the wizard on foot is the person the hunt walks (src/hunt/legs.js
// over src/sim/wanderer.js), put under the traveller through its one extension slot
// (src/sim/traveller.js setExtension), which Unbound holds: the hunt is not made in Unbound.
// In Unbound each is the quicker body of the mode: every command that reaches one carries
// `agile`, the numbers of ../controls/tune.js, and the sims answer to it (docs/unbound/controls.md).
//
// A change of body is made within the tick it is asked for, wherever you are, and keeps what the
// old body was doing: its pace, its climb or its fall, and the way it was going. From the air the
// horse and the wizard come down from where the bird was, and are steered as they come.
//
// Nothing takes the player away in Unbound: whatever would have seized them hurts them instead.
import { createLegs } from '../../hunt/legs.js';
import { forwardOf } from '../../sim/flight.js';
import { clamp, wrap, V } from '../../core/math.js';
import { BIRD, HORSE, WIZARD, SHIFT, AIM, SAFE, WIND } from '../controls/tune.js';

export const FORMS = ['bird', 'horse', 'wizard'];
export const PLAYER = {
  hp: 100,
  seized: 26,          // health taken by a thing of the base game that would have carried you off (never the last of it)
  seizedSafe: 1.2,     // and seconds nothing more can touch you after it
  fallen: 2.2,         // seconds between falling and rising again
  risen: 3.5,          // seconds safe after rising
  rise: 90,            // m above the ground you rise at, on the wing
  staggerMost: 0.45,   // no blow takes the hands away for longer, s
};
const SHAPES = { bird: [1.1, 1.1], horse: [1.15, 2.3], wizard: [0.45, 1.8], dolphin: [1.0, 1.0] };
/** The numbers each body answers to (../controls/tune.js). */
export const TUNE = { bird: BIRD, horse: HORSE, wizard: WIZARD };

/** @param {{ game: any, time: any, bus: any, combat: any, fx: any, terrain: any }} S */
export function createPlayer({ game, time, bus, combat, fx, terrain }) {
  const { traveller, flight, camera, land, living } = game;
  const life = living.life;
  /** @type {ReturnType<typeof createLegs> | null} */
  let legs = null;
  /** @type {{ t: number, at: number[] } | null} */
  let fallen = null;
  let shiftedAt = -99, shifts = 0, hurtAt = -99;
  let engaged = false, handAt = -99;
  // The breath every dodge is paid from (WIND, ../controls/tune.js).
  let wind = WIND.full, spentAt = -99, refusedAt = -99;
  // The bodies as they were before track 3 made them quick: no command carries `agile`. For a
  // check's control and nothing else (tools/unbound/controls.mjs sets it; play never does).
  let plain = false;
  // What the horse and the bird were doing a tick ago, to tell a spring, a roll and a landing by.
  const was = { form: '', spring: 0, spin: 0, aloft: false, bolted: 0 };

  const formNow = () => (traveller.form === 'dolphin' ? 'dolphin' : legs ? 'wizard' : traveller.form === 'human' ? 'horse' : 'bird');
  // Where the body stands: its feet, or for the bird and the dolphin the underside of it.
  function feet() {
    if (legs) return [legs.x, legs.y, legs.z];
    const b = traveller.body();
    return traveller.form === 'human' ? [b.x, b.y, b.z] : [b.pos[0], b.pos[1] - 0.55, b.pos[2]];
  }
  // How it is moving through the world, m/s.
  function motion() {
    const f = formNow();
    if (f === 'wizard' && legs) { const s = legs.man.state; return [s.vx, s.onGround ? 0 : s.vy, s.vz]; }
    if (f === 'horse') { const w = traveller.walker.state; return [Math.sin(w.heading) * w.speed, w.onGround ? 0 : w.vy, -Math.cos(w.heading) * w.speed]; }
    if (f === 'bird') return V.scale(forwardOf(flight.state.yaw, flight.state.pitch), flight.state.speed);
    const b = traveller.body();
    return V.scale(forwardOf(b.yaw, b.pitch), b.speed);
  }

  const me = combat.add({
    id: 'player', kind: 'player', name: 'you', team: 'player', maxHp: PLAYER.hp, mass: 90, at: feet,
    push: (vx, vy, vz) => player.push(vx, vy, vz),
    onHit: (hit, told) => {
      if (told.dealt <= 0) return;
      hurtAt = time.now;
      fx.shake(clamp(0.25 + told.dealt / 60, 0.25, 1));
      if (hit.stagger) legs?.man.hold('hurt', Math.min(hit.stagger, PLAYER.staggerMost));
      bus.emit('hurt', { hit, dealt: told.dealt, hp: me.hp });
    },
    onDeath: (hit) => {
      fallen = { t: 0, at: feet() };
      // Each body falls its own way: the wizard goes down where it stood, the horse sinks on its
      // legs, and the bird folds and tumbles (input(), below) until it is time to rise.
      legs?.man.hold('down', PLAYER.fallen + 0.3);
      if (formNow() === 'horse') traveller.walker.hold('down', PLAYER.fallen + 0.3);
      time.slow(0.3, 70);
      bus.emit('fallen', { hit, at: fallen.at });
    },
  });
  const size = () => { [me.radius, me.height] = SHAPES[formNow()]; };
  size();

  // A body put where the old one was, to go on from there: up, if it was climbing, and down.
  function aloft(state, y, vy) {
    const ground = Math.max(land.heightAt(state.x, state.z), -1.1);
    if (y - ground < 1.2) return false;
    Object.assign(state, { y, vy: Math.min(vy, SHIFT.rise), onGround: false, swimming: false });
    if ('sprung' in state) state.sprung = 1e3;      // the horse: no fall from a change of body is a hard one
    if (state.prev) state.prev.y = y;
    return true;
  }

  /**
   * @param {'bird' | 'horse' | 'wizard'} to
   * @param {{ yaw?: number, pitch?: number }} [eyes] where the player is looking, when that is not where the body faces
   */
  function shift(to, eyes = {}) {
    const from = formNow();
    if (fallen || !FORMS.includes(to) || to === from || from === 'dolphin' || traveller.caught) return false;
    const b = traveller.body(), v = motion(), at = feet();
    const flat = Math.hypot(v[0], v[2]), all = Math.hypot(flat, v[1]);
    // The way it was going, if it was going anywhere; else the way it faced, or, taking wing
    // from a stand, the way it was looking (as the game's own F does).
    const heading = flat > 1.5 ? Math.atan2(v[0], -v[2]) : to === 'bird' && from !== 'bird' ? traveller.look.yaw : (b.heading ?? b.yaw);
    const high = from === 'bird' ? b.pos[1] - 1.2 : at[1];
    const inAir = high - Math.max(land.heightAt(at[0], at[2]), 0) > 1.5;
    const pitch = traveller.look.pitch;
    traveller.setSinging(false);
    if (to === 'bird') {
      traveller.walker.place({ x: at[0], z: at[2], heading, speed: flat });
      traveller.walker.state.y = Math.max(high, traveller.walker.state.y);
      legs = null;
      traveller.setGroundForm();
      traveller.look.yaw = heading;
      traveller.takeWing();
      // The push-off draws the horse springing from under the wings; the wings open at once here.
      traveller.launch = null;
      // And they open on what the body was doing: a run, a leap or a fall goes straight on as flight,
      // nose along it. From a stand it is the game's own spring into the air.
      if (inAir || flat > 6) {
        const p = flight.state.pos;
        flight.place({
          x: p[0], y: p[1], z: p[2], yaw: heading,
          pitch: inAir ? clamp(Math.atan2(v[1], Math.max(flat, 9)), -1.1, 0.7) : 0.32,
          speed: clamp(all + SHIFT.wingGain, SHIFT.wingLeast, 170),
        });
      }
      // The first beats are the game's, to clear the ground; then the hands have it. In the air they have it at once.
      traveller.lift = inAir ? 0 : SHIFT.lift;
    } else if (to === 'horse') {
      traveller.walker.place({ x: at[0], z: at[2], heading, speed: Math.min(flat, SHIFT.horseCarry) });
      aloft(traveller.walker.state, high, v[1]);
      legs = null;
      traveller.setGroundForm();
      traveller.look.yaw = eyes.yaw ?? heading;
      traveller.look.pitch = eyes.pitch ?? (from === 'bird' ? -0.1 : pitch);
      camera.blend(0.3);
    } else {
      legs = createLegs(land, 'person', { x: at[0], z: at[2], heading });
      const s = legs.man.state, carry = Math.min(flat, SHIFT.wizardCarry);
      Object.assign(s, { vx: Math.sin(heading) * carry, vz: -Math.cos(heading) * carry });
      aloft(s, high, v[1]);
      traveller.setGroundForm();
      traveller.look.yaw = eyes.yaw ?? heading;
      traveller.look.pitch = eyes.pitch ?? (from === 'bird' ? -0.1 : pitch);
      camera.blend(0.3);
    }
    shiftedAt = time.now;
    shifts++;
    size();
    Object.assign(was, { form: '', spring: 0, spin: 0, aloft: false });
    const mid = combat.middle(me);
    fx.particles('spark', 34, mid, { spread: 9, up: 4, size: 0.11, life: 0.55, colour: fx.HUES.gold, glow: 2.8, drag: 2, fall: 4 });
    fx.particles(to === 'bird' ? 'feather' : 'dust', 16, mid, { spread: 6, up: 3, size: to === 'bird' ? 0.3 : 0.7, life: 1.1, alpha: 0.7, drag: 1.8, fall: to === 'bird' ? 1.5 : 0.6, grow: to === 'bird' ? 0 : 1.2 });
    fx.ring(mid, { from: 0.4, to: 5, life: 0.3, width: 0.5, colour: fx.HUES.gold, power: 1.6 });
    fx.light(mid, { colour: fx.HUES.gold, power: 5, reach: 22, life: 0.3 });
    // The wings say so themselves (takeWing); the other two are told the same way, without a touchdown.
    if (to !== 'bird') traveller.events.push(['transform', { to: 'human' }]);
    bus.emit('shift', { from, to, speed: all, inAir });
    return true;
  }

  function rise() {
    const at = fallen?.at ?? feet(), yaw = traveller.look.yaw;
    fallen = null;
    game.goTo({ x: at[0], y: Math.max(land.surfaceAt(at[0], at[2]), 0) + PLAYER.rise, z: at[2], yaw, pitch: 0, speed: 43 });
    legs = null;
    me.alive = true;
    me.hp = me.maxHp;
    me.staggerUntil = 0;
    wind = WIND.full;
    size();
    combat.shield(me, PLAYER.risen);
    game.setFade(0);
    bus.emit('respawn', { at: feet() });
  }

  // A dodge of any body: it is paid for in wind, nothing can touch the body for a moment, and
  // whoever cares is told. This is the one place the safety is given, so none is had for nothing.
  function dodged(form, how = {}) {
    wind = Math.max(0, wind - (how.blink ? WIND.blink : WIND.dodge));
    spentAt = time.now;
    combat.shield(me, how.blink ? SAFE.blink : SAFE[form]);
    bus.emit(how.blink ? 'controls:blink' : 'controls:dodge', { form, at: feet(), safe: how.blink ? SAFE.blink : SAFE[form], wind, ...how });
  }
  // A dodge asked for with too little wind left is not made. Said no more than twice a second.
  function winded(what) {
    if (time.now - refusedAt < 0.5) return;
    refusedAt = time.now;
    bus.emit('controls:winded', { what, wind });
  }

  traveller.setExtension({
    active: () => Boolean(legs),
    body: (look) => legs?.body(look),
    pose: (alpha) => {
      const p = /** @type {any} */ (legs).man.pose(alpha);
      return { ...flight.pose(alpha), pos: [p.x, p.y + 1.4, p.z], yaw: p.heading };
    },
    figure: () => null,
    aim: (dt, opts) => camera.follow(dt, /** @type {any} */ (legs).man.pose(1), traveller.look, opts),
    // The game lists every big thing near you as in your way, yourself included.
    beforeUpdate: (_dt, _cmd, opts) => {
      if (!legs || !opts.blockers?.length) return opts;
      const x = legs.x, z = legs.z;
      return { ...opts, blockers: opts.blockers.filter((b) => Math.hypot(b.x - x, b.z - z) > 0.6) };
    },
    updateGround: (dt, cmd, opts) => {
      if (!legs) return;
      const look = opts.look || [0, 0], L = traveller.look;
      const s = legs.man.state, wasAloft = !s.onGround && !s.swimming, falling = -s.vy;
      if (plain) {
        // The wizard of the walking skeleton, kept for the check's control: A and D turn the eyes
        // unless the pointer is held, and it comes down from the sky at a drift, unsteered.
        const strafe = opts.locked || cmd.lookX ? cmd.x : 0;
        L.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (opts.locked || cmd.lookX ? 0 : cmd.x * dt * 2.2);
        L.pitch = clamp(L.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
        legs.update(dt, { ...cmd, x: strafe, agile: null }, L.yaw, opts.blockers || []);
        if (!s.onGround && s.vy < -11) s.vy = -11;
      } else {
        // The mouse turns the eyes, and A and D step aside: the eyes are never turned by the feet
        // while a hand or a foe has them.
        const byHand = Math.abs(look[0]) + Math.abs(look[1]) > 0.5 || !!cmd.lookX || !!cmd.lookY;
        if (byHand) handAt = time.now;
        L.yaw += look[0] * AIM.turn + (cmd.lookX || 0) * dt * 2.6;
        L.pitch = clamp(L.pitch - look[1] * AIM.tilt - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
        legs.update(dt, cmd.agile ? cmd : { ...cmd, agile: WIZARD }, L.yaw, opts.blockers || []);
        // With no mouse and no one to face, the eyes come round behind a run so the keys alone can steer.
        const quick = clamp((legs.speed - 3) / 6);
        if (time.now - handAt > AIM.follow && !engaged && quick > 0 && s.onGround && s.dodge <= 0) L.yaw += wrap(legs.heading - L.yaw) * Math.min(1, dt * 1.4 * quick);
      }
      for (const [name, data] of legs.man.drain()) {
        if (name === 'step' || name === 'jump' || name === 'land' || name === 'splash') game.audio.event(name, data || {});
        if (name === 'dodge') dodged('wizard', { air: data.air, dir: [data.x, 0, data.z] });
        else if (name === 'blink') dodged('wizard', { blink: true, from: data.from, to: data.to });
        else if (name === 'jump') bus.emit('controls:leap', { form: 'wizard', at: feet() });
        else if (name === 'land' && wasAloft) bus.emit('controls:landed', { form: 'wizard', at: feet(), fell: Math.max(falling, 0), speed: legs.speed });
      }
      traveller.setSinging(s.anim === 'sing');
      if (s.swimming && traveller.dive({ x: s.x, z: s.z, yaw: s.heading, speed: Math.max(s.speed, 8) })) return;
      // The wizard walks in place of stepGround(), where the horse sends E to the stones.
      if (cmd.rollRight) traveller.events.push(['read']);
      Object.assign(traveller.walker.state, { x: s.x, y: s.y, z: s.z, heading: s.heading, speed: s.speed, vy: 0 });
    },
    afterUpdate: () => { size(); },
    onDive: () => { legs = null; },
    onWake: () => { legs = null; },
    onReset: () => { legs = null; },
    // Nothing carries the player off in Unbound: it is a wound instead, and never two at once.
    // It never takes the last of the health either. What seizes is the base game's own (a
    // stampede, a stoop, a fire stood in), with none of Unbound's warnings before it, and nothing
    // here kills without a warning that could have been read.
    canSeize: (by) => {
      if (me.alive) combat.damage(me, { amount: Math.min(PLAYER.seized, Math.max(me.hp - 1, 0)), kind: 'seized', name: by, stagger: 0.25 });
      combat.shield(me, PLAYER.seizedSafe);
      return false;
    },
  });

  // The horse and the bird are the game's own bodies, moved by the game: what they have just done
  // is read off them after the tick (the wizard's legs say so themselves, above).
  function watch() {
    const f = formNow();
    if (fallen || plain) { was.form = ''; return; }
    if (f === 'horse') {
      const w = traveller.walker.state, air = !w.onGround && !w.swimming;
      if (was.form === f) {
        if (w.spring > was.spring) dodged('horse', { side: Math.sign(w.side) });
        if (w.bolted > was.bolted) bus.emit('controls:bolt', { form: 'horse', at: feet(), speed: w.speed });
        if (air && !was.aloft && w.leapt && w.vy > 0) bus.emit('controls:leap', { form: 'horse', at: feet() });
        if (!air && was.aloft && !w.swimming) bus.emit('controls:landed', { form: 'horse', at: feet(), fell: w.fell, speed: Math.abs(w.speed) });
      }
      Object.assign(was, { form: f, spring: w.spring, aloft: air, bolted: w.bolted });
    } else if (f === 'bird') {
      const s = flight.state;
      if (was.form === f && s.spinDir && !was.spin) dodged('bird', { side: s.spinDir });
      Object.assign(was, { form: f, spin: s.spinDir });
    } else was.form = f;
  }

  const player = {
    combatant: me,
    FORMS,
    TUNE,
    /** 'bird' | 'horse' | 'wizard', or 'dolphin' in the sea (where Unbound's verbs rest). */
    get form() { return formNow(); },
    get hp() { return me.hp; },
    get maxHp() { return me.maxHp; },
    get alive() { return me.alive; },
    /** Seconds since the body last changed, and how many times it has. */
    get sinceShift() { return time.now - shiftedAt; },
    get shifts() { return shifts; },
    get sinceHurt() { return time.now - hurtAt; },
    /** Whether a blow has the hands just now. */
    get staggered() { return combat.staggered(me); },
    /** The game's own account of the body: { form, pos, x, y, z, yaw, heading, pitch, speed, agl, ... }. */
    body: () => traveller.body(),
    /** Its feet (the underside of the bird), [x, y, z]. */
    feet,
    /** The middle of it, [x, y, z]: where a blow lands and a spell leaves from. */
    middle: () => combat.middle(me),
    /** How it is moving through the world, [vx, vy, vz] m/s. */
    motion,
    /** How high the feet are above the ground or the sea, m. */
    clear() { const f = feet(); return f[1] - Math.max(land.heightAt(f[0], f[2]), 0); },
    /** The way the body faces along the ground, a unit vector. */
    facing() { const b = traveller.body(), h = b.heading ?? b.yaw; return [Math.sin(h), 0, -Math.cos(h)]; },
    /**
     * Where the player is looking: the eye, the way it looks, and what that first meets within
     * `far` metres ({ at: [x, y, z], kind } or null). Cheap: from the heights kept beside the
     * traveller. A spell that must be exact far off asks terrain.look() instead.
     * @param {number} [far]
     */
    aim(far = 400) {
      const eye = camera.sample(1);
      const met = terrain.ray(eye.pos, eye.forward, far);
      return { eye, from: eye.pos, dir: eye.forward, met, at: met ? met.at : V.mad(eye.pos, eye.forward, far) };
    },

    /**
     * Changes body at once, keeping what the old one was doing. Returns whether it did (not in
     * the sea, not while fallen, not to the same).
     */
    shift,
    /** A shove, m/s. The bird is thrown by it, the wizard knocked along, the horse checked. */
    push(vx, vy, vz) {
      const f = formNow();
      if (f === 'bird') flight.push(vx, vy, vz);
      else if (f === 'wizard' && legs) {
        const s = legs.man.state;
        s.vx += vx; s.vz += vz;
        if (vy > 1.5) { s.vy = Math.max(s.vy, vy); s.onGround = false; }
      } else if (f === 'horse') traveller.walker.state.speed *= 0.6;
    },
    /** Hurts the player, through the one place hits are dealt. @param {number} amount @param {object} [hit] */
    hurt: (amount, hit = {}) => combat.damage(me, { amount, ...hit }),
    /** @param {number} amount */
    heal(amount) { if (me.alive) me.hp = Math.min(me.maxHp, me.hp + amount); },
    /** Nothing can touch the player for some seconds. @param {number} seconds */
    safe: (seconds) => combat.shield(me, seconds),
    get isSafe() { return time.now < me.safeUntil; },
    /** While fallen: how far through it, 0 to 1. Otherwise null. */
    get fallen() { return fallen ? clamp(fallen.t / PLAYER.fallen) : null; },
    /** The wizard's own legs while that is the body, for whoever poses or moves them (track 3). */
    get legs() { return legs; },
    /** Whether the view is keeping a foe in the picture (set by the controls track each tick). */
    get engaged() { return engaged; },
    set engaged(on) { engaged = !!on; },
    /** A hand has just turned the view by a way the bodies do not see for themselves (a drag). */
    hand() { handAt = time.now; traveller.looked = 0; },
    /** Seconds since a hand last turned the view on the ground: the mouse, a drag, a stick. */
    get sinceHand() { return legs ? time.now - handAt : Math.min(traveller.looked, time.now - handAt); },
    /** The breath a dodge is paid from, 0 to 1 (WIND in ../controls/tune.js says what each costs). */
    get wind() { return wind; },
    WIND,
    /** For a check's control only: the bodies as they were before they were made quick (no `agile`). */
    get plain() { return plain; },
    set plain(on) { plain = !!on; },

    // ---- for the root only
    // Every command that reaches a body carries its numbers. While fallen or staggered the hands
    // are taken: the body does nothing it was not already doing, bar the bird struck down, which
    // folds its wings and tumbles.
    input(cmd) {
      const f = formNow(), tune = plain ? null : TUNE[f];
      if (!fallen && !combat.staggered(me)) {
        if (!tune) return cmd;
        let out = cmd.agile ? cmd : { ...cmd, agile: tune };
        // The last word before the body moves: a dodge that cannot be paid for is not made. The
        // bird's roll is its dodge, whichever key asks for it (X, or the game's own Q and E).
        const rolls = f === 'bird' && (out.rollLeft || out.rollRight) && !flight.state.spinDir;
        if ((out.agile.dodge || rolls) && wind < WIND.dodge) {
          out = { ...out, rollLeft: false, rollRight: false, agile: { ...out.agile, dodge: null } };
          winded('dodge');
        }
        if (out.agile.blink && wind < WIND.blink) {
          out = { ...out, agile: { ...out.agile, blink: null } };
          winded('blink');
        }
        return out;
      }
      const still = { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, crouch: false, transform: false, sing: false, rollLeft: false, rollRight: false, agile: tune };
      if (fallen && f === 'bird') Object.assign(still, { dive: true, rollRight: !flight.state.spinDir });
      return still;
    },
    step(dt) {
      if (fallen && (fallen.t += dt) >= PLAYER.fallen) rise();
      watch();
      if (time.now - spentAt > WIND.after) wind = Math.min(WIND.full, wind + WIND.back * dt);
      // The life sim keeps its own account of the player's health; Unbound's is the one that counts.
      if (life.player) life.player.health = 1;
    },
    view(picture, alpha) {
      if (!legs || camera.mode === 'eyes') return;
      const p = legs.man.pose(alpha);
      picture.wanderer = { ...p, wind: [life.wind[0] * 3, life.wind[1] * 3], appear: 1 };
      picture.mount = null;
      picture.hideBird = true;
      picture.playerPos = [p.x, p.y, p.z];
    },
  };
  return player;
}
