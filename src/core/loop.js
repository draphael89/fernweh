// Fixed-step simulation with interpolated drawing. step(n) is the basis of repeatable tests.
export const STEP = 1 / 120;

// probe: src/core/probe.js, told how each frame went while it is awake.
// halted: asked each frame; while it says yes nothing is stepped or drawn (the picture is lost).
export function createLoop({ update, draw, probe = null, halted = null }) {
  let paused = false, acc = 0, last = null, tick = 0, raf = 0;
  const run = () => {
    update(STEP);
    tick++;
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = last === null ? STEP : Math.min((now - last) / 1000, 0.25);
    last = now;
    if (paused || halted?.()) return;
    const timed = probe?.on, t0 = timed ? performance.now() : 0;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 8) {
      run();
      acc -= STEP;
      n++;
    }
    if (n === 8) acc = 0;
    const t1 = timed ? performance.now() : 0;
    draw(acc / STEP, dt);
    if (timed) probe.frame(now, n, t1 - t0, performance.now() - t1);
  };
  return {
    get tick() { return tick; },
    get paused() { return paused; },
    start() { raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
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
