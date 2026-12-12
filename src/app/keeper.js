// The traveller calls both ground bodies 'human'. Only the rider on foot owns
// a wanderer's skeleton. Keep the handoff here so flight, landings, hoofbeats
// and the ocean continue to go through the same traveller as the open world.
import { clamp, damp, wrap, smoothstep } from '../core/math.js';
import { HORSE, WIZARD } from '../sim/agility.js';
import { windDelay, fillsBreath } from '../world/constellations.js';
import { createLegs } from '../hunt/legs.js';

const REIN = { ...HORSE, limit: true, leap: 1.18, gather: 1.42 };
// Even a tap clears a wave for about a third of a second. Holding the
// leap buys more time, but commits the feet to a longer arc.
const STEP = { ...WIZARD, walk: 4.65, cut: 1.43, dodgeEvery: 0.76, glideOver: Infinity };
const angle = (a, b) => Math.atan2(b[0] - a.x, a.z - b[2]);

export function createKeeper({ traveller, flight, camera, land, living, audio, input }, crossing, emit) {
  const c = crossing.state, hero = c.hero, eye = traveller.look;
  let legs = null, lastHand = 10, lastShift = -10, buffer = 0, wasSpring = 0;
  let landingForm = '', blink = false, firstRide = !c.done.hart;
  const clear = () => { legs = null; buffer = wasSpring = 0; landingForm = ''; blink = false; };
  const onFoot = () => Boolean(legs);
  const form = () => legs ? 'human' : traveller.form === 'human' ? 'horse' : traveller.form;
  const target = () => c.wyrm?.hearts && c.wyrm.distance < 90 ? c.wyrm
    : c.bell?.active && c.bell.hearts ? c.bell
    : c.hart?.active && c.hart.hearts > 0 ? c.hart
    : c.predator?.distance < 27 ? c.predator : null;

  function human(from) {
    traveller.setGroundForm();
    legs = createLegs(land, 'person', from);
    const s = legs.man.state;
    const v = Math.min(11.5, from.speed || 0);
    s.vx = Math.sin(s.heading) * v;
    s.vz = -Math.cos(s.heading) * v;
    if (from.airborne) Object.assign(s, { onGround: false, y: from.y, vy: from.vy || 0 });
    traveller.setSinging(false);
    c.form = 'human';
  }

  function horse(faceStone = false) {
    if (!legs) return;
    const s = legs.man.state, pitch = faceStone ? -.15 : eye.pitch;
    const yaw = faceStone ? angle(s, c.mark.pos) : eye.yaw;
    clear();
    traveller.arrive(s.x, s.z, faceStone ? yaw : s.heading, { quiet: true, speed: s.speed });
    if (!s.onGround) Object.assign(traveller.walker.state, { onGround: false, y: s.y, vy: s.vy });
    Object.assign(eye, { yaw, pitch });
    c.form = 'horse';
  }

  function ground(spot) {
    clear();
    if (spot.form !== 'horse' || !c.done.hart) human(spot);
    else c.form = 'horse';
    eye.pitch = spot.pitch ?? -0.12;
    eye.yaw = spot.heading;
    lastHand = 10;
    lastShift = -10;
    camera.snap();
    for (let i = 0; i < 40; i++) traveller.aim(1 / 30);
  }

  function slipped() {
    buffer = 0;
    hero.roll = 0;
    hero.charge = hero.queued = 0;
    emit('roll', { pos: traveller.body().pos });
  }

  function faceThreat(dt, s, cmd, look, foe) {
    const hand = Math.abs(look[0]) + Math.abs(look[1]) > 0.5 || cmd.lookX || cmd.lookY;
    lastHand = hand ? 0 : lastHand + dt;
    eye.yaw += look[0] * 0.0024 + (cmd.lookX || 0) * dt * 2.6;
    eye.pitch = clamp(eye.pitch - look[1] * 0.002 - (cmd.lookY || 0) * dt * 1.8, -1.2, 1.05);
    const focus = foe || (c.hart?.variant && !c.hart.active && c.hart.distance < 32 ? c.hart : null);
    const snout = focus && focus === c.wyrm && focus.distance < 10;
    const bearing = focus ? angle(s, snout ? focus.actor.pos : focus.pos) : null;
    // Let the player pull the view away, but recover a charging beast even
    // when it passes over a shoulder. The camera never snaps 180 degrees.
    if (focus && lastHand > 0.22) {
      eye.yaw += clamp(wrap(bearing - eye.yaw) * 7, -4.7, 4.7) * dt;
      const high = focus === c.wyrm;
      const pitch = Math.atan2(focus.pos[1] - s.y - 0.55, focus.distance + 3);
      eye.pitch = damp(eye.pitch, high ? clamp(pitch * .52, -.12, .24) : clamp(pitch - 0.095, -0.48, 0.32), 4.4, dt);
    } else if (!foe && lastHand > 0.6 && !s.dodge && s.onGround && cmd.y > 0.18) {
      eye.yaw += wrap(s.heading - eye.yaw) * Math.min(1, dt * 1.8);
      eye.pitch = damp(eye.pitch, -0.12, 0.65, dt);
    }
    return bearing;
  }

  function updateGround(dt, cmd, opts) {
    const look = opts.look || [0, 0], s = legs.man.state;
    const foe = target();
    const bearing = faceThreat(dt, s, cmd, look, foe);
    const agile = { ...STEP, face: foe ? bearing : null };
    if (blink) {
      const a = eye.yaw + Math.atan2(cmd.x, cmd.y || 0.001);
      agile.blink = [Math.sin(a), -Math.cos(a)];
      blink = false;
    }
    if (buffer > 0 && !traveller.caught) {
      const move = Math.hypot(cmd.x, cmd.y) > 0.1;
      const a = eye.yaw + (move ? Math.atan2(cmd.x, cmd.y) : (cmd.rollRight ? 1 : -1) * Math.PI / 2);
      agile.dodge = [Math.sin(a), -Math.cos(a)];
    }
    if (hero.charge > 0) agile.walk = agile.run = 2.75;
    const blocks = (opts.blockers || []).filter(b => Math.hypot(b.x - s.x, b.z - s.z) > 0.6);
    if (foe && foe !== c.wyrm && foe !== c.predator && foe.phase !== 'rush') blocks.push({ x: foe.pos[0], z: foe.pos[2], r: 1.28 });
    legs.update(dt, traveller.caught ? { agile } : { ...cmd, sing: cmd.sing && c.near && !foe, agile }, eye.yaw, blocks);
    for (const [name, data] of legs.man.drain()) {
      if (name === 'dodge') slipped();
      else if (name === 'blink') gust();
      else if (['step', 'jump', 'land', 'splash'].includes(name)) audio.event(name, data || {});
    }
    traveller.setSinging(s.anim === 'sing');
    if (s.swimming && traveller.dive({ x: s.x, z: s.z, yaw: s.heading, speed: Math.max(s.speed, 8) })) return;
    if (cmd.rollRight && !foe && !traveller.caught) traveller.events.push(['read']);
    Object.assign(traveller.walker.state, { x: s.x, y: s.y, z: s.z, heading: s.heading, speed: s.speed, vy: 0 });
  }

  // Unlocks gate all paths into a form, including a dive through the water
  // plane, a pad press and the contextual handoff at the end of a run.
  traveller.setExtension({
    active: onFoot,
    body: look => ({ ...legs.body(look), keeper: true, run: 0, skid: 0, gait: legs.man.state.anim }),
    pose: alpha => {
      const p = legs.man.pose(alpha);
      return { ...flight.pose(alpha), pos: [p.x, p.y + 1.4, p.z], yaw: p.heading };
    },
    figure: () => null,
    aim: (dt, opts) => camera.follow(dt, legs.man.pose(1), eye, opts),
    updateGround,
    perch: () => c.fight ? null : c.perch,
    canDive: () => c.done.home,
    onDive: clear, onWake: clear, onReset: clear,
    onSeized() { legs?.man.hold('hurt', 2.6); },
  });
  input.journey(true);

  function gust() {
    hero.wind = hero.windDelay = windDelay(c);
    hero.flare = 1;
    hero.safe = Math.max(hero.safe, 0.38);
    emit('gust', { pos: traveller.body().pos });
  }

  function airborne(cmd, gusting, dt) {
    if (gusting && !traveller.swoop) {
      flight.surge();
      if (fillsBreath(c)) {
        flight.state.breath = 1;
        flight.state.blown = false;
      }
      gust();
      if (c.done.fire) c.ember = 3.5;
    }
    // The rescued singers lift a bird flying toward the mountain. The
    // player banks, dives and can leave the current at any time.
    const s = flight.state, p = c.mountain.pos;
    const dx = p[0] - s.pos[0], dz = p[2] - s.pos[2], distance = Math.hypot(dx, dz);
    const angle = Math.abs(wrap(Math.atan2(dx, -dz) - s.yaw));
    const along = c.trackFire && !c.fight && !traveller.swoop && cmd.flap && !cmd.dive
      ? smoothstep(.74, .18, angle) * smoothstep(480, 2400, distance) : 0;
    c.current = damp(c.current, along, along ? 1.45 : 3, dt);
    cmd.highWind = Math.max(c.current, smoothstep(0, .9, c.ember));
    if (c.current > .1) cmd.climb = clamp(Math.atan2(p[1] + 390 - s.pos[1], distance), -.36, .62);
    if (cmd.gallop || cmd.walk) cmd.transform = !traveller.landing && !traveller.swoop;
    if (cmd.transform) landingForm = traveller.swoop ? '' : cmd.walk ? 'human' : cmd.gallop ? 'horse' : c.perch?.form;
    if (!c.done.home && !c.perch && cmd.transform && !traveller.swoop && land.heightAt(flight.state.pos[0], flight.state.pos[2]) < -1.65) {
      cmd.transform = false;
      crossing.tell('Open water', 'Fly over land to set down.', 2.8);
    }
    return cmd;
  }

  function reins(cmd, gusting, dt) {
    const side = cmd.x > 0 || cmd.rollRight ? 1 : -1;
    cmd.agile = { ...REIN, dodge: buffer && hero.roll >= 0.75 ? side : 0 };
    if (gusting && !traveller.walker.state.swimming && !traveller.walker.state.busy) {
      cmd.agile.bolt = true;
      gust();
    }
    const h = c.herd;
    if (c.parting && Math.abs(cmd.x) < 0.25 && c.parting.age < 2.7) {
      cmd.agile.pace = 24 + 8 * c.parting.age;
    }
    if (h?.active && h.to) {
      const a = angle(traveller.walker.state, h.to);
      // Match her pace while spurring. A hand on either rein wins.
      if (Math.abs(cmd.x) < 0.25 && (cmd.run || cmd.y > 0)) {
        eye.yaw += clamp(wrap(a - eye.yaw) * 5, -3, 3) * dt;
        eye.pitch = damp(eye.pitch, -0.08, 3, dt);
        if (cmd.run && cmd.y >= 0) cmd.y = 1;
      }
      cmd.agile.pace = h.pace;
    }
    if (target()) cmd.rollRight = false;
  }

  function command(cmd, dt) {
    const was = form();
    if (traveller.caught) return { ...cmd, transform: false };
    const gusting = cmd.wind && c.done.herd && !hero.wind && !hero.hurt;
    if (was === 'bird') return airborne(cmd, gusting, dt);
    if (was === 'dolphin' || was === 'landing') return cmd;
    const wantBird = c.done.stone && (cmd.wing || (cmd.transform && was === 'horse'));
    const wantHorse = c.done.hart && (cmd.gallop || cmd.transform);
    const wantFoot = cmd.walk || (cmd.transform && !c.done.stone);
    cmd.transform = false;
    if (!c.watch && !c.escape && !c.listen && c.time - lastShift > 0.32 && !hero.hurt) {
      if (wantBird) {
        horse();
        cmd.transform = true;
        return cmd;
      }
      // The battle can end facing any direction. Reveal the bay between
      // the ears on the first ride. Later changes preserve the player's view.
      const reveal = firstRide && c.mark?.kind === 'stone' && c.distance > 50;
      if (was === 'human' && wantHorse) {
        horse(reveal);
        firstRide = false;
      }
      else if (was === 'horse' && wantFoot) {
        const b = traveller.body();
        human({ ...b, vy: traveller.walker.state.vy });
      }
      if (was !== form()) {
        lastShift = c.time;
        hero.charge = hero.queued = 0;
        hero.shift = .54;
        emit('shift', { pos: traveller.body().pos });
        camera.blend(reveal ? 1.08 : .35, false, reveal);
      }
    }
    const dodge = cmd.dodge || cmd.rollLeft || (cmd.rollRight && !!target());
    buffer = dodge ? 0.165 : Math.max(0, buffer - dt);
    blink = gusting && !!legs;
    if (!legs) reins(cmd, gusting, dt);
    return cmd;
  }

  function after() {
    if (traveller.form === 'human' && landingForm) {
      if (landingForm === 'human') {
        human(traveller.body());
        camera.blend(0.4);
      }
      landingForm = '';
    }
    c.form = form();
    if (c.form === 'horse') {
      const spring = traveller.walker.state.spring;
      if (spring > wasSpring) slipped();
      wasSpring = spring;
    }
  }
  function wound() {
    if (legs) {
      legs.man.hold('hurt', 0.32);
      const s = legs.man.state;
      s.vx = -Math.sin(eye.yaw) * 10;
      s.vz = Math.cos(eye.yaw) * 10;
    } else if (form() === 'horse') traveller.walker.hold('hurt', 0.32);
  }
  // A little space to see a rising antler, both of the bell's arms
  // or the span of the dragon. Manual camera input still wins.
  function frameGround(aim) {
    if (c.listen && !c.escape) {
      const [x, y, z] = c.mark.pos;
      aim.focus = { x, y: y + 2.8, z };
      aim.soft = { near: 22, far: 35, most: 0.74, back: 1.4, wide: 0.08, give: c.listen };
    }
    const farewell = c.parting;
    if (farewell && farewell.age < 3.8) {
      const give = smoothstep(0.05, 0.65, traveller.looked) * smoothstep(2.25, 1.1, farewell.age);
      aim.focus = farewell.mare;
      aim.soft = { near: 65, far: 142, most: 0.22, back: 3.6, wide: 0.15, give };
    }
    const foe = c.hart || c.bell;
    if (foe?.active) {
      const [x, y, z] = foe.pos;
      aim.focus = { x, y: y + (c.bell ? 2.1 : 0.8), z };
      aim.soft = { near: 25, far: 41, most: 0.24, back: 2.15 + foe.red * 1.3, wide: 0.12, give: 1 };
    }
    const dragon = c.wyrm;
    if (dragon && (dragon.hearts || dragon.time < 5)) {
      const [x, y, z] = dragon.actor.pos;
      const free = !dragon.hearts;
      const give = smoothstep(.18, .46, lastHand) * (free ? smoothstep(5, 2.1, dragon.time) : 1);
      aim.focus = { x, y: y + (free ? 0 : 2.7), z };
      aim.soft = { near: 62, far: 118, most: .145, back: 2.6, wide: .125, give };
    }
  }
  function view(picture, alpha) {
    if (c.wyrm && (c.wyrm.hearts || c.wyrm.time <= 14)) picture.dragon = c.wyrm.actor;
    if (!legs || camera.mode === 'eyes') return;
    if (picture.playing && !picture.calm) {
      // Pull in on the inhalation, give the frame back on contact.
      const load = smoothstep(0, 0.6, hero.charge);
      const recoil = hero.shot ? smoothstep(0.26, 0, hero.shot.age) * Math.min(2, hero.shot.power) : 0;
      picture.camera.fov += 0.035 * recoil - 0.077 * load;
    }
    const p = legs.man.pose(alpha);
    const wind = living.life.wind;
    picture.wanderer = { ...p, wind: [wind[0] * 3, wind[1] * 3], appear: 1, hero, oath: c.oath };
    picture.mount = null;
    picture.hideBird = true;
    picture.playerPos = [p.x, p.y, p.z];
  }
  function leave() {
    horse();
    traveller.setExtension(null);
    input.journey(false);
  }
  return { ground, command, after, wound, frameGround, view, leave, onFoot };
}
