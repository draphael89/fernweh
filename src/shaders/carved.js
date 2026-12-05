// What the walkable carving looks like (its shape is in src/world/carving.js): old flags on the
// floor, broken strata in the walls, a pale crumbling coping, bare earth where the grass gives
// out, and a shadow worked out from the sun and the profile, so it turns as the day does.
// Needs COMMON, LIGHT_GLSL (uSunDir) and CUT_GLSL.
export const CUT_LOOK_GLSL = `
uniform float uCutPlain;        // 1 takes away the trench's own shadow, to judge it

// Flags: distance to the nearest seam, and a number for the stone it belongs to.
vec3 cutFlags(vec2 q) {
  vec2 i = floor(q);
  float f1 = 81.0, f2 = 81.0;
  ivec2 nearest = ivec2(i);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 c = ivec2(i) + ivec2(x, y);
      vec2 h = hash22(c, 731u);
      vec2 offset = vec2(c) + 0.15 + 0.7 * h - q;
      float d = dot(offset, offset);
      if (d < f1) { f2 = f1; f1 = d; nearest = c; }
      else if (d < f2) f2 = d;
    }
  }
  vec2 lean = hash22(nearest, 759u) - 0.5;
  return vec3(sqrt(f2) - sqrt(f1), hash12(nearest, 745u), lean.x + lean.y * 0.5);
}

// Dresses the ground in and beside the trench. 'before' is the ground before anything was
// painted on it. Returns how much of the sun gets in. Where the trench runs out, it all fades
// back into the painted line.
float dressCut(inout vec3 albedo, inout vec3 n, inout float gloss, inout float ao, vec3 before, vec2 p, float dist, float px) {
  vec3 k = cutStroke(p);
  float off = abs(k.x);
  if (k.y <= 0.001 || off > CUT_HALF + 4.2) return 1.0;
  float d = cutReach(k.x, k.z);
  float side = step(0.0, k.x);
  float along = CUT_R / 5.2 * (1.5 * k.z + k.z * k.z / 12.5664);      // metres along the curve
  float far = smoothstep(45.0, 210.0, dist);
  float fine = 1.0 - smoothstep(12.0, 38.0, dist);
  float grain = gnoise(p * 5.1), blot = gnoise(p / 1.9 + 11.0), pit = gnoise(p * 13.0 + 5.0);
  float crumble = gnoise(p * 2.3 + 4.0) * 0.2 + grain * 0.08;

  vec3 c = before;
  // Heath and sedge in patches round about, so the way in is not one even straw.
  float about = (1.0 - smoothstep(CUT_HALF + 2.0, CUT_HALF + 4.2, off)) * (1.0 - far);
  float patchA = smoothstep(-0.05, 0.4, gnoise(p / 4.3 + 21.0) + gnoise(p / 1.3) * 0.3);
  float patchB = smoothstep(0.05, 0.45, gnoise(p / 6.7 + 47.0));
  c = mix(c, vec3(0.080, 0.050, 0.040), patchA * about * 0.7);
  c = mix(c, vec3(0.055, 0.082, 0.032), patchB * (1.0 - patchA) * about * 0.7);

  // Bare, gritty earth where the grass gives out.
  float earth = 1.0 - smoothstep(CUT_HALF + 0.55, CUT_HALF + 1.8, d + gnoise(p / 0.9) * 0.55);
  vec3 soil = mix(vec3(0.088, 0.062, 0.040), vec3(0.190, 0.140, 0.086), smoothstep(-0.4, 0.5, blot + grain * 0.4));
  soil *= 0.86 + 0.28 * gnoise(p * 23.0 + 9.0) * fine + 0.14 * pit * fine;
  soil = mix(soil, vec3(0.245, 0.210, 0.158), smoothstep(0.38, 0.5, pit) * fine * 0.8);
  vec4 chips = groundCells(p * 5.5, 797u);
  float chip = (1.0 - smoothstep(0.17, 0.23, chips.x)) * step(chips.y, 0.24) * fine;
  soil = mix(soil, vec3(0.255, 0.215, 0.155) * (0.65 + 0.7 * fract(chips.y * 11.0)), chip);
  c = mix(c, soil, earth * 0.94 * (1.0 - far * 0.7));
  float bank = 1.0 - smoothstep(CUT_HALF + 1.4, CUT_HALF + 2.2, d);
  c *= 1.0 - 0.3 * bank * far;                     // the dark bank every carved line has, from the air

  float depth = k.y * CUT_DEPTH * (0.92 + 0.08 * sin(k.z * 47.0));
  float drop = depth * (1.0 - smoothstep(CUT_HALF - 0.42, CUT_HALF + 0.12, d));
  float deep = drop / max(k.y * CUT_DEPTH, 0.01);  // 0 at the lip, 1 on the floor
  float wall = smoothstep(CUT_HALF - 0.50, CUT_HALF - 0.37, d) * (1.0 - smoothstep(CUT_HALF + 0.03, CUT_HALF + 0.11, d));

  // The floor: old flags, no two alike, half of the seams silted up.
  vec2 warp = vec2(gnoise(p * 0.85 + 2.0), gnoise(p * 0.85 + 31.0)) * 0.42 + vec2(grain, gnoise(p * 4.3 + 8.0)) * 0.05;
  vec3 flags = cutFlags(vec2(along / 1.15, k.x / 0.82) + warp);
  float open_ = smoothstep(-0.2, 0.25, gnoise(p * 0.7 + 13.0) + (flags.y - 0.5) * 0.4);
  float seam = (1.0 - smoothstep(0.012, 0.05 + px * 1.2 + max(grain, 0.0) * 0.05, flags.x)) * (0.25 + 0.75 * open_);
  float tone = fract(flags.y * 7.31);
  vec3 floorCol = mix(vec3(0.215, 0.195, 0.162), vec3(0.355, 0.318, 0.245), flags.y);
  floorCol = mix(floorCol, vec3(0.265, 0.205, 0.140), step(0.72, tone) * 0.75);      // some beds run brown
  floorCol = mix(floorCol, vec3(0.258, 0.245, 0.222), step(tone, 0.2) * 0.7);        // some grey
  floorCol *= 0.9 + 0.2 * blot + 0.16 * grain + 0.2 * pit * fine;
  floorCol = mix(floorCol, floorCol * 1.22, (1.0 - smoothstep(0.2, 0.9, off + blot * 0.4)) * 0.8);   // worn pale down the middle
  float lichen = smoothstep(0.28, 0.44, gnoise(p * 3.7 + 11.0) + grain * 0.25 + pit * 0.1);
  lichen *= smoothstep(-0.15, 0.3, gnoise(p * 17.0 + 4.0) + pit * 0.4);
  floorCol = mix(floorCol, mix(vec3(0.43, 0.255, 0.050), vec3(0.36, 0.30, 0.12), smoothstep(-0.2, 0.3, grain)), lichen * step(0.66, flags.y) * fine * 0.7);
  floorCol = mix(floorCol, vec3(0.325, 0.340, 0.235), smoothstep(0.25, 0.5, gnoise(p * 1.9 + 3.0) + pit * 0.12) * 0.5);
  // Silt and grit gathered against the walls and in the open seams.
  float silt = max(smoothstep(CUT_HALF - 0.95, CUT_HALF - 0.45, d + blot * 0.45 + grain * 0.15), seam * open_);
  vec3 siltCol = mix(vec3(0.080, 0.058, 0.038), vec3(0.185, 0.145, 0.095), smoothstep(-0.3, 0.5, pit + grain * 0.5));
  floorCol = mix(floorCol, siltCol, silt * 0.85);
  floorCol = mix(floorCol, floorCol * 0.45, seam * (1.0 - far));

  // A few broad flags carry the same turning herd that surrounds the rider. A cut into
  // pale stone leaves a dark channel and a thin fresh edge, even in the evening light.
  vec2 seal = vec2(k.x / 1.24, (mod(along + 8.5, 17.0) - 8.5) / 1.48);
  if (dot(seal, seal) < 1.12 && dist < 55.0) {
    float fade = 1.0 - smoothstep(32.0, 55.0, dist);
    float field = (1.0 - smoothstep(0.88, 1.05, length(seal) + blot * 0.07)) * fade;
    float etch = carvedHerd(seal + 0.009 * vec2(grain, pit));
    float aa = 0.01 + px * 0.6;
    float cut = 1.0 - smoothstep(0.028, 0.032 + aa, etch);
    float edge = 1.0 - smoothstep(0.042, 0.05 + aa, etch);
    vec3 slab = vec3(0.405, 0.344, 0.246) * (0.87 + 0.22 * blot + 0.12 * grain);
    slab += vec3(0.16, 0.13, 0.075) * edge;
    slab = mix(slab, vec3(0.074, 0.060, 0.034), cut * (0.9 + pit * 0.12));
    floorCol = mix(floorCol, slab, field);
  }

  // The walls: the hill's own beds, broken into blocks, damp and dark at the foot.
  vec3 blocks = wall > 0.0 ? cutFlags(vec2(along / 0.62 + side * 17.0, drop / 0.19 + gnoise(p * 1.6) * 0.5) + vec2(grain, pit) * 0.12) : vec3(1.0);
  float joint = 1.0 - smoothstep(0.03, 0.16 + px * 2.0, blocks.x);
  vec3 wallCol = mix(vec3(0.150, 0.122, 0.092), vec3(0.305, 0.255, 0.180), blocks.y);
  wallCol = mix(wallCol, vec3(0.215, 0.215, 0.200), step(0.76, fract(blocks.y * 5.7)));
  wallCol *= 0.85 + 0.3 * blot + 0.22 * grain + 0.2 * pit * fine;
  wallCol *= (1.0 - 0.55 * joint) * mix(1.15, 0.62, smoothstep(0.35, 0.95, deep));
  // Under the coping the earth has washed out, leaving a line of shade.
  wallCol *= 1.0 - 0.5 * (1.0 - smoothstep(0.03, 0.2, abs(deep - 0.17)));

  // The coping: pale stones set along the top, some of them gone.
  float run = along * 1.55 + side * 40.0 + gnoise(p * 1.4) * 0.55;
  float which = hash12(ivec2(int(floor(run)), int(side)), 781u);
  float gap = 1.0 - smoothstep(0.025, 0.075 + px, min(fract(run), 1.0 - fract(run)));
  float lipIn = smoothstep(CUT_HALF + 0.03, CUT_HALF + 0.11, d);
  float lipOut = 1.0 - smoothstep(CUT_HALF + 0.30 + which * 0.34 - px, CUT_HALF + 0.36 + which * 0.34 + px, d + crumble);
  float lip = lipIn * lipOut * step(0.16, which);
  vec3 lipCol = mix(vec3(0.300, 0.270, 0.208), vec3(0.510, 0.462, 0.352), fract(which * 3.9));
  lipCol *= 0.86 + 0.24 * blot + 0.22 * grain + 0.18 * pit * fine;
  float mossed = smoothstep(0.05, 0.5, gnoise(p / 3.4 + 61.0));            // only some stretches
  lipCol = mix(lipCol, vec3(0.090, 0.108, 0.040), smoothstep(0.22, 0.4, gnoise(p * 4.3 + 23.0) + pit * 0.3 + grain * 0.2) * mossed * 0.8);
  lipCol *= 1.0 - 0.6 * gap * fine;

  float bed = 1.0 - smoothstep(CUT_HALF + 0.03, CUT_HALF + 0.11, d);          // floor and walls
  vec3 rock = mix(floorCol, wallCol, wall);
  // Moss holds on where the wall meets the floor.
  float corner = (d - CUT_HALF + 0.50) / 0.14;
  float foot = exp(-corner * corner) * smoothstep(-0.02, 0.38, gnoise(p * 1.3 + 7.0) + grain * 0.35);
  rock = mix(rock, vec3(0.058, 0.090, 0.022), foot * 0.85);
  c = mix(c, rock, bed);
  c = mix(c, lipCol, lip);
  // From the air it is one more pale line.
  float pale = 1.0 - smoothstep(CUT_HALF + 0.3 - px, CUT_HALF + 0.38 + px, d + crumble);
  vec3 chalk = vec3(0.68, 0.63, 0.5) * (0.8 + 0.32 * gnoise(p / 2.9) + 0.14 * gnoise(p / 0.8));
  c = mix(c, chalk * (1.0 - 0.2 * wall), pale * far * 0.85);
  albedo = mix(albedo, c, k.y);

  // The trench's own slopes, finer than any height map; each stone sits at its own tilt.
  float e = 0.05;
  vec2 slope = vec2(cutDrop(p + vec2(e, 0.0)) - cutDrop(p - vec2(e, 0.0)), cutDrop(p + vec2(0.0, e)) - cutDrop(p - vec2(0.0, e))) / (2.0 * e);
  n = normalize(n + vec3(slope.x, 0.0, slope.y) * n.y);
  float stone = max(bed, lip) * k.y * (1.0 - far);
  vec2 tilt = mix(vec2(flags.z, (flags.y - 0.5) * 0.6) * 0.34, vec2(blocks.z, blocks.y - 0.5) * 0.5, wall);
  tilt += vec2(grain, gnoise(p * 5.9 + 19.0)) * 0.2 * fine + vec2(pit, gnoise(p * 11.0 + 2.0)) * 0.13 * fine;
  n = normalize(n + vec3(tilt.x, 0.0, tilt.y) * stone);
  gloss = mix(gloss, 0.0, stone);                  // dry stone: no sheen, or the floor reads as water
  ao *= 1.0 - 0.42 * k.y * bed * smoothstep(CUT_HALF - 1.0, CUT_HALF - 0.45, d) * (1.0 - smoothstep(CUT_HALF - 0.3, CUT_HALF - 0.02, d));

  // Its shadow: walk toward the sun across the section and see whether the other side rises.
  if (drop < 0.012 || uCutPlain > 0.5) return 1.0;
  vec2 outward = normalize(p - CUT_CENTRE);
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float lean = dot(key.xz, outward) / max(key.y, 0.03);             // metres across per metre up
  // Along this light ray only the side of the cut changes. Its two ragged edges stay put.
  float leftLip = cutReach(-1.0, k.z) - 1.0;
  float rightLip = cutReach(1.0, k.z) - 1.0;
  float worst = -1.0;
  for (int i = 1; i <= 10; i++) {
    float up = drop * float(i) / 10.0;
    float crossAt = k.x + lean * up;
    float edge = abs(crossAt) + (crossAt > 0.0 ? rightLip : leftLip);
    worst = max(worst, drop - up - depth * (1.0 - smoothstep(CUT_HALF - 0.42, CUT_HALF + 0.12, edge)));
  }
  float lit = 1.0 - smoothstep(-0.012, 0.026, worst + grain * 0.012);
  // In shade the stone is lit mostly by the sky; light thrown off the sunlit side and the
  // earth keeps it reading as stone, not as water.
  albedo *= mix(vec3(1.0), vec3(1.42, 1.04, 0.66), (1.0 - lit) * stone);
  return lit;
}
`;
