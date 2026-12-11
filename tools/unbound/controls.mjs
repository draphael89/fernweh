// Track 3's own check (docs/unbound/controls.md), run by tools/unbound-check.mjs:
//   npm run check:unbound -- --only controls
//   UNBOUND_CONTROLS=a,c npm run check:unbound -- --only controls     (some of its parts: a b c d)
//
// It drives the game with real keys and a real mouse, counts in ticks of the world (120 to the
// second, never the wall clock), and reads what the body did. Beside most claims stands a control
// that must come out the other way: the same measurement with the hands off, or with the thing
// switched off (player.plain: the bodies as they were before this track; check.soft: the framing
// off; the wind made free). A row with no control of its own carries its comparison inside it
// (before and after, with and without) or is a count; docs/unbound/controls.md lists them.
//
// What a real hand cannot do in a headless browser is said where it matters: the pointer cannot be
// held there, so the view is turned by a drag with the left button, which the game also answers.

import { PLAYER } from '../../src/unbound/services/player.js';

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
        tick: S.time.ticks, form, h: b.heading ?? b.yaw, x: f[0], y: f[1], z: f[2], clear: P.clear(), speed: b.speed,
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
  // The tracks' own numbers: a row is held to what a track says of itself, so it may be retuned.
  const T = await evaluate(`(() => { const t = ${U}.tracks; return { ...t.controls.check.TUNE, FOES: t.combat.check.FOES }; })()`);
  T.PLAYER = PLAYER;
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
    console.log('  Every change of body answers the hands (the keys held from the press of the body\'s key)');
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
    // Each change is asked twice over: with D alone, against no key at all; and with W held as
    // well, against W alone, because that is how a body is steered by a player who is going
    // somewhere. `said` is what the row calls the hands.
    const HANDS = [
      { held: ['KeyD'], off: [], said: 'D held', none: 'with no key held' },
      { held: ['KeyW', 'KeyD'], off: ['KeyW'], said: 'W and D held', none: 'with W alone held, twice,' },
    ];
    let slowest = 0, rows = 0;
    for (const where of ['ground', 'air']) for (const was of BODIES) for (const to of BODIES) {
      if (was === to) continue;
      for (const H of HANDS) {
        const off = await change(was, to, where, H.off), again = await change(was, to, where, H.off), held = await change(was, to, where, H.held);
        const a = answer(held, off), none = answer(again, off);
        const name = `${was} to ${to}, ${where === 'air' ? 'in mid-air' : 'on the ground'}, ${H.said}`;
        slowest = Math.max(slowest, a.tick ?? 999);
        rows++;
        claim(`${name}: the new body answers within a quarter of a second`, held.tr[0].form === to && a.tick !== null && a.tick <= QUARTER && (where !== 'air' || a.clear > 20),
          `${a.tick === null ? 'no answer in 60 ticks' : `tick ${a.tick} (${secs(a.tick)})`}: turned ${r3(a.turned)} rad, ${r2(a.moved)} m to one side of the path without D; changed ${r1(held.before.clear)} m up, answered ${r1(a.clear)} m up`);
        control(`${name}: ${H.none} nothing answers (the same change twice goes the same way)`, none.tick === null, `${none.tick === null ? 'no answer' : `tick ${none.tick}`} in 60 ticks: ${r3(none.turned)} rad and ${r3(none.moved)} m to one side at the end`);
      }
    }
    claim(`the slowest of the ${rows} is inside the quarter second`, slowest <= QUARTER, `${slowest} ticks (${secs(slowest)})`);

    // The bodies as they were (player.plain), by the same measure.
    const first = (a, within) => (a.tick === null ? `no answer in ${within}` : `first answer at tick ${a.tick} (${secs(a.tick)})`);
    // The horse: called up in the air it was not steered until it had landed. On the ground the
    // same keys turn it, so it is the air that the measure is seeing.
    for (const was of ['bird', 'wizard']) {
      const g = answer(await change(was, 'horse', 'ground', ['KeyW', 'KeyD'], 120, true), await change(was, 'horse', 'ground', ['KeyW'], 120, true));
      const off = await change(was, 'horse', 'air', ['KeyW'], 600, true), held = await change(was, 'horse', 'air', ['KeyW', 'KeyD'], 600, true);
      const a = answer(held, off), landed = held.tr.findIndex((r) => r.down) + 1;
      control(`${was} to horse, in mid-air, W and D held, with the bodies as they were (player.plain): no answer within the quarter second`, a.tick === null || a.tick > QUARTER,
        `${first(a, '5 s')}; ${landed ? `it landed at tick ${landed} (${secs(landed)})` : 'still in the air after 5 s'}`);
      claim(`${was} to horse: and that is the air, not the measure: on the ground the horse as it was answers the same keys`, g.tick !== null && g.tick <= QUARTER && (a.tick === null || (landed > 0 && a.tick >= landed)),
        `on the ground ${first(g, '1 s')}; in the air not before it landed`);
    }
    // The wizard: A and D turned its eyes and nothing else, wherever it was, so D alone got no
    // answer from it in the air. (With W held it walked the air after its eyes, and that is said.)
    for (const was of ['bird', 'horse']) {
      const off = await change(was, 'wizard', 'air', [], 600, true), held = await change(was, 'wizard', 'air', ['KeyD'], 600, true);
      const a = answer(held, off), landed = held.tr.findIndex((r) => r.down) + 1;
      const g = answer(await change(was, 'wizard', 'ground', ['KeyD'], 120, true), await change(was, 'wizard', 'ground', [], 120, true));
      control(`${was} to wizard, in mid-air, D held, with the bodies as they were (player.plain): no answer within the quarter second`, a.tick === null || a.tick > QUARTER,
        `${first(a, '5 s')}; ${landed ? `it landed at tick ${landed} (${secs(landed)})` : 'still in the air after 5 s'}; on the ground, the same: ${first(g, '1 s')} (A and D turned its eyes only)`);
      const w = answer(await change(was, 'wizard', 'air', ['KeyW', 'KeyD'], 60, true), await change(was, 'wizard', 'air', ['KeyW'], 60, true));
      claim(`${was} to wizard, for the record: with W held as well the wizard as it was did answer in the air, walking after its eyes`, w.tick !== null, first(w, '60 ticks'));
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
      await step(2);                           // the eye is asked before the hunters move: a tick for it to have heard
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
    // (To one side of its line: how far along it a bird is differs a little from run to run with the air.)
    const beside = Math.abs((near.mid.x - far.mid.x) * Math.cos(far.mid.yaw) + (near.mid.z - far.mid.z) * Math.sin(far.mid.yaw));
    claim('the bird: and nothing but the picture: the bird flies the line it flies with the foe out of reach', Math.abs(wrap(near.mid.yaw - far.mid.yaw)) < 1e-9 && Math.abs(near.mid.bank - far.mid.bank) < 1e-9 && beside < 1e-6,
      `heading ${r3(wrap(near.mid.yaw - far.mid.yaw))} rad apart, bank ${r3(near.mid.bank - far.mid.bank)} rad apart, ${r3(beside)} m to one side`);
    control(`the bird: the same foe ${T.SOFT.wing + 900} m off leans nothing`, Math.abs(far.mid.lean) < 0.002 && far.mid.framed === null, `${r3(far.mid.lean)} rad`);
    claim('the bird: banked away from it (A held), and the picture is the player\'s again', Math.abs(banked.end.lean) < near.mid.lean * 0.1 && Math.abs(wrap(banked.end.yaw - banked.mid.yaw)) > 0.5,
      `the lean ${r3(banked.mid.lean)} rad before, ${r3(banked.end.lean)} rad after turning ${r2(wrap(banked.end.yaw - banked.mid.yaw))} rad`);
    control('the bird: not turned from, the same foe is still leaned to after as long', near.end.lean > near.mid.lean * 0.5, `${r3(near.end.lean)} rad`);
  }

  // -------------------------------------------------------------------------------------------
  // (d) What else the bodies now do.
  if (PARTS.includes('d')) {
    console.log('  What else the bodies now do');
    const pace = (tr, a, b) => Math.hypot(tr[b].x - tr[a].x, tr[b].z - tr[a].z) / ((b - a) / 120);
    const shot = async (name) => { await step(1); await kit.shot(`controls-${name}`); };

    // ---- a change of body keeps what the old one was doing
    const taken = async (gallop) => {
      await ground('horse');
      if (gallop) { await key('KeyW', true); await key('ShiftLeft', true); await step(420); await key('KeyW', false); await key('ShiftLeft', false); }
      const before = await row();
      await tap('Digit3');
      const tr = await trace(7);
      return { before, pace: pace(tr, 0, 6), form: tr[0].form };
    };
    const run = await taken(true), stand = await taken(false);
    claim('a galloping horse changed for the wizard: the wizard has the horse\'s pace', run.form === 'wizard' && run.before.speed > 12 && run.pace > Math.min(run.before.speed, T.SHIFT.wizardCarry) * 0.8,
      `the horse at ${r1(run.before.speed)} m/s, the wizard at ${r1(run.pace)} m/s with no key held`);
    control('a standing horse changed for the wizard: there is no pace to have', stand.pace < 0.5, `${r1(stand.pace)} m/s`);
    {
      await sky('bird', 70, 45);
      const before = await row();
      await tap('Digit2');
      const tr = await trace(7);
      claim('a bird at speed changed for the horse 70 m up: the horse goes on at the bird\'s pace', tr[0].form === 'horse' && pace(tr, 0, 6) > before.air * 0.8, `the bird at ${r1(before.air)} m/s, the horse at ${r1(pace(tr, 0, 6))} m/s, ${r1(tr[6].clear)} m up`);
    }

    // ---- the wizard's own fall: it falls as a body falls, steers, glides, and lands on its feet
    const fall = async (how) => {
      await sky('wizard', 40, 30);
      await plain(how === 'as it was');
      const t0 = await ticks();
      if (how === 'glide') await key('Space', true);
      let tr = [];
      for (let i = 0; i < 20 && !tr.some((r) => r.down); i++) tr = tr.concat(await trace(60));
      if (how === 'glide') await key('Space', false);
      const at = tr.findIndex((r) => r.down);
      await key('KeyW', true);
      const after = await trace(QUARTER);
      await key('KeyW', false);
      await plain(false);
      const landed = (await told('controls:landed', t0))[0] ?? null;
      return { tr, at, after, landed, fastest: Math.max(...tr.map((r) => -r.vy)), walked: Math.hypot(after[QUARTER - 1].x - after[0].x, after[QUARTER - 1].z - after[0].z), knee: after.some((r) => r.anim === 'landed') || tr.some((r) => r.anim === 'landed') };
    };
    const own = await fall('free'), drift = await fall('as it was'), glided = await fall('glide');
    claim('the wizard called up 40 m in the air falls as a body falls, lands on its feet unhurt, and walks at once', own.at > 0 && own.fastest > 20 && own.tr[own.at].hp === own.tr[0].hp && own.walked > 0.3 && !!own.landed,
      `down in ${secs(own.at + 1)} at up to ${r1(own.fastest)} m/s, health ${Math.round(own.tr[own.at].hp)}, landed at ${r1(own.landed?.fell ?? 0)} m/s${own.knee ? ' on one knee' : ''}, then ${r1(own.walked)} m in a quarter second of W`);
    control('the wizard as it was (player.plain) has no fall of its own: it drifts down, however far', drift.fastest < 12 && drift.at > own.at * 1.3, `down in ${secs(drift.at + 1)} at never more than ${r1(drift.fastest)} m/s`);
    claim('the wizard: the leap held while it falls spreads the robes, and it comes down slowly and far', glided.at > own.at * 2 && Math.max(...glided.tr.slice(120).map((r) => -r.vy)) < T.WIZARD.sink + 1.5 && Math.hypot(glided.tr[glided.at].x - glided.tr[0].x, glided.tr[glided.at].z - glided.tr[0].z) > Math.hypot(own.tr[own.at].x - own.tr[0].x, own.tr[own.at].z - own.tr[0].z) * 1.5,
      `down in ${secs(glided.at + 1)}, sinking at ${r1(Math.max(...glided.tr.slice(120).map((r) => -r.vy)))} m/s, ${r1(Math.hypot(glided.tr[glided.at].x - glided.tr[0].x, glided.tr[glided.at].z - glided.tr[0].z))} m along (let fall: ${r1(Math.hypot(own.tr[own.at].x - own.tr[0].x, own.tr[own.at].z - own.tr[0].z))} m)`);
    {
      // The eye feels the landing, and it is over in a moment.
      await sky('wizard', 40, 30);
      let tr = [];
      for (let i = 0; i < 20 && !tr.some((r) => r.down); i++) tr = tr.concat(await trace(30));
      const at = tr.findIndex((r) => r.down), dip = Math.max(...tr.slice(at).map((r) => r.dip));
      const later = await trace(120);
      claim('a hard landing drops the eye a little, and it is back within a second', dip > 0.15 && later[119].dip < 0.01 && tr[Math.max(at - 2, 0)].dip < 0.01, `${r2(dip)} m at the landing, ${r3(later[119].dip)} m a second on, ${r3(tr[Math.max(at - 2, 0)].dip)} m before it`);
      await sky('wizard', 40, 30);
      await key('Space', true);
      await trace(140); await shot('wizard-glide');
      await key('Space', false);
    }

    // ---- each body goes down its own way, and rises on the wing
    for (const form of BODIES) {
      await (form === 'bird' ? sky('bird', 80, 45) : ground(form));
      await step(60);
      const before = await row(), t0 = await ticks();
      await evaluate(`(${S}.player.hurt(1e6, { kind: 'check' }), true)`);
      const tr = await trace(90);
      if (form === 'bird') await shot('bird-down');
      const settle = await trace(110);
      if (form !== 'bird') await shot(`${form}-down`);
      const rest = settle.concat(await trace(Math.round(T.PLAYER.fallen * 120) - 80));
      const rose = (await told('respawn', t0)).length, last = rest[rest.length - 1];
      const fell = form === 'bird' ? tr[89].spin !== 0 && tr[89].y < before.y - 8 : tr[89].anim === 'down' && Math.hypot(tr[89].x - before.x, tr[89].z - before.z) < 3;
      claim(`struck down, the ${form} ${form === 'bird' ? 'folds and tumbles' : 'goes down where it stood'}, and rises again on the wing`, tr[0].alive === false && fell && rose === 1 && last.alive && last.form === 'bird' && last.hp === before.hp,
        form === 'bird' ? `rolling, ${r1(before.y - tr[89].y)} m lower in ${secs(90)}; risen ${r1(last.clear)} m up` : `"${tr[89].anim}", ${r1(Math.hypot(tr[89].x - before.x, tr[89].z - before.z))} m from where it stood; risen ${r1(last.clear)} m up`);
      control(`before the blow the ${form} is ${form === 'bird' ? 'not rolling' : 'not down'}`, form === 'bird' ? before.spin === 0 : before.anim !== 'down', form === 'bird' ? `spin ${before.spin}` : `"${before.anim}"`);
      await step(Math.round(T.PLAYER.risen * 120) + 10);
    }

    // ---- the bodies are quicker than they were
    const turned = async (asItWas) => {
      await sky('bird', 70, 45);
      await plain(asItWas);
      const before = await row();
      await key('KeyD', true);
      const tr = await trace(90);
      await key('KeyD', false);
      await plain(false);
      return Math.abs(wrap(tr[89].yaw - before.yaw));
    };
    const quick = await turned(false), slow = await turned(true);
    claim('the bird comes round faster than it did: D held for three quarters of a second', quick > slow * 1.3, `${r2(quick)} rad`);
    control('the bird as it was (player.plain), the same', slow < quick / 1.3, `${r2(slow)} rad`);
    const ran = async (asItWas) => {
      await ground('wizard');
      await plain(asItWas);
      await key('KeyW', true); await key('ShiftLeft', true);
      const tr = await trace(180);
      await key('KeyW', false); await key('ShiftLeft', false);
      await plain(false);
      return { top: pace(tr, 150, 179), first: Math.hypot(tr[29].x - tr[0].x, tr[29].z - tr[0].z) };
    };
    const fast = await ran(false), calm = await ran(true);
    claim('the wizard runs faster than it did, and is off the mark sooner', fast.top > calm.top + 1 && fast.first > calm.first * 1.15, `${r1(fast.top)} m/s, and ${r2(fast.first)} m in the first quarter second`);
    control('the wizard as it was (player.plain), the same', calm.top < fast.top - 1, `${r1(calm.top)} m/s, and ${r2(calm.first)} m in the first quarter second`);

    // ---- Z: the horse bolts, the wizard blinks, the bird brakes
    {
      await ground('horse');
      let t0 = await ticks();
      await tap('KeyZ');
      const bolt = await trace(8);
      await shot('horse-bolt');
      await ground('horse');
      await key('KeyW', true); await key('ShiftLeft', true);
      const urged = await trace(8);
      await key('KeyW', false); await key('ShiftLeft', false);
      claim('the horse: Z from a stand and it is at a gallop at once', bolt[7].speed >= T.HORSE.boltTo - 1 && (await told('controls:bolt', t0)).length === 1, `${r1(bolt[7].speed)} m/s 8 ticks after the press`);
      control('the horse: urged on with W and Shift instead, it is not', urged[7].speed < T.HORSE.boltTo / 2, `${r1(urged[7].speed)} m/s after as long`);
      await ground('horse');
      t0 = await ticks();
      for (let i = 0; i < 100; i++) { await tap('KeyZ'); await step(6); }
      const bolts = (await told('controls:bolt', t0)).length, top = (await row()).speed;
      claim('the horse: Z pressed twenty times a second for five seconds bolts it a few times, not a hundred', bolts >= 2 && bolts <= Math.ceil(5 / T.HORSE.boltEvery) + 1 && top < 60, `${bolts} bolts, ${r1(top)} m/s at the end`);
    }
    {
      await ground('wizard'); await rested();
      const before = await row(), t0 = await ticks();
      await tap('KeyZ');
      const tr = await trace(3);
      await shot('wizard-blink');
      const went = Math.hypot(tr[2].x - before.x, tr[2].z - before.z), along = (tr[2].x - before.x) * Math.sin(before.look) - (tr[2].z - before.z) * Math.cos(before.look);
      await ground('wizard');
      const still = await trace(3), start = await row();
      claim('the wizard: Z and it is somewhere else, along the way it looks, safe for the moment, and has paid for it', went > T.WIZARD.blinkFar * 0.7 && along > went * 0.95 && tr[2].safe && Math.abs(tr[2].wind - (T.WIND.full - T.WIND.blink)) < 0.02 && (await told('controls:blink', t0)).length === 1,
        `${r1(went)} m in 3 ticks, wind ${r2(tr[2].wind)}`);
      control('the wizard: with Z not pressed it stands where it is', Math.hypot(still[2].x - start.x, still[2].z - start.z) < 0.05, `${r2(Math.hypot(still[2].x - start.x, still[2].z - start.z))} m`);
    }
    {
      await sky('bird', 90, 50);
      const free = await trace(150);
      await sky('bird', 90, 50);
      await key('KeyZ', true);
      const held = await trace(150);
      await shot('bird-brake');
      await key('KeyZ', false);
      const let_ = await trace(60);
      claim('the bird: Z held throws the wings open and the speed comes off; let go, they close', held[149].air < 22 && held[149].brake > 0.9 && let_[59].brake < 0.1, `${r1(held[149].air)} m/s after ${secs(150)}, the wings ${r2(held[149].brake)} open, then ${r2(let_[59].brake)}`);
      control('the bird: with Z not held it flies on', free[149].air > 35 && free[149].brake === 0, `${r1(free[149].air)} m/s`);
    }

    // ---- a press made a moment too soon is kept
    const twice = async (gapTicks) => {
      await ground('wizard'); await rested();
      const t0 = await ticks();
      await tap('KeyX');
      await trace(gapTicks);
      await tap('KeyX');
      await trace(60);
      const dodges = await told('controls:dodge', t0);
      return { n: dodges.length, between: dodges.length > 1 ? dodges[1].tick - dodges[0].tick : null };
    };
    const every = Math.round(T.WIZARD.dodgeEvery * 120), kept = await twice(every - 12), lost = await twice(every - 34);
    claim(`X pressed again 12 ticks before the wizard can roll again is not lost: it rolls as soon as it can`, kept.n === 2 && kept.between >= every && kept.between <= every + 3, `${kept.n} rolls, ${kept.between} ticks apart (it may roll every ${every})`);
    control('pressed 34 ticks too soon, it is', lost.n === 1, `${lost.n} roll`);

    // ---- the keys are said
    {
      const card = () => evaluate(`[...document.querySelectorAll('#unbound-keys .ub-card div')].map((d) => d.textContent)`);
      await ground('wizard'); await step(2);
      const afoot = await card(), saidAfoot = await kit.said();
      await sky('bird'); await tap('Digit2'); await step(2); await tap('Digit1'); await step(2);
      const aloft = await card(), saidAloft = await kit.said();
      claim('the key card and the line under the picture say what X and Z are in the body you are in', afoot.includes('XRoll clear') && afoot.includes('ZBlink') && /X roll/.test(saidAfoot) && aloft.includes('XRoll aside') && aloft.includes('ZHold: brake in the air') && /Z brake/.test(saidAloft),
        `on foot: "${saidAfoot}"; on the wing: "${saidAloft}"`);
      control('and not what they are in another', !afoot.includes('ZHold: brake in the air') && !aloft.includes('ZBlink'), `on foot the card has ${afoot.length} rows`);
    }

    // ---- the lens opens at a dodge and closes again
    {
      await ground('wizard'); await rested();
      await step(240);                         // the change of body kicked it too: let that close first
      const before = await row();
      await tap('KeyX');
      const tr = await trace(4);
      await step(8); await shot('wizard-roll');
      const later = await trace(240);
      claim('a dodge kicks the lens open, and it has closed again two seconds on', tr[3].kick > 0.03 && later[239].kick < 0.002 && before.kick < 0.002, `${r3(before.kick)} rad before, ${r3(tr[3].kick)} rad at the roll, ${r3(later[239].kick)} rad after`);
    }
    {
      await ground('horse'); await rested();
      await tap('KeyX'); await trace(14); await shot('horse-spring');
    }

    // The journey stone on seed 42. Let the body hints expire so we see the actual E prompt.
    await kit.stand({ x: 1548, z: 5355, heading: 0 });
    await kit.clearHunters();
    await tap('Digit3'); await step(11 * 120);
    const read = () => evaluate(`${S}.game.mystery.read.includes('sjourney')`);
    const prompt = await kit.said();
    control('the wizard can stand by the stone without reading it', (await row()).form === 'wizard' && /E .*read/.test(prompt) && !(await read()), prompt);
    await tap('KeyE'); await step(2);
    claim('E lets the wizard read the journey stone', await read() && (await row()).form === 'wizard', await kit.said());

    // F has its own input path. Check the very first tick as well as motion after takeoff.
    for (const where of ['ground', 'air']) for (const form of ['wizard', 'horse']) {
      await (where === 'air' ? sky(form) : ground(form));
      const before = await row();
      await tap('KeyF');
      const flight = await trace(30);
      const finite = flight.every((r) => r.form === 'bird' && [r.x, r.y, r.z, r.yaw, r.pitch, r.bank, r.speed].every(Number.isFinite));
      const end = flight.at(-1), moved = Math.hypot(end.x - before.x, end.z - before.z);
      const landing = await evaluate(`!!${S}.player.body().landing`);
      claim(`F takes wing from the ${form} (${where}) and flight continues`, before.form === form && finite && !landing && moved > 1, `${r1(moved)} m in 30 ticks, speed ${r1(end.speed)} m/s`);
    }

    await kit.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 600, deviceScaleFactor: 1, mobile: false });
    await step(2);
    const compact = await evaluate(`(() => {
      const card = document.querySelector('.ub-card'), rows = [...card.querySelectorAll('div')].filter(el => el.clientWidth);
      return { count: rows.length, fits: rows.every(el => el.scrollWidth <= el.clientWidth),
        clear: card.getBoundingClientRect().right <= document.querySelector('#unbound-spells').getBoundingClientRect().left };
    })()`);
    claim('the compact key card fits beside the spells without clipping its rows', compact.count >= 6 && compact.fits && compact.clear, JSON.stringify(compact));
    await tap('KeyH'); await step(2);
    const guide = await evaluate(`document.querySelector('#keys').innerText`);
    claim('H shows Unbound attacks and the blade instead of the flight mouse bindings', /Left button .* G .* Y/.test(guide) && /Right button or B/.test(guide) && !/Space or left button/.test(guide));
    await tap('KeyH'); await step(2);
  }

  await evaluate('__c.clear(), true');
  await step(2);
  claim('nothing was thrown or logged as an error', kit.errors(from).length === 0, kit.errors(from).slice(0, 2).join(' | ') || 'none');
};
