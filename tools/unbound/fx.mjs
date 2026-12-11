// Track 4's check (docs/unbound/fx.md): the violence of the picture and the sound.
// Run by tools/unbound-check.mjs on a page of its own, stepped by hand so that times are exact.
// What is judged is done with real keys where there is a key for it (the Smite, 4), and through
// S.fx where another track would call it. A claim stands beside a control that must come out
// the other way. Pictures of everything go to --out.
import { measure, flatJudge, FLAT_MOST, TAKES } from './fx/sound.mjs';

const BASE = 'seed=42&quality=1&time=11';

/** @param {any} kit */
export default async (kit) => {
  const { evaluate, claim, control, step, tap, shot, S, U, PLAIN } = kit;
  const FX = `${U}.tracks.fx.check`;
  const r1 = (v) => Math.round(v * 10) / 10;
  const seconds = async (s) => { for (let left = Math.round(s * 120); left > 0; left -= 30) await step(Math.min(left, 30)); };
  const state = () => evaluate(`(() => { const c = ${FX}, f = ${S}.fx; return { ...c.live, flying: c.chunks.flying, drawn: c.drawn, px: c.shake.peakPx, trauma: c.shake.trauma, kicks: c.shake.kicks, coming: c.coming.length, lights: f.lights.length, waves: f.waves.length, now: ${S}.time.now, quiet: f.quiet }; })()`);
  // The picture as 96 by 54 greys, read in the same breath as it is drawn.
  const GLANCE = `(() => { __fernweh.step(1); const c = document.querySelector('canvas'), o = document.createElement('canvas'); o.width = 96; o.height = 54; const x = o.getContext('2d'); x.drawImage(c, 0, 0, 96, 54); const d = x.getImageData(0, 0, 96, 54).data, g = []; for (let i = 0; i < d.length; i += 4) g.push(Math.round(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11)); return g; })()`;
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) n++; return n / a.length; };
  const onFoot = async (query) => {
    await kit.open(query);
    await kit.stand();
    await step(20);
    await kit.clearHunters();
    await tap('Digit3');
    await step(60);
  };
  const listen = () => evaluate(`(() => { window.__blasts = []; ${S}.bus.on('blast', (e) => __blasts.push({ at: e.at, radius: e.radius, now: ${S}.time.now })); return true; })()`);
  // The eye the renderer was handed for the frame just drawn, and how far one is turned from
  // another, in dots of the picture.
  const eyeNow = () => evaluate(`(() => { const h = ${FX}.handed; return { f: h.forward, p: h.pos, pixel: h.pixel, frames: h.frames }; })()`);
  const aside = (a, b) => {
    const x = [a.f[1] * b.f[2] - a.f[2] * b.f[1], a.f[2] * b.f[0] - a.f[0] * b.f[2], a.f[0] * b.f[1] - a.f[1] * b.f[0]];
    return Math.atan2(Math.hypot(...x), a.f[0] * b.f[0] + a.f[1] * b.f[1] + a.f[2] * b.f[2]) / b.pixel;
  };
  // A frame for every tick for a third of a second, as a player's screen would have, so that the
  // worst the eye is knocked is seen and not stepped over.
  const watch = async (from) => {
    let most = 0, moved = 0;
    for (let i = 0; i < 36; i++) {
      await step(1);
      const e = await eyeNow();
      most = Math.max(most, aside(from, e));
      moved = Math.max(moved, Math.hypot(e.p[0] - from.p[0], e.p[1] - from.p[1], e.p[2] - from.p[2]));
      if (i === 35) return { most, moved, frames: e.frames - from.frames };
    }
    return { most, moved, frames: 0 };
  };
  const smite = async () => {
    await tap('Digit4');
    for (let i = 0; i < 40; i++) { await step(4); if ((await evaluate('__blasts.length')) > 0) break; }
    return evaluate('__blasts[__blasts.length - 1] || null');
  };

  // ---- 1. Without the flag: the control for all that follows. The same key leaves the picture alone.
  await kit.open(BASE);
  await kit.stand();
  await step(60);
  const plainBefore = await evaluate(GLANCE);
  await tap('Digit3'); await step(20);
  await tap('Digit4'); await step(100);
  const plainAfter = await evaluate(GLANCE);
  const plainChange = differ(plainBefore, plainAfter);
  const fetched = await evaluate(`performance.getEntriesByType('resource').filter((r) => /src\\/unbound\\//.test(r.name)).length`);
  control('without ?unbound the Smite key draws nothing (the grass and the clouds go on moving) and none of the mode is fetched', plainChange < 0.1 && fetched === 0 && !(await evaluate(`!!(${U})`)), `${(plainChange * 100).toFixed(1)}% of the picture changed, ${fetched} files of the mode fetched`);

  // ---- 2. With it. Nothing going on costs nothing: no pass of the track's own is drawn.
  await onFoot(`unbound=1&${BASE}`);
  await listen();
  const idle0 = await state();
  await seconds(2);
  const idle1 = await state();
  claim('with nothing going on the track draws no pass of its own, over 240 ticks and their frames', idle1.drawn === idle0.drawn && idle1.motes + idle1.air + idle1.chunks + idle1.going === 0, `${idle1.drawn - idle0.drawn} passes; live ${JSON.stringify({ motes: idle1.motes, air: idle1.air, chunks: idle1.chunks })}`);

  // ---- 3. Every call, in one place, from the ground and from the air.
  await tap('Backquote');
  await step(4);
  const made = await evaluate(`(() => {
    const S = ${S}, c = ${FX}, b = __fernweh.debug.traveller.body(), h = ${PLAIN.heading}, out = {};
    S.audio.log.length = 0;
    const at = (ahead, side) => { const x = b.x + Math.sin(h) * ahead + Math.cos(h) * side, z = b.z - Math.cos(h) * ahead + Math.sin(h) * side; return [x, Math.max(S.terrain.height(x, z), 0), z]; };
    const count = () => ({ ...c.live, log: S.audio.log.length });
    const did = (name, fn) => { const a = count(); fn(); const z = count(); out[name] = { chunks: z.chunks - a.chunks, air: z.air - a.air, motes: z.motes - a.motes, bolts: z.bolts - a.bolts, going: z.going - a.going, sounds: S.audio.log.slice(a.log).map((l) => l.name) }; };
    window.__spots = { debris: at(95, -52), column: at(175, -75), fire: at(105, -16), arc: at(160, -32), vortex: at(118, 52), dark: at(170, 92), wave: at(82, 24), blast: at(240, -10) };
    did('debris', () => S.fx.debris(__spots.debris, { n: 50, speed: 34, size: 1.1, kind: 'rock', up: 0.7 }));
    did('column', () => S.fx.column(__spots.column, { radius: 16, height: 130, life: 30, kind: 'smoke' }));
    did('fire', () => S.fx.fire(__spots.fire, { radius: 9, life: 30, power: 1 }));
    did('arc', () => S.fx.arc([__spots.arc[0] + 30, __spots.arc[1] + 240, __spots.arc[2] - 20], __spots.arc, { power: 1.6, life: 1.2 }));
    did('vortex', () => S.fx.vortex(__spots.vortex, { radius: 16, life: 30, power: 1.2, kind: 'wind' }));
    did('dark', () => S.fx.vortex([__spots.dark[0], __spots.dark[1] + 34, __spots.dark[2]], { radius: 22, life: 30, power: 1.2, kind: 'dark' }));
    did('wave', () => S.fx.wave(__spots.wave, { reach: 60, power: 1.2, kind: 'dust' }));
    return out;
  })()`);
  await step(6);
  await shot('fx-all-0-arc');
  const ok = (m, want) => Object.entries(want).every(([k, v]) => (typeof v === 'number' ? m[k] >= v : v.every((s) => m.sounds.includes(s))));
  claim('debris() throws chunks and their grit', ok(made.debris, { chunks: 50, motes: 100 }), JSON.stringify(made.debris));
  claim('column() stands a body of smoke up', ok(made.column, { air: 1 }), JSON.stringify(made.column));
  claim('fire() burns: a blaze, its smoke, its light and its roar', ok(made.fire, { air: 2, going: 1, sounds: ['fire'] }), JSON.stringify(made.fire));
  claim('arc() strikes: a bolt, sparks, its snap and its thunder', ok(made.arc, { bolts: 1, motes: 20, sounds: ['zap', 'thunder'] }), JSON.stringify(made.arc));
  claim("vortex() turns: a whirlwind ('wind') and a dark star ('dark'), each howling", ok(made.vortex, { air: 1, going: 1, sounds: ['howl'] }) && ok(made.dark, { air: 1, going: 1, sounds: ['howl'] }), `${JSON.stringify(made.vortex)} ${JSON.stringify(made.dark)}`);
  claim('wave() sends a front of dust out along the ground', ok(made.wave, { air: 1, motes: 30, sounds: ['whoosh'] }), JSON.stringify(made.wave));
  await seconds(0.9);
  await shot('fx-all-1-ground');
  await evaluate(`(() => { ${S}.fx.explosion(__spots.blast, 45); return true; })()`);
  await seconds(0.7);
  await shot('fx-all-2-ground-blast');
  await seconds(3);
  await shot('fx-all-3-ground-after');
  // The same, from the air: 900 m back and 260 m up, and then from 2 km.
  await tap('Digit1');
  await step(20);
  const aloft = (back, up) => evaluate(`(() => { const h = ${PLAIN.heading}, a = __spots.arc; __fernweh.teleport({ x: a[0] - Math.sin(h) * ${back}, y: a[1] + ${up}, z: a[2] + Math.cos(h) * ${back}, yaw: h, pitch: -0.14, speed: 24 }); return true; })()`);
  await aloft(900, 260);
  await seconds(0.5);
  await evaluate(`(() => { ${S}.fx.arc([__spots.arc[0] + 30, __spots.arc[1] + 240, __spots.arc[2] - 20], __spots.arc, { power: 1.6, life: 1.2 }); return true; })()`);
  await step(8);
  await shot('fx-all-4-air-900m');
  await aloft(2000, 420);
  await seconds(0.4);
  await evaluate(`(() => { ${S}.fx.explosion(__spots.blast, 150); return true; })()`);
  await seconds(1.2);
  await shot('fx-all-5-air-2km-blast');
  const sky = await state();
  await seconds(7);
  await shot('fx-all-6-air-2km-cloud');
  claim('a blast 300 m across, 2 km off, is all there: a body of fire, a column, a wall of dust', sky.air >= 4 && sky.chunks >= 100, `${sky.air} bodies of air, ${sky.chunks} chunks, ${sky.motes} motes`);
  // Back on foot where it began, and everything put out, for what follows.
  await evaluate(`(() => { ${S}.fx.clear(); return true; })()`);
  await kit.stand();
  await step(10);
  await tap('Digit3');
  await step(60);
  await tap('Backquote');
  const cleared = await state();
  control('cleared, nothing of it is left', cleared.motes + cleared.air + cleared.chunks + cleared.going + cleared.lights + cleared.scars === 0, JSON.stringify({ motes: cleared.motes, air: cleared.air, chunks: cleared.chunks, going: cleared.going, lights: cleared.lights, scars: cleared.scars }));

  // ---- 4. The Smite, by its key. What a blast is made of, and that it is seen.
  const before = await evaluate(GLANCE);
  await shot('fx-smite-0-before');
  await step(1);
  const aim = await eyeNow();
  const told = await smite();
  const me = await kit.me();
  const far = told ? Math.hypot(told.at[0] - me.x, told.at[2] - me.z) : -1;
  const knocked = await watch(aim);
  const early = await state();
  await shot('fx-smite-1-ball');
  await seconds(0.4);
  const mid = await evaluate(GLANCE), midState = await state();
  await shot('fx-smite-2-thrown');
  const changed = differ(before, mid);
  claim('the Smite (key 4) makes a blast of many parts: stone thrown, bodies of fire, smoke and dust, sparks, its lights, a fire left burning, a scar',
    !!told && early.chunks >= 40 && early.air >= 4 && early.motes >= 1000 && early.lights >= 3 && early.going >= 1 && early.scars === 1,
    told ? `${r1(told.radius)} m blast ${r1(far)} m off: ${early.chunks} chunks, ${early.air} bodies of air, ${early.motes} motes, ${early.lights} lights, ${early.going} fire, ${early.scars} scar` : 'no blast was told of');
  claim('and it is seen: the picture changes far more than it does without the flag', changed > 0.12 && changed > plainChange * 6, `${(changed * 100).toFixed(1)}% of the picture changed 0.7 s after, against ${(plainChange * 100).toFixed(1)}% without the flag`);
  claim('the track now draws its own passes', midState.drawn > idle1.drawn + 20, `${midState.drawn - idle1.drawn} passes since it began`);

  // The eye is knocked, at once by the ground and again when the air arrives.
  const late = far / 343;
  claim('the eye is knocked: more than 12 px at the worst in the first third of a second', early.px > 12 && early.kicks >= 1, `${r1(early.px)} px at the worst so far, trauma ${early.trauma.toFixed(2)}`);
  await seconds(1.3);
  await shot('fx-smite-3-smoke');
  const heard = await evaluate(`${S}.audio.log.filter((l) => l.name === 'blast' || l.name === 'collapse').map((l) => ({ name: l.name, distance: l.distance, late: l.late, size: l.how.size ?? null }))`);
  const boom = heard.find((l) => l.name === 'blast');
  claim('its sound is asked for from where it is, as late as sound is over that distance', !!boom && Math.abs(boom.late - boom.distance / 343) < 0.01 && boom.late > 0.05, boom ? `blast ${r1(boom.distance)} m off, heard ${boom.late.toFixed(2)} s after it is seen (size ${r1(boom.size)}); also ${heard.filter((l) => l.name !== 'blast').map((l) => l.name).join(', ') || 'nothing'}` : 'no blast in the log');

  // What is thrown falls and comes to rest on the ground.
  const flying = midState.flying;
  await seconds(2);
  await shot('fx-smite-4-burning');
  await seconds(9);
  const settled = await evaluate(`(() => { const c = ${FX}.chunks, h = ${S}.terrain.height; let rest = 0, off = 0; for (const k of c.chunks) { if (k.rest) { rest++; off = Math.max(off, Math.abs(k.p[1] - Math.max(k.r[0], k.r[1], k.r[2]) * 0 - h(k.p[0], k.p[2])) / Math.max(k.s, 0.3)); } } return { live: c.live, flying: c.flying, rest, off, landed: c.stats.landed }; })()`);
  await shot('fx-smite-5-settled');
  claim('what is thrown falls and lies still on the ground', settled.flying === 0 && settled.rest >= 20 && settled.off < 2.5, `${settled.rest} at rest, ${settled.flying} still flying, the worst ${r1(settled.off)} of its own size off the ground (${settled.landed} struck)`);
  control('0.7 s after the blast they were still in the air', flying >= 20, `${flying} flying then`);

  // When it is all over, only the scar is left, and the scar costs nothing when it is not looked at.
  await seconds(40);
  const after = await state();
  claim('a minute on nothing is left but the scar', after.motes + after.air + after.chunks + after.going + after.lights === 0 && after.scars === 1, JSON.stringify({ motes: after.motes, air: after.air, chunks: after.chunks, going: after.going, scars: after.scars }));
  const looked = await state();
  const sees = await evaluate(`${FX}.scars.stats.share`);
  await seconds(0.5);
  const looked1 = await state();
  // Walked 400 m off and turned away: the scar is behind you.
  const turned = await evaluate(`(() => { const b = __fernweh.debug.traveller.body(), a = __blasts[0].at, d = Math.hypot(b.x - a[0], b.z - a[2]) || 1, ux = (b.x - a[0]) / d, uz = (b.z - a[2]) / d; __fernweh.walk({ x: a[0] + ux * 400, z: a[2] + uz * 400, heading: Math.atan2(ux, -uz) }); return true; })()`);
  await seconds(1.5);
  const away0 = await state();
  await seconds(1);
  const away1 = await state();
  
  claim('with your back to the scar the track draws nothing', turned && away1.drawn === away0.drawn, `${away1.drawn - away0.drawn} passes in 4 frames`);
  control('looked at, the scar is drawn: one pass a frame, over its own patch of the picture', looked1.drawn - looked.drawn === 2 && sees > 0, `${looked1.drawn - looked.drawn} passes in 2 frames, over ${(sees * 100).toFixed(0)}% of the picture from ${r1(far)} m`);

  // ---- 5. Far off it is seen at once and felt and heard late.
  await evaluate(`(() => { ${FX}.clear(); ${FX}.shake.peakPx = 0; return true; })()`);
  const farAt = await evaluate(`(() => { const b = __fernweh.debug.traveller.body(), h = ${PLAIN.heading}, x = b.x + Math.sin(h) * 1200, z = b.z - Math.cos(h) * 1200; window.__far = [x, Math.max(${S}.terrain.height(x, z), 0), z]; ${S}.fx.explosion(__far, 60); ${S}.audio.blast(__far, 1.5); return Math.hypot(x - b.x, z - b.z); })()`);
  await step(2);
  const f0 = await state();
  const due = await evaluate(`${FX}.coming[0] ? ${FX}.coming[0].due - ${S}.time.now : null`);
  await seconds(1);
  const f1 = await state();
  await seconds(3.2);
  const f2 = await state();
  claim('a blast 1.2 km off is felt when its sound arrives, not before', due !== null && Math.abs(due - farAt / 343) < 0.15 && f1.coming === 1 && f2.coming === 0 && f2.kicks > f1.kicks, `${r1(farAt)} m: the knock due ${due?.toFixed(2)} s after (sound takes ${(farAt / 343).toFixed(2)} s); waiting at 1 s: ${f1.coming}, at 4.2 s: ${f2.coming}`);
  claim('and it is felt less than one at your feet', f2.px < early.px * 0.5 && f0.px < 2, `${r1(f2.px)} px at the worst, against ${r1(early.px)} px from the Smite ${r1(far)} m off`);

  // ---- 6. A calm setting: the blast is still drawn, the eye is left alone.
  await onFoot(`unbound=1&calm=1&${BASE}`);
  await listen();
  await step(1);
  const calmAim = await eyeNow();
  const calmTold = await smite();
  const calmKnocked = await watch(calmAim);
  await seconds(0.2);
  const calm = await state();
  await shot('fx-calm');
  claim('under ?calm=1 the blast is still drawn', !!calmTold && calm.chunks >= 40 && calm.air >= 4, `${calm.chunks} chunks, ${calm.air} bodies of air`);
  claim('and on the screen: the eye the renderer was handed for those frames is turned more than 12 px from where it aimed',
    knocked.most > 12 && knocked.most > calmKnocked.most * 4 + 4,
    `${r1(knocked.most)} px at the worst and ${knocked.moved.toFixed(2)} m aside over ${knocked.frames} frames (the rig's own count ${r1(early.px)} px); under ?calm=1 the same Smite and frames: ${r1(calmKnocked.most)} px, ${calmKnocked.moved.toFixed(2)} m`);
  control('and the eye is not knocked, nor the picture flashed or frozen', calm.quiet === true && calm.px === 0 && calm.kicks === 0 && calm.waves === 0, `${calm.px} px, ${calm.kicks} knocks, ${calm.waves} bendings of the picture`);

  // ---- 7. The sounds, written out by the game's own sound and measured.
  const judge = await flatJudge(evaluate);
  control('the judge of flattened tops knows a cut wave from a round one', judge.cut > FLAT_MOST && judge.round <= FLAT_MOST, `a 60 Hz wave held at its top for ${judge.round} samples round, ${judge.cut} cut (over ${FLAT_MOST} is flattened)`);
  const none = await measure(evaluate, '');
  control('with nothing asked for the take is silent, so what is measured is the voice', none.rms === 0 && none.peak < 1e-4, `peak ${none.peak.toFixed(5)}`);
  const takes = {};
  for (const name of Object.keys(TAKES)) takes[name] = await measure(evaluate, name);
  const line = (m) => `peak ${m.peak.toFixed(2)} (bare ${m.barePeak.toFixed(2)}), rms ${m.rms1.toFixed(3)} over its first second, ${m.seconds.toFixed(1)} s, ${m.bands.map((b) => Math.round(b * 100)).join('/')}% under 60 / to 300 / to 2k / over, held ${m.flatRun}`;
  const all = Object.values(takes);
  claim('every voice is heard, stays under full scale and is not flattened at the top', all.every((m) => m.made && m.rms1 > 0.01 && m.peak < 0.99 && m.flatRun <= FLAT_MOST && m.bareFlatRun <= FLAT_MOST), Object.entries(takes).map(([n, m]) => `${n} ${m.peak.toFixed(2)}/${m.rms1.toFixed(3)}/${m.flatRun}`).join('  '));
  const b = takes.blast, z = takes.zap;
  claim('a blast is a blow in the chest with something for a small speaker: most of it under 300 Hz, a quarter or more of it over 60', b.bands[0] + b.bands[1] > 0.85 && b.bands[1] > 0.25 && b.rms1 > 0.2, line(b));
  control('the same measure of a bolt\'s snap finds almost nothing down there', z.bands[0] + z.bands[1] < 0.15, line(z));
  claim('collapse rumbles, thunder rolls, fire roars and a whirlwind howls for seconds', ['collapse', 'thunder', 'fire', 'howl'].every((n) => takes[n].seconds > 3.5 && takes[n].rms1 > 0.05), ['collapse', 'thunder', 'fire', 'howl'].map((n) => `${n}: ${line(takes[n])}`).join('; '));
  claim('a heavy blow lands harder than a light one', takes.hit.rms1 > takes['hit-light'].rms1 * 1.5, `${takes.hit.rms1.toFixed(3)} against ${takes['hit-light'].rms1.toFixed(3)}`);
  const km = takes['blast-great-1km'];
  claim('a blast a kilometre off is heard 2.9 s after one beside you would be', Math.abs((km.onset - b.onset) - (1000 - 60) / 343) < 0.06, `first heard ${km.onset.toFixed(3)} s after it was asked for, against ${b.onset.toFixed(3)} s at 60 m: ${(km.onset - b.onset).toFixed(3)} s later (sound takes ${((1000 - 60) / 343).toFixed(3)} s over the difference); and it is lower: ${Math.round(km.bands[0] * 100)}% under 60 Hz against ${Math.round(b.bands[0] * 100)}%`);
  const twin = await measure(evaluate, 'blast');
  control('the same blast asked for twice at the same distance is heard at the same moment', Math.abs(twin.onset - b.onset) < 0.006, `${twin.onset.toFixed(3)} s and ${b.onset.toFixed(3)} s`);

  const errs = kit.errors();
  claim('no error on any of these pages', errs.length === 0, errs.slice(0, 3).join(' | ') || 'none');
};
