// The dragon's voice (src/unbound/beasts/voice.js), written out by the game's own sound and
// measured in numbers, the way tools/unbound/fx/sound.mjs measures the mode's other voices:
// when it is first heard, how long it lasts, how loud, whether it is flattened at the top, and
// where its weight is. Used by tools/unbound/beasts.mjs; or by itself:
//   node tools/unbound/beasts/voice.mjs [--out <folder for the .wav files>]
//
// Each cry is made twice in an OfflineAudioContext, in a page:
//   heard  through src/audio/audio.js as the game has it, with everything else in the mix off
//   bare   straight to the output: what the voice itself puts out, which is what says whether
//          it is driven into the top (the game's soft top would hide that)

/** When in the take the cry is asked for, s: after the game's sound has faded itself in. */
export const ASKED = 3;
/** The longest a round wave of 60 Hz or more can sit within 0.3% of its top, in samples at 44.1 kHz, and some over. */
export const FLAT_MOST = 40;

// Runs in the page.
async function take(name, how, seconds, asked, wav) {
  const { createAudio } = await import('/src/audio/audio.js');
  const { cry, CRIES } = await import('/src/unbound/beasts/voice.js');
  const { createRng } = await import('/src/core/rng.js');
  const SR = 44100;
  async function render(bare) {
    const ctx = new OfflineAudioContext(2, SR * seconds, SR);
    const audio = createAudio({ context: ctx, seed: 7, solo: 'mystery' });
    await audio.start();
    await audio.settled();
    let made = null;
    ctx.suspend(asked).then(() => {
      if (name) {
        made = audio.voice((k) => {
          let to = k;
          if (bare) {
            const out = ctx.createGain();
            out.connect(ctx.destination);
            to = { ...k, buses: { near: out, far: ctx.createGain(), deep: out }, voices: null, duck() {} };
          }
          return cry({ ...to, chance: createRng(11) }, ctx.currentTime + 0.02, { ...CRIES[name], ...how });
        });
      }
      ctx.resume();
    });
    const buf = await ctx.startRendering();
    return { l: buf.getChannelData(0), r: buf.getChannelData(1), made: !!made, late: made?.late ?? null };
  }
  const flat = (x) => {
    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    let run = 0, most = 0;
    if (peak > 1e-4) for (let i = 0; i < x.length; i++) { if (Math.abs(x[i]) >= peak * 0.997) { run++; most = Math.max(most, run); } else run = 0; }
    return { peak, run: most };
  };
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < len / 2; j++) {
          const a = i + j, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  const heard = await render(false), bare = await render(true);
  const mono = new Float32Array(heard.l.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (heard.l[i] + heard.r[i]) / 2;
  const from = Math.round(asked * SR);
  // When it is first heard: the first of 20 ms whose loudness passes a thousandth of full scale.
  let onset = -1;
  for (let i = from; i + 882 < mono.length && onset < 0; i += 221) {
    let e = 0;
    for (let j = 0; j < 882; j++) e += mono[i + j] * mono[i + j];
    if (Math.sqrt(e / 882) > 0.001) onset = i;
  }
  const top = flat(mono), topBare = flat(bare.l);
  const out = { name, made: heard.made, late: heard.late, onset: onset < 0 ? null : onset / SR - asked, peak: top.peak, barePeak: topBare.peak, bareFlatRun: topBare.run, rms: 0, seconds: 0, bands: null, rise: null };
  if (onset < 0) return out;
  // How long it lasts (to the last 50 ms above a thousandth), and how loud over that.
  let last = onset;
  for (let i = onset; i + 2205 < mono.length; i += 2205) {
    let e = 0;
    for (let j = 0; j < 2205; j++) e += mono[i + j] * mono[i + j];
    if (Math.sqrt(e / 2205) > 0.001) last = i + 2205;
  }
  const rmsOf = (a, b) => { let e = 0; for (let i = a; i < b; i++) e += mono[i] * mono[i]; return Math.sqrt(e / Math.max(1, b - a)); };
  out.seconds = (last - onset) / SR;
  out.rms = rmsOf(onset, last);
  // Where its weight is: the share of its energy under 60 Hz, 60 to 300, 300 to 2000, and above;
  // and how much more of it is above 1500 Hz in its last third than in its first (the breath drawn in).
  const share = (a, b) => {
    const N = 65536, re = new Float64Array(N), im = new Float64Array(N), len = Math.min(N, b - a);
    for (let i = 0; i < len; i++) re[i] = mono[a + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / len));
    fft(re, im);
    const edges = [0, 60, 300, 2000, SR / 2], bands = [0, 0, 0, 0];
    let total = 0, high = 0;
    for (let i = 1; i < N / 2; i++) {
      const f = i * SR / N, e = re[i] * re[i] + im[i] * im[i];
      total += e;
      if (f >= 1500) high += e;
      for (let k = 0; k < 4; k++) if (f >= edges[k] && f < edges[k + 1]) bands[k] += e;
    }
    return { bands: bands.map((v) => v / (total || 1)), high: high / (total || 1) };
  };
  out.bands = share(onset, last).bands;
  // (Over the cry itself as it was asked for: what comes after is the hall.)
  const asks = Math.min(last, onset + Math.round(({ ...CRIES[name], ...how }).seconds * SR)), third = Math.floor((asks - onset) / 3);
  out.rise = share(asks - third, asks).high / Math.max(share(onset, onset + third).high, 1e-9);
  if (wav) {
    const a = Math.max(0, onset - Math.round(0.1 * SR)), b = Math.min(mono.length, last + Math.round(0.2 * SR)), n = b - a;
    const bytes = new Uint8Array(44 + n * 4), v = new DataView(bytes.buffer);
    const put = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
    put(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) {
      v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, heard.l[a + i])) * 32767, true);
      v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, heard.r[a + i])) * 32767, true);
    }
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    out.wav = btoa(s);
  }
  return out;
}

/**
 * One cry, measured. @param {(expr: string) => Promise<any>} evaluate the page's
 * @param {string} name a key of CRIES (src/unbound/beasts/voice.js), or '' for a take with nothing asked for
 * @param {{ how?: object, wav?: boolean, seconds?: number }} [opts]
 */
export function measure(evaluate, name, { how = {}, wav = false, seconds = 8 } = {}) {
  return evaluate(`(${take})(${JSON.stringify(name)}, ${JSON.stringify(how)}, ${seconds}, ${ASKED}, ${wav})`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { startServer } = await import('../../serve.mjs');
  const { withPage } = await import('../../browser.mjs');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
  if (out) mkdirSync(out, { recursive: true });
  const server = await startServer({ quiet: true });
  try {
    await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
      await send('Page.navigate', { url: `${server.url}assets/music/manifest.json` });
      await waitFor('document.readyState === "complete"', 'page');
      const pc = (x) => `${(x * 100).toFixed(0).padStart(3)}%`;
      console.log('cry               late   onset   lasts   peak   rms    bare peak  flat  <60Hz 60-300 300-2k  >2k  top rises');
      for (const [name, how] of [['', {}], ['roar', { distance: 60 }], ['fire', { distance: 60 }], ['growl', { distance: 30 }], ['pain', { distance: 60 }], ['roar', { distance: 600 }], ['roar', { distance: 60, size: 1.5 }]]) {
        const m = await measure(evaluate, name, { how, wav: !!out && !!name });
        const tag = `${name || '(nothing asked)'}${how.distance ? ` ${how.distance}m` : ''}${how.size ? ` x${how.size}` : ''}`;
        if (m.wav && out) writeFileSync(join(out, `${tag.replace(/[^a-z0-9.]+/g, '-')}.wav`), Buffer.from(m.wav, 'base64'));
        console.log(`${tag.padEnd(17)} ${m.late == null ? '   -' : m.late.toFixed(2)}  ${m.onset == null ? '    -' : m.onset.toFixed(3)}  ${m.seconds.toFixed(2).padStart(5)}  ${m.peak.toFixed(3)}  ${m.rms.toFixed(3)}  ${m.barePeak.toFixed(3).padStart(8)}  ${String(m.bareFlatRun).padStart(4)}  ${m.bands ? m.bands.map(pc).join('  ') : ''}  ${m.rise == null ? '' : m.rise.toFixed(1)}`);
      }
    });
  } finally { await server.close(); }
}
