// Real keyboard entry, a swim through the fossil gallery and a descent to the Ember Vents.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHero } from '../src/render/hero-mesh.js';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function findBeakTip() {
  const bytes = await readFile(new URL('../assets/dolphin.hero', import.meta.url));
  const { header, base } = parseHero(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const attrs = header.attributes, offset = base + attrs.position.offset;
  let tip = 0;
  for (let i = 1; i < header.vertices; i++) {
    if (bytes.readFloatLE(offset + 12 * i + 8) < bytes.readFloatLE(offset + 12 * tip + 8)) tip = i;
  }
  const readBytes = (attr) => [...bytes.subarray(base + attr.offset + 4 * tip, base + attr.offset + 4 * tip + 4)];
  return {
    rest: [0, 1, 2].map(axis => bytes.readFloatLE(offset + 12 * tip + 4 * axis)),
    joints: readBytes(attrs.joints), weights: readBytes(attrs.weights).map(weight => weight / 255),
  };
}

function vaultPixels() {
  const game = window.__fernweh, r = game.debug.renderer, { gl, width, height } = r;
  const vault = r.undersea.vault, draw = vault.draw;
  function capture(enabled) {
    // A true return owns the pass, including the shadow. This also suppresses the loading fallback.
    vault.draw = enabled ? draw : () => true;
    r.frameCount = 39;
    r.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const image = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return image;
  }
  try {
    const empty = capture(false), vaultView = capture(true);
    let visible = 0;
    for (let i = 0; i < empty.length; i += 4) {
      if (Math.max(...[0, 1, 2].map(axis => Math.abs(vaultView[i + axis] - empty[i + axis]))) > 10) visible++;
    }
    return { visible, close: vault.batches[0].count, error: gl.getError() };
  } finally {
    vault.draw = draw;
  }
}

async function checkContacts(tip) {
  const game = window.__fernweh, { land, traveller, camera, renderer } = game.debug;
  const { loadFossilVault } = await import('/src/render/fossil-vault-mesh.js');
  const { nearbySeaSites } = await import('/src/world/sea-sites.js');
  game.teleport({ x: -52, y: 50, z: -105 });
  const site = nearbySeaSites(land.seed, -52, -105, land).find(s => s.id === 'sea-home-fossil');
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  const [form] = await loadFossilVault(), triangles = [];
  for (let i = 0; i < form.index.length; i += 3) {
    const points = [0, 1, 2].map(j => form.position.slice(3 * form.index[i + j], 3 * form.index[i + j] + 3));
    if (points.some(p => p[0] > 8)) triangles.push(points);
  }

  // Ray crossings at the beak's exact height and lateral position. The home
  // gallery is rigid, so its native near mesh can be tested in vault coordinates.
  function rockAt(x, y, z) {
    let left = Infinity, right = -Infinity, exits = 0, gap = Infinity;
    for (const [a, b, c] of triangles) {
      if (y < Math.min(a[1], b[1], c[1]) || y > Math.max(a[1], b[1], c[1]) ||
          z < Math.min(a[2], b[2], c[2]) || z > Math.max(a[2], b[2], c[2])) continue;
      const by = b[1] - a[1], bz = b[2] - a[2], cy = c[1] - a[1], cz = c[2] - a[2];
      const det = by * cz - bz * cy;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((y - a[1]) * cz - (z - a[2]) * cy) / det;
      const v = (by * (z - a[2]) - bz * (y - a[1])) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const surface = a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]);
      if (surface < 8) continue;
      left = Math.min(left, surface);
      right = Math.max(right, surface);
      gap = Math.min(gap, Math.abs(surface - x));
      if (surface > x) exits++;
    }
    return { inside: x > left && x < right && exits % 2 === 1, gap };
  }

  // Run the renderer's own bone animation every physics tick. The geometry and
  // pixel checks above already draw the live GPU scene; there is no need to
  // redraw the entire reef 540 more times just to read its skin matrices.
  const model = Object.create(renderer.dolphin);
  model.matrices = new Float32Array(renderer.dolphin.matrices.length);
  model.mesh = { setBones() {}, draw() {} };
  model.shader = { use() {} };
  function posedTip() {
    const pose = traveller.pose(1);
    model.draw({}, { pose, camera: { mode: 'chase', pos: pose.pos } }, {});
    const m = model.matrices, p = [...pose.pos];
    const [x, y, z] = tip.rest;
    for (let j = 0; j < 4; j++) for (let axis = 0; axis < 3; axis++) {
      const k = 16 * tip.joints[j] + axis;
      p[axis] += tip.weights[j] * (m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
    }
    const dx = p[0] - site.x, dz = p[2] - site.z;
    return [c * dx + s * dz, p[1] - site.floor, -s * dx + c * dz];
  }

  const approaches = [];
  for (const speed of [32, 75]) for (const angle of [0, .32]) {
    const x = 9.5, z = 2.21 - 8.5 * Math.tan(angle);
    traveller.dive({
      x: site.x + c * x - s * z, y: site.floor + 16.24367, z: site.z + s * x + c * z,
      yaw: site.yaw + Math.PI / 2 + angle, pitch: 0, speed, quiet: true,
    });
    camera.snap();
    for (let i = 0; i < 24; i++) traveller.aim(.03);
    game.capture(1);
    posedTip();
    const actual = renderer.dolphin.matrices;
    const matrixError = model.matrices.reduce((worst, value, i) => Math.max(worst, Math.abs(actual[i] - value)), 0);
    let inside = 0, gap = Infinity;
    for (let i = 0; i < 135; i++) {
      game.tick(1);
      const rock = rockAt(...posedTip());
      if (rock.inside) inside++;
      gap = Math.min(gap, rock.gap);
    }
    approaches.push({ speed, angle, inside, gap, matrixError });
  }
  return { approaches, positiveControl: rockAt(20.3, 16, 2.2).inside, error: renderer.gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&seed=42&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready', 'title');
    const requests = () => evaluate("performance.getEntriesByType('resource').filter(r => new URL(r.name).pathname.endsWith('/fossil-vault.bin')).length");
    assert.equal(await requests(), 0, 'flight should not fetch the vault mesh');
    const button = await evaluate(`window.game = __fernweh; game.setTime(14);
      const b = document.getElementById('sea').getBoundingClientRect(); ({ x: b.x+b.width/2, y: b.y+b.height/2 })`);
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
    assert.equal(await evaluate('game.info().form'), 'dolphin');
    let held = '';
    async function swim(ticks, keys = '') {
      for (const key of new Set(held + keys)) {
        if (held.includes(key) === keys.includes(key)) continue;
        const shift = key === '+';
        await send('Input.dispatchKeyEvent', {
          type: keys.includes(key) ? 'keyDown' : 'keyUp', key: shift ? 'Shift' : key,
          code: shift ? 'ShiftLeft' : 'Key' + key.toUpperCase(), windowsVirtualKeyCode: shift ? 16 : key.toUpperCase().charCodeAt(0),
        });
      }
      held = keys;
      await evaluate(`game.step(${ticks}); true`);
    }
    await swim(411);
    await swim(84, '+');
    await swim(18);
    await swim(24, 'as');
    await swim(84, 's');
    assert.equal(await evaluate('game.debug.renderer.undersea.vault.ready'), true);
    const first = await evaluate(`(${vaultPixels.toString()})()`);
    await swim(18, 'as');
    await swim(90, 's');
    await swim(28);
    await swim(105, 's');
    await swim(48, 'd');
    await swim(45);
    const entrance = await evaluate(`(${vaultPixels.toString()})()`);
    assert.ok(first.visible > 1400 && entrance.visible > 8000 && entrance.close > 0, 'approach and entrance show the actual sculpt');
    assert.deepEqual([first.error, entrance.error], [0, 0]);
    assert.equal(await requests(), 1);
    await swim(208);
    await swim(8, 'ds');
    await swim(180, 's');
    await swim(240, '+s');
    await swim(140, 's');
    await swim(175, 'as');
    await swim(100, 's');
    await swim(75);
    const state = await evaluate('game.info()');
    for (const id of ['sea-0.0', 'sea-home-fossil', 'sea-home-vents']) assert.ok(state.found.includes(id), 'missed ' + id);
    assert.ok(state.depth > 390);
    const tip = await findBeakTip();
    const result = await evaluate(`(${checkContacts.toString()})(${JSON.stringify(tip)})`);
    assert.ok(result.positiveControl, 'the ray must detect the rock intersected by the old snout');
    for (const approach of result.approaches) {
      assert.ok(approach.matrixError < 1e-6, 'the per-tick pose must match the matrices used in the rendered frame');
      assert.equal(approach.inside, 0, 'posed beak entered stone on approach ' + JSON.stringify(approach));
      assert.ok(approach.gap < 1, 'the approach missed the rock');
    }
    assert.equal(result.error, 0);
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
    console.log(`Vault pixels at approach and entry: ${first.visible} / ${entrance.visible}. ` +
      `Three discoveries, final depth ${state.depth} m. All four posed-beak approaches cleared the near mesh.`);
  });
} finally {
  await server.close();
}
