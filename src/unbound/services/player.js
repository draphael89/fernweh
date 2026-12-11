// The player as Unbound sees them (docs/unbound.md): which of the three bodies they are in, where
// they are and where they look, their health, and the few things that may be done to them.
//
// The three bodies are the game's own. The bird is its flight (src/sim/flight.js) and the horse
// its mount (src/sim/mount.js), exactly as without Unbound. The wizard on foot is the person the
// hunt walks (src/hunt/legs.js over src/sim/wanderer.js), put under the traveller through its
// one extension slot (src/sim/traveller.js setExtension), which Unbound holds: the hunt is not
// made in Unbound. A change of body is made within the tick it is asked for, wherever you are:
// from the air the horse and the wizard come down from where the bird was.
//
// Nothing takes the player away in Unbound: whatever would have seized them hurts them instead.
import { createLegs } from '../../hunt/legs.js';
import { clamp, wrap, V } from '../../core/math.js';

export const FORMS = ['bird', 'horse', 'wizard'];
export const PLAYER = {
  hp: 100,
  seized: 26,          // health taken by a thing of the base game that would have carried you off (never the last of it)
  seizedSafe: 1.2,     // and seconds nothing more can touch you after it
  fallen: 2.2,         // seconds between falling and rising again
  risen: 3.5,          // seconds safe after rising
  rise: 90,            // m above the ground you rise at, on the wing
  drift: 11,           // m/s: no faster than this does the wizard come down from the sky
  staggerMost: 0.45,   // no blow takes the hands away for longer, s
};
const SHAPES = { bird: [1.1, 1.1], horse: [1.15, 2.3], wizard: [0.45, 1.8], dolphin: [1.0, 1.0] };

/** @param {{ game: any, time: any, bus: any, combat: any, fx: any, terrain: any }} S */
export function createPlayer({ game, time, bus, combat, fx, terrain }) {
  const { traveller, flight, camera, land, living } = game;
  const life = living.life;
  /** @type {ReturnType<typeof createLegs> | null} */
  let legs = null;
  /** @type {{ t: number, at: number[] } | null} */
  let fallen = null;
  let shiftedAt = -99, shifts = 0, hurtAt = -99;

  const formNow = () => (traveller.form === 'dolphin' ? 'dolphin' : legs ? 'wizard' : traveller.form === 'human' ? 'horse' : 'bird');
  // Where the body stands: its feet, or for the bird and the dolphin the underside of it.
  function feet() {
    if (legs) return [legs.x, legs.y, legs.z];
    const b = traveller.body();
    return traveller.form === 'human' ? [b.x, b.y, b.z] : [b.pos[0], b.pos[1] - 0.55, b.pos[2]];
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
      // On foot the wizard doubles over where it stood (a fall of its own is the controls track's to make).
      legs?.man.hold('hurt', PLAYER.fallen + 0.3);
      time.slow(0.3, 70);
      bus.emit('fallen', { hit, at: fallen.at });
    },
  });
  const size = () => { [me.radius, me.height] = SHAPES[formNow()]; };
  size();

  // A body put where the bird was, to come down from there.
  function aloft(state, y, vy) {
    const ground = Math.max(land.heightAt(state.x, state.z), -1.1);
    if (y - ground < 1.2) return;
    Object.assign(state, { y, vy: Math.min(vy, 0), onGround: false, swimming: false });
    if ('sprung' in state) state.sprung = 1e3;      // the horse: no fall from a change of body is a hard one
    if (state.prev) state.prev.y = y;
  }

  function shift(to) {
    const from = formNow();
    if (fallen || !FORMS.includes(to) || to === from || from === 'dolphin' || traveller.caught) return false;
    const b = traveller.body(), heading = b.heading ?? b.yaw, pitch = traveller.look.pitch;
    const climb = from === 'bird' ? Math.sin(flight.state.pitch) * flight.state.speed : 0;
    const along = from === 'bird' ? Math.cos(flight.state.pitch) * flight.state.speed : b.speed;
    const high = from === 'bird' ? b.pos[1] - 1.2 : legs ? legs.y : traveller.walker.state.y;
    const falling = legs ? legs.man.state.vy : from === 'horse' ? traveller.walker.state.vy : climb;
    traveller.setSinging(false);
    if (to === 'bird') {
      traveller.walker.place({ x: b.x, z: b.z, heading, speed: along });
      traveller.walker.state.y = Math.max(high, traveller.walker.state.y);
      legs = null;
      traveller.setGroundForm();
      traveller.look.yaw = heading;
      traveller.takeWing();
      // The push-off draws the horse springing from under the wings; the wings open at once here.
      traveller.launch = null;
    } else if (to === 'horse') {
      traveller.walker.place({ x: b.x, z: b.z, heading, speed: Math.min(along, 30) });
      aloft(traveller.walker.state, high, falling);
      legs = null;
      traveller.setGroundForm();
      traveller.look.yaw = heading;
      traveller.look.pitch = from === 'bird' ? -0.1 : pitch;
      camera.blend(0.3);
    } else {
      legs = createLegs(land, 'person', { x: b.x, z: b.z, heading });
      const s = legs.man.state, carry = Math.min(along, 14);
      Object.assign(s, { vx: Math.sin(heading) * carry, vz: -Math.cos(heading) * carry });
      aloft(s, high, falling);
      traveller.setGroundForm();
      traveller.look.yaw = heading;
      traveller.look.pitch = from === 'bird' ? -0.1 : pitch;
      camera.blend(0.3);
    }
    shiftedAt = time.now;
    shifts++;
    size();
    const at = combat.middle(me);
    fx.particles('spark', 34, at, { spread: 9, up: 4, size: 0.11, life: 0.55, colour: fx.HUES.gold, glow: 2.8, drag: 2, fall: 4 });
    fx.particles(to === 'bird' ? 'feather' : 'dust', 16, at, { spread: 6, up: 3, size: to === 'bird' ? 0.3 : 0.7, life: 1.1, alpha: 0.7, drag: 1.8, fall: to === 'bird' ? 1.5 : 0.6, grow: to === 'bird' ? 0 : 1.2 });
    fx.ring(at, { from: 0.4, to: 5, life: 0.3, width: 0.5, colour: fx.HUES.gold, power: 1.6 });
    fx.light(at, { colour: fx.HUES.gold, power: 5, reach: 22, life: 0.3 });
    // The wings say so themselves (takeWing); the other two are told the same way, without a touchdown.
    if (to !== 'bird') traveller.events.push(['transform', { to: 'human' }]);
    bus.emit('shift', { from, to });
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
    size();
    combat.shield(me, PLAYER.risen);
    game.setFade(0);
    bus.emit('respawn', { at: feet() });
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
      // F on foot is what it is on hooves: take wing.
      if (cmd.transform && shift('bird')) return;
      const look = opts.look || [0, 0], L = traveller.look;
      const strafe = opts.locked || cmd.lookX ? cmd.x : 0;
      L.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (opts.locked || cmd.lookX ? 0 : cmd.x * dt * 2.2);
      L.pitch = clamp(L.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
      legs.update(dt, { ...cmd, x: strafe }, L.yaw, opts.blockers || []);
      const s = legs.man.state;
      // Robes and a little art: the wizard comes down from any height on their feet.
      if (!s.onGround && s.vy < -PLAYER.drift) s.vy = -PLAYER.drift;
      const quick = clamp((legs.speed - 3) / 9);
      if (Math.abs(look[0]) + Math.abs(look[1]) < 0.5 && !cmd.lookX && quick > 0) L.yaw += wrap(legs.heading - L.yaw) * Math.min(1, dt * 1.4 * quick);
      for (const [name, data] of legs.man.drain()) if (name === 'step' || name === 'jump' || name === 'land' || name === 'splash') game.audio.event(name, data || {});
      traveller.setSinging(s.anim === 'sing');
      if (s.swimming && traveller.dive({ x: s.x, z: s.z, yaw: s.heading, speed: Math.max(s.speed, 8) })) return;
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

  const player = {
    combatant: me,
    FORMS,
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

    /** Changes body at once. Returns whether it did (not in the sea, not while fallen, not to the same). @param {'bird' | 'horse' | 'wizard'} to */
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

    // ---- for the root only
    // The hands are taken while fallen or staggered: the body does nothing it was not already doing.
    input(cmd) {
      if (!fallen && !combat.staggered(me)) return cmd;
      return { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, transform: false, sing: false, rollLeft: false, rollRight: false };
    },
    step(dt) {
      if (fallen && (fallen.t += dt) >= PLAYER.fallen) rise();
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
