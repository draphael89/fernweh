// Track 7, living (docs/unbound.md): a world that does things of its own.
//
// Nothing stands here yet. To come: storms that travel, eruptions, showers of meteors, herds and
// packs at odds with each other, fire that spreads and ground that grows back. The living world
// itself (src/life/) passes to this track. Whatever of it breaks the land or hurts anything goes
// through services.blast() and services.terrain, never to src/world/edits.js directly: that is
// how a meteor's crater is weighed against the held places like any other.

/** @param {any} _S the shared services */
export function create(_S) {
  return { name: 'living' };
}
