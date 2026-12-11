// Track 2, combat, judged in the running game (docs/unbound.md rule 6, docs/unbound/combat.md).
//   node tools/unbound-check.mjs --only combat --out <dir>
//   COMBAT_ONLY=bird,eagle node tools/unbound-check.mjs --only combat     (some sections only)
//
// Every claim is made with the keys and the mouse as a hand sends them. The page's handles set a
// scene (stand here, a wolf there, send this eagle) and read what happened; they never do the
// thing judged. Each claim has a control that must come out the other way.
//
//   smoke     every move of every body pressed beside a wolf: nothing throws
//   wizard    bolt, lance, orb (held), nova, meteor slam (out of the air), ward (held)
//   horse     hooves and the rearing third, charge, rear kick, trample
//   bird      talons from a level pass flown by hand, gale, dive-bomb, feather storm
//   wolves    a pack takes turns, never more than two at once, and breaks when half are dead
//   bear      swipe, slam and charge each warned; it is hurt more while it is spent
//   eagle     an eagle warns, stoops and hurts the bird; a roll slips it; the bird kills it
//   sky       talons struck from the sky bring an eagle down on the bird
//   hud       health, the moves of the body, the foe's bar and state, the marks over the world
//   director  calm, an omen, a fight, calm again; nothing is sent on a stepped page unasked
//   rival     a wizard who is not the player: warned casts, hurt, killed
//   table     scripted fights, each body against each foe: time to kill and damage taken

const r1 = (v) => Math.round(v * 10) / 10;

export default async (kit) => {
  const { evaluate, tap, click, step, hold, mouse, claim, U, S, PLAIN } = kit;
  const C = `${U}.tracks.combat.check`;
  const only = (process.env.COMBAT_ONLY || '').split(',').filter(Boolean);
  const want = (name) => !only.length || only.includes(name);
  const BASE = 'seed=42&quality=1&time=11&unbound=1';

  let from = 0;
  const open = async (more = '') => {
    from = kit.logs.length;
    await kit.open(`${BASE}${more}`);
    await step(30);
    await kit.stand(); await step(40);
    // What happened, as the mode tells it: a listener that only writes down.
    await evaluate(`(() => { const S = ${S}; window.__c = [];
      const idOf = (c) => c?.native?.id ?? c?.id ?? null;
      const note = (name, more) => __c.push({ name, tick: S.time.ticks, now: S.time.now, hp: S.player.hp, ...more });
      S.bus.on('windup', (e) => note('windup', { id: e.c?.id ?? null, sp: e.foe?.sp, move: e.move, lands: e.lands }));
      S.bus.on('strike', (e) => note('strike', { id: e.c?.id ?? null, sp: e.foe?.sp, move: e.move, lands: e.lands, parried: e.parried }));
      S.bus.on('hurt', (e) => note('hurt', { dealt: e.dealt, by: idOf(e.hit.by), kind: e.hit.kind, heavy: !!e.hit.heavy }));
      S.bus.on('hit', (e) => note('hit', { target: idOf(e.target), mine: e.hit.by === S.player.combatant, dealt: e.dealt, killed: e.killed, kind: e.hit.kind, move: e.hit.name, air: e.air, heavy: !!e.hit.heavy, open: e.target.open ?? 1 }));
      S.bus.on('attack', (e) => note('attack', { form: e.form, move: e.move, shifted: e.shifted }));
      for (const n of ['fallen', 'respawn', 'shift', 'combat:omen', 'combat:fight', 'combat:calm', 'combat:broke', 'combat:broken', 'combat:slipped', 'combat:sky', 'combat:tell']) S.bus.on(n, (e) => note(n, { cast: e?.cast, lands: e?.lands, won: e?.won, total: e?.total }));
      S.bus.on('combat:move', (e) => { if (e.actor.player) note('move', { move: e.move, phase: e.phase }); });
      const hs = S.time.hitstop; window.__frozen = 0; S.time.hitstop = (n) => { __frozen++; return hs.call(S.time, n); };
      return true; })()`);
  };
  const told = (name, since = 0, where = 'true') => evaluate(`__c.filter((e) => e.name === '${name}' && e.tick >= ${since} && (${where}))`);
  const ticks = () => evaluate(`${S}.time.ticks`);
  const check = (what) => evaluate(`(() => { const c = ${C}; return ${what}; })()`);
  const errors = (what) => claim(`${what}: nothing was thrown or logged as an error`, kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
  // Every hunter taken away, the player made whole, the fight forgotten.
  const quiet = () => evaluate(`(() => { const l = ${S}.life; for (const c of [...l.creatures]) if ((c.sp === 'wolf' || c.sp === 'bear' || c.sp === 'eagle') && !c.gone) l.remove(c); ${C}.clear(); ${S}.player.heal(1e6); return true; })()`);
  // An animal put relative to the way the body faces: `ahead` metres on and `right` metres to the side.
  const put = (sp, ahead, right = 0, size = 1) => evaluate(`(() => { const l = ${S}.life, b = ${S}.player.body(), h = b.heading ?? b.yaw, f = ${S}.player.feet();
    const x = f[0] + Math.sin(h) * ${ahead} + Math.cos(h) * ${right}, z = f[2] - Math.cos(h) * ${ahead} + Math.sin(h) * ${right};
    const c = l.spawn('${sp}', x, z, { size: ${size}, hunger: 0.4 }); c.heading = h + Math.PI; ${S}.combat.adopt(c); return c.id; })()`);
  const seen = (id) => evaluate(`(() => { const l = ${S}.life, c = l.creatures.find((o) => o.id === ${id}); if (!c) return null; const cc = ${S}.combat.of(c), f = ${S}.player.feet();
    return { alive: c.alive && !c.gone, health: c.health, hp: cc ? cc.hp : c.health * 60, maxHp: cc?.maxHp ?? 0, x: c.x, y: c.y, z: c.z, far: Math.hypot(c.x - f[0], c.z - f[2]), up: ${S}.combat.flight(c)?.h ?? 0, state: c.state, anim: c.anim }; })()`);
  const body = async (digit, wait = 30) => { await tap(`Digit${digit}`); await step(wait); };
  // Stood on the open ground in a body, alone, every move ready again (the longest wait is 5.5 s).
  const ground = async (digit) => { await kit.stand(); await step(20); await quiet(); await body(digit); await step(700); await quiet(); };
  const press = (x = 640, y = 360) => mouse('mousePressed', x, y, 'left', 1);
  const release = (x = 640, y = 360) => mouse('mouseReleased', x, y, 'left', 0);
  // The bird put on the wing over the open ground, level.
  const wing = async (up, speed = 45, at = PLAIN) => { await kit.wing(at, up, speed); await step(2); if ((await kit.me()).form !== 'bird') await body(1, 2); await kit.wing(at, 60, speed); await step(700); await quiet(); await kit.wing(at, up, speed); await step(2); };

  const mine = (since, where = 'true') => told('hit', since, `e.mine && (${where})`);
  const moves = async (since) => (await told('attack', since)).map((e) => e.move);
  const distinct = (hits) => new Set(hits.map((h) => h.target)).size;
  const places = async (ids) => { const out = []; for (const id of ids) out.push(await seen(id)); return out; };
  const thrown = (a, b) => a.map((p, i) => (p && b[i] ? Math.hypot(b[i].x - p.x, b[i].z - p.z) : 0));

  // A scratch probe, for whoever is tuning: COMBAT_PROBE=/abs/path.mjs, `export default async (kit, h) => {}`.
  if (process.env.COMBAT_PROBE) {
    await open();
    await (await import(process.env.COMBAT_PROBE)).default(kit, { C, open, told, ticks, check, quiet, put, seen, body, ground, press, release, wing, mine, moves, places, thrown, distinct });
    return;
  }

  // ------------------------------------------------------------------------------------------
  if (want('smoke')) {
    console.log('  Every move, pressed');
    await open();
    for (const [digit, form] of [[3, 'wizard'], [2, 'horse'], [1, 'bird']]) {
      if (form === 'bird') { await quiet(); await wing(18); } else await ground(digit);
      await put('wolf', 9); await put('wolf', 7, 4); await put('bear', 16, -3);
      const before = await check('c.swings');
      for (let i = 0; i < 4; i++) {
        await click(); await step(50);
        await tap('KeyG'); await step(50);
        await tap('KeyY'); await step(30);
        await press(); await step(160); await release(); await step(20);
        await hold('KeyY', 60); await step(20);
        if (form === 'bird') await hold('ShiftLeft', 90);
      }
      const after = await check('({ swings: c.swings, last: c.last?.form, kit: c.kit, hud: c.hud.moves })');
      claim(`the ${form}: its three moves pressed and held beside two wolves and a bear, and the fight goes on`, after.swings > before && kit.errors(from).length === 0, `${after.swings - before} swings; its moves: ${after.hud.join(' | ')}`);
    }
    await kit.shot('combat-smoke');
    errors('every move of every body');
  }

  // ------------------------------------------------------------------------------------------
  if (want('wizard')) {
    console.log('  The wizard on foot');
    await open();
    // Bolt, bolt, lance.
    await ground(3);
    let t0 = await ticks();
    for (let i = 0; i < 3; i++) { await click(); await step(46); }
    await step(150);
    for (let i = 0; i < 2; i++) { await click(); await step(46); }
    const row = await moves(t0);
    claim('the left button: a bolt, a bolt, and the third a lance', row.slice(0, 3).join(' ') === 'Bolt Bolt Lance', row.join(', '));
    kit.control('after a pause the row begins again: the next two are bolts', row.slice(3).join(' ') === 'Bolt Bolt', row.slice(3).join(', '));

    // The orb: the button held, then let go.
    await ground(3);
    await put('bear', 40, -2.5); await put('bear', 40, 2.5);
    await step(4);
    t0 = await ticks();
    await click(); await step(60);
    const tapped = await check('c.last');
    await ground(3);
    await put('bear', 40, -2.5); await put('bear', 40, 2.5);
    await step(4);
    t0 = await ticks();
    await press(); await step(150);
    const gathering = await check('c.kit.charge');
    await kit.shot('combat-orb-gathers');
    await release(); await step(8);
    await kit.shot('combat-orb-flies');
    await step(40);
    await kit.shot('combat-orb-bursts');
    await step(40);
    const orb = await check('c.last'), orbHits = await mine(t0);
    claim('held, the button gathers an orb, and let go it bursts between two bears: both are hit at once', gathering > 0.8 && orb.move === 'Arc orb' && distinct(orbHits) === 2, `gathered ${r1(gathering)} s; ${orb.move}: ${distinct(orbHits)} bears hit, ${Math.round(orb.dealt)} dealt`);
    kit.control('the same button tapped at the same two throws a bolt, which hits one at most', tapped.move === 'Bolt' && tapped.hits <= 1, `${tapped.move}: ${tapped.hits} hit`);

    // The nova.
    await ground(3);
    const far = await put('wolf', 22);
    await step(2);
    await tap('KeyG'); await step(6);
    const novaFar = await check('c.last'), farWolf = await seen(far);
    await ground(3);
    const near = await put('wolf', 3.2);
    await step(2);
    const was = await places([near]);
    await tap('KeyG'); await step(20);
    const novaNear = await check('c.last'), up = (await seen(near)).up;
    await kit.shot('combat-nova');
    await step(80);
    claim('G on the ground: a nova throws up the wolf beside the wizard', novaNear.move === 'Shock nova' && novaNear.hits === 1 && up > 0.5, `${novaNear.hits} hit for ${Math.round(novaNear.dealt)}, ${r1(up)} m off the ground, moved ${r1(thrown(was, await places([near]))[0])} m`);
    kit.control('the same nova with the wolf 22 m off touches nothing', novaFar.move === 'Shock nova' && novaFar.hits === 0 && farWolf.health > 0.99, `${novaFar.hits} hit`);

    // The meteor slam: out of the bird, in the air.
    const fall = async (slam) => {
      await quiet(); await wing(34, 30);
      const under = [await put('wolf', 14, -2), await put('wolf', 16, 2), await put('wolf', 18, 0)];
      await step(2);
      const t = await ticks();
      await tap('Digit3'); await step(12);
      if (slam) { await tap('KeyG'); await step(6); }
      const armed = await check('c.kit.slam');
      if (slam) { await step(60); await kit.shot('combat-slam-falls'); }
      let down = 0;
      for (; down < 1500 && (await kit.me()).clear > 0.05; down += 6) await step(6);
      await step(4);
      if (slam) await kit.shot('combat-slam-lands');
      await step(50);
      if (slam) await kit.shot('combat-slam-after');
      const hits = await mine(t), landed = await told('move', t, `e.phase === 'lands'`);
      return { armed, hits, landed, dead: (await places(under)).filter((w) => w && !w.alive).length, fell: r1(down / 120) };
    };
    const plain = await fall(false), slammed = await fall(true);
    claim('1 then 3 then G: the wizard comes out of the bird in the air, and its fall is a blow that kills what it lands among', slammed.armed && slammed.landed.length === 1 && distinct(slammed.hits) >= 2 && slammed.dead >= 1, `armed, ${slammed.fell} s falling, ${distinct(slammed.hits)} wolves hit, ${slammed.dead} dead`);
    kit.control('the same fall without G hurts nothing', !plain.armed && plain.hits.length === 0 && plain.dead === 0, `${plain.hits.length} hits`);

    // The ward.
    const bite = async (how) => {
      await ground(3);
      const t = await ticks();
      await put('wolf', 9);
      let wind = null, struck = null, down = false;
      for (let i = 0; i < 500 && !struck; i++) {
        await step(2);
        wind = wind ?? (await told('windup', t))[0] ?? null;
        const left = wind ? wind.lands - (await evaluate(`${S}.time.now`)) : 9;
        if (wind && !down && (how === 'held' || (how === 'timed' && left < 0.12))) { await kit.key('KeyY', true); down = true; }
        struck = (await told('strike', t))[0] ?? null;
      }
      const ward = await check('c.kit.ward.on');
      if (down) await kit.shot(`combat-ward-${how}`);
      await step(4);
      if (down) await kit.key('KeyY', false);
      await step(10);
      const reeling = await evaluate(`(() => { const c = ${S}.life.creatures.find((o) => o.sp === 'wolf' && !o.gone), cc = c && ${S}.combat.of(c); return !!cc && ${S}.combat.staggered(cc); })()`);
      return { taken: 100 - (await kit.me()).hp, struck, ward, reeling };
    };
    const bare = await bite('none'), held = await bite('held'), timed = await bite('timed');
    const W = await check('c.ATTACKS.wizard.ward'), bites = await check('c.FOES.wolf.hit');
    kit.control('unwarded, a wolf\'s bite takes what it says', Math.abs(bare.taken - bites) < 0.5, `${r1(bare.taken)} taken (it says ${bites})`);
    claim('Y held: the ward takes most of the bite', held.ward && Math.abs(held.taken - bites * W.soak) < 0.5, `${r1(held.taken)} taken`);
    claim('Y raised in the moment before the bite: nothing is taken, and the wolf reels', timed.ward && timed.taken === 0 && timed.struck?.parried && timed.reeling, `${r1(timed.taken)} taken, parried: ${timed.struck?.parried}, the wolf reeling: ${timed.reeling}`);
    errors('the wizard');
  }

  // ------------------------------------------------------------------------------------------
  if (want('horse')) {
    console.log('  The horse');
    await open();
    await ground(2);
    let t0 = await ticks();
    for (let i = 0; i < 3; i++) { await click(); await step(66); }
    const whiffs = await moves(t0);
    await ground(2);
    const bear = await put('bear', 5);
    await step(2);
    t0 = await ticks();
    for (let i = 0; i < 3; i++) { await click(); await step(i === 2 ? 14 : 66); }
    await kit.shot('combat-rearing-slam');
    const row = await moves(t0), rowHits = await mine(t0, `e.target === ${bear}`);
    claim('the hooves, three in a row on a bear: the third is the rearing slam, and the heaviest', row.join(' ') === 'Hooves Hooves Rearing slam' && rowHits.length === 3 && rowHits[2].dealt > rowHits[0].dealt * 1.4 && rowHits[2].heavy, `${row.join(', ')}: ${rowHits.map((h) => Math.round(h.dealt)).join(', ')}`);
    kit.control('three blows at nothing are three plain blows: a miss breaks the row', whiffs.join(' ') === 'Hooves Hooves Hooves', whiffs.join(', '));

    // The charge.
    const run = async (charge) => {
      await ground(2);
      const pack = [await put('wolf', 16, -1.5), await put('wolf', 19, 1.5), await put('wolf', 23, 0), await put('wolf', 27, -1)];
      await step(2);
      const t = await ticks(), me0 = await kit.me(), was = await places(pack);
      if (charge) await tap('KeyG');
      await step(150);
      if (charge) await kit.shot('combat-charge');
      await step(450);
      const me1 = await kit.me(), hits = await mine(t), hurt = await told('hurt', t);
      await step(60);
      return { ran: Math.hypot(me1.x - me0.x, me1.z - me0.z), hits, hurt, flung: thrown(was, await places(pack)), last: await check('c.last') };
    };
    const still = await run(false), charged = await run(true);
    claim('G: the horse charges with no rein touched, and the pack it meets is thrown aside', charged.ran > 25 && distinct(charged.hits.filter((h) => h.move === 'Charge')) >= 2 && Math.max(...charged.flung) > 5, `${r1(charged.ran)} m run, ${distinct(charged.hits.filter((h) => h.move === 'Charge'))} wolves ridden down for ${charged.hits.filter((h) => h.move === 'Charge').map((h) => Math.round(h.dealt)).join(', ')}, thrown ${charged.flung.map(r1).join(', ')} m`);
    kit.control('with no key the horse stands, hurts nothing, and the pack bites it', still.ran < 2 && still.hits.length === 0 && still.hurt.length > 0, `${r1(still.ran)} m, ${still.hits.length} hits, bitten ${still.hurt.length} times`);
    claim('and through the charge it is hard to hurt', charged.hurt.every((h) => h.dealt < 13 * 0.5), charged.hurt.length ? `bitten for ${charged.hurt.map((h) => r1(h.dealt)).join(', ')}` : 'not bitten at all');

    // The rear kick.
    await ground(2);
    const front = await put('wolf', 4);
    await step(2);
    await tap('KeyY'); await step(8);
    const ahead = await check('c.last'), frontWolf = await seen(front);
    await ground(2);
    const behind = await put('wolf', -4.2);
    await step(2);
    const was = await places([behind]);
    await tap('KeyY'); await step(14);
    await kit.shot('combat-rear-kick');
    await step(60);
    const kicked = await check('c.last');
    claim('Y: both hind hooves at the wolf behind', kicked.move === 'Rear kick' && kicked.hits === 1 && thrown(was, await places([behind]))[0] > 4, `${Math.round(kicked.dealt)} dealt, thrown ${r1(thrown(was, await places([behind]))[0])} m`);
    kit.control('the same kick does not reach a wolf in front', ahead.move === 'Rear kick' && ahead.hits === 0 && frontWolf.health > 0.99, `${ahead.hits} hit`);
    errors('the horse');
  }

  // ------------------------------------------------------------------------------------------
  if (want('bird')) {
    console.log('  The bird');
    await open();
    const A = await check('c.ATTACKS.bird');
    // A level pass flown by hand: put on the wing once, a long way short of the wolf, and flown from there.
    const pass = async ({ up, strike, shot = false }) => {
      await quiet(); await wing(up, 44);
      const wolf = await put('wolf', 170);
      await step(2);
      const t = await ticks();
      let clicks = 0, least = Infinity, high = 0;
      for (let i = 0; i < 700; i += 6) {
        const w = await seen(wolf), me = await kit.me();
        least = Math.min(least, w.far);
        high = Math.max(high, me.clear);
        if (strike && w.far < A.range - 6 && w.far > 6 && clicks < 6) { await click(); clicks++; if (shot && clicks === 1) { await step(3); await kit.shot('combat-talons-level-pass'); } }
        await step(clicks ? 46 : 6);
        if (w.far > least + 40) break;
      }
      const w = await seen(wolf);
      return { hits: await mine(t, `e.target === ${wolf}`), clicks, health: w.health, alive: w.alive, high, least };
    };
    const flown = await pass({ up: 26, strike: true, shot: true }), idle = await pass({ up: 26, strike: false }), tooHigh = await pass({ up: 95, strike: true });
    claim('a level pass flown by hand from 26 m up: the talons stoop on the wolf below and land', flown.hits.length >= 1 && flown.high > 18, `${flown.clicks} clicks, ${flown.hits.length} landed for ${flown.hits.map((h) => Math.round(h.dealt)).join(', ')}; never lower than ${r1(flown.high)} m... ${flown.alive ? `its health ${flown.health.toFixed(2)}` : 'dead'}`);
    kit.control('the same pass with the button not pressed takes nothing', idle.hits.length === 0 && idle.health > 0.99, `health ${idle.health.toFixed(2)}`);
    kit.control('the same clicks from 95 m up reach nothing', tooHigh.clicks > 0 && tooHigh.hits.length === 0 && tooHigh.health > 0.99, `${tooHigh.clicks} clicks, health ${tooHigh.health.toFixed(2)}`);

    // The gale.
    const blow = async (up) => {
      await quiet(); await wing(up, 40);
      const pack = [await put('wolf', 16, -3), await put('wolf', 20, 0), await put('wolf', 18, 3)];
      await step(2);
      const t = await ticks(), was = await places(pack);
      await tap('KeyG'); await step(16);
      if (up < 50) await kit.shot('combat-gale');
      await step(110);
      return { hits: await mine(t, `e.move === 'Gale'`), flung: thrown(was, await places(pack)), last: await check('c.last') };
    };
    const gale = await blow(12), galeHigh = await blow(120);
    claim('G in level flight: a gale beaten down at a pack throws it about', distinct(gale.hits) >= 2 && Math.max(...gale.flung) > 5, `${distinct(gale.hits)} wolves, thrown ${gale.flung.map(r1).join(', ')} m`);
    kit.control('the same gale from 120 m up reaches nothing', galeHigh.hits.length === 0, `${galeHigh.hits.length} hit`);

    // The dive-bomb. A hand aims its dive at the pack; the script cannot, so it flies the dive once
    // alone to learn where it comes down, and then stands the pack there for the same dive again.
    const dive = async ({ arm, at }) => {
      await quiet(); await wing(170, 40);
      const t = await ticks();
      const pack = at ? await evaluate(`[[0, 0], [5, 3], [-4, 5], [3, -6]].map(([dx, dz]) => { const S = ${S}, c = S.life.spawn('wolf', ${at[0]} + dx, ${at[1]} + dz, { size: 1, hunger: 0.4 }); S.combat.adopt(c); return c.id; })`) : [];
      await kit.key('ShiftLeft', true);
      let armed = false, pressed = false, lowest = 999, low = null, burst = null, speed = 0;
      for (let i = 0; i < 900 && !burst; i += 4) {
        await step(4);
        const me = await kit.me(), b = await evaluate(`(() => { const b = ${S}.player.body(); return { pitch: b.pitch, speed: b.speed }; })()`);
        if (me.clear < lowest) { lowest = me.clear; low = [me.x, me.z]; }
        if (arm && !pressed && b.pitch < A.bomb.pitch - 0.1 && b.speed > A.bomb.speed + 2) {
          await tap('KeyG'); await step(2);
          pressed = true;
          armed = await check('c.kit.bomb');
          if (armed) await kit.shot('combat-bomb-armed');
        }
        burst = (await told('move', t, `e.phase === 'lands'`))[0] ?? null;
        speed = Math.max(speed, b.speed);
        if (me.clear < 11.5 || me.clear > lowest + 6) break;
      }
      await step(4);
      burst = burst ?? (await told('move', t, `e.phase === 'lands'`))[0] ?? null;
      await kit.key('ShiftLeft', false);
      if (burst) await kit.shot('combat-bomb-lands');
      if (!burst) await kit.hold('KeyW', 90);
      await step(56);
      const after = await kit.me();
      if (burst) await kit.shot('combat-bomb-after');
      await step(60);
      const ends = await places(pack);
      return { armed, burst, lowest, low, speed, hits: await mine(t), dead: ends.filter((w) => w && !w.alive).length, after };
    };
    const scout = await dive({ arm: false, at: null });
    const dived = await dive({ arm: false, at: scout.low }), bombed = await dive({ arm: true, at: scout.low });
    claim('G in a dive arms the stoop, and it goes off at the ground: the pack there is struck and the bird is thrown back up', bombed.armed && !!bombed.burst && distinct(bombed.hits) >= 2 && bombed.after.clear > bombed.lowest + 8 && bombed.after.form === 'bird', `armed at speed, burst ${r1(bombed.lowest)} m up at ${Math.round(bombed.speed)} m/s; ${distinct(bombed.hits)} wolves struck for ${bombed.hits.map((h) => Math.round(h.dealt)).join(', ')}, ${bombed.dead} dead; half a second on the bird is ${r1(bombed.after.clear)} m up`);
    kit.control('the same dive over the same pack without G strikes nothing', !dived.burst && dived.hits.length === 0 && dived.lowest < 14, `${dived.hits.length} hits, down to ${r1(dived.lowest)} m`);

    // The feather storm.
    const storm = async (up) => {
      await quiet(); await wing(up, 40);
      const pack = [await put('wolf', 40, -5), await put('wolf', 46, 5)];
      await step(2);
      const t = await ticks();
      await tap('KeyY'); await step(10);
      const flying = (await check('c.bolts')).length;
      if (up < 50) await kit.shot('combat-feather-storm');
      await step(140);
      return { flying, hits: await mine(t, `e.move === 'Feather storm'`), pack: await places(pack) };
    };
    const feathers = await storm(20), feathersHigh = await storm(260);
    claim('Y: a storm of feathers that find two wolves', feathers.flying >= 4 && distinct(feathers.hits) === 2, `${feathers.flying} in flight, ${feathers.hits.length} struck home on ${distinct(feathers.hits)} wolves`);
    kit.control('loosed from 260 m up they find nothing', feathersHigh.hits.length === 0, `${feathersHigh.hits.length} hits`);
    errors('the bird');
  }

  // Was every blow that hurt the player warned? Each `hurt` by a hunter against the last wind-up of that same animal.
  const warned = async (since) => {
    const hurt = (await told('hurt', since)).filter((h) => h.kind === 'bite'), wind = await told('windup', 0);
    const gaps = hurt.map((h) => { const w = wind.filter((o) => o.id === h.by && o.now <= h.now).pop(); return w ? h.now - w.now : 0; });
    return { hurt, gaps, least: gaps.length ? Math.min(...gaps) : 0, unwarned: gaps.filter((g) => g < 0.4 - 1e-6).length, taken: hurt.reduce((a, h) => a + h.dealt, 0) };
  };
  const firstOf = async (name, since, where = 'true') => (await told(name, since, where))[0] ?? null;
  // Stepped until something is told (or the ticks run out).
  const until = async (name, since, most, where = 'true', by = 4) => { let e = null; for (let i = 0; i < most && !e; i += by) { await step(by); e = await firstOf(name, since, where); } return e; };

  // ------------------------------------------------------------------------------------------
  if (want('wolves')) {
    console.log('  Wolves');
    await open();
    // One wolf, come up behind a wizard.
    const bitten = async (runs) => {
      await ground(3);
      const t = await ticks();
      await put('wolf', -13);
      const wind = await until('windup', t, 1500);
      if (wind && runs) { await kit.key('KeyW', true); await kit.key('ShiftLeft', true); }
      if (wind && !runs) { await step(60); await kit.shot('combat-wolf-warns'); }
      const strike = await until('strike', t, 400, 'true', 2);
      await step(30);
      if (runs) { await kit.key('KeyW', false); await kit.key('ShiftLeft', false); }
      return { wind, strike, w: await warned(t) };
    };
    const stood = await bitten(false), ran = await bitten(true);
    claim('a wolf comes up behind a wizard who only stands: it warns, and then it bites', !!stood.wind && stood.strike?.lands && stood.w.hurt.length === 1 && stood.w.least >= 0.4, `warned ${r1(stood.w.least)} s before, ${r1(stood.w.taken)} taken`);
    kit.control('the same wolf, and the wizard runs (W and Shift) when it is warned: the bite finds nothing', !!ran.wind && ran.strike && !ran.strike.lands && ran.w.hurt.length === 0, `the bite landed: ${ran.strike?.lands}, ${r1(ran.w.taken)} taken`);

    // How often one wolf alone comes at a horse that only stands.
    await ground(2);
    let t0 = await ticks();
    await put('wolf', 10);
    await step(9 * 120);
    const alone = (await told('windup', t0)).length, aloneW = await warned(t0);
    // And five.
    await ground(2);
    t0 = await ticks();
    const pack = [await put('wolf', 12, -6), await put('wolf', 13, 0), await put('wolf', 12, 6), await put('wolf', -12, 4), await put('wolf', -12, -4, 1.35)];
    let most = 0, shot = false;
    for (let i = 0; i < 9 * 120; i += 4) {
      await step(4);
      const winding = await check(`c.foes.filter((f) => f.phase === 'windup' || f.phase === 'leap').length`);
      most = Math.max(most, winding);
      if (winding && !shot && i > 240) { await step(40); await kit.shot('combat-pack-ring'); shot = true; }
    }
    const winds = await told('windup', t0), pw = await warned(t0), who = new Set(winds.map((w) => w.id)).size;
    claim('five wolves about a horse that only stands: they come by turns, never more than two at once, and not one wolf over and over', most >= 1 && most <= 2 && who >= 3 && pw.unwarned === 0 && pw.hurt.length >= 2, `${winds.length} blows begun in 9 s by ${who} of the ${pack.length} wolves (${winds.map((w) => w.move).join(', ')}), at most ${most} at once; ${pw.hurt.length} landed for ${Math.round(pw.taken)}, the shortest warning ${r1(pw.least)} s`);
    kit.control('one wolf alone begins a blow about as often as the whole pack does: five do not come five times as often', alone >= 2 && winds.length < alone * 3, `one wolf: ${alone} in 9 s (${aloneW.hurt.length} landed); five: ${winds.length}`);
    errors('the wolves');
  }

  // ------------------------------------------------------------------------------------------
  if (want('bear')) {
    console.log('  The bear');
    await open();
    // Beside a horse that only stands: its three blows in their order.
    await ground(2);
    let t0 = await ticks();
    await put('bear', 7);
    let shots = 0;
    for (let i = 0; i < 16 * 120 && (await told('strike', t0)).length < 3; i += 4) {
      await step(4);
      const n = (await told('windup', t0)).length;
      if (n > shots && (n === 1 || n === 3)) { await step(n === 3 ? 110 : 70); await kit.shot(n === 3 ? 'combat-bear-slam-warns' : 'combat-bear-warns'); shots = n; }
    }
    await step(20);
    const order = (await told('windup', t0)).map((w) => w.move), bw = await warned(t0), F = await check('c.FOES.bear');
    claim('a bear beside a horse that only stands: a swipe, a swipe, and then both paws, each warned a second or more', order.slice(0, 3).join(' ') === 'swipe swipe slam' && bw.hurt.length === 3 && bw.unwarned === 0 && bw.least >= 0.95, `${order.slice(0, 3).join(', ')}: ${bw.hurt.map((h) => Math.round(h.dealt)).join(', ')} taken, warned ${bw.gaps.map(r1).join(', ')} s before`);
    kit.control('and each takes what the bear\'s numbers say', Math.abs(bw.hurt[0]?.dealt - F.hit) < 0.5 && Math.abs(bw.hurt[2]?.dealt - F.slam.hit) < 0.5, `${F.hit} and ${F.slam.hit} asked`);

    // Spent after a blow of its own, it is open.
    await ground(3);
    t0 = await ticks();
    const b2 = await put('bear', 9);
    await step(2);
    await click();
    await until('hit', t0, 200, `e.mine && e.target === ${b2}`, 2);
    const strike = await until('strike', t0, 900, 'true', 2);
    const t1 = await ticks();
    await step(30);
    await click();
    await until('hit', t1, 200, `e.mine && e.target === ${b2}`, 2);
    await kit.shot('combat-bear-open');
    const fresh = (await mine(t0, `e.target === ${b2}`))[0], open2 = (await mine(t1, `e.target === ${b2}`))[0];
    claim('a bolt at a bear that has just struck takes half as much again as a bolt at one that has not', !!strike && !!fresh && !!open2 && open2.dealt > fresh.dealt * 1.35 && open2.open > 1, `${Math.round(fresh?.dealt)} before its blow, ${Math.round(open2?.dealt)} just after`);

    // The charge, from a way off.
    const charged = async (aside) => {
      await ground(3);
      const t = await ticks();
      const id = await put('bear', 32);
      const wind = await until('windup', t, 1200, `e.move === 'charge'`);
      if (wind && !aside) { await step(80); await kit.shot('combat-bear-charge-warns'); }
      if (wind && aside) { await kit.key('KeyD', true); await kit.key('KeyW', true); await kit.key('ShiftLeft', true); }
      const strike = await until('strike', t, 700, 'true', 2);
      await step(20);
      if (aside) { await kit.key('KeyD', false); await kit.key('KeyW', false); await kit.key('ShiftLeft', false); }
      const foe = await check(`c.foes.find((f) => f.id === ${id})`);
      return { wind, strike, w: await warned(t), phase: foe?.phase };
    };
    const hit = await charged(false), dodged = await charged(true);
    claim('from thirty metres a bear charges a wizard who only stands: warned a second before it moves, and it lands', hit.wind && hit.strike?.lands && hit.w.hurt.length === 1 && hit.w.least >= 1, `warned ${r1(hit.w.least)} s before the blow, ${Math.round(hit.w.taken)} taken`);
    kit.control('the same charge, and the wizard runs aside (D, W and Shift) from the warning: the bear goes by, and stands spent', dodged.wind && dodged.strike && !dodged.strike.lands && dodged.w.hurt.length === 0 && dodged.phase === 'recover', `the blow landed: ${dodged.strike?.lands}; the bear is in '${dodged.phase}'`);
    errors('the bear');
  }

  // ------------------------------------------------------------------------------------------
  if (want('eagle')) {
    console.log('  The eagle');
    await open();
    const sortie = async (how) => {
      await quiet(); await wing(80, 40);
      const t = await ticks();
      const id = await evaluate(`(() => { const S = ${S}, b = S.player.body(), c = S.life.spawn('eagle', b.pos[0] + Math.sin(b.yaw + 0.5) * 150, b.pos[2] - Math.cos(b.yaw + 0.5) * 150, { size: 1, hunger: 0.9 }); c.y = c.py = c.alt = b.pos[1] + 40; ${C}.send(c.id); return c.id; })()`);
      let wind = null, strike = null, rolled = false, shot = false, nearest = 999;
      for (let i = 0; i < 2400 && !strike; i += 2) {
        await step(2);
        wind = wind ?? await firstOf('windup', t);
        const e = await evaluate(`(() => { const S = ${S}, f = ${C}.foes.find((o) => o.id === ${id}), m = S.player.middle(); return f ? { phase: f.phase, far: Math.hypot(f.x - m[0], f.y - m[1], f.z - m[2]) } : null; })()`);
        if (!e) break;
        if (wind && !shot && how === 'cruise' && e.phase === 'windup') { await step(70); await kit.shot('combat-eagle-warns'); shot = true; }
        if (e.phase === 'stoop') nearest = Math.min(nearest, e.far);
        if (how === 'roll' && e.phase === 'stoop' && e.far < 34 && !rolled) { await tap('KeyQ'); rolled = true; }
        strike = await firstOf('strike', t);
      }
      if (how === 'cruise') await kit.shot('combat-eagle-strikes');
      await step(30);
      return { id, wind, strike, rolled, w: await warned(t), slipped: (await told('combat:slipped', t)).length };
    };
    const cruise = await sortie('cruise'), roll = await sortie('roll');
    claim('an eagle sent at a bird that flies straight on: it cries its warning, stoops, and strikes', !!cruise.wind && cruise.strike?.lands && cruise.w.hurt.length === 1 && cruise.w.least >= 0.9, `warned ${r1(cruise.w.least)} s before it struck, ${Math.round(cruise.w.taken)} taken`);
    kit.control('the same eagle, and the bird rolls (Q) as it comes in: it goes by', roll.rolled && roll.strike && !roll.strike.lands && roll.slipped === 1 && roll.w.hurt.length === 0, `the blow landed: ${roll.strike?.lands}, slipped: ${roll.slipped}, ${Math.round(roll.w.taken)} taken`);
    errors('the eagle');
  }

  // ------------------------------------------------------------------------------------------
  if (want('sky')) {
    console.log('  The sky answers');
    await open();
    const rake = async (strike) => {
      await quiet(); await wing(24, 44);
      const wolf = await put('wolf', 150);
      const t = await ticks();
      let clicks = 0, answered = null;
      for (let i = 0; i < 900 && !answered; i += 6) {
        const w = await seen(wolf);
        if (strike && w.far < 40 && w.far > 6 && clicks < 4) { await click(); clicks++; }
        await step(clicks ? 46 : 6);
        answered = await firstOf('combat:sky', t);
        if (w.far > 60 && clicks) break;
      }
      const hits = await mine(t, `e.target === ${wolf}`);
      // And the eagle that answers is a foe like any other: it warns before it strikes.
      let wind = null;
      if (answered) { wind = await until('windup', t, 1500, `e.sp === 'eagle'`); await step(60); await kit.shot('combat-sky-answers'); }
      return { hits, answered, wind, eagles: await check(`c.foes.filter((f) => f.sp === 'eagle').length`), said: await kit.said?.() };
    };
    const struck = await rake(true), passed = await rake(false);
    claim('a bird that rakes a wolf from out of its reach is answered: an eagle comes for it, told before it is near', struck.hits.length >= 1 && !!struck.answered && struck.eagles === 1 && !!struck.wind, `${struck.hits.length} talon blows from the air; an eagle sent, and it wound up ${struck.wind ? r1(struck.wind.now - struck.answered.now) : '?'} s after it was told`);
    kit.control('the same pass with the button not pressed brings nothing out of the sky', passed.hits.length === 0 && !passed.answered && passed.eagles === 0, `${passed.eagles} eagles`);
    errors('the sky');
  }
};
