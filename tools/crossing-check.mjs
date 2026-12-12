// Follow the bearings on the real terrain, at normal simulation speed. The
// controller reads the traveller and taps ordinary keys. Neither route moves
// a body or changes the world through the debug API. Only the isolated return
// visits to distant sites use placements, after reopening the game.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

import { pilot, expedition } from './crossing-route.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1080, height: 608 }, async ({ send, evaluate: read, waitFor, logs }) => {
    async function open(query = '') {
      await send('Page.navigate', { url: server.url + '?mode=title&seed=42&quality=0.7' + query });
      await waitFor('window.__fernweh?.ready', 'the title');
      await read('window.F = __fernweh; F.pause(); window.D = F.debug; window.C = D.crossing; true');
      assert.equal(await read('F.info().mode'), 'title');
    }
    async function tap(code) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code });
    }
    function mouse(button, down) {
      return send('Input.dispatchMouseEvent', {
        type: down ? 'mousePressed' : 'mouseReleased', x: 540, y: 304,
        button, buttons: down ? (button === 'left' ? 1 : 2) : 0, clickCount: 1,
      });
    }
    async function view() {
      const [gl, prompt] = await read('F.step(1); [D.renderer.gl.getError(), document.querySelector("#prompt").dataset.text]');
      assert.equal(gl, 0);
      return prompt;
    }
    async function until(predicate, seconds, stride = 6) {
      const ok = await read(`(() => {
        for (let i = 0; i < ${seconds * 120}; i += ${stride}) {
          if (${predicate}) return true;
          F.tick(${stride});
        }
        return false;
      })()`);
      assert(ok, predicate + ' after ' + seconds + 's');
    }

    await open('&paused=1');
    // The crossing carves a headland, a pass and a summit. None of those
    // changes may re-roll the old coastline or the pins on existing charts.
    const coast = await read('D.wonders.departure');
    assert(Math.hypot(coast.x - 2191.21, coast.z - 2973.25) < 1, JSON.stringify(coast));
    for (const key of ['KeyF', 'KeyR', 'KeyQ', 'KeyG', 'KeyZ', 'Digit1', 'Digit2']) await tap(key);
    assert.equal(await read('F.info().mode'), 'title');
    await tap('Space');
    assert(await read('F.tick(3); F.info().mode === "fly" && !D.traveller.body().airborne && !C.hero.shot && C.hero.roll > 1'));
    for (const key of ['Digit1', 'Digit2', 'KeyF', 'KeyG', 'KeyZ']) {
      await tap(key);
      assert(await read('F.tick(8); C.form === "human" && !C.hero.wind && !C.hero.burst && !C.done.hart'), key);
    }
    assert.equal(await read('D.traveller.dive({ x: 0, z: 0, yaw: 0, speed: 12 })'), false);
    assert.equal(await read('F.invite().then(r => r.ok)'), false);
    assert.match(await view(), /Move/);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW' });
    await until('C.hart?.active', 9);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW' });
    await until('C.hart?.phase === "paw"', 3);
    assert.match(await view(), /Dodge/);
    const held = await read('C.time');
    await tap('KeyJ');
    assert(await read('F.step(45); !document.querySelector("#journal").hidden && !document.querySelector("#journey").hidden'));
    assert.equal(await read('C.time'), held);
    await tap('KeyJ');
    await tap('KeyP');
    assert.equal(await read('F.step(24); F.info().mode'), 'photo');
    assert.equal(await read('C.time'), held);
    await tap('KeyP');
    await until('C.hart?.window', 3, 2);
    await tap('KeyQ');
    await until('C.hero.counter > 0', 1);
    await until('C.hero.roll > 0.26', 1);
    await tap('KeyR');
    await until('C.hart?.hearts === 9', 1);
    assert.equal(await read('C.hero.health'), 3);
    console.log('pass  Human start, locked forms and spells, journal and photo pause, perfect dodge and counterstrike');
    await until('D.traveller.caught?.by === "hollow"', 45);
    await until('!D.traveller.caught', 15);
    assert(await read('F.tick(6); !C.done.hart && C.form === "human" && !C.retry && C.hero.health === 3 && C.hart.hearts === 12'));
    await view();
    console.log('pass  A loss returns the Keeper above the den with full hearts and the fight reset');

    // A click can fall entirely between ticks. A hold must reach the same
    // heavy release as the keyboard, without triggering a jump or a dive.
    await mouse('left', true);
    await mouse('left', false);
    assert(await read('F.tick(5); C.hero.shot?.power === 1 && !D.traveller.body().airborne'));
    await read('F.tick(55); true');
    await mouse('left', true);
    assert(await read('F.tick(74); C.hero.charge > .54 && !C.hero.shot'));
    await mouse('left', false);
    assert(await read('F.tick(5); C.hero.shot?.power === 2 && !D.traveller.body().airborne'));
    await mouse('right', true);
    await mouse('right', false);
    assert(await read('F.tick(4); C.hero.roll < .1'));
    await read('F.tick(125); true');
    console.log('pass  Left click strikes, holding charges and right click dodges');

    // Inject one burst of contact events through the actual wildlife
    // callback. Even several animals in the same herd spend one heart.
    assert(await read(`(() => {
      const life = D.living.life;
      const impact = () => life.emit('caught', [{id:-1,sp:'aurochs'}, {id:0,sp:'human'}]);
      impact(); impact();
      return !D.traveller.caught && C.hero.health === 2 && C.hero.hurt > 0;
    })()`));

    for (const oath of ['mercy', 'thorn']) {
      await open(oath === 'mercy' ? '&paused=1' : '');
      await tap('Enter');
      await read(`window.advance = (${pilot.toString()})("${oath}"); true`);
      if (oath === 'thorn') {
        // Hold through the change of prompt. A player reading the new
        // instruction should have time to react, even on a slow frame.
        await read('for (let i = 0; i < 1800 && !C.watch && !C.retry; i++) advance(1)');
        assert(await read('C.watch > 0 && D.traveller.body().singing'));
        await read('F.tick(480)');
        assert(await read('C.watch > 0 && !C.retry && !D.traveller.caught'), 'holding Call after waking the stone must not kill the rider');
        await read('advance(1)');
        await until('C.escape', 6);
        assert(await read('F.tick(1200); !!C.escape && !C.retry && !C.done.stone'), 'waiting for the ride cue is safe');
      }
      let state, pinned = false;
      for (let i = 0; i < 55; i++) {
        state = await read('advance()');
        if (!pinned && state.done.gate && !state.freed.length && await read('!C.fight && C.routes.length === 2')) {
          const next = oath === 'thorn' ? 'home-spire' : 'home-isles';
          await tap('KeyJ');
          await tap(oath === 'thorn' ? 'ArrowRight' : 'ArrowLeft');
          assert.equal(await read('C.pinned'), next);
          assert.equal(await read('C.mark.voice.id'), next);
          if (oath === 'thorn') assert.equal(await read('JSON.parse(localStorage.getItem("fernweh:42:crossing")).track'), next);
          await tap('KeyJ');
          pinned = true;
        }
        if (state.done.home || state.lost) break;
      }
      assert(pinned && await read('!C.pinned'));
      const details = JSON.stringify(state);
      assert.deepEqual(state.done, { hart: true, stone: true, gate: true, herd: true, home: true, deep: false, fire: false }, details);
      assert.equal(state.oath, oath);
      assert.equal(await read('C.hero.max'), oath === 'mercy' ? 4 : 3);
      assert.equal(await read('C.grace?.phase || null'), oath === 'mercy' ? 'free' : null);
      assert.deepEqual(state.freed, oath === 'mercy' ? ['home-isles', 'home-spire'] : ['home-spire', 'home-isles']);
      for (const stage of ['human', 'horse', 'bird', 'counter', 'choice', 'sunbreak', 'silence', 'escape', 'gate', 'herd',
        'protect', 'bell', 'charge', 'mirrorwind', 'isles', 'sun', 'answer']) {
        assert(state.seen.includes(stage), stage + ' in ' + details);
      }
      assert(!state.seen.includes('dolphin'));
      if (oath === 'mercy') {
        assert(state.seen.includes('windstep'));
        assert.equal(await read('localStorage.getItem("fernweh:42:crossing")'), null);
      }
      await read('F.tick(960); true');
      await view();
      assert(await read('C.light > 0.99 && C.run.time > 7 && D.wonders.whale.reunion === C.run && C.echo'));
      console.log('pass  Complete journey with ' + oath + ', ' + state.freed.join(' then ') + ', ' + Math.round(state.time) + 's');
    }

    await open();
    assert(await read('C.done.home && !C.run && C.echo && C.freed.size === 2 && C.oath === "thorn"'));
    await tap('Enter');
    await read(`const island = D.wonders.list.find(w => w.id === 'home-isles'), [x,y,z] = island.pos;
      F.teleport({ x, y: y + 235, z: z + 365, yaw: 0, pitch: 0, speed: 46 }); F.tick(54); true`);
    assert.match(await view(), /Ride the singer/);
    await tap('KeyR');
    assert(await read('F.step(3); !C.fight && C.refuges.length > 0 && D.flight.state.boost > 0'));
    console.log('pass  The calf, the oath and both voices survive a reload. A return visit gives wind');

    await open();
    await tap('Enter');
    const site = await read(`(() => {
      const wild = D.wonders.list.find(w => /^c-?[0-9]+,/.test(w.id) && ['isles','spire'].includes(w.kind));
      if (!wild) return null;
      const [x,y,z] = wild.pos;
      F.teleport({ x, y: y + 235, z: z + 365, yaw: 0, pitch: 0, speed: 46 });
      F.tick(54);
      return wild.id;
    })()`);
    assert(site, 'a wild tower or floating island');
    assert.match(await view(), /Challenge/);
    await tap('KeyR');
    await until('!!C.fight?.haunt', 2);
    await read(`window.defend = (${pilot.toString()})('thorn', 'wild'); true`);
    for (let i = 0; i < 12 && await read('!!C.fight'); i++) await read('defend()');
    assert(await read(`C.freed.has('${site}')`));
    await open();
    assert(await read(`C.done.home && C.freed.has('${site}')`));
    console.log('pass  The world beyond the bay has its own battles and remembers each freed singer');

    // Fly from the normal checkpoint to the tree, then leave in the middle
    // of the Hart's fall. The reward must already be in the book.
    await tap('Enter');
    await read(`window.grove = (${pilot.toString()})('thorn', 'grove'); true`);
    let grove;
    for (let i = 0; i < 22; i++) {
      grove = await read('grove()');
      if (grove.lost || await read('C.starfall')) break;
    }
    assert(grove.seen.includes('rain') && await read('C.hart?.phase === "fall" && C.awakened.has("home-tree")'), JSON.stringify(grove));
    await tap('Digit1');
    await until('C.form === "bird"', 3);
    await open();
    assert(await read('C.starfall && C.awakened.has("home-tree")'));
    await tap('Enter');
    await read('const a = C.valleys.eyrie.spot; F.walk(a); F.tick(42); true');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyR' });
    await until('C.hero.charge > .92', 2);
    assert.match(await view(), /Starfall/);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyR' });
    const cast = await read(`F.step(14); (() => {
      const q = C.hero.shot;
      return q && { falling: q.falling, power: q.power, height: q.end[1] - C.footing(q.end[0], q.end[2]) };
    })()`);
    assert(cast?.falling && cast.power >= 3 && Math.abs(cast.height - 0.18) < 0.005, JSON.stringify(cast));
    console.log('pass  The Ashen Hart unlocks Starfall before the fall ends. The spell follows the slope after a reload');

    await open();
    await tap('Enter');
    assert(await read('D.traveller.dive({ x: 0, y: -18, z: 28, yaw: 0, speed: 11, quiet: true })'));
    await until('C.canSound', 2);
    await tap('KeyR');
    await until('C.reply?.open', 5);
    assert.match(await view(), /Break its gaze/);
    await tap('KeyR');
    await until('C.done.deep', 2);
    await open();
    assert(await read('C.done.deep && C.done.home'));
    console.log('pass  The reef answers after the reunion. Its optional song has a separate checkpoint');

    // Start with the real save the previous journey made. Fly all the way
    // to the mountain with only bearing and wingbeats. Deliberately lose.
    await tap('Enter');
    await read('F.step(260);true');
    await tap('KeyJ');
    assert(await read('!document.querySelector("#journey [data-route=mountain]").hidden'));
    await tap('ArrowLeft');
    assert(await read('C.trackFire && C.mark === C.mountain && C.distance > 25000'));
    await tap('KeyJ');
    await read(`window.climb = (${expedition.toString()})(); F.tick(12); true`);
    await waitFor('!C.loading', 'load the dragon');
    await until('climb() || C.perch', 270, 6);
    assert(await read('C.perch && D.traveller.body().y > 6200'));
    assert.match(await view(), /crater rim/);
    await tap('KeyF');
    await until('C.camp && C.wyrm?.phase === "bound" && C.form === "human"', 11);
    assert.match(await view(), /Break the red star/);
    await tap('KeyR');
    assert(await read('F.tick(60); !C.wyrm.active && C.wyrm.hearts === 18'));
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyR' });
    await until('C.hero.charge >= .93', 2);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyR' });
    await until('C.wyrm?.window', 5);
    assert.match(await view(), /Dodge now/);
    await until('C.retry?.what === "mountain"', 30, 12);
    await until('C.wyrm?.phase === "bound" && C.hero.health === C.hero.max', 9);
    await open();
    assert(await read('C.camp && !C.done.fire'));
    await tap('Enter');
    await read('F.tick(24); true');
    await waitFor('!C.loading', 'reload the dragon');
    await until('C.wyrm?.phase === "bound" && C.form === "human"', 3);
    console.log('pass  Red Mountain reached on the high wind. Both a death and a reload return to camp');
    await read(`window.win = (${expedition.toString()})("fight"); true`);
    await until('win()', 45, 3);
    assert(await read('C.done.fire && !C.camp && !C.trackFire && C.hero.health === C.hero.max && C.wyrm.phase === "loose"'));
    await view();
    await open();
    await tap('Enter');
    await until('C.form === "bird"', 3);
    await tap('KeyZ');
    assert(await read('F.tick(10); C.done.fire && C.ember > 3 && C.hero.wind > 0'));
    await view();
    assert.match(await read('F.capture(1); document.querySelector("#pulse .wind span").textContent'), /Emberwind/);
    console.log('pass  All three bonds broken without damage. Emberwind persists into another flight');

    await tap('KeyG');
    assert(await read('F.tick(5); C.hero.spell > 8 && C.veil > 0'));
    // Ask an actual hungry pack to pick its quarry. The first hit should
    // leave two wolves closing. A sidestep on the warning must still
    // open a counter even if the jaws miss and contact comes much later.
    await read('F.setTime(19.36); F.walk({ x: 1494, z: 5753, heading: .138 }); F.tick(77); true');
    await tap('Digit3');
    assert(await read(`F.step(1); F.capture(0); C.hero.spell > 6 && Math.abs(
      +document.querySelector("[data-spell=Sunbreak]").style.getPropertyValue("--spent") - C.hero.spell / 9
    ) < .001`));
    assert(await read(`(() => {
      F.tick(12);
      const life = D.living.life, p = D.traveller.body();
      life.mercy = 0;
      life.light = .1;
      const g = window.pack = life.group("wolf", p.x + 2, p.z - 12);
      for (let i = -1; i <= 1; i++) {
        const a = life.spawn("wolf", p.x + 2 + i * 4, p.z - 17 - Math.abs(i) * 1.5, { group: g, hunger: .9 });
        a.heading = Math.PI + .135;
      }
      g.alive = 3;
      life.rebuild();
      life.chooseQuarry(g.members[1]);
      F.tick(28);
      return g.hunt?.id === 0 && C.predator?.sp === "wolf";
    })()`));
    await tap('KeyR');
    await until('C.hero.shot?.wild && C.hero.shot.hit', .5);
    assert(await read('pack.members.filter(a => a.state === "driven").length === 1 && pack.hunt?.id === 0'));
    await until('C.predator?.window', 4, 2);
    assert.match(await view(), /Dodge now/);
    await tap('KeyQ');
    await until('C.hero.counter > 0', .5, 2);
    assert.match(await view(), /Counter now/);
    await read('F.tick(44); true');
    await tap('KeyR');
    await until('!pack.hunt && pack.members.every(a => a.state === "driven")', .5);
    assert.match(await view(), /Pack scattered/);
    assert(await read('C.hero.health === C.hero.max && C.hero.shot.riposte'));
    console.log('pass  The night pack splits after a strike and scatters after a perfect dodge and counter');

    await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({oath:"mercy",hart:true}))');
    await open();
    await tap('Enter');
    await read(`window.resumeRide = (${pilot.toString()})('mercy'); true`);
    await read('for (let i = 0; i < 1200 && !C.watch && !C.retry; i++) resumeRide(1)');
    assert(await read('C.watch > 0 && C.form === "horse"'));
    assert.match(await view(), /Release R/);
    await read('F.tick(720); resumeRide(1)');
    assert.match(await view(), /Stay still/);
    await until('C.escape', 6);
    assert.match(await view(), /Ride clear/);
    await read('for (let i = 0; i < 400 && !C.done.stone && !C.retry; i++) resumeRide(1)');
    assert(await read('C.done.stone && !C.retry && C.hero.health === 4'));
    await open();
    assert(await read('C.done.stone && C.oath === "mercy" && !C.done.gate'));
    console.log('pass  Continue from the Hart, hold through the eye opening, ride clear and keep flight after reload');

    await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({oath:"invalid",hart:true,gate:true,stone:true,home:true,refuges:["home-isles"]}))');
    await open();
    assert(await read('!C.done.hart && !C.done.stone && !C.done.home && !C.done.fire && !C.freed.size'));
    assert.deepEqual(logs.filter(l => /^(error|exception)/.test(l)), []);
    console.log('pass  Out-of-order progress is ignored. No page or WebGL errors');
  });
} finally {
  await server.close();
}
