// The sounds of Unbound (src/unbound/fx/sound.js), written out by the game's own sound and
// measured in numbers: how loud, how much of it is low, whether it is flattened at the top, and
// how late it comes from far off. Used by tools/unbound/fx.mjs; or by itself:
//   node tools/unbound/fx/sound.mjs [--out <folder for the .wav files>]
//
// Each voice is made twice in an OfflineAudioContext, in a page:
//   heard  through src/audio/audio.js as the game has it (its sends, its compressor, its trim and
//          its soft top), with everything else in the mix turned off: what a player hears
//   bare   straight to the output, nothing after it: what the voice itself puts out, which is
//          what says whether it is being driven into the top (the game's soft top hides that)

/** The voices, and how each is asked for when it is measured. */
export const TAKES = {
  'blast': { voice: 'blast', how: { size: 1, distance: 60 }, seconds: 11 },
  'blast-thrice': { voice: 'blast', how: { size: 1, distance: 45 }, seconds: 12, times: 3, apart: 0.3 },
  'blast-great-1km': { voice: 'blast', how: { size: 2.5, distance: 1000 }, seconds: 14 },
  'collapse': { voice: 'collapse', how: { seconds: 4, strength: 1, distance: 80 }, seconds: 11 },
  'thunder': { voice: 'thunder', how: { power: 1.5, distance: 300 }, seconds: 12 },
  'fire': { voice: 'fire', how: { seconds: 4, power: 1, distance: 20 }, seconds: 10 },
  'howl': { voice: 'howl', how: { seconds: 4, power: 1, distance: 40 }, seconds: 10 },
  'whoosh': { voice: 'whoosh', how: { power: 1, seconds: 0.8, distance: 10 }, seconds: 7 },
  'hit': { voice: 'hit', how: { heavy: true, distance: 5 }, seconds: 7 },
  'hit-light': { voice: 'hit', how: { heavy: false, distance: 5 }, seconds: 7 },
  'thud': { voice: 'thud', how: { size: 2, hard: 20, distance: 30 }, seconds: 7 },
  'zap': { voice: 'zap', how: { power: 1, distance: 20 }, seconds: 7 },
  // The cataclysms (src/unbound/spells), each as what of it is track 4's own voices, together, from
  // where the spells' check casts it: `more` are the other voices of the take, and when (s after the first).
  // (What the game's own sounds add, its 'thunder' and 'thud' and the spell's own cast, is not in these.)
  'starfall-blow': { voice: 'whoosh', how: { power: 1.6, seconds: 1.15, distance: 640 }, seconds: 17, more: [{ voice: 'blast', how: { size: 3, distance: 640 }, at: 0.85 }, { voice: 'collapse', how: { seconds: 7.5, strength: 1.6, distance: 640 }, at: 0.85 }] },
  'sunder-blow': { voice: 'blast', how: { size: 3, distance: 320 }, seconds: 16, more: [{ voice: 'collapse', how: { seconds: 5.8, strength: 1.2, distance: 320 }, at: 0 }] },
  'maw-drinking': { voice: 'howl', how: { seconds: 4.6, power: 1, dark: true, distance: 275 }, seconds: 12, more: [{ voice: 'collapse', how: { seconds: 4.6, strength: 0.8, distance: 275 }, at: 0 }] },
  'maw-burst': { voice: 'blast', how: { size: 3, distance: 275 }, seconds: 16, more: [{ voice: 'collapse', how: { seconds: 6.3, strength: 1.3, distance: 275 }, at: 0 }] },
  'pyre-blow': { voice: 'blast', how: { size: 3, distance: 640 }, seconds: 16, more: [{ voice: 'collapse', how: { seconds: 6.3, strength: 1.3, distance: 640 }, at: 0 }] },
};

/** When in the take the voice is asked for, s: after the game's sound has faded itself in. */
export const ASKED = 3;

// Runs in the page.
async function take(name, how, seconds, asked, wav, times = 1, apart = 0, more = []) {
  const { createAudio } = await import('/src/audio/audio.js');
  const { VOICES } = await import('/src/unbound/fx/sound.js');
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
          let first = null;
          for (let i = 0; i < times; i++) { const v = VOICES[name]({ ...to, chance: createRng(11 + i) }, ctx.currentTime + 0.02 + i * apart, how); first = first || v; }
          more.forEach((m, i) => VOICES[m.voice]({ ...to, chance: createRng(31 + i) }, ctx.currentTime + 0.02 + (m.at || 0), m.how));
          return first;
        });
      }
      ctx.resume();
    });
    const buf = await ctx.startRendering();
    return { l: buf.getChannelData(0), r: buf.getChannelData(1), made: !!made, late: made?.late ?? null };
  }
  const flat = (x) => {
    // The longest run of samples held at the top: a flattened wave stays there, a round one does not.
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
  const out = { name, made: heard.made, late: heard.late, onset: onset < 0 ? null : onset / SR - asked };
  const top = flat(mono), topBare = flat(bare.l);
  out.peak = top.peak; out.flatRun = top.run; out.barePeak = topBare.peak; out.bareFlatRun = topBare.run;
  if (onset < 0) return { ...out, rms: 0, rms1: 0, seconds: 0, bands: null };
  // How long it lasts (to the last 50 ms above a thousandth), and how loud over that and over its first second.
  let last = onset;
  for (let i = onset; i + 2205 < mono.length; i += 2205) {
    let e = 0;
    for (let j = 0; j < 2205; j++) e += mono[i + j] * mono[i + j];
    if (Math.sqrt(e / 2205) > 0.001) last = i + 2205;
  }
  const rmsOf = (a, b) => { let e = 0; for (let i = a; i < b; i++) e += mono[i] * mono[i]; return Math.sqrt(e / Math.max(1, b - a)); };
  out.seconds = (last - onset) / SR;
  out.rms = rmsOf(onset, last);
  out.rms1 = rmsOf(onset, Math.min(onset + SR, mono.length));
  // Where its weight is: the share of its energy under 60 Hz, 60 to 300, 300 to 2000, and above.
  const N = 131072, re = new Float64Array(N), im = new Float64Array(N), len = Math.min(N, last - onset);
  for (let i = 0; i < len; i++) re[i] = mono[onset + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / len));
  fft(re, im);
  const edges = [0, 60, 300, 2000, SR / 2], bands = [0, 0, 0, 0];
  let total = 0;
  for (let i = 1; i < N / 2; i++) {
    const f = i * SR / N, e = re[i] * re[i] + im[i] * im[i];
    total += e;
    for (let b = 0; b < 4; b++) if (f >= edges[b] && f < edges[b + 1]) bands[b] += e;
  }
  out.bands = bands.map((b) => b / (total || 1));
  if (wav) {
    // 16 bits, both sides, from just before it is heard to its end.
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

// Runs in the page: the judge of flat tops, shown a wave that is flattened and one that is not.
function flatControl() {
  const run = (x) => {
    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    let r = 0, most = 0;
    for (let i = 0; i < x.length; i++) { if (Math.abs(x[i]) >= peak * 0.997) { r++; most = Math.max(most, r); } else r = 0; }
    return most;
  };
  const round = new Float32Array(44100), cut = new Float32Array(44100);
  for (let i = 0; i < 44100; i++) { round[i] = 0.9 * Math.sin(i * 2 * Math.PI * 60 / 44100); cut[i] = Math.max(-0.9, Math.min(0.9, 1.8 * Math.sin(i * 2 * Math.PI * 60 / 44100))); }
  return { round: run(round), cut: run(cut) };
}

/**
 * One take, measured. @param {(expr: string) => Promise<any>} evaluate the page's
 * @param {string} name a key of TAKES, or '' for a take with nothing asked for
 * @param {{ how?: object, wav?: boolean }} [opts]
 */
export function measure(evaluate, name, { how = null, wav = false } = {}) {
  const t = TAKES[name] ?? { voice: '', how: {}, seconds: 7 };
  return evaluate(`(${take})(${JSON.stringify(t.voice)}, ${JSON.stringify({ ...t.how, ...how })}, ${t.seconds}, ${ASKED}, ${wav}, ${t.times || 1}, ${t.apart || 0}, ${JSON.stringify(t.more || [])})`);
}
export const flatJudge = (evaluate) => evaluate(`(${flatControl})()`);

/** The longest a round wave of 60 Hz or more can sit within 0.3% of its top, in samples at 44.1 kHz, and some over. */
export const FLAT_MOST = 40;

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
      console.log('take              late   onset   lasts   peak   rms    rms 1s  bare peak  flat  <60Hz 60-300 300-2k  >2k');
      for (const name of ['', ...Object.keys(TAKES)]) {
        const m = await measure(evaluate, name, { wav: !!out && !!name });
        if (m.wav && out) writeFileSync(join(out, `${name}.wav`), Buffer.from(m.wav, 'base64'));
        console.log(`${(name || '(nothing asked)').padEnd(17)} ${m.late == null ? '   -' : m.late.toFixed(2)}  ${m.onset == null ? '    -' : m.onset.toFixed(3)}  ${m.seconds.toFixed(2).padStart(5)}  ${m.peak.toFixed(3)}  ${m.rms.toFixed(3)}  ${m.rms1.toFixed(3)}   ${m.barePeak.toFixed(3).padStart(6)}   ${String(m.flatRun).padStart(4)}  ${m.bands ? m.bands.map(pc).join('   ') : ''}`);
      }
      console.log('flat-top judge:', JSON.stringify(await flatJudge(evaluate)), `(a run over ${FLAT_MOST} is a flattened wave)`);
    });
  } finally { await server.close(); }
}
