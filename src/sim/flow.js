// Tailwind: one number built by skill and lost to blunders (docs/calling.md). Pure simulation:
// it reads the body, what stands near it and what happened this tick, and nothing else.
//
//   flow.update(dt, body, { clearance(x, y, z), water(x, z), solids, events, light?, wake? })
//   flow.drain() -> [['chain', { step, source, value }], ['nearmiss', { side, kind, strength, value }],
//                    ['break', { step, value }], ['flow', { value }]]
//
// 'light' and 'wake' in ctx are optional places ({x, y, z}): the thread light being followed
// and the constellation creature whose wake fills the tailwind.
import { clamp, damp, smoothstep } from '../core/math.js';

const QUIET = 3.2;          // seconds with nothing skilled before it begins to fall
const FALL = 0.035;         // per second
const CHAIN_HOLD = 7;       // seconds a chain stays open after its last link
const LINK_EVERY = 4.2;     // seconds of sustained skill that make one link
const SKIM_RATE = 0.072;    // per second, flying as low and fast as it gets
const SOAR_RATE = 0.032;
const GALLOP_RATE = 0.036;
const CREST = 42;           // ticks of ground height remembered (0.35 s)

export function createFlow() {
  const events = [];
  const ground = new Float32Array(CREST);
  let at = 0, filled = 0;
  const last = { x: 0, y: 0, z: 0, set: false };
  let quiet = QUIET, grace = 0, step = 0, open = 0, sustain = 0, rise = 0, told = 0, tellIn = 0, missWait = 0, sore = 0;
  // A pass close to something, and a pass beneath something: each judged when it is over.
  const near = { on: false, t: 0, off: 0, hit: false, side: 0, kind: 'land', closest: 99, done: false };
  const under = { on: false, t: 0, off: 0, hit: false, travelled: 0 };

  function forget() {
    filled = 0; at = 0; rise = 0; sustain = 0;
    near.on = under.on = false;
  }
  function wipe() {
    forget();
    flow.value = 0;
    quiet = QUIET; grace = 0; step = 0; open = 0; tellIn = 0; missWait = 0; sore = 0;
  }

  function gain(amount) {
    flow.value = Math.min(1, flow.value + amount);
    quiet = 0;
  }
  function link(source) {
    step++;
    open = CHAIN_HOLD;
    events.push(['chain', { step, source, value: flow.value }]);
  }
  function lose(share) {
    // Bouncing off the same blunder twice is still one blunder.
    if (sore > 0) share *= 0.35;
    sore = 2;
    if (flow.value > 0.06 || step > 0) events.push(['break', { step, value: flow.value }]);
    flow.value *= 1 - share;
    step = 0; open = 0; sustain = 0; grace = 0; quiet = QUIET * 0.5;
    near.hit = under.hit = true;
  }

  // How close something stands to either side, and whether the land just came up underneath.
  function proximity(b, ctx) {
    const rx = Math.cos(b.yaw), rz = Math.sin(b.yaw);
    let side = 0, closest = 99, kind = 'land';
    for (let s = -1; s <= 1; s += 2) {
      for (let d = 5; d <= 9; d += 4) {
        if (ctx.clearance(b.x + rx * d * s, b.y + 0.5, b.z + rz * d * s) < 0) {
          if (d < closest) { closest = d; side = s; }
          break;
        }
      }
    }
    const solids = ctx.solids;
    if (solids) {
      for (let i = 0; i < solids.length; i++) {
        const o = solids[i], squash = o.r / (o.ry || o.r);
        const dx = o.c[0] - b.x, dy = (o.c[1] - b.y) * squash, dz = o.c[2] - b.z;
        const gap = Math.sqrt(dx * dx + dy * dy + dz * dz) - o.r;
        if (gap < 11 && gap < closest) { closest = Math.max(0, gap); side = dx * rx + dz * rz < 0 ? -1 : 1; kind = 'stone'; }
      }
    }
    // Over a crest: the ground rose several metres under the bird in a third of a second.
    const clear = ctx.clearance(b.x, b.y, b.z), here = b.y - clear;
    if (filled >= CREST && clear < 5.5 && here - ground[at] > 7 && closest > 5) { closest = Math.max(0, clear); side = 0; kind = 'crest'; }
    ground[at] = here;
    at = (at + 1) % CREST;
    if (filled < CREST) filled++;
    return { side, closest, kind, clear };
  }

  function miss(b) {
    // Still bouncing away from a hit is not a near miss.
    if (missWait > 0 || sore > 0.8) return;
    missWait = 1.5;
    const strength = clamp(0.35 + (b.speed - 45) / 90 + (6 - Math.min(near.closest, 6)) / 18);
    gain(near.kind === 'stone' ? 0.1 : 0.07);
    events.push(['nearmiss', { side: near.side, kind: near.kind, strength, value: flow.value }]);
    link('nearmiss');
  }

  // Passes close by: counted once the thing is behind, if nothing was touched.
  function judgeNear(dt, b, p) {
    const close = b.speed > 45 && p.closest < 11;
    if (close) {
      if (!near.on) Object.assign(near, { on: true, t: 0, hit: false, done: false, closest: 99 });
      near.t += dt;
      near.off = 0;
      if (p.closest < near.closest) { near.closest = p.closest; near.side = p.side; near.kind = p.kind; }
      // Holding close along a wall counts without having to leave it.
      if (near.t > 1.4 && !near.done && !near.hit) { near.done = true; miss(b); }
    } else if (near.on) {
      near.off += dt;
      if (near.off > 0.16) {
        if (!near.hit && !near.done) miss(b);
        near.on = false;
      }
    }
  }

  // Passing beneath an arch (or anything else that hangs overhead) and out the other side.
  function judgeUnder(dt, b, ctx) {
    let beneath = false;
    const solids = ctx.solids;
    if (solids) {
      for (let i = 0; i < solids.length && !beneath; i++) {
        const o = solids[i];
        const dx = o.c[0] - b.x, dz = o.c[2] - b.z, dy = o.c[1] - (o.ry || o.r) - b.y;
        beneath = dy > 0 && dy < 230 && dx * dx + dz * dz < (o.r + 14) * (o.r + 14);
      }
    }
    if (beneath) {
      if (!under.on) Object.assign(under, { on: true, t: 0, hit: false, travelled: 0 });
      under.off = 0;
    } else if (under.on) {
      under.off += dt;
      if (under.off > 0.35) {
        under.on = false;
        if (!under.hit && under.travelled > 16) {
          gain(0.16);
          link('arch');
        }
      }
    }
    if (under.on) under.travelled += b.speed * dt;
  }

  function heard(name, data, b, ctx) {
    switch (name) {
      case 'thud':
        lose(clamp(0.3 + 0.4 * (data?.strength ?? 0.5), 0, 0.75));
        break;
      case 'splash':
        // A hard strike on the water in bird form is a blunder; horse splashes, plunges, and breaches are not.
        if (b.form === 'bird' && !data?.breach && (data?.strength ?? 0) > 0.3) lose(0.3);
        break;
      case 'breach':
        gain(0.14);
        link('breach');
        break;
      case 'breachDive':
        gain(0.16);
        link('breach');
        break;
      case 'swimRoll':
        if (b.speed > 10) { gain(0.06); open = Math.max(open, CHAIN_HOLD); }
        break;
      case 'dolphinEcho':
        if (data?.target) grace = Math.max(grace, 5);
        break;
      case 'duelDeflect':
        gain(0.18);
        link('deflect');
        break;
      case 'caught':
        sore = 0;
        lose(1);
        break;
      case 'gate':
        gain(0.15);
        open = Math.max(open, CHAIN_HOLD);
        break;
      case 'chime':
        gain(0.075);
        open = Math.max(open, CHAIN_HOLD);
        break;
      case 'roll': {
        // A roll is only worth something with something near to roll past.
        const close = (b.form !== 'human') && b.speed > 40 && (near.on || ctx.clearance(b.x, b.y, b.z) < 22);
        if (close) { gain(0.1); link('roll'); }
        break;
      }
      case 'jump':
        if (b.speed > 13) { gain(0.04); link('leap'); }
        break;
      case 'launch':
        gain(0.1 * clamp(data?.strength ?? 1));
        break;
      case 'visit':
        gain(0.08);
        grace = Math.max(grace, 8);
        break;
      case 'light':
        grace = Math.max(grace, 8);
        break;
      default:
        break;
    }
  }

  // On four legs there is nothing to brush past: forget what was half-judged in the air.
  function forgetFlight() {
    if (filled || near.on || under.on) {
      filled = 0; at = 0; rise = 0;
      near.on = under.on = false;
    }
  }
  const close = (b, p, reach) => {
    const dx = (p.x ?? p.pos?.[0] ?? 1e9) - b.x, dy = (p.y ?? p.pos?.[1] ?? 1e9) - b.y, dz = (p.z ?? p.pos?.[2] ?? 1e9) - b.z;
    return dx * dx + dy * dy + dz * dz < reach * reach;
  };

  const flow = {
    value: 0,
    enabled: true,

    // Directly feeds flow from external impulses (breaches, reef arches, vent plumes, pod drafting).
    pulse(amount = 0.1, source = null) {
      if (!this.enabled || !amount) return;
      if (amount > 0) {
        gain(amount);
        if (source) link(source);
        else open = Math.max(open, CHAIN_HOLD);
      }
    },

    update(dt, body, ctx = {}) {
      if (!this.enabled) {
        if (this.value || step || last.set) wipe();
        last.set = false;
        events.length = 0;
        return;
      }
      // Set down somewhere else (a waking, a test): whatever was building does not come along.
      if (last.set) {
        const jump = Math.hypot(body.x - last.x, body.y - last.y, body.z - last.z);
        if (jump > Math.max(body.speed, 40) * dt * 4 + 6) { wipe(); last.set = false; }
      }
      const climbed = last.set ? (body.y - last.y) / dt : 0;
      last.x = body.x; last.y = body.y; last.z = body.z;
      const first = !last.set;
      last.set = true;

      quiet += dt;
      grace = Math.max(0, grace - dt);
      missWait = Math.max(0, missWait - dt);
      sore = Math.max(0, sore - dt);
      if (open > 0) {
        open -= dt;
        if (open <= 0) step = 0;
      }

      const happened = ctx.events;
      if (happened) for (let i = 0; i < happened.length; i++) heard(happened[i][0], happened[i][1], body, ctx);

      let source = null;
      if (body.form === 'human') {
        forgetFlight();
        if (body.speed > 15.5) {
          gain(GALLOP_RATE * dt);
          source = body.surface === 'water' ? 'ford' : 'gallop';
        }
      } else if (body.form === 'dolphin') {
        // Underwater Slipstream Flow: stays alive across dive/breach and feeds on vents,
        // pod drafting, reef arches, contour skimming, and hydrodynamic speed.
        forgetFlight();
        const vent = ctx.ventCurrent;
        const ventMag = Array.isArray(vent) ? Math.hypot(vent[0] || 0, vent[1] || 0, vent[2] || 0) : (vent || 0);
        if (ventMag > 0.4) {
          gain(0.065 * clamp(ventMag / 8, 0.25, 1.5) * dt);
          source = 'vent';
        }
        const pod = typeof ctx.podDraft === 'number' ? clamp(ctx.podDraft) : ctx.podDraft ? 1 : 0;
        if (pod > 0.05) {
          gain(0.055 * pod * dt);
          source = source || 'pod';
        }
        if (ctx.reefArch) {
          gain(0.09 * dt);
          source = source || 'arch';
        }
        if (body.airborne) {
          gain(0.09 * dt);
          source = source || 'breach';
        }
        if (body.agl !== undefined && body.agl < 5.5 && body.speed > 13) {
          gain(0.048 * smoothstep(5.5, 1.4, body.agl) * smoothstep(13, 26, body.speed) * dt);
          source = source || 'reef';
        }
        if ((body.skim || 0) > 0.25 && body.speed > 14) {
          gain(0.042 * body.skim * dt);
          source = source || 'skim';
        }
        if (body.speed > 16) {
          gain(0.036 * smoothstep(16, 34, body.speed) * dt);
          source = source || 'slipstream';
        }
      } else if (!first) {
        const p = proximity(body, ctx);
        judgeNear(dt, body, p);
        judgeUnder(dt, body, ctx);
        // Skimming: the lower and faster, the more.
        const skim = smoothstep(0.1, 0.75, body.skim || 0);
        if (skim > 0.02) {
          gain(SKIM_RATE * skim * dt);
          if (skim > 0.35) source = 'skim';
        }
        // Rising air ridden with the wings still: what the climb holds beyond what the nose asks.
        const lift = climbed - Math.sin(body.pitch) * body.speed + Math.max(32 - body.speed, 0) * 0.35;
        rise = damp(rise, clamp(lift, -5, 40), 4, dt);
        if (rise > 6.5 && body.flapEffort < 0.3 && body.agl > 10) {
          gain(SOAR_RATE * smoothstep(6.5, 16, rise) * dt + 0.008 * dt);
          source = source || 'air';
        }
        // Riding in the wake of what came down from the stars, or beside the thread light.
        if (ctx.wake && close(body, ctx.wake, 260)) {
          gain(0.14 * dt);
          source = source || 'wake';
        }
        if (ctx.light && close(body, ctx.light, 140)) grace = Math.max(grace, 1.5);
      }

      if (source) {
        sustain += dt;
        if (sustain >= LINK_EVERY) {
          sustain = 0;
          link(source);
        } else if (step) open = Math.max(open, 2.5);
      } else sustain = Math.max(0, sustain - dt * 0.6);

      if (quiet > QUIET && grace <= 0) this.value = Math.max(0, this.value - FALL * dt);

      // Now and then, say how strong it is, for those who only listen.
      tellIn -= dt;
      if (tellIn <= 0) {
        tellIn = 0.5;
        if (Math.abs(this.value - told) > 0.02 || (told > 0 && this.value === 0)) {
          told = this.value;
          events.push(['flow', { value: told }]);
        }
      }
    },

    drain: () => events.splice(0),
  };

  return flow;
}
