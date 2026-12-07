// @ts-check
// Safe JSON storage wrappers for localStorage and sessionStorage.
// Works identically in private browsing, quota-full environments, and headless Node.

/**
 * @param {'local' | 'session'} area
 * @returns {Storage | null}
 */
function areaOf(area) {
  try {
    return area === 'session' ? globalThis.sessionStorage ?? null : globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads and parses a JSON value from storage, returning `fallback` if missing, invalid, or unavailable.
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @param {{ session?: boolean }} [opts]
 * @returns {T}
 */
export function readJson(key, fallback, opts) {
  const store = areaOf(opts?.session ? 'session' : 'local');
  if (!store) return fallback;
  try {
    const raw = store.getItem(key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/**
 * Serializes and writes a JSON value to storage. Returns `true` if persisted.
 * @param {string} key
 * @param {unknown} value
 * @param {{ session?: boolean }} [opts]
 * @returns {boolean}
 */
export function writeJson(key, value, opts) {
  const store = areaOf(opts?.session ? 'session' : 'local');
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a key from storage without throwing if storage is unavailable.
 * @param {string} key
 * @param {{ session?: boolean }} [opts]
 */
export function removeKey(key, opts) {
  const store = areaOf(opts?.session ? 'session' : 'local');
  if (!store) return;
  try {
    store.removeItem(key);
  } catch { /* private window */ }
}
