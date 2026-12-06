// Exercise the actual WebGL planting and terrain updates under the attachment and
// filtering limits seen on mobile GPUs. Full-precision planting must survive in every pass.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';
import { BATCH_WIDTH } from '../src/shaders/plants.js';

function limitPlanting(width, outputs, floatLinear) {
  const proto = WebGL2RenderingContext.prototype;
  const getExtension = proto.getExtension, storage = proto.texStorage2D, status = proto.checkFramebufferStatus;
  const planting = new WeakSet();
  proto.getExtension = function(name) {
    return name === 'OES_texture_float_linear' && !floatLinear ? null : getExtension.call(this, name);
  };
  proto.texStorage2D = function(target, levels, format, w, h) {
    if (format === this.RGBA32F && w === width && h === 16) planting.add(this.getParameter(this.TEXTURE_BINDING_2D));
    return storage.call(this, target, levels, format, w, h);
  };
  proto.checkFramebufferStatus = function(target) {
    const first = this.getParameter(this.DRAW_BUFFER0);
    if (first === this.COLOR_ATTACHMENT0 && this.getParameter(this.DRAW_BUFFER0 + outputs) !== this.NONE) {
      const texture = this.getFramebufferAttachmentParameter(target, first, this.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME);
      if (planting.has(texture)) return this.FRAMEBUFFER_UNSUPPORTED;
    }
    return status.call(this, target);
  };
}

async function census() {
  const f = __fernweh, { plants, land } = f.debug;
  f.walk({ x: 1550, z: 5352, heading: .3, pitch: 0 });
  f.capture(4);
  const tiles = [...plants.rings[0].cache].filter(([,tile]) => tile.data).sort((a,b) => a[0].localeCompare(b[0]));
  let hash = 2166136261, count = 0;
  for (const [,tile] of tiles) {
    for (const records of tile.data) {
      if (!records) continue;
      count += records.length / 12;
      for (const word of new Uint32Array(records.buffer, records.byteOffset, records.length)) {
        hash = Math.imul(hash ^ word, 16777619);
      }
    }
  }
  const base = land.centers[0];
  f.walk({ x: 1678, z: 5352, heading: .3, pitch: 0 });
  f.step(3); f.capture(4);
  return { count, hash: hash >>> 0, outputs: plants.outputsPerPass, height: land.height.format,
    stage: land.nextHeight.format, moved: base[0] !== land.centers[0][0],
    h: land.heightAt(1678, 5352), error: land.gl.getError() };
}

const site = await startServer({ quiet: true });
try {
  const samples = [];
  for (const [outputs, linear] of [[4,true], [2,true], [2,false], [1,false]]) {
    const sample = await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
      // Some WebGL implementations expose only four draw slots; use the native path for four.
      if (outputs < 4) await send('Page.addScriptToEvaluateOnNewDocument', {
        source: '(' + limitPlanting.toString() + ')(' + [BATCH_WIDTH, outputs, linear].join(',') + ')',
      });
      await send('Page.navigate', { url: site.url + '?seed=42&mode=fly&paused=1&quality=1' });
      await waitFor('window.__fernweh?.ready', 'world');
      const sample = await evaluate('(' + census.toString() + ')()');
      assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
      return sample;
    });
    assert.equal(sample.outputs, outputs);
    assert.equal(sample.height, linear ? 'rgba32f' : 'rgba16f');
    assert.equal(sample.stage, sample.height);
    assert.ok(sample.moved && sample.h > 0 && sample.count > 100, 'terrain and planting should be populated after a clipmap move');
    assert.equal(sample.error, 0);
    samples.push(sample);
  }
  for (const [a,b] of [[samples[0],samples[1]], [samples[2],samples[3]]]) {
    assert.equal(a.count, b.count);
    assert.equal(a.hash, b.hash, 'attachment batching changed full-precision plant data');
  }
  console.log(JSON.stringify(samples));
} finally { await site.close(); }
