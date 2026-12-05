// Fixed-step simulation with interpolated drawing. step(n) is the basis of repeatable tests.
export const STEP = 1 / 120;
const MAX_STEPS = 4;

export function createLoop({ update, draw, onFrame }) {
  let paused = false, stepping = false, acc = 0, last = null, tick = 0, raf = 0;
  const run = () => {
    update(STEP);
    tick++;
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (paused) {
      last = null;
      return;
    }
    const rawMs = last === null ? 0 : now - last;
    const dt = last === null ? STEP : Math.min(rawMs / 1000, 0.1);
    last = now;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < MAX_STEPS) {
      run();
      acc -= STEP;
      n++;
    }
    if (n === MAX_STEPS) acc = 0;
    draw(acc / STEP, dt);
    if (onFrame) onFrame(now, rawMs);
  };
  return {
    get tick() { return tick; },
    get paused() { return paused; },
    get stepping() { return stepping; },
    start() { raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
    pause(on = true) {
      paused = !!on;
      last = null;
      acc = 0;
    },
    resume() {
      paused = false;
      last = null;
      acc = 0;
    },
    step(n = 1) {
      paused = true;
      stepping = true;
      try {
        for (let i = 0; i < n; i++) run();
      } finally {
        stepping = false;
      }
      draw(1, Math.max(n, 1) * STEP);
    },
  };
}
