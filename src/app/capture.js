// @ts-check
// Photo mode orbit, PNG shutter capture, and photo pointer/wheel/key controls.
import { clamp } from '../core/math.js';
import { STEP } from '../core/loop.js';

/** @typedef {import('../types/events.d.ts').PhotoOrbit} PhotoOrbit */

/**
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   camera: any,
 *   traveller: any,
 *   renderer: any,
 *   clock: any,
 *   coop: any,
 *   audio: any,
 *   ui: any,
 *   input: any,
 *   isPhoto: () => boolean,
 *   setMode: (mode: 'title' | 'fly' | 'photo') => void,
 *   closeSheet: () => void,
 *   drawFrame: (alpha: number, dt: number) => void,
 * }} deps
 */
export function createCapture({
  canvas, camera, traveller, renderer, clock, coop, audio, ui, input,
  isPhoto, setMode, closeSheet, drawFrame,
}) {
  /** @type {PhotoOrbit} */
  const orbit = { yaw: 0, pitch: 0, distance: 14 };
  /** @type {[number, number] | null} */
  let dragging = null;

  function repose() {
    camera.hold(traveller.pose(1), orbit);
  }

  /** @param {number} dx @param {number} dy @param {number} nearer */
  function nudgeOrbit(dx, dy, nearer) {
    orbit.yaw += dx * 0.005;
    orbit.pitch = clamp(orbit.pitch - dy * 0.004, -1.35, 1.35);
    orbit.distance = clamp(orbit.distance * nearer, 2.5, 220);
    repose();
  }

  /** @param {boolean} on */
  function setPhoto(on) {
    if (on) {
      setMode('photo');
      closeSheet();
      const me = traveller.body();
      orbit.yaw = me.yaw;
      orbit.pitch = clamp(me.pitch - 0.12, -1.2, 1.2);
      orbit.distance = me.form === 'human' ? 6 : 14;
      document.exitPointerLock?.();
      repose();
    } else {
      setMode('fly');
      camera.snap();
      renderer.resetHistory();
    }
    ui.hideAll(on);
    ui.photo(on);
    audio.setPaused(on || document.hidden);
    input.wake();
  }

  function shutter() {
    drawFrame(1, STEP);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fernweh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    audio.event('shutter');
    ui.toast('Photograph saved');
  }

  /** Handles photo-mode keyboard shortcuts. @param {string} code */
  function onKey(code) {
    if (code === 'KeyP' || code === 'Escape') setPhoto(false);
    else if (code === 'Enter') shutter();
    else if ((code === 'BracketLeft' || code === 'BracketRight') && !coop.company) {
      clock.hours = (clock.hours + (code === 'BracketLeft' ? -0.25 : 0.25) + 24) % 24;
    }
  }

  function bindEvents() {
    canvas.addEventListener('pointerdown', (e) => {
      if (isPhoto() && e.pointerType !== 'touch') dragging = [e.clientX, e.clientY];
    });
    addEventListener('pointerup', () => { dragging = null; });
    addEventListener('pointermove', (e) => {
      if (!isPhoto() || !dragging) return;
      orbit.yaw += (e.clientX - dragging[0]) * 0.005;
      orbit.pitch = clamp(orbit.pitch - (e.clientY - dragging[1]) * 0.004, -1.35, 1.35);
      dragging = [e.clientX, e.clientY];
      repose();
    });
    canvas.addEventListener('wheel', (e) => {
      if (!isPhoto()) return;
      e.preventDefault();
      orbit.distance = clamp(orbit.distance * Math.exp(e.deltaY * 0.0012), 2.5, 220);
      repose();
    }, { passive: false });
  }

  return { orbit, repose, nudgeOrbit, setPhoto, shutter, onKey, bindEvents };
}
