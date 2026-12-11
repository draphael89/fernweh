// Track 3's own check (docs/unbound/controls.md), run by tools/unbound-check.mjs:
//   npm run check:unbound -- --only controls
//   UNBOUND_CONTROLS=a,c npm run check:unbound -- --only controls     (some of its parts: a b c d)
//
// It drives the game with real keys and a real mouse, counts in ticks of the world (120 to the
// second, never the wall clock), and reads what the body did. Beside every claim stands a control
// that must come out the other way: the same measurement with the hands off, or with the thing
// switched off (player.plain: the bodies as they were before this track; check.soft: the framing
// off; the wind made free).
//
// What a real hand cannot do in a headless browser is said where it matters: the pointer cannot be
// held there, so the view is turned by a drag with the left button, which the game also answers.

const QUERY = 'seed=42&quality=1&time=11&unbound=1';
const KEYOF = { bird: 'Digit1', horse: 'Digit2', wizard: 'Digit3' };
const BODIES = ['bird', 'horse', 'wizard'];
const QUARTER = 30;                    // ticks in a quarter of a second
const TURNED = 0.01, MOVED = 0.05;     // radians, metres: this far off the hands-off run is an answer
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const secs = (ticks) => `${(ticks / 120).toFixed(2)} s`;
const PARTS = (process.env.UNBOUND_CONTROLS || 'a,b,c,d').split(',');

export default async (kit) => {
  const { evaluate, step, tap, key, claim, control, S, U, PLAIN } = kit;
  const from = kit.logs.length;
  await kit.open(QUERY);
  await step(30);
  await kit.stand();
  await step(40);
  await kit.clearHunters();

  // What happened, as the mode itself tells it, and what the body is doing, tick by tick: a
  // listener and a reader that only write down. trace(n) moves the world n ticks, one at a time.
  await evaluate(`(() => {
    const S = ${S}, P = S.player, T = __fernweh.debug.traveller, cam = __fernweh.debug.camera, F = __fernweh.debug.flight, K = ${U}.tracks.controls.check;
    const told = [];
    const gapTo = (c) => { const f = P.feet(); return Math.hypot(f[0] - c.x, f[2] - c.z) - P.combatant.radius - Math.max(0.35, c.S.length * 0.36 * (c.size ?? 1)); };
    for (const name of ['windup', 'strike', 'hurt', 'fallen', 'respawn', 'shift', 'attack', 'controls:dodge', 'controls:blink', 'controls:bolt', 'controls:winded', 'controls:leap', 'controls:landed']) {
      S.bus.on(name, (e) => told.push({ name, tick: S.time.ticks, form: e?.form ?? P.form, lands: e?.lands, id: e?.c?.id, sp: e?.foe?.sp, gap: e?.c?.S ? gapTo(e.c) : undefined, fell: e?.fell, what: e?.what, speed: e?.speed, inAir: e?.inAir, hp: P.hp, safe: P.isSafe, wind: P.wind }));
    }
    const yawOf = (f) => Math.atan2(f[0], -f[2]);
    const row = () => {
      const b = P.body(), f = P.feet(), L = T.look, form = P.form, fr = K.framed;
      const body = form === 'wizard' ? P.legs?.man.state : form === 'horse' ? T.walker.state : null;
      return {
        tick: S.time.ticks, form, h: b.heading ?? b.yaw, x: f[0], y: f[1], z: f[2], clear: P.clear(),
        vy: body ? body.vy : Math.sin(F.state.pitch) * F.state.speed, anim: body ? body.anim : null, down: body ? !!body.onGround : false, glide: body?.glide ?? 0,
        hp: P.hp, alive: P.alive, safe: P.isSafe, wind: P.wind, fallen: P.fallen,
        look: L.yaw, tilt: L.pitch, eye: yawOf(cam.forward), lean: cam.lean[0], fov: cam.fov,
        framed: fr ? fr.id : null, winding: !!fr?.winding, give: K.give, engaged: P.engaged, kick: K.kick, dip: K.dip,
        yaw: F.state.yaw, pitch: F.state.pitch, bank: F.state.roll, spin: F.state.spinDir, brake: F.state.brake || 0, air: F.state.speed,
      };
    };
    window.__c = {
      told, row, post: null,
      trace(n) { const out = []; for (let i = 0; i < n; i++) { __fernweh.tick(1); out.push(row()); } return out; },
      // A thing to be fought that stands where it is put: a combatant of the mode's own registry.
      stand(x, z) {
        this.clear();
        this.post = S.combat.add({ id: 'check-post', kind: 'post', name: 'a post', team: 'wild', maxHp: 1e6, radius: 0.6, height: 1.8, x, y: __fernweh.debug.land.heightAt(x, z), z });
        return [x, z];
      },
      clear() { if (this.post) S.combat.remove(this.post); this.post = null; },
      // The post lands a blow on the player (for 1): what has struck you is being fought.
      strike() { S.combat.damage(P.combatant, { amount: 1, by: this.post, kind: 'check' }); },
    };
    return true;
  })()`);
  const T = await evaluate(`(() => { const t = ${U}.tracks; return { ...t.controls.check.TUNE, FOES: t.combat.check.FOES, PLAYER: { fallen: 2.2 } }; })()`);
  const row = () => evaluate('__c.row()');
  const trace = (n) => evaluate(`__c.trace(${n})`);
  const ticks = () => evaluate(`${S}.time.ticks`);
  const told = (name, since = 0) => evaluate(`__c.told.filter((e) => e.name === ${JSON.stringify(name)} && e.tick >= ${since})`);
  const whole = () => evaluate(`${S}.player.heal(1e6), true`);
  const plain = (on) => evaluate(`(${S}.player.plain = ${!!on}, true)`);
  // Hands off until the breath is whole again.
  const rested = async () => { for (let i = 0; i < 40 && (await evaluate(`${S}.player.wind`)) < T.WIND.full - 1e-6; i++) await step(30); };
  // The left button pressed, drawn across the picture and let go: the look turns with it.
  const drag = async (dx, y = 300) => {
    const x0 = dx > 0 ? 160 : 1120, n = Math.ceil(Math.abs(dx) / 80);
    await kit.mouse('mouseMoved', x0, y);
    await kit.mouse('mousePressed', x0, y, 'left', 1);
    for (let i = 1; i <= n; i++) await kit.mouse('mouseMoved', Math.round(x0 + (dx * i) / n), y, 'left', 1);
    await kit.mouse('mouseReleased', x0 + dx, y, 'left', 0);
  };
  // On the ground at the plain, in the body asked for, whole and rested, with no hunters about.
  async function ground(form) {
    await evaluate('__c.clear(), true');
    await kit.stand();
    await step(20);
    await kit.clearHunters();
    if (form === 'bird') { await kit.wing(PLAIN, 2, 30); await step(2); }
    if (form === 'wizard') { await tap('Digit3'); await step(30); }
    await whole();
  }
  // High over the plain, in the body asked for (the horse and the wizard called up there).
  async function sky(form, up = 70, speed = 45) {
    await evaluate('__c.clear(), true');
    await kit.wing(PLAIN, up, speed);
    await step(4);
    if (form !== 'bird') { await tap(KEYOF[form]); await step(12); }
    await whole();
  }

  // -------------------------------------------------------------------------------------------
  // (a) Every change of body answers the hands within a quarter of a second.
  if (PARTS.includes('a')) {
    console.log('  Every change of body answers the hands (D held from the press of the body\'s key)');
    // The change made with a key held or not, and the body's path for n ticks after it.
    const change = async (was, to, where, steer, n = 60, asItWas = false) => {
      await (where === 'air' ? sky(was) : ground(was));
      await plain(asItWas);
      const before = await row();
      for (const code of steer) await key(code, true);
      await tap(KEYOF[to]);
      const tr = await trace(n);
      for (const code of steer) await key(code, false);
      await plain(false);
      return { before, tr };
    };
    // The first tick at which the held run has left the hands-off run's heading or path. The path
    // is judged by how far to one side of it the body is: the air does not blow the same from one
    // run to the next, and a bird a hand's breadth further along its line has not been steered.
    const aside = (a, b) => Math.abs((a.x - b.x) * Math.cos(b.h) + (a.z - b.z) * Math.sin(b.h));
    const answer = (held, off) => {
      const n = Math.min(held.tr.length, off.tr.length);
      for (let i = 0; i < n; i++) {
        const a = held.tr[i], b = off.tr[i], turned = Math.abs(wrap(a.h - b.h)), moved = aside(a, b);
        if (turned > TURNED || moved > MOVED) return { tick: i + 1, turned, moved, clear: a.clear };
      }
      const a = held.tr[n - 1], b = off.tr[n - 1];
      return { tick: null, turned: Math.abs(wrap(a.h - b.h)), moved: aside(a, b), clear: a.clear };
    };
    let slowest = 0;
    for (const where of ['ground', 'air']) for (const was of BODIES) for (const to of BODIES) {
      if (was === to) continue;
      const off = await change(was, to, where, []), again = await change(was, to, where, []), held = await change(was, to, where, ['KeyD']);
      const a = answer(held, off), none = answer(again, off);
      const name = `${was} to ${to}, ${where === 'air' ? 'in mid-air' : 'on the ground'}`;
      slowest = Math.max(slowest, a.tick ?? 999);
      claim(`${name}: the new body answers within a quarter of a second`, held.tr[0].form === to && a.tick !== null && a.tick <= QUARTER && (where !== 'air' || a.clear > 20),
        `${a.tick === null ? 'no answer in 60 ticks' : `tick ${a.tick} (${secs(a.tick)})`}: turned ${r3(a.turned)} rad, ${r2(a.moved)} m to one side of the hands-off path; changed ${r1(held.before.clear)} m up, answered ${r1(a.clear)} m up`);
      control(`${name}: with no key held nothing answers (the same change twice goes the same way)`, none.tick === null, `${none.tick === null ? 'no answer' : `tick ${none.tick}`} in 60 ticks: ${r3(none.turned)} rad and ${r3(none.moved)} m to one side at the end`);
    }
    claim('the slowest of the twelve is inside the quarter second', slowest <= QUARTER, `${slowest} ticks (${secs(slowest)})`);
    // The bodies as they were: a horse or a wizard called up in the air was not steered until it landed.
    for (const [was, to] of [['bird', 'horse'], ['bird', 'wizard'], ['horse', 'wizard'], ['wizard', 'horse']]) {
      const off = await change(was, to, 'air', [], 600, true), held = await change(was, to, 'air', ['KeyD'], 600, true);
      const a = answer(held, off), landed = held.tr.findIndex((r) => r.down) + 1;
      control(`${was} to ${to}, in mid-air, with the bodies as they were (player.plain): no answer within the quarter second`, a.tick === null || a.tick > QUARTER,
        `${a.tick === null ? 'no answer in 5 s' : `first answer at tick ${a.tick} (${secs(a.tick)})`}; ${landed ? `it landed at tick ${landed} (${secs(landed)})` : 'still in the air after 5 s'}`);
    }
  }

  // -------------------------------------------------------------------------------------------
  // (b) The dodge takes the body out of a strike's reach, and has a cost.
  if (PARTS.includes('b')) {
    console.log('  The dodge (X)');
    const LEAD = 46;      // ticks before the strike that X is pressed: the dodge is over, and its safety spent, as the strike comes
    // A hunter put before the body; it comes, winds up and strikes. With `dodges`, X is pressed in the wind-up.
    const fight = async (form, sp, dodges) => {
      await ground(form);
      await rested();
      const F = T.FOES[sp], id = await kit.ahead(sp, 8), t0 = await ticks();
      let windup = null;
      for (let i = 0; i < 160 && !windup; i++) { await step(5); windup = (await told('windup', t0))[0] ?? null; }
      if (!windup) { await kit.gone(id); return null; }
      const seen = await row();
      const due = windup.tick + Math.round(F.windup * 120);
      await step(Math.max(0, due - LEAD - (await ticks())));
      const before = await row();
      if (dodges) await tap('KeyX');
      const tr = await trace(LEAD + 14);
      const strike = (await told('strike', windup.tick))[0] ?? null, dodge = (await told('controls:dodge', windup.tick))[0] ?? null;
      await kit.gone(id);
      const at = strike ? tr.find((r) => r.tick >= strike.tick) : null;
      return { F, id, seen, before, tr, strike, dodge, at, moved: at ? Math.hypot(at.x - before.x, at.z - before.z) : 0, after: tr[tr.length - 1] };
    };
    for (const [form, sp] of [['wizard', 'wolf'], ['wizard', 'bear'], ['horse', 'wolf'], ['horse', 'bear']]) {
      const hit = await fight(form, sp, false), out = await fight(form, sp, true);
      const name = `the ${form} and a ${sp}`;
      if (!hit?.strike || !out?.strike) { claim(`${name}: the ${sp} wound up and struck in both runs`, false, `without X: ${hit?.strike ? 'struck' : 'no strike'}; with X: ${out?.strike ? 'struck' : 'no strike'}`); continue; }
      const F = out.F;
      control(`${name}: with X not pressed the strike lands`, hit.strike.lands === true && hit.after.hp < hit.before.hp && hit.strike.gap < F.reach,
        `lands: ${hit.strike.lands}; the gap ${r1(hit.strike.gap)} m of a reach of ${F.reach} m; health ${Math.round(hit.before.hp)} to ${Math.round(hit.after.hp)}`);
      claim(`${name}: X in the wind-up, and the strike finds nothing there`, !!out.dodge && out.strike.lands === false && out.strike.gap > F.reach && out.after.hp === out.before.hp,
        `lands: ${out.strike.lands}; the gap ${r1(out.strike.gap)} m of a reach of ${F.reach} m, ${r1(out.moved)} m from where it stood; health ${Math.round(out.before.hp)} to ${Math.round(out.after.hp)}`);
      claim(`${name}: it was the ground covered that saved it, the dodge's safety already spent`, out.at?.safe === false && out.tr.some((r) => r.safe), `safe for ${out.tr.filter((r) => r.safe).length} ticks from the press; safe at the strike: ${out.at?.safe}`);
      claim(`${name}: the one winding up is the one the eye keeps`, out.seen.framed === `life${out.id}` && out.seen.winding, `kept: ${out.seen.framed}, winding up: ${out.seen.winding}`);
    }

    // The bird: nothing of the mode reaches it in the air yet, so there is no strike to dodge.
    // What is shown is that the roll carries it aside, that it is safe while it rolls, and what it costs.
    {
      await sky('bird', 60, 45); await rested();
      const off = await trace(70);
      await sky('bird', 60, 45);
      const t0 = await ticks();
      await key('KeyD', true); await tap('KeyX');
      const tr = await trace(70);
      await key('KeyD', false);
      const dodge = (await told('controls:dodge', t0))[0], last = tr[tr.length - 1], calm = off[off.length - 1];
      await sky('bird', 60, 45);
      await key('KeyD', true);
      const banked = await trace(70);
      await key('KeyD', false);
      const turn = banked[banked.length - 1];
      const aside = Math.hypot(last.x - turn.x, last.z - turn.z);
      claim('the bird: X with D held rolls it aside, safe while it rolls, and the roll is paid for', !!dodge && aside > 4 && tr.filter((r) => r.safe).length >= T.SAFE.bird * 120 - 3 && last.wind < T.WIND.full,
        `${r1(aside)} m from where D alone had it after 70 ticks; safe for ${tr.filter((r) => r.safe).length} ticks; wind ${r2(last.wind)}`);
      control('the bird: with X not pressed it does not roll, is not safe, and spends nothing', !off.some((r) => r.spin || r.safe) && calm.wind === T.WIND.full, `rolled: ${off.some((r) => r.spin)}, safe: ${off.some((r) => r.safe)}, wind ${r2(calm.wind)}`);
    }

    // The cost. X is pressed as fast as a hand can for five seconds: how many dodges, and how
    // much of the time nothing could touch the body.
    const mash = async (form, code, free) => {
      await (form === 'bird' ? sky('bird', 90, 45) : ground(form));
      await rested();
      const was = T.WIND.dodge;
      if (free) await evaluate(`(${S}.player.WIND.dodge = 0, true)`);
      const t0 = await ticks();
      let safe = 0, n = 0;
      for (let i = 0; i < 100; i++) {
        await tap(code);
        const tr = await trace(6);
        safe += tr.filter((r) => r.safe).length;
        n += tr.length;
      }
      if (free) await evaluate(`(${S}.player.WIND.dodge = ${was}, true)`);
      const dodges = (await told('controls:dodge', t0)).length, winded = (await told('controls:winded', t0)).length;
      return { dodges, winded, share: safe / n, wind: (await row()).wind };
    };
    for (const [form, code, word] of [['wizard', 'KeyX', 'X'], ['horse', 'KeyX', 'X'], ['bird', 'KeyX', 'X'], ['bird', 'KeyQ', 'Q, the game\'s own roll']]) {
      const paid = await mash(form, code, false), free = await mash(form, code, true);
      claim(`the ${form}: ${word} pressed twenty times a second for five seconds is a few dodges, and most of the time it can be struck`, paid.dodges >= 3 && paid.dodges <= 6 && paid.share < 0.5 && paid.winded > 0,
        `${paid.dodges} dodges, safe ${Math.round(paid.share * 100)}% of the time, refused for want of wind ${paid.winded} times`);
      control(`the ${form}: the same presses with the dodge costing nothing are a dodge without end`, free.dodges > paid.dodges * 1.6 && free.share > paid.share * 1.6,
        `${free.dodges} dodges, safe ${Math.round(free.share * 100)}% of the time`);
    }
    {
      await ground('wizard'); await rested();
      const t0 = await ticks();
      await key('KeyX', true);
      const tr = await trace(600);
      await key('KeyX', false);
      const dodges = (await told('controls:dodge', t0)).length;
      claim('X held down for five seconds is one dodge', dodges === 1 && tr.filter((r) => r.safe).length <= T.SAFE.wizard * 120 + 2, `${dodges} dodge, safe for ${tr.filter((r) => r.safe).length} of 600 ticks`);
      await rested();
      const t1 = await ticks();
      for (let i = 0; i < 3; i++) { await tap('KeyX'); await trace(Math.round(T.WIZARD.dodgeEvery * 120) + 4); }
      const spent = await row();
      await tap('KeyX'); await step(2);
      const said = await kit.said(), four = (await told('controls:dodge', t1)).length;
      claim('three dodges in a row empty the breath, and the fourth is refused and said so', four === 3 && spent.wind < T.WIND.dodge && /Winded/.test(said), `${four} dodges of four presses, wind ${r2(spent.wind)} of the ${T.WIND.dodge} one costs, the screen says "${said}"`);
      let back = 0;
      for (; back < 1200 && (await row()).wind < T.WIND.full - 1e-6; back += 20) await step(20);
      claim('left alone, the breath comes back', back < 720, `whole again after ${secs(back)}`);
    }
  }

  // -------------------------------------------------------------------------------------------
  // (c) The eye leans toward a foe and lets go: never a lock.
  if (PARTS.includes('c')) {
    console.log('  The eye and a foe');
    // A body on the ground, a post standing `far` m off at `angle` to the right of where it looks,
    // nothing touched for `first` ticks; then, if asked, the look dragged round, and `then` ticks more.
    const stood = async (form, { far = 12, angle = 0.7, first = 90, turn = 0, then = 150, soft = true, post = true } = {}) => {
      await ground(form);
      await step(360);                         // whatever the eye was doing before has died away
      await evaluate(`(${U}.tracks.controls.check.soft = ${soft}, true)`);
      const start = await row();
      if (post) await evaluate(`__c.stand(${start.x + Math.sin(start.look + angle) * far}, ${start.z - Math.cos(start.look + angle) * far})`);
      const a = await trace(first);
      if (turn) await drag(turn);
      const b = then ? await trace(then) : [];
      await evaluate(`(__c.clear(), ${U}.tracks.controls.check.soft = true, true)`);
      return { start, a, b, mid: a[a.length - 1], end: b[b.length - 1] ?? a[a.length - 1] };
    };
    for (const form of ['wizard', 'horse']) {
      const alone = await stood(form, { post: false }), near = await stood(form), far = await stood(form, { far: T.SOFT.far + 20 }), off = await stood(form, { soft: false });
      const lean = wrap(near.mid.eye - alone.mid.eye), to = 0.7;
      claim(`the ${form}: a foe 12 m off to the right, and the picture turns part of the way to it`, lean > 0.03 && lean < to * 0.6 && near.mid.framed === 'check-post' && near.mid.engaged === (form !== 'bird'),
        `the picture ${r3(lean)} rad to the right of where it looks with no foe; the foe is ${to} rad to the right`);
      claim(`the ${form}: and nothing but the picture: the look and the body are where they are with no foe`, Math.abs(wrap(near.mid.look - alone.mid.look)) < 1e-9 && Math.abs(near.mid.tilt - alone.mid.tilt) < 1e-9 && Math.abs(wrap(near.mid.h - alone.mid.h)) < 1e-9,
        `the look ${r3(wrap(near.mid.look - alone.mid.look))} rad apart, the body ${r3(wrap(near.mid.h - alone.mid.h))} rad`);
      control(`the ${form}: a foe ${T.SOFT.far + 20} m off turns nothing`, Math.abs(wrap(far.mid.eye - alone.mid.eye)) < 0.003 && far.mid.framed === null, `${r3(wrap(far.mid.eye - alone.mid.eye))} rad`);
      control(`the ${form}: with the framing switched off the same foe turns nothing`, Math.abs(wrap(off.mid.eye - alone.mid.eye)) < 0.003, `${r3(wrap(off.mid.eye - alone.mid.eye))} rad`);

      // The hand is never held: a drag turns the look as far with a foe in the picture as without.
      const handAlone = await stood(form, { post: false, turn: 100, then: 4 }), hand = await stood(form, { turn: 100, then: 4 });
      const swung = wrap(hand.end.look - hand.mid.look), free = wrap(handAlone.end.look - handAlone.mid.look);
      claim(`the ${form}: a drag of the mouse turns the look exactly as far with the foe kept as with none`, Math.abs(free) > 0.2 && Math.abs(swung - free) < 1e-9, `${r3(swung)} rad with it, ${r3(free)} rad without`);
      claim(`the ${form}: and while the hand is on the view most of the lean is given up to it`, hand.end.give < hand.mid.give * (T.SOFT.hand + 0.1) && hand.mid.give > 0.5, `${r2(hand.mid.give)} of the lean asked for before the drag, ${r2(hand.end.give)} just after it`);

      // Turned away from, it is let go.
      const awayAlone = await stood(form, { post: false, turn: -520 }), away = await stood(form, { turn: -520 }), kept = await stood(form);
      const turned = wrap(away.end.look - away.mid.look);
      const left = away.b.map((r, i) => Math.abs(wrap(r.eye - awayAlone.b[i].eye)));
      const gone = left.findIndex((v) => v < Math.abs(lean) * 0.1) + 1;
      claim(`the ${form}: the look dragged round away from the foe, and the picture is the player's again`, Math.abs(turned) > 1.6 && left[left.length - 1] < 0.004 && away.end.framed === null && away.end.engaged === false && gone > 0 && gone <= 150,
        `the look turned ${r2(turned)} rad; the picture is within a tenth of the lean of the no-foe view ${gone ? `${gone} ticks (${secs(gone)})` : 'never'} after the drag, and ${r3(left[left.length - 1])} rad off it at the end`);
      control(`the ${form}: not turned from, the same foe is still kept after as long`, wrap(kept.end.eye - alone.mid.eye) > 0.03 && kept.end.framed === 'check-post', `${r3(wrap(kept.end.eye - alone.mid.eye))} rad after ${kept.a.length + kept.b.length} ticks`);
    }

    // On the wing: what has struck the bird is kept in the picture by the game's own lean for a
    // duel, and let go as the bird banks away. (The pointer cannot be held headless, so the hand
    // here is A and D.)
    const flown = async (far, bankAway) => {
      await sky('bird', 60, 40);
      await step(360);
      const start = await row();
      await evaluate(`(__c.stand(${start.x + Math.sin(start.yaw + 0.7) * far}, ${start.z - Math.cos(start.yaw + 0.7) * far}), __c.strike(), true)`);
      const a = await trace(100);
      if (bankAway) await key('KeyA', true);
      const b = await trace(110);
      if (bankAway) await key('KeyA', false);
      await evaluate('__c.clear(), true');
      return { start, a, b, mid: a[a.length - 1], end: b[b.length - 1] };
    };
    const near = await flown(260, false), far = await flown(T.SOFT.wing + 900, false), banked = await flown(260, true);
    claim('the bird: a foe that has struck it, 260 m off to the right, and the picture leans to it', near.mid.lean > 0.05 && near.mid.framed === 'check-post', `${r3(near.mid.lean)} rad to the right`);
    claim('the bird: and nothing but the picture: the bird flies exactly as it does with the foe out of reach', Math.abs(wrap(near.mid.yaw - far.mid.yaw)) < 1e-9 && Math.abs(near.mid.pitch - far.mid.pitch) < 1e-9 && Math.hypot(near.mid.x - far.mid.x, near.mid.z - far.mid.z) < 1e-6,
      `heading ${r3(wrap(near.mid.yaw - far.mid.yaw))} rad apart, ${r3(Math.hypot(near.mid.x - far.mid.x, near.mid.z - far.mid.z))} m apart`);
    control(`the bird: the same foe ${T.SOFT.wing + 900} m off leans nothing`, Math.abs(far.mid.lean) < 0.002 && far.mid.framed === null, `${r3(far.mid.lean)} rad`);
    claim('the bird: banked away from it (A held), and the picture is the player\'s again', Math.abs(banked.end.lean) < near.mid.lean * 0.1 && Math.abs(wrap(banked.end.yaw - banked.mid.yaw)) > 0.5,
      `the lean ${r3(banked.mid.lean)} rad before, ${r3(banked.end.lean)} rad after turning ${r2(wrap(banked.end.yaw - banked.mid.yaw))} rad`);
    control('the bird: not turned from, the same foe is still leaned to after as long', near.end.lean > near.mid.lean * 0.5, `${r3(near.end.lean)} rad`);
  }

  await evaluate('__c.clear(), true');
  await step(2);
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
};
