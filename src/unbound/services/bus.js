// What happened, told to whoever asked to hear it (docs/unbound.md lists the names in use).
// A listener that throws is said in the console and does not stop the others, or the tick.
export function createBus() {
  /** @type {Map<string, Set<(data: any) => void>>} */
  const heard = new Map();
  return {
    /** @param {string} name @param {(data: any) => void} fn @returns {() => void} takes the listener away */
    on(name, fn) {
      if (!heard.has(name)) heard.set(name, new Set());
      heard.get(name)?.add(fn);
      return () => heard.get(name)?.delete(fn);
    },
    /** @param {string} name @param {any} [data] */
    emit(name, data) {
      const fns = heard.get(name);
      if (!fns) return;
      for (const fn of [...fns]) {
        try { fn(data); } catch (e) { console.error(`unbound: a listener to "${name}" failed:`, e); }
      }
    },
  };
}
