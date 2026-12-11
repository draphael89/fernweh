// The spell bar: what the player holds, on which key, and whether it is ready. One slot to a
// spell along the foot of the picture, each with its key, its name, and a shade that drains off
// it while it gathers again. The slot being cast is lit.
const CSS = `
#unbound-spells { display: flex; gap: 6px; align-items: flex-end; margin-bottom: 4px; }
#unbound-hud[data-form="dolphin"] #unbound-spells { display: none; }
.ub-spells-slot { position: relative; min-width: 74px; padding: 6px 9px 7px; text-align: center; overflow: hidden;
  background: rgba(8, 12, 20, 0.5); border: 1px solid rgba(255, 244, 224, 0.24); backdrop-filter: blur(6px);
  transition: border-color 160ms ease, transform 160ms ease, background 160ms ease; }
.ub-spells-slot kbd { font: inherit; display: block; font-size: 15px; letter-spacing: 0; line-height: 1.15; color: #ffd98a; }
.ub-spells-slot span { display: block; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; opacity: 0.92; white-space: nowrap; }
.ub-spells-slot i { position: absolute; inset: 0; background: rgba(4, 6, 12, 0.72); transform-origin: 50% 100%; transform: scaleY(0); pointer-events: none; }
.ub-spells-slot[data-state="cooling"] kbd, .ub-spells-slot[data-state="cooling"] span { opacity: 0.55; }
.ub-spells-slot[data-state="held"] kbd, .ub-spells-slot[data-state="held"] span { opacity: 0.4; }
.ub-spells-slot[data-state="casting"] { border-color: #ffd98a; background: rgba(120, 70, 12, 0.55); transform: translateY(-4px); }
.ub-spells-slot[data-state="casting"] span { color: #fff3d0; }
@media (max-width: 920px) {
  #unbound-spells { gap: 3px; }
  .ub-spells-slot { min-width: 0; width: 8vw; padding-inline: 4px; }
  .ub-spells-slot span { font-size: 9px; letter-spacing: 0.08em; }
}
`;

/**
 * @param {any} hud the hud service
 * @param {{ id: string, key: string, name: string }[]} spells in the order of their keys
 */
export function createBar(hud, spells) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const panel = hud.panel('spells', 'bottom');
  const slots = spells.map((s) => {
    const el = document.createElement('div');
    el.className = 'ub-spells-slot';
    el.dataset.spell = s.id;
    el.dataset.state = 'ready';
    el.innerHTML = '<kbd></kbd><span></span><i></i>';
    /** @type {HTMLElement} */ (el.querySelector('kbd')).textContent = s.key;
    /** @type {HTMLElement} */ (el.querySelector('span')).textContent = s.name;
    panel.appendChild(el);
    return { id: s.id, el, shade: /** @type {HTMLElement} */ (el.querySelector('i')), state: 'ready', left: -1 };
  });
  return {
    panel,
    /**
     * Each spell as it stands: 'ready', 'casting', 'cooling' (with how much of its wait is
     * left, 0 to 1) or 'held' (another is being cast).
     * @param {(id: string) => { state: string, left?: number }} of
     */
    update(of) {
      for (const s of slots) {
        const now = of(s.id), left = Math.round((now.left ?? 0) * 50) / 50;
        if (now.state !== s.state) { s.state = now.state; s.el.dataset.state = now.state; }
        if (left !== s.left) { s.left = left; s.shade.style.transform = `scaleY(${left})`; }
      }
    },
    dispose() { style.remove(); panel.remove(); },
  };
}
