// The eye folds the last few seconds of the player's own route. Preserve the
// individual collision-tested steps, including bends around canyon walls.
import { V, clamp, damp, smoothstep } from '../core/math.js';
import { abyssalPod, nearbyAbyssalTerritories } from '../world/abyssal-eye.js';
import { seaObstacleAt } from '../world/sea-sites.js';
import { createOculusAwakening } from './oculus-awakening.js';
import { forwardOf } from './flight.js';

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
    leadIndex = -1;
    history = [];
  }
  function blink(emit) {
    if (!view || !clear || view.distance > 88 || folding || grace > 0) return false;
    if (gaze <= .04 && !(view.turnBend > .16 && view.shut < .58)) return false;
    closed[leadIndex] = 4.6;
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
  function step(dt, body, eye, time, ready, emit) {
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
      if (next?.id !== site?.id) {
        gaze = warp = grace = 0;
        warned = watched = clear = false;
        visibleAt = 0;
        yaw = [];
        pitch = [];
        closed = [];
        history = [];
      }
      site = next;
    }
    if (!site) {
      view = awakening = null;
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
    let active = 0,
      best = -Infinity;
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
      const facing = V.dot(nose, bearing),
        sight = V.dot(eye.forward, V.norm(V.sub(pupil, eye.pos)));
      closed[index] = Math.max(0, (closed[index] || 0) - dt);
      const score = facing + 0.22 * sight - d / 160 - (closed[index] > 0.25 ? 5 : 0);
      if (score > best) {
        best = score;
        active = index;
      }
      return { d, facing, sight, pupil };
    });
    const { d, facing, sight, pupil } = metrics[active];
    if (visibleAt <= time || leadIndex !== active) {
      visibleAt = time + 0.14;
      clear =
        V.dist(pupil, body.pos) < 112 &&
        lineOfSight(body.pos, pupil) &&
        (V.dist(eye.pos, body.pos) < 2 || lineOfSight(eye.pos, pupil));
    }
    leadIndex = active;
    grace = Math.max(0, grace - dt);
    const eyeContact =
      clear && ready && d < 81 && facing > 0.36 && sight > 0.18 && grace === 0 && closed[active] === 0 &&
      (!site.onRidge || reveal.turn > .80);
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
      yaw: yaw[index],
      pitch: pitch[index],
      focus: a.focus ?? body.pos,
      choir: site.choir,
      shut: Math.max(a.shut ?? 0, smoothstep(4.6, 4.39, closed[index]) * smoothstep(0, 0.68, closed[index])),
      gaze: closed[index] > 0.25 ? 0 : index === active ? gaze : gaze * 0.56,
      warp: index === active ? warp : 0,
      pupil:
        0.015 +
        (1 - smoothstep(0, 0.72, closed[index])) * (0.85 - 0.67 * gaze + 0.045 * Math.sin(time * 0.8 + a.phase)),
    }));
    const stirs = site.onRidge && view?.id === site.id && view.shut >= .82 && shots[active].shut < .82;
    view = {
      ...shots[active],
      eyePosition: pupil,
      id: site.id,
      name: site.choir ? 'The Unblinking Choir' : 'The Oculus Below',
      kind: 'abyssalEye',
      lead: active,
      distance: d,
      visible: clear && ready,
      kin: shots.filter((_, i) => i !== active),
      neighbours: neighbours.flatMap((other) =>
        abyssalPod(other, time).map((animal) => {
          const [dx, dy, dz] = V.sub(body.pos, animal.center);
          return {
            ...animal,
            yaw: Math.atan2(dx, dz),
            pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.82, 0.82),
            choir: other.choir,
            focus: body.pos,
            gaze: 0,
            warp: 0,
            pupil: 0.85,
            shut: 0,
            ...(other.onRidge ? reveal : {}),
          };
        }),
      ),
      folding: !!folding,
      grace,
    };
    if (!ready) return;
    if (stirs && clear && reveal.turn < .4) emit('stir', view);
    if (!watched && clear && d < 57 && sight > 0.32 && closed[active] === 0 && (!site.onRidge || reveal.turn > .75)) {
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
