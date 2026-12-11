// Track 1, spells: the cataclysms, judged in the running game with the keys themselves.
//   node tools/unbound-check.mjs --only spells --out <dir>
//
// Every cataclysm the mode holds (tracks.spells.check.SPELLS) is put through the same claims,
// each beside a control where there is one:
//   - the spell bar is on the screen and says what is held, on which key, and what is being cast;
//   - cast with its key, from a body of its own (the bird on the wing, the horse, the wizard):
//     a warning first, with nothing cut and nothing hurt until it says so;
//   - then the land is torn, in ONE slot of the world's list, and what the GPU made of it is the
//     shape that was weighed (the planner's own copy of the shape, at 60 places);
//   - no tick of it changed the land twice, and none before the land had the last change;
//   - what stood in its middle is dead. Control: what stood beyond its reach lost nothing;
//   - held ground at the edge of its footprint: refused, the reason on the screen, the land and
//     the list as they were, and nothing spent. Control: the same cast on open ground cut;
//   - on low ground the cut is shallowed and no part of it, asked on a dense grid, is under the
//     line the sea is kept from;
//   - a growing cut holds its footprint until it finishes. Smite may still land elsewhere,
//     and a dragon in the Maw does not stop it pulling other beasts;
//   - U while it is still happening takes it back and the rest of it cuts nothing;
//   - the page loaded again: a finished cast is as it was left, and one broken off half way is
//     there finished, the shape its own numbers say.
// The page's handles set the scene (a body put somewhere, a wolf put somewhere) and read what
// happened; the casting is done with the key.
// What it asks of a spell's numbers: key, name, kind, near, warn (s from the key to the first
// hurt), blow (s from the key to its great blow), radius, reach, digs, whole.
const QUERY = 'seed=42&quality=1&time=11&unbound=1&edits=keep';
const r1 = (v) => Math.round(v * 10) / 10;
const SETTLED = `import('/src/world/edits.js').then((m) => { const land = __fernweh.debug.land; return m.edits.queue.length === 0 && !land.fine.pending && !land.wide.pending; })`;
const EDITS = `import('/src/world/edits.js').then((m) => JSON.parse(JSON.stringify(m.edits.list)))`;
// Open dry ground far from anything held and from each other, found by asking the land (seed 42).
const PLACES = [{ x: -1500, z: 6750 }, { x: -2750, z: 7000 }, { x: -2000, z: 5750 }, { x: -1500, z: 4750 }, { x: -500, z: 7250 }];
const SPARE = { x: -250, z: 4500 }, BROKEN = { x: -4000, z: 2250 };
const LOW = { x: -4100, z: 2600 };                  // low ground behind a shore: a deep cut here would reach the sea
const HELD = 'carving';                             // a held place on dry land, round

export default async (kit) => {
  const { evaluate, step, tap, claim, control, U, S } = kit;
  const C = `${U}.tracks.spells.check`;
  const from = kit.logs.length;
  const fresh = async () => {
    await kit.open(QUERY);
    await step(30);
    await kit.clearHunters();
  };
  await fresh();
  // A world of its own: whatever an earlier check left in the kept list is taken back first.
  await evaluate(`import('/src/world/edits.js').then((m) => { while (m.edits.undo()); return true; })`);
  const SPELLS = await evaluate(`${C}.SPELLS`);
  const ids = Object.keys(SPELLS);
  const query = (pts) => evaluate(`${S}.terrain.query(${JSON.stringify(pts)})`);
  const ground = async (x, z) => (await query([[x, z]]))[0];
  const act = () => evaluate(`${C}.act`);
  const lastAct = () => evaluate(`${C}.lastAct`);
  const growingAt = (at) => evaluate(`import('/src/world/edits.js').then((m) => m.edits.guarded([${at[0]}, ${at[2]}, ${at[0]}, ${at[2]}]).some((g) => g.kind === 'growing'))`);
  const said = () => kit.said();
  const settle = async () => { for (let i = 0; i < 400 && !(await evaluate(SETTLED)); i++) await step(1); };
  // Stepped until the cataclysm is over and the land has all of it.
  const finish = async (most = 4800) => {
    for (let i = 0; i < most && (await act()); i += 20) await step(20);
    await settle();
  };
  // The bird put on the wing `back` metres short of a place and `up` above it, looking at it.
  const wingAt = async (at, back = 620, up = 230, dir = 3.4) => {
    const y = await ground(at.x, at.z);
    const put = () => evaluate(`(() => { const f = [Math.sin(${dir}), -Math.cos(${dir})]; __fernweh.teleport({ x: ${at.x} - f[0] * ${back}, y: ${y} + ${up}, z: ${at.z} - f[1] * ${back}, yaw: ${dir}, pitch: -Math.atan2(${up}, ${back}), speed: 16 }); return true; })()`);
    await put(); await step(12); await put(); await step(2);
    return put;
  };
  // The bird put low over the ground `back` metres from a place, `up` above the ground it is
  // over (not the ground of the place, which may be a pit by now), looking at the place.
  const lowAt = async (at, y, back = 520, up = 60, dir = 5.0) => {
    const from = { x: at.x - Math.sin(dir) * back, z: at.z + Math.cos(dir) * back };
    const high = Math.max(await ground(from.x, from.z), 0) + up;
    const put = () => evaluate(`(__fernweh.teleport({ x: ${from.x}, y: ${high}, z: ${from.z}, yaw: ${dir}, pitch: ${Math.atan2(y - high, back)}, speed: 16 }), true)`);
    await put(); await step(12); await put(); await step(2);
    return put;
  };
  // Where to stand to cast at a place from the ground: `far` metres from it, on the side from
  // which the most of the way there can be seen (the higher ground, nothing standing between).
  const vantage = async (place, far) => {
    const N = 16, M = 12, pts = [[place.x, place.z]];
    for (let i = 0; i < N; i++) for (let j = 1; j <= M; j++) { const a = i * Math.PI * 2 / N, d = far * j / M; pts.push([place.x + Math.sin(a) * d, place.z - Math.cos(a) * d]); }
    const h = await query(pts), y0 = h[0];
    let best = null;
    for (let i = 0; i < N; i++) {
      const row = h.slice(1 + i * M, 1 + (i + 1) * M), eye = row[M - 1] + 3;
      if (row[M - 1] < 4) continue;
      // How far the ground between stands over the straight line from the eye to the place.
      let over = -Infinity;
      for (let j = 0; j < M - 1; j++) over = Math.max(over, row[j] - (y0 + (eye - y0) * (j + 1) / M));
      const score = (eye - y0) - 4 * Math.max(over, 0);
      if (!best || score > best.score) best = { score, a: i * Math.PI * 2 / N, x: pts[1 + i * M + M - 1][0], z: pts[1 + i * M + M - 1][1] };
    }
    // Forward is (sin h, -cos h): standing at place + (sin a, -cos a) * far, the place is behind a.
    return { x: best.x, z: best.z, heading: best.a + Math.PI };
  };
  const picture = async (name, put) => { if (put) await put(); for (let i = 0; i < 6; i++) await step(1); await kit.shot(name); };
  // The planner's own copy of a shape, laid over heights taken before it was cut.
  const twin = (edit, pts, before) => evaluate(`import('/src/world/edits.js').then((m) => { const e = ${JSON.stringify(edit)}; return ${JSON.stringify(pts)}.map((p, i) => ${JSON.stringify(before)}[i] + m.shiftOf(e, p[0], p[1], 4)[0]); })`);
  const spread = (mid, reach, n = 60) => Array.from({ length: n }, (_, i) => { const a = i * 2.39996, q = Math.sqrt((i + 0.5) / n) * reach; return [mid[0] + Math.cos(a) * q, mid[1] + Math.sin(a) * q]; });
  const bar = () => evaluate(`[...document.querySelectorAll('.ub-spells-slot')].map((el) => ({ spell: el.dataset.spell, state: el.dataset.state, key: el.querySelector('kbd').textContent, name: el.querySelector('span').textContent, shown: el.getBoundingClientRect().width > 20 && getComputedStyle(el).visibility !== 'hidden' }))`);

  // ---- the spell bar
  console.log('  The spell bar');
  let slots = await bar();
  claim('the spell bar is on the screen: a slot to each spell, its key and its name', slots.length === ids.length + 1 && slots.every((s) => s.shown && s.key && s.name) && ids.every((id) => slots.some((s) => s.spell === id && s.key === SPELLS[id].key.replace('Digit', ''))), slots.map((s) => `${s.key} ${s.name}`).join(', '));
  claim('every spell is ready before anything is cast', slots.every((s) => s.state === 'ready'), slots.map((s) => s.state).join(', '));

  // ---- each cataclysm, cast on open ground
  const BODIES = ['bird', 'horse', 'wizard'];
  const kept = {};
  for (const [n, id] of ids.entries()) {
    const N = SPELLS[id], body = BODIES[n % BODIES.length];
    console.log(`  ${N.name}, on ${N.key.replace('Digit', '')}, from the ${body}`);
    // A place of its own for each, so that no cut lies under another.
    const place = PLACES[n];
    let put = null;
    if (body === 'bird') put = await wingAt(place);
    else {
      await kit.stand(await vantage(place, N.near + 30)); await step(20);
      await tap(body === 'horse' ? 'Digit2' : 'Digit3'); await step(60);
    }
    const me0 = await kit.me();
    const list0 = await evaluate(EDITS);
    await picture(`${id}-0-before`, put);
    await tap(N.key); await step(3);
    let a = await act();
    if (!claim(`${N.key.replace('Digit', '')} from the ${body}${body === 'bird' ? ` ${Math.round(me0.clear)} m up` : ''} begins it`, !!a && a.spell === id && [body, body === 'wizard' ? 'human' : body].includes(me0.form), a ? `at ${Math.round(a.at[0])}, ${Math.round(a.at[2])}, ${Math.round(Math.hypot(a.at[0] - me0.x, a.at[2] - me0.z))} m from its caster` : `nothing begun: "${await said()}"`)) continue;
    const mid = [a.at[0], a.at[2]];
    // Scene: a wolf in its middle and one beyond its reach, and the ground as it is now.
    const pts = spread(mid, N.reach), before = await query(pts);
    const inside = await kit.at('wolf', mid[0] + 3, mid[1]), outside = await kit.at('wolf', mid[0] + N.radius * 1.2, mid[1]);
    await step(Math.round(N.warn * 120) - 16);
    a = await act();
    const marks = await evaluate(`(${C}.scene?.marks ?? []).filter((m) => m.kind === 1).length`);
    slots = await bar();
    claim('a warning first: until it says so nothing is cut and nothing is hurt', N.warn >= 0.4 && a && !a.cut && (await evaluate(EDITS)).length === list0.length && (await kit.animal(inside)).health > 0.99 && marks >= 1, `${N.warn} s of warning, ${marks} warning on the ground, the wolf in its middle whole`);
    claim('and the bar says which is being cast', slots.find((s) => s.spell === id)?.state === 'casting', slots.map((s) => `${s.name} ${s.state}`).join(', '));
    await picture(`${id}-1-warning`, put);
    // Pictures as it happens, from where it was cast.
    // (`blow`: when its great blow falls, in seconds from the key; the first hurt is at `warn`.)
    const first = Math.round(N.warn * 120), blow = Math.round(N.blow * 120);
    let at = Math.round(a.t * 120);
    const whens = [['2-blow', blow + 5], ['3-after-1s', blow + 130], ['4-after-4s', blow + 480]];
    if (blow - first > 100) whens.unshift(['1b-first', first + 5], ['1c-coming', Math.round((first + blow) / 2)]);
    for (const [name, when] of whens) {
      while (at < when - 6) { const k = Math.min(20, when - 6 - at); await step(k); at += k; }
      await picture(`${id}-${name}`, put); at += 6;
    }
    await finish();
    const told = await lastAct(), list1 = await evaluate(EDITS), mine = list1[list1.length - 1];
    claim('then the land is torn, in one slot of the world\'s list', told?.cut && list1.length === list0.length + 1 && mine?.kind === N.kind, `${list0.length} edits before, ${list1.length} after: ${mine?.kind}; ${told?.changes} changes to it`);
    const after = await query(pts), weighed = await twin(mine, pts, before);
    const moved = after.map((h, i) => h - before[i]), off = after.map((h, i) => Math.abs(h - weighed[i]));
    claim('and what the GPU made is the shape that was weighed', Math.max(...off) < 0.5 && Math.max(...moved.map(Math.abs)) > 8, `${pts.length} places within ${Math.round(N.reach)} m: the most ${r1(Math.min(...moved))} m down and ${r1(Math.max(...moved))} m up, the worst ${Math.round(Math.max(...off) * 1000) / 1000} m from the planner's copy`);
    const gaps = told.changedAt.slice(1).map((t, i) => t - told.changedAt[i]);
    claim('no tick changed the land twice', told.changes === told.changedAt.length && gaps.every((g) => g >= 1), `${told.changes} changes${gaps.length ? `, the nearest two ${Math.min(...gaps)} ticks apart` : ''}`);
    const w = await kit.animal(inside), o = await kit.animal(outside);
    claim('what stood in its middle is dead', !!w && !w.alive && told.killed >= 1, `${told.killed} killed, ${told.felled} trees felled`);
    control(`a wolf ${Math.round(N.radius * 1.2)} m from its middle lost nothing`, !o || o.health > 0.99, o ? `its health ${o.health.toFixed(2)}` : 'it has gone from the world');
    await kit.gone(inside); await kit.gone(outside);
    slots = await bar();
    claim('and the bar says it must gather again', slots.find((s) => s.spell === id)?.state === 'cooling', slots.map((s) => `${s.name} ${s.state}`).join(', '));
    await picture(`${id}-5-after`, body === 'bird' ? put : null);
    await picture(`${id}-6-from-above`, await wingAt({ x: mid[0], z: mid[1] }, 330, 420, 2.2));
    await picture(`${id}-7-from-low`, await lowAt({ x: mid[0], z: mid[1] }, told.at[1], N.radius * 0.9 + 160, 55, 5.0));
    kept[id] = { mid, pts, after };
    await evaluate(`${S}.player.heal(1e6), true`);
  }

  // ---- held ground
  console.log('  Held ground');
  const guard = await evaluate(`import('/src/world/edits.js').then((m) => { const g = m.edits.guarded([-9000, -9000, 9000, 9000]).find((g) => g.id === '${HELD}'); return g && { x: g.a[0], z: g.a[1], r: g.r, say: g.say }; })`);
  for (const id of ids) {
    const N = SPELLS[id];
    await evaluate(`${C}.rest()`);
    // Its middle well off the held place, its edge over it.
    const off = guard.r + N.reach * 0.85, place = { x: guard.x - off * 0.26, z: guard.z + off * 0.97 };
    await wingAt(place);
    const list0 = await evaluate(EDITS), acts0 = await evaluate(`${C}.acts`);
    const ring = spread([place.x, place.z], N.reach, 24), h0 = await query(ring);
    await tap(N.key); await step(3);
    const told = await lastAct(), shown = await said(), a = await act();
    const far = told?.at ? Math.hypot(told.at[0] - guard.x, told.at[2] - guard.z) : 0;
    await step(120);
    const h1 = await query(ring), list1 = await evaluate(EDITS);
    claim(`${N.name} with a held place under its edge is refused, and the reason is on the screen`, !a && told?.refused && told.why === guard.say && shown === guard.say && far > guard.r + 20, `its middle ${Math.round(far)} m from the ${HELD}, which is held for ${Math.round(guard.r)} m: "${shown}"`);
    claim('the land and the list are as they were, and nothing was spent', list1.length === list0.length && h1.every((h, i) => Math.abs(h - h0[i]) < 0.05) && (await evaluate(`${C}.acts`)) === acts0 && (await evaluate(`${C}.cool.${id}`)) === 0, `${list1.length} edits, ${ring.length} heights unchanged`);
  }

  // ---- low ground: the sea is kept out
  console.log('  Low ground');
  for (const id of ids) {
    const N = SPELLS[id];
    if (!N.digs) continue;
    await evaluate(`${C}.rest()`);
    await wingAt(LOW, 620, 260, 1.0);
    const list0 = await evaluate(EDITS), h0 = await ground(LOW.x, LOW.z);
    await tap(N.key); await step(3);
    const a = await act();
    if (!a) { claim(`${N.name} on ground ${r1(h0)} m above the sea is cast, or refused for the sea`, /sea|reef/i.test(await said()), `"${await said()}"`); continue; }
    await finish();
    const told = await lastAct(), list1 = await evaluate(EDITS);
    // A dense grid over all it may have changed.
    const grid = [];
    for (let i = -24; i <= 24; i++) for (let j = -24; j <= 24; j++) grid.push([a.at[0] + i * N.reach / 24, a.at[2] + j * N.reach / 24]);
    const hs = await query(grid), was = hs.filter((h) => h < 1.45).length;
    const dry = await evaluate(`import('/src/world/cleave.js').then((m) => m.CRATER.dry)`);
    claim(`${N.name} on ground ${r1(h0)} m above the sea is shallowed, and no part of it is under the line the sea is kept from`, told?.cut ? told.share < 1 && Math.min(...hs) >= dry - 0.1 : list1.length === list0.length, told?.cut ? `it kept ${Math.round(told.share * 100)}% of its depth; the lowest of ${grid.length} places ${r1(Math.min(...hs))} m (the line is ${dry} m), ${was} under it` : `not cut: "${told?.why}"`);
    await kit.shot(`${id}-low-ground`);
    if (told?.cut) { await tap('KeyU'); await step(6); await settle(); }
  }

  // ---- U while it is still happening
  console.log('  U, while it is happening');
  {
    const id = ids[0], N = SPELLS[id], place = SPARE;
    await evaluate(`${C}.rest()`);
    const put = await wingAt(place);
    const list0 = await evaluate(EDITS);
    await tap(N.key); await step(3);
    const a = await act(), ring = a ? spread([a.at[0], a.at[2]], N.reach, 24) : [], h0 = await query(ring);
    for (let i = 0; i < 1200 && !(await act())?.cut; i += 4) await step(4);
    const cutNow = (await act())?.cut, listMid = await evaluate(EDITS);
    await settle();
    await tap('KeyU'); await step(6);
    const listU = await evaluate(EDITS), still = !!(await act());
    await finish();
    const told = await lastAct(), list1 = await evaluate(EDITS), h1 = await query(ring);
    claim(`U while ${N.name} is still happening takes its cut back, and the rest of it cuts nothing`, cutNow && listMid.length === list0.length + 1 && listU.length === list0.length && still && list1.length === list0.length && h1.every((h, i) => Math.abs(h - h0[i]) < 0.05), `${list0.length} edits, ${listMid.length} with the cut, ${listU.length} after U, ${list1.length} when it was over (${told?.changes} changes made); ${ring.length} heights as before`);
    await picture(`${id}-undone`, put);
  }

  // ---- the page loaded again
  console.log('  The page loaded again');
  const listKept = await evaluate(EDITS);
  await fresh();
  const listAgain = await evaluate(EDITS);
  let same = listAgain.length === listKept.length && listAgain.length >= Object.keys(kept).length, worst = 0;
  for (const id of Object.keys(kept)) {
    const now = await query(kept[id].pts);
    worst = Math.max(worst, ...now.map((h, i) => Math.abs(h - kept[id].after[i])));
  }
  claim('every finished cut is in the land as it was left', same && worst < 0.05, `${listAgain.map((e) => e.kind).join('+') || 'none'}; ${Object.keys(kept).length * 60} heights, the worst ${Math.round(worst * 1000) / 1000} m out`);
  for (const id of ids) {
    const N = SPELLS[id], place = BROKEN;
    await wingAt(place);
    const list0 = await evaluate(EDITS);
    await tap(N.key); await step(3);
    const a = await act();
    if (!a) { claim(`${N.name} is cast to be broken off`, false, await said()); continue; }
    const pts = spread([a.at[0], a.at[2]], N.reach), before = await query(pts);
    // Broken off as soon as the first of it is in the land, with the rest still to come.
    for (let i = 0; i < 2400 && !((await act())?.changes >= 1); i += 2) await step(2);
    const mid = await act();
    await settle();
    const half = (await evaluate(EDITS)).pop();
    const guarded = await growingAt(a.at);
    await fresh();
    const list1 = await evaluate(EDITS), mine = list1[list1.length - 1];
    const now = await query(pts), weighed = mine ? await twin(mine, pts, before) : [];
    const off = now.map((h, i) => Math.abs(h - weighed[i]));
    const whole = mine && N.whole.every(([name, value]) => (value === 'n' ? mine[name] === mine.n : mine[name] === value));
    claim(`${N.name} holds its footprint against other cuts only while growing`, guarded && !(await growingAt(a.at)));
    claim(`${N.name} broken off ${mid ? r1(mid.t) : '?'} s in, with ${mid?.landLeft ?? '?'} changes waiting and more to come, is in the land finished after a reload`, !!mid && list1.length === list0.length + 1 && mine?.kind === N.kind && whole && Math.max(...off) < 0.5, `left as ${N.whole.map(([name]) => `${name} ${half?.[name]}`).join(', ')}; loaded as ${N.whole.map(([name]) => `${name} ${mine?.[name]}`).join(', ')}; ${pts.length} heights, the worst ${Math.round(Math.max(...off) * 1000) / 1000} m from that shape`);
    await evaluate(`import('/src/world/edits.js').then((m) => (m.edits.undo(), true))`);
    await settle();
  }
  // ---- Both spells see the same dry land. Smite strikes first, so the Maw must be
  // shallower than when it was weighed. At this spot the original depth lets the sea in.
  console.log('  Smite before Maw');
  {
    await wingAt(LOW, 620, 260, 1.0);
    await tap('Digit4'); await tap('Digit7'); await step(3);
    const a = await act();
    await finish();
    const cuts = (await evaluate(EDITS)).slice(-2);
    const floor = a && await ground(a.at[0], a.at[2]);
    claim('Maw is weighed again when Smite digs first', a?.spell === 'maw' && cuts[0]?.kind === 'crater' && cuts[1]?.kind === 'maw' && cuts[1].deep < a.share * SPELLS.maw.deep && floor >= 1.4, `the final floor is ${r1(floor)} m above sea level`);
    for (let i = 0; i < 2; i++) { await tap('KeyU'); await step(6); await settle(); }
    await evaluate(`${C}.rest()`);
  }
  // ---- A dragon cannot be thrown. The Maw must still reach a wolf farther from its mouth.
  // Smite is weighed before the first bite of the land but lands after it, then aimed again
  // while the bowl is growing. Neither blow may dig out its unfinished floor.
  console.log('  The Maw, the dragon and Smite');
  {
    const put = await wingAt(LOW, 620, 260, 1.0);
    await tap('Digit7'); await step(3);
    const a = await act();
    if (claim('Maw starts on low ground', a?.spell === 'maw', await said())) {
      const [x, y, z] = a.at;
      await step(110);
      await evaluate(`${U}.tracks.beasts.check.place({ x: ${x}, y: ${y + 30}, z: ${z} }, 'circle')`);
      const wolf = await kit.at('wolf', x + 130, z);
      await step(38);
      const vx = await evaluate(`${S}.combat.flight(${S}.life.byId.get(${wolf}))?.vx ?? 0`);
      claim('Maw pulls a wolf past the dragon', vx < -1, `wolf moving at ${r1(vx)} m/s toward the mouth`);
      await kit.gone(wolf);
      await put();
      await tap('Digit4'); await step(2);
      const weighed = await evaluate(`${C}.pending?.plan.ok`);
      await step(54);
      const growing = await act();
      await step(24);
      const first = await evaluate(`${C}.last`);
      claim('Smite weighed before the bowl opens is checked again on landing', weighed && growing?.cut && !first?.cut && first?.why === 'The land is still breaking', first?.why);
      await step(65);
      await wingAt({ x, z }, 620, 560, 1.0);
      await tap('Digit4'); await step(2);
      const refused = await evaluate(`${C}.pending?.plan.guard?.id`);
      await step(80);
      const second = await evaluate(`${C}.last`);
      claim('Smite cannot dig into the growing bowl', refused === 'maw' && !second?.cut, second?.why);
      await wingAt(SPARE); await step(55);
      await tap('Digit4'); await step(80);
      const other = await evaluate(`${C}.last`);
      control('Smite still digs elsewhere during Maw', other?.cut && (await act())?.spell === 'maw', other?.why || 'cut');
      await finish();
      const floor = await ground(x, z);
      claim('the finished bowl is dry and open to later cuts', floor >= 1.4 && !(await growingAt(a.at)), `${r1(floor)} m above sea level`);
    }
  }
  // The world is left as it was found.
  await evaluate(`import('/src/world/edits.js').then((m) => { while (m.edits.undo()); return true; })`);
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
};
