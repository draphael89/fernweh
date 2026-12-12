// Reads the .hero files Blender writes (tools/blender/hero_io.py) and skins them on the GPU.
// A skinning matrix takes a rest-pose point to its posed place, in a frame with world axes
// whose origin the drawing code chooses (the animal's feet), which keeps precision far out.
import { texture } from '../gl/gl.js';

export const MAX_BONES = 256;  // Joint indices are unsigned bytes.

export const SKIN_GLSL = `
uniform highp sampler2D uBones;          // a bone to a row: the four columns of its matrix
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;     // linear colour, occlusion
layout(location = 3) in vec4 aExtra;     // material id / 255, roughness, coat weight, coat roughness
layout(location = 4) in uvec4 aJoints;
layout(location = 5) in vec4 aWeights;
mat4 boneAt(uint i) {
  int r = int(i);
  return mat4(texelFetch(uBones, ivec2(0, r), 0), texelFetch(uBones, ivec2(1, r), 0),
              texelFetch(uBones, ivec2(2, r), 0), texelFetch(uBones, ivec2(3, r), 0));
}
mat4 skinMatrix() {
  return boneAt(aJoints.x) * aWeights.x + boneAt(aJoints.y) * aWeights.y
       + boneAt(aJoints.z) * aWeights.z + boneAt(aJoints.w) * aWeights.w;
}
`;

// The file as { header, bytes, base }: header.attributes and header.index hold offsets from base.
export function parseHero(buffer) {
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'HERO') throw new Error('Not a .hero file');
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  if (view.getUint32(4, true) !== 1) throw new Error('Unknown .hero version');
  const length = view.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length)));
  return { header, bytes, base: 12 + length };
}

export async function fetchHero(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}: ${res.status}`);
  return parseHero(await res.arrayBuffer());
}

export class HeroMesh {
  static async load(gl, url) {
    return new HeroMesh(gl, await fetchHero(url));
  }

  constructor(gl, { header, bytes, base, vao }) {
    Object.assign(this, { gl, header, count: header.indices });
    if (header.bones.length > MAX_BONES) throw new Error(`${header.name}: too many bones`);
    this.byName = Object.fromEntries(header.bones.map((b, i) => [b.name, i]));
    // Twins share immutable geometry, but need independent poses for the
    // colour and shadow passes. A second horse only costs one bone palette.
    this.vao = vao || this.geometry(header, bytes, base);
    this.matrices = new Float32Array(header.bones.length * 16);
    for (let i = 0; i < header.bones.length; i++) this.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
    this.bones = texture(gl, { w: 4, h: header.bones.length, format: 'rgba32f', filter: 'nearest', data: this.matrices });
  }

  geometry(header, bytes, base) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = (target, from, length) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, bytes.slice(base + from, base + from + length), gl.STATIC_DRAW);
      return b;
    };
    ['position', 'normal', 'color', 'extra', 'joints', 'weights', 'loom'].forEach((key, loc) => {
      if (key === 'loom' && !header.attributes.loom) return;
      const a = header.attributes[key];
      const width = a.type === 'f32' ? 4 : 1;
      buffer(gl.ARRAY_BUFFER, a.offset, header.vertices * a.size * width);
      gl.enableVertexAttribArray(loc);
      if (key === 'joints') gl.vertexAttribIPointer(loc, a.size, gl.UNSIGNED_BYTE, 0, 0);
      else gl.vertexAttribPointer(loc, a.size, a.type === 'f32' ? gl.FLOAT : gl.UNSIGNED_BYTE, a.type !== 'f32', 0, 0);
    });
    buffer(gl.ELEMENT_ARRAY_BUFFER, header.index.offset, header.indices * 4);
    gl.bindVertexArray(null);
    return vao;
  }

  // matrices: column-major, 16 numbers a bone, in the order of header.bones.
  setBones(matrices) {
    const { gl } = this;
    this.matrices.set(matrices.subarray(0, this.header.bones.length * 16));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bones.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, this.header.bones.length, gl.RGBA, gl.FLOAT, this.matrices);
  }

  // The program in use must have been given { uBones: this.bones }.
  draw() {
    const { gl } = this;
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }
}
