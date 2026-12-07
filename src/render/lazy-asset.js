// @ts-check
// Discriminated-union lazy loader for deferred WebGL2 meshes, textures, and staged shaders.
import { assertNever } from '../core/assert.js';

/**
 * @template T
 * @typedef {{ tag: 'idle' }
 *   | { tag: 'loading', promise: Promise<boolean> }
 *   | { tag: 'ready', value: T, promise: Promise<boolean> }
 *   | { tag: 'backoff', retryAt: number }} LazyAssetState
 */

/**
 * @template T
 * @template {unknown[]} [Args=[]]
 * @param {{
 *   label: string,
 *   retryDelay?: number,
 *   stage?: () => void,
 *   load: (...args: Args) => Promise<T>,
 *   onReady?: (value: T) => void,
 * }} spec
 */
export function createLazyAsset({ label, retryDelay = 12, stage, load, onReady }) {
  /** @type {LazyAssetState<T>} */
  let state = { tag: 'idle' };
  let staged = false;
  let settled = false;

  /**
   * Starts loading if idle or past backoff; returns the active/completed readiness promise or null.
   * @param {number} now
   * @param {Args} args
   * @returns {Promise<boolean> | null}
   */
  function ensure(now, ...args) {
    switch (state.tag) {
      case 'ready':
      case 'loading':
        return state.promise;
      case 'backoff':
        if (now < state.retryAt) return null;
        break;
      case 'idle':
        break;
      default:
        assertNever(state, 'LazyAssetState');
    }
    if (!staged && stage) {
      staged = true;
      stage();
    }
    /** @type {Promise<boolean>} */
    const promise = Promise.resolve()
      .then(() => load(...args))
      .then((value) => {
        onReady?.(value);
        state = { tag: 'ready', value, promise };
        return true;
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`Could not load ${label}:`, message);
        state = { tag: 'backoff', retryAt: now + retryDelay };
        return false;
      })
      .finally(() => {
        settled = true;
      });
    state = { tag: 'loading', promise };
    return promise;
  }

  return {
    ensure,
    /** Clears any backoff timer so the next ensure() retries immediately. */
    resetBackoff() {
      if (state.tag === 'backoff' || state.tag === 'idle') {
        state = { tag: 'idle' };
        settled = false;
      }
    },
    /** @returns {Promise<boolean> | null} */
    get promise() {
      return state.tag === 'loading' || state.tag === 'ready' ? state.promise : null;
    },
    /** @returns {boolean} */
    get loaded() {
      return state.tag === 'ready';
    },
    /** @returns {boolean} */
    get busy() {
      return state.tag === 'loading' || state.tag === 'ready';
    },
    /** @returns {boolean} */
    get settled() {
      return settled;
    },
    /** @returns {T | null} */
    get value() {
      return state.tag === 'ready' ? state.value : null;
    },
  };
}
