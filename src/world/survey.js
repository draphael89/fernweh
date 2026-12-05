// The journal samples the same cached heights the animals walk on. An unseen coast stays blank.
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
  const samples = read(), fresh = new Map();
  function save() {
    if (!storageKey || !fresh.size) return;
    try {
      // Other flights of this seed may have added a different stretch of coast since we woke.
      const latest = read();
      for (const [cell, height] of fresh) latest.set(cell, height);
      localStorage.setItem(storageKey, JSON.stringify([...latest].slice(-CAPACITY)));
      fresh.clear();
    } catch { /* The chart still works for this flight if storage is full. */ }
  }
  const key = (i, j) => i + ',' + j;
  function visit([x, , z], agl) {
    const reach = Math.min(1700, 940 + Math.max(agl, 0) * 4);
    for (let j = Math.ceil((z - reach) / STEP); j <= (z + reach) / STEP; j++) {
      for (let i = Math.ceil((x - reach) / STEP); i <= (x + reach) / STEP; i++) {
        const px = i * STEP, pz = j * STEP, k = key(i, j);
        if (samples.has(k) || (px - x) ** 2 + (pz - z) ** 2 > reach ** 2 || !habitat.covers(px, pz)) continue;
        const height = Math.round(habitat.height(px, pz) * 10) / 10;
        samples.set(k, height);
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
  return { visit, eachTriangle, save };
}
