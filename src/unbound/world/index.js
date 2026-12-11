// Track 5, world (docs/unbound.md): a vaster and lusher land.
//
// Nothing stands here yet. To come: far provinces with summits over four kilometres, behind a
// mask that is exactly nothing near home (so the journey's places stand where they stood);
// lusher plants; a deeper air. Most of that is in the world's own files (src/shaders/terrain*.js,
// src/world/terrain-map.js, src/render/ground.js, src/render/vegetation.js, the sky's), which
// pass to this track, and it shows in the calm game too. This module is for the part of it that
// belongs to the mode alone.

/** @param {any} _S the shared services */
export function create(_S) {
  return { name: 'world' };
}
