import { reefBuffers } from './reef-meshes.js';

// Send each finished shape independently, so even a very short approach can
// use the meshes that have reached the main thread before the camera goes under.
self.onmessage = ({ data: batches }) => {
  for (const [batch, kind] of batches) {
    const geometry = reefBuffers(kind, batch !== kind);
    self.postMessage({ batch, geometry }, Object.values(geometry).map(array => array.buffer));
  }
  self.close();
};
