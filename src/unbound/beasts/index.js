// Track 6, beasts (docs/unbound.md): the giants.
//
// Nothing stands here yet. To come: a dragon or a colossus, made in Blender
// (tools/blender/hero_io.py) at the bar the horse and the bird set, or not at all. It is fought
// through the same registry as everything else: services.combat.add({ kind, team, at, radius,
// height, maxHp, mass, onHit, onDeath }) gives it health and makes every attack and spell find
// it; its own blows go through combat.damage() and services.blast(), each after a warning that
// can be read. It is drawn by a renderer of its own, handed over in `renderers` below.

/** @param {any} _S the shared services */
export function create(_S) {
  return {
    name: 'beasts',
    renderers: { solids: [], veils: [], overlays: [] },
  };
}
