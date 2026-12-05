// Fixed-step simulation with interpolated drawing. step(n) is the basis of repeatable tests.
export const STEP = 1 / 120;

export function createLoop({ update, draw, onFrame }) {
  let paused = false, acc = 0, last = null, tick = 0, raf = 0;
  const run = () => {
    update(STEP);
    tick++;
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const rawMs = last === null ? 0 : now - last;
    const dt = last === null ? STEP : Math.min(rawMs / 1000, 0.25);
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
    draw(acc / STEP, dt);
    if (onFrame) onFrame(now, rawMs);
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
