// The traveller on four legs: walking, trotting, cantering and galloping, leaping, wading
// and swimming. It never tires and has no top speed: for as long as it runs it gathers pace,
// and the faster it goes the faster it gathers. What takes the pace off is the land, the
// rein, and whatever it runs into. Footfalls follow the one table in gaits.js, so what is
// heard and seen is the same beat.
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { GAITS, LEGS, gaitFor, strideFor } from './gaits.js';

export const PACE = { back: -1.1, creep: 1.35, walk: 1.7, trot: 4.4, canter: 8.4, gallop: 18.5, swim: 3.0 };
const GRAVITY = 17, LEAP = 5.8, LOFT = 9;
const GATHER = 1.6, RUNAWAY = 0.075;   // past its asked pace it gathers GATHER + RUNAWAY x speed, m/s^2: no top
const CLIMB = 0.3;                     // the least share of that gather a hill can leave it
const SPUR = 1.5;                 // urged, it gathers that much harder
const REIN = 0.9, EASE = 0.25;    // pulled up, or let be: what comes off each second, per m/s over a canter
const SURE = 12;                  // m/s under which it stops and slows as a horse always has
const WITS = [22, 45];            // m/s over which it stops looking after itself: past that, the rider steers
const HIT = 9;                    // m/s straight into something, from which it is a blow and not a nudge
const RUNG = 21.4375;             // m/s: a flat gallop, so the fourth doubling is the speed of sound
const PACE_LEN = 0.8;             // metres: the ground is felt at least this often, however fast
const SKIM = [22, 34];            // m/s over which deep water stops taking it and starts carrying it
const SMOOTH = [30, 90];          // m/s over which it stops feeling every stone and rides the lie of the land
const STEEP = 1.6;                // the most a stride climbs for each metre it covers
const STRIDE = 0.45;              // the least distance a climb is judged over, however slow
const KICK_COST = 0.08;           // wind spent on a rear-kick stagger
const KICK_WINDOW = 0.45;         // seconds rearKick stagger stays active
const KICK_COOLDOWN = 0.85;       // seconds between rear-kicks
const SEES = 0.34;                // seconds ahead it minds a face or a trunk, and starts round it
const EARLY = 0.15, LATE = 0.12;  // how soon before landing, or after the edge, a leap still takes
const HELD = 0.74, CUT = 1.3;     // gravity on the way up with the leap held, or let go
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createMount(land, initOpts = {}) {
  const m = {
    x: 0, y: 0, z: 0, vy: 0, heading: 0, speed: 0, gait: 'stand', phase: 0, lean: 0, turn: 0,
    anim: 'idle', t: 0, onGround: true, swimming: false, wading: 0, crouch: false, surface: 'grass', slope: 0,
    busy: 0, busyAnim: null, held: 0, still: 0, braced: false, events: [], prev: null,
    skid: 0,            // how hard it is being pulled up at speed, 0..1
    shaken: 0,          // seconds after a blow in which another is not counted
    sprung: 0,          // the upward speed it left the ground with
    rung: -1,           // how many doublings of a flat gallop it has reached
    blows: 0,           // how many times it has run into something
    asked: 0,           // a leap asked for and not yet taken
    footing: 0,         // how long since leaving the ground a leap still counts
    leapt: false,       // in the air because it jumped, not because the ground fell away
    stagger: 0,         // speed a hard landing has still to take
    wind: 1,            // 0..1 endurance for rear-kicks and sustained effort
    breathScale: 1,     // 1..1.5 endurance scale from World Trees
    kickTimer: 0,       // active rear-kick stagger window
    kickCooldown: 0,    // cooldown before another rear-kick
    rearKick: false,    // true during a rear-kick stagger window
    onDeck: null,       // active walkable wonder deck ({ h, nx, ny, nz, kind, id }) or null
  };
  const api = { state: m, deckAt: initOpts.deckAt ?? null, capSpeed: initOpts.capSpeed ?? null };
  let activeDeck = null;
  const terrain = (x, z) => land.footingAt?.(x, z) ?? land.heightAt(x, z);
  const deckInfo = (x, z, refY = m.y) => {
    const fn = activeDeck || api.deckAt;
    if (!fn) return null;
    const d = fn(x, z, refY);
    if (!d || !Number.isFinite(d.h) || d.h > refY + 2.6) return null;
    return d;
  };
  const ground = (x, z, refY = m.y) => {
    const h = terrain(x, z);
    const d = deckInfo(x, z, refY);
    return d && d.h > h ? d.h : h;
  };
  const snapshot = () => ({ x: m.x, y: m.y, z: m.z, heading: m.heading, speed: m.speed, phase: m.phase, lean: m.lean, turn: m.turn });

  function surfaceAt(x, z, h) {
    const d = deckInfo(x, z, Math.max(m.y, h));
    if (d && Math.abs(d.h - h) < 0.45) {
      if (d.kind === 'isles') return 'grass';
      return 'rock';
    }
    if (h < 0.15) return land.iceDraftAt?.(x, z) ? 'snow' : 'water';
    if (land.cutAt?.(x, z) > 0.2) return 'rock';
    const info = land.infoAt(x, z);
    if (info.temp < 0.3 || h > 1500) return 'snow';
    if (h < 4.5) return 'sand';
    if (Math.hypot(ground(x + 2, z) - ground(x - 2, z), ground(x, z + 2) - ground(x, z - 2)) / 4 > 0.7) return 'rock';
    if (info.temp > 0.66 && info.moist < 0.5) return 'sand';
    return info.moist > 0.62 ? 'forest' : 'grass';
  }

  function place({ x, z, y, heading = m.heading, speed = 0 }) {
    const refY = y !== undefined ? y : terrain(x, z);
    const d = deckInfo(x, z, refY);
    const th = terrain(x, z);
    const h = d && d.h > th ? d.h : th;
    // Pulling back to land means halting, not backing off, until the rein is let go.
    Object.assign(m, {
      x, z, y: Math.max(h, -1.3), vy: 0, heading, speed, onGround: h >= -1.3, swimming: h < -1.3,
      busy: 0, held: speed > 6 ? 2 : 0, still: 0, turn: 0, lean: 0, braced: speed < 0.5,
      asked: 0, footing: 0, leapt: false, stagger: 0, skid: 0, shaken: 0, sprung: 0,
      kickTimer: 0, kickCooldown: 0, rearKick: false, onDeck: d && d.h >= th ? d : null,
      rung: speed > RUNG ? Math.floor(Math.log2(speed / RUNG)) : -1,
    });
    m.gait = gaitFor(speed, speed > 11 ? 'gallop' : speed > 6 ? 'canter' : speed > 2.7 ? 'trot' : 'stand');
    m.surface = surfaceAt(x, z, h);
    m.phase = 0; // first bearing hoof lands on contact; subsequent feet follow the gait
    setAnim(m.swimming ? 'swim' : m.gait === 'stand' ? 'idle' : 'move');
    m.prev = snapshot();
  }

  // Passive stamina recovery while in bird or dolphin form.
  function recoverWind(dt, scale = m.breathScale || 1) {
    const sc = clamp(scale, 1, 1.5);
    m.breathScale = sc;
    m.wind = clamp(m.wind + (dt / 8) * sc);
    m.kickTimer = Math.max(0, m.kickTimer - dt);
    m.kickCooldown = Math.max(0, m.kickCooldown - dt);
    m.rearKick = false;
  }

  // A moment given to something else: reading with the head down, calling, reeling.
  function hold(anim, seconds) {
    m.busy = seconds;
    m.busyAnim = anim;
  }

  function setAnim(a) {
    if (m.anim !== a) {
      m.anim = a;
      m.t = 0;
    }
  }

  // Whether going that way asks more than a stride can climb. Judged over a stride's length
  // at least, so that creeping at a face gets no further up it than charging it.
  const tooSteep = (x, z, limit = STEEP) => {
    const d = Math.hypot(x - m.x, z - m.z) || 1e-6, far = Math.max(d, STRIDE);
    const there = ground(m.x + ((x - m.x) / d) * far, m.z + ((z - m.z) / d) * far);
    return there - Math.max(ground(m.x, m.z), -1.3) > far * limit && there > m.y + 0.1;
  };

  // Whether a 3D blocker ellipsoid is vertically clear of the horse (e.g., an arch overhead
  // or a Floating Isle / Spire terrace supporting the hooves from beneath).
  const skipsBlocker = (b) => {
    if (b.id && m.onDeck?.id && b.id === m.onDeck.id) return true;
    if (b.y === undefined) return false;
    const ry = b.ry ?? b.r;
    if (b.y + ry <= m.y + 0.85) return true;
    if (b.y - ry >= m.y + 2.4) return true;
    if (m.onDeck && b.y + ry <= m.onDeck.h + 2.0) return true;
    return false;
  };

  // Which hand a face already falls away on: +1 to the right. Turning that way only makes
  // it more so, so the choice never dithers.
  function falls(x, z) {
    const gx = ground(x + 0.8, z) - ground(x - 0.8, z), gz = ground(x, z + 0.8) - ground(x, z - 0.8);
    return gx * -Math.cos(m.heading) - gz * Math.sin(m.heading) >= 0 ? 1 : -1;
  }

  // A face or a body seen coming: how near it is (0..1) and which hand goes round it.
  function mind(blockers) {
    const look = m.speed * SEES;
    const seen = { near: 0, side: 0, room: Infinity };
    if (look < 1.2 || !m.onGround) return seen;
    const fx = Math.sin(m.heading), fz = -Math.cos(m.heading);
    for (const u of [0.3, 0.6, 1]) {
      const x = m.x + fx * look * u, z = m.z + fz * look * u;
      if (ground(x, z) - ground(x - fx * STRIDE, z - fz * STRIDE) <= STRIDE * STEEP) continue;
      Object.assign(seen, { near: 1 - u * 0.6, side: falls(x, z), room: look * u * 0.7 });
      break;
    }
    for (const b of blockers) {
      if (skipsBlocker(b)) continue;
      const dx = b.x - m.x, dz = b.z - m.z, min = b.r + 0.6;
      const along = dx * fx + dz * fz, across = dx * -fz + dz * fx;
      if (along <= 0 || along > look + min || Math.abs(across) >= min) continue;
      const near = (1 - along / (look + min * 2)) * (1 - 0.4 * Math.abs(across) / min);
      if (near > seen.near) Object.assign(seen, { near, side: across > 0 ? -1 : 1 });
    }
    return seen;
  }

  // Smooth contour slope-sliding (like wanderer.js): project the step along the slope's
  // contour line rather than dead-stopping on steep hills, with a downhill bias in concave folds.
  function alongFace(dx, dz) {
    const x = m.x + dx, z = m.z + dz;
    const gx = 0.5 * ((ground(x + 0.8, z) - ground(x - 0.8, z)) + (ground(m.x + 0.8, m.z) - ground(m.x - 0.8, m.z)));
    const gz = 0.5 * ((ground(x, z + 0.8) - ground(x, z - 0.8)) + (ground(m.x, m.z + 0.8) - ground(m.x, m.z - 0.8)));
    const g = Math.hypot(gx, gz);
    if (g < 1e-4) return [0, 0];
    const nx = gx / g, nz = gz / g;
    const step = Math.hypot(dx, dz);
    const into = Math.max(0, dx * nx + dz * nz);
    let sx = dx - nx * into, sz = dz - nz * into;
    // Meeting a slope almost square-on: slide gently along whichever hand the contour falls away.
    if (Math.hypot(sx, sz) < step * 0.16 && step > 1e-4) {
      const side = falls(x, z);
      const tx = -nz * side, tz = nx * side;
      sx = tx * step * 0.48;
      sz = tz * step * 0.48;
    }
    if (Math.hypot(sx, sz) >= 1e-5 && !tooSteep(m.x + sx, m.z + sz, STEEP * 1.18)) return [sx, sz];
    // Concave gully: mix a touch of downhill direction so the hooves glide out cleanly.
    const bx = sx - nx * step * 0.28, bz = sz - nz * step * 0.28;
    if (Math.hypot(bx, bz) >= 1e-5 && !tooSteep(m.x + bx, m.z + bz, STEEP * 1.25)) return [bx, bz];
    return [0, 0];
  }

  // Something met at speed. `into` is the speed straight at it. What gives way is gone through
  // and paid for; what does not takes everything but the part that ran along it.
  function strike(what, into, at, gives) {
    const v = Math.abs(m.speed);
    if (gives) m.speed -= Math.min(v * 0.45, 3 + 20 * (at.r || 0.3) + 0.07 * into);
    else {
      const along = Math.sqrt(Math.max(0, 1 - (into / Math.max(v, into)) ** 2));
      m.speed *= along * 0.7;
      m.stagger = 0;
      if (along < 0.85) hold('hurt', clamp(0.3 + into / 90, 0.35, 1.3));
      m.shaken = 0.35;
    }
    m.blows++;
    m.events.push(['impact', {
      what, through: !!gives, speed: into, was: v, strength: clamp(into / 70),
      x: at.x, y: m.y, z: at.z, r: at.r || 0, of: at.of,
    }]);
  }

  // The land as the body rides it. At a walk that is every stone; at speed the hooves touch
  // only now and then, and it is the lie of the land that carries the body.
  function lie(x, z, fast) {
    const here = ground(x, z);
    const k = smoothstep(SMOOTH[0], SMOOTH[1], fast);
    if (k <= 0) return here;
    const span = 2 + 5 * k, fx = Math.sin(m.heading) * span, fz = -Math.cos(m.heading) * span;
    const mean = (here + ground(x + fx, z + fz) + ground(x - fx, z - fz) + ground(x + fx * 0.5, z + fz * 0.5) + ground(x - fx * 0.5, z - fz * 0.5)) / 5;
    // Never far under a crest it is standing on.
    return Math.max(lerp(here, mean, k), here - 0.2);
  }

  // One pace of ground covered: what stands in the way, and where the ground now is.
  function advance(h, cmd, blockers) {
    const fx = Math.sin(m.heading), fz = -Math.cos(m.heading);
    let nx = m.x + fx * m.speed * h, nz = m.z + fz * m.speed * h;
    // Too steep to climb: go along it instead.
    const step = Math.hypot(nx - m.x, nz - m.z);
    // (A leap carries over a lip, not up through a wall.)
    if (step > 1e-4 && !m.swimming && tooSteep(nx, nz)) {
      const face = [nx, nz];
      const [sx, sz] = alongFace(nx - m.x, nz - m.z);
      nx = m.x + sx;
      nz = m.z + sz;
      const kept = Math.hypot(sx, sz) / step;
      // The shoulders come round the way it is going (square on, to one hand), and what the
      // slope took is lost: over time at a horse's pace, all at once at a run.
      const round = kept > 0.1 ? wrap(Math.atan2(sx, -sz) - m.heading) : falls(...face);
      m.heading = wrap(m.heading + clamp(round, -2.4 * h, 2.4 * h));
      const into = m.speed * Math.sqrt(Math.max(0, 1 - kept * kept));
      if (into > HIT && m.speed > WITS[0] && m.shaken <= 0) strike('face', into, { x: face[0], z: face[1] }, false);
      else {
        const left = Math.sign(m.speed) * Math.max(Math.abs(m.speed) * kept, kept > 0.1 ? Math.min(Math.abs(m.speed), 4) : 0);
        m.speed += clamp(left - m.speed, -45 * h, 45 * h);
      }
    }
    // Trunks, boulders, stones and other bodies, felt by the chest and the quarters.
    for (const reach of [0.75, -0.55]) {
      const ox = fx * reach, oz = fz * reach;
      for (const b of blockers) {
        if (b.gone || skipsBlocker(b)) continue;
        const dx = nx + ox - b.x, dz = nz + oz - b.z, d = Math.hypot(dx, dz), min = b.r + 0.42;
        if (d >= min || d < 1e-3) continue;
        // Met chest first at a run: a blow. A tree goes down before enough of it.
        if (reach > 0 && m.speed > HIT && m.shaken <= 0) {
          const into = m.speed * Math.max(0, -(dx * fx + dz * fz) / d);
          const gives = b.what === 'beast' || (b.what === 'tree' && into > 16 + 26 * b.r);
          if (into > HIT) strike(b.what || 'rock', into, b, gives);
          if (into > HIT && gives) {
            b.gone = true;
            continue;
          }
        }
        // No deeper than it already is, and out of it by degrees: a push, not a jump.
        const was = Math.hypot(m.x + ox - b.x, m.z + oz - b.z);
        const keep = was >= min ? min : was + (min - was) * Math.min(1, 9 * h);
        if (d < keep) {
          nx = b.x + (dx / d) * keep - ox;
          nz = b.z + (dz / d) * keep - oz;
        }
      }
    }
    // Pulled up against something: slow over time.
    const moved = Math.hypot(nx - m.x, nz - m.z);
    if (step > 1e-4 && moved < step * 0.5 && m.speed > 3) m.speed = Math.max(3, m.speed - 40 * h);
    m.x = nx;
    m.z = nz;

    const fast = Math.abs(m.speed);
    const dHere = deckInfo(m.x, m.z, m.y);
    const thHere = terrain(m.x, m.z);
    const bed = dHere && dHere.h > thHere ? dHere.h : thHere;
    const floor = lie(m.x, m.z, fast);
    m.onDeck = dHere && dHere.h >= thHere && m.y >= dHere.h - 0.8 ? dHere : null;
    // Fast enough, deep water has no time to take it: it runs on the top.
    const skim = smoothstep(SKIM[0], SKIM[1], fast);
    const float = lerp(-1.3, -0.06, skim);
    const deep = floor < -1.3;
    m.wading = smoothstep(-0.1, -0.9, bed) * (1 - skim);
    m.swimming = deep && m.y <= -1.0;
    if (m.swimming) {
      m.y = damp(m.y, -1.28, 6, h);
      m.vy = 0;
      m.onGround = false;
    } else {
      const rest = Math.max(floor, float);
      // Over a crest at speed the ground may fall away; within a stride's reach, follow it.
      if (m.onGround && m.y - rest < 0.35 + Math.min(fast, 20) * 0.025) {
        m.vy = (rest - m.y) / Math.max(h, 1e-3) * 0.4;
        m.y = rest;
      } else {
        // Run off a rise, it is thrown no higher than a great leap, however fast it climbed.
        if (m.onGround) m.sprung = m.vy = Math.min(m.vy, LOFT + 3 * Math.log2(1 + fast / 20));
        m.onGround = false;
        // Held, a leap carries higher; let go, it comes down sooner.
        m.vy -= GRAVITY * (m.leapt && m.vy > 0 ? (cmd.lift ? HELD : CUT) : 1) * h;
        m.y += m.vy * h;
        if (m.y <= rest) {
          const sinks = deep && skim < 0.5;
          // How hard it comes down is judged against how it went up and what it comes down on:
          // a long leap is not a fall, and neither is a landing on ground that falls away ahead.
          const hx = Math.sin(m.heading), hz = -Math.cos(m.heading);
          const away = Math.max(0, (ground(m.x, m.z) - ground(m.x + hx * 3, m.z + hz * 3)) / 3);
          const down = -m.vy - Math.max(0, m.sprung) - fast * away;
          m.events.push([sinks ? 'splash' : 'land', { surface: surfaceAt(m.x, m.z, bed), strength: clamp(-m.vy / 12), speed: fast }]);
          if (down > 15 && !sinks) {
            hold('hurt', 0.8);
            m.stagger = Math.max(0, m.speed) * 0.65;
          }
          m.y = rest;
          m.vy = 0;
          m.sprung = 0;
          m.onGround = !sinks;
        }
      }
    }
    return bed;
  }

  // cmd: x, y relative to the eyes; run (Shift spur), walk (Z/Alt pace), jump, lift (leap held), crouch, sing, kick.
  // opts: { capSpeed?, breathScale?, nearThreat?, deckAt? }
  function update(dt, cmd, camYaw, blockers = [], opts = {}) {
    activeDeck = opts.deckAt ?? null;
    const startSpeed = m.speed;
    const startBlows = m.blows;
    const breathScale = clamp(opts.breathScale ?? m.breathScale ?? 1, 1, 1.5);
    m.breathScale = breathScale;
    const capSpeed = opts.capSpeed ?? api.capSpeed ?? null;
    m.prev = snapshot();
    m.t += dt;
    m.busy = Math.max(0, m.busy - dt);
    m.shaken = Math.max(0, m.shaken - dt);
    m.kickTimer = Math.max(0, m.kickTimer - dt);
    m.kickCooldown = Math.max(0, m.kickCooldown - dt);
    m.crouch = !!cmd.crouch && m.onGround && !m.swimming;
    let ix = cmd.x || 0, iy = cmd.y || 0;
    if (m.busy > 0) ix = iy = 0;
    if (m.braced) {
      if (iy < -0.3) ix = iy = 0;
      else m.braced = false;
    }
    const urged = !!cmd.run && m.busy <= 0;
    // Passive stamina recovery (slower during a fire-spurred runaway run).
    const windRegen = urged && m.speed > PACE.gallop ? 0.04 : 0.14;
    m.wind = clamp(m.wind + windRegen * breathScale * dt);
    // Urged with no hand on the rein, it keeps the pace it has and goes where the eyes go.
    const keeping = urged && Math.hypot(ix, iy) <= 0.18 && m.speed > 6 && !m.braced;
    if (keeping) iy = 1;
    const push = Math.min(1, Math.hypot(ix, iy));
    const going = push > 0.18;
    m.held = going ? m.held + dt : 0;

    // What the rider asks.
    // Pressing S (iy < -0.55) at speed cleanly reins back / brakes to a halt instead of
    // whipping a 180° U-turn; from standstill it backs up cleanly.
    const straightBack = going && iy < -0.55 && Math.abs(ix) < 0.5;
    const reining = straightBack && m.speed > 0.35;
    const backing = straightBack && m.speed <= 0.35;
    let turnWant = 0;
    if (going && !backing && !reining) turnWant = wrap(camYaw + Math.atan2(ix, iy) - m.heading);
    // Asked to turn right round at speed (e.g., pressing W while looking backward), pull up first.
    const pulling = !reining && !backing && Math.abs(turnWant) > 2.2 && m.speed > 3;
    // `free` is the Shift-gated fire-run: plain W stays a natural grounded walk/trot/canter/gallop
    // (<= 18.5 m/s), while holding Shift (urged) unleashes unbounded runaway acceleration.
    let want = 0, free = false;
    if (backing) want = PACE.back;
    else if (reining) want = 0;
    else if (pulling) want = 2.5;
    else if (going) {
      if (m.crouch) want = PACE.creep;
      else if (keeping) want = capSpeed > 0 ? Math.min(m.speed, capSpeed) : m.speed;
      else if ((cmd.walk || push < 0.55) && !urged) want = PACE.walk;
      // Plain W builds naturally through trot -> canter -> grounded gallop (<= 18.5 m/s).
      else if (!urged && (land.cutAt?.(m.x, m.z) > 0.25 || (m.held < 1.0 && m.speed < 5))) want = PACE.trot;
      else if (!urged && m.held < 3.4 && m.speed < 10.5) want = PACE.canter;
      else if (!urged) want = PACE.gallop;
      else {
        want = PACE.gallop;
        free = !(capSpeed > 0);
      }
    }
    if (capSpeed > 0) {
      if (urged && going && !m.crouch && !reining && !backing && !pulling && !m.swimming) {
        want = Math.min(capSpeed, Math.max(want, capSpeed));
      } else {
        want = Math.min(want, capSpeed);
      }
      free = false;
    }

    // Slopes: slower climbing, no walls. Water drags at the legs until it is run over.
    const fx = Math.sin(m.heading), fz = -Math.cos(m.heading);
    const here = Math.max(ground(m.x, m.z), -1.3);
    const ahead = Math.max(ground(m.x + fx * 1.8, m.z + fz * 1.8), -1.3);
    m.slope = damp(m.slope, (ahead - here) / 1.8, 8, dt);
    const grade = clamp(1 - Math.max(0, m.slope - 0.16) * 0.95, 0.22, 1) * (1 + clamp(-m.slope - 0.05, 0, 0.2) * 0.5) * (1 - 0.2 * m.wading);
    if (want > 0 && !keeping) want *= grade;
    if (m.swimming) {
      want = clamp(want, -0.8, PACE.swim);
      free = false;
    }

    // Gather and brake.
    m.skid = 0;
    if (m.onGround || m.swimming) {
      const v = m.speed, over = Math.max(0, v - SURE);
      if (free && v >= want) {
        // The fire-run (Shift held): the faster, the faster. A fall of ground gives a little,
        // and a hill takes most of it but never all: while spurred it is always gaining.
        const hill = m.slope / Math.hypot(1, m.slope);
        const gather = (GATHER + RUNAWAY * v) * SPUR * grade;
        m.speed += Math.max(gather * CLIMB, gather - GRAVITY * hill) * dt;
      } else {
        const braking = reining || pulling;
        const accel = !urged && v >= PACE.canter - 0.1 ? 1.5 : v < 8 ? 8.4 : 9.8;
        const rate = want > v ? accel : braking ? 11.0 + REIN * over : 5.2 + EASE * over;
        m.speed += clamp(want - v, -rate * dt, rate * dt);
        if (reining && m.speed <= 0.35) {
          m.speed = 0;
          m.braced = true;
        }
        if (braking && v > 5.5) m.skid = clamp((v - 5) / 18);
      }
    }

    // Each doubling of a flat gallop is a rung on a ladder with no top, and is told once.
    const rung = m.speed > RUNG ? Math.floor(Math.log2(m.speed / RUNG)) : -1;
    if (rung > m.rung && rung > 0) m.events.push(['surge', { step: rung, speed: m.speed }]);
    if (rung > m.rung || m.speed < RUNG * 2 ** m.rung * 0.8) m.rung = rung;

    // Turn, tighter when slow, leaning into it when fast: at a run it comes round in a wide arc.
    const fast = Math.abs(m.speed);
    const rate = fast < 2 ? 2.8 : fast < 6 ? 2.5 : fast < 11 ? 1.95 : Math.min(1.3, 26 / fast + 0.45);
    let turn = going && !backing && !reining && !(pulling && fast > SURE) && (m.onGround || m.swimming) ? clamp(turnWant * 3.6, -rate, rate) : 0;
    // Stepping round what is coming, whatever the rein says, and easing off a little for it:
    // but only at a horse's pace. At a run nothing is seen in time, and it is for the rider.
    const wits = 1 - smoothstep(WITS[0], WITS[1], fast);
    if (wits > 0) {
      const seen = mind(blockers);
      if (seen.near) {
        turn = lerp(turn, seen.side * (rate + 1.4), clamp(seen.near * 1.7) * wits);
        if (m.speed > 6) m.speed -= 12 * seen.near * wits * dt;
      }
      // A face ahead is not met at full tilt: the pace comes off in the room there is.
      if (seen.room < Infinity) m.speed -= clamp(m.speed - (5 + seen.room * 2), 0, 45 * dt) * wits;
    }
    m.turn = damp(m.turn, turn, 9, dt);
    m.heading = wrap(m.heading + m.turn * dt);
    m.lean = damp(m.lean, clamp(Math.atan((m.speed * m.turn) / 12), -0.42, 0.42), 6, dt);

    // Rear-kick stagger (X key anytime with wind, or Space only when standing/slow with wind) vs running leap.
    const kickCost = KICK_COST / breathScale;
    const canKick = !m.swimming && m.onGround && m.busy <= 0 && m.kickCooldown <= 0 && m.wind >= kickCost * 0.5;
    const wantKick = canKick && (cmd.kick || (cmd.jump && fast < 2.5 && (opts.nearThreat || !going || iy < -0.3)));
    if (wantKick) {
      m.wind = clamp(m.wind - kickCost);
      m.kickTimer = KICK_WINDOW;
      m.kickCooldown = KICK_COOLDOWN;
      m.asked = 0;
      m.vy = Math.max(m.vy, 2.8);
      m.sprung = m.vy;
      m.onGround = false;
      m.leapt = true;
      m.events.push(['kick', { x: m.x, y: m.y, z: m.z, heading: m.heading, strength: 1 }]);
    }
    m.rearKick = m.kickTimer > 0;

    // A leap asked for a moment early waits for the ground; a moment late still has it. The
    // faster the run the longer the leap, and only a little higher.
    m.asked = !wantKick && cmd.jump ? EARLY : Math.max(0, m.asked - dt);
    if (m.onGround) m.leapt = false;
    m.footing = m.onGround ? LATE : Math.max(0, m.footing - dt);
    if (m.asked > 0 && (m.onGround || (m.footing > 0 && !m.leapt)) && !m.swimming && m.busy <= 0) {
      m.vy = LEAP + Math.min(fast, 40) * 0.045 + 1.4 * Math.log2(Math.max(1, fast / 40));
      m.sprung = m.vy;
      m.onGround = false;
      m.leapt = true;
      m.asked = 0;
      m.events.push(['jump', { speed: fast }]);
    }
    // A hard landing takes its speed over a few strides' worth of time.
    let staggerTaken = 0;
    if (m.stagger > 0) {
      staggerTaken = Math.min(m.stagger, Math.max(55, m.stagger * 2.5) * dt, Math.max(0, m.speed));
      m.speed -= staggerTaken;
      m.stagger = staggerTaken > 0 ? m.stagger - staggerTaken : 0;
    }

    // The ground is felt every pace, however far a tick carries it: nothing is stepped over.
    const paces = clamp(Math.ceil((fast * dt) / PACE_LEN), 1, 64);
    let floor = 0;
    for (let i = 0; i < paces; i++) floor = advance(dt / paces, cmd, blockers);

    // Cap single-tick stacked deceleration (tooSteep + blocked + stagger + mind) unless a blow occurred,
    // spreading any excess smoothly across subsequent ticks so speed never snaps.
    if (m.blows === startBlows) {
      const maxDrop = Math.max(168, 2.22 * Math.abs(startSpeed)) * dt;
      const drop = startSpeed - m.speed;
      if (drop > maxDrop) {
        const refund = drop - maxDrop;
        m.speed = startSpeed - maxDrop;
        if (staggerTaken > 0) m.stagger += Math.min(staggerTaken, refund);
      }
    }

    // The gait, and each hoof as it strikes.
    const moving = Math.abs(m.speed) > 0.12;
    m.gait = moving ? gaitFor(m.speed, m.gait === 'stand' ? 'walk' : m.gait) : 'stand';
    const before = m.phase;
    if (moving) m.phase += (Math.abs(m.speed) * dt) / strideFor(m.gait, m.speed);
    m.surface = surfaceAt(m.x, m.z, floor);
    if (moving && m.onGround && m.gait !== 'stand') {
      for (const leg of LEGS) {
        const off = GAITS[m.gait].feet[leg];
        if (Math.floor(m.phase - off) > Math.floor(before - off)) {
          m.events.push(['hoof', { leg, gait: m.gait, speed: Math.abs(m.speed), surface: floor < 0.1 ? 'water' : m.surface }]);
        }
      }
    }

    m.still = moving || going || cmd.sing ? 0 : m.still + dt;
    if (m.busy > 0) setAnim(m.busyAnim);
    else if (m.swimming) setAnim('swim');
    else if (m.rearKick) setAnim('kick');
    else if (!m.onGround) setAnim(m.vy > 0 ? 'jump' : 'fall');
    else if (moving) setAnim('move');
    else if (cmd.sing) setAnim('sing');
    else setAnim(m.still > 7 && !m.crouch && floor > 0.4 ? 'graze' : 'idle');
    activeDeck = null;
  }

  function pose(alpha) {
    const a = m.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    return {
      x: mix('x'), y: mix('y'), z: mix('z'), heading: a.heading + wrap(b.heading - a.heading) * alpha,
      speed: mix('speed'), phase: mix('phase'), lean: mix('lean'), turn: mix('turn'),
      gait: m.gait, anim: m.anim, t: m.t, vy: m.vy, slope: m.slope, crouch: m.crouch, skid: m.skid,
      rearKick: m.rearKick, onDeck: m.onDeck,
    };
  }

  return Object.assign(api, { update, place, pose, hold, recoverWind, drain: () => m.events.splice(0) });
}
