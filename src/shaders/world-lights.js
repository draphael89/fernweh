// World lights (docs/unbound.md): up to WORLD_LIGHTS points of light that fall on whatever is lit
// by litSurface() or litPBR() (./world.js), for a spell's glare and a fire's glow. They are in the
// shaders only under ?unbound=1: without it every string below is empty and each shader's source
// is, to the byte, the one it always was.
//
// A surface is lit by them only if its shader says where it is: LIT_AT('wp') put before the call
// to litSurface()/litPBR() (`wp` being the fragment's place in the world). A shader with a light
// sum of its own adds them with LIT_ADD('col', 'albedo', 'wp', 'n'). The renderer sends the
// lights with every frame (view.lights; src/render/renderer.js).
import { UNBOUND } from '../world/edits.js';

export const WORLD_LIGHTS = 8;
export const LIGHTS_GLSL = UNBOUND ? `
uniform vec4 uLightAt[${WORLD_LIGHTS}];     // where in the world, and how far it reaches, m
uniform vec4 uLightHue[${WORLD_LIGHTS}];    // its colour times its strength
uniform int uLightCount;
bool gLit = false;
vec3 gLitAt = vec3(0.0);
vec3 worldLightsAt(vec3 wp, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${WORLD_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec3 to = uLightAt[i].xyz - wp;
    float d2 = dot(to, to), reach = uLightAt[i].w;
    if (d2 >= reach * reach) continue;
    float d = sqrt(d2), fall = 1.0 - d / reach;
    // A little of it comes round to faces turned away, as light does off the ground beside them.
    sum += uLightHue[i].rgb * (fall * fall) * (0.22 + 0.78 * max(dot(n, to / max(d, 1e-3)), 0.0));
  }
  return sum;
}
vec3 worldLights(vec3 n) { return gLit ? worldLightsAt(gLitAt, n) : vec3(0.0); }
` : '';
export const LIT_SURFACE = UNBOUND ? ' + worldLights(n)' : '';
export const LIT_PBR = UNBOUND ? '  direct += albedo * (1.0 - metallic) / PI * worldLights(n);\n' : '';
/** One statement for a shader that calls litSurface() or litPBR(): where the surface is. Empty outside Unbound. @param {string} wp */
export const LIT_AT = (wp) => (UNBOUND ? `gLit = true; gLitAt = ${wp}; ` : '');
/** One statement for a shader with a light sum of its own. Empty outside Unbound. @param {string} col @param {string} albedo @param {string} wp @param {string} n */
export const LIT_ADD = (col, albedo, wp, n) => (UNBOUND ? `${col} += ${albedo} * worldLightsAt(${wp}, ${n}) / PI; ` : '');
