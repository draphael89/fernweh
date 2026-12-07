import { ECHO_GLSL } from './undersea.js';

// Moon jellies share the reef's depth buffer. Their bells refract the actual
// canyon or dolphin behind them, with much shorter visibility for distant tissue.
export const JELLY_FS = `
${ECHO_GLSL}
uniform vec3 uCamPos,uCamRight,uCamUp;
uniform sampler2D uDist,uWaterImage;
uniform vec2 uUvScale;
uniform float uTime;
in vec3 vWorld;
in vec4 vJelly,vPaint;
out vec4 oColor;
void main(){
  vec3 rel=vWorld-uCamPos;
  float distance=length(rel);
  vec2 size=vec2(textureSize(uDist,0)), uv=gl_FragCoord.xy/size;
  if(distance>abs(texture(uDist,uv).r))discard;
  vec3 local=vJelly.xyz, eye=-rel/max(distance,0.001);
  vec3 n=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  if(dot(n,eye)<0.0)n=-n;
  float rim=pow(1.0-clamp(dot(n,eye),0.0,1.0),1.65);
  float hue=0.5+0.5*cos(vJelly.w);
  vec3 tint=mix(vec3(0.22,0.64,0.82),vec3(0.67,0.33,0.72),hue*0.77);
  float bell=1.0-step(0.25,vPaint.a);
  float radius=length(local.xz), angle=atan(local.z,local.x);
  // Radial canals split as they approach the bell's perimeter.
  float canal=pow(0.5+0.5*cos(angle*16.0+0.75*sin(5.0*angle+5.0*radius)),13.0)*smoothstep(0.17,0.74,radius);
  float fringe=smoothstep(0.92,0.99,radius);
  float light=0.77+0.23*sin(uTime*1.48+vJelly.w-radius*3.8);
  float vis=exp(-distance*0.019);
  float alpha=mix(0.35+0.25*vPaint.a,0.045+0.21*rim+0.14*canal+0.13*fringe,bell)*vis;
  vec2 offset=vec2(dot(n,uCamRight),dot(n,uCamUp))*min(0.007,0.065/max(distance,1.0))*bell*uUvScale;
  vec2 maxUv=max(uUvScale-0.5/size,vec2(0.001));
  vec2 refractUV=clamp(uv+offset,vec2(0),maxUv);
  if(abs(texture(uDist,refractUV).r)<distance)refractUV=uv;
  vec3 scene=texture(uWaterImage,refractUV).rgb;
  vec3 color=mix(vPaint.rgb*vec3(0.82,0.94,1.0),mix(scene,tint,0.44+0.24*rim),bell);
  vec3 living=tint*(0.10+0.37*canal+0.26*rim+0.13*fringe)*bell*light;
  if(uEcho.w>=0.0)living+=echoLight(rel,1.0);
  oColor=vec4((color+living)*alpha,alpha);
}`;
