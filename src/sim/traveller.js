// The traveller, in either shape: a bird that can set down and run, a horse that can take
// wing again, and what happens when something takes them. Momentum passes between the two.
// Inside, the ground form still answers to 'human'.
import { createMount, PACE } from './mount.js';
import { CUT, strokeAt, strokeAhead } from '../world/carving.js';
import { forwardOf } from './flight.js';
import { createRng, hashInts } from '../core/rng.js';
import { clamp, lerp, smoothstep, TAU, V } from '../core/math.js';

const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const TAKEN = 1.9;      // seconds from being caught until you wake somewhere else
const OVER = 4.3;       // and until the dark has lifted

export function createTraveller({ land, flight, camera, effects, seed }) {
  const walker = createMount(land);
  const rng = createRng(hashInts(seed, 0x7a5e));
  const t = {
    form: 'bird',                       // 'bird' | 'landing' | 'human'
    look: { yaw: 0, pitch: -0.12 },
    appear: 0, lift: 0, landing: null, caught: null, singing: false, events: [],
    handoff: true,                      // off only to judge what momentum adds
    guide: true,                        // off only to judge what the carved curve does
    seed42: seed === 42,
    looked: 9,                          // seconds since the eyes were last turned by hand
  };

  // A scatter of down and light where one shape becomes the other.
  function burst(at) {
    for (let i = 0; i < 90; i++) {
      const a = rng() * TAU, u = rng() * 2 - 1, r = Math.sqrt(1 - u * u);
      const k = 1.2 + rng() * 3.4;
      const v = [Math.cos(a) * r * k, u * 1.8 + 1.3, Math.sin(a) * r * k];
      effects.emit([at[0] + v[0] * 0.14, at[1] + u * 0.7, at[2] + v[2] * 0.14], v, rng() < 0.55 ? [1.0, 0.84, 0.56] : [0.93, 0.95, 1.0], 0.02 + rng() * 0.055, 0.6 + rng() * 1.1);
    }
  }

  const ground = (x, z) => land.heightAt(x, z);

  // Somewhere ahead gentle enough to stand, or the reason there is none.
  function landingSpot() {
    const s = flight.state;
    const above = s.pos[1] - Math.max(ground(s.pos[0], s.pos[2]), 0);
    if (above > 80) return { why: 'Come lower to set down' };
    const reach = clamp(s.speed * 0.4, 9, 26) + above * 0.4;
    const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    let wet = 0;
    for (const [ahead, side] of [[1, 0], [0.65, 0], [1.45, 0], [1, -0.5], [1, 0.5], [2.1, 0], [0.35, 0], [1.5, -0.9], [1.5, 0.9], [2.8, 0]]) {
      const x = s.pos[0] + (fx * ahead - fz * side) * reach, z = s.pos[2] + (fz * ahead + fx * side) * reach;
      const h = ground(x, z);
      if (h < -2.6) { wet++; continue; }
      const slope = Math.hypot(ground(x + 1.5, z) - ground(x - 1.5, z), ground(x, z + 1.5) - ground(x, z - 1.5)) / 3;
      if (slope > 1.05) continue;
      return { x, z, h };
    }
    return { why: wet > 5 ? 'Nothing but deep water below' : 'Too steep to set down here' };
  }

  // What the traveller means to do on touching down: run on, trot out, or halt.
  const intent = (cmd, was) => (cmd.run ? 'gallop' : cmd.y > 0.3 ? 'canter' : cmd.y < -0.3 ? 'halt' : was);
  const touching = (L) => (!t.handoff ? 0 : L.intent === 'gallop' ? clamp(L.speed0 * 0.45, 13, PACE.gallop) : L.intent === 'canter' ? PACE.canter : L.intent === 'halt' ? 0 : PACE.trot);

  function setDown(spot, cmd) {
    const s = flight.state;
    const p0 = [...s.pos];
    const p1 = [spot.x, Math.max(spot.h, -1.1) + 1.45, spot.z];
    const d = V.dist(p0, p1);
    const L = { t: 0, p0, p1, spot, yaw0: s.yaw, pitch0: s.pitch, speed0: s.speed, intent: intent(cmd, 'trot') };
    const end = Math.max(touching(L), 3);
    L.T = clamp((2 * d) / (Math.min(s.speed, 38) + end), 0.75, 2.5);
    L.yaw = Math.atan2(p1[0] - p0[0], -(p1[2] - p0[2]));
    L.v0 = V.scale(forwardOf(s.yaw, s.pitch), Math.min(s.speed, (d / L.T) * 1.8));
    t.landing = L;
    t.form = 'landing';
  }

  function glide(dt, cmd) {
    const L = t.landing;
    L.t += dt;
    L.intent = intent(cmd, L.intent);
    const k = clamp(L.t / L.T);
    const end = touching(L);
    const v1 = [Math.sin(L.yaw) * Math.max(end, 2.5), -1.4, -Math.cos(L.yaw) * Math.max(end, 2.5)];
    const k2 = k * k, k3 = k2 * k;
    const pos = [0, 1, 2].map((i) => (2 * k3 - 3 * k2 + 1) * L.p0[i] + (k3 - 2 * k2 + k) * L.T * L.v0[i] + (-2 * k3 + 3 * k2) * L.p1[i] + (k3 - k2) * L.T * v1[i]);
    pos[1] = Math.max(pos[1], Math.max(ground(pos[0], pos[2]), -1.1) + 1.2 + (1 - k) * 0.5);
    const yaw = L.yaw0 + turnTo(L.yaw0, L.yaw) * smoothstep(0, 0.5, k);
    // A skim stays flat; a halt rears back hard against the air.
    const flare = L.intent === 'halt' ? 0.75 : L.intent === 'gallop' ? 0.12 : 0.42;
    const pitch = k < 0.6 ? lerp(L.pitch0, -0.18, smoothstep(0, 0.4, k)) : lerp(-0.18, flare, smoothstep(0.6, 0.95, k));
    flight.guide(dt, { pos, yaw, pitch, speed: lerp(L.speed0, Math.max(end, 4), k), flap: k > 0.55 && L.intent !== 'gallop' ? 1 : 0.12 });
    if (k >= 1) arrive(L.spot.x, L.spot.z, L.yaw, { speed: end });
  }

  // Four hooves on the ground at (x, z), still carrying whatever speed was brought.
  function arrive(x, z, heading, { quiet = false, speed = 0 } = {}) {
    walker.place({ x, z, heading, speed });
    t.form = 'human';
    t.landing = null;
    t.lift = 0;
    t.look.yaw = heading;
    t.look.pitch = -0.1;
    t.appear = quiet ? 1 : 0;
    camera.blend(quiet ? 0.01 : speed > 8 ? 0.55 : 1.0);
    if (quiet) return;
    burst([walker.state.x, walker.state.y + 1.0, walker.state.z]);
    t.events.push(['transform', { to: 'human' }]);
  }

  function takeWing() {
    const w = walker.state;
    const at = [w.x, Math.max(w.y, 0) + 1.9, w.z];
    const v = Math.max(0, w.speed);
    const running = t.handoff && v > 3;
    // A gallop carries straight into the first wingbeat, off the slope it was on.
    const yaw = running ? w.heading : t.look.yaw;
    const pitch = running && v > 7 ? clamp(0.3 + w.slope * 0.8 + w.vy * 0.025, 0.12, 0.62) : 0.55;
    const speed = running ? Math.max(23, v * 1.55 + 7) : 23;
    flight.place({ x: at[0], y: at[1], z: at[2], yaw, pitch, speed });
    t.look.yaw = yaw;
    t.form = 'bird';
    t.lift = 1.8;
    stopSong();
    camera.snap();
    camera.blend(running ? 0.6 : 0.9);
    burst([at[0], at[1] - 0.6, at[2]]);
    t.events.push(['transform', { to: 'bird' }]);
  }

  function stopSong() {
    if (t.singing) {
      t.singing = false;
      t.events.push(['song', { on: false }]);
    }
  }

  // Something has you.
  t.seize = (by) => {
    if (t.caught) return false;
    t.caught = { t: 0, by, moved: false };
    if (t.form === 'human') walker.hold('hurt', 2.6);
    stopSong();
    t.events.push(['caught', { by }]);
    return true;
  };

  // You wake on the wing, somewhere else.
  t.wake = (spot) => {
    t.form = 'bird';
    t.landing = null;
    t.lift = 0;
    flight.place(spot);
    camera.snap();
  };

  // How far the dark has closed, 0..1.
  t.dark = () => {
    const c = t.caught;
    if (!c) return 0;
    return c.t < 0.75 ? smoothstep(0, 0.75, c.t) : c.t < 2.2 ? 1 : 1 - smoothstep(2.2, OVER, c.t);
  };

  t.update = (dt, cmd, { look = [0, 0], locked = false, blockers = [], obstacles = [], simTime = 0 } = {}) => {
    const c = t.caught;
    if (c) {
      c.t += dt;
      if (!c.moved && c.t >= TAKEN) {
        c.moved = true;
        t.events.push(['relocate', { by: c.by }]);
      }
      if (c.t >= OVER) t.caught = null;
    }
    const held = c && c.t < 3.2;

    if (cmd.transform && !held) {
      if (t.form === 'human') takeWing();
      else if (t.form === 'bird' && t.lift < 0.6) {
        const spot = landingSpot();
        if (spot.why) t.events.push(['refuse', { why: spot.why }]);
        else setDown(spot, cmd);
      }
    }

    if (t.form === 'landing') glide(dt, cmd);
    else if (t.form === 'bird') {
      let wings = held ? { ...flight.autopilot(simTime) } : cmd;
      if (t.lift > 0) {
        t.lift -= dt;
        wings = { ...wings, flap: true, y: Math.abs(wings.y) < 0.1 ? 0.16 : wings.y };
      }
      flight.update(dt, wings, obstacles, simTime);
    } else {
      // Look around: the pointer or a stick turns the eyes; without either, A and D do.
      const strafe = locked || cmd.lookX ? cmd.x : 0;
      const turnedByHand = Math.abs(look[0]) + Math.abs(look[1]) > 0.5 || cmd.lookX || cmd.lookY || (!locked && Math.abs(cmd.x) > 0.1);
      t.looked = turnedByHand ? 0 : t.looked + dt;
      let within = 0, path = null;        // how far into the carved cut, and which way it runs
      if (!held) {
        t.look.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6 + (locked || cmd.lookX ? 0 : cmd.x * dt * 1.9);
        t.look.pitch = clamp(t.look.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
        // In the carved cut, left alone, the horse keeps to the curve and the eyes go with
        // it; and while the curve comes round near the notch across the water, the eyes
        // leave the path and settle there.
        const cut = t.seed42 && t.guide && t.looked > 0.8 ? strokeAt(walker.state.x, walker.state.z) : null;
        within = cut ? cut.here * (1 - smoothstep(2.1, 3.6, Math.abs(cut.across))) : 0;
        if (within > 0.05) {
          path = strokeAhead(walker.state.x, walker.state.z, walker.state.heading);
          const gaze = Math.abs(turnTo(path, CUT.notch)) < 0.9 ? CUT.notch : path;
          t.look.yaw += turnTo(t.look.yaw, gaze) * Math.min(1, dt * 1.9 * within);
          t.look.pitch += (-0.07 - t.look.pitch) * Math.min(1, dt * 1.2 * within);
        }
        // Running, the eyes settle behind the ears on their own.
        const quick = smoothstep(2, 11, walker.state.speed) * (1 - within);
        if (t.looked > 1.1 && quick > 0) {
          t.look.yaw += turnTo(t.look.yaw, walker.state.heading) * Math.min(1, dt * 1.7 * quick);
          t.look.pitch += (-0.12 - t.look.pitch) * Math.min(1, dt * 0.7 * quick);
        }
      }
      t.appear = Math.min(1, t.appear + dt / 0.75);
      const legs = held ? {} : { x: strafe, y: cmd.y, run: cmd.run, jump: cmd.jump, crouch: cmd.crouch, sing: cmd.sing };
      walker.update(dt, legs, path === null ? t.look.yaw : t.look.yaw + turnTo(t.look.yaw, path) * smoothstep(0.05, 0.6, within), blockers);
      for (const [name, data] of walker.drain()) t.events.push([name, data]);
      const singing = !held && !!cmd.sing && walker.state.anim === 'sing';
      if (singing !== t.singing) {
        t.singing = singing;
        t.events.push(['song', { on: singing }]);
      }
      if (cmd.rollRight && !held) t.events.push(['read']);
    }
  };

  // The player's body, whatever its shape, as the rest of the world sees it.
  t.body = () => {
    if (t.form === 'human') {
      const w = walker.state;
      return {
        form: 'human', pos: [w.x, w.y + 1.4, w.z], x: w.x, y: w.y, z: w.z, yaw: t.look.yaw, heading: w.heading, pitch: t.look.pitch,
        speed: Math.abs(w.speed), agl: 2, roll: w.lean, skim: 0, tuck: 0, flapEffort: 0, crouch: w.crouch, swimming: w.swimming, surface: w.surface,
        gait: w.gait, breath: w.wind, winded: w.winded,
        airborne: !w.onGround && !w.swimming, singing: t.singing,
      };
    }
    const s = flight.state;
    return {
      form: 'bird', pos: s.pos, x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw, heading: s.yaw, pitch: s.pitch,
      speed: s.speed, agl: s.agl, roll: s.roll, skim: s.skim, tuck: s.tuck, flapEffort: s.flapEffort, crouch: false, swimming: false, surface: 'grass',
      breath: s.breath, winded: s.blown, sprint: s.sprint,
    };
  };

  t.pose = (alpha) => {
    const p = flight.pose(alpha);
    if (t.form !== 'human') return p;
    const w = walker.pose(alpha);
    return { ...p, pos: [w.x, w.y + 1.4, w.z], yaw: w.heading };
  };

  // The horse as it is drawn (view.mount).
  t.figure = (alpha, breeze) => (t.form === 'human' ? { ...walker.pose(alpha), breeze, appear: t.appear } : null);

  t.aim = (dt, opts = {}) => {
    if (t.form === 'human') camera.follow(dt, walker.pose(1), t.look, opts);
    else camera.update(dt, flight.pose(1), flight.state, opts);
  };

  t.drain = () => t.events.splice(0);
  t.walker = walker;
  t.arrive = arrive;
  t.takeWing = takeWing;
  t.reset = () => {
    t.form = 'bird';
    t.landing = null;
    t.caught = null;
    t.lift = 0;
    stopSong();
  };
  return t;
}
