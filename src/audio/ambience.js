// Small ambient life: distant birdsong near the ground by day (most at
// dawn), and crickets on warm nights. Both stay quiet and far away.

import { Ctl, clamp01, smoothstep } from './util.js';

const INSECT_BIOME = {
  verdant: 1, steppe: 0.9, desert: 0.6, karst: 0.8, frost: 0, lagoon: 0.8, blossom: 1,
};
const BIRD_BIOME = {
  verdant: 1, steppe: 0.7, desert: 0.25, karst: 0.8, frost: 0.15, lagoon: 0.6, blossom: 1,
};

export function createAmbience(ctx, dest, noise, rng, voices) {
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);

  // crickets: two loops of different lengths and rates so the pattern drifts
  const insG = keep(ctx.createGain());
  insG.gain.value = 0;
  const insLp = keep(ctx.createBiquadFilter());
  insLp.type = 'lowpass';
  insLp.frequency.value = 9000;
  insG.connect(insLp).connect(dest);
  const insFade = keep(ctx.createGain());
  insFade.gain.value = 0;
  insFade.connect(insG);
  let cricketLoops = [];
  function setCrickets(buf) {
    if (!buf) return;
    for (const s of cricketLoops) {
      try { s.stop(); } catch { /* ignore */ }
      try { s.disconnect(); } catch { /* ignore */ }
    }
    cricketLoops = [];
    const now = ctx.currentTime;
    insFade.gain.cancelScheduledValues(now);
    insFade.gain.setValueAtTime(0, now);
    insFade.gain.linearRampToValueAtTime(1, now + 0.05);
    for (const rate of [1.0, 0.93]) {
      const s = keep(ctx.createBufferSource());
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(insFade);
      s.start(now, rng() * buf.duration);
      cricketLoops.push(s);
    }
  }
  if (noise.crickets) setCrickets(noise.crickets);
  const cIns = new Ctl(insG.gain, 0);
  const cInsLp = new Ctl(insLp.frequency, 9000);

  let nextBird = ctx.currentTime + 2;

  function birdCall(t, distance) {
    if (voices.count('bird') >= 3) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    o.type = 'sine';
    p.pan.value = (rng() * 2 - 1) * 0.8;
    g.gain.value = 0;
    o.connect(g).connect(p).connect(dest);
    const amp = 0.05 * (1 - 0.6 * distance) * (0.6 + 0.4 * rng());
    const kind = rng();
    let tt = t;
    if (kind < 0.45) {
      // whistled phrase
      const syll = 2 + Math.floor(rng() * 4);
      const base = 2200 + rng() * 1600;
      for (let i = 0; i < syll; i++) {
        const d = 0.07 + rng() * 0.12;
        const f0 = base * (0.85 + rng() * 0.35);
        const f1 = f0 * (rng() < 0.5 ? 1.25 : 0.8);
        o.frequency.setValueAtTime(f0, tt);
        o.frequency.exponentialRampToValueAtTime(f1, tt + d);
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(amp, tt + d * 0.25);
        g.gain.linearRampToValueAtTime(0, tt + d);
        tt += d + 0.05 + rng() * 0.1;
      }
    } else if (kind < 0.8) {
      // trill
      const n = 7 + Math.floor(rng() * 8);
      const base = 3000 + rng() * 1500;
      const rate = 0.045 + rng() * 0.02;
      for (let i = 0; i < n; i++) {
        const f0 = base * (1 - i * 0.012);
        o.frequency.setValueAtTime(f0 * 1.15, tt);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.85, tt + rate * 0.8);
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(amp * 0.7, tt + rate * 0.2);
        g.gain.linearRampToValueAtTime(0, tt + rate * 0.8);
        tt += rate;
      }
    } else {
      // soft two-note dove call, lower and slower
      const f0 = 520 + rng() * 260;
      for (let i = 0; i < 2; i++) {
        const f = i === 0 ? f0 : f0 * 0.84;
        const d = 0.32;
        o.frequency.setValueAtTime(f * 0.97, tt);
        o.frequency.linearRampToValueAtTime(f, tt + 0.06);
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(amp * 0.8, tt + 0.08);
        g.gain.linearRampToValueAtTime(0, tt + d);
        tt += d + 0.12;
      }
    }
    o.start(t);
    o.stop(tt + 0.05);
    voices.add('bird', tt + 0.1, [o, g, p]);
  }

  function update(S, dt, now, quiet) {
    const land = S.overWater ? 0 : 1;
    const nearGround = 1 - smoothstep(25, 260, S.agl);
    const night = 1 - smoothstep(-0.18, -0.03, S.sunElevation);
    const clear = 1 - S.cloud;
    const hush = 1 - S.hush;
    const ins = night * nearGround * land * (INSECT_BIOME[S.biome] ?? 0.8) * clear * hush * (1 - 0.7 * S.rain);
    cIns.set(ins * 0.08 * (S.title ? 0.7 : 1), now, 0.6);
    cInsLp.set(4000 + 6000 * nearGround, now, 0.5);

    // birds: dawn chorus strongest, some through the day
    const h = S.timeOfDay;
    const dawn = smoothstep(4.5, 6.2, h) * (1 - smoothstep(8.5, 10.5, h));
    const day = smoothstep(-0.02, 0.15, S.sunElevation);
    const rate = (dawn * 0.45 + day * 0.07) * nearGround * land * (BIRD_BIOME[S.biome] ?? 0.5) * clear
      * (S.hush > 0.25 ? 0 : 1) * (1 - S.rain) * (1 - S.dread);
    if (quiet) { nextBird = Math.max(nextBird, now + 1); return; }
    if (now >= nextBird) {
      if (rate > 0.005) {
        birdCall(now + 0.05, clamp01(S.agl / 260));
        if (rng() < 0.3 * dawn) birdCall(now + 0.4 + rng() * 0.8, clamp01(S.agl / 200 + 0.3));
        nextBird = now + Math.max(1.2, -Math.log(1 - rng() * 0.98) / rate);
      } else {
        nextBird = now + 1;
      }
    }
  }

  return { update, setCrickets, nodes: persistent };
}
