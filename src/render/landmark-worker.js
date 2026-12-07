// Off-thread procedural mesh builder for heavy landmarks (floating isles, world trees).
import { createRng } from '../core/rng.js';
import { BUILDERS } from './landmark-meshes.js';

self.onmessage = ({ data }) => {
  const { id, kind, seed, biome } = data;
  const builder = BUILDERS[kind];
  if (!builder) return;
  const shape = builder(createRng(seed), biome);
  const { geo } = shape;
  const transfer = [
    geo.position.buffer,
    geo.normal.buffer,
    geo.colour.buffer,
    geo.info.buffer,
    geo.index.buffer,
  ];
  self.postMessage({ id, shape }, transfer);
};
