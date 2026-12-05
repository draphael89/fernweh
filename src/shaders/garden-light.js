// Small sources occupying real chambers. The RGB light is applied to the
// existing mineral albedo and world-space rock normal before fog and shadow.
export const GARDEN_LIGHT = `
uniform int uGlassLightCount;
uniform vec4 uGlassLamps[6]; // camera-relative positions and occupied range (m)
uniform vec3 uGlassFlux[6];
vec3 glassIrradiance(vec3 p,vec3 n) {
  vec3 irradiance=vec3(0.);
  for(int i=0;i<6;i++){
    if(i>=uGlassLightCount) break;
    vec3 ray=uGlassLamps[i].xyz-p;
    float d2=dot(ray,ray), radius=uGlassLamps[i].w;
    float q=d2/(radius*radius);
    if(q<1.) {
      float falloff=(1.-q)*(1.-q)/(1.+7.*q);
      float facing=max(0.,dot(n,ray*inversesqrt(max(.001,d2))));
      irradiance+=uGlassFlux[i]*falloff*(.10+.90*facing);
    }
  }
  return irradiance;
}`;
