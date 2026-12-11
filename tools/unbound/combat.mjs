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
//   eagle     an eagle warns, stoops and hurts the bird; a roll (X) in time slips it, one too soon does not
//   sky       talons struck from the sky bring an eagle down on the bird
//   hold      the world stands still only for a great blow the player dealt, took, or stood near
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
      S.bus.on('hurt', (e) => note('hurt', { dealt: e.dealt, by: idOf(e.hit.by), kind: e.hit.kind, what: e.hit.name, heavy: !!e.hit.heavy }));
      S.bus.on('death', (e) => note('death', { id: idOf(e.target), sp: e.target.native?.sp ?? e.target.kind, mine: e.hit?.by === S.player.combatant, kind: e.hit?.kind }));
      S.bus.on('hit', (e) => note('hit', { target: idOf(e.target), mine: e.hit.by === S.player.combatant, dealt: e.dealt, killed: e.killed, kind: e.hit.kind, move: e.hit.name, air: e.air, heavy: !!e.hit.heavy, open: e.target.open ?? 1 }));
      S.bus.on('attack', (e) => note('attack', { form: e.form, move: e.move, shifted: e.shifted }));
      for (const n of ['fallen', 'respawn', 'shift', 'controls:dodge', 'combat:omen', 'combat:fight', 'combat:calm', 'combat:broke', 'combat:broken', 'combat:slipped', 'combat:sky', 'combat:tell']) S.bus.on(n, (e) => note(n, { cast: e?.cast, lands: e?.lands, won: e?.won, total: e?.total, form: e?.form, safe: e?.safe }));
      S.bus.on('combat:move', (e) => note(e.actor.player ? 'move' : 'rmove', { move: e.move, phase: e.phase }));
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
    // As fast as the bolt comes back to the hand, and no faster: a press before that is lost.
    const beat = Math.ceil((await check('c.ATTACKS.wizard.cool')) * 120) + 4;
    for (let i = 0; i < 3; i++) { await click(); await step(beat); }
    await step(150);
    for (let i = 0; i < 2; i++) { await click(); await step(beat); }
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

    // The meteor slam: out of the bird, in the air. The wizard comes out of the bird with the
    // bird's pace, so the fall is flown once alone to learn how far on it comes down (a hand
    // would judge it by eye), and the pack is stood there for the same fall again.
    const fall = async (slam, carry = null) => {
      await quiet(); await wing(34, 30);
      const from = await kit.me();
      const under = carry === null ? [] : [await put('wolf', carry - 2, -2), await put('wolf', carry, 2), await put('wolf', carry + 2, 0)];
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
      const hits = await mine(t), landed = await told('move', t, `e.phase === 'lands'`), to = await kit.me();
      return { armed, hits, landed, dead: (await places(under)).filter((w) => w && !w.alive).length, fell: r1(down / 120), carried: Math.hypot(to.x - from.x, to.z - from.z) };
    };
    const scouted = await fall(false), plain = await fall(false, scouted.carried), slammed = await fall(true, scouted.carried);
    claim('1 then 3 then G: the wizard comes out of the bird in the air, and its fall is a blow that kills what it lands among', slammed.armed && slammed.landed.length === 1 && distinct(slammed.hits) >= 2 && slammed.dead >= 1, `armed, ${slammed.fell} s falling and ${r1(slammed.carried)} m carried on, ${distinct(slammed.hits)} wolves hit for ${slammed.hits.map((h) => Math.round(h.dealt)).join(', ')}, ${slammed.dead} dead`);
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
    // The pack is stood there fed (under the 0.3 at which a wolf picks a quarry): with track 7's
    // herds in the world, a hungry pack is off after whatever bolted from the last scene's blows
    // before the dive comes down, and the row would say nothing about the dive.
    const dive = async ({ arm, at }) => {
      await quiet(); await wing(170, 40);
      const t = await ticks();
      const pack = at ? await evaluate(`[[0, 0], [5, 3], [-4, 5], [3, -6]].map(([dx, dz]) => { const S = ${S}, c = S.life.spawn('wolf', ${at[0]} + dx, ${at[1]} + dz, { size: 1, hunger: 0.25 }); S.combat.adopt(c); return c.id; })`) : [];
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
  const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const lim = (v, a, b) => Math.min(b, Math.max(a, v));
  // The eyes turned with the mouse, as a hand that cannot hold the pointer turns them: the left
  // button down, drawn across, let go (0.004 rad a pixel across and 0.003 up, src/main.js). It is
  // also a press of the attack.
  const drag = async (rad, up = 0) => {
    const dx = Math.round(lim(rad / 0.004, -260, 260)), dy = Math.round(lim(-up / 0.003, -160, 160)), x0 = 640 - Math.round(dx / 2), y0 = 300 - Math.round(dy / 2), n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 90));
    if (!dx && !dy) return;
    await mouse('mouseMoved', x0, y0);
    await mouse('mousePressed', x0, y0, 'left', 1);
    for (let i = 1; i <= n; i++) await mouse('mouseMoved', Math.round(x0 + (dx * i) / n), Math.round(y0 + (dy * i) / n), 'left', 1);
    await mouse('mouseReleased', x0 + dx, y0 + dy, 'left', 0);
  };
  // How far a thing is off the middle of the picture, across and up, as the eye judges it.
  const sight = (id) => evaluate(`(() => { const S = ${S}, a = S.player.aim(10), c = S.combat.of(S.life.byId.get(${id})) ?? S.life.byId.get(${id}), m = S.combat.middle(c);
    const t = [m[0] - a.from[0], m[1] - a.from[1], m[2] - a.from[2]], far = Math.hypot(t[0], t[1], t[2]), w = (x) => Math.atan2(Math.sin(x), Math.cos(x));
    return { yaw: w(Math.atan2(t[0], -t[2]) - Math.atan2(a.dir[0], -a.dir[2])), up: Math.asin(t[1] / far) - Math.asin(Math.max(-1, Math.min(1, a.dir[1]))), far }; })()`);
  // The eyes brought onto a thing with the mouse, and the picture let come round after them.
  const aimAt = async (id, tries = 3) => {
    let off = await sight(id);
    for (let i = 0; i < tries && (Math.abs(off.yaw) > 0.04 || Math.abs(off.up) > 0.06); i++) { await drag(off.yaw, off.up); await step(36); off = await sight(id); }
    return off;
  };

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
      if (wind && !runs) {
        await step(60);
        await kit.shot('combat-wolf-warns');
        const clear = await evaluate(`(() => {
          const arrow = document.querySelector('.ub-combat-arrow[data-soft="0"]:not([hidden])')?.getBoundingClientRect();
          const spells = document.querySelector('#unbound-spells').getBoundingClientRect();
          return !!arrow && arrow.bottom < spells.top && getComputedStyle(document.querySelector('#unbound-keys')).opacity === '0';
        })()`);
        claim('the warning from behind stays above the spells and fades the key card', clear);
      }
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

    // The dodge (X) in the moment the paw comes down: the blow is dealt and finds nothing, for as
    // long as the dodge's own safe time lasts. And the bear, spent by its blow, is open.
    const slip = async (digit) => {
      await ground(digit);
      const t = await ticks();
      const id = await put('bear', 7);
      let w = null, s1 = null;
      for (let i = 0; i < 1500 && !w; i += 2) { await step(2); w = await firstOf('windup', t, `e.id === ${id}`); }
      // Pressed with the blow six hundredths of a second off: the body has hardly moved.
      for (let i = 0; i < 400 && w && (await evaluate(`${S}.time.now`)) < w.lands - 0.06; i++) await step(1);
      await tap('KeyX');
      for (let i = 0; i < 200 && !s1; i++) { await step(1); s1 = await firstOf('strike', t, `e.id === ${id}`); }
      const slipped = (await told('combat:slipped', t)).length, dodges = await told('controls:dodge', t), took = (await warned(t)).taken, t1 = (await ticks()) + 1;
      return { id, t, t1, w, s1, slipped, dodges, took };
    };
    const second = async (r) => {
      // The same bear's next blow, and no key pressed.
      let s2 = null;
      for (let i = 0; i < 2400 && !s2; i += 2) { await step(2); s2 = await firstOf('strike', r.t1, `e.id === ${r.id}`); }
      await step(20);
      return { s2, w: await warned(r.t1) };
    };
    const told2 = (r, n) => `1 ${n} paid for (safe ${r.dodges[0]?.safe} s); the blow landed: ${r.s1?.lands}, turned by the dodge: ${r.slipped}, ${Math.round(r.took)} taken`;

    const wz = await slip(3);
    // The wizard has rolled back up the slope from it, to where a swell of the ground stands
    // between its hand and the bear's middle: the bolt is sent at what can be seen of the bear.
    const before = (await seen(wz.id)).hp;
    const over = () => evaluate(`(() => { const S = ${S}, a = S.player.middle(), m = S.combat.middle(S.combat.of(S.life.byId.get(${wz.id}))); let least = 99;
      for (let i = 1; i < 12; i++) { const k = i / 12; least = Math.min(least, a[1] + (m[1] - a[1]) * k - S.terrain.height(a[0] + (m[0] - a[0]) * k, a[2] + (m[2] - a[2]) * k)); } return least; })()`);
    await step(50);
    const sighted = await sight(wz.id), clear = await over();
    await click();
    const open2 = await until('hit', wz.t1, 200, `e.mine && e.target === ${wz.id}`, 2);
    await kit.shot('combat-bear-open');
    const wz2 = await second(wz), bolt = await check('c.ATTACKS.wizard.damage');
    claim('X as the bear\'s paw comes down on the wizard: the blow is dealt while the roll is still safe, and finds nothing', wz.dodges.length === 1 && wz.dodges[0].form === 'wizard' && wz.s1 && !wz.s1.lands && wz.slipped === 1 && wz.took === 0, told2(wz, 'roll'));
    kit.control('the same bear\'s next blow, and the wizard only stands: it lands', !!wz2.s2?.lands && wz2.w.hurt.length >= 1 && wz2.w.unwarned === 0, `the blow landed: ${wz2.s2?.lands}, ${Math.round(wz2.w.taken)} taken`);
    claim('a bolt at the bear, spent by the blow it has just struck, takes half as much again as a bolt does', !!open2 && open2.open > 1 && open2.dealt > bolt * 1.35, `${Math.round(open2?.dealt)} dealt (a bolt is ${bolt}); thrown from ${r1(sighted.far)} m, ${r1(sighted.yaw)} across and ${r1(sighted.up)} up off the middle of the picture, the straight line to its middle ${r1(clear)} m clear of the ground`);
    const hs = await slip(2), hs2 = await second(hs);
    claim('X as the paw comes down on the horse: it springs, and the blow finds nothing', hs.dodges.length === 1 && hs.dodges[0].form === 'horse' && hs.s1 && !hs.s1.lands && hs.slipped === 1 && hs.took === 0, told2(hs, 'spring'));
    kit.control('the same bear\'s next blow, and the horse only stands: it lands', !!hs2.s2?.lands && hs2.w.hurt.length >= 1, `the blow landed: ${hs2.s2?.lands}, ${Math.round(hs2.w.taken)} taken`);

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
        // X is the roll, and safe for 0.42 s: pressed as the stoop arrives it is still safe when
        // the blow comes; pressed a full roll too soon, the safe moment is spent before it.
        if ((how === 'roll' && e.phase === 'stoop' && e.far < 15 && !rolled) || (how === 'early' && e.phase === 'stoop' && e.far < 46 && !rolled)) { await tap('KeyX'); rolled = true; if (how === 'roll') { await step(4); await kit.shot('combat-eagle-rolled'); } }
        strike = await firstOf('strike', t);
      }
      if (how === 'cruise') await kit.shot('combat-eagle-strikes');
      await step(30);
      return { id, wind, strike, rolled, w: await warned(t), slipped: (await told('combat:slipped', t)).length, dodges: (await told('controls:dodge', t)).length, safe: await evaluate(`${U}.tracks.controls.check.TUNE.SAFE.bird`) };
    };
    const cruise = await sortie('cruise'), roll = await sortie('roll'), early = await sortie('early');
    claim('an eagle sent at a bird that flies straight on: it cries its warning, stoops, and strikes', !!cruise.wind && cruise.strike?.lands && cruise.w.hurt.length === 1 && cruise.w.least >= 0.9, `warned ${r1(cruise.w.least)} s before it struck, ${Math.round(cruise.w.taken)} taken`);
    claim('the same eagle, and the bird rolls (X) as the stoop arrives: the blow comes while the roll is still safe, and finds nothing', roll.rolled && roll.dodges === 1 && roll.strike && !roll.strike.lands && roll.slipped === 1 && roll.w.hurt.length === 0, `1 roll paid for; the blow landed: ${roll.strike?.lands}, slipped: ${roll.slipped}, ${Math.round(roll.w.taken)} taken`);
    kit.control('the same roll made too soon (X when the stoop is still 46 m off): its safe moment is spent before the blow, and the eagle strikes', early.rolled && early.dodges === 1 && early.strike?.lands && early.slipped === 0 && early.w.hurt.length === 1, `safe for ${early.safe} s; the blow landed: ${early.strike?.lands}, ${Math.round(early.w.taken)} taken`);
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

  // ------------------------------------------------------------------------------------------
  // A hand on the keys and the mouse that fights. On foot the mouse turns the eyes: a headless
  // browser will not hold the pointer, so the eyes are turned as tools/unbound/controls.mjs turns
  // them, by the left button pressed, drawn across and let go (which is also a press of the
  // attack, so it is done while the bolt is still coming back to the hand when it can be). On
  // hooves the keys ask a way relative to the eyes, which come round behind the run; on the wing
  // A and D bank and W and S pitch. It reads where things are, as eyes do, and touches nothing
  // but the keys and the mouse.
  const bot = { held: new Set(), out: false };
  const hands = async (want) => {
    for (const k of [...bot.held]) if (!want.has(k)) { await kit.key(k, false); bot.held.delete(k); }
    for (const k of want) if (!bot.held.has(k)) { await kit.key(k, true); bot.held.add(k); }
  };
  // What the hand sees: itself, every foe, and the animals it was told to fight (which may not have noticed it yet).
  const sense = (ids = []) => evaluate(`(() => { const S = ${S}, c = ${C}, p = S.player, b = p.body(), m = p.middle(), k = c.kit, foes = c.foes, f = p.feet();
    for (const id of ${JSON.stringify(ids)}) { const a = S.life.byId.get(id); if (a && a.alive && !a.gone && !foes.some((o) => o.id === id)) foes.push({ id, sp: a.sp, phase: 'calm', move: '', t: 0, lands: 0, far: Math.hypot(a.x - f[0], a.z - f[2]), x: a.x, y: a.y, z: a.z, hp: S.combat.of(a)?.hp ?? 1 }); }
    const eye = p.aim(10).dir;
    return { form: p.form, hp: p.hp, alive: p.alive, x: m[0], y: m[1], z: m[2], yaw: b.heading ?? b.yaw, look: Math.atan2(eye[0], -eye[2]), eyes: S.game.traveller.look.yaw, wind: p.wind, pitch: b.pitch ?? 0, speed: b.speed ?? 0, clear: p.clear(), now: S.time.now, tick: S.time.ticks,
      foes, cool: k.cooling, ward: k.ward, rush: k.rush, rivals: c.rivals.filter((r) => r.alive) }; })()`);
  // One beat of the hand: what it holds and what it presses, for what it sees. `skill`: it wards and rolls too.
  const act = async (s, skill) => {
    const want = new Set();
    const marks = [...s.foes.filter((f) => f.hp > 0), ...s.rivals.map((r) => ({ ...r, id: -1, sp: 'rival', phase: r.mode, far: Math.hypot(r.x - s.x, r.z - s.z), lands: r.lands ?? 0 }))];
    const live = marks.filter((f) => f.phase !== 'flee'), all = live.length ? live : marks;
    if (!all.length || !s.alive) return hands(want);
    const d3 = (f) => Math.hypot(f.x - s.x, f.y - s.y, f.z - s.z), flat = (f) => Math.hypot(f.x - s.x, f.z - s.z);
    const brg = (f) => wrap(Math.atan2(f.x - s.x, -(f.z - s.z)) - s.yaw);
    const t = all.reduce((a, b) => (d3(a) < d3(b) ? a : b)), far = flat(t);
    // `eyed`: how far the mark is off the picture (where a bolt goes). `asked`: off the eyes themselves.
    const eyed = wrap(Math.atan2(t.x - s.x, -(t.z - s.z)) - s.look), asked = wrap(Math.atan2(t.x - s.x, -(t.z - s.z)) - s.eyes), off = s.form === 'wizard' ? eyed : brg(t);
    const coming = (f) => (f.phase === 'windup' || f.phase === 'tell') && f.lands - s.now < 0.2 && f.lands - s.now > -0.04;
    // An eagle is struck at when it is in reach: as it comes in, and as it beats away.
    const reachable = (f) => f.sp !== 'eagle' || d3(f) < 9;
    if (s.form === 'wizard') {
      const warding = skill && s.ward.energy > 0.25 && all.some((f) => (f.sp === 'eagle' ? f.phase === 'stoop' && d3(f) < 20 : f.sp === 'rival' ? (f.phase === 'tell' || f.phase === 'cast') && f.lands - s.now < 0.12 && f.lands - s.now > -0.6 : coming(f) && f.far < 7));
      // The eyes are brought onto the mark with the mouse. Not while the ward is up (the button
      // is the bolt's), and while the bolt is in the hand only when it would go wide anyway.
      if (Math.abs(asked) > 0.05 && !warding && !s.ward.on && (s.cool.attack > 0.26 || Math.abs(eyed) > 0.22)) await drag(asked);
      if (warding) want.add('KeyY');
      else if (s.ward.on) { /* let it go first */ }
      else if (s.cool.heavy === 0 && all.some((f) => f.far < 4.5 && Math.abs(f.y - s.y) < 4)) await tap('KeyG');
      // At a rival it throws while the rival is throwing or spent: one that is only walking may turn a bolt back.
      else if (s.cool.attack === 0 && Math.abs(eyed) < 0.22 && Math.abs(asked) < 0.22 && d3(t) < 66 && (t.sp !== 'rival' || t.phase === 'cast' || t.phase === 'rest')) await click();
      if (far > 55 && Math.abs(asked) < 0.5) want.add('KeyW');
    } else if (s.form === 'horse') {
      // The keys ask a way relative to the eyes, and the eyes come round behind the run: the
      // nearest of the eight ways the keys can ask is held. A horse that is asked to go only goes
      // faster, so the hand lets go in time to be standing when it gets there, and stands to
      // strike. (The eagle is waited for: it comes to the horse.)
      const facing = Math.abs(off) < 0.7, close = t.far < 3.6, waits = t.sp === 'eagle' && t.phase !== 'recover';
      const behind = all.find((f) => f.far < 4.2 && Math.abs(brg(f)) > 2.2 && reachable(f));
      if (behind && s.cool.special === 0) await tap('KeyY');
      else if (s.cool.heavy === 0 && !s.rush && far > 12 && far < 40 && Math.abs(off) < 0.25 && Math.abs(asked) < 0.4 && !waits) await tap('KeyG');
      else if (s.cool.attack === 0 && skill && t.sp === 'eagle' && t.phase === 'stoop' && d3(t) < 11 && Math.abs(off) < 0.8) await click();
      else if (s.cool.attack === 0 && close && facing && reachable(t)) await click();
      if (!s.rush && !waits && !(close && facing)) {
        const stop = 2.4 + (s.speed * s.speed) / 14;
        if (far > stop || (close && !facing && s.speed < 3)) {
          const w = Math.abs(asked);
          if (w < 1.18) want.add('KeyW'); else if (w > 1.96) want.add('KeyS');
          if (w > 0.39 && w < 2.75) want.add(asked > 0 ? 'KeyD' : 'KeyA');
          if (far > 30 && w < 0.4 && Math.abs(off) < 0.4) want.add('ShiftLeft');
        }
      }
    } else if (s.form === 'bird') {
      const air = t.sp === 'eagle' || (t.sp === 'rival' && t.y - s.y > -12);
      // The roll is the dodge (X), and safe for under half a second: it is made as the stoop arrives, not before.
      if (skill && s.wind >= 0.3 && all.some((f) => f.sp === 'eagle' && f.phase === 'stoop' && d3(f) < 16)) await tap('KeyX');
      // Over what walks it flies on a way before it turns back: a turn begun at once only circles.
      if (!air) { if (bot.out && far > 95) bot.out = false; else if (!bot.out && far < 20) bot.out = true; }
      const turn = !air && bot.out ? 0 : off;
      if (turn > 0.07) want.add('KeyD'); else if (turn < -0.07) want.add('KeyA');
      const elev = air ? Math.atan2(t.y - s.y, Math.max(far, 1)) : lim((t.y + 20 - s.y) * 0.03, -0.45, 0.45);
      if (s.pitch < elev - 0.06) want.add('KeyW'); else if (s.pitch > elev + 0.06) want.add('KeyS');
      if (s.cool.attack === 0 && Math.abs(off) < 0.5 && (air ? d3(t) < 42 && Math.abs(s.pitch - elev) < 0.5 : far < 40 && far > 4)) await click();
      else if (s.cool.special === 0 && Math.abs(off) < 0.7 && d3(t) < 75) await tap('KeyY');
      else if (!air && s.cool.heavy === 0 && far < 15 && s.clear < 32) await tap('KeyG');
    }
    return hands(want);
  };
  // A fight to its end: until `over` says so, the player falls, or the seconds run out.
  // The player whole and standing again, however the last fight ended, and nothing forbidden to come at them.
  const risen = async () => { for (let i = 0; i < 200 && !(await evaluate(`(() => { const p = ${S}.player; return p.alive && p.fallen === null; })()`)); i++) await step(12); await step(6 * 120); await quiet(); };
  const fight = async ({ over, ids = [], skill = false, most = 100, shot = null }) => {
    const t = await ticks(), began = await evaluate(`${S}.time.now`);
    bot.out = false;
    let s = await sense(ids), first = null, shots = 0;
    for (let i = 0; i < most * 20; i++) {
      s = await sense(ids);
      first = first ?? ((await told('hit', t, 'e.mine')).length || (await told('windup', t)).length ? s.now : null);
      if ((await told('fallen', t)).length || await over(s)) break;
      await act(s, skill);
      await step(6);
      if (process.env.COMBAT_DEBUG && i % 10 === 0) console.log(`      ${r1(s.now - began)} s  hp ${Math.round(s.hp)}  clear ${r1(s.clear)}  ${[...s.foes, ...s.rivals.map((r) => ({ sp: 'rival', phase: r.mode, far: Math.hypot(r.x - s.x, r.z - s.z), y: r.y, hp: r.hp }))].map((f) => `${f.sp}:${f.phase} far ${Math.round(f.far)} dy ${Math.round(f.y - s.y)} hp ${Math.round(f.hp)}`).join(' | ')}  v ${Math.round(s.speed)} body ${r1(wrap(Math.atan2((s.foes[0]?.x ?? 0) - s.x, -((s.foes[0]?.z ?? 0) - s.z)) - s.yaw))} eye ${r1(wrap(Math.atan2((s.foes[0]?.x ?? 0) - s.x, -((s.foes[0]?.z ?? 0) - s.z)) - s.look))} asked ${r1(wrap(Math.atan2((s.foes[0]?.x ?? 0) - s.x, -((s.foes[0]?.z ?? 0) - s.z)) - s.eyes))} wind ${r1(s.wind)}  cool ${r1(s.cool.attack)}/${r1(s.cool.heavy)}/${r1(s.cool.special)} held ${[...bot.held].join('+')}`);
      if (shot && first !== null && shots < shot.length && s.now - first > shot[shots].at) { await kit.shot(shot[shots].name); shots++; }
    }
    await hands(new Set());
    const w = await warned(t), mineHits = await mine(t);
    const seized = (await told('hurt', t, `e.kind === 'seized' && ['wolf', 'bear', 'eagle'].includes(e.what)`)).length;
    if (process.env.COMBAT_DEBUG) console.log(`      blows: ${mineHits.map((h) => `${h.move ?? h.kind} ${Math.round(h.dealt)}${h.open > 1 ? ' open' : ''}${h.air ? ' air' : ''}`).join(', ')}`);
    return { time: s.now - began, fought: first === null ? 0 : s.now - first, taken: (await told('hurt', t)).reduce((a, h) => a + h.dealt, 0), struck: (await told('hurt', t, `e.kind !== 'seized'`)).reduce((a, h) => a + h.dealt, 0), hardest: Math.max(0, ...(await told('hurt', t)).map((h) => h.dealt)), unwarned: w.unwarned + seized, seized, fell: (await told('fallen', t)).length > 0, hp: s.hp,
      dealt: mineHits.reduce((a, h) => a + h.dealt, 0), kills: (await told('death', t, `e.mine && ${JSON.stringify(ids)}.includes(e.id)`)).length, seizedBy: (await told('hurt', t, `e.kind === 'seized'`)).map((e) => e.what).join(','), broke: (await told('combat:broke', t)).length, sky: (await told('combat:sky', t)).length, frozen: await evaluate('__frozen'), t };
  };
  // Dead: told so on the bus. (An animal that has only wandered out of the world is not beaten.)
  const dead = (ids) => async () => { const d = (await told('death', 0)).map((e) => e.id); return ids.every((id) => d.includes(id)); };
  // Dead, or broken and running: a pack that has fled is beaten.
  const beaten = (ids) => async (s) => { const d = (await told('death', 0)).map((e) => e.id); return ids.every((id) => d.includes(id) || s.foes.find((f) => f.id === id)?.phase === 'flee') && ids.some((id) => d.includes(id)); };
  const eagleAt = (ahead = 150, up = 40) => evaluate(`(() => { const S = ${S}, m = S.player.middle(), b = S.player.body(), h = b.heading ?? b.yaw, c = S.life.spawn('eagle', m[0] + Math.sin(h + 0.5) * ${ahead}, m[2] - Math.cos(h + 0.5) * ${ahead}, { size: 1, hunger: 0.9 }); c.y = c.py = c.alt = m[1] + ${up}; ${C}.send(c.id); return c.id; })()`);

  // ------------------------------------------------------------------------------------------
  if (want('table')) {
    console.log('  Fights, each body against each foe, by a hand on the keys');
    await open();
    const FORMS = [['wizard', 3], ['horse', 2], ['bird', 1]];
    const FOES = {
      wolf: async (far) => [await put('wolf', far)],
      'three wolves': async (far) => [await put('wolf', far, -5), await put('wolf', far + 3, 0), await put('wolf', far, 5)],
      bear: async (far) => [await put('bear', far)],
      eagle: async () => [await eagleAt()],
    };
    const rows = [];
    const pick = (env, v) => !process.env[env] || process.env[env].split(',').includes(v);
    for (const [form, digit] of FORMS) {
      for (const [name, make] of Object.entries(FOES)) {
        for (const skill of [false, true]) {
          if (!pick('COMBAT_FORMS', form) || !pick('COMBAT_FOES', name.replace(' ', '-'))) continue;
          await risen();
          if (form === 'bird') { await quiet(); await wing(name === 'eagle' ? 70 : 30, 42); } else await ground(digit);
          await evaluate('__frozen = 0');
          const as = (await kit.me()).form;
          if (as !== form) { rows.push({ form, name, skill, won: false, wrong: as, fought: 0, taken: 0, unwarned: 0 }); console.log(`    TABLE ${form} ${name}: the body was a ${as}`); continue; }
          const ids = await make(form === 'bird' ? 150 : 28);
          const shot = !skill && ((form === 'wizard' && name === 'three wolves') || (form === 'horse' && name === 'bear') || (form === 'bird' && name === 'eagle')) ? [{ at: 2.5, name: `combat-fight-${form}-${name.replace(' ', '-')}` }] : null;
          const r = await fight({ over: name === 'three wolves' ? beaten(ids) : dead(ids), ids, skill, shot, most: 130 });
          const won = !r.fell && (name === 'three wolves' ? r.broke >= 1 || r.kills === 3 : await dead(ids)());
          rows.push({ form, name, skill, won, ...r });
          console.log(`    TABLE ${form.padEnd(6)} ${name.padEnd(12)} ${skill ? 'wards/rolls' : 'plain hand '} ${won ? 'won ' : r.fell ? 'FELL' : 'none'} in ${r1(r.fought).toFixed(1).padStart(5)} s  taken ${String(Math.round(r.taken)).padStart(3)}  dealt ${String(Math.round(r.dealt)).padStart(3)}  kills ${r.kills}  unwarned ${r.unwarned}${r.seizedBy ? ` (seized by ${r.seizedBy})` : ''}  freezes ${r.frozen}${r.broke ? '  pack broke' : ''}${r.sky ? `  sky answered ${r.sky}` : ''}`);
        }
      }
    }
    const plain = rows.filter((r) => !r.skill), by = (form) => plain.filter((r) => r.form === form);
    for (const [form] of FORMS) {
      const mine2 = by(form), wins = mine2.filter((r) => r.won);
      claim(`the ${form}, by a plain hand: it kills a wolf, a pack of three and a bear, and they hurt it`, ['wolf', 'three wolves', 'bear'].every((n) => mine2.find((r) => r.name === n)?.won) && mine2.some((r) => r.struck > 0), mine2.map((r) => `${r.name}: ${r.won ? `${r1(r.fought)} s` : r.fell ? 'fell' : 'not killed'}, ${Math.round(r.taken)} taken`).join('; '));
      void wins;
    }
    // The bounds are of the fights that are hard for every body: the pack, the bear, the eagle.
    // (A lone wolf dies to any body in a breath: the bird's one pass spends its feather storm and a rake on it.)
    const hard = plain.filter((r) => (r.name === 'three wolves' || r.name === 'bear') && r.won), times = hard.map((r) => r.fought);
    claim('no body is useless: each beats a pack and a bear by a plain hand, none in more than two minutes', hard.length === 6 && Math.max(...times) <= 120, `slowest ${r1(Math.max(...times))} s (${hard.map((r) => `${r.form} ${r.name} ${r1(r.fought)} s`).join(', ')})`);
    const bears = plain.filter((r) => r.name === 'bear'), cost = FORMS.map(([form]) => [form, by(form).filter((r) => r.name !== 'wolf').reduce((a, r) => a + r.struck, 0)]);
    claim('and none makes it nothing: a bear takes every body at least 5 seconds, and each body is hurt by its foes (30 or more in all) across its pack, its bear and its eagle', bears.length === 3 && bears.every((r) => r.fought >= 5) && cost.every(([, n]) => n >= 30), `bear: ${bears.map((r) => `${r.form} ${r1(r.fought)} s`).join(', ')}; taken from foes: ${cost.map(([f, n]) => `${f} ${Math.round(n)}`).join(', ')}`);
    claim('the bird kills an eagle, and the eagle hurts the bird', !!plain.find((r) => r.form === 'bird' && r.name === 'eagle')?.won && plain.find((r) => r.form === 'bird' && r.name === 'eagle').struck > 0, `${r1(plain.find((r) => r.form === 'bird' && r.name === 'eagle').fought)} s, ${Math.round(plain.find((r) => r.form === 'bird' && r.name === 'eagle').struck)} taken from it`);
    claim('in all of it, nothing hurt the player that had not warned 0.4 s before', rows.every((r) => r.unwarned === 0), `${rows.reduce((a, r) => a + r.unwarned, 0)} unwarned blows in ${rows.length} fights`);
    const packs = rows.filter((r) => r.name === 'three wolves' && r.won);
    claim('a pack of three that loses two breaks, and the last of it runs', packs.length >= 5 && packs.every((r) => (r.broke >= 1 && r.kills === 2) || r.kills === 3), packs.map((r) => `${r.form}: ${r.kills} killed, broke ${r.broke}`).join('; '));
    const skilled = rows.filter((r) => r.skill), better = skilled.filter((r) => { const p = plain.find((o) => o.form === r.form && o.name === r.name); return r.taken < p.taken; }).length;
    kit.control('a hand that also wards (the wizard) and rolls (the bird) takes less in those fights than one that does not', rows.filter((r) => r.skill && r.form !== 'horse').reduce((a, r) => a + r.taken, 0) < plain.filter((r) => r.form !== 'horse').reduce((a, r) => a + r.taken, 0), `plain: ${Math.round(plain.filter((r) => r.form !== 'horse').reduce((a, r) => a + r.taken, 0))} taken in all; warding and rolling: ${Math.round(rows.filter((r) => r.skill && r.form !== 'horse').reduce((a, r) => a + r.taken, 0))} (less in ${better} fights)`);
    errors('the fights');
  }

  // ------------------------------------------------------------------------------------------
  if (want('hold')) {
    console.log('  What holds the world still');
    await open();
    await ground(3);
    // A bear is big enough that its death holds the world. Killed three ways: by no one (a
    // storm, a fall) far off, by no one near by, and by the player's own blow from far off.
    const kill = (far, mine) => evaluate(`(() => { const S = ${S}, f = S.player.feet(), c = S.life.spawn('bear', f[0] + ${far}, f[2], { size: 1, hunger: 0.4 }), cc = S.combat.adopt(c), was = __frozen;
      const done = S.combat.damage(cc, { amount: 1e5, kind: 'storm', quiet: true${mine ? ', by: S.player.combatant' : ''} });
      return { killed: done.killed, held: __frozen - was, ticks: S.time.held, far: ${far}, big: cc.maxHp }; })()`);
    const farOff = await kill(300, false);
    await step(40);
    const near = await kill(30, false);
    await step(40);
    const own = await kill(300, true);
    await step(40);
    claim('a bear killed 300 m off by no one (a storm, a fall) does not hold the world still', farOff.killed && farOff.held === 0 && farOff.ticks === 0, `killed: ${farOff.killed}, the world held ${farOff.held} times`);
    kit.control('the same death 30 m from the player holds it', near.killed && near.held === 1 && near.ticks > 0, `held ${near.held} time, ${near.ticks} ticks`);
    kit.control('and so does the same death 300 m off when it is the player\'s own blow', own.killed && own.held === 1 && own.ticks > 0, `held ${own.held} time, ${own.ticks} ticks`);
    errors('the hold');
  }

  // ------------------------------------------------------------------------------------------
  if (want('hud')) {
    console.log('  What the screen says');
    await open();
    const hud = () => evaluate(`(() => { const el = document.querySelector('#unbound-hud'); return { text: el ? el.innerText.replace(/\\s+/g, ' ') : '', ...${C}.hud }; })()`);
    const health = (h) => Number(/ON (?:FOOT|HOOVES|THE WING)\s+(\d+)/i.exec(h.text)?.[1] ?? NaN);
    const names = {};
    for (const [digit, form] of [[2, 'horse'], [1, 'bird'], [3, 'wizard']]) {
      if (form === 'bird') { await quiet(); await wing(30); } else await ground(digit);
      names[form] = (await hud()).moves.join(' | ');
    }
    claim('each body is shown its own three moves', new Set(Object.values(names)).size === 3 && /Bolt/.test(names.wizard) && /Hooves/.test(names.horse) && /Talons/.test(names.bird), Object.entries(names).map(([k, v]) => `${k}: ${v}`).join('; '));
    await ground(3);
    const calm = await hud();
    let t0 = await ticks();
    const wolf = await put('wolf', 14);
    await step(2);
    await click();
    await until('hit', t0, 200, `e.mine && e.target === ${wolf}`, 2);
    await step(6);
    const struck = await hud(), its = await seen(wolf);
    await until('windup', t0, 1500);
    await step(36);
    const warning = await hud();
    await kit.shot('combat-hud-warning');
    await until('hurt', t0, 400, 'true', 2);
    await step(8);
    const hurt = await hud(), me = await kit.me();
    await kit.shot('combat-hud-hurt');
    claim('the player\'s health is on the screen, and falls when a wolf bites', health(calm) === 100 && health(hurt) === Math.round(me.hp) && me.hp < 100, `${health(calm)} before, ${health(hurt)} after the bite (the player has ${Math.round(me.hp)})`);
    claim('the foe that was struck is shown by name with its health, and marked over its head', /wolf/i.test(struck.foe?.name ?? '') && struck.marks >= 1 && its.health < 1, `'${struck.foe?.name}', ${struck.marks} mark over the world, its health ${its.health.toFixed(2)}`);
    kit.control('with no foe near, no foe is shown', calm.foe === null && calm.marks === 0, `foe: ${JSON.stringify(calm.foe)}, ${calm.marks} marks`);
    claim('while it winds up the screen says so', warning.foe?.tag === 'strike' || /about to strike/i.test(warning.text), `tag '${warning.foe?.tag}'`);
    kit.control('and did not say so before it wound up', struck.foe?.tag !== 'strike', `tag '${struck.foe?.tag}'`);
    errors('the screen');
  }

  // ------------------------------------------------------------------------------------------
  if (want('director')) {
    console.log('  The director');
    // A stepped page that did not ask: nothing is sent.
    await open();
    await ground(3);
    await step(30 * 120);
    const unasked = await check('({ on: c.director.on, state: c.director.state, sent: c.director.sent.length, foes: c.foes.length })'), noOmen = (await told('combat:omen', 0)).length;
    // Asked for: calm, an omen, a fight, calm. (The world's own hunters are taken away first: a
    // pack that lives by where the page opens comes for whoever stands there, and the director
    // sends nothing while they have the player.)
    await open('&fights=1');
    await kit.stand(); await step(20); await quiet(); await body(3);
    const D = await check('c.DIRECTOR'), on = await check('c.director.on');
    const before = await check('({ state: c.director.state, foes: c.foes.length })');
    const omen = await until('combat:omen', 0, 40 * 120, 'true', 12);
    const atOmen = await check('({ state: c.director.state, sent: c.director.sent.length, say: c.hud.banner })');
    await step(120);
    await kit.shot('combat-omen');
    const begun = await until('combat:fight', 0, 8 * 120, 'true', 4);
    const sent = await check('c.director.sent');
    const hp0 = (await kit.me()).hp;
    const r = await fight({ over: async () => (await told('combat:calm', 0)).length > 0, skill: true, most: 120, shot: [{ at: 4, name: 'combat-director-fight' }] });
    const calmed = await firstOf('combat:calm', 0), after = await check('({ state: c.director.state, won: c.director.won, next: c.director.next })');
    const t1 = await ticks();
    await step(Math.round((D.calm[0] - 1) * 120));
    const soon = (await told('combat:omen', t1)).length;
    const next = await until('combat:omen', t1, 40 * 120, 'true', 12);
    await check('c.director.end()');
    // The third fight is another wizard: sent the same way, an omen first.
    await quiet();
    const tw = await ticks();
    await check('c.director.force(2)');
    const wOmen = await check('({ state: c.director.state, say: c.director.wave?.say, rivals: c.rivals.length })');
    await until('combat:fight', tw, 8 * 120, 'true', 4);
    const wThere = await check('({ state: c.director.state, total: c.director.total, rivals: c.rivals.map((r) => r.name) })');
    await step(60);
    await kit.shot('combat-director-wizard');
    await check('c.director.end()');
    const wGone = await check('c.rivals.length');
    claim('the third fight is another wizard: said in an omen with none there yet, then one stands there, and taken away when the fight is ended', wOmen.state === 'omen' && wOmen.rivals === 0 && wThere.state === 'fight' && wThere.total === 1 && wThere.rivals.length === 1 && wGone === 0, `'${wOmen.say}' with ${wOmen.rivals} there; then ${wThere.rivals.join(', ') || 'none'}; ${wGone} after`);
    claim('asked for on a stepped page (?fights=1): calm, then an omen said and shown before anything stands there, then the fight', on && before.state === 'calm' && !!omen && atOmen.state === 'omen' && atOmen.sent === 0 && !!begun && begun.now - omen.now >= D.omen - 0.05 && sent.length === 3, `calm ${r1(omen?.now ?? 0)} s, then '${atOmen.say}' for ${r1((begun?.now ?? 0) - (omen?.now ?? 0))} s with ${atOmen.sent} sent, then ${sent.length} wolves`);
    claim('the fight is won by a hand on the keys, and then it is calm again for a while before the next omen', !!calmed && calmed.won === true && after.state === 'calm' && after.won === 1 && soon === 0 && !!next, `won in ${r1(r.fought)} s with ${Math.round(r.taken)} taken (health ${Math.round(hp0)} to ${Math.round(r.hp)}); no omen in the next ${D.calm[0] - 1} s; the next came ${next ? r1((next.tick - t1) / 120) : '?'} s after`);
    kit.control('a stepped page that did not ask is sent nothing in thirty seconds', !unasked.on && unasked.state === 'calm' && unasked.sent === 0 && noOmen === 0, `on: ${unasked.on}, ${noOmen} omens, ${unasked.sent} sent`);
    errors('the director');
  }

  // ------------------------------------------------------------------------------------------
  if (want('rival')) {
    console.log('  A rival wizard');
    await open();
    const ahead = (far) => evaluate(`(() => { const S = ${S}, b = S.player.body(), h = b.heading ?? b.yaw, f = S.player.feet(); return [f[0] + Math.sin(h) * ${far}, f[2] - Math.cos(h) * ${far}]; })()`);
    // It is drawn with a model of its own: wait for that before it is looked at.
    await ground(3);
    let at = await ahead(17);
    let t0 = await ticks();
    const id = await check(`c.rival(${at[0]}, ${at[1]})`);
    for (let i = 0; i < 40 && !(await check('c.rivalsReady')); i++) { await kit.waitFor?.(`${C}.rivalsReady`, 'the rival\'s model', 4000).catch(() => null); await step(2); }
    let shot = false, most = 0;
    for (let i = 0; i < 14 * 120; i += 6) {
      await step(6);
      const r = (await check('c.rivals'))[0];
      if (!r) break;
      if (!shot && r.mode === 'tell' && i > 120) { await step(40); await kit.shot('combat-rival-tells'); shot = true; }
      if ((await kit.me()).hp < 35) break;
    }
    const tells = await told('combat:tell', t0), hurts = (await told('hurt', t0)).filter((h) => String(h.by).startsWith('rival'));
    const gaps = hurts.map((h) => { const w = tells.filter((o) => o.now <= h.now).pop(); return w ? h.now - w.now : 0; });
    most = Math.max(0, ...hurts.map((h) => h.dealt));
    const stood = await check('c.rivals[0]'), ready = await check('c.rivalsReady');
    claim('a rival wizard stands against a wizard who only stands: it shows each cast before it lets it go, and its casts hurt', id !== null && tells.length >= 2 && hurts.length >= 1 && Math.min(...gaps) >= 0.4, `${tells.length} casts shown (${[...new Set(tells.map((o) => o.cast))].join(', ')}); ${hurts.length} blows landed for ${hurts.map((h) => Math.round(h.dealt)).join(', ')}, the soonest ${r1(Math.min(...gaps))} s after it was shown`);
    claim('nothing of a rival\'s takes more than a third of the player\'s health in one touch', hurts.length >= 1 && most <= 34, `the hardest took ${Math.round(most)}`);
    claim('it is drawn: a model of its own, loaded', ready === true && !!stood, `ready: ${ready}; it is ${stood?.form}, '${stood?.name}', health ${Math.round(stood?.hp ?? 0)} of ${Math.round(stood?.maxHp ?? 0)}`);
    // A hand on the keys against it: the wizard's, which wards, must win. The rest are printed
    // when asked for (COMBAT_RIVAL_FIGHTS=1): the wizard's plain hand, the horse's, the bird's.
    await check('c.clear()');
    const duels = {};
    for (const [form, digit, skill] of [['wizard', 3, true], ['wizard', 3, false], ['horse', 2, true], ['bird', 1, true]]) {
      if ((form !== 'wizard' || !skill) && !process.env.COMBAT_RIVAL_FIGHTS) continue;
      await risen();
      if (form === 'bird') { await quiet(); await wing(30, 42); } else await ground(digit);
      at = await ahead(form === 'bird' ? 120 : 20);
      await check(`c.rival(${at[0]}, ${at[1]})`);
      const r = await fight({ over: async (s) => s.rivals.length === 0, skill, most: 120, shot: form === 'wizard' && skill ? [{ at: 3, name: 'combat-rival-fight' }] : null });
      const left = (await check('c.rivals')).filter((o) => o.alive).length;
      if (skill) duels[form] = { ...r, won: !r.fell && left === 0 };
      console.log(`    TABLE ${form.padEnd(6)} rival        ${skill ? 'wards/rolls' : 'plain hand '} ${!r.fell && left === 0 ? 'won ' : r.fell ? 'FELL' : 'none'} in ${r1(r.fought).toFixed(1).padStart(5)} s  taken ${String(Math.round(r.taken)).padStart(3)}  dealt ${String(Math.round(r.dealt)).padStart(3)}  hardest blow taken ${Math.round(r.hardest)}`);
      await check('c.clear()');
    }
    claim('the wizard beats a rival wizard, by a hand on the keys that wards; it is hurt doing it, and by no one touch for more than a third of its health', duels.wizard.won && duels.wizard.taken > 0 && duels.wizard.fought >= 4 && duels.wizard.hardest <= 34, `${r1(duels.wizard.fought)} s, ${Math.round(duels.wizard.dealt)} dealt, ${Math.round(duels.wizard.taken)} taken, the hardest touch ${Math.round(duels.wizard.hardest)}${duels.wizard.fell ? ', and fell' : ''}`);
    errors('the rival on foot');
    // It takes wing after a bird, and on the wing too a cast is shown before it is let go.
    // (A page of its own, so that it is the same whatever was fought before it.)
    await open();
    await quiet(); await wing(40, 42);
    at = await ahead(90);
    await check(`c.rival(${at[0]}, ${at[1]})`);
    t0 = await ticks();
    let flown = null;
    for (let i = 0; i < 30 * 20; i++) {
      await step(6);
      const r = (await check('c.rivals'))[0];
      if (!r || (await kit.me()).hp < 40) break;
      if (r.form === 'bird' && flown === null) flown = (await ticks() - t0) / 120;
      const p = await kit.me();
      // It flies on and weaves a little: a second and a half to one hand, the same to the other.
      await kit.key('KeyD', i % 60 < 15); await kit.key('KeyA', i % 60 >= 30 && i % 60 < 45);
      await kit.key('KeyW', p.clear < 30); await kit.key('KeyS', p.clear > 60);
    }
    for (const k of ['KeyD', 'KeyA', 'KeyW', 'KeyS']) await kit.key(k, false);
    const airTells = (await told('combat:tell', t0)).filter((o) => o.cast === 'talons' || o.cast === 'feathers'), airHurts = (await told('hurt', t0)).filter((h) => String(h.by).startsWith('rival'));
    const shownBefore = (e) => { const w = airTells.filter((o) => o.now <= e.now).pop(); return w ? e.now - w.now : 0; };
    const letGo = (await told('rmove', t0, `e.phase === 'swing'`)).filter((e) => e.move === 'Talons' || e.move === 'Feather storm'), goGaps = letGo.map(shownBefore), airGaps = airHurts.map(shownBefore);
    claim('it takes wing after a bird, and on the wing too it shows each cast at least 0.4 s before it lets it go', flown !== null && airTells.length >= 1 && letGo.length >= 1 && goGaps.every((g) => g >= 0.4) && airGaps.every((g) => g >= 0.4) && Math.max(0, ...airHurts.map((h) => h.dealt)) <= 34, `on the wing ${flown === null ? 'never' : `after ${r1(flown)} s`}; ${airTells.length} casts shown (${[...new Set(airTells.map((o) => o.cast))].join(', ')}), ${letGo.length} let go, the soonest ${letGo.length ? r1(Math.min(...goGaps)) : '?'} s after it was shown; ${airHurts.length} landed${airHurts.length ? ` for ${airHurts.map((h) => Math.round(h.dealt)).join(', ')}` : ''}`);
    await check('c.clear()');
    kit.control('with no rival made there is none, and nothing of one is told', (await check('c.rivals.length')) === 0, `${await check('c.rivals.length')} rivals`);
    errors('the rival');
  }
};
