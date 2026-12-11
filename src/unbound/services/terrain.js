// The land and the sea as Unbound asks about them, and the one way it may change the land
// (docs/unbound.md).
//
// Two kinds of question. height(), surface(), wet() and ray() read what the game already keeps
// beside the traveller: they cost nothing and may be asked every tick, but know only the country
// about the traveller (a window 9.2 km across that follows in steps: to be trusted to about 4 km;
// beyond it height() answers -50, and so wet() says wet). query() and look()
// ask the GPU and wait for it: exact anywhere, and never to be asked in a tick that must not
// stall. A spell asks them while its warning is shown, not in the frame it lands.
//
// The land is changed only through here. Every change is weighed first by the game's own
// protected-ground test (src/world/cleave.js, src/world/guarded.js): a change that would harm a
// held place is refused with the reason, and nothing here casts an edit that was not weighed.
import { edits, boundsOf, CRATER_REACH } from '../../world/edits.js';
import { planCrater } from '../../world/cleave.js';
import { strike } from '../../spell/stroke.js';
import { V } from '../../core/math.js';

const FULL = 'This world can hold no more';

/** @param {{ game: any }} S */
export function createTerrain({ game }) {
  const { land, renderer, camera } = game;
  const guarded = (rect) => edits.guarded(rect);

  const terrain = {
    /** The ground's height, m above the sea. @param {number} x @param {number} z */
    height: (x, z) => land.heightAt(x, z),
    /** The ground, or the sea where that lies over it. @param {number} x @param {number} z */
    surface: (x, z) => land.surfaceAt(x, z),
    /** Whether the sea lies over a place. @param {number} x @param {number} z */
    wet: (x, z) => land.heightAt(x, z) < 0,
    /** Its climate and the like, as the game keeps it. @param {number} x @param {number} z */
    info: (x, z) => land.infoAt(x, z),

    /**
     * Exact heights from the GPU, waited for. Slow: not for every tick.
     * @param {[number, number][]} points @returns {number[]}
     */
    query: (points) => land.query(points, 4, true).map((p) => p.h),

    /**
     * What the eye first meets through a point of the picture ([u, v], each 0 to 1, v downward;
     * the middle if none is given): { kind: 'land' | 'sea' | 'sky', at: [x, z], y, t }, with no
     * `at` for the sky. Asks the GPU: slow.
     * @param {[number, number]} [point]
     */
    look(point = [0.5, 0.5]) {
      const eye = camera.sample(1);
      return strike(land, eye, renderer.width / Math.max(1, renderer.height), [point])[0];
    },

    /**
     * Along a line from a point, the first ground or sea it meets within `far` metres:
     * { at: [x, y, z], t, kind: 'land' | 'sea' }, or null. Cheap, from the heights kept beside
     * the traveller, so only as true as they are near (see the head of this file).
     * @param {number[]} from @param {number[]} dir a unit vector @param {number} [far]
     */
    ray(from, dir, far = 1200) {
      let wasT = 0, was = from[1] - Math.max(land.heightAt(from[0], from[2]), 0);
      if (was <= 0) return { at: [from[0], from[1], from[2]], t: 0, kind: land.heightAt(from[0], from[2]) < 0 ? 'sea' : 'land' };
      for (let t = 1; t <= far; t += Math.max(1, t * 0.04)) {
        const x = from[0] + dir[0] * t, y = from[1] + dir[1] * t, z = from[2] + dir[2] * t;
        const h = land.heightAt(x, z), clear = y - Math.max(h, 0);
        if (clear <= 0) {
          const k = was / (was - clear), at = wasT + (t - wasT) * k;
          const p = V.mad(from, dir, at);
          return { at: [p[0], Math.max(land.heightAt(p[0], p[2]), 0), p[2]], t: at, kind: land.heightAt(p[0], p[2]) < 0.5 ? 'sea' : 'land' };
        }
        was = clear;
        wasT = t;
      }
      return null;
    },

    /**
     * What is held (protected) near a round of ground: the guards within `r` of a point, as
     * src/world/guarded.js gives them. May ask the GPU for the sea's own places.
     * @param {number} x @param {number} z @param {number} r
     */
    held(x, z, r) {
      return guarded([x - r, z - r, x + r, z + r]).filter((g) => {
        const dx = g.b[0] - g.a[0], dz = g.b[1] - g.a[1], l = dx * dx + dz * dz;
        const t = l ? Math.min(Math.max(((x - g.a[0]) * dx + (z - g.a[1]) * dz) / l, 0), 1) : 0;
        return Math.hypot(x - g.a[0] - dx * t, z - g.a[1] - dz * t) < r + g.r;
      });
    },

    /**
     * A crater weighed and not yet dug: { ok: true, crater, deep } to hand to dig(), or
     * { ok: false, why, guard? }. Asks the GPU: slow. Do it while the blow is on its way. If the
     * land is changed before it is dug, dig() weighs it again.
     * @param {{ at: [number, number], r: number, deep: number, rim?: number }} want
     */
    planCrater(want) {
      if (!edits.room(1)) return { ok: false, why: FULL };
      const plan = planCrater(land, want, { guarded });
      // It says what was asked and which land it was weighed against, so that dig() can tell
      // whether the land is still that land.
      return plan.ok ? { ...plan, want: { ...want }, weighed: edits.version } : plan;
    },

    /**
     * Digs a crater: one weighed by planCrater(), or the wish itself (weighed here, slowly).
     * Returns { ok: true, cast, crater } or { ok: false, why, guard? }; refused, nothing is changed.
     * The cut is kept with the world, and undo() takes it back.
     * @param {any} planOrWant
     */
    dig(planOrWant) {
      let plan = planOrWant?.crater ? planOrWant : terrain.planCrater(planOrWant);
      // Weighed while the blow was on its way, and the land has been changed since (rock from an
      // earlier cut came down, a cut was taken back): it is weighed again, slowly, against the
      // land that is there now.
      if (plan.ok && plan.want && plan.weighed !== edits.version) plan = terrain.planCrater(plan.want);
      if (!plan.ok) return plan;
      const cast = edits.cast([plan.crater]);
      if (!cast) return { ok: false, why: FULL };
      return { ok: true, cast, crater: plan.crater };
    },

    /** Takes back the last change to the land, whoever made it. Returns whether there was one. */
    undo: () => !!edits.undo(),
    /** How far out a crater of radius r changes anything. @param {number} r */
    reachOf: (r) => r * CRATER_REACH,
    /** The edits that stand, read only, and the rectangle one of them changes. */
    get edits() { return edits.list; },
    boundsOf,
  };
  return terrain;
}
