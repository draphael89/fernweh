// Fixed-step simulation with interpolated drawing. step(n) is the basis of repeatable tests.
export const STEP = 1 / 120;

export function createLoop({ update, draw }) {
  let paused = false, acc = 0, last = null, tick = 0, raf = null;
  const run = () => {
    update(STEP);
    tick++;
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = last === null ? STEP : Math.min((now - last) / 1000, 0.25);
    last = now;
    if (paused) return;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 8) {
      run();
      acc -= STEP;
      n++;
    }
    if (n === 8) acc = 0;
    // Deterministic draws may force immediate GPU reads. Live draws use the default
    // and pass the unclamped RAF timestamp through for the optional profiler.
    draw(acc / STEP, dt, undefined, now);
  };
  return {
    get tick() { return tick; },
    get paused() { return paused; },
    start() { if (raf === null) raf = requestAnimationFrame(frame); },
    stop() {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      last = null;
      acc = 0;
    },
    pause(on = true) {
      paused = on;
      last = null;
      acc = 0;
    },
    step(n = 1) {
      paused = true;
      for (let i = 0; i < n; i++) run();
      draw(1, Math.max(n, 1) * STEP);
    },
  };
}
