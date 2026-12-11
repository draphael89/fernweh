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
import { edits, boundsOf, touches, CRATER_REACH } from '../../world/edits.js';
import { planCrater, planShape } from '../../world/cleave.js';
import { strike } from '../../spell/stroke.js';
import { V } from '../../core/math.js';

const FULL = 'This world can hold no more';
const GROWING = 'growing';

/** @param {{ game: any }} S */
export function createTerrain({ game }) {
  const { land, renderer, camera } = game;
  const guarded = (rect) => edits.guarded(rect);

  // A cataclysm was weighed at full size. A second cut weighed against a half-dug bowl
  // could let in the sea when the rest is dug. Hold its whole footprint against other cuts
  // (including the blade) from the first change until the last. Undo removes the guard too.
  // A blow that lands before the first change is covered by cast() weighing the shape again.
  edits.protect(GROWING, (rect) => {
    const guards = [];
    for (const e of edits.list) {
      const growing = e.kind === 'impact' ? e.main < 1 || e.shown < e.n : e.grow < 1;
      if (!growing) continue;
      const box = boundsOf(e);
      if (touches(rect, box)) guards.push({ kind: GROWING, id: e.kind, a: e.at, b: e.at, r: (box[2] - box[0]) / 2, say: 'The land is still breaking' });
    }
    return guards;
  });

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
        // Only permanent landmarks shelter ground from fire, storms and the dragon.
        if (g.kind === GROWING) return false;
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

    /**
     * A cataclysm weighed and not yet cast: an edit of kind 'impact', 'sunder', 'maw', 'cone' or
     * 'scour' (src/world/edits.js says what each is made of), given as it will stand when all of
     * it is there. Returns { ok: true, edit, share } to hand to cast(), or { ok: false, why,
     * guard? }: held ground is never cut or buried, the sea is never let in, and a full world
     * takes no more. `share` is how much of the wished depth it was let keep. Asks the GPU: slow.
     * Do it while the blow is on its way. One slot of the world's 128, however much it is made of.
     * @param {any} want
     */
    plan(want) {
      if (!edits.room(1)) return { ok: false, why: FULL };
      const plan = planShape(land, want, { guarded });
      return plan.ok ? { ...plan, want: { ...want }, weighed: edits.version } : plan;
    },

    /**
     * Casts a cataclysm weighed by plan(). `start`, if given, is laid over the edit first: what
     * of it is there at the outset (a mountain not yet risen: { grow: 0.2 }; a star's lesser
     * craters still to fall: { shown: 0, main: 0 }), to be brought on with reshape(). A plan
     * weighed before the land last changed is weighed again here (slow). Returns
     * { ok: true, cast, edit } or { ok: false, why }; refused, nothing is changed.
     * @param {any} plan @param {object} [start]
     */
    cast(plan, start = null) {
      if (plan?.ok && plan.want && plan.weighed !== edits.version) plan = terrain.plan(plan.want);
      if (!plan?.ok) return plan ?? { ok: false, why: 'Nowhere to strike' };
      const edit = { ...plan.edit, ...start };
      const cast = edits.cast([edit]);
      if (!cast) return { ok: false, why: FULL };
      return { ok: true, cast, edit: cast.edits[0], full: plan.edit };
    },

    /**
     * A cast that is still happening, brought on: `change` is laid over its edit (the same
     * slot, no new one). `touched` says where the land changes, if that is less than all of it:
     * { at: [x, z], r }. False if the cast is no longer there (U took it back).
     * @param {{ id: number, edits: any[] }} cast @param {object} change @param {{ at: number[], r: number } | null} [touched]
     */
    reshape(cast, change, touched = null) {
      const had = edits.casts.find((c) => c.id === cast?.id);
      if (!had) return false;
      const now = { ...had.edits[0], ...change };
      const where = touched ? [{ kind: 'crater', at: [touched.at[0], touched.at[1]], r: touched.r / CRATER_REACH, deep: 1, rim: 0, top: now.top, over: now.over }] : null;
      return edits.reshape(had.id, [now], where);
    },
    /** Whether a cast still stands in the land (U may have taken it back). @param {{ id: number }} cast */
    stands: (cast) => !!cast && edits.casts.some((c) => c.id === cast.id),
    /** A cast's edit as it stands in the land now, or null if it is no longer there. @param {{ id: number }} cast */
    editOf: (cast) => (cast && edits.casts.find((c) => c.id === cast.id)?.edits[0]) || null,
    /** What plan() and dig() say when the world's list of edits is full. */
    FULL,
    /** Whether every store of the land has caught up with the last change to it. */
    get settled() { return edits.settled; },

    /**
     * Whether the sea lies over each of some places, asked of the land itself: true anywhere,
     * where wet() is only true near the player. Asks the GPU: slow.
     * @param {[number, number][]} points @returns {boolean[]}
     */
    wetAt: (points) => land.query(points, 4, true).map((p) => p.h < 0),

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
