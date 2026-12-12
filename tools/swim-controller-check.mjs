// A standard Gamepad through free flight, reef discovery and return to flight.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    const title = async () => {
      await send('Page.navigate', { url: server.url + '?roam=1&mode=title&paused=1&quality=1&seed=42' });
      await waitFor('window.__fernweh?.ready && __fernweh.info().mode === "title"', 'title');
      await evaluate(`window.pad = {mapping:'standard',connected:true,axes:[0,0,0,0],
        buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
        Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});true`);
    };
    const button = (i, pressed) => evaluate(`pad.buttons[${i}]={pressed:${pressed},value:${Number(pressed)}};true`);
    const step = n => evaluate(`__fernweh.step(${n});__fernweh.info()`);
    async function press(i, ticks = 2) {
      await button(i, true);
      const result = await step(ticks);
      await button(i, false);
      await step(1);
      return result;
    }
    const focused = () => evaluate('document.activeElement.id');
    async function checkNotices() {
      // A paused replay refreshes the normal HUD during capture.
      await evaluate('__fernweh.capture(1);true');
      await waitFor(`['toast','region'].every(id => {
        const el = document.getElementById(id);
        return el.classList.contains('show') && Number(getComputedStyle(el).opacity) > .3;
      })`, 'simultaneously visible arrival and sounding', 2400);
      const notice = await evaluate(`(() => {
        const toast = document.getElementById('toast'), region = document.getElementById('region');
        return { echo:toast.innerText, zone:region.innerText,
          gap:region.getBoundingClientRect().top - toast.getBoundingClientRect().bottom };
      })()`);
      assert.match(notice.echo, /hollow arch|Gorgonian Gate/i);
      assert.equal(notice.zone, 'Sunlit Reef');
      assert.ok(notice.gap >= 8, 'arrival must leave room for the sounding');
      return notice.gap;
    }

    await title();
    // Free flight has two choices. A held stick moves once, even across a wrap.
    await press(14, 24);
    assert.equal(await focused(), 'unbound');
    await press(14);
    assert.equal(await focused(), 'begin');
    await press(15);
    assert.equal(await focused(), 'unbound');
    await press(15);
    assert.equal(await focused(), 'begin');
    await evaluate('pad.axes[1]=.9;true');
    await step(40);
    assert.equal(await focused(), 'unbound', 'a held stick moves one option');
    assert.equal(await evaluate('document.activeElement.matches(":focus-visible")'), true);
    await evaluate('pad.axes[1]=0;true');
    await step(2);
    await press(13);
    assert.equal(await focused(), 'begin');
    assert.equal((await press(0, 85)).form, 'bird');
    assert(await evaluate('__fernweh.debug.flight.state.flapEffort < .01'), 'holding A to begin must not flap');
    await press(1);
    assert.equal((await step(520)).form, 'dolphin', 'B over open water must plunge');
    await press(1);
    assert.equal((await step(260)).form, 'bird');

    // The former sea shortcut remains a fixture for repeatable comparisons
    // at the gate. The public dive above has to work independently of it.
    async function reef() {
      await title();
      await evaluate('__fernweh.begin(true); true');
    }
    await reef();
    const entry = await step(85);
    assert.equal(entry.form, 'dolphin');
    assert.ok(entry.depth >= 10);
    await button(8, true);
    await step(1);
    assert.match(await evaluate("document.getElementById('prompt').innerText"), /View.*Back/);
    await press(8, 150);
    const landscapeGap = await checkNotices();
    const found = await step(320);
    assert.ok(found.found.includes('sea-0.0'), 'a controller-only swimmer must reach the home landmark');
    await press(1);
    assert.equal((await step(260)).form, 'bird', 'B should surface and return to flight');

    // An injected Gamepad bypasses Chromium's native user-activation path.
    // If autoplay suspended the first resume, a later trusted input must recover it.
    const audioState = '__fernweh.debug.audio._debug().contextState';
    if (await evaluate(audioState) === 'suspended') {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyU', key: 'u', windowsVirtualKeyCode: 85, text: 'u' });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyU', key: 'u', windowsVirtualKeyCode: 85 });
      await waitFor(audioState + ' === "running"', 'keyboard audio activation', 5000);
    }

    // Repeat the fixed reef entry for the two throttle hands and pitch combinations.
    async function thrust(i, vertical, rise = false) {
      await reef();
      await evaluate(`pad.axes[1]=${vertical};true`);
      if (rise) await button(0, true);
      return press(i, 160);
    }
    const lt = await thrust(6, 0), rt = await thrust(7, 0);
    assert.deepEqual(lt.body, rt.body);
    assert.ok(rt.depth >= 10 && rt.speed > 65);
    const down = await thrust(7, 1), up = await thrust(7, 0, true);
    assert.ok(down.depth > rt.depth + 2 && up.depth < rt.depth - 4);
    if (await evaluate(audioState) === 'suspended') {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 630, y: 325, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 630, y: 325, button: 'left', clickCount: 1 });
      await waitFor(audioState + ' === "running"', 'pointer audio activation', 5000);
    }
    // The same notices are reachable with ordinary keyboard controls in portrait.
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 568, deviceScaleFactor: 1, mobile: false });
    await title();
    async function key(code, key, windowsVirtualKeyCode, text, ticks = 0) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode, text });
      if (ticks) await step(ticks);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode });
    }
    await key('Tab', 'Tab', 9);
    assert.equal(await focused(), 'begin');
    await key('Enter', 'Enter', 13, '\r');
    assert.equal((await step(120)).form, 'bird');
    await key('KeyF', 'f', 70, 'f');
    assert.equal((await step(520)).form, 'dolphin');
    await reef();
    assert.equal((await step(14)).form, 'dolphin');
    await key('KeyR', 'r', 82, 'r', 150);
    const portraitGap = await checkNotices();
    assert.deepEqual(logs.filter(s => /^(error|exception):/.test(s)), []);
    console.log('Controller entered the sea, sounded and found the reef gate, and surfaced to fly.');
    console.log('At matched thrust, level / diving / rising depths were', rt.depth, down.depth, up.depth, 'metres.');
    console.log('Visible sounding and arrival spacing in landscape / portrait was', landscapeGap, portraitGap, 'pixels.');
  });
} finally {
  await server.close();
}
