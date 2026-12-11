// Unbound's own layer of the screen (docs/unbound.md). The game's HUD is left as it is; this
// lies over it, is shown only in play, and takes no clicks. Each track asks for a panel in one
// of the places and fills it as it likes; nothing here knows what is in them.
//
// The styles are put in the page from here, so that a page without ?unbound=1 has none of them.
const PLACES = ['top-left', 'top', 'top-right', 'left', 'centre', 'right', 'bottom-left', 'bottom', 'bottom-right'];

const CSS = `
#unbound-hud { position: absolute; inset: 0; z-index: 6; pointer-events: none; display: grid;
  grid-template: "top-left top top-right" auto "left centre right" 1fr "bottom-left bottom bottom-right" auto / 1fr auto 1fr;
  padding: max(14px, env(safe-area-inset-top)) max(18px, env(safe-area-inset-right)) max(64px, env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left));
  font-size: 12px; letter-spacing: 0.12em; color: #f6efe2; text-shadow: 0 1px 6px rgba(0, 0, 0, 0.7); transition: opacity 240ms ease; }
#unbound-hud[data-shown="0"] { opacity: 0; }
#unbound-hud .place { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
#unbound-hud .place[data-place$="left"], #unbound-hud .place[data-place="left"] { align-items: flex-start; }
#unbound-hud .place[data-place$="right"], #unbound-hud .place[data-place="right"] { align-items: flex-end; }
#unbound-hud .place[data-place="top"], #unbound-hud .place[data-place="centre"], #unbound-hud .place[data-place="bottom"] { align-items: center; }
#unbound-hud .place[data-place^="bottom"] { justify-content: flex-end; }
#unbound-hud .place[data-place="centre"], #unbound-hud .place[data-place="left"], #unbound-hud .place[data-place="right"] { justify-content: center; }
#unbound-hud .ub-bar { width: min(280px, 34vw); height: 9px; border: 1px solid rgba(255, 244, 224, 0.55); background: rgba(8, 12, 20, 0.42); position: relative; }
#unbound-hud .ub-bar > i { position: absolute; inset: 0; transform-origin: 0 50%; background: linear-gradient(90deg, #d8553a, #f0b24a); transition: transform 120ms linear; }
#unbound-hud .ub-bar > b { position: absolute; inset: 0; transform-origin: 0 50%; background: rgba(255, 255, 255, 0.75); transition: transform 520ms ease-out 140ms; }
#unbound-hud .ub-bar.foe > i { background: linear-gradient(90deg, #7a2030, #c0392b); }
#unbound-hud .ub-label { text-transform: uppercase; opacity: 0.9; }
#unbound-hud .ub-card { background: rgba(8, 12, 20, 0.5); border: 1px solid rgba(255, 244, 224, 0.22); padding: 7px 11px 8px; backdrop-filter: blur(6px); line-height: 1.62; letter-spacing: 0.05em; font-size: 10.5px; columns: 2; column-gap: 16px; box-sizing: border-box; max-width: min(400px, 100%); }
#unbound-keys { width: 100%; container-type: inline-size; transition: opacity 300ms; }
/* Keep the attacker and the direction of its strike clear of the card. */
#unbound-hud[data-warning="1"] #unbound-keys { opacity: 0; transition-duration: 80ms; }
#unbound-hud .ub-card div { break-inside: avoid; }
#unbound-hud .ub-combat-marks { z-index: 1; }
@container (width < 370px) {
  #unbound-hud .ub-card { columns: 1; width: fit-content; }
  #unbound-hud .ub-card .more { display: none; }
}
#unbound-hud .ub-card kbd { font: inherit; display: inline-block; min-width: 1.5em; text-align: center; padding: 0 5px; margin-right: 8px; border: 1px solid rgba(255, 244, 224, 0.5); border-radius: 3px; background: rgba(255, 244, 224, 0.08); }
#unbound-hud .ub-card .on { color: #ffd98a; }
#unbound-hud .ub-card h4 { column-span: all; margin: 0 0 2px; font-weight: 400; font-size: 10px; letter-spacing: 0.3em; text-transform: uppercase; opacity: 0.66; }
#unbound-hud .ub-fallen { font-size: clamp(20px, 3vw, 34px); letter-spacing: 0.3em; text-transform: uppercase; margin-top: 16vh; }
`;

export function createHud({ root = document.getElementById('ui') || document.body } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const hud = document.createElement('div');
  hud.id = 'unbound-hud';
  hud.dataset.shown = '0';
  /** @type {Record<string, HTMLElement>} */
  const places = {};
  for (const place of PLACES) {
    const el = document.createElement('div');
    el.className = 'place';
    el.dataset.place = place;
    el.style.gridArea = place;
    hud.appendChild(el);
    places[place] = el;
  }
  root.appendChild(hud);
  let shown = false;

  return {
    root: hud,
    /**
     * A panel of a track's own in one of the places. Asked for again by the same name, the
     * same panel is given.
     * @param {string} name @param {'top-left' | 'top' | 'top-right' | 'left' | 'centre' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'} place
     * @returns {HTMLElement}
     */
    panel(name, place) {
      const id = `unbound-${name}`;
      const had = /** @type {HTMLElement | null} */ (hud.querySelector(`#${id}`));
      if (had) return had;
      if (!places[place]) throw new Error(`unbound hud: no such place as "${place}"`);
      const el = document.createElement('div');
      el.id = id;
      places[place].appendChild(el);
      return el;
    },
    /**
     * A bar that empties: set(0..1) moves it, and a paler ghost follows to show what was lost.
     * @param {HTMLElement} into @param {{ label?: string, foe?: boolean }} [how]
     */
    bar(into, { label = '', foe = false } = {}) {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="ub-label"></div><div class="ub-bar${foe ? ' foe' : ''}"><b></b><i></i></div>`;
      into.appendChild(wrap);
      const text = /** @type {HTMLElement} */ (wrap.querySelector('.ub-label'));
      const fill = /** @type {HTMLElement} */ (wrap.querySelector('i')), ghost = /** @type {HTMLElement} */ (wrap.querySelector('b'));
      text.textContent = label;
      let was = -1;
      return {
        el: wrap,
        set(share, words) {
          const k = Math.min(Math.max(share, 0), 1);
          if (k !== was) {
            was = k;
            fill.style.transform = ghost.style.transform = `scaleX(${k})`;
          }
          if (words !== undefined && text.textContent !== words) text.textContent = words;
        },
        remove() { wrap.remove(); },
      };
    },
    get shown() { return shown; },
    // ---- for the root only: seen in play, away under a sheet, a photograph or the title
    show(on) {
      if (on === shown) return;
      shown = on;
      hud.dataset.shown = on ? '1' : '0';
    },
    dispose() { hud.remove(); style.remove(); },
  };
}
