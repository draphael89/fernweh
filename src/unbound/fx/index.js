// Track 4, fx (docs/unbound.md): what the god powers and the fighting look and sound like.
//
// Nothing stands here yet: the walking skeleton's looks are the thin ones in services/fx.js and
// services/audio.js, which pass to this track. To come: debris on the GPU, dust and smoke,
// embers, lights from spells, the shockwave that bends the picture, impact frames, scorch marks,
// sound placed in the world. The seams are cut already and cost nothing outside Unbound:
// picture.lights (src/shaders/world-lights.js), picture.distort and picture.impact (src/shaders/post.js),
// and `renderers` below for anything with a pass of its own.

/** @param {any} _S the shared services */
export function create(_S) {
  return {
    name: 'fx',
    // input(cmd, dt) { return cmd; }, step(dt) {}, after(dt) {}, view(picture, alpha, dt) {},
    renderers: { solids: [], veils: [], overlays: [] },
  };
}
