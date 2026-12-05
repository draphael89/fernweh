// Weather layers (rain, storm wind, fire and the hiss of fire under rain),
// the close ambience of walking (leaves, lapping water, meadow insects),
// and the wanderer's own sounds: footsteps by surface, jump, land and the
// whoosh of changing form.

import { Ctl, clamp, clamp01, smoothstep } from './util.js';

export function createWeather(ctx, dest, noise, rng) {
  const now0 = ctx.currentTime;
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);
  const loop = (buffer, rate) => {
    const s = keep(ctx.createBufferSource());
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(now0, rng() * buffer.duration);
    return s;
  };
  const filt = (type, f, q) => {
    const b = keep(ctx.createBiquadFilter());
    b.type = type; b.frequency.value = f; b.Q.value = q;
    return b;
  };
  const gain = (v = 0) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };

  const out = gain(1);
  out.connect(dest);

  // rain: a soft hiss, droplets, and a low patter when it pours
  const rHiss = loop(noise.white, 0.9);
  const rHissBp = filt('bandpass', 5000, 0.5);
  const rHissG = gain();
  rHiss.connect(rHissBp).connect(rHissG).connect(out);
  const rDropHp = filt('highpass', 1800, 0.6);
  const rDropG = gain();
  rDropHp.connect(rDropG).connect(out);
  const rPatLp = filt('lowpass', 900, 0.6);
  const rPatG = gain();
  rPatLp.connect(rPatG).connect(out);

  // storm: a deep gusting body and a moaning resonance
  const sBody = loop(noise.pink, 0.75);
  const sBodyBp = filt('bandpass', 320, 0.7);
  const sBodyG = gain();
  sBody.connect(sBodyBp).connect(sBodyG).connect(out);
  const sMoan = loop(noise.pink, 1.1);
  const sMoanBp = filt('bandpass', 520, 7);
  const sMoanG = gain();
  const sMoanPan = keep(ctx.createStereoPanner());
  sMoan.connect(sMoanBp).connect(sMoanG).connect(sMoanPan).connect(out);

  // fire: crackle and pops, a low roar, and hiss where rain meets flame
  const fCrBp = filt('bandpass', 2200, 0.7);
  const fCrG = gain();
  fCrBp.connect(fCrG).connect(out);
  const fPopLp = filt('lowpass', 1400, 0.8);
  const fPopG = gain();
  fPopLp.connect(fPopG).connect(out);
  const fRoar = loop(noise.brown, 1.3);
  const fRoarLp = filt('lowpass', 320, 0.6);
  const fRoarG = gain();
  fRoar.connect(fRoarLp).connect(fRoarG).connect(out);
  const fHiss = loop(noise.white, 1.1);
  const fHissHp = filt('highpass', 5500, 0.6);
  const fHissG = gain();
  fHiss.connect(fHissHp).connect(fHissG).connect(out);

  const crackleTargets = [[1.6, rDropHp], [0.55, rPatLp], [1.0, fCrBp], [0.35, fPopLp]].map(([rate, target]) => {
    const fg = gain(0);
    fg.connect(target);
    return [rate, fg];
  });
  let crackleLoops = [];
  function setCrackle(buf) {
    if (!buf) return;
    for (const s of crackleLoops) {
      try { s.stop(); } catch { /* ignore */ }
      try { s.disconnect(); } catch { /* ignore */ }
    }
    crackleLoops = [];
    const now = ctx.currentTime;
    for (const [rate, fg] of crackleTargets) {
      fg.gain.cancelScheduledValues(now);
      fg.gain.setValueAtTime(0, now);
      fg.gain.linearRampToValueAtTime(1, now + 0.05);
      const s = keep(ctx.createBufferSource());
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(fg);
      s.start(now, rng() * buf.duration);
      crackleLoops.push(s);
    }
  }
  if (noise.crackle) setCrackle(noise.crackle);

  const c = {
    rHiss: new Ctl(rHissG.gain, 0), rDrop: new Ctl(rDropG.gain, 0), rPat: new Ctl(rPatG.gain, 0),
    sBody: new Ctl(sBodyG.gain, 0), sBodyF: new Ctl(sBodyBp.frequency, 320),
    sMoan: new Ctl(sMoanG.gain, 0), sMoanF: new Ctl(sMoanBp.frequency, 520), sMoanPan: new Ctl(sMoanPan.pan, 0),
    fCr: new Ctl(fCrG.gain, 0), fPop: new Ctl(fPopG.gain, 0), fRoar: new Ctl(fRoarG.gain, 0), fHiss: new Ctl(fHissG.gain, 0),
    out: new Ctl(out.gain, 1),
  };

  let gust = 0, gustT = 0, gustTimer = 0, ph = rng() * 50;
  function update(S, dt, now) {
    ph += dt;
    gustTimer -= dt;
    if (gustTimer <= 0) { gustTimer = 1 + rng() * 3.5; gustT = rng(); }
    gust += (gustT - gust) * (1 - Math.exp(-dt / 0.9));
    const rain = S.rain, storm = S.storm, fire = S.fire;
    const human = S.form === 'human';
    const cover = human && S.surface === 'forest' ? 0.6 : 1; // canopy softens rain
    c.rHiss.set(0.22 * rain * cover, now, 0.4);
    c.rDrop.set(0.3 * rain * (human ? 1 : 0.6), now, 0.4);
    c.rPat.set(0.35 * smoothstep(0.4, 1, rain) * (human && S.surface === 'forest' ? 1.6 : 1), now, 0.5);
    c.sBody.set(0.5 * storm * (0.55 + 0.6 * gust), now, 0.2);
    c.sBodyF.set(220 + 260 * gust * storm, now, 0.3);
    c.sMoan.set(0.12 * smoothstep(0.3, 1, storm) * gust, now, 0.3);
    c.sMoanF.set(420 + 380 * gust, now, 0.5);
    c.sMoanPan.set(Math.sin(ph * 0.21) * 0.6, now, 0.5);
    const f = fire * fire;
    c.fCr.set(0.3 * fire, now, 0.3);
    c.fPop.set(0.4 * f, now, 0.3);
    c.fRoar.set(0.28 * f * (0.8 + 0.3 * gust), now, 0.3);
    c.fHiss.set(0.18 * fire * rain, now, 0.4);
    c.out.set(1 - 0.5 * S.cloud * (human ? 0 : 1), now, 0.4);
  }
  return { update, setCrackle, nodes: persistent };
}

// ------------------------------------------------------------ on foot

export function createFoot(ctx, buses, noise, rng, voices) {
  // buses: { near (dry, close), env (persistent ambience dest) }
  const now0 = ctx.currentTime;
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);
  const loop = (buffer, rate) => {
    const s = keep(ctx.createBufferSource());
    s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
    s.start(now0, rng() * buffer.duration);
    return s;
  };
  const pfilt = (type, f, q) => { const b = keep(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const pgain = (v = 0) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };

  // close ambience while walking
  const leaves = loop(noise.pink, 1.3);
  const leavesBp = pfilt('bandpass', 2600, 0.7);
  const leavesG = pgain();
  leaves.connect(leavesBp).connect(leavesG).connect(buses.env);
  const lap = loop(noise.brown, 1.8);
  const lapLp = pfilt('lowpass', 650, 0.7);
  const lapG = pgain();
  lap.connect(lapLp).connect(lapG).connect(buses.env);
  const meadow = loop(noise.white, 0.7);
  const meadowBp = pfilt('bandpass', 6200, 4);
  const meadowG = pgain();
  meadow.connect(meadowBp).connect(meadowG).connect(buses.env);
  const c = { leaves: new Ctl(leavesG.gain, 0), lap: new Ctl(lapG.gain, 0), meadow: new Ctl(meadowG.gain, 0) };

  let ph = rng() * 40, rustle = 0, rustleT = 0, rTimer = 0;
  function update(S, dt, now) {
    ph += dt;
    rTimer -= dt;
    if (rTimer <= 0) { rTimer = 0.8 + rng() * 2.5; rustleT = rng() * rng(); }
    rustle += (rustleT - rustle) * (1 - Math.exp(-dt / 0.7));
    const human = S.form === 'human' ? 1 : 0;
    const hush = 1 - S.hush;
    const forest = S.surface === 'forest' ? 1 : 0.35;
    c.leaves.set(human * hush * forest * (0.05 + 0.12 * rustle + 0.15 * S.storm), now, 0.3);
    const water = S.surface === 'water' || S.overWater ? 1 : S.surface === 'sand' ? 0.5 : 0;
    const wave = 0.5 + 0.5 * Math.sin(ph * 2.3) * Math.sin(ph * 0.9 + 1);
    c.lap.set(human * hush * water * (0.06 + 0.16 * wave), now, 0.15);
    const day = smoothstep(0.0, 0.3, S.sunElevation);
    const meadowBiome = S.biome === 'frost' ? 0 : S.biome === 'desert' ? 0.6 : 1;
    const pulse = 0.6 + 0.4 * Math.sin(ph * 7.1) * Math.sin(ph * 0.31);
    c.meadow.set(human * hush * day * meadowBiome * (S.surface === 'grass' || S.surface === 'forest' ? 1 : 0.4) * 0.03 * pulse * (1 - S.rain), now, 0.2);
  }

  // ---------------------------------------------------------- one-shots
  function nsrc(buffer, rate = 1) {
    const s = ctx.createBufferSource();
    s.buffer = buffer; s.loop = true; s.playbackRate.value = rate;
    return s;
  }
  function filt(type, f, q) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  function burst(t, buffer, type, f, q, peak, attack, decay, dest, nodes, rate = 1) {
    const n = nsrc(buffer, rate);
    const b = filt(type, f, q);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay);
    n.connect(b).connect(g).connect(dest);
    n.start(t, rng() * 2.5);
    n.stop(t + attack + decay * 7);
    nodes.push(n, b, g);
    return t + attack + decay * 7;
  }
  function thump(t, f, peak, decay, dest, nodes) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, t + decay * 3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.006, decay);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + decay * 7 + 0.01);
    nodes.push(o, g);
    return t + decay * 7;
  }

  const SURF = {
    grass: (t, a, d, n) => Math.max(burst(t, noise.pink, 'bandpass', 1700, 0.8, 0.75 * a, 0.012, 0.03, d, n), thump(t, 120, 0.15 * a, 0.02, d, n)),
    forest: (t, a, d, n) => Math.max(burst(t, noise.crackle || noise.white, 'bandpass', 2800, 0.8, 0.55 * a, 0.01, 0.04, d, n), burst(t, noise.pink, 'bandpass', 900, 0.9, 0.3 * a, 0.01, 0.025, d, n)),
    rock: (t, a, d, n) => Math.max(burst(t, noise.white, 'highpass', 2600, 0.7, 0.35 * a, 0.002, 0.008, d, n), thump(t, 190, 0.22 * a, 0.012, d, n)),
    sand: (t, a, d, n) => burst(t, noise.white, 'bandpass', 3800, 0.5, 0.3 * a, 0.04, 0.04, d, n),
    snow: (t, a, d, n) => Math.max(burst(t, noise.crackle || noise.white, 'bandpass', 1500, 1.2, 0.9 * a, 0.03, 0.04, d, n, 0.7), thump(t, 90, 0.1 * a, 0.02, d, n)),
    water: (t, a, d, n) => {
      const n0 = nsrc(noise.white);
      const b = filt('bandpass', 1600, 1.0);
      b.frequency.setValueAtTime(1800, t);
      b.frequency.exponentialRampToValueAtTime(600, t + 0.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1.1 * a, t + 0.015);
      g.gain.setTargetAtTime(0, t + 0.015, 0.06);
      n0.connect(b).connect(g).connect(d);
      n0.start(t, rng() * 2.5); n0.stop(t + 0.5);
      n.push(n0, b, g);
      return t + 0.5;
    },
  };

  function step(surface, speed, now, strength = 1) {
    if (voices.count('step') >= 4) return;
    const fn = SURF[surface] || SURF.grass;
    const sp = clamp(typeof speed === 'number' ? speed : 2, 0, 12);
    const amp = clamp((0.35 + 0.65 * smoothstep(0.5, 7, sp)) * strength, 0.05, 1.6) * (0.85 + rng() * 0.3);
    const p = ctx.createStereoPanner();
    p.pan.value = (rng() * 2 - 1) * 0.12;
    p.connect(buses.near);
    const nodes = [p];
    const end = fn(now + 0.005, amp * 0.42, p, nodes);
    voices.add('step', end + 0.05, nodes);
  }

  // A hoof: the weight of the horse, then whatever it struck. Faster strikes harder, and
  // the gait is heard because each foot lands when it lands.
  function hoof(surface, speed, now) {
    if (voices.count('hoof') >= 7) return;
    const sp = clamp(typeof speed === 'number' ? speed : 4, 0, 24);
    const amp = clamp(0.42 + sp / 20, 0.42, 1.35) * (0.82 + rng() * 0.36);
    const p = ctx.createStereoPanner();
    p.pan.value = (rng() * 2 - 1) * 0.16;
    p.connect(buses.near);
    const nodes = [p];
    const t = now + 0.004 + rng() * 0.006;
    let end = thump(t, 64 + rng() * 20, 0.2 * amp, 0.028, p, nodes);
    end = Math.max(end, (SURF[surface] || SURF.grass)(t + 0.006, amp * 0.34, p, nodes));
    if (surface === 'rock') end = Math.max(end, burst(t, noise.white, 'bandpass', 3300, 3, 0.13 * amp, 0.001, 0.012, p, nodes));
    voices.add('hoof', end + 0.05, nodes);
  }

  function jump(now) {
    if (voices.count('step') >= 4) return;
    const nodes = [];
    // cloth and breath: a short upward whoosh
    const t = now + 0.005;
    const n = nsrc(noise.pink);
    const b = filt('bandpass', 500, 1.0);
    b.frequency.setValueAtTime(400, t);
    b.frequency.exponentialRampToValueAtTime(1600, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.08);
    g.gain.linearRampToValueAtTime(0, t + 0.3);
    n.connect(b).connect(g).connect(buses.near);
    n.start(t, rng() * 3); n.stop(t + 0.35);
    nodes.push(n, b, g);
    voices.add('step', t + 0.4, nodes);
  }

  function land(surface, strength, now) {
    const s = clamp01(typeof strength === 'number' ? strength : 0.6);
    step(surface, 6, now, 0.8 + 0.8 * s);
    if (voices.count('step') < 5) {
      const nodes = [];
      const end = thump(now + 0.005, 85, 0.3 * s, 0.05, buses.near, nodes);
      voices.add('step', end + 0.05, nodes);
    }
  }

  // Changing form: up to the sky is a rising, opening rush; down to the
  // ground is a falling, settling one.
  function transform(to, now, duration = 1.4) {
    if (voices.count('transform') >= 2) return;
    const up = to !== 'human';
    const t = now + 0.01;
    const dur = duration;
    const nodes = [];
    const n = nsrc(noise.pink);
    const b = filt('bandpass', 600, 1.3);
    b.frequency.setValueAtTime(up ? 300 : 3800, t);
    b.frequency.exponentialRampToValueAtTime(up ? 4200 : 260, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.3, t + dur * (up ? 0.7 : 0.25));
    g.gain.linearRampToValueAtTime(0, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(up ? -0.5 : 0.5, t);
    p.pan.linearRampToValueAtTime(up ? 0.5 : -0.5, t + dur);
    n.connect(b).connect(g).connect(p).connect(buses.near);
    n.start(t, rng() * 3); n.stop(t + dur + 0.05);
    nodes.push(n, b, g, p);
    // A flutter of feathers as the wings open. Touchdown is sounded by the actual contact.
    if (up) {
      const f = nsrc(noise.pink);
      const fb = filt('bandpass', 1100, 1.4);
      const fg = ctx.createGain();
      fg.gain.value = 0;
      for (let k = 0; k < 6; k++) {
        const tt = t + 0.6 + k * 0.09;
        fg.gain.setValueAtTime(0, tt);
        fg.gain.linearRampToValueAtTime(0.12, tt + 0.02);
        fg.gain.linearRampToValueAtTime(0, tt + 0.07);
      }
      f.connect(fb).connect(fg).connect(buses.near);
      f.start(t, rng() * 3); f.stop(t + 1.3);
      nodes.push(f, fb, fg);
    }
    voices.add('transform', t + dur + 0.6, nodes);
  }

  // Horseback rear-kick: forceful double hoof thud + gritty turf strike + nasal horse snort.
  function kick(surface, strength, now) {
    if (voices.count('kick') >= 2) return;
    const s = clamp(typeof strength === 'number' ? strength : 0.85, 0.2, 1);
    const t = now + 0.006;
    const nodes = [];
    // Punchy rear-hoof impact
    let end = thump(t, 98, 0.42 * s, 0.045, buses.near, nodes);
    end = Math.max(end, thump(t + 0.065, 76, 0.36 * s, 0.055, buses.near, nodes));
    end = Math.max(end, (SURF[surface] || SURF.grass)(t + 0.01, 0.9 * s, buses.near, nodes));
    // Forceful equine snort: modulated resonant breath burst
    const sn = nsrc(noise.pink, 1.15);
    const sbp = filt('bandpass', 880, 1.6);
    sbp.frequency.setValueAtTime(1150, t);
    sbp.frequency.exponentialRampToValueAtTime(520, t + 0.28);
    const sg = ctx.createGain();
    const flutter = ctx.createOscillator();
    const fg = ctx.createGain();
    flutter.type = 'sine';
    flutter.frequency.value = 34 + rng() * 8;
    fg.gain.value = 0.12 * s;
    const sgBase = ctx.createGain();
    sgBase.gain.setValueAtTime(0, t);
    sgBase.gain.linearRampToValueAtTime(0.28 * s, t + 0.025);
    sgBase.gain.setTargetAtTime(0, t + 0.08, 0.07);
    sg.gain.value = 1;
    flutter.connect(fg).connect(sg.gain);
    sn.connect(sbp).connect(sg).connect(sgBase).connect(buses.near);
    sn.start(t, rng() * 3);
    sn.stop(t + 0.45);
    flutter.start(t);
    flutter.stop(t + 0.45);
    nodes.push(sn, sbp, sg, flutter, fg, sgBase);
    voices.add('kick', Math.max(end, t + 0.48) + 0.05, nodes);
  }

  return { update, step, jump, land, transform, nodes: persistent, hoof, kick };
}

