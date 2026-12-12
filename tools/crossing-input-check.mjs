// Exercise the ordinary controls in a fresh profile. No teleportation or
// combat state injection. A virtual standard pad supplies button edges and
// records the requests a browser would send to its two motors.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const virtualPad = `
  window.motors = [];
  window.pad = {
    connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: { playEffect(name, values) { motors.push({ name, ...values }); } },
  };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  window.press = (n, on) => Object.assign(pad.buttons[n], { pressed: on, value: Number(on) });
`;

const server = await startServer({ quiet: true });
async function exercise(width, height, mobile) {
  await withPage({ width, height, mobile }, async ({ send, evaluate: read, waitFor, sleep, logs }) => {
    if (!mobile) await send('Page.addScriptToEvaluateOnNewDocument', { source: virtualPad });
    async function open(query = '&paused=1') {
      await send('Page.navigate', { url: server.url + '?mode=title&quality=.8&seed=42' + query });
      await waitFor('window.__fernweh?.ready', 'a playable title');
      await read('window.F = __fernweh; F.pause(); window.D = F.debug; window.C = D.crossing; F.step(270); true');
    }
    const step = n => read(`F.step(${n}); true`);
    const until = async (condition, limit = 1200) => {
      const met = await read(`(() => {
        for (let i = 0; i < ${limit}; i++) {
          if (${condition}) { F.step(1); return true; }
          F.tick(1);
        }
        return false;
      })()`);
      assert(met, condition);
    };
    const touch = (type, x, y) => send('Input.dispatchTouchEvent', {
      type, touchPoints: x === undefined ? [] : [{ id: 1, x, y, force: 1, radiusX: 4, radiusY: 4 }],
    });
    async function tap(selector, word = '') {
      const xy = await read(`(() => {
        const el = [...document.querySelectorAll('${selector}')].find(b => !'${word}' || b.textContent === '${word}');
        if (!el) return null;
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        return el.contains(document.elementFromPoint(x, y)) ? [x, y] : null;
      })()`);
      assert(xy, selector + ' ' + word + ' must be visible and tappable');
      await touch('touchStart', ...xy);
      await touch('touchEnd');
      await sleep(85);
    }
    const button = id => read(`press(${id}, true); F.step(1); press(${id}, false); F.step(2); true`);
    await open();
    if (mobile) {
      await tap('#begin');
      await step(255);
      const words = await read('[...document.querySelectorAll(".pad")].map(p => p.textContent).sort()');
      assert.deepEqual(words, ['Dodge', 'Leap', 'Run', 'Strike']);
      await touch('touchStart', 83, height - 88);
      await touch('touchMove', 83, height - 148);
    } else {
      await button(0);
      assert(await read('D.input.usingPad && F.info().mode === "fly"'));
      await step(255);
      await read('pad.axes[1] = -1');
    }
    await until('C.hart?.active');
    if (mobile) await touch('touchEnd');
    else await read('pad.axes[1] = 0');
    await until('C.hart?.phase === "paw"');
    const time = await read('C.time');
    if (mobile) {
      await tap('#more');
      await tap('#menu [data-key=KeyJ]');
      await step(36);
      assert(await read('!document.querySelector("#journal").hidden'));
      await tap('#journal .close');
    } else {
      await button(9);
      assert(await read('!document.querySelector("#keys").hidden && document.querySelector(".crossing-help").textContent.includes("LB")'));
      await button(8);
      assert(await read('!document.querySelector("#journal").hidden'));
      await step(36);
      await button(1);
    }
    assert(Math.abs(await read('C.time') - time) < .025);
    assert(await read('!C.hero.shot && C.form === "human"'));
    await until('C.hart.window');
    await step(12);
    if (mobile) await tap('.pad', 'Dodge');
    else await button(4);
    await until('C.hero.counter > 0 && C.hero.roll > .26', 125);
    if (mobile) await tap('.pad', 'Strike');
    else await button(2);
    await until('C.hart.hearts === 9', 75);
    assert.equal(await read('C.hero.health'), 3);
    if (mobile) {
      // A saved oath wakes on hooves. Dodge and Flare must be tappable
      // during the descent, while neither flying nor dashing is available.
      await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({oath:"mercy"}))');
      await open('');
      await tap('#begin');
      await step(236);
      assert(await read('C.form === "horse" && ![...document.querySelectorAll(".pad")].some(p => ["Dash","Fly","Ward"].includes(p.textContent))'));
      await tap('.pad', 'Dodge');
      await step(12);
      assert(await read('C.hero.roll < .2'));
      await step(115);
      await tap('.pad', 'Flare');
      await step(5);
      assert(await read('C.hero.burst && C.hero.spell > 5'));
      assert(await read('F.capture(0); !!document.querySelector(".pad.cooling[data-cast=spell]") && +document.querySelector("[data-spell=Sunbreak]").style.getPropertyValue("--spent") > .94'));
      await tap('.pad', 'Human');
      await step(52);
      assert(await read('C.form === "human" && C.hero.spell > 5'));
      assert(await read('F.capture(0); !!document.querySelector(".pad.cooling[data-cast=spell]")'));
      await tap('.pad', 'Horse');
      await step(52);
      assert(await read('C.form === "horse"'));
      await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({oath:"thorn",stone:true,gate:true,herd:true}))');
      await open('');
      await tap('#begin');
      await step(210);
      await tap('.pad', 'Dash');
      await step(12);
      await tap('.pad', 'Ward');
      await step(6);
      assert(await read('C.form === "bird" && C.hero.wind > 3 && C.veil > 1'));
      assert.equal(await read('F.capture(0); document.querySelectorAll(".pad.cooling[data-cast]").length'), 2);
      await tap('#more');
      await tap('#menu [data-key=KeyJ]');
      await tap('#journey [data-route="home-spire"]');
      assert.equal(await read('C.pinned'), 'home-spire');
      await tap('#journal .close');
      await step(30);
      assert(await read('C.form === "bird" && !D.traveller.body().landing'));
    } else {
      assert(await read('motors.some(m => m.name === "dual-rumble" && m.strongMagnitude > .4)'));
      // A player who has freed the arch can choose either bearing with
      // the D-pad. Closing the journal must not trigger a transformation.
      await read('localStorage.setItem("fernweh:42:crossing", JSON.stringify({oath:"mercy",hart:true,stone:true,gate:true}))');
      await open('');
      await button(0);
      await step(30);
      await button(8);
      await button(15);
      assert.equal(await read('C.pinned'), 'home-spire');
      await button(14);
      assert.equal(await read('C.pinned'), 'home-isles');
      await button(1);
      await step(35);
      assert(await read('C.form === "bird" && !C.hero.wind && !D.traveller.body().landing'));
    }
    assert.equal(await read('D.renderer.gl.getError()'), 0);
    assert.deepEqual(logs.filter(l => /^(exception|error)/.test(l)), []);
    console.log('pass  ' + (mobile ? 'Touch ' + width + ' × ' + height : 'Standard gamepad') + ' · approach, pause, counter, unlocks and route choice');
  });
}
try {
  await exercise(1080, 608, false);
  await exercise(844, 390, true);
  await exercise(390, 844, true);
} finally {
  await server.close();
}
