// Deterministic rigid-body rockfall physics for mountain splits and canyon furrows.
// Everything runs at fixed 1/120 s ticks on a single CPU heightfield patch fetched once at
// plan time — zero land.query() calls happen during live ticks. Running ahead at plan time
// finds when the rock settles; live playback replays the exact same seeded bodies step by step.
import { createRng, hashInts } from '../core/rng.js';
import { boundsOf, union } from './edits.js';
import { cleftGround } from './cleave.js';

export const ROCKFALL = {
  gravity: 48.0,       // m/s^2 — weighty monumental gravity so 100 m arcs crash down in ~3-4 s
  dt: 1 / 120,         // fixed world tick, s
  restitution: 0.26,   // bounce off bedrock and valley floor
  friction: 0.56,      // Coulomb tangential friction on impact
  maxBodies: 160,      // cap per cast including secondary impact fractures
  coreCount: 44,       // giant monolith boulders torn from the mountain core
  shardCount: 48,      // faster jagged lip shards thrown upward and outward
  calveCount: 22,      // slabs that peel off the sheer cleaved walls after the break
  furrowCore: 20,
  furrowShard: 22,
  splitSpeed: 30,      // normal impact speed (m/s) that shatters a large boulder into fragments
  sleepSpeed: 4.5,     // speed below which a resting boulder sleeps, m/s
  minTicks: 240,       // minimum ticks before settling heaps (2.0 s)
  maxTicks: 600,       // cap before settling heaps (5.0 s)
  crackSpeed: 4200,    // crack propagation speed along the cut line, m/s
  patchMax: 38,        // max grid samples per axis for the cached CPU height patch
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Fetch one CPU height patch covering the cleft, parted flanks, and landing fans.
export function buildPatch(land, plan) {
  const all = [...(plan.now || [plan.cleft]), ...(plan.later || (plan.heaps || [plan.heap]))];
  const r = union(all.map(boundsOf));
  const pad = Math.min(220, Math.max(90, plan.cleft.half * 2.2));
  const x0 = r[0] - pad, z0 = r[1] - pad, x1 = r[2] + pad, z1 = r[3] + pad;
  const spanX = Math.max(x1 - x0, 64), spanZ = Math.max(z1 - z0, 64);
  const cell = Math.max(12, Math.ceil(Math.max(spanX, spanZ) / (ROCKFALL.patchMax - 1)));
  const nx = Math.ceil(spanX / cell) + 1, nz = Math.ceil(spanZ / cell) + 1;
  const pts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) pts.push([x0 + i * cell, z0 + j * cell]);
  const res = land.query(pts, Math.min(cell, 16), true);
  const h = new Float32Array(nx * nz);
  for (let k = 0; k < res.length; k++) h[k] = res[k].h;
  return { x0, z0, cell, nx, nz, h, cleft: plan.cleft };
}

// Fast bilinear height lookup on the cached patch, analytically carved by the cleft so falling
// boulders bounce off the new gorge walls and floor rather than the vanished mountain.
export function sampleHeight(patch, x, z) {
  const fx = clamp((x - patch.x0) / patch.cell, 0, patch.nx - 1.0001);
  const fz = clamp((z - patch.z0) / patch.cell, 0, patch.nz - 1.0001);
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const i00 = iz * patch.nx + ix, i10 = i00 + 1, i01 = i00 + patch.nx, i11 = i01 + 1;
  const h0 = patch.h[i00] * (1 - tx) + patch.h[i10] * tx;
  const h1 = patch.h[i01] * (1 - tx) + patch.h[i11] * tx;
  const base = h0 + (h1 - h0) * tz;
  return cleftGround(patch.cleft, x, z, base);
}

export function sampleGround(patch, x, z) {
  const h = sampleHeight(patch, x, z);
  const e = 5.0;
  const hx = (sampleHeight(patch, x + e, z) - sampleHeight(patch, x - e, z)) / (2 * e);
  const hz = (sampleHeight(patch, x, z + e) - sampleHeight(patch, x, z - e)) / (2 * e);
  const inv = 1 / Math.hypot(hx, 1, hz);
  return { h, nx: -hx * inv, ny: inv, nz: -hz * inv };
}

function planSeed(plan) {
  const c = plan.cleft;
  return hashInts(
    Math.round(c.a[0] * 4), Math.round(c.a[1] * 4),
    Math.round(c.b[0] * 4), Math.round(c.b[1] * 4),
    Math.round((plan.force || 1) * 1000),
  );
}

function normQuat(b) {
  const l = Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1;
  b.qx /= l; b.qy /= l; b.qz /= l; b.qw /= l;
}

// Spawn the initial seeded population of core boulders, lip shards, and wall-calving slabs.
function spawnBodies(plan, patch, seed) {
  const rng = createRng(seed);
  const c = plan.cleft, dug = !!plan.dug, force = plan.force ?? 1;
  const abx = c.b[0] - c.a[0], abz = c.b[1] - c.a[1], len = Math.max(Math.hypot(abx, abz), 1);
  const ux = abx / len, uz = abz / len, px = -uz, pz = ux;
  const out = plan.out || [ux * (plan.sign || 1), uz * (plan.sign || 1)];
  const heaps = plan.heaps || (plan.heap ? [plan.heap] : []);
  const relief = Math.max(plan.relief || plan.deepest || 40, 20);
  const fBoost = 0.65 + 0.48 * force;
  const crack = Math.max(ROCKFALL.crackSpeed, len / 0.22);
  // Characteristic rock radius scales with cleft width and relief so mountain boulders look monumental.
  const baseR = dug
    ? clamp(c.half * 0.45, 3.8, 12)
    : clamp(c.half * 0.30 + Math.cbrt(Math.max(plan.volume || 1e6, 1e5)) * 0.032, 10.5, 29);

  const bodies = [];
  const makeBody = ({ x, y, z, vx, vy, vz, radius, aspect, releaseTick, kind }) => {
    const rx = radius * aspect[0], ry = radius * aspect[1], rz = radius * aspect[2];
    const spin = kind === 'shard' ? 3.2 : kind === 'calve' ? 1.4 : 1.9;
    const b = {
      x, y, z, vx, vy, vz,
      qx: rng() - 0.5, qy: rng() - 0.5, qz: rng() - 0.5, qw: 1,
      wx: (rng() - 0.5) * 2 * spin, wy: (rng() - 0.5) * 2 * spin, wz: (rng() - 0.5) * 2 * spin,
      rx, ry, rz, radius,
      mass: radius * radius * radius,
      shade: rng(),
      releaseTick,
      active: releaseTick <= 0,
      asleep: false,
      bounces: 0,
      splitGen: 0,
      splashed: false,
      kind,
    };
    normQuat(b);
    bodies.push(b);
  };

  const rawHeight = (x, z) => {
    const fx = clamp((x - patch.x0) / patch.cell, 0, patch.nx - 1.0001);
    const fz = clamp((z - patch.z0) / patch.cell, 0, patch.nz - 1.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    return patch.h[iz * patch.nx + ix];
  };

  const nCore = dug ? ROCKFALL.furrowCore : ROCKFALL.coreCount;
  for (let i = 0; i < nCore; i++) {
    const frac = 0.08 + 0.84 * ((i + rng() * 0.85) / nCore);
    const s = frac * len;
    const d = (rng() - 0.5) * 1.45 * c.half;
    const x = c.a[0] + ux * s + px * d, z = c.a[1] + uz * s + pz * d;
    const oldH = rawHeight(x, z);
    const fl = sampleHeight(patch, x, z);
    const colH = Math.max(oldH - fl, dug ? c.deep : 24);
    const radius = baseR * (0.65 + 0.70 * rng());
    const y = fl + radius + colH * (0.14 + 0.56 * rng());

    // Aim roughly toward the nearest mouth fan (or side bank for furrows) with energetic spread.
    let dirX = out[0], dirZ = out[1];
    if (!dug && heaps.length > 1) {
      const h0 = heaps[0], h1 = heaps[1];
      const d0 = Math.hypot(x - h0.at[0], z - h0.at[1]);
      const d1 = Math.hypot(x - h1.at[0], z - h1.at[1]);
      const target = d1 < d0 ? h1 : h0;
      const dx = target.at[0] - x, dz = target.at[1] - z, dl = Math.hypot(dx, dz) || 1;
      dirX = dx / dl; dirZ = dz / dl;
    }
    const vOut = (dug ? 32 + 40 * rng() : 48 + 82 * rng()) * fBoost;
    const vLat = (rng() - 0.5) * (dug ? 24 : 52) * fBoost;
    const vy = (dug ? 24 + 28 * rng() : 20 + 42 * rng()) * fBoost;
    const vx = dirX * vOut - dirZ * vLat;
    const vz = dirZ * vOut + dirX * vLat;
    const releaseTick = Math.round((s / crack) * 120 + rng() * 14);
    makeBody({
      x, y, z, vx, vy, vz, radius,
      aspect: [0.85 + 0.55 * rng(), 0.65 + 0.5 * rng(), 0.8 + 0.5 * rng()],
      releaseTick, kind: 'core',
    });
  }

  const nShard = dug ? ROCKFALL.furrowShard : ROCKFALL.shardCount;
  for (let i = 0; i < nShard; i++) {
    const frac = 0.04 + 0.92 * rng();
    const s = frac * len;
    const side = rng() < 0.5 ? -1 : 1;
    const d = side * c.half * (0.45 + 0.75 * rng());
    const x = c.a[0] + ux * s + px * d, z = c.a[1] + uz * s + pz * d;
    const oldH = rawHeight(x, z), fl = sampleHeight(patch, x, z);
    const radius = baseR * (0.30 + 0.34 * rng());
    const y = Math.max(fl + radius + 8, fl + (oldH - fl) * (0.45 + 0.5 * rng()));
    const vSide = side * (28 + 52 * rng()) * fBoost;
    const vAlong = (rng() - 0.35) * 65 * fBoost;
    const vy = (30 + 48 * rng()) * fBoost;
    const vx = out[0] * vAlong + px * vSide;
    const vz = out[1] * vAlong + pz * vSide;
    const releaseTick = Math.round((s / crack) * 120 + rng() * 18);
    makeBody({
      x, y, z, vx, vy, vz, radius,
      aspect: [0.7 + 0.9 * rng(), 0.45 + 0.55 * rng(), 0.65 + 0.7 * rng()],
      releaseTick, kind: 'shard',
    });
  }

  if (!dug && relief >= 80) {
    const nCalve = ROCKFALL.calveCount;
    for (let i = 0; i < nCalve; i++) {
      const frac = 0.14 + 0.72 * rng();
      const s = frac * len;
      const side = i % 2 === 0 ? 1 : -1;
      const d = side * (c.half + 10 + 28 * rng());
      const x = c.a[0] + ux * s + px * d, z = c.a[1] + uz * s + pz * d;
      const wallH = sampleHeight(patch, x, z);
      const radius = baseR * (0.45 + 0.42 * rng());
      const y = wallH + radius * 0.6;
      const releaseTick = Math.round((s / crack) * 120 + 24 + rng() * 140);
      makeBody({
        x, y, z,
        vx: -px * side * (8 + 14 * rng()) + ux * (rng() - 0.5) * 10,
        vy: 4 + 10 * rng(),
        vz: -pz * side * (8 + 14 * rng()) + uz * (rng() - 0.5) * 10,
        radius,
        aspect: [0.9 + 0.6 * rng(), 0.55 + 0.4 * rng(), 0.7 + 0.5 * rng()],
        releaseTick, kind: 'calve',
      });
    }
  }
  return bodies;
}

export function createRockfall(plan, startTick = 0) {
  const rf = plan.rockfall;
  if (!rf) return null;
  const bodies = spawnBodies(plan, rf.patch, rf.seed);
  return {
    plan,
    patch: rf.patch,
    seed: rf.seed,
    rng: createRng(hashInts(rf.seed, 0x5117)),
    startTick,
    elapsed: 0,
    bodies,
    impacts: [],
  };
}

// Advance one deterministic 1/120 s step. Returns impact events from this tick (zero land.query calls).
export function stepRockfall(sim) {
  const dt = ROCKFALL.dt, g = ROCKFALL.gravity;
  const tick = sim.elapsed++;
  const bodies = sim.bodies;
  const events = [];
  const spawnQueue = [];

  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (!b.active) {
      if (tick >= b.releaseTick) b.active = true;
      else continue;
    }
    if (b.asleep) continue;

    // Pure Newtonian gravity in air.
    b.vy -= g * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    // Integrate orientation quaternion from angular velocity.
    const halfDt = 0.5 * dt;
    const { qx, qy, qz, qw, wx, wy, wz } = b;
    b.qx = qx + halfDt * (wx * qw + wy * qz - wz * qy);
    b.qy = qy + halfDt * (wy * qw + wz * qx - wx * qz);
    b.qz = qz + halfDt * (wz * qw + wx * qy - wy * qx);
    b.qw = qw + halfDt * (-wx * qx - wy * qy - wz * qz);
    normQuat(b);

    const gr = sampleGround(sim.patch, b.x, b.z);

    // Water surface entry check (Phase 3 splashes + underwater drag).
    if (gr.h < -0.5 && b.y - b.radius * 0.5 < 0) {
      if (!b.splashed) {
        b.splashed = true;
        const spd = Math.hypot(b.vx, b.vy, b.vz);
        if (spd > 6) events.push({ x: b.x, y: 0, z: b.z, impulse: spd * Math.min(b.radius / 8, 3), radius: b.radius, water: true });
      }
      b.vx *= 0.96; b.vy *= 0.94; b.vz *= 0.96;
      b.wx *= 0.95; b.wy *= 0.95; b.wz *= 0.95;
    }

    const floorY = gr.h + b.radius * 0.72;
    if (b.y < floorY) {
      b.y = floorY;
      const vn = b.vx * gr.nx + b.vy * gr.ny + b.vz * gr.nz;
      if (vn < 0) {
        const imp = -vn;
        const e = imp < 3.5 ? 0 : ROCKFALL.restitution;
        const jn = -(1 + e) * vn;
        b.vx += jn * gr.nx;
        b.vy += jn * gr.ny;
        b.vz += jn * gr.nz;

        // Tangential Coulomb friction + spin coupling.
        const vtn = b.vx * gr.nx + b.vy * gr.ny + b.vz * gr.nz;
        const tx = b.vx - vtn * gr.nx, ty = b.vy - vtn * gr.ny, tz = b.vz - vtn * gr.nz;
        const vt = Math.hypot(tx, ty, tz);
        if (vt > 1e-3) {
          const jt = Math.min(ROCKFALL.friction * jn, vt);
          const s = jt / vt;
          b.vx -= tx * s;
          b.vy -= ty * s;
          b.vz -= tz * s;
          const spinPush = clamp(jt / Math.max(b.radius, 2), -2.5, 2.5);
          b.wx += (gr.ny * tz - gr.nz * ty) / vt * spinPush * 0.45;
          b.wz += (gr.nx * ty - gr.ny * tx) / vt * spinPush * 0.45;
        }
        b.wx *= 0.82; b.wy *= 0.82; b.wz *= 0.82;
        b.bounces++;

        if (imp > 14 && gr.h >= -0.5) {
          events.push({ x: b.x, y: gr.h, z: b.z, impulse: imp * Math.min(b.radius / 10, 2.6), radius: b.radius, water: false });
        }

        // Secondary fracture on violent first impact (conserves momentum, stays within body cap).
        if (imp > ROCKFALL.splitSpeed && b.splitGen === 0 && b.radius > 8.5 && bodies.length + spawnQueue.length + 2 <= ROCKFALL.maxBodies) {
          b.splitGen = 1;
          const rNew = b.radius * 0.68;
          b.radius = rNew; b.rx *= 0.72; b.ry *= 0.72; b.rz *= 0.72; b.mass = rNew * rNew * rNew;
          for (let d = 0; d < 2; d++) {
            const ang = sim.rng() * Math.PI * 2;
            const burst = 10 + 18 * sim.rng();
            const dr = rNew * (0.68 + 0.25 * sim.rng());
            const child = {
              x: b.x + Math.cos(ang) * dr * 0.8,
              y: b.y + dr * 0.4,
              z: b.z + Math.sin(ang) * dr * 0.8,
              vx: b.vx * 0.82 + Math.cos(ang) * burst,
              vy: Math.max(b.vy * 0.8, 10 + 14 * sim.rng()),
              vz: b.vz * 0.82 + Math.sin(ang) * burst,
              qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw,
              wx: b.wx + (sim.rng() - 0.5) * 4, wy: b.wy + (sim.rng() - 0.5) * 4, wz: b.wz + (sim.rng() - 0.5) * 4,
              rx: dr * (0.8 + 0.5 * sim.rng()), ry: dr * (0.6 + 0.5 * sim.rng()), rz: dr * (0.75 + 0.5 * sim.rng()),
              radius: dr, mass: dr * dr * dr, shade: sim.rng(),
              releaseTick: tick, active: true, asleep: false, bounces: 1, splitGen: 1, splashed: b.splashed, kind: 'shard',
            };
            spawnQueue.push(child);
          }
        }
      }

      // Damp rolling boulders after repeated ground impacts so talus scree settles naturally.
      if (b.bounces >= 2) {
        b.vx *= 0.88; b.vz *= 0.88;
        b.wx *= 0.85; b.wy *= 0.85; b.wz *= 0.85;
      }
      const spd = Math.hypot(b.vx, b.vy, b.vz);
      if ((b.bounces >= 1 && spd < ROCKFALL.sleepSpeed && gr.ny > 0.45) || (b.bounces >= 4 && spd < 9.5)) {
        b.asleep = true;
        b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
      }
    }
  }

  for (let i = 0; i < spawnQueue.length; i++) bodies.push(spawnQueue[i]);
  return events;
}

// Run the rockfall ahead deterministically at plan time to determine settle tick & verify stability.
export function planRockfall(land, plan) {
  const patch = buildPatch(land, plan);
  const seed = planSeed(plan);
  plan.rockfall = { patch, seed, landsTick: ROCKFALL.maxTicks, bodyCount: 0 };
  const sim = createRockfall(plan, 0);
  let landsTick = ROCKFALL.maxTicks;
  for (let t = 0; t < ROCKFALL.maxTicks; t++) {
    stepRockfall(sim);
    if (t >= ROCKFALL.minTicks && t % 12 === 0) {
      let total = 0, settled = 0;
      for (let i = 0; i < sim.bodies.length; i++) {
        const b = sim.bodies[i];
        total += b.mass;
        if (b.asleep || (b.bounces >= 2 && Math.hypot(b.vx, b.vy, b.vz) < 7)) settled += b.mass;
      }
      if (total > 0 && settled / total >= 0.88) { landsTick = t + 24; break; }
    }
  }
  plan.rockfall = { patch, seed, landsTick, bodyCount: sim.bodies.length };
  return plan.rockfall;
}
