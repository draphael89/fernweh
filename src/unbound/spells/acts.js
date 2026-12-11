// An act: one cataclysm, from the key to the last thing it does to the land.
//
// Every cataclysm is the same few things in its own order: a cut weighed while the warning
// shows (services/terrain.js plan()), a list of moments to come, changes to the land made one
// at a time and never before the land has caught up with the last (so that no frame is asked
// to make the ground twice), blows dealt through services/blast.js, and things put in the air
// (air.js). This file is that machinery; each spell's own file is its timetable.
//
// One slot of the world's 128 to an act, whatever it is made of: the edit is cast once, with
// what of it is there at the outset, and brought on in the same slot (terrain.reshape()).
// If U takes the cast back while the act runs, the land is left alone from then on and the
// rest of the act is only seen and felt. If the world is full the act still falls, and cuts nothing.

/**
 * @param {any} S the services
 * @param {{ spell: string, at: number[], plan: any, lands: number }} how
 *   at: [x, y, z] where it falls. plan: what terrain.plan() said. lands: seconds until its great blow.
 */
export function createAct(S, { spell, at, plan, lands }) {
  const { terrain, blast, player } = S;
  /** @type {{ t: number, run: () => void }[]} */
  const moments = [];
  /** @type {{ change: object, touched: any, then?: () => void }[]} */
  const waiting = [];
  /** @type {((dt: number) => boolean | void)[]} */
  const always = [];

  const act = {
    spell, at, plan, lands,
    t: 0,
    /** @type {any} the cast in the land, once the first of it is there */
    cast: null,
    cut: false,
    /** @type {string | null} */
    why: plan?.ok ? null : plan?.why ?? null,
    hits: 0, killed: 0, felled: 0, changes: 0,
    /** @type {number[]} the tick of each change made to the land */
    changedAt: [],
    /** How much of its depth the sea let it keep, 1 for all of it. */
    share: plan?.ok ? plan.share ?? 1 : 0,
    /** Something to do `t` seconds into the act. */
    on(t, run) {
      let i = moments.length;
      while (i > 0 && moments[i - 1].t > t) i--;
      moments.splice(i, 0, { t, run });
    },
    /** Something to do every tick until it returns true. */
    each(fn) { always.push(fn); },
    /**
     * A change to the land, made when the land has caught up with the last: the first is the
     * cast itself (`change` laid over the edit as weighed), the rest are laid over it in the
     * same slot. `touched`: { at: [x, z], r } if less than all of it changes.
     * @param {object} change @param {{ at: number[], r: number } | null} [touched] @param {() => void} [then]
     */
    land(change, touched = null, then = undefined) { waiting.push({ change, touched, then }); },
    /** The edit as it stands in the land now, or null. */
    edit: () => terrain.editOf(act.cast),

    /** A blow of the act's, dealt through S.blast: the caster is never hurt by it. */
    strike(b) {
      const told = blast({ by: player.combatant, kind: 'spell', wet: false, ...b });
      act.hits += told.hits.length;
      act.killed += told.killed;
      act.felled += told.felled;
      return told;
    },
    /**
     * A great blow dealt as a front going out: from `from` metres to `radius` over `life`
     * seconds, a ring at a time, each ring hurting as that place in the whole blow would. Only
     * the hurt, the throw and the felling: what is seen and heard of it is its caster's to make once.
     */
    front({ at: mid, radius, from = 0, life = 1, ...b }) {
      const rings = Math.max(2, Math.ceil(life / 0.09));
      for (let i = 0; i < rings; i++) {
        const beyond = from + (radius - from) * (i / rings), upto = from + (radius - from) * ((i + 1) / rings);
        act.on(act.t + life * (i / rings), () => act.strike({ at: mid, radius, beyond, upto, heavy: false, fx: false, sound: false, shock: false, startle: false, scorch: false, ...b }));
      }
    },

    get warning() { return act.t < Math.min(lands, 1.2); },
    get landLeft() { return waiting.length; },
    /** Nothing more to come: every moment has passed and the land has all of it. */
    get over() { return !moments.length && !waiting.length && !always.length; },

    step(dt) {
      act.t += dt;
      while (moments.length && moments[0].t <= act.t) /** @type {any} */ (moments.shift()).run();
      for (let i = always.length - 1; i >= 0; i--) if (always[i](dt)) always.splice(i, 1);
      if (!waiting.length || !terrain.settled) return;
      const next = /** @type {any} */ (waiting.shift());
      if (act.plan?.ok) {
        if (!act.cast) {
          const got = terrain.cast(act.plan, next.change);
          if (got.ok) { act.cast = got.cast; act.cut = true; act.changes++; act.changedAt.push(S.time.ticks); } else {
            // Weighed again as it was cast (the land had changed under it) and refused: said, and nothing cut.
            act.plan = got;
            act.why = got.why ?? null;
            if (got.why) S.say(got.why);
          }
        } else if (terrain.reshape(act.cast, next.change, next.touched)) { act.changes++; act.changedAt.push(S.time.ticks); }
        else act.plan = { ok: false, why: null };       // U took it back: the land is left alone from here on
      }
      next.then?.();
    },
  };
  return act;
}
