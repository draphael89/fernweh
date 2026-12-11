// Track 7, living: the world that answers back (docs/unbound/living.md).
// Run by `npm run check:unbound -- --only living`. Every row is reached with real keys on a
// stepped page and counted in ticks (120 to the second); a handle sets a scene or reads, and
// every claim has a control that comes out the other way.
//
//   1. A storm called with K is over the caller at once, is drawn, and travels with the wind.
//   2. Its bolt is marked before it lands, lands where it was marked, hurts a player who stayed
//      and misses one who left; it is heard (thunder asked of track 4's voice once, at its place,
//      late by its distance) and leaves its black mark (a scar of track 4's).
//   1b. The cloud veil is not drawn at all with no storm in the picture, and what its march asks
//      with one in it is held to a bar: counted (readings of the noise to a pixel of the picture),
//      not timed, so a busy machine cannot change it. tools/unbound/living/cost.mjs times it.
//   3. Herds near a bolt run, live, and gather again; herds near a fight run. A blast's own blows
//      are not heard a second time as a fight's.
//   4. Left alone, the director starts storms of its own with calm between them, never two that
//      can strike at once.
//   5. Nothing of it touches held ground: no bolt, no fire, and no answer to K.
//   6. A seed makes the same events at the same ticks on two loads, and another seed others.
const BASE = 'seed=42&quality=1&time=11';
const HELD = { x: 197, z: 5701, heading: 0 };          // the journey's carving: 330 m of held ground, on land
const r1 = (v) => Math.round(v * 10) / 10;
const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export default async (kit) => {
  const { evaluate, step, tap, claim, control, S, U, PLAIN } = kit;
  const L = `${U}.tracks.living.check`;
  const from = kit.logs.length;

  // Everything the living world says on the bus, with the tick it was said on; and what the
  // blast service and the player's own health said beside it.
  const LISTEN = `(() => { const b = ${S}.bus, t = ${S}.time, r = (v) => Math.round(v * 100) / 100, st = ${L}.storms; window.__living = []; window.__heavy = 0;
    for (const n of ['living:omen', 'living:landed', 'living:bolt', 'living:storm', 'living:act', 'living:fright']) b.on(n, (e) => { __heavy = Math.max(__heavy, st.heavy().length); __living.push({ tick: t.ticks, name: n, at: e && e.at ? e.at.map(r) : null, id: e ? e.id ?? null : null, phase: e ? e.phase ?? null : null, aimed: e ? e.aimed ?? null : null, storm: e ? e.storm ?? null : null, far: e ? e.far ?? null : null, dry: e ? e.dry ?? null : null }); });
    b.on('blast', (e) => __living.push({ tick: t.ticks, name: 'blast', at: e.at.map(r), kind: e.blast.kind, hits: e.hits.length }));
    b.on('hurt', (e) => __living.push({ tick: t.ticks, name: 'hurt', dealt: e ? e.dealt ?? null : null }));
    return true; })()`;
  const heard = () => evaluate('__living');
  const ticks = () => evaluate(`${S}.time.ticks`);
  const state = () => evaluate(`(() => { const st = ${L}.storms, f = ${S}.player.feet(), w = __fernweh.debug.living.weather; return { heavy: st.heavy().map((c) => ({ id: c.id, x: c.x, z: c.z, r: c.r, far: Math.hypot(c.x - f[0], c.z - f[2]), phase: c.phase, strength: c.strength, speed: c.speed })), over: st.over(f[0], f[2]), gloom: w.gloom, rain: w.rain, phase: ${L}.director.phase, said: ${L}.voice.said.map((s) => s.line), tally: st.tally }; })()`);
  const heal = () => evaluate(`${S}.player.heal(1e6), true`);
  const herd = (id, at) => evaluate(`(() => { const g = __fernweh.debug.living.life.groups.find((o) => o.id === ${id}); if (!g) return null; const m = g.members.filter((c) => c.alive && !c.gone); const x = m.reduce((s, c) => s + c.x, 0) / (m.length || 1), z = m.reduce((s, c) => s + c.z, 0) / (m.length || 1); return { n: m.length, born: g.members.length, flee: m.filter((c) => c.state === 'flee').length, x, z, spread: m.reduce((s, c) => s + Math.hypot(c.x - x, c.z - z), 0) / (m.length || 1), from: m.reduce((s, c) => s + Math.hypot(c.x - ${at[0]}, c.z - ${at[1]}), 0) / (m.length || 1) }; })()`);
  const herds = (sp, x, z) => evaluate(`(() => { const out = []; for (const g of __fernweh.debug.living.life.groups) { const m = g.members.filter((c) => c.alive && !c.gone); if (m.length < 5 || g.sp !== '${sp}') continue; const cx = m.reduce((s, c) => s + c.x, 0) / m.length, cz = m.reduce((s, c) => s + c.z, 0) / m.length; out.push({ id: g.id, n: m.length, x: cx, z: cz, far: Math.hypot(cx - ${x}, cz - ${z}) }); } return out.sort((a, b) => a.far - b.far)[0] ?? null; })()`);
  // The sky half of the picture as it is drawn at this tick, small: [r, g, b, a, ...].
  const sky = () => evaluate(`(async () => { const img = new Image(); img.src = __fernweh.capture(8); await img.decode(); const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 160, 90); return Array.from(g.getImageData(0, 0, 160, 44).data); })()`);
  const differ = (a, b) => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; } return s / n; };
  // On foot at a place as the wizard, with no hunter near (a scene, never the thing judged).
  const wizardAt = async (at) => {
    await kit.stand(at);
    await step(20);
    await kit.clearHunters();
    if ((await kit.me()).form !== 'wizard') { await tap('Digit3'); await step(30); }
    await heal();
    return (await kit.me()).form;
  };
  const open = async (query, at, { wizard = true } = {}) => {
    await kit.open(query);
    await step(30);
    await kit.stand(at);
    await step(40);
    await kit.clearHunters();
    if (wizard) { await tap('Digit3'); await step(30); }
    await evaluate(LISTEN);
  };

  // ------------------------------------------------------------------------------------------
  console.log('  a storm called with K');
  await open(`${BASE}&unbound=1`, PLAIN);
  const STORM = await evaluate(`${L}.storms.STORM`);
  const WARN = Math.round(STORM.bolt.warn * 120);
  const quiet = await state();
  control('before K no storm that can strike stands anywhere, and the sky over the player is its own', quiet.heavy.length === 0 && quiet.over === 0 && quiet.gloom < 0.05 && quiet.phase === 'calm', `${quiet.heavy.length} storms, ${r1(quiet.over)} of one overhead, the director at ${quiet.phase}`);
  await tap('KeyK'); await step(2);
  const called = await state();
  const cell = called.heavy[0];
  claim('K calls a storm down here, now: within two ticks one stands over the caller and the director is at its spectacle', called.heavy.length === 1 && cell.far < cell.r * 0.6 && called.over > 0.5 && called.phase === 'spectacle' && called.said.includes('The sky darkens at your call'), cell ? `its middle ${Math.round(cell.far)} m off, its reach ${Math.round(cell.r)} m, ${r1(called.over)} of it overhead` : 'no storm');
  await step(118);

  // ---- 2. the bolt
  console.log('  its bolt');
  const mark = async () => {
    const t = await ticks();
    await tap('KeyK'); await step(2);
    const me = await kit.me();
    return { t, me, omen: (await heard()).find((e) => e.name === 'living:omen' && e.aimed && e.tick >= t && Math.hypot(e.at[0] - me.x, e.at[2] - me.z) < 1.5) };
  };
  const landing = async (omen) => (await heard()).find((e) => e.name === 'blast' && e.kind === 'lightning' && e.tick > omen.tick && same(e.at, omen.at) < 0.05);
  // What track 4 was asked for at a bolt's place since its mark: thunder (its voice's log keeps the
  // game's own clock, so the ticks are counted from the gathering charge the mark itself sounded),
  // and the scars lying there.
  const left = (at) => evaluate(`(() => { const a = ${S}.audio, at = ${JSON.stringify(at)}, d = a.heardFrom(at).distance, charge = a.log.filter((e) => e.name === 'charge').pop();
    const rolls = a.log.filter((e) => e.name === 'thunder' && charge && e.at >= charge.at && Math.abs(e.distance - d) < 3).map((e) => ({ after: Math.round((e.at - charge.at) * 120), late: e.late, distance: e.distance, due: a.lateBy(e.distance) }));
    const scars = ${U}.tracks.fx.check.scars.all.filter((q) => Math.hypot(q.x - at[0], q.z - at[2]) < 3).length;
    return { d, rolls, scars, dry: ${L}.help.dry(at[0], at[2]) }; })()`);
  await heal();
  const stay = await mark();
  if (claim('K under the storm marks its bolt where the caller stands', !!stay.omen, stay.omen ? `marked at tick ${stay.omen.tick}` : `no mark; the storm said: ${(await state()).said.slice(-1)[0]}`)) {
    await step(60);
    const half = { hit: await landing(stay.omen), hp: (await kit.me()).hp };
    control('half a second into the warning nothing has landed and nothing is hurt', !half.hit && half.hp === stay.me.hp, `health ${Math.round(half.hp)}`);
    const silent = await left(stay.omen.at);
    await step(WARN - 60 + 2);
    const hit = await landing(stay.omen), after = await kit.me(), told = await left(stay.omen.at);
    const waited = hit ? hit.tick - stay.omen.tick : 0;
    claim('it is announced at least half a second before it lands', waited >= 60, `${waited} ticks, ${r1(waited / 120)} s`);
    claim('it lands where it was announced, through S.blast', !!hit && same(hit.at, stay.omen.at) < 0.05, hit ? `${r1(same(hit.at, stay.omen.at))} m from the mark` : 'it did not land');
    claim('it hurts a player who stayed', stay.me.hp - after.hp > 40 && Math.hypot(after.x - stay.omen.at[0], after.z - stay.omen.at[2]) < 3, `health ${Math.round(stay.me.hp)} to ${Math.round(after.hp)}`);
    control('half a second into the warning no thunder had been asked for at the mark, and no scar lay there', silent.rolls.length === 0 && silent.scars === 0, `${silent.rolls.length} thunders, ${silent.scars} scars`);
    const roll = told.rolls[0];
    claim('it is heard: thunder is asked of track 4\'s voice once, at the mark, on the tick it lands, late by its distance', told.rolls.length === 1 && !!hit && Math.abs(roll.after - (hit.tick - stay.omen.tick)) <= 1 && Math.abs(roll.late - roll.due) < 1e-6 && roll.late > 0, roll ? `${told.rolls.length} thunder, ${roll.after} ticks after the mark (the bolt ${hit ? hit.tick - stay.omen.tick : '?'}), ${Math.round(roll.distance)} m from the ear and ${Math.round(roll.late * 1000)} ms late` : `${told.rolls.length} thunders`);
    claim('and it leaves its black mark where it fell', told.dry && told.scars === 1, `${told.scars} scar within 3 m of the mark${told.dry ? '' : ' (the ground there is wet)'}`);
  }
  await heal();
  await step(Math.round(STORM.bolt.answer * 120) + 20);
  await kit.clearHunters();
  await heal();
  const leave = await mark();
  if (claim('and marks another when called again', !!leave.omen, leave.omen ? `marked at tick ${leave.omen.tick}` : 'no mark')) {
    await kit.hold(['KeyW', 'ShiftLeft'], WARN + 4);
    const hit = await landing(leave.omen), after = await kit.me();
    const off = Math.hypot(after.x - leave.omen.at[0], after.z - leave.omen.at[2]);
    const hurt = (await heard()).filter((e) => e.name === 'hurt' && e.tick >= leave.omen.tick && e.tick <= (hit?.tick ?? 0) + 2);
    control('the same bolt on a player who ran during the warning takes nothing', !!hit && off > STORM.bolt.radius && hurt.length === 0 && after.hp >= leave.me.hp, `${r1(off)} m from the mark when it landed (it reaches ${STORM.bolt.radius} m), health ${Math.round(leave.me.hp)} to ${Math.round(after.hp)}`);
  }

  // ---- 3. the herds
  console.log('  the herds');
  const deer = await herds('deer', PLAIN.x, PLAIN.z);
  if (claim('there is a herd of deer on the plain to stand near', !!deer && deer.far < 1500, deer ? `${deer.n} deer ${Math.round(deer.far)} m off` : 'none')) {
    // 90 m from the herd: farther than a deer minds a wizard, nearer than a bolt is heard.
    const d = Math.hypot(deer.x - PLAIN.x, deer.z - PLAIN.z), at = [deer.x - (deer.x - PLAIN.x) / d * 90, deer.z - (deer.z - PLAIN.z) / d * 90];
    await wizardAt({ x: at[0], z: at[1], heading: Math.atan2(deer.x - PLAIN.x, -(deer.z - PLAIN.z)) });
    await step(Math.round(STORM.bolt.answer * 120));
    const before = await herd(deer.id, at);
    await step(WARN + 120);
    const idle = await herd(deer.id, at);
    control('with no bolt, the herd 90 m from the wizard stays where it is for as long', idle.flee === 0 && Math.abs(idle.from - before.from) < 6, `${idle.flee} of ${idle.n} running, ${r1(idle.from)} m off`);
    const m = await mark();
    await step(WARN + 120);
    const ran = await herd(deer.id, at);
    claim('a bolt 90 m from a herd sends it running', !!m.omen && ran.flee >= ran.n * 0.6 && ran.flee > 0, `${ran.flee} of ${ran.n} running`);
    await step(360);
    const gone = await herd(deer.id, at);
    claim('away from where it fell, and none of them dead', gone.from > idle.from + 12 && gone.n === before.n && gone.n > 0, `${r1(idle.from)} m off before, ${r1(gone.from)} m after; ${gone.n} of ${before.n} alive`);
    let calm = gone, waited = 0;
    while (calm.flee > 0 && waited < 60) { await step(600); waited += 5; calm = await herd(deer.id, at); }
    claim('and when the fear has left them they stand together again', calm.flee === 0 && calm.spread < Math.max(before.spread * 2, 16) && calm.n >= before.n, `calm ${waited + 3} s after, ${calm.n} of them ${r1(calm.spread)} m about their middle (${before.n}, ${r1(before.spread)} m before)`);
  }
  await heal();
  const oxen = await herds('aurochs', PLAIN.x, PLAIN.z);
  if (claim('there is a herd of aurochs on the plain to pick a fight with', !!oxen && oxen.far < 1500, oxen ? `${oxen.n} aurochs ${Math.round(oxen.far)} m off` : 'none')) {
    const d = Math.hypot(oxen.x - PLAIN.x, oxen.z - PLAIN.z), at = [oxen.x - (oxen.x - PLAIN.x) / d * 45, oxen.z - (oxen.z - PLAIN.z) / d * 45];
    const body = await wizardAt({ x: at[0], z: at[1], heading: Math.atan2(oxen.x - PLAIN.x, -(oxen.z - PLAIN.z)) });
    await step(300);
    const idle = await herd(oxen.id, at), frights = await evaluate(`${L}.animals.tally.frights`);
    control('with the button not pressed, the herd 45 m ahead of the wizard grazes on', idle.flee === 0, `${idle.flee} of ${idle.n} running after ${300 / 120} s`);
    const t = await ticks();
    await kit.click(); await step(60);
    const swing = await evaluate(`${U}.tracks.combat.check.last`), ran = await herd(oxen.id, at), told = await evaluate(`${L}.animals.tally`);
    const fright = (await heard()).find((e) => e.name === 'living:fright' && e.tick >= t);
    claim('a blow landed in a fight sends the herd that heard it running, and all but the one struck unhurt', body === 'wizard' && swing?.hits >= 1 && !!fright && told.frights > frights && ran.flee >= ran.n * 0.6 && ran.n >= idle.n - 1, `the wizard's bolt struck one of them for ${swing?.dealt}; ${ran.flee} of ${ran.n} running half a second later`);
    // A blast's own blows are not the fight's: the blast has frightened for itself (here that
    // is turned off, so that whatever fright is told could only be the herds' own hearing).
    await step(240);
    const where = await herd(oxen.id, at), f1 = await evaluate(`${L}.animals.tally.frights`), t1 = await ticks();
    const struck = await evaluate(`${S}.blast({ at: [${where.x}, ${S}.terrain.height(${where.x}, ${where.z}), ${where.z}], radius: ${Math.ceil(where.spread * 2 + 20)}, damage: 0.01, kind: 'check', startle: false, scorch: false, fell: false, fire: false, shock: false, fx: false, sound: false, heavy: false }).hits.length`);
    await step(6);
    const told1 = (await heard()).filter((e) => e.name === 'living:fright' && e.tick >= t1), f2 = await evaluate(`${L}.animals.tally.frights`);
    claim('a blast\'s own blows are not heard as a fight\'s: it has frightened for itself', struck >= 1 && told1.length === 0 && f2 === f1, `${struck} of the herd struck by a blast with its own fright turned off; ${f2 - f1} frights told after it (the fight's blow above is the control)`);
  }

  // ---- 1. drawn, and travelling
  console.log('  as it is drawn');
  const now = (await state()).heavy[0];
  if (claim('the storm that was called still stands', !!now, now ? `${Math.round(now.far)} m off, ${now.phase}` : 'gone')) {
    // On the wing twice its reach to one side of it, out from under its gloom, looking at its middle.
    const wind = await evaluate(`${L}.help.BREEZE`);
    const eye = { x: now.x - wind[1] * now.r * 2, z: now.z + wind[0] * now.r * 2 };
    await tap('Digit1'); await step(10);
    await kit.wing({ ...eye, heading: Math.atan2(now.x - eye.x, -(now.z - eye.z)) }, 400, 30);
    await step(30);
    const a = await sky(), b = await sky();
    await evaluate(`${L}.skymass.off = true`);
    const bare = await sky();
    await evaluate(`${L}.skymass.off = false`);
    const again = await sky();
    const floor = Math.max(differ(a, b), differ(a, again)), seen = differ(a, bare);
    control('the same tick drawn twice with the storm in it is the same picture', floor < 2, `the sky differs by ${r1(floor)} of 255`);
    claim('the storm is drawn: the same tick without its cloud is another picture', seen > 8 && seen > floor * 6, `the sky differs by ${r1(seen)} of 255`);
    await kit.shot('living-storm');

    // ---- 1b. what the veil costs, counted
    // One frame drawn with the march counting and not drawing (skymass.counting), from an eye put somewhere.
    const y0 = await evaluate(`Math.max(__fernweh.debug.land.heightAt(${eye.x}, ${eye.z}), 0)`);
    const asked = (pose) => evaluate(`(() => { __fernweh.teleport(${JSON.stringify(pose)}); __fernweh.step(4); const sm = ${L}.skymass, p = sm.renderer.post; __fernweh.frame(); const shown = sm.drawn; sm.counting = true; __fernweh.frame(); const a = sm.asked; sm.counting = false; __fernweh.frame(); return { ...a, shown, px: p.viewW * p.viewH }; })()`);
    const toward = Math.atan2(now.x - eye.x, -(now.z - eye.z));
    const facing = { x: eye.x, y: y0 + 400, z: eye.z, yaw: toward, pitch: 0, speed: 30 };
    const seenA = await asked(facing), seenB = await asked(facing);
    // Straight down from there is ground and nothing else: every storm's drums stand off to the side.
    const down = await asked({ ...facing, pitch: -1.45 });
    const under = await evaluate(`(() => { const c = ${L}.storms.heavy()[0]; return c ? { x: c.x + ${wind[0]} * c.r * 0.4, z: c.z + ${wind[1]} * c.r * 0.4, cx: c.x, cz: c.z } : null; })()`);
    const yU = await evaluate(`Math.max(__fernweh.debug.land.heightAt(${under.x}, ${under.z}), 0)`);
    const up = await asked({ x: under.x, y: yU + 45, z: under.z, yaw: Math.atan2(under.cx - under.x, -(under.cz - under.z)), pitch: 0.3, speed: 20 });
    const per = (a) => a.noise / a.px;
    // The bars: about half again over what it asked here when they were set (2026-12-11: 5.6 and
    // 11.6; the track's page has the rest). At half size and before its march was thinned it
    // asked 14 and 23, and at full size before that four times as many rays again.
    const BAR = { aside: 8, under: 17 };
    control('with the storm in the picture its veil is drawn, and counted twice in one place it asks the same', seenA.shown >= 1 && seenA.rays > 1000 && seenA.noise > 0 && Math.abs(seenA.noise - seenB.noise) < seenA.noise * 0.2, `${seenA.shown} masses, ${Math.round(seenA.rays / 1000)}k rays, ${r1(seenA.noise / 1e6)}M and ${r1(seenB.noise / 1e6)}M readings of the noise`);
    claim('with no storm in the picture the veil is not drawn at all: no mass, no ray', down.shown === 0 && down.rays === 0 && down.noise === 0, `${down.shown} masses, ${down.rays} rays, ${down.noise} readings`);
    claim(`a storm seen whole from two reaches off asks no more than ${BAR.aside} readings of the noise to a pixel of the picture`, per(seenA) > 0 && per(seenA) <= BAR.aside, `${r1(per(seenA))} to a pixel (${r1(seenA.noise / 1e6)}M in ${Math.round(seenA.rays / 1000)}k rays, a picture of ${Math.round(seenA.px / 1000)}k pixels)`);
    claim(`and from under it, looking up into it, no more than ${BAR.under}`, up.shown >= 1 && per(up) > 0 && per(up) <= BAR.under, `${r1(per(up))} to a pixel (${r1(up.noise / 1e6)}M in ${Math.round(up.rays / 1000)}k rays)`);
    await kit.wing({ ...eye, heading: toward }, 400, 30);
    await step(4);
    const p0 = (await state()).heavy[0], p0b = (await state()).heavy[0];
    await step(1200);
    const p1 = (await state()).heavy[0];
    const went = p1 ? [p1.x - p0.x, p1.z - p0.z] : [0, 0], far = Math.hypot(went[0], went[1]);
    control('read twice in one tick it has not moved', Math.hypot(p0b.x - p0.x, p0b.z - p0.z) === 0, '0 m');
    claim('it travels with the wind', !!p1 && p1.id === p0.id && Math.abs(far - p0.speed * 10) < 2 && (went[0] * wind[0] + went[1] * wind[1]) / far > 0.999, `${Math.round(far)} m in 10 s, at ${r1(p0.speed)} m/s down the wind`);
  }
  const first = await heard();

  // ------------------------------------------------------------------------------------------
  console.log('  left alone, on held ground');
  await open(`${BASE}&unbound=1`, HELD);
  const PACE = await evaluate(`import('/src/unbound/living/director.js').then((m) => m.PACE)`);
  const here = await evaluate(`(() => { const f = ${S}.player.feet(); return ${S}.terrain.held(f[0], f[2], 0).map((g) => g.kind + ' ' + g.id); })()`);
  claim('the player stands on held ground', here.length > 0, here.join(', ') || 'not held');
  const LONG = 54000;
  for (let i = 0; i < LONG; i += 1200) await step(1200);
  const log = await heard();
  const acts = log.filter((e) => e.name === 'living:act'), omens = acts.filter((e) => e.phase === 'omen'), calms = acts.filter((e) => e.phase === 'calm');
  const bolts = log.filter((e) => e.name === 'living:omen'), landed = log.filter((e) => e.name === 'living:landed');
  claim('left alone the director starts events of its own', omens.length >= 2, `${omens.length} storms begun in ${LONG / 120} s, at ${omens.map((e) => Math.round(e.tick / 120)).join(' and ')} s`);
  claim('the first of them not before its first calm is over', omens.length > 0 && omens[0].tick / 120 >= PACE.first[0], `${Math.round((omens[0]?.tick ?? 0) / 120)} s (no sooner than ${PACE.first[0]} s)`);
  // Each calm, from its beginning to the next omen.
  const rests = calms.map((c) => ({ from: c.tick, to: omens.find((o) => o.tick > c.tick)?.tick })).filter((q) => q.to);
  const inCalm = landed.filter((e) => rests.some((q) => e.tick > q.from && e.tick < q.to));
  claim('and leaves quiet between them: a calm, and no bolt landing in it', rests.length >= 1 && rests.every((q) => (q.to - q.from) / 120 >= PACE.calm[0] - 0.1) && inCalm.length === 0, `${rests.map((q) => Math.round((q.to - q.from) / 120)).join(', ')} s of calm (no less than ${PACE.calm[0]} s); ${inCalm.length} bolts in it, ${landed.length} outside it`);
  const order = bolts.map((e) => e.storm).filter((id, i, all) => i === 0 || all[i - 1] !== id);
  claim('never two storms that can strike at once', await evaluate('__heavy') === 1 && new Set(order).size === order.length, `at most ${await evaluate('__heavy')} at any event; bolts from storms ${order.join(', then ')}`);
  // Track 4 keeps 64 scars for the whole world: only a bolt near the player may spend one.
  const fell = log.filter((e) => e.name === 'living:bolt' && e.dry), off = fell.filter((e) => e.far > STORM.bolt.near);
  const marks = await evaluate(`(${U}.tracks.fx.check.scars.all ?? []).map((s) => [s.x, s.z])`);
  const marked = (e) => marks.some((m) => Math.hypot(m[0] - e.at[0], m[1] - e.at[2]) < 4);
  claim(`no bolt that fell more than ${STORM.bolt.near} m from the player left a scar`, off.length >= 3 && !off.some(marked) && marks.length <= fell.length - off.length, `${off.length} dry bolts beyond ${STORM.bolt.near} m, ${off.filter(marked).length} of them marked; ${fell.length - off.length} fell nearer, and the world has ${marks.length} scars (the called bolt's mark, above, is the control)`);
  const reach = STORM.bolt.radius + STORM.bolt.clear;
  const near = await evaluate(`(() => { const t = ${S}.terrain, o = ${JSON.stringify(bolts.map((e) => e.at))}; let within = 0, least = 1e9; for (const a of o) { if (t.held(a[0], a[2], ${reach} - 1).length) within++; let lo = 0, hi = 3000; if (t.held(a[0], a[2], hi).length) { while (hi - lo > 1) { const m = (lo + hi) / 2; if (t.held(a[0], a[2], m).length) hi = m; else lo = m; } least = Math.min(least, hi); } } return { within, least }; })()`);
  const tally = (await state()).tally, hurts = log.filter((e) => e.name === 'hurt');
  claim('no bolt of theirs comes to ground on a held place or within its reach of one', bolts.length >= 10 && near.within === 0 && tally.spared > 0, `${bolts.length} bolts, the nearest ${Math.round(near.least)} m from held ground (kept ${reach} m off); the sky turned from held ground ${tally.spared} times`);
  claim('and a player who stood on held ground through them was never hurt', hurts.length === 0 && (await kit.me()).hp === 100, `${hurts.length} wounds`);
  const burnt = await evaluate(`(() => { const f = __fernweh.debug.living.fire, t = ${S}.terrain; let all = 0, held = 0; for (const [i, j] of f.scarCoords.values()) { all++; if (t.held((i + 0.5) * 8, (j + 0.5) * 8, 0).length) held++; } return { all, held, lit: ${L}.storms.tally.lit }; })()`);
  claim('nor does their fire burn onto it', burnt.held === 0, `${burnt.held} of ${burnt.all} burnt cells of the world are on held ground`);
  control('the same fire did burn open ground', burnt.all > 0 && burnt.lit > 0, `${burnt.lit} bolts set fires, ${burnt.all} cells burnt`);
  // What the wildfire is told of the ground about the carving, with the track's word on it and without.
  const fuel = await evaluate(`(() => { const f = __fernweh.debug.living.fire, word = f.held, at = []; for (let i = 0; i < 24; i++) { const a = i * 0.2618, d = 60 + (i % 4) * 60; at.push([${HELD.x} + Math.cos(a) * d, ${HELD.z} + Math.sin(a) * d]); } const count = () => at.filter((p) => f.fuel(p[0], p[1]) > 0).length; const told = count(); f.held = null; const bare = count(); f.held = word; return { told, bare, n: at.length }; })()`);
  claim('the wildfire finds nothing to burn on held ground', fuel.told === 0, `${fuel.told} of ${fuel.n} places within 240 m of the carving would burn`);
  control('without the living world\'s word on it the same ground would burn', fuel.bare > fuel.n / 2, `${fuel.bare} of ${fuel.n} would`);
  // K on held ground: a storm comes, and will not answer.
  if ((await state()).heavy.length === 0 || (await state()).over < 0.3) { await tap('KeyK'); await step(120); }
  await heal();
  const t0 = await ticks(), spared = (await state()).tally.spared;
  await tap('KeyK'); await step(WARN + 10);
  const refused = await state(), aimed = (await heard()).filter((e) => e.name === 'living:omen' && e.aimed && e.tick >= t0);
  claim('K under a storm on held ground marks nothing: the sky will not strike this ground', refused.over > 0.3 && aimed.length === 0 && refused.said.includes('The sky will not strike this ground') && refused.tally.spared === spared + 1 && (await kit.me()).hp === 100, `${aimed.length} marks; it said "${refused.said.slice(-1)[0]}"`);
  control('the same key on open ground did mark the caller, and the bolt fell', first.some((e) => e.name === 'living:omen' && e.aimed) && first.some((e) => e.name === 'hurt' && e.dealt > 40), `${first.filter((e) => e.name === 'living:omen' && e.aimed).length} marks on the plain`);

  // ------------------------------------------------------------------------------------------
  console.log('  a world held still, and a world run twice');
  await open(`${BASE}&unbound=1`, HELD);
  await evaluate(`${L}.hazards.rules.still = true`);
  const until = (omens[0]?.tick ?? 6000) + 2400;
  for (let i = 0; i < until; i += 1200) await step(1200);
  const still = (await heard()).filter((e) => e.name === 'living:act' || e.name === 'living:omen');
  control(`a page whose living world is held still (hazards.rules.still) starts nothing in the same ${Math.round(until / 120)} s`, still.length === 0, `${still.length} events`);

  const run = async (seed) => {
    await open(`seed=${seed}&quality=1&time=11&unbound=1`, PLAIN, { wizard: false });
    await tap('KeyK');
    for (let i = 0; i < 6000; i += 1200) await step(1200);
    return (await heard()).filter((e) => e.name.startsWith('living:')).map((e) => [e.tick, e.name, e.at, e.phase, e.aimed]);
  };
  const one = await run(42), two = await run(42), other = await run(43);
  const where = one.findIndex((e, i) => JSON.stringify(e) !== JSON.stringify(two[i]));
  claim('with the seed fixed, two loads make the same events at the same ticks', one.length > 20 && one.length === two.length && where < 0, where < 0 ? `${one.length} events, ${one.filter((e) => e[1] === 'living:bolt').length} bolts among them, alike to the tick and the hundredth of a metre` : `they part at event ${where}: ${JSON.stringify(one[where])} and ${JSON.stringify(two[where])}`);
  control('another seed makes other events', JSON.stringify(one) !== JSON.stringify(other), `${other.length} events on seed 43`);

  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
};
