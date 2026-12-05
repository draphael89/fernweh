// A relative rein for flying and riding. Each finger owns its role until it lifts.
import { clamp } from './math.js';

export function createTouch(canvas, { playing, walking }) {
  const root = document.documentElement;
  const controls = document.getElementById('touch');
  const guide = controls.querySelector('.rein');
  const thumb = guide.firstElementChild;
  const fingers = new Map();
  const held = new Set();
  const taps = new Set();
  const touch = { active: false, x: 0, y: 0, dx: 0, dy: 0, held, taps };
  let steer = null, look = null;
  function modality(active) {
    touch.active = active;
    root.classList.toggle('touch-ui', active);
  }
  const coarse = matchMedia('(pointer: coarse)');
  modality(coarse.matches);
  coarse.addEventListener('change', e => modality(e.matches));
  document.addEventListener('pointerdown', e => modality(e.pointerType === 'touch'), true);

  function release(id, cancel) {
    const f = fingers.get(id);
    if (!f) return;
    fingers.delete(id);
    if (f.action) {
      held.delete(f.action);
      if (cancel) taps.delete(f.action);
      f.target.classList.remove('pressed');
    } else if (id === steer) {
      steer = null;
      touch.steering = false;
      touch.x = touch.y = 0;
      guide.classList.remove('tracking');
      thumb.style.transform = '';
    } else if (id === look) {
      look = null;
      if (cancel) touch.dx = touch.dy = 0;
    }
    if (f.target.hasPointerCapture(id)) f.target.releasePointerCapture(id);
  }

  function start(e) {
    if (!playing() || e.pointerType !== 'touch') return;
    const button = e.target.closest('[data-action]');
    const target = button || canvas;
    const action = button?.dataset.action;
    const id = e.pointerId;
    const short = Math.min(innerWidth, innerHeight);
    const f = { target, action, x: e.clientX, y: e.clientY, short };
    if (button) {
      if (held.has(action)) return;
      held.add(action);
      taps.add(action);
      button.classList.add('pressed');
    } else if (e.target === canvas && e.clientX < innerWidth * 0.5 && steer === null) {
      steer = id;
      touch.steering = true;
      f.radius = clamp(short * 0.13, 40, 64);
      guide.style.left = e.clientX + 'px';
      guide.style.top = e.clientY + 'px';
      guide.classList.add('tracking');
    } else if (e.target === canvas && e.clientX >= innerWidth * 0.5 && look === null) {
      look = id;
      f.orbit = walking();
    } else return;
    e.preventDefault(); // suppress compatibility mouse input after a canvas tap
    fingers.set(id, f);
    target.setPointerCapture(id);
  }
  canvas.addEventListener('pointerdown', start);
  controls.addEventListener('pointerdown', start);
  // Voice control and accessibility activation can generate a click without a pointer.
  controls.addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action && !e.detail && playing()) taps.add(action);
  });
  addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (e.pointerId === steer) {
      const length = Math.hypot(dx, dy);
      const reach = clamp((length - 5) / (f.radius - 5));
      touch.x = length ? dx * reach / length : 0;
      touch.y = length ? -dy * reach / length : 0;
      thumb.style.transform = `translate(${touch.x * 17}px, ${-touch.y * 17}px)`;
    } else if (e.pointerId === look && f.orbit) {
      // The same fraction of the short screen edge turns the same angle in either orientation.
      const scale = 960 / f.short;
      touch.dx += dx * scale;
      touch.dy += dy * scale;
      f.x = e.clientX;
      f.y = e.clientY;
    }
  });
  addEventListener('pointerup', e => {
    const f = fingers.get(e.pointerId);
    if (e.pointerId === look && !f.orbit && !walking() && playing()) {
      const dx = e.clientX - f.x;
      if (Math.abs(dx) >= f.short * 0.14 && Math.abs(dx) > Math.abs(e.clientY - f.y) * 1.5) {
        taps.add(dx < 0 ? 'rollLeft' : 'rollRight');
      }
    }
    release(e.pointerId, false);
  });
  addEventListener('pointercancel', e => release(e.pointerId, true));
  addEventListener('lostpointercapture', e => release(e.pointerId, true));
  touch.reset = () => {
    for (const id of fingers.keys()) release(id, true);
    taps.clear();
    touch.dx = touch.dy = 0;
  };
  screen.orientation?.addEventListener('change', touch.reset);
  addEventListener('orientationchange', touch.reset);
  return touch;
}
