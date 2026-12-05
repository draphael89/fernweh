import { boxVisible, smoothstep } from '../core/math.js';
import { mesh, stageProgram } from '../gl/gl.js';
import { reefSocketOffsets } from '../world/choir-reef-pose.js';
import { CHOIR_REEF_FS, CHOIR_REEF_VS } from '../shaders/choir-reef.js';

function surface(gl, form) {
  return mesh(gl, [
    { loc: 0, size: 3, data: form.position }, { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint }, { loc: 3, size: 2, data: form.motion },
    { loc: 4, size: 3, data: form.breathDelta }, { loc: 5, size: 3, data: form.breathNormal },
  ], form.index);
}

function boundsOf(form) {
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let j=0; j<form.position.length; j+=3) {
    // The attachments can follow a swaying head through a half turn.
    const slack = 18*form.motion[2*j/3+1];
    for (let axis=0; axis<3; axis++) {
      const rest = form.position[j+axis], top = rest+form.breathDelta[j+axis];
      min[axis] = Math.min(min[axis],rest-slack,top-slack);
      max[axis] = Math.max(max[axis],rest+slack,top+slack);
    }
  }
  return {min,max};
}

export class ChoirReef {
  constructor(gl) {
    this.gl = gl;
    this.loaded = false;
    this.retryAt = 0;
    this.socketUniform = new Float32Array(9);
  }

  prepare(time) {
    if (this.ready || time < this.retryAt) return;
    this.stage ??= stageProgram(this.gl, 'choir-reef', CHOIR_REEF_VS, CHOIR_REEF_FS);
    this.stageDepth ??= stageProgram(this.gl, 'choir-reef-depth', CHOIR_REEF_VS, 'void main(){}');
    this.ready = import('./choir-reef-mesh.js').then(({ loadChoirReef }) => loadChoirReef()).then(forms => {
      this.paint = this.stage();
      this.depth = this.stageDepth();
      this.bounds = boundsOf(forms[0]);
      this.models = forms.map(form => surface(this.gl, form));
      this.contactData = forms.contactData;
      this.loaded = true;
      return true;
    }).catch(error => {
      console.warn('Could not load the choir reef:', error.message);
      this.ready = null;
      this.retryAt = time+12;
      return false;
    });
  }

  update(frame, reef, members, planes) {
    this.shown = null;
    if (!reef) return;
    this.prepare(frame.uTime);
    if (!this.loaded) return;
    const [x,y,z] = reef.center.map((v,i) => v-frame.uCamPos[i]);
    // The sprawling outcrop can extend behind the swimmer while all three
    // eyes are out of frame. It gets its own frustum and projected LOD.
    const {min,max} = this.bounds;
    if (!boxVisible(planes,x+min[0],y+min[1],z+min[2],x+max[0],y+max[1],z+max[2])) return;
    const nearest = Math.hypot(Math.max(0,x+min[0],-x-max[0]),Math.max(0,y+min[1],-y-max[1]),
                               Math.max(0,z+min[2],-z-max[2]));
    const presence = 1-smoothstep(114,158,nearest);
    if (presence <= 0) return;
    const limit = Math.min(112,.125/frame.uPixelAngle);
    this.detailed = nearest < limit*(this.detailed ? 1.15 : 1);
    this.shown = this.models[this.detailed ? 0 : 1];
    const offsets = reefSocketOffsets(reef,members);
    for (let i=0; i<3; i++) this.socketUniform.set(offsets[i],3*i);
    const singer = members.find(a => a.choirId === reef.id && a.choirRole === 0);
    this.uniforms = {
      uReefCenter: reef.center, uBreath: [reef.breath,reef.phase], uSockets: this.socketUniform,
      uPresence: presence, uSong: (singer?.choirBloom ?? 0)*(1-(singer?.shut ?? 1)),
    };
  }

  draw(frame) {
    if (!this.shown) return;
    this.paint.use(frame,this.uniforms);
    this.shown.draw();
  }

  drawShadow(frame) {
    if (!this.shown) return;
    // Several of the thin leaves are nearly edge-on to the raking light.
    // Move the caster into its slope to keep banded acne off the broad faces.
    const gl = this.gl;
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.8,2);
    this.depth.use(frame,this.uniforms);
    this.shown.draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
}
