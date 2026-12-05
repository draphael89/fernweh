// Wind: the main instrument of speed. Five layers of filtered looping noise
// whose level, brightness and stereo position follow speed, dive, bank,
// flapping and cloud, with a slow random gust walk on top.
// Also the surface layer: water hiss and spray when skimming, ground rush,
// and a slow ocean swell heard when low over water.

import { Ctl, Gate, clamp, clamp01, lerp, smoothstep, saturationCurve } from './util.js';

// Overall wind loudness (linear gain) against airspeed in m/s.
const LOUD = [
  [0, 0.12], [12, 0.26], [25, 0.42], [40, 0.58], [70, 0.7],
  [100, 0.8], [130, 0.9], [170, 1.0], [400, 1.0],
];

function loudness(speed) {
  for (let i = 1; i < LOUD.length; i++) {
    if (speed <= LOUD[i][0]) {
      const [x0, y0] = LOUD[i - 1];
      const [x1, y1] = LOUD[i];
      return lerp(y0, y1, (speed - x0) / (x1 - x0));
    }
  }
  return 1;
}

export function createWind(ctx, dest, noise, rng, mobile = false) {
  const now0 = ctx.currentTime;
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);

  const sum = keep(ctx.createGain());
  const muffle = keep(ctx.createBiquadFilter());
  muffle.type = 'lowpass';
  muffle.Q.value = 0.4;
  const level = keep(ctx.createGain());
  const masterPan = keep(ctx.createStereoPanner());
  sum.connect(muffle).connect(level).connect(masterPan).connect(dest);

  function loop(buffer, rate) {
    const s = keep(ctx.createBufferSource());
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(now0, rng() * buffer.duration);
    return s;
  }
  function filter(type, f, q) {
    const b = keep(ctx.createBiquadFilter());
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  function gain(v = 0) {
    const g = keep(ctx.createGain());
    g.gain.value = v;
    return g;
  }
  function panner() {
    const p = keep(ctx.createStereoPanner());
    return p;
  }

  // body: low, round pressure of air around the body
  const bodySrc = loop(noise.pink, 0.93);
  const bodyHp = filter('highpass', 55, 0.5);
  const bodyLp = filter('lowpass', 380, 0.6);
  const bodyG = gain();
  bodySrc.connect(bodyHp).connect(bodyLp).connect(bodyG).connect(sum);

  // air: the main rush, a band that brightens with speed and gusts
  const airSrc = loop(noise.pink, 1.06);
  const airBp = filter('bandpass', 700, 0.75);
  const airG = gain();
  const airPan = panner();
  airSrc.connect(airBp).connect(airG).connect(airPan).connect(sum);

  // edge: high hiss over the feathers, mostly at speed
  const edgeSrc = loop(noise.white, 0.97);
  const edgeHp = filter('highpass', 3200, 0.5);
  const edgeLp = filter('lowpass', 9000, 0.5);
  const edgeG = gain();
  const edgePan = panner();
  edgeSrc.connect(edgeHp).connect(edgeLp).connect(edgeG).connect(edgePan).connect(sum);

  // roar: saturated low rumble only in hard dives
  const roarSrc = loop(noise.brown, 1.0);
  const roarLp = filter('lowpass', 180, 0.9);
  const roarShape = keep(ctx.createWaveShaper());
  roarShape.curve = saturationCurve(2.2);
  const roarHp = filter('highpass', 32, 0.7);
  const roarG = gain();
  roarSrc.connect(roarLp).connect(roarShape).connect(roarHp).connect(roarG);
  const roarGate = new Gate(roarG, sum, mobile, 1.5);

  // whistle: two narrow resonances that sing faintly at high speed
  const whSrc = loop(noise.white, 1.02);
  const wh1 = filter('bandpass', 1300, 22);
  const wh2 = filter('bandpass', 1950, 28);
  const whG = gain();
  whSrc.connect(wh1).connect(whG);
  whSrc.connect(wh2).connect(whG);
  const whGate = new Gate(whG, sum, mobile, 1.5);

  const c = {
    body: new Ctl(bodyG.gain, 0),
    bodyLp: new Ctl(bodyLp.frequency, 380),
    air: new Ctl(airG.gain, 0),
    airF: new Ctl(airBp.frequency, 700),
    airPan: new Ctl(airPan.pan, 0),
    edge: new Ctl(edgeG.gain, 0),
    edgeHp: new Ctl(edgeHp.frequency, 3200),
    edgePan: new Ctl(edgePan.pan, 0),
    roar: new Ctl(roarG.gain, 0),
    roarLp: new Ctl(roarLp.frequency, 180),
    wh: new Ctl(whG.gain, 0),
    wh1: new Ctl(wh1.frequency, 1300),
    wh2: new Ctl(wh2.frequency, 1950),
    muffle: new Ctl(muffle.frequency, 16000),
    level: new Ctl(level.gain, 0),
    pan: new Ctl(masterPan.pan, 0),
  };

  // gust walk
  let gust = 0, gustTarget = 0, gustTimer = 0;
  let phase = rng() * 100;
  let duck = 1, duckTarget = 1, duckUntil = 0;
  // smoothed inputs
  let sSpeed = 30, sDive = 0, sFlap = 0, sBank = 0, sFlow = 0;

  function update(S, dt, now) {
    const title = S.title;
    sFlow += ((title ? 0 : clamp01(S.flow || 0)) - sFlow) * (1 - Math.exp(-dt / 0.9));
    const speedIn = title ? 20 : S.speed;
    const k = 1 - Math.exp(-dt / 0.25);
    sSpeed += (speedIn - sSpeed) * k;
    sDive += ((title ? 0 : S.dive) - sDive) * (1 - Math.exp(-dt / 0.4));
    sFlap += ((title ? 0 : S.flapping) - sFlap) * (1 - Math.exp(-dt / 0.3));
    sBank += ((title ? 0 : S.bank) - sBank) * (1 - Math.exp(-dt / 0.2));

    gustTimer -= dt;
    if (S.gust >= 0 && !title) {
      // The world's own wind: heard as it arrives.
      gustTarget = 0.12 + S.gust * 0.95;
    } else if (gustTimer <= 0) {
      gustTimer = 1.4 + rng() * 4.5;
      const r = rng();
      gustTarget = r * r * (title ? 0.6 : 0.45 + 0.55 * clamp01(sSpeed / 120));
    }
    gust += (gustTarget - gust) * (1 - Math.exp(-dt / (gustTarget > gust ? (S.gust >= 0 ? 0.3 : 0.9) : S.gust >= 0 ? 1.2 : 2.4)));
    phase += dt;
    const flutter = 0.5 + 0.5 * Math.sin(phase * 1.31) * Math.sin(phase * 0.47 + 1.7);

    if (now > duckUntil) duckTarget = 1;
    duck += (duckTarget - duck) * (1 - Math.exp(-dt / 0.8));

    const sp = sSpeed;
    const L = loudness(sp) * (title ? 0.55 : 1);
    const fast = smoothstep(40, 150, sp);
    const dive = sDive;
    const g = gust * 0.8 + flutter * 0.2;

    // Cruise is mostly body and soft air; speed and dive open the top.
    c.body.set(L * (0.42 + 0.18 * sFlap) * (0.9 + 0.2 * g), now, 0.12);
    c.bodyLp.set(320 + 260 * fast + 120 * g, now, 0.15);
    // With the tailwind the rush opens up: a little louder, a good deal brighter.
    c.air.set(L * (0.52 + 0.22 * fast) * (0.7 + 0.55 * g) * (1 + 0.2 * sFlow), now, 0.1);
    c.airF.set((420 + 1500 * fast + 500 * dive + 650 * sFlow) * (0.85 + 0.35 * g), now, 0.15);
    const bankN = clamp(sBank / 1.4, -1, 1);
    c.airPan.set(clamp(bankN * 0.55 + (g - 0.4) * 0.12, -0.9, 0.9), now, 0.12);
    c.edge.set(L * (0.05 + 0.28 * fast * fast + 0.12 * dive + 0.07 * sFlow) * (0.8 + 0.4 * g), now, 0.1);
    c.edgeHp.set(3600 - 1200 * fast, now, 0.2);
    c.edgePan.set(-bankN * 0.35, now, 0.15);
    c.pan.set(bankN * 0.4, now, 0.2);
    const roar = smoothstep(70, 150, sp) * smoothstep(0.25, 0.9, dive);
    roarGate.update(roar > 1e-4, now);
    if (roarGate.connected) {
      c.roar.set(L * 0.9 * roar, now, 0.12);
      c.roarLp.set(140 + 160 * roar + 60 * g, now, 0.2);
    }
    const whLvl = L * 0.35 * smoothstep(60, 150, sp) * (0.4 + 0.6 * dive) * (0.6 + 0.4 * g);
    whGate.update(whLvl > 1e-4, now);
    if (whGate.connected) {
      const wf = 900 + sp * 9;
      c.wh.set(whLvl, now, 0.15);
      c.wh1.set(wf, now, 0.2);
      c.wh2.set(wf * 1.49, now, 0.2);
    }

    // Cloud: wrap the wind in cotton.
    const cloud = S.cloud;
    // On hooves the wind is kept low and dull at a horse's pace, and comes up whole as the
    // run leaves any gallop behind.
    const human = S.form === 'human';
    const open = human ? Math.min(1, Math.max(0, (sSpeed - 22) / 100)) : 1;
    c.muffle.set(Math.min(lerp(4500, 16000, open), lerp(16000, 850, Math.pow(cloud, 0.6))), now, 0.25);
    c.level.set((S.form === 'dolphin' ? 0.12 : 1) * (1 - 0.5 * cloud) * duck * 0.55 * lerp(0.4, 1, open) * (1 - 0.6 * S.hush), now, 0.2);
  }

  function duckFor(now, amount, seconds) {
    duckTarget = amount;
    duckUntil = now + seconds;
  }

  return { update, duckFor, nodes: persistent };
}

export function createSurface(ctx, dest, noise, rng, mobile = false) {
  const now0 = ctx.currentTime;
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);
  function loop(buffer, rate) {
    const s = keep(ctx.createBufferSource());
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(now0, rng() * buffer.duration);
    return s;
  }
  function filter(type, f, q) {
    const b = keep(ctx.createBiquadFilter());
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  function gain(v = 0) {
    const g = keep(ctx.createGain());
    g.gain.value = v;
    return g;
  }

  const out = gain(1);
  out.connect(dest);

  // water hiss with bubbly amplitude flutter driven by slow noise
  const skimBus = gain(1);
  const skimGate = new Gate(skimBus, out, mobile, 1.5);
  const hissSrc = loop(noise.white, 1.0);
  const hissBp = filter('bandpass', 4200, 0.6);
  const hissMod = gain(0.6);
  const hissG = gain();
  hissSrc.connect(hissBp).connect(hissMod).connect(hissG).connect(skimBus);
  const modSrc = loop(noise.brown, 6.0);
  const modDepth = gain(0.9);
  modSrc.connect(modDepth).connect(hissMod.gain);

  // spray crackle
  const sprSrc = loop(noise.crackle, 1.0);
  const sprHp = filter('highpass', 2600, 0.6);
  const sprG = gain();
  sprSrc.connect(sprHp).connect(sprG).connect(skimBus);

  // wake: low churn of water under you when skimming
  const wakeSrc = loop(noise.brown, 1.4);
  const wakeLp = filter('lowpass', 500, 0.8);
  const wakeG = gain();
  wakeSrc.connect(wakeLp).connect(wakeG).connect(skimBus);

  // ground rush
  const gSrc = loop(noise.pink, 0.88);
  const gHp = filter('highpass', 110, 0.5);
  const gLp = filter('lowpass', 750, 0.7);
  const gG = gain();
  gSrc.connect(gHp).connect(gLp).connect(gG);
  const groundGate = new Gate(gG, out, mobile, 1.5);

  // distant ocean swell when low over water
  const seaSrc = loop(noise.brown, 0.8);
  const seaLp = filter('lowpass', 420, 0.5);
  const seaHp = filter('highpass', 40, 0.5);
  const seaG = gain();
  seaSrc.connect(seaHp).connect(seaLp).connect(seaG);
  const seaGate = new Gate(seaG, out, mobile, 2.5);

  const c = {
    hiss: new Ctl(hissG.gain, 0),
    hissF: new Ctl(hissBp.frequency, 4200),
    spray: new Ctl(sprG.gain, 0),
    wake: new Ctl(wakeG.gain, 0),
    ground: new Ctl(gG.gain, 0),
    groundLp: new Ctl(gLp.frequency, 750),
    sea: new Ctl(seaG.gain, 0),
    seaLp: new Ctl(seaLp.frequency, 420),
  };

  let t = rng() * 50;
  let sSkim = 0;
  function update(S, dt, now) {
    t += dt;
    sSkim += (S.skim - sSkim) * (1 - Math.exp(-dt / 0.12));
    const water = S.overWater && !S.title ? 1 : 0;
    const land = 1 - (S.overWater ? 1 : 0);
    const spd = smoothstep(10, 120, S.speed);
    const near = 1 - smoothstep(3, 45, S.agl);

    const submerged = S.form === 'dolphin';
    const skimW = sSkim * water;
    const hissLvl = 0.4 * (skimW * (0.4 + 0.6 * spd) + 0.12 * near * water * spd);
    skimGate.update(submerged || hissLvl > 1e-4 || skimW > 1e-4, now);
    if (skimGate.connected) {
      c.hiss.set(hissLvl, now, 0.06);
      c.hissF.set(3000 + 3000 * spd, now, 0.1);
      c.spray.set(0.22 * skimW * spd, now, 0.05);
      c.wake.set(submerged ? 0.17 + spd * 0.55 : 0.55 * skimW * (0.5 + 0.5 * spd), now, 0.08);
    }

    const skimL = sSkim * land;
    const rush = (near * spd * 0.8 + skimL * 0.7) * land * (S.title ? 0 : 1);
    groundGate.update(rush > 1e-4, now);
    if (groundGate.connected) {
      c.ground.set(0.45 * rush, now, 0.08);
      c.groundLp.set(500 + 1400 * spd * near, now, 0.1);
    }

    // slow swells, 7..11 s period, with a little randomness
    const wave = 0.55 + 0.3 * Math.sin(t * 0.71) + 0.15 * Math.sin(t * 0.43 + 2.1);
    const low = 1 - smoothstep(40, 650, S.agl);
    const lagoon = S.biome === 'lagoon' ? 1.35 : 1;
    const seaLvl = submerged ? 0.32 + 0.20 * wave : Number(S.overWater) * low * wave * 0.32 * lagoon * (1 - 0.6 * S.cloud);
    seaGate.update(seaLvl > 1e-4, now);
    if (seaGate.connected) {
      c.sea.set(seaLvl, now, 0.4);
      c.seaLp.set((submerged ? 120 : 300) + 260 * wave, now, 0.4);
    }
  }

  return { update, nodes: persistent };
}
