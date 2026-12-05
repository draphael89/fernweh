import { boxVisible, smoothstep } from '../core/math.js';
import { mesh, stageProgram } from '../gl/gl.js';
import { reefSocketOffsets } from '../world/choir-reef-pose.js';
import { RIDGE_BOUNDS } from '../world/choir-ridge.js';
import { CHOIR_REEF_FS, CHOIR_REEF_VS } from '../shaders/choir-reef.js';

function surface(gl, form) {
  const attributes = [
    { loc: 0, size: 3, data: form.position }, { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint }, { loc: 3, size: 2, data: form.motion },
    { loc: 4, size: 3, data: form.breathDelta }, { loc: 5, size: 3, data: form.breathNormal },
  ];
  if (form.axial) attributes.push({loc:6,size:1,data:form.axial});
  return mesh(gl,attributes,form.index);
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

function distanceToBounds({min,max}, x, y, z) {
  return Math.hypot(Math.max(0,x+min[0],-x-max[0]), Math.max(0,y+min[1],-y-max[1]),
                    Math.max(0,z+min[2],-z-max[2]));
}

class RidgeSection {
  constructor(reef, index) {
    this.reef = reef;
    this.index = index;
    this.bounds = RIDGE_BOUNDS[index];
    this.retryAt = 0;
    this.shown = null;
  }

  prepare(time) {
    if (this.ready || time < this.retryAt) return;
    const reef = this.reef;
    reef.stagePrograms();
    this.ready = import('./choir-reef-mesh.js').then(({loadChoirRidge}) => loadChoirRidge(this.index)).then(forms => {
      reef.linkPrograms();
      this.bounds = boundsOf(forms[0]);
      this.far = surface(reef.gl,forms[1]);
      this.nearForm = forms[0];
      reef.ridgeContacts[this.index] = forms.contactData;
      return true;
    }).catch(error => {
      console.warn('Could not load choir ridge section '+this.index+':',error.message);
      this.ready = null;
      this.retryAt = time+12;
      return false;
    }).finally(() => { this.settled = true; });
  }

  update(frame, ridge, planes) {
    this.shown = null;
    if (!ridge) {
      this.resident = false;
      return;
    }
    if (!this.resident && !this.ready) {
      this.settled = false;
      this.retryAt = 0;
    }
    this.resident = true;
    const [x,y,z] = ridge.center.map((v,i) => v-frame.uCamPos[i]);
    this.distance = distanceToBounds(this.bounds,x,y,z);
    if (this.distance > 515) return;
    this.prepare(frame.uTime);
    const {min,max} = this.bounds;
    if (!this.far || !boxVisible(planes,x+min[0],y+min[1],z+min[2],x+max[0],y+max[1],z+max[2])) return;
    const presence = (1-smoothstep(442,490,this.distance))*smoothstep(250,285,-frame.uCamPos[1]);
    if (presence <= 0) return;
    const limit = Math.min(118,.12/frame.uPixelAngle);
    this.detailed = this.distance < limit*(this.detailed ? 1.16 : 1);
    if (this.detailed && !this.near) {
      this.near = surface(this.reef.gl,this.nearForm);
      this.nearForm = null;
    }
    this.shown = this.detailed ? this.near : this.far;
    this.uniforms = {uReefCenter:ridge.center,uBreath:[ridge.breath,ridge.phase],uRidge:1,
                     uWaveAge:ridge.waveAge ?? -1,uSong:0,uPresence:presence};
  }

  draw(frame) {
    if (!this.shown) return;
    this.reef.paint.use(frame,this.uniforms);
    this.shown.draw();
  }

  drawShadow(frame) {
    if (!this.shown || this.distance > 153) return;
    this.reef.depth.use(frame,this.uniforms);
    this.shown.draw();
  }
}

export class ChoirReef {
  constructor(gl) {
    this.gl = gl;
    this.loaded = false;
    this.retryAt = 0;
    this.socketUniform = new Float32Array(9);
    this.ridgeContacts = [null,null,null];
    this.sections = this.ridgeContacts.map((_,i) => new RidgeSection(this,i));
  }

  get ridgeReady() {
    return this.ridgeContacts.every(Boolean);
  }

  get ridgeSettled() {
    return this.sections.every(section => section.settled);
  }

  stagePrograms() {
    this.stage ??= stageProgram(this.gl, 'choir-reef', CHOIR_REEF_VS, CHOIR_REEF_FS);
    this.stageDepth ??= stageProgram(this.gl, 'choir-reef-depth', CHOIR_REEF_VS, 'void main(){}');
  }

  linkPrograms() {
    this.paint ??= this.stage();
    this.depth ??= this.stageDepth();
  }

  prepare(time) {
    if (this.ready || time < this.retryAt) return;
    this.stagePrograms();
    this.ready = import('./choir-reef-mesh.js').then(({ loadChoirReef }) => loadChoirReef()).then(forms => {
      this.linkPrograms();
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

  update(frame, reef, members, planes, ridge) {
    this.shown = null;
    for (const section of this.sections) section.update(frame,ridge,planes);
    if (!reef) return;
    this.prepare(frame.uTime);
    if (!this.loaded) return;
    const [x,y,z] = reef.center.map((v,i) => v-frame.uCamPos[i]);
    // The sprawling outcrop can extend behind the swimmer while all three
    // eyes are out of frame. It gets its own frustum and projected LOD.
    const {min,max} = this.bounds;
    if (!boxVisible(planes,x+min[0],y+min[1],z+min[2],x+max[0],y+max[1],z+max[2])) return;
    const nearest = distanceToBounds(this.bounds,x,y,z);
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
      uPresence: presence, uSong: (singer?.choirBloom ?? 0)*(1-(singer?.shut ?? 1)), uRidge:0,uWaveAge:-1,
    };
  }

  draw(frame) {
    for (const section of this.sections) section.draw(frame);
    if (!this.shown) return;
    this.paint.use(frame,this.uniforms);
    this.shown.draw();
  }

  drawShadow(frame) {
    if (!this.shown && !this.sections.some(s => s.shown && s.distance <= 153)) return;
    // Several of the thin leaves are nearly edge-on to the raking light.
    // Move the caster into its slope to keep banded acne off the broad faces.
    const gl = this.gl;
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.8,2);
    for (const section of this.sections) section.drawShadow(frame);
    if (this.shown) {
      this.depth.use(frame,this.uniforms);
      this.shown.draw();
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
}
