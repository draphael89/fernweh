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
    const c = l.spawn('${sp}', x, z, { size: ${size}, hunger: 0.4 }); c.heading = h + Math.PI; ${S}.combat.reach(x, z, 4); return c.id; })()`);
  const seen = (id) => evaluate(`(() => { const l = ${S}.life, c = l.creatures.find((o) => o.id === ${id}); if (!c) return null; const cc = ${S}.combat.of(c), f = ${S}.player.feet();
    return { alive: c.alive && !c.gone, health: c.health, hp: cc ? cc.hp : c.health * 60, maxHp: cc?.maxHp ?? 0, x: c.x, y: c.y, z: c.z, far: Math.hypot(c.x - f[0], c.z - f[2]), up: ${S}.combat.flight(c)?.h ?? 0, state: c.state, anim: c.anim }; })()`);
  const body = async (digit, wait = 30) => { await tap(`Digit${digit}`); await step(wait); };
  const ground = async (digit) => { await kit.stand(); await step(20); await quiet(); await body(digit); };
  const press = (x = 640, y = 360) => mouse('mousePressed', x, y, 'left', 1);
  const release = (x = 640, y = 360) => mouse('mouseReleased', x, y, 'left', 0);
  // The bird put on the wing over the open ground, level.
  const wing = async (up, speed = 45, at = PLAIN) => { await kit.wing(at, up, speed); await step(2); if ((await kit.me()).form !== 'bird') await body(1, 2); await kit.wing(at, up, speed); await step(2); };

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

  void [told, ticks, seen, r1];
};
