// Follow the bearings on the real terrain, at normal simulation speed. The
// controller reads the traveller and taps ordinary keys. Neither route moves
// a body or changes the world through the debug API. Only the isolated test
// of a far refuge uses a placement, after closing and reopening the game.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function pilot(reefFirst, wild = false) {
  const F = window.__fernweh, D = F.debug, c = D.crossing;
  const keys = new Set(), visits = new Set(), passes = new Set();
  const key = (code, held) => {
    if (keys.has(code) === held) return;
    window.dispatchEvent(new KeyboardEvent(held ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
    if (held) keys.add(code);
    else keys.delete(code);
  };
  const release = () => { for (const code of keys) key(code, false); };
  const tap = code => { key(code, true); key(code, false); };
  const turn = (b, p) => {
    const delta = Math.atan2(p[0] - b.x, b.z - p[2]) - b.yaw;
    return Math.atan2(Math.sin(delta), Math.cos(delta));
  };
  function steer(b, p, height) {
    const angle = turn(b, p), bank = angle - 0.345 * b.roll;
    key('KeyD', bank > 0.045);
    key('KeyA', bank < -0.045);
    if (b.form === 'bird') {
      const pitch = Math.max(-0.42, Math.min(0.48, (height - b.y) / 150));
      key('KeyW', b.pitch < pitch - 0.075);
      key('KeyS', b.pitch > pitch + 0.075);
      key('Space', height > b.y + 22 || b.speed < 36);
    } else key('KeyW', Math.abs(angle) < 1.3);
  }
  let last = -10;
  function change() {
    release();
    if (c.time - last > 2.4) { tap('KeyF'); last = c.time; }
  }
  function fight(h) {
    release();
    const round = [h.haunt || (h.elder ? 'last' : 'first'), h.cycle, h.follow].join('/');
    if (h.ready && h.aimed && h.time > 0.67) tap('KeyR');
    if (h.phase === 'hush') visits.add('silence');
    if (h.phase === 'echo' && h.time > 0.93) { visits.add('answer'); tap('KeyR'); }
    if (h.phase === 'rush' && h.time > h.impact - 0.34 && !passes.has(round)) {
      visits.add(h.volley ? 'star' : 'dive');
      tap(passes.size % 2 ? 'KeyE' : 'KeyQ');
      passes.add(round);
    }
    if (h.counter > 0) visits.add('counter');
  }
  function swim(b) {
    if (c.done.deep) return change();
    const e = c.distance < 300 && c.distance > 31 && !c.reply ? turn(b, c.mark.pos) : 0;
    key('KeyA', e < -0.13);
    key('KeyD', e > 0.13);
    key('KeyS', b.depth < (reefFirst ? 14 : 123));
    key('ShiftLeft', !reefFirst && b.depth < 105);
    if (c.canSound && !c.reply && (c.distance < 28 || !reefFirst)) {
      visits.add(b.depth >= 120 ? 'abyss' : 'reef');
      tap('KeyR');
    }
    if (c.reply?.time > 3.1) tap('KeyR');
  }
  function ride(b) {
    if (c.done.stone) return change();
    if (c.escape) {
      visits.add('escape');
      release();
      key('KeyW', true);
      key('ShiftLeft', true);
      if (c.escape.time > 0.36 && c.escape.time < 0.62) key('Space', true);
    } else if (c.near || c.watch) {
      if (c.watch) visits.add('vigil');
      key('KeyW', false);
      key('KeyA', false);
      key('KeyD', false);
      key('KeyR', b.speed < 0.5 && !c.watch);
    } else steer(b, c.mark.pos);
  }
  function fly(b) {
    const ground = D.land.heightAt(b.x, b.z), p = c.mark.pos;
    if (!c.done.deep && (!reefFirst || c.done.stone)) {
      const dive = c.done.stone ? c.distance < 122 && ground < -11 : c.time > 33.85 && ground < -13;
      if (dive && b.agl < 98 && c.time - last > 3) change();
      else if (c.done.stone) {
        steer(b, p, c.distance > 1200 ? 108 : 48);
        key('Space', b.speed < 96 && c.distance > 600 && b.y < 139);
      } else if (c.time > 40) steer(b, [0, 0, 0], 64);
    } else if (!c.done.stone) {
      steer(b, p, p[1] + 46);
      if (c.distance < 105 && c.time - last > 3 && ground > -0.5) change();
    } else steer(b, p, p[1]);
  }
  function advance() {
    const b = D.traveller.body();
    if (D.traveller.caught) throw new Error('taken at ' + c.time + ' in ' + b.form);
    visits.add(b.form);
    if (c.fight) fight(c.fight);
    else if (c.done.home || !c.done.gate || b.landing || b.surfacing) release();
    else if (b.form === 'dolphin') swim(b);
    else if (b.form === 'human') ride(b);
    else fly(b);
    F.tick(10);
  }
  return () => {
    for (let i = 0; i < 90 && (wild ? c.fight : !c.done.home); i++) advance();
    F.step(1);
    return { time: c.time, done: c.done, visits: [...visits], form: F.info().form, mark: c.mark?.kind, distance: c.distance };
  };
}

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
    await tap('Enter');
    await until('C.fight?.phase === "open" && C.fight.aimed', 30);
    assert.match(await view(), /Tap R/);
    const held = await read('C.time');
    await tap('KeyJ');
    assert(await read('F.step(45); !document.querySelector("#journal").hidden && !document.querySelector("#journey").hidden'));
    assert.equal(await read('C.time'), held);
    await tap('KeyJ');
    await tap('KeyP');
    assert.equal(await read('F.step(24); F.info().mode'), 'photo');
    assert.equal(await read('C.time'), held);
    await tap('KeyP');
    await tap('KeyR');
    await until('C.fight.hearts === 2', 1);
    await until('C.fight.rolling', 4);
    assert.match(await view(), /Roll now/);
    await tap('KeyQ');
    await until('C.fight.counter > 0', 1);
    await until('C.fight.ready && C.fight.aimed', 5);
    await tap('KeyR');
    await until('C.done.gate', 4);
    assert.equal(await read('localStorage.getItem("fernweh:42:crossing")'), null);
    console.log('pass  Real key taps, journal and photo pause, first counter, no writes in stepped play');

    await open('&paused=1&filter=0');
    await tap('Enter');
    await until('D.traveller.caught?.by === "hollow"', 65);
    await until('!D.traveller.caught', 14);
    assert(await read('!C.done.gate && D.traveller.form === "bird" && !C.retry'));
    await until('C.fight?.phase === "arrive"', 24);
    await view();
    console.log('pass  A loss returns the traveller to the arch and the next attempt is playable');

    for (const reef of [false, true]) {
      await open(reef ? '' : '&paused=1');
      await tap('Enter');
      await read(`window.advance = (${pilot.toString()})(${reef}); true`);
      let state;
      for (let i = 0; i < 40; i++) {
        state = await read('advance()');
        if (state.done.home) break;
      }
      assert.deepEqual(state.done, { gate: true, stone: true, deep: true, home: true }, JSON.stringify(state));
      for (const stage of ['bird', 'human', 'dolphin', 'vigil', 'escape', 'star', 'dive', 'counter', 'silence', 'answer', reef ? 'reef' : 'abyss']) {
        assert(state.visits.includes(stage), stage + ' in ' + JSON.stringify(state));
      }
      await read('F.tick(960); true');
      await view();
      assert(await read('C.light > 0.99 && C.run.time > 7 && D.wonders.whale.reunion === C.run'));
      console.log('pass  Complete crossing by ' + (reef ? 'horse then reef' : 'abyss then horse') + ', ' + Math.round(state.time) + 's');
    }
    await open();
    assert(await read('C.done.home && !C.run && C.freed.size === 0'));
    await tap('Enter');
    await read(`const island = D.wonders.list.find(w => w.id === 'home-isles'), [x,y,z] = island.pos;
      F.teleport({ x, y: y + 235, z: z + 365, yaw: 0, pitch: 0, speed: 46 }); F.tick(54); true`);
    assert.match(await view(), /Challenge/);
    await tap('KeyR');
    await until('C.fight?.haunt === "isles"', 2);
    await read('window.defend = (' + pilot.toString() + ')(true, true); true');
    for (let i = 0; i < 10 && await read('!!C.fight'); i++) await read('defend()');
    assert(await read('C.freed.has("home-isles")'));
    await open();
    assert(await read('C.done.home && C.freed.has("home-isles")'));
    await tap('Enter');
    await read(`const spot = D.wonders.list.find(w => w.id === 'home-isles').pos;
      F.teleport({ x: spot[0], y: spot[1] + 240, z: spot[2] + 365, yaw: 0, pitch: 0, speed: 44 }); F.tick(54); true`);
    assert.match(await view(), /Ride the singer/);
    await tap('KeyR');
    assert(await read('F.step(3); !C.fight && C.refuges.length === 1 && D.flight.state.boost > 0'));
    console.log('pass  The calf and refuge survive reloads. A return visit gives wind instead of a fight');
    await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({gate:false,stone:true,home:true,refuges:["home-isles"]}))');
    await open();
    assert(await read('!C.done.stone && !C.done.home && !C.freed.size'));
    assert.deepEqual(logs.filter(l => /^(error|exception)/.test(l)), []);
    console.log('pass  Out-of-order progress is ignored. No page or WebGL errors');
  });
} finally {
  await server.close();
}
