// How a rival wizard is drawn: with the game's own figure on foot (src/render/creature-wanderer.js)
// and the game's own bird on the wing (src/render/bird.js OtherBird), a second and third of each
// that are fetched the first time a rival stands in the world and never before. The glow the
// figure wears is turned up while a cast gathers, so that the warning is on the body too.
import { Wanderer } from '../../render/creature-wanderer.js';
import { OtherBird } from '../../render/bird.js';

/** @param {any} S the shared services */
export function createRivalView(S) {
  const { gl } = S.game.renderer;
  /** @type {{ foot: any, wing: any, asked: boolean }[]} */
  const figures = [0, 1].map(() => ({ foot: null, wing: null, asked: false }));
  let last = /** @type {number | null} */ (null);

  function ensure(slot) {
    const fig = figures[slot];
    if (fig.asked) return fig;
    fig.asked = true;
    Wanderer.load(gl).then((w) => { fig.foot = w; }).catch((e) => console.warn('unbound combat: no figure for a rival', e));
    OtherBird.load(gl, `ubRivalWing${slot}`).then((b) => { fig.wing = b; }).catch((e) => console.warn('unbound combat: no bird for a rival', e));
    return fig;
  }
  const each = (view, fn) => {
    for (const r of view.ubRivals ?? []) {
      const fig = ensure(r.slot);
      if (r.foot && fig.foot && r.foot.appear > 0.001) fn(fig.foot, { wanderer: r.foot, camera: view.camera }, r, 'foot');
      else if (r.wing && fig.wing) fn(fig.wing, { [`ubRivalWing${r.slot}`]: r.wing }, r, 'wing');
    }
  };

  return {
    /** Fetches what a rival is drawn with before one stands in the world, so the first does not arrive unseen. */
    warm() { ensure(0); },
    get ready() { return !!figures[0].foot && !!figures[0].wing; },
    solid: {
      makeReady(_frame, view) {
        const dt = last === null ? 0 : Math.min(Math.max(view.time - last, 0), 0.1);
        last = view.time;
        each(view, (fig, v, r, kind) => {
          if (kind !== 'foot') return;
          fig.prepare(v.wanderer, dt, view.time);
          fig.eclipse = [fig.eclipse[0], fig.eclipse[1], fig.eclipse[2], fig.eclipse[3] * (1 + 2.5 * r.glow) + 0.9 * r.glow];
        });
      },
      draw(frame, view) {
        each(view, (fig, v, _r, kind) => { if (kind === 'foot') fig.draw(frame, v); else fig.draw(frame, v); });
      },
      drawShadow(frame, view, _planes, cascade) {
        if (cascade >= 2) return;
        each(view, (fig, v, r, kind) => {
          if (kind === 'foot') { if (r.foot.appear > 0.3) fig.draw(frame, v, true); } else fig.drawShadow(frame, v);
        });
      },
    },
  };
}
