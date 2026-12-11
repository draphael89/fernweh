// The herds answer what happens near them (docs/unbound/living.md).
//
// A blast frightens for itself: S.blast() sends every animal for a long way round running
// (src/life/sim.js, quake()), a bolt of the storm's among them. What is added here is the fight:
// wherever a blow lands that no blast dealt, the grazing herds within earshot bolt from it as
// one, as they would from a wolf seen (sim.js, fright()). Nothing here calls them back. When the
// fear has left them they drift together and graze again, which is the life sim's own doing.
export const ANIMALS = {
  fight: 80,        // how far a blow is heard by the herds, m
  again: 1.5,       // seconds before blows at the same place frighten anew
  same: 40,         // how near two blows are to be the same place, m
};

/** @param {any} S the shared services */
export function createAnimals(S) {
  const { bus, life, time } = S;
  /** @type {{ x: number, z: number, t: number }[]} */
  const heard = [];
  let frights = 0, ran = 0;

  // A blow is kept until this track's next step, because a blast tells its blows one by one
  // before it tells of itself, and a blast's blows are not the fight's: it has frightened for
  // itself already, and far wider. (Heard twice, a cataclysm's thirty dead sent every herd about
  // it bolting as one through whatever stood beyond its reach.)
  /** @type {{ at: number[], who: any }[]} */
  const waiting = [];
  bus.on('hit', (e) => { if (e?.at) waiting.push({ at: e.at, who: e.target }); });
  bus.on('blast', (e) => {
    const its = new Set((e?.hits ?? []).map((h) => h.c));
    for (let i = waiting.length - 1; i >= 0; i--) if (its.has(waiting[i].who)) waiting.splice(i, 1);
  });

  function hear(at) {
    for (let i = heard.length - 1; i >= 0; i--) if (time.now - heard[i].t > ANIMALS.again) heard.splice(i, 1);
    if (heard.some((h) => Math.hypot(h.x - at[0], h.z - at[2]) < ANIMALS.same)) return;
    heard.push({ x: at[0], z: at[2], t: time.now });
    const n = life.fright(at[0], at[2], ANIMALS.fight);
    if (!n) return;
    frights++;
    ran += n;
    bus.emit('living:fright', { at: [at[0], at[2]], ran: n });
  }

  return {
    ANIMALS,
    step() { for (const w of waiting.splice(0)) hear(w.at); },
    get tally() { return { frights, ran }; },
  };
}
