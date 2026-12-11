// Unbound's keys and buttons, heard as the browser sends them and handed out as verbs
// (docs/unbound.md). One table says whose each key is (../keymap.js); bind() keeps to it.
//
// A press is kept until the next tick of the world takes it, so one made while the world stands
// still (a freeze, a slow frame) is not lost: tapped(verb) is true for that one tick and on(verb)
// is called in it. held(verb) is true while the key is down.
import { BASE, keyName, ownerOf } from '../keymap.js';

/**
 * @param {{ canvas: HTMLCanvasElement, playing: () => boolean, bladeOut: () => boolean }} opts
 * playing(): whether keys are the body's just now (in flight, no sheet open).
 * bladeOut(): whether the sandbox's blade is in hand, which has the left button while it is.
 */
export function createKeys({ canvas, playing, bladeOut }) {
  /** @type {Map<string, { verb: string, codes: string[], owner: string, says: string, hold: boolean }>} */
  const verbs = new Map();
  /** @type {Map<string, string>} */
  const byCode = new Map();
  /** @type {Map<string, Set<() => void>>} */
  const heard = new Map();
  const down = new Set(), waiting = new Set(), now = new Set();
  const off = [];
  const listen = (target, type, fn, capture = false) => {
    target.addEventListener(type, fn, capture);
    off.push(() => target.removeEventListener(type, fn, capture));
  };

  function press(code) {
    const verb = byCode.get(code);
    if (!verb || !playing()) return false;
    if (!down.has(verb)) waiting.add(verb);
    down.add(verb);
    return true;
  }
  function release(code) {
    const verb = byCode.get(code);
    if (verb) down.delete(verb);
  }

  listen(globalThis, 'keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target?.closest?.('input, textarea')) return;
    if (press(e.code)) e.preventDefault();
  });
  listen(globalThis, 'keyup', (e) => release(e.code));
  // Heard before the game hears them (it would beat the wings at a left click), and after the
  // blade, which has the left button while it is out.
  listen(globalThis, 'mousedown', (e) => {
    if (e.target !== canvas || bladeOut()) return;
    if (!press(`Mouse${e.button}`)) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  listen(globalThis, 'mouseup', (e) => release(`Mouse${e.button}`), true);
  const letGo = () => { down.clear(); waiting.clear(); };
  listen(globalThis, 'blur', letGo);
  listen(document, 'visibilitychange', () => { if (document.hidden) letGo(); });

  return {
    /**
     * Gives a verb its keys. Throws if a key is the game's own, is another verb's, or is not
     * kept for `owner` in ../keymap.js: a clash is found when the page loads, not in play.
     * @param {string} verb
     * @param {{ codes: string[], owner: keyof typeof import('../keymap.js').RESERVED, says: string, hold?: boolean }} how
     *   says: the few words the key card shows. hold: the verb is held, not tapped (for the card).
     */
    bind(verb, { codes, owner, says, hold = false }) {
      if (verbs.has(verb)) throw new Error(`unbound keys: "${verb}" is bound already`);
      for (const code of codes) {
        if (code in BASE) throw new Error(`unbound keys: ${code} is the game's own (${BASE[/** @type {keyof typeof BASE} */ (code)]}); "${verb}" may not have it`);
        if (byCode.has(code)) throw new Error(`unbound keys: ${code} is "${byCode.get(code)}" already; "${verb}" may not have it too`);
        if (ownerOf(code) !== owner) throw new Error(`unbound keys: ${code} is not kept for ${owner} (src/unbound/keymap.js)`);
      }
      verbs.set(verb, { verb, codes: [...codes], owner, says, hold });
      for (const code of codes) byCode.set(code, verb);
    },
    /** Called in the tick a press of the verb is taken. @param {string} verb @param {() => void} fn */
    on(verb, fn) {
      if (!heard.has(verb)) heard.set(verb, new Set());
      heard.get(verb)?.add(fn);
      return () => heard.get(verb)?.delete(fn);
    },
    /** True for the one tick a press is taken in. @param {string} verb */
    tapped: (verb) => now.has(verb),
    /** True while the verb's key is down. @param {string} verb */
    held: (verb) => down.has(verb),
    /** The verbs as the key card shows them, in the order they were bound. */
    card: () => [...verbs.values()].map((v) => ({ verb: v.verb, keys: v.codes.map(keyName).join(' / '), says: v.says, owner: v.owner, hold: v.hold })),
    get verbs() { return verbs; },

    // ---- for the root only
    // The start of a tick: the presses made since the last one become this tick's.
    take() {
      now.clear();
      if (!playing()) { waiting.clear(); return; }
      for (const verb of waiting) now.add(verb);
      waiting.clear();
      for (const verb of now) for (const fn of heard.get(verb) ?? []) fn();
    },
    // The end of a tick: a press is one tick's and no more.
    done() { now.clear(); },
    dispose() { for (const fn of off.splice(0)) fn(); },
  };
}
