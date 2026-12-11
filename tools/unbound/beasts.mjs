// Track 6, the beasts: the dragon, judged in the running game on seed 42 with the keys and the
// mouse themselves (docs/unbound.md, docs/unbound/beasts.md).
//   npm run check:unbound -- --only beasts
//
// The page's own handles set a scene (the player stood here, the dragon put there and told what
// to do next, its health set low before the blow that is judged) and read what happened. What is
// judged is never done through them: the wounds are dealt with the left button, the fire is fled
// with the keys, and what the dragon does to the player is its own. Times are simulation ticks
// (120 to a second), never the wall clock. Each claim stands beside a control that must come out
// the other way.
import { measure, FLAT_MOST } from './beasts/voice.mjs';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const WARNING = 0.5;      // s: the owner's rule for this beast. Nothing of it hurts sooner after its warning.

export default async (kit) => {
  const { evaluate, tap, click, step, key, claim, control, S, U } = kit;
  const B = `${U}.tracks.beasts.check`;
  const from = kit.logs.length;
  await kit.open('seed=42&quality=1&time=11&unbound=1');
  await step(30);
  if (!claim('the beasts track is there, with its dragon', await evaluate(`!!(${U}.tracks.beasts && ${B} && ${B}.DRAGON)`), 'tracks.beasts.check')) return;
  const D = await evaluate(`${B}.DRAGON`);
  const dragon = () => evaluate(`${B}.state`);
  const whole = () => evaluate(`${S}.player.heal(1e6), true`);
  const last = () => evaluate(`${U}.tracks.combat.check.last`);
  const hp = () => evaluate(`${B}.hp`);
  // Sent home between scenes, so that only what a scene asks of it is done.
  const rest = () => evaluate(`${B}.mind.dismiss('check', true), true`);
  // Every animal near taken away: a bolt is bent toward whatever is nearest the middle of the picture.
  const alone = (r = 260) => evaluate(`(() => { const l = __fernweh.debug.living.life, f = ${S}.player.feet(); let n = 0; for (const c of [...l.creatures]) if (!c.gone && Math.hypot(c.x - f[0], c.z - f[2]) < ${r}) { l.remove(c); n++; } return n; })()`);

  // ---- the first minutes: it is in the world before anything is asked of it
  const first = await evaluate(`(() => { const s = ${B}.state, f = ${S}.player.feet(), b = ${B}.beat, l = ${B}.lair; return { mode: s.mode, far: Math.hypot(s.pos[0] - f[0], s.pos[2] - f[2]), over: s.over, beat: b ? Math.hypot(b.x - f[0], b.z - f[2]) : null, lair: Math.hypot(l.x - f[0], l.z - f[2]), parts: ${B}.parts.length, foes: ${S}.combat.all().filter((c) => c.kind === 'dragon').length }; })()`);
  claim('it lives in the world from the first tick: at peace over its beat, near the place you wake, and a combatant like any other', first.mode === 'roost' && first.far < 2200 && first.foes >= 12, `${first.mode}, ${Math.round(first.far)} m off and ${Math.round(first.over)} m up; its summit ${Math.round(first.lair)} m off; ${first.foes} bodies of it in S.combat`);

  // ---- a level place to fight on
  await kit.stand(); await step(30);
  const flat = await evaluate(`(() => { const t = ${S}.terrain, f = ${S}.player.feet(); let best = null;
    for (let i = -7; i <= 7; i++) for (let j = -7; j <= 7; j++) {
      const x = f[0] + i * 45, z = f[2] + j * 45, h = t.height(x, z);
      if (h < 4 || t.wet(x, z) || t.held(x, z, 220).length) continue;
      let worst = 0;
      for (const r of [20, 45, 80]) for (let a = 0; a < 8; a++) worst = Math.max(worst, Math.abs(t.height(x + Math.sin(a * 0.785) * r, z + Math.cos(a * 0.785) * r) - h) / Math.sqrt(r / 20));
      if (!best || worst < best.worst) best = { x, z, h, worst };
    }
    return best; })()`);
  if (!claim('a level place clear of held ground is found to fight on', !!flat && flat.worst < 6, flat ? `${Math.round(flat.x)}, ${Math.round(flat.z)}: within ${r1(flat.worst)} m of level` : 'none')) return;
  const HOME = { x: flat.x, z: flat.z, heading: 0 };
  await kit.stand(HOME); await step(30);
  await alone();
  await rest();

  // What happened, as the mode tells it: a listener that only writes down. A hurt of the dragon's
  // is set beside the warning of the attack it came from, and is in time only inside what that
  // warning covers.
  await evaluate(`(() => {
    const S = ${S}, NAME = ${JSON.stringify(D.name)}, ev = window.__beast = [], lastOf = {};
    const OF = { bite: ['bite'], tail: ['tail'], fire: ['breath', 'strafe'], swoop: ['swoop'], blast: ['slam', 'crash'] };
    const put = (name, e) => ev.push({ name, tick: S.time.ticks, ...e });
    S.bus.on('beasts:windup', (e) => { lastOf[e.attack] = { tick: S.time.ticks, warn: e.warn }; put('windup', { attack: e.attack, warn: e.warn }); });
    S.bus.on('beasts:open', (e) => put('open', { attack: e.attack }));
    for (const n of ['slam', 'crashed', 'falling', 'death', 'staggered', 'hit']) S.bus.on('beasts:' + n, (e) => put(n, { part: e?.part, dealt: e?.dealt, kind: e?.kind ?? null, by: e?.by ? (e.by === S.player.combatant ? 'player' : e.by.kind) : null }));
    // The fight's own words (docs/unbound/controls.md), which the eye and a dodge read of any foe.
    S.bus.on('windup', (e) => { if (e.c?.kind === 'dragon') put('fight-windup', { attack: e.attack, lands: e.lands, now: S.time.now, known: !!S.combat.of(e.c) }); });
    S.bus.on('strike', (e) => { if (e.c?.kind === 'dragon') put('fight-strike', { attack: e.attack }); });
    S.bus.on('controls:dodge', (e) => put('dodge', { form: e.form, safe: e.safe }));
    S.bus.on('hurt', (e) => {
      if (e.hit.name !== NAME && e.hit.by?.kind !== 'dragon') return;
      let w = null;
      for (const k of OF[e.hit.kind] ?? []) if (lastOf[k] && (!w || lastOf[k].tick > w.tick)) w = { ...lastOf[k], attack: k };
      const since = w ? S.time.ticks - w.tick : null;
      put('hurt', { kind: e.hit.kind, dealt: e.dealt, of: w?.attack ?? null, since, covered: w ? since <= (w.warn + 6) * 120 : false });
    });
    for (const n of ['fallen', 'respawn']) S.bus.on(n, () => put(n, {}));
    return true;
  })()`);
  const told = (name, since = 0) => evaluate(`__beast.filter((e) => e.name === '${name}' && e.tick >= ${since})`);
  const ticks = () => evaluate(`${S}.time.ticks`);
  // The dragon d metres ahead of the player, `up` over the ground there (or at a height given), turned to face them.
  // (`bearing`: round to the player's side instead, by so much of a turn to the right.)
  const put = (d, up, act, { turn = Math.PI, y = null, bearing = 0 } = {}) => evaluate(`(() => { const S = ${S}, b = __fernweh.debug.traveller.body(), h = (b.heading ?? b.yaw) + ${bearing}, f = S.player.feet(); const x = f[0] + Math.sin(h) * ${d}, z = f[2] - Math.cos(h) * ${d}; return ${B}.place({ x, y: ${y === null ? `Math.max(S.terrain.height(x, z), 0) + ${up}` : y}, z, yaw: h + ${turn} }, '${act}'); })()`);
  const wizard = async (at = HOME) => { await kit.stand(at); await step(10); await tap('Digit3'); await step(40); await whole(); };

  const quietBefore = (await told('fight-windup')).length + (await told('fight-strike')).length;
  // A blow of the judge's own, in its name and with no warning: the measure must see that.
  await wizard();
  await evaluate(`(() => { const S = ${S}; S.combat.damage(S.player.combatant, { amount: 1, kind: 'bite', name: ${JSON.stringify(D.name)} }); return true; })()`);
  const forged = (await told('hurt'))[0];
  const forgedAt = forged?.tick ?? -1;
  control('a bite in its name that no warning came before is seen as unwarned by the measure used below', !!forged && forged.since === null && !forged.covered, forged ? `${forged.dealt} taken, warning: ${forged.of ?? 'none'}` : 'the blow was not seen at all');
  await whole();

  // ---- it is drawn
  console.log('  It is drawn');
  await put(48, 16, 'circle', { turn: Math.PI / 2 });
  await step(2);
  const seen = await evaluate(`(async () => {
    const check = ${B};
    const read = (url) => new Promise((done) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); done(g.getImageData(0, 0, c.width, c.height)); }; i.src = url; });
    const shot = (hidden) => { check.hide(hidden); return read(__fernweh.capture(8)); };
    const differ = (p, q) => { let n = 0, red = 0; for (let k = 0; k < p.data.length; k += 4) { if (Math.abs(p.data[k] - q.data[k]) + Math.abs(p.data[k + 1] - q.data[k + 1]) + Math.abs(p.data[k + 2] - q.data[k + 2]) > 70) { n++; if (p.data[k] > p.data[k + 2] + 12) red++; } } return { n, red }; };
    // Each pair of the same picture is taken back to back: only what the game itself moves between two pictures is in them.
    const with1 = await shot(false), with2 = await shot(false), without1 = await shot(true), without2 = await shot(true);
    check.hide(false);
    return { size: [with1.width, with1.height], shown: differ(with2, without1), again: differ(with1, without2), still: differ(without1, without2), same: differ(with1, with2), far: Math.hypot(check.state.pos[0] - ${S}.player.feet()[0], check.state.pos[2] - ${S}.player.feet()[2]) };
  })()`);
  await kit.shot('beasts-drawn');
  const px = seen.size[0] * seen.size[1];
  claim('the dragon is drawn: the picture with it and the picture without it differ where it is', seen.shown.n > px * 0.01 && seen.again.n > px * 0.01 && seen.shown.red > seen.shown.n * 0.5, `${seen.shown.n} of ${px} pixels are its own at ${Math.round(seen.far)} m (${Math.round(100 * seen.shown.red / Math.max(1, seen.shown.n))}% of them warmer than what was behind)`);
  control('two pictures with it taken away differ in next to nothing, and so do two with it there', seen.still.n < seen.shown.n * 0.1 && seen.same.n < seen.shown.n * 0.1, `${seen.still.n} pixels without it, ${seen.same.n} with it, against ${seen.shown.n} that are its own`);
  await rest();

  // ---- every attack is announced
  console.log('  Every attack is announced before it can hurt');
  const gaps = {};
  // The eye (docs/unbound/controls.md): what it has framed, how much of the lean it asks, and how far off the dragon's body is over the ground.
  const EYE = `(() => { const k = ${U}.tracks.controls.check, c = ${B}.parts.find((p) => p.group === 'body'), f = ${S}.player.feet(); return { framed: k.framed, give: k.give, off: c ? Math.hypot(c.at[0] - f[0], c.at[2] - f[2]) : null }; })()`;
  // One attack: the scene set, then the ticks from its warning to the first tick it could hurt,
  // and to the first hurt if the player stood there for it.
  async function attack(name, { d, up, act = name, opens = name, most = 600, turn = Math.PI, into = null }) {
    await wizard();
    const t0 = await ticks();
    if (into) await evaluate(into); else await put(d, up, act, { turn });
    let w = null, o = null;
    // What the controls' eye holds (track 3's own handle), before the warning and at every look between it and the blow.
    const eye = { before: await evaluate(EYE), looks: 0, held: 0, winding: 0, far: null, give: 0 };
    for (let i = 0; i < most && !o; i += 6) {
      await step(6);
      w ??= (await told('windup', t0)).find((e) => e.attack === name) ?? null;
      if (w) o = (await told(opens === 'slam' ? 'slam' : opens === 'crash' ? 'crashed' : 'open', w.tick)).find((e) => opens === 'slam' || opens === 'crash' || e.attack === opens) ?? null;
      if (w && !o) {
        const e = await evaluate(EYE);
        eye.looks++;
        eye.far ??= e.off;
        if (e.framed?.kind === 'dragon') { eye.held++; eye.give = Math.max(eye.give, e.give); if (e.framed.winding) eye.winding++; }
      }
    }
    await step(140);
    const hurt = w ? (await told('hurt', w.tick)).find((e) => e.of === name) ?? null : null;
    gaps[name] = { warn: w?.warn ?? null, at: w?.tick ?? null, open: w && o ? o.tick - w.tick : null, hurt: w && hurt ? hurt.tick - w.tick : null, dealt: hurt?.dealt ?? 0, eye };
    await rest();
    return gaps[name];
  }
  await attack('bite', { d: 32, up: 14 });
  await attack('tail', { d: 24, up: 14 });
  await attack('breath', { d: 60, up: 14, opens: 'fire' });
  await attack('strafe', { d: 320, up: 120, opens: 'fire', most: 3000 });
  await attack('swoop', { d: 200, up: 120, opens: 'swoop', most: 2400 });
  await attack('slam', { d: 70, up: 30, opens: 'slam', into: `(() => { const S = ${S}, f = S.player.feet(); ${B}.place({ x: f[0] + 70, y: S.terrain.height(f[0] + 70, f[2]) + 30, z: f[2], yaw: -Math.PI / 2 }, 'circle'); return ${B}.mind.stagger(); })()` });
  // ---- struck down: how it lies on the ground that is there, and how it gets up off it
  // (measured here, claimed below with the other rows of the ground). A second body, posed from
  // the same state but neither laid to the ground nor propped off it, is the control of both.
  await evaluate(`(async () => {
    const P = await import('/src/render/dragon-pose.js'), H = await import('/src/render/hero-mesh.js');
    const bare = P.makeDragon(H.parseHero(await (await fetch('/assets/dragon.hero')).arrayBuffer()).header), t = ${S}.terrain;
    const ground = (x, z) => Math.max(t.height(x, z), 0);
    // (layDragon is asked once so the bare body knows what height the lying pose means for each part.)
    window.__bare = () => { const st = ${B}.mind.state(); P.layDragon(bare, st, ground); P.poseDragon(bare, st); return P.dragonGround(bare, st, ground); };
    return true;
  })()`);
  const down = { lay: null, bare: null, leg: Infinity, legAt: '', bareLeg: Infinity, looks: 0 };
  {
    await wizard();
    await evaluate(`(() => { const S = ${S}, f = S.player.feet(); ${B}.place({ x: f[0] + 70, y: S.terrain.height(f[0] + 70, f[2]) + 30, z: f[2], yaw: -Math.PI / 2 }, 'circle'); return ${B}.mind.stagger(); })()`);
    for (let i = 0; i < 1800; i += 3) {
      await step(3);
      const s = await dragon();
      if (s.act !== 'down') { if (down.looks) break; continue; }
      if (s.phase === 'lie' && s.time > 3 && !down.lay) {
        down.lay = { ...(await evaluate(`${B}.onGround`)), laid: s.lay };
        down.bare = await evaluate('window.__bare()');
        claim('the exposed dragon has a visible down cue', s.exposed && await evaluate(`/down/i.test(document.querySelector('#unbound-beast').innerText)`));
      }
      if (s.phase === 'rise' || s.phase === 'up') {
        const g = await evaluate(`${B}.onGround`), b = await evaluate('window.__bare()');
        down.looks++;
        if (g.leg < down.leg) { down.leg = g.leg; down.legAt = `${r1(s.time)} s into ${s.clip}`; }
        down.bareLeg = Math.min(down.bareLeg, b.leg);
      }
    }
    await rest();
  }

  for (const name of ['bite', 'tail', 'breath', 'strafe', 'swoop', 'slam']) {
    const g = gaps[name];
    claim(`its ${name} is announced at least ${WARNING} s before it can hurt`, g.open !== null && g.open >= WARNING * 120 && (g.hurt === null || g.hurt >= g.open), g.open === null ? `no warning and opening seen (${JSON.stringify(g)})` : `${r2(g.open / 120)} s from the warning to the first tick it could hurt${g.hurt === null ? '' : `; it took ${r1(g.dealt)} from a wizard who stood there, ${r2(g.hurt / 120)} s after the warning`}`);
  }
  // The eye on foot. Its warnings go out as the fight's `windup`, and the controls' eye leans to
  // whatever is winding up within its reach (SOFT.far, over the ground, to the body's middle) and
  // in front of the look. Nothing of the dragon's turns the eye on foot: this is track 3's doing.
  {
    const reach = await evaluate(`${U}.tracks.controls.check.TUNE.SOFT.far`);
    const said = (n) => { const e = gaps[n].eye; return `${n} from ${e.far === null ? '?' : Math.round(e.far)} m: ${e.winding} of ${e.looks} looks`; };
    const inside = ['bite', 'tail'].filter((n) => gaps[n].eye.far !== null && gaps[n].eye.far < reach), outside = ['breath', 'strafe', 'swoop', 'slam'].filter((n) => !(gaps[n].eye.far < reach));
    claim('on foot the eye frames it as it winds up to bite and to swing its tail: held as the one winding up at every look from the warning to the blow', inside.length === 2 && inside.every((n) => gaps[n].eye.looks >= 8 && gaps[n].eye.winding === gaps[n].eye.looks && gaps[n].eye.give > 0.5),
      `${['bite', 'tail'].map(said).join('; ')}; the lean asked ${r2(Math.min(...['bite', 'tail'].map((n) => gaps[n].eye.give)))} of its most; the eye reaches ${reach} m`);
    control('before the warning the eye held nothing as winding up', ['bite', 'tail'].every((n) => !gaps[n].eye.before.framed?.winding), ['bite', 'tail'].map((n) => `${n}: ${gaps[n].eye.before.framed ? `${gaps[n].eye.before.framed.kind}, winding ${gaps[n].eye.before.framed.winding}` : 'nothing framed'}`).join('; '));
    control(`and from beyond the eye's ${reach} m it frames nothing of it, though the warning was sent (asked of track 3, docs/unbound/beasts.md)`, outside.length >= 2 && outside.every((n) => gaps[n].eye.winding === 0), outside.map(said).join('; '));
  }
  // The dodge (X, docs/unbound/controls.md) is safe for a third of a second: pressed in the
  // warning, a little before the jaws can close, it is not bitten. Nothing of the dragon's knows
  // of the dodge: its bite goes through combat.damage(), which the dodge's safety turns away.
  {
    await wizard();
    const t0 = await ticks();
    await put(32, 14, 'bite');
    let w = null;
    for (let i = 0; i < 600 && !w; i += 2) { await step(2); w = (await told('windup', t0)).find((e) => e.attack === 'bite') ?? null; }
    const press = w ? w.tick + Math.round(w.warn * 120) - 10 : 0;
    const before = await kit.me();
    if (w) { await step(Math.max(0, press - (await ticks()))); await tap('KeyX'); await step(150); }
    const dodged = (await told('dodge', t0))[0] ?? null, bitten = w ? (await told('hurt', w.tick)).filter((e) => e.of === 'bite') : [], after = await kit.me();
    const opened = w ? (await told('open', w.tick)).find((e) => e.attack === 'bite') ?? null : null;
    claim('X pressed in the warning of its bite: the jaws close and take nothing', !!w && !!dodged && !!opened && bitten.length === 0 && after.hp === before.hp,
      w ? `X ${r2((press - w.tick) / 120)} s after the warning, ${dodged ? `safe ${r2(dodged.safe)} s` : 'no dodge made'}; the bite opened ${opened ? r2((opened.tick - w.tick) / 120) : '?'} s after it; health ${Math.round(before.hp)} to ${Math.round(after.hp)}, moved ${r1(Math.hypot(after.x - before.x, after.z - before.z))} m` : 'no bite came');
    control('the same bite waited for with no key is not escaped', gaps.bite.dealt > 0, `${r1(gaps.bite.dealt)} taken`);
    await rest();
  }
  // Its voice: the cry before the fire is part of the warning. It is its own (src/unbound/beasts/voice.js),
  // asked for at the tick the breath is warned of and over as the fire comes; and what it puts
  // out is written by the game's own sound into a file's worth of numbers and measured, since
  // a page stepped by hand makes no sound to listen to.
  {
    const cries = await evaluate(`${B}.cries`), g = gaps.breath;
    const before = cries.find((c) => c.name === 'fire' && c.tick === g.at) ?? null;
    claim('its own cry goes up at the warning of its breath, and is over as the fire comes', !!before && g.open !== null && before.seconds * 120 <= g.open + 12 && before.seconds >= WARNING,
      before ? `asked for at the tick of the warning, ${r2(before.seconds)} s long, from ${Math.round(before.distance)} m; the fire could first hurt ${r2(g.open / 120)} s after` : `none at tick ${g.at}: ${cries.map((c) => `${c.name}@${c.tick}`).join(' ')}`);
    const FAR = 60, fire = await measure(evaluate, 'fire', { how: { distance: FAR } }), roar = await measure(evaluate, 'roar', { how: { distance: FAR } }), none = await measure(evaluate, '');
    const mid = (m) => (m.bands ? m.bands[1] + m.bands[2] : 0), pc = (v) => `${Math.round(v * 100)}%`;
    claim(`written out by the game's sound from ${FAR} m, that cry is heard, late by the distance, not flattened, with its weight where a small speaker has it`,
      fire.made && fire.onset !== null && Math.abs(fire.onset - FAR / 343) < 0.03 && fire.peak > 0.2 && fire.peak < 1 && fire.bareFlatRun <= FLAT_MOST && mid(fire) >= 0.6,
      `first heard ${r2(fire.onset ?? -1)} s after it is made (${r2(FAR / 343)} s is the distance), peak ${r2(fire.peak)}, ${fire.bareFlatRun} samples at its top (a flattened wave holds more than ${FLAT_MOST}); under 60 Hz ${pc(fire.bands?.[0] ?? 0)}, 60 to 300 ${pc(fire.bands?.[1] ?? 0)}, 300 to 2000 ${pc(fire.bands?.[2] ?? 0)}, over ${pc(fire.bands?.[3] ?? 0)}`);
    claim('the breath drawn in rises through it to the moment of the fire: its top end grows many times over from its first third to its last', fire.rise >= 8, `${r1(fire.rise)} times as much of it over 1500 Hz at its end as at its start`);
    control('its plain roar does not rise so, and with nothing asked for nothing is heard', roar.made && roar.rise < 4 && none.onset === null && none.peak < 0.001, `the roar ${r1(roar.rise)} times; a take with nothing asked: peak ${none.peak}`);
  }
  claim('the bite, the tail and the breath each hurt a wizard who stands and waits for them', gaps.bite.dealt > 0 && gaps.tail.dealt > 0 && gaps.breath.dealt > 0, `bite ${r1(gaps.bite.dealt)} (it says ${D.bite.damage}), tail ${r1(gaps.tail.dealt)} (${D.tail.damage}), a tick of fire ${r1(gaps.breath.dealt)} (${D.fire.dps * D.fire.every})`);

  // ---- the fire: stood in, and left
  console.log('  Its fire');
  // The cells of the land's own fire map, black or alight, within 110 m of the player.
  const charred = () => evaluate(`(() => { const fire = ${S}.game.living.fire, f = ${S}.player.feet(); let n = 0; for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) { const k = fire.index(f[0] + i * 8, f[2] + j * 8); if (k >= 0 && fire.state[k]) n++; } return n; })()`);
  const stats = () => evaluate(`({ ...${B}.stats })`);
  async function breath(flee) {
    await wizard();
    const t0 = await ticks(), black0 = await charred(), s0 = await stats(), me0 = await kit.me();
    // It is put to their left, so that the way they face is the way out of its line.
    await put(60, 14, 'breath', { bearing: -Math.PI / 2 });
    let w = null, fled = null;
    for (let i = 0; i < 560; i += 2) {
      await step(2);
      w ??= (await told('windup', t0)).find((e) => e.attack === 'breath') ?? null;
      // A third of a second to see it, then they run: across the line of it.
      if (flee && w && fled === null && (await ticks()) - w.tick >= 40) { fled = await ticks(); for (const c of flee) await key(c, true); }
    }
    if (flee) for (const c of flee) await key(c, false);
    const hurts = w ? (await told('hurt', w.tick)).filter((e) => e.kind === 'fire') : [], me1 = await kit.me(), s1 = await stats();
    // (The land is counted from where they stood, not from where they ran to.)
    await kit.stand(HOME); await step(4);
    const out = { warned: !!w, hurts: hurts.length, taken: hurts.reduce((sum, e) => sum + e.dealt, 0), moved: Math.hypot(me1.x - me0.x, me1.z - me0.z), black: (await charred()) - black0, burns: s1.burns - s0.burns, spared: s1.spared - s0.spared, fledAfter: fled === null || !w ? null : (fled - w.tick) / 120 };
    await rest();
    return out;
  }
  const stood = await breath(null);
  claim('the fire hurts a wizard who stands in it', stood.warned && stood.hurts >= 2 && stood.taken >= D.fire.dps * D.fire.every * 2 - 0.5, `${stood.hurts} ticks of fire, ${r1(stood.taken)} taken in all`);
  const ran = await breath(['KeyW', 'ShiftLeft']);
  control('the same fire misses a wizard who ran out of its line after the warning (W and Shift)', ran.warned && ran.hurts === 0 && ran.moved > 6, `${ran.hurts} ticks of fire; they ran ${r1(ran.moved)} m, from ${r2(ran.fledAfter)} s after the warning`);
  claim('where the fire met open ground the ground is black', stood.black > 0 && stood.burns > 0, `${stood.black} cells of the land charred or alight, ${stood.burns} burns`);

  // ---- held ground
  console.log('  Held ground');
  const guards = await evaluate(`import('/src/world/edits.js').then((m) => { const sp = __fernweh.debug.traveller.body(); return m.edits.guarded([sp.x - 4500, sp.z - 4500, sp.x + 4500, sp.z + 4500]).filter((g) => !g.above && g.r >= 90).map((g) => ({ kind: g.kind, id: g.id, r: g.r, x: (g.a[0] + g.b[0]) / 2, z: (g.a[1] + g.b[1]) / 2 })); })`);
  let place = null;
  for (const g of guards) {
    await kit.stand({ x: g.x, z: g.z, heading: 0 }); await step(10);
    const me = await kit.me();
    if (Math.hypot(me.x - g.x, me.z - g.z) < 30 && (await evaluate(`__fernweh.debug.traveller.form`)) === 'human' && me.y > 3) { place = g; break; }
  }
  if (claim('a held place on dry land is found to stand in', !!place, place ? `${place.kind} ${place.id}, held for ${place.r} m` : `${guards.length} guards, none on dry land`)) {
    const AT = { x: place.x, z: place.z, heading: 0 };
    await kit.stand(AT); await step(20);
    await alone();
    await tap('Digit3'); await step(40); await whole();
    const t0 = await ticks(), black0 = await charred(), s0 = await stats(), trees0 = await evaluate(`${S}.game.plants.stats.trees`);
    await put(60, 14, 'breath');
    await step(560);
    const s1 = await stats(), black = (await charred()) - black0, hurts = (await told('hurt', t0)).filter((e) => e.kind === 'fire');
    claim('held ground is untouched by its fire: nothing there is blackened, lit or felled, though the fire still hurts who stands in it', black === 0 && s1.burns === s0.burns && s1.spared > s0.spared && hurts.length > 0, `${black} cells charred, ${s1.burns - s0.burns} burns, ${s1.spared - s0.spared} times the ground was spared; ${hurts.length} ticks of fire taken by the wizard (trees drawn: ${trees0} before, ${await evaluate(`${S}.game.plants.stats.trees`)} after)`);
    control('the same breath on open ground did blacken it', stood.black > 0 && stood.spared === 0, `${stood.black} cells there, spared ${stood.spared} times`);
    await rest();
  }

  // ---- each body wounds it with its own attack
  console.log('  Each body wounds it');
  await kit.stand(HOME); await step(20);
  await alone();
  // It is set down ahead of the player and stands there, as it does when it has spent itself.
  async function landed(d) {
    await kit.stand(HOME); await step(10);
    await put(d, D.stand, 'spent');
    for (let i = 0; i < 500 && (await dragon()).phase !== 'stand'; i += 20) await step(20);
    const s = await dragon();
    return s.act === 'spent' && s.phase === 'stand' && Math.abs(s.soles - s.ground) < 0.6 ? s : null;
  }
  // the horse
  let s = await landed(60);
  if (claim('set down on level ground it stands on it', !!s, s ? `its soles ${r1(s.soles - s.ground)} m off the ground` : JSON.stringify(await dragon()))) {
    const foot = await evaluate(`(() => { const c = ${B}, at = c.state.pos, legs = c.parts.filter((p) => p.group === 'leg').sort((a, b) => a.at[1] - b.at[1]); const p = legs[0], dx = p.at[0] - at[0], dz = p.at[2] - at[2], l = Math.hypot(dx, dz) || 1; return { x: p.at[0] + dx / l * 4.5, z: p.at[2] + dz / l * 4.5, heading: Math.atan2(-dx, dz), low: p.at[1] - p.r - c.state.ground }; })()`);
    await kit.stand({ x: foot.x + (foot.x - s.pos[0]) * 3, z: foot.z + (foot.z - s.pos[2]) * 3, heading: foot.heading }); await step(10);
    let h0 = await hp();
    await click(); await step(20);
    let saw = await last();
    control('the hooves from out of reach take nothing from it', saw?.form === 'horse' && saw.hits === 0 && (await hp()) === h0, `${saw?.hits} hit, its health ${r1(await hp())}`);
    await kit.stand(foot); await step(10);
    h0 = await hp();
    await step(80);
    control('beside its foot with the button not pressed it loses nothing', (await hp()) === h0, `its health ${r1(await hp())} after 80 ticks`);
    const t0 = await ticks();
    await click(); await step(20);
    saw = await last();
    const hit = (await told('hit', t0))[0];
    const bars = await evaluate(`[...document.querySelectorAll('#unbound-hud .ub-bar.foe')].filter(b => b.getClientRects().length && /great dragon/i.test(b.parentElement.textContent)).map(b => b.closest('[id]').id)`);
    claim('striking the dragon keeps its own health bar and no duplicate', bars.length === 1 && bars[0] === 'unbound-beast', bars.join(', '));
    claim('the horse wounds it with the left button, at its foot', saw?.form === 'horse' && saw.hits >= 1 && (await hp()) < h0 && !!hit && foot.low < 1, `${r1(h0 - await hp())} of its ${D.hp} taken, on the ${hit?.part} (worth ${D.parts[hit?.part]} of a blow); the lowest of it that can be struck is ${r1(foot.low)} m off the ground`);
  }
  await rest();
  // the wizard
  s = await landed(34);
  if (claim('and again, for the wizard', !!s, s ? 'standing' : JSON.stringify(await dragon()))) {
    await tap('Digit3'); await step(40);
    let h0 = await hp();
    await step(40);
    control('with the button not pressed it loses nothing to the wizard', (await hp()) === h0, `its health ${r1(await hp())} after 40 ticks`);
    const t0 = await ticks();
    // The bolt is thrown, not struck (src/unbound/combat/kit.js bolt(), bolts.js): it leaves the hand
    // for whichever of the dragon's bodies is nearest the middle of the picture and flies there at
    // ATTACKS.wizard.speed, so the wound comes some ticks after the button, and no later than the
    // flight to the dragon's own middle would take.
    const speed = await evaluate(`${U}.tracks.combat.check.ATTACKS.wizard.speed`), off = await evaluate(`(() => { const f = ${S}.player.feet(), p = ${B}.state.pos; return Math.hypot(p[0] - f[0], p[2] - f[2]); })()`);
    await click();
    let saw = null;
    for (let i = 0; i < 120 && !((saw = await last())?.form === 'wizard' && saw.hits >= 1); i++) await step(1);
    const hit = (await told('hit', t0))[0], flew = hit ? hit.tick - t0 : null, most = Math.ceil(off / speed * 120) + 8;
    claim('the wizard wounds it with the left button: the bolt is thrown, and lands in the time its flight takes', saw?.form === 'wizard' && saw.hits === 1 && (await hp()) < h0 && !!hit && flew >= 2 && flew <= most,
      `${r1(h0 - await hp())} taken, on the ${hit?.part} (worth ${D.parts[hit?.part]}), ${flew} ticks after the button; the dragon's middle is ${Math.round(off)} m off and a bolt flies ${speed} m a second, so ${most} ticks at most`);
    h0 = await hp();
    await kit.stand({ x: HOME.x, z: HOME.z + 150, heading: 0 }); await step(10);
    await tap('Digit3'); await step(40);
    const reach = await evaluate(`${U}.tracks.combat.check.ATTACKS.wizard.range`);
    await click(); await step(160);
    saw = await last();
    control('a bolt from 180 m off takes nothing from it', saw?.form === 'wizard' && saw.hits === 0 && (await hp()) === h0, `${saw?.hits} hit in 160 ticks (a bolt flies ${reach} m), its health ${r1(await hp())}`);
  }
  await rest();
  // the bird: a pass along its flank, begun out of reach
  const RANGE = await evaluate(`${U}.tracks.combat.check.ATTACKS.bird.range`);
  const near = () => evaluate(`(() => { const p = ${S}.player.middle(); return Math.min(...${B}.parts.map((q) => Math.hypot(q.at[0] - p[0], q.at[1] - p[1], q.at[2] - p[2]) - q.r)); })()`);
  async function pass(setHp) {
    await kit.wing(HOME, 70, 45); await step(60);
    // It hangs in the air ahead, side-on, at the height the bird flies at.
    await put(120, 0, 'hang', { turn: Math.PI / 2, y: (await kit.me()).y });
    if (setHp) await evaluate(`(${B}.hp = ${setHp}, true)`);
    const h0 = await hp(), from = await near();
    await click(); await step(4);
    const far = await last(), hFar = await hp();
    // The bird flies on until its talons can reach, and rakes.
    let n = 0, saw = far, reach = null;
    for (; n < 300 && (await hp()) === h0 && (await evaluate(`${B}.alive`)); n++) {
      await step(2);
      const d = await near();
      if (d < RANGE * 0.8) { reach ??= d; await click(); await step(2); saw = await last(); }
      else if (reach !== null && d > 60) break;
    }
    return { h0, far, hFar, saw, n, from, reach, h1: await hp(), alive: await evaluate(`${B}.alive`) };
  }
  let t0 = await ticks();
  let p = await pass(null);
  control(`the talons from out of reach take nothing from it`, p.far?.form === 'bird' && p.far.hits === 0 && p.hFar === p.h0 && p.from > RANGE * 2, `${p.far?.hits} hit from ${Math.round(p.from)} m (they reach ${RANGE} m)`);
  let hit = (await told('hit', t0))[0];
  claim('the bird wounds it with the left button, on a pass', p.saw?.form === 'bird' && p.saw.hits >= 1 && p.h1 < p.h0 && !!hit, `${r1(p.h0 - p.h1)} taken, on the ${hit?.part} (worth ${D.parts[hit?.part]}), raked from ${r1(p.reach ?? -1)} m`);
  // Wounded, it does not fall.
  await step(240);
  s = await dragon();
  control('with health left it does not die of that, and stays in the air', p.alive && s.alive && s.mode === 'engage' && s.over > 20, `health ${Math.round(s.hp)} of ${D.hp}, ${Math.round(s.over)} m up`);
  await rest();

  // ---- its death
  console.log('  Its death');
  await whole();
  t0 = await ticks();
  p = await pass(30);
  const dying = (await told('windup', t0)).find((e) => e.attack === 'crash');
  claim('it dies when its health is gone, by the bird\'s own talons', !p.alive && p.saw?.killed >= 1 && !!dying, `health ${p.h0} before the blow, ${r1(p.h1)} after; killed: ${p.saw?.killed}`);
  const top = await dragon();
  // How it lies: its lowest part against the ground under that part, and how far under the ground
  // the middle of any part of it is. (Its soles say nothing once it is down on its breast: every
  // part of what can be struck is asked.)
  const lying = () => evaluate(`(() => { const t = ${S}.terrain; let low = Infinity, sunk = Infinity;
    for (const q of ${B}.parts) { const over = q.at[1] - Math.max(t.height(q.at[0], q.at[2]), 0); low = Math.min(low, over - q.r); sunk = Math.min(sunk, over); }
    return { low, sunk }; })()`);
  const onGround = (l) => l.low > -1 && l.low < 1 && l.sunk > 0;
  const aloft = await lying();
  // The player is set down out of the way of it, and watches.
  await kit.stand(HOME); await step(4);
  let low = Infinity, rose = 0, crashed = null, fell = false;
  for (let i = 0; i < 2400 && !crashed; i += 12) {
    await step(12);
    const now = await dragon();
    fell ||= (await told('falling', t0)).length > 0;
    if (fell) { if (now.pos[1] > low + 0.05) rose = Math.max(rose, now.pos[1] - low); low = Math.min(low, now.pos[1]); }
    crashed = (await told('crashed', t0))[0] ?? null;
  }
  claim('it falls, and is never borne up again on the way down', fell && !!crashed && rose === 0, `from ${Math.round(top.over)} m over the ground; ${crashed && dying ? r1((crashed.tick - dying.tick) / 120) : '?'} s from its death to the ground${rose ? `; it rose ${r1(rose)} m` : ''}`);
  claim(`the crash of it is announced at least ${WARNING} s before`, !!crashed && !!dying && crashed.tick - dying.tick >= WARNING * 120, `${crashed && dying ? r1((crashed.tick - dying.tick) / 120) : '?'} s`);
  // The land is known finely only about the player (128 m), so they walk up to it before it is measured:
  // 70 m off, outside what its crash broke.
  let lies = await dragon();
  await kit.stand({ x: lies.pos[0], z: lies.pos[2] + 70, heading: 0 });
  let laid = null;
  for (let i = 0; i < 1200; i += 30) {
    await step(30);
    const now = await dragon();
    laid = await lying();
    const still = Math.hypot(now.pos[0] - lies.pos[0], now.pos[1] - lies.pos[1], now.pos[2] - lies.pos[2]) < 0.01;
    lies = now;
    if (still && onGround(laid) && lies.speed === 0) break;
  }
  await step(240);
  const later = await dragon(), after = await lying();
  await kit.shot('beasts-dead');
  claim('and comes to rest on the ground', lies.mode === 'dead' && !later.alive && onGround(after) && later.speed === 0 && Math.hypot(later.pos[0] - lies.pos[0], later.pos[1] - lies.pos[1], later.pos[2] - lies.pos[2]) < 0.3,
    `its lowest part ${r1(after.low)} m from the ground under it, no part's middle more than ${r1(Math.max(0, -after.sunk))} m under the ground; still for two seconds, ${later.clip}; the player ${Math.round(Math.hypot(later.pos[0] - (await kit.me()).x, later.pos[2] - (await kit.me()).z))} m off`);
  control('hanging in the air it does not pass for lying on the ground', !onGround(aloft), `its lowest part ${r1(aloft.low)} m over the ground`);
  // Laid to the ground that is there (the crater its own crash cut, or the hillside): every bone
  // of its neck, tail, wings and legs ends as high over the ground under it as the lying pose
  // has it over level ground. The bare body is the same pose not laid to anything.
  const fits = await evaluate(`${B}.onGround`), bare = await evaluate('window.__bare()');
  claim('dead, it is laid to the ground that is there: no bone of it under the ground, each as high over it as the pose has it over level ground', fits.low > 0 && fits.off < 0.5,
    `the lowest end of a bone ${r2(fits.low)} m over the ground (${fits.lowest}); the worst ${r2(fits.off)} m from where the pose means it (${fits.worst})`);
  control('the same pose not laid to that ground is not: parts of it are under the ground or well over it', bare.low < 0 || bare.off > 1, `its lowest ${r2(bare.low)} m (${bare.lowest}), its worst ${r2(bare.off)} m off (${bare.worst})`);
  claim('struck down it lies the same way, on the ground that is there', !!down.lay && down.lay.laid === 1 && down.lay.low > 0 && down.lay.off < 0.5,
    down.lay ? `the lowest end of a bone ${r2(down.lay.low)} m over the ground (${down.lay.lowest}); the worst ${r2(down.lay.off)} m from where the pose means it (${down.lay.worst}); not laid, ${r2(down.bare.off)} m (${down.bare.worst})` : 'it never lay');
  claim('and it gets up with its legs on the ground, not in it', down.looks > 20 && down.leg > 0.1, `the lowest a leg bone's end comes to the ground as it gets up and leaves it: ${r2(down.leg)} m over (${down.legAt}), at ${down.looks} looks`);
  control('the same getting up with nothing keeping its legs out of the ground puts them under it', down.bareLeg < -0.3, `${r2(down.bareLeg)} m`);
  const dead = await evaluate(`${S}.combat.all().filter((c) => c.kind === 'dragon' && c.alive).length`);
  claim('dead, nothing of it is left to strike or be struck', dead === 0 && !(await evaluate(`${B}.state.attack`)), `${dead} living bodies of it in S.combat`);

  // ---- O
  console.log('  Called');
  await kit.stand(HOME); await step(10);
  await whole();
  const called0 = await dragon();
  await tap('KeyO'); await step(6);
  const called = await dragon();
  const farOff = Math.hypot(called.pos[0] - HOME.x, called.pos[2] - HOME.z);
  claim('O calls one to the player: another comes, whole, and in the fight', called0.mode === 'dead' && called.alive && called.mode === 'engage' && called.hp === D.hp && farOff <= D.called.from + 40, `${called.mode} ${Math.round(farOff)} m off, health ${Math.round(called.hp)}`);
  let arrived = null;
  for (let i = 0; i < 2400 && !arrived; i += 30) { await step(30); const now = await dragon(); if (now.arrived) arrived = now; }
  claim('and it arrives', !!arrived, arrived ? `${Math.round(Math.hypot(arrived.pos[0] - HOME.x, arrived.pos[2] - HOME.z))} m off, ${r1((arrived.tick - called.tick) / 120)} s after the call` : 'not within 20 s');
  await rest();

  // ---- a cataclysm: nothing of the dragon's knows of the spells, and one wounds it all the same
  console.log('  A cataclysm');
  {
    const SP = `${U}.tracks.spells?.check`;
    const N = await evaluate(`${SP}?.SPELLS?.starfall ?? null`);
    if (claim('the spells track is there, with Starfall on 5', !!N && N.key === 'Digit5', N ? `${N.name}: it never falls nearer than ${N.near} m, ${N.warn} s of warning` : 'no spells track, or no Starfall')) {
      await evaluate(`${B}.reborn(), true`);
      const wait = Math.round((N.warn + N.gap * (N.n - 1) + N.beat + 1.5) * 120);
      const over = (x, z, act = 'hang') => evaluate(`${B}.place({ x: ${x}, y: Math.max(${S}.terrain.height(${x}, ${z}), 0) + 30, z: ${z}, yaw: 0 }, '${act}')`);
      const spellHits = async (since) => (await told('hit', since)).filter((e) => e.kind === 'spell' && e.by === 'player');
      let cast = null, heading = 0, refused = [];
      // Control: the same scene and the same ticks with no key. It hangs where the eye looks, and nothing reaches it.
      for (heading of [0, 1.571, 3.142, 4.712, 0.785, 2.356, 3.927, 5.498]) {
        await wizard({ ...HOME, heading }); await alone(700);
        const there = [HOME.x + Math.sin(heading) * N.near, HOME.z - Math.cos(heading) * N.near];
        await over(there[0], there[1]);
        const c0 = await ticks(), hp0 = await hp();
        await step(wait);
        const idle = { hits: (await told('hit', c0)).length, lost: hp0 - (await hp()) };
        // The cast: 5, with the wizard's eye on the ground ahead. The spell says where it will fall, and the dragon is hung there in the warning.
        await wizard({ ...HOME, heading });
        const t0 = await ticks(), now0 = await evaluate(`${S}.time.now`), acts0 = await evaluate(`${SP}.acts`);
        await tap('Digit5'); await step(3);
        const a = await evaluate(`${SP}.act`);
        if (!a) { refused.push(`${r1(heading)} rad: "${await kit.said()}"`); await rest(); continue; }
        await over(a.at[0], a.at[2]);
        const h0 = await hp();
        await step(wait);
        const hits = await spellHits(t0), clicks = ((await last())?.at ?? -1) >= now0;
        cast = { a, idle, hits, lost: h0 - (await hp()), far: Math.hypot(a.at[0] - HOME.x, a.at[2] - HOME.z), acts: (await evaluate(`${SP}.acts`)) - acts0, clicks, first: hits.length ? hits[0].tick - t0 : null };
        break;
      }
      claim('Starfall, cast with 5 by the wizard at the ground under it, wounds it: through S.blast, with no blow of the hand and no code of the dragon\'s', !!cast && cast.acts === 1 && cast.hits.length >= 1 && cast.lost > 0 && !cast.clicks,
        cast ? `cast ${Math.round(cast.far)} m off; ${cast.hits.length} of its blows reached the dragon (kind "spell", by the caster), ${cast.hits.map((e) => `${Math.round(e.dealt)} on the ${e.part}`).join(', ')}; health down ${Math.round(cast.lost)} of ${D.hp}; the first ${r2(cast.first / 120)} s after the key` : `not cast: ${refused.join('; ')}`);
      control('hung in the same place for as long with no key, nothing reaches it', !!cast && cast.idle.hits === 0 && cast.idle.lost === 0, cast ? `${cast.idle.hits} hits, health down ${r1(cast.idle.lost)} in ${r1(wait / 120)} s` : 'no cast to set it beside');
      claim('and nothing is hurt before the spell\'s own warning is over', !!cast && cast.first >= N.warn * 120 - 2, cast ? `${r2(cast.first / 120)} s, of ${N.warn} s` : '');
      await rest();
    }
  }

  // ---- the fight's own words for its blows
  {
    const mine = await told('windup'), fight = await told('fight-windup'), opens = (await told('open')).length + (await told('slam')).length + (await told('crashed')).length, strikes = await told('fight-strike');
    const late = fight.filter((e) => !(e.lands > e.now + 0.45));
    claim('every warning of its own was also sent as the fight\'s `windup`, with the body it comes from and when it lands, and every blow as its `strike`', mine.length >= 8 && fight.length === mine.length && late.length === 0 && strikes.length === opens,
      `${fight.length} of ${mine.length} warnings, each landing at least ${r2(Math.min(...fight.map((e) => e.lands - e.now)))} s on; ${strikes.length} of ${opens} blows; the eye's own lookup (combat.of) knows the body in ${fight.filter((e) => e.known).length} of them`);
    control('before it had done anything, none had been sent', quietBefore === 0, `${quietBefore} seen before the first scene`);
  }

  // ---- the whole check: nothing of it hurt without its warning
  const all = (await told('hurt')).filter((e) => e.tick !== forgedAt);
  const early = all.filter((e) => !e.covered || e.since < WARNING * 120);
  const least = all.reduce((v, e) => Math.min(v, e.since ?? 0), Infinity);
  claim(`of every hurt it gave in this check, none came without its warning or sooner than ${WARNING} s after it`, all.length >= 6 && early.length === 0, `${all.length} hurts; the soonest ${r2(least / 120)} s after its warning${early.length ? `; unwarned: ${early.map((e) => `${e.kind} at tick ${e.tick} (${e.since})`).join(', ')}` : ''}`);
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
};
