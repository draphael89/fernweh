// The human story owns the title. Hunt and Duel are separate, direct entries.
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

    // A second bird download used to be needed before the Duel could start.
    // Reject one if it is attempted. Both birds should share the first upload.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const nativeFetch = window.fetch;
      window.birdsFetched = 0;
      window.fetch = (...args) => {
        if (String(args[0]).endsWith('/bird.hero') && ++birdsFetched > 1) {
          return Promise.resolve(new Response(null, { status: 503 }));
        }
        return nativeFetch(...args);
      };` });

    await title();
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#title button:not([hidden])")].map(b => b.id)'), ['begin']);
    assert.equal(await loaded('/hunt/index.js'), false);
    assert.equal(await loaded('/hunt/duel.js'), false);
    await click('begin', 'begin');
    await flight();
    assert(await evaluate('__fernweh.step(3); !__fernweh.hunt && __fernweh.debug.crossing.form === "human"'));

    await title('&hunt=a');
    assert.equal(await loaded('/hunt/duel.js'), false);
    await click('begin', 'begin');
    await flight();
    assert(await evaluate('!!__fernweh.hunt && !__fernweh.hunt.duel && __fernweh.hunt.rules.shapes'));
    assert.equal(await loaded('/hunt/duel.js'), false);

    await title('&duel=1');
    assert.equal(await loaded('/hunt/duel.js'), false, 'a stray duel flag cannot bypass the story');
    await title('&hunt=a&duel=1');
    await evaluate('window.originalDuel = __fernweh.hunt.duel; window.solidsBefore = __fernweh.debug.renderer.solids.length; true');
    await click('begin', 'begin');
    await checkDuel();
    assert(await evaluate('__fernweh.hunt.duel === originalDuel && __fernweh.debug.renderer.solids.length === solidsBefore'));
    assert.equal(await evaluate('birdsFetched'), 1);
    assert(await evaluate(`(() => {
      const bodies = __fernweh.debug.renderer.solids;
      const rival = bodies.find(b => b.who === 'rival');
      const player = bodies.find(b => b !== rival && b.hero?.vao === rival.hero.vao);
      return player && player.hero.bones !== rival.hero.bones;
    })()`));
    assert.deepEqual(logs.filter(s => /^(error|exception):/.test(s)), []);
    console.log('Passed human opening, separate Hunt and Duel URLs, repeated clicks, and two independent poses on one bird mesh.');
  });
} finally {
  await server.close();
}
