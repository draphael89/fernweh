// The eye folds the last few seconds of the player's own route. Preserve the
// individual collision-tested steps, including bends around canyon walls.
import { V, clamp, damp, smoothstep } from '../core/math.js';
import { abyssalPod, nearbyAbyssalTerritories } from '../world/abyssal-eye.js';
import { RIDGE_SPEED, RIDGE_RELEASE } from '../world/choir-reef-pose.js';
import {GILL_PATH} from '../world/choir-gill.js';
import {createGillBreath} from './choir-gill.js';
import { RIDGE_CROWN } from '../world/choir-ridge.js';
import { seaObstacleAt } from '../world/sea-sites.js';
import { createOculusAwakening } from './oculus-awakening.js';
import { approachChoir, choirPose, choirEyeAim, CHOIR_NOTES, lookBackAtChoir, reefPose } from './unblinking-choir.js';
import { forwardOf } from './flight.js';

const sonarLid = remaining => smoothstep(4.6, 4.39, remaining) * smoothstep(0, .68, remaining);
// The crown sits on the outside of the bend, 402 m along the sculpt's suture.
const CROWN_ARRIVAL = RIDGE_CROWN.axial/RIDGE_SPEED;

export function createAbyssalEye(seed, land) {
  let site = null,
    view = null,
    survey = 0,
    visibleAt = 0,
    clear = false;
  let gaze = 0,
    warp = 0,
    grace = 0,
    warned = false,
    watched = false,
    yaw = [],
    pitch = [],
    neighbours = [],
    closed = [],
    leadIndex = -1;
  let awakening = null;
  const choirs = new Map();
  const gill = createGillBreath();
  let clearEyes = [];
  let history = [],
    folding = null,
    last = null;
  function reset() {
    site = view = folding = last = awakening = null;
    survey = visibleAt = gaze = warp = grace = 0;
    clear = warned = watched = false;
    yaw = [];
    pitch = [];
    neighbours = [];
    closed = [];
    clearEyes = [];
    choirs.clear();
    gill.reset();
    leadIndex = -1;
    history = [];
  }
  function blink(emit) {
    if (!view || !clear || view.distance > 88 || folding || grace > 0) return false;
    const opening = view.choirRole === 0 && view.choirBloom > .72 && view.shut < .3;
    if (gaze <= .04 && !(view.turnBend > .16 && view.shut < .58) && !opening) return false;
    closed[leadIndex] = 4.6;
    if (view.choir) {
      const clock = choirs.get(view.id);
      clock.closedUntil[leadIndex] = clock.time + 4.6;
    }
    // A solitary eye stays blind. In a choir the nearest open sister can
    // answer after a short rest. A swimmer can use that rest to turn or run.
    grace = view.choir ? 0.95 : 4.6;
    gaze = 0;
    warned = false;
    emit('break', view);
    return true;
  }
  function lineOfSight(from, to) {
    const direction = V.norm(V.sub(to, from)),
      distance = V.dist(to, from);
    if (land.soundSeabed({ x: from[0], y: from[1], z: from[2] }, direction, distance)) return false;
    for (let d = 3; d < distance; d += 3)
      if (seaObstacleAt(seed, ...V.mad(from, direction, d), land)) return false;
    return true;
  }
  function step(dt, body, eye, time, ready, emit, reefReady = true, reefCollider = null, ridgeArt = null) {
    if (body.form !== 'dolphin' || body.y > -115 || body.airborne || (last && V.dist(last, body.pos) > 28)) {
      reset();
      if (body.form !== 'dolphin' || body.y > -115 || body.airborne) return;
    }
    last = [...body.pos];
    survey -= dt;
    if (survey <= 0 && !folding) {
      survey = 0.45;
      const [next, ...nearby] = nearbyAbyssalTerritories(seed, body, land);
      neighbours = nearby;
      for (const [id,clock] of choirs) {
        if (clock.keepRidgeBreath) continue;
        if (id !== next?.id && !nearby.some(other => other.id === id)) choirs.delete(id);
      }
      if (next?.id !== site?.id) {
        gaze = warp = grace = 0;
        warned = watched = clear = false;
        visibleAt = 0;
        yaw = [];
        pitch = [];
        closed = [];
        clearEyes = [];
        history = [];
      }
      site = next;
    }
    if (!site) {
      view = awakening = null;
      gill.reset();
      return;
    }
    if (!folding) {
      history.push({ pos: [...body.pos], time });
      while (history.length && history[0].time < time - 3.6) history.shift();
    }
    const nose = forwardOf(body.yaw, body.pitch),
      animals = abyssalPod(site, time);
    const ridge = site.onRidge ? site : neighbours.find(other => other.onRidge);
    let reveal = null;
    if (ridge) {
      awakening ??= createOculusAwakening(ridge,land);
      const sentinel = site.onRidge ? animals[0] : abyssalPod(ridge,time)[0];
      reveal = awakening(dt,sentinel,body,eye,ready && site.onRidge && view?.id === ridge.id && clear);
      if (site.onRidge) animals[0] = { ...sentinel, ...reveal };
    } else awakening = null;
    let choirClock;
    if (site.choir) {
      if (!choirs.has(site.id)) {
        choirs.set(site.id, { attention: 0, openedAt: null, seen: 0, sounded: 0, closedUntil: [-Infinity, -Infinity, -Infinity] });
      }
      choirClock = choirs.get(site.id);
      choirClock.time = time;
    }
    const metrics = animals.map((animal, index) => {
      const delta = V.sub(body.pos, animal.center),
        d = V.len(delta);
      if (site.onRidge) {
        yaw[index] = reveal.yaw;
        pitch[index] = reveal.pitch;
      } else {
        const wanted = Math.atan2(delta[0], delta[2]);
        yaw[index] ??= wanted;
        const turn = Math.atan2(Math.sin(wanted-yaw[index]),Math.cos(wanted-yaw[index]));
        yaw[index] += clamp(turn,-dt*.78,dt*.78);
        const elevation = clamp(Math.atan2(delta[1],Math.hypot(delta[0],delta[2])),-.82,.82);
        pitch[index] = damp(pitch[index] ?? elevation,elevation,1.1,dt);
      }
      const cp = Math.cos(pitch[index]),
        sp = Math.sin(pitch[index]);
      const forward = 5 * cp - sp;
      const scale = animal.scale;
      const pupil = [
        animal.center[0] + Math.sin(yaw[index]) * forward * scale,
        animal.center[1] + (cp + 5 * sp) * scale,
        animal.center[2] + Math.cos(yaw[index]) * forward * scale,
      ];
      const bearing = V.norm(V.sub(pupil, body.pos));
      if (site.choir) animal.eyeAim = choirEyeAim(V.sub(body.pos, pupil), yaw[index], pitch[index]);
      const fromCamera = V.norm(V.sub(pupil, eye.pos));
      const facing = V.dot(nose, bearing), sight = V.dot(eye.forward, fromCamera);
      let inFrame = sight > .70;
      if (site.choir && eye.aspect && eye.fov) {
        const height = sight * Math.tan(eye.fov / 2);
        inFrame = Math.abs(V.dot(fromCamera, eye.up)) < height &&
          Math.abs(V.dot(fromCamera, eye.right)) < height * eye.aspect;
      }
      closed[index] = Math.max(0, choirClock ? choirClock.closedUntil[index] - time : (closed[index] || 0) - dt);
      const score = facing + 0.22 * sight - d / 160 - (closed[index] > 0.25 ? 5 : 0);
      return { d, facing, sight, inFrame, pupil, score };
    });
    if (visibleAt <= time || !clearEyes.length) {
      visibleAt = time + 0.14;
      const clearReef = (from, to) => !reefCollider?.between(from, to);
      clearEyes = metrics.map(({pupil}) => V.dist(pupil, body.pos) < (site.choir ? 164 : 112) &&
        clearReef(body.pos, pupil) && clearReef(eye.pos, pupil) &&
        lineOfSight(body.pos, pupil) &&
        (V.dist(eye.pos, body.pos) < 2 || lineOfSight(eye.pos, pupil)));
    }
    let choirAge = -1;
    let firstBreath = false;
    if (choirClock) {
      const first = metrics[0];
      const observed = ready && clearEyes[0] && first.d < 103 && first.inFrame && first.sight > .70;
      choirAge = approachChoir(choirClock, dt, time, observed);
      const offset = V.sub(body.pos, [site.x, site.y, site.z]);
      if (choirAge >= 0 && !choirClock.arrival) choirClock.arrival = V.norm(offset);
      const watching = clearEyes.every(Boolean) && closed.every(lid => lid <= 0);
      const framed = metrics.filter(m => m.inFrame).length;
      const enoughInFrame = framed === 3 || (eye.aspect < 1 && framed >= 2);
      const ridgeSettled = !site.canyonRidge || !ridgeArt || ridgeArt.ridgeSettled;
      firstBreath = lookBackAtChoir(choirClock, offset, dt, time,
        choirAge >= 3.65 && !folding && watching && enoughInFrame && first.sight > .58, ready && reefReady && ridgeSettled);
      if (firstBreath && site.canyonRidge) choirClock.keepRidgeBreath = true;
      for (let i = 0; i < animals.length; i++) Object.assign(animals[i], choirPose(site.id, i, choirAge));
    }
    const deepBasin = site.choir ? site : neighbours.find(other => other.choir);
    const choirReef = deepBasin ? reefPose(deepBasin, choirs.get(deepBasin.id), time) : null;
    const fork = site.canyonRidge ? site : neighbours.find(other => other.canyonRidge);
    const forkClock = fork && choirs.get(fork.id);
    const choirRidge = !fork ? null : fork === deepBasin ? choirReef : reefPose(fork, forkClock, time);
    if (choirRidge && ridgeArt?.gill?.loaded) {
      choirRidge.gill = gill.step(dt,V.sub(body.pos,choirRidge.center),ready && !folding);
    } else gill.reset();
    const breathing = site.choir && choirReef.witnessed &&
      (site.canyonRidge ? choirReef.waveAge < RIDGE_RELEASE : choirReef.phase < 1);
    // Pick an actual visible, open eye. The first light belongs to the
    // middle singer even if one of the watchers happens to be nearer.
    let active = 0, best = -Infinity;
    for (let i = 0; i < metrics.length; i++) {
      const score = metrics[i].score - (clearEyes[i] ? 0 : 8);
      if (score > best) { best = score; active = i; }
    }
    if (site.choir && choirAge < 3.4 && clearEyes[0] && closed[0] === 0) active = 0;
    const { d, facing, sight } = metrics[active];
    clear = clearEyes[active];
    leadIndex = active;
    grace = Math.max(0, grace - dt);
    const eyeContact =
      clear && ready && d < 81 && facing > 0.36 && sight > 0.18 && grace === 0 && closed[active] === 0 &&
      (!site.onRidge || reveal.turn > .80) && (!site.choir || (choirAge > 3.65 && !breathing));
    if (!folding) {
      gaze = clamp(
        gaze + dt * (eyeContact ? (0.26 + 0.37 * (1 - smoothstep(18, 77, d))) * (site.choir ? 1.18 : 1) : -0.96),
        0,
        1,
      );
      if (gaze < 0.06) warned = false;
    }
    warp = damp(warp, folding ? 1 : smoothstep(0.12, 0.98, gaze), folding ? 13 : 5, dt);
    const shots = animals.map((a, index) => ({
      ...a,
      eyePosition: metrics[index].pupil,
      yaw: yaw[index],
      pitch: pitch[index],
      focus: a.focus ?? body.pos,
      choir: site.choir,
      shut: Math.max(a.shut ?? 0, sonarLid(closed[index])),
      gaze: closed[index] > 0.25 ? 0 : index === active ? gaze : gaze * 0.56,
      warp: index === active ? warp : 0,
      pupil:
        0.015 +
        (1 - smoothstep(0, 0.72, closed[index])) * (0.85 - 0.67 * gaze + 0.045 * Math.sin(time * 0.8 + a.phase)),
    }));
    const stirs = site.onRidge && view?.id === site.id && view.shut >= .82 && shots[active].shut < .82;
    view = {
      ...shots[active],
      choirBasin: choirReef?.center ?? null,
      choirReef,
      choirRidge,
      id: site.id,
      name: site.choir ? 'The Unblinking Choir' : 'The Oculus Below',
      kind: 'abyssalEye',
      lead: active,
      distance: d,
      visible: clear && ready,
      kin: shots.filter((_, i) => i !== active),
      neighbours: neighbours.flatMap(other => {
        const clock = choirs.get(other.id);
        const age = clock?.openedAt != null ? time - clock.openedAt : -1;
        return abyssalPod(other, time).map((animal, index) => {
          const [dx, dy, dz] = V.sub(body.pos, animal.center);
          const pose = other.choir ? choirPose(other.id, index, age) : other.onRidge ? reveal : null;
          return {
            ...animal,
            yaw: Math.atan2(dx, dz),
            pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.82, 0.82),
            choir: other.choir,
            focus: body.pos,
            gaze: 0,
            warp: 0,
            pupil: 0.85,
            ...pose,
            shut: Math.max(pose?.shut ?? 0, sonarLid((clock?.closedUntil[index] ?? 0) - time)),
          };
        });
      }),
      folding: !!folding,
      grace,
    };
    if (!ready) return;
    if (choirRidge?.gill?.turning) {
      const center = V.add(choirRidge.center,GILL_PATH[3]);
      emit('gillTurn',{center,range:V.dist(center,body.pos),choir:true});
    }
    if (firstBreath) emit('reefBreath', view);
    if (choirRidge && choirRidge.waveAge >= CROWN_ARRIVAL && !forkClock.crownHeard) {
      forkClock.crownHeard = true;
      const center = V.add(choirRidge.center,RIDGE_CROWN.position), range = V.dist(body.pos,center);
      if (choirRidge.waveAge < CROWN_ARRIVAL + .18 && range < 520 && ridgeArt?.ridgeContacts?.[2]) {
        emit('ridgeLift', { center, choir: true, range });
      }
    }
    if (site.choir) {
      for (let i = 0; i < shots.length; i++) {
        const bit = 1 << i;
        if (!(choirClock.sounded & bit) && choirAge >= CHOIR_NOTES[i]) {
          choirClock.sounded |= bit;
          if (clearEyes[i] && choirAge < CHOIR_NOTES[i] + .18) emit('choirNote', shots[i]);
        }
        if (clearEyes[i] && metrics[i].inFrame && metrics[i].d < 100 && shots[i].choirReveal > .57 && shots[i].shut < .5) {
          choirClock.seen |= bit;
        }
      }
    }
    if (stirs && clear && reveal.turn < .4) emit('stir', view);
    const recognized = site.choir ? choirClock.seen === 7 && clear && sight > .32 :
      clear && d < 57 && sight > .32 && closed[active] === 0 && (!site.onRidge || reveal.turn > .75);
    if (!watched && recognized) {
      watched = true;
      emit('sighting', view);
    }
    if (!warned && gaze > 0.23 && !folding) {
      warned = true;
      emit('watch', view);
    }
    if (gaze >= 1 && !folding && history.length >= 2) {
      folding = { path: history, start: time, end: history.at(-1).time, duration: 1.55 };
      history = [];
      view.folding = true;
      emit('fold', view);
    }
  }
  function retrace(time) {
    if (!folding) return null;
    const { path, start, end, duration } = folding;
    const u = clamp((time - start) / duration, 0, 1);
    const target = end - (end - path[0].time) * smoothstep(0, 1, u);
    // The cursor only moves backwards, keeping all frame rates on the same track.
    while (path.length > 2 && path.at(-2).time >= target) path.pop();
    const a = path.at(-2),
      b = path.at(-1);
    const p = V.lerp(a.pos, b.pos, clamp((target - a.time) / Math.max(1e-6, b.time - a.time), 0, 1));
    if (u >= 1) {
      folding = null;
      gaze = 0;
      grace = 7;
      warned = false;
    }
    return p;
  }
  return {
    step,
    blink,
    retrace,
    reset,
    get view() {
      return view;
    },
    get folded() {
      return !!folding;
    },
  };
}
