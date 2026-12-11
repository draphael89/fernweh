// The living world's sense of timing (docs/unbound/living.md).
//
// One thing at a time, and each thing in four movements: calm, in which nothing is asked of the
// player; an omen, in which what is coming can be seen or heard and is said in a line; the
// spectacle itself; and its aftermath, in which what it left is said and the world draws breath.
// Then calm again, and after it something else. The acts are handed in (storms, falling stars, a
// mountain, the herds): the director only chooses the next and keeps the time.
//
// Every choice is drawn from one stream of seeded chance, so the same seed tells the same story,
// and another seed another.
export const PACE = {
  first: [38, 56],      // seconds of calm before the first omen of a page
  calm: [45, 80],       // and between one thing and the next
  hasten: 2.5,          // K: how soon the next thing begins
};

/**
 * An act: { name, weight, can(): boolean, omen(): seconds, begin(called): seconds, done?(): boolean,
 * end(): seconds, at?(): [x, z], hurry?(), call?() } - what it does in each movement, and how long
 * that movement is. call(): it is brought on at once, where the player is (K).
 * @param {any} S @param {any} hazards @param {any} voice @param {any[]} acts
 */
export function createDirector(S, hazards, voice, acts) {
  const { bus, time } = S;
  const rng = S.rng('living:director');
  /** @type {{ t: number, act: string, phase: string }[]} */
  const log = [];
  const d = {
    phase: 'calm', t: 0, until: rng.range(...PACE.first),
    /** @type {any} */ act: null,
    /** @type {string | null} */ last: null,
    /** @type {string | null} */ asked: null,
    count: 0,
  };

  function enter(phase, seconds) {
    d.phase = phase;
    d.t = 0;
    d.until = seconds;
    log.push({ t: time.now, act: d.act?.name ?? '', phase });
    if (log.length > 400) log.shift();
    bus.emit('living:act', { act: d.act?.name ?? null, phase, at: d.act?.at?.() ?? null });
  }

  function choose() {
    if (d.asked) {
      const a = acts.find((o) => o.name === d.asked);
      d.asked = null;
      if (a?.can()) return a;
    }
    const open = acts.filter((a) => a.weight > 0 && a.can());
    if (!open.length) return null;
    // Never the same thing twice running while there is anything else to do.
    const fresh = open.length > 1 ? open.filter((a) => a.name !== d.last) : open;
    let roll = rng() * fresh.reduce((s, a) => s + a.weight, 0);
    for (const a of fresh) if ((roll -= a.weight) <= 0) return a;
    return fresh[fresh.length - 1];
  }

  return {
    PACE,
    get phase() { return d.phase; },
    get act() { return d.act?.name ?? null; },
    get count() { return d.count; },
    /** Seconds until the calm ends (0 outside it). */
    get wait() { return d.phase === 'calm' ? Math.max(0, d.until - d.t) : 0; },
    log,
    /** The acts by name, for the almanac and the check. */
    acts: Object.fromEntries(acts.map((a) => [a.name, a])),

    /** K: whatever is next comes now. Returns what was hurried: 'calm', 'omen' or null. */
    hasten() {
      hazards.rules.asked = true;
      if (d.phase === 'calm') { d.until = Math.min(d.until, d.t + PACE.hasten); return 'calm'; }
      if (d.phase === 'omen') { d.until = Math.min(d.until, d.t + PACE.hasten); d.act?.hurry?.(); return 'omen'; }
      if (d.phase === 'aftermath') { d.until = Math.min(d.until, d.t + PACE.hasten); return 'aftermath'; }
      return null;
    },
    /** The next thing shall be this one. @param {string} name */
    ask(name) { d.asked = name; },
    /**
     * The thing asked for begins here and now, whatever else was going on: an act that can be
     * called (it has a call()) takes the stage at once, with no omen. Returns whether it did.
     * @param {string} name
     */
    call(name) {
      const a = acts.find((o) => o.name === name);
      if (!a?.call || hazards.rules.still) return false;
      hazards.rules.asked = true;
      d.act = a;
      d.last = a.name;
      d.count++;
      a.call();
      enter('spectacle', a.begin(true));
      return true;
    },

    step(dt) {
      if (hazards.rules.still) return;
      d.t += dt;
      if (d.phase === 'calm') {
        if (d.t < d.until) return;
        const a = choose();
        if (!a) { d.until = d.t + 12; return; }
        d.act = a;
        d.last = a.name;
        d.count++;
        enter('omen', a.omen());
      } else if (d.phase === 'omen') {
        if (d.t >= d.until) enter('spectacle', d.act.begin());
      } else if (d.phase === 'spectacle') {
        if (d.t >= d.until || d.act.done?.()) enter('aftermath', d.act.end());
      } else if (d.t >= d.until) {
        d.act = null;
        enter('calm', rng.range(...PACE.calm));
      }
    },
  };
}
