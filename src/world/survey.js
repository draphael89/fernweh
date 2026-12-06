// The journal samples the same cached heights the animals walk on. An unseen coast stays blank.
import { EDITS_ON, edits } from './edits.js';

const STEP = 80, CAPACITY = 20000;
export function createSurvey(habitat, storageKey = null) {
  const read = () => {
    const map = new Map();
    if (storageKey) {
      try {
        for (const [cell, height] of JSON.parse(localStorage.getItem(storageKey) || '[]').slice(-CAPACITY)) {
          if (typeof cell === 'string' && Number.isFinite(height)) map.set(cell, height);
        }
      } catch { /* Private storage or an interrupted save leaves an empty chart. */ }
    }
    return map;
  };
  const samples = read(), fresh = new Map(), gone = new Set();
  function save() {
    if (!storageKey || !(fresh.size || gone.size)) return;
    try {
      // Other flights of this seed may have added a different stretch of coast since we woke.
      const latest = read();
      for (const cell of gone) latest.delete(cell);
      for (const [cell, height] of fresh) latest.set(cell, height);
      localStorage.setItem(storageKey, JSON.stringify([...latest].slice(-CAPACITY)));
      fresh.clear();
      gone.clear();
    } catch { /* The chart still works for this flight if storage is full. */ }
  }
  const key = (i, j) => i + ',' + j;
  // The land changed inside a rectangle [x0, z0, x1, z1]: what the chart knew of it is forgotten,
  // and sampled again the next time the traveller is near.
  function forget(rect) {
    let n = 0;
    for (let j = Math.floor(rect[1] / STEP); j <= Math.ceil(rect[3] / STEP); j++) {
      for (let i = Math.floor(rect[0] / STEP); i <= Math.ceil(rect[2] / STEP); i++) {
        const k = key(i, j);
        if (samples.delete(k)) n++;
        fresh.delete(k);
        if (storageKey) gone.add(k);
      }
    }
    return n;
  }
  // The chart is sampled from the animals' map, so it forgets only once that map has taken the
  // change in: asked again each frame until it has (src/world/edits.js).
  if (EDITS_ON) edits.watch(({ rect }) => [{ order: 50, name: 'chart', run: (immediate) => {
    if (!habitat.collect(immediate)) return false;
    forget(rect);
    return 0;
  } }]);
  function visit([x, , z], agl) {
    const reach = Math.min(1700, 940 + Math.max(agl, 0) * 4);
    for (let j = Math.ceil((z - reach) / STEP); j <= (z + reach) / STEP; j++) {
      for (let i = Math.ceil((x - reach) / STEP); i <= (x + reach) / STEP; i++) {
        const px = i * STEP, pz = j * STEP, k = key(i, j);
        if (samples.has(k) || (px - x) ** 2 + (pz - z) ** 2 > reach ** 2 || !habitat.covers(px, pz)) continue;
        const height = Math.round(habitat.height(px, pz) * 10) / 10;
        samples.set(k, height);
        gone.delete(k);
        if (storageKey) fresh.set(k, height);
        if (samples.size > CAPACITY) {
          const oldest = samples.keys().next().value;
          samples.delete(oldest); fresh.delete(oldest);
        }
      }
    }
  }
  // Split cells on their diagonal. Filled land and the ink along its edge share intersections.
  function eachTriangle(x, z, radius, draw) {
    const loI = Math.floor((x - radius) / STEP), hiI = Math.ceil((x + radius) / STEP);
    const loJ = Math.floor((z - radius) / STEP), hiJ = Math.ceil((z + radius) / STEP);
    const point = (i, j) => [i * STEP, j * STEP, samples.get(key(i, j))];
    for (let j = loJ; j < hiJ; j++) {
      let a = point(loI, j), d = point(loI, j + 1);
      for (let i = loI; i < hiI; i++) {
        const b = point(i + 1, j), c = point(i + 1, j + 1);
        if (a[2] !== undefined && c[2] !== undefined) {
          if (b[2] !== undefined) draw([a, b, c]);
          if (d[2] !== undefined) draw([a, c, d]);
        }
        a = b; d = c;
      }
    }
  }
  return { visit, eachTriangle, save, forget, samples };
}
