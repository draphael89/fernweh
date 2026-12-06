// Exercise the title's lazy modes in Chromium, including a preloaded Hunt and a failed model fetch.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    async function title(query = '') {
      await send('Page.navigate', { url: server.url + '?mode=title&paused=1&seed=42&quality=1' + query });
      await waitFor('window.__fernweh?.ready && __fernweh.info().mode === "title"', 'title');
    }
    const click = (...ids) => evaluate(`for (const id of ${JSON.stringify(ids)}) document.getElementById(id).click(); true`);
    const loaded = (suffix) => evaluate(`performance.getEntriesByType('resource').some(r => r.name.endsWith(${JSON.stringify(suffix)}))`);
    const flight = () => waitFor('__fernweh.info().mode === "fly"', 'selected mode to start');
    async function checkDuel() {
      await flight();
      await evaluate('__fernweh.step(2); true');
      assert.equal(await evaluate('__fernweh.hunt.duel.state'), 'fighting');
      assert.equal(await evaluate('__fernweh.hunt.duel.wizards.filter(w => w.id === 1 && w.shown).length'), 1);
      assert.equal(await evaluate('__fernweh.hunt.rules.shapes'), false);
    }

    await title();
    assert.equal(await loaded('/hunt/index.js'), false);
    assert.equal(await loaded('/hunt/duel.js'), false);
    await click('hunt', 'duel-btn');
    await flight();
    assert.equal(await evaluate('!!__fernweh.hunt && !__fernweh.hunt.duel && __fernweh.hunt.rules.shapes'), true);
    assert.equal(await loaded('/hunt/duel.js'), false);

    await title('&hunt=a');
    assert.equal(await loaded('/hunt/duel.js'), false);
    await evaluate(`window.originalHunt = __fernweh.hunt;
      window.solidsBefore = __fernweh.debug.renderer.solids.length;
      const originalFetch = window.fetch;
      window.fetch = (...args) => {
        if (String(args[0]).endsWith('/bird.hero')) {
          window.fetch = originalFetch;
          return Promise.resolve(new Response(null, {status: 503}));
        }
        return originalFetch(...args);
      }; true`);
    await click('duel-btn', 'begin');
    await waitFor("document.getElementById('toast').textContent.includes('try again')", 'retry after a failed model fetch');
    assert.equal(await evaluate('__fernweh.info().mode'), 'title');
    assert.equal(await evaluate('__fernweh.hunt === originalHunt && !originalHunt.duel && originalHunt.rules.shapes'), true);
    assert.equal(await evaluate('__fernweh.debug.renderer.solids.length - solidsBefore'), 0);
    await click('duel-btn', 'hunt', 'sea', 'duel-btn');
    await checkDuel();
    assert.equal(await evaluate('__fernweh.hunt === originalHunt'), true);
    assert.equal(await evaluate('__fernweh.debug.renderer.solids.length - solidsBefore'), 1);

    await title();
    await click('duel-btn', 'begin');
    await checkDuel();
    await title('&hunt=a&duel=1');
    await evaluate('window.originalDuel = __fernweh.hunt.duel; window.solidsBefore = __fernweh.debug.renderer.solids.length; true');
    await click('duel-btn');
    await checkDuel();
    assert.equal(await evaluate('__fernweh.hunt.duel === originalDuel && __fernweh.debug.renderer.solids.length === solidsBefore'), true);

    assert.deepEqual(logs.filter(s => /^(error|exception):/.test(s)), []);
    console.log('Passed lazy Hunt, cold Duel, preloaded Hunt → Duel with retry, direct Duel URL and rapid title choices.');
  });
} finally {
  await server.close();
}
