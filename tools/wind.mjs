// One wind: the gust computed in script and in the shader must be the same number at the
// same place and time. A control shifts the script's clock and must disagree.
//   node tools/wind.mjs
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
let failed = 0;
try {
  await withPage({ width: 320, height: 200 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: `${server.url}tools/lab.html` });
    await waitFor('window.ready', 'lab');
    const r = await evaluate(`(async () => {
      const [{ gustAt, GUST_GLSL }, { program, texture, target, bindTarget, fullscreen }, { COMMON }] = await Promise.all([
        import('/src/world/gust.js'), import('/src/gl/gl.js'), import('/src/shaders/common.js')]);
      const gl = lab.gl;
      const FS = \`\${COMMON}
      vec4 terrainAt(vec2 p, float lod) { return vec4(0.0); }
      float finestLod(vec2 p) { return 0.0; }
      \${GUST_GLSL}
      uniform vec4 uPts[64];
      out vec4 o;
      void main() { vec4 q = uPts[int(gl_FragCoord.x)]; o = vec4(gustAt(q.xy, q.z)); }\`;
      const prog = program(gl, 'wind-judge', null, FS);
      const tex = texture(gl, { w: 64, h: 1, format: 'rgba32f', filter: 'nearest' });
      const fb = target(gl, [tex]);
      let seed = 7;
      const rand = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
      // Gather places and moments where there is some wind to compare, and some where none is.
      const pts = [];
      while (pts.length < 64) {
        const x = rand() * 10000 - 5000, z = rand() * 10000 - 5000, t = rand() * 600;
        if (pts.length < 48 ? gustAt(x, z, t) > 0.15 : true) pts.push([x, z, t, 0]);
      }
      const flat = new Float32Array(pts.flat());
      bindTarget(gl, fb);
      prog.use({ uPts: flat });
      fullscreen(gl);
      const out = new Float32Array(64 * 4);
      gl.readPixels(0, 0, 64, 1, gl.RGBA, gl.FLOAT, out);
      const worst = (shift) => Math.max(...pts.map((p, i) => Math.abs(gustAt(Math.fround(p[0]), Math.fround(p[1]), Math.fround(p[2]) + shift) - out[i * 4])));
      return { same: worst(0), shifted: worst(0.8), windy: pts.filter((p) => gustAt(p[0], p[1], p[2]) > 0.15).length };
    })()`);
    const ok = r.same <= 0.05, control = r.shifted > 0.05;
    console.log(`${ok ? 'pass' : 'FAIL'}  script and shader agree: worst difference ${r.same.toFixed(4)} over 64 samples (${r.windy} in a gust)`);
    console.log(`${control ? 'pass' : 'FAIL'}  control: a clock 0.8 s out disagrees by ${r.shifted.toFixed(3)}`);
    if (!ok || !control) failed++;
  });
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
